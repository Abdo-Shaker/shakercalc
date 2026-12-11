import Decimal from 'decimal.js';
import type { AngleUnit, FractionFormat, SerializedExact } from '../types/calculator';

// Configure high precision internally so 10-digit/15-digit Casio rounding is exact
Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

export interface Rat {
  n: bigint;
  d: bigint;
}

export function absBig(a: bigint): bigint {
  return a < 0n ? -a : a;
}

export function gcdBig(a: bigint, b: bigint): bigint {
  let x = absBig(a);
  let y = absBig(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function rat(n: bigint, d: bigint = 1n): Rat {
  if (d === 0n) throw new Error('Math ERROR');
  if (n === 0n) return { n: 0n, d: 1n };
  let nn = n;
  let dd = d;
  if (dd < 0n) {
    nn = -nn;
    dd = -dd;
  }
  const g = gcdBig(nn, dd);
  return { n: nn / g, d: dd / g };
}

export function ratAdd(a: Rat, b: Rat): Rat {
  return rat(a.n * b.d + b.n * a.d, a.d * b.d);
}
export function ratSub(a: Rat, b: Rat): Rat {
  return rat(a.n * b.d - b.n * a.d, a.d * b.d);
}
export function ratMul(a: Rat, b: Rat): Rat {
  return rat(a.n * b.n, a.d * b.d);
}
export function ratDiv(a: Rat, b: Rat): Rat {
  if (b.n === 0n) throw new Error('Math ERROR');
  return rat(a.n * b.d, a.d * b.n);
}
export function ratNeg(a: Rat): Rat {
  return { n: -a.n, d: a.d };
}
export function ratToDecimal(r: Rat): Decimal {
  return new Decimal(r.n.toString()).div(new Decimal(r.d.toString()));
}

/**
 * Factor integer m > 0 into (outer^2 * sqfree).
 */
export function simplifySquareRootInt(m: bigint): { outer: bigint; sqfree: bigint } {
  if (m === 0n) return { outer: 0n, sqfree: 1n };
  if (m < 0n) throw new Error('Math ERROR');
  let n = m;
  let outer = 1n;
  // Fast trial division for numbers up to ~10^12
  while (n % 4n === 0n) {
    outer *= 2n;
    n /= 4n;
  }
  let f = 3n;
  let steps = 0;
  while (f * f <= n) {
    while (n % (f * f) === 0n) {
      outer *= f;
      n /= f * f;
    }
    f += 2n;
    steps++;
    if (steps > 200000) break;
  }
  return { outer, sqfree: n };
}

/**
 * Exact linear combination of square-free surds: sum_k c_k * sqrt(k), where k >= 1 is square-free.
 * k = 1 represents the rational part.
 */
export type SurdMap = Map<bigint, Rat>;

const MAX_BIGINT_MAG = 10n ** 18n;

export function surdZero(): SurdMap {
  return new Map();
}

export function surdFromRat(r: Rat): SurdMap {
  const m: SurdMap = new Map();
  if (r.n !== 0n) m.set(1n, r);
  return m;
}

export function surdSingle(coeff: Rat, radicand: bigint): SurdMap | null {
  if (radicand < 0n) return null;
  if (coeff.n === 0n || radicand === 0n) return surdZero();
  if (radicand > 10n ** 12n) return null;
  const { outer, sqfree } = simplifySquareRootInt(radicand);
  const finalCoeff = ratMul(coeff, rat(outer, 1n));
  if (!fitsCasioExact(finalCoeff)) return null;
  const m: SurdMap = new Map();
  m.set(sqfree, finalCoeff);
  return m;
}

function fitsCasioExact(r: Rat): boolean {
  return absBig(r.n) <= MAX_BIGINT_MAG && absBig(r.d) <= MAX_BIGINT_MAG;
}

export function surdCheckSize(m: SurdMap): boolean {
  if (m.size > 4) return false;
  for (const [k, r] of m) {
    if (k > 1000000n || !fitsCasioExact(r)) return false;
  }
  return true;
}

export function surdIsZero(m: SurdMap): boolean {
  return m.size === 0;
}

export function surdIsRat(m: SurdMap): Rat | null {
  if (m.size === 0) return rat(0n, 1n);
  if (m.size === 1 && m.has(1n)) return m.get(1n)!;
  return null;
}

export function surdAdd(a: SurdMap, b: SurdMap): SurdMap | null {
  const out: SurdMap = new Map(a);
  for (const [k, r] of b) {
    const cur = out.get(k);
    const sum = cur ? ratAdd(cur, r) : r;
    if (sum.n === 0n) out.delete(k);
    else out.set(k, sum);
  }
  return surdCheckSize(out) ? out : null;
}

export function surdNeg(a: SurdMap): SurdMap {
  const out: SurdMap = new Map();
  for (const [k, r] of a) out.set(k, ratNeg(r));
  return out;
}

export function surdMul(a: SurdMap, b: SurdMap): SurdMap | null {
  const out: SurdMap = new Map();
  for (const [ka, ra] of a) {
    for (const [kb, rb] of b) {
      const prodRad = ka * kb;
      if (prodRad > 10n ** 12n) return null;
      const { outer, sqfree } = simplifySquareRootInt(prodRad);
      const termCoeff = ratMul(ratMul(ra, rb), rat(outer, 1n));
      const cur = out.get(sqfree);
      const next = cur ? ratAdd(cur, termCoeff) : termCoeff;
      if (next.n === 0n) out.delete(sqfree);
      else out.set(sqfree, next);
    }
  }
  return surdCheckSize(out) ? out : null;
}

export function surdDiv(a: SurdMap, b: SurdMap): SurdMap | null {
  if (b.size === 0) throw new Error('Math ERROR');
  if (b.size === 1) {
    const [[kb, rb]] = [...b.entries()];
    // Divide by rb * sqrt(kb) => multiply by (1 / (rb * kb)) * sqrt(kb)
    const invFactor: SurdMap = new Map([[kb, ratDiv(rat(1n, 1n), ratMul(rb, rat(kb, 1n)))]]);
    return surdMul(a, invFactor);
  }
  if (b.size === 2) {
    const entries = [...b.entries()];
    const [k1, r1] = entries[0];
    const [k2, r2] = entries[1];
    // Conjugate: r1*sqrt(k1) - r2*sqrt(k2)
    const conj: SurdMap = new Map([
      [k1, r1],
      [k2, ratNeg(r2)],
    ]);
    const denomRat = ratSub(ratMul(ratMul(r1, r1), rat(k1, 1n)), ratMul(ratMul(r2, r2), rat(k2, 1n)));
    if (denomRat.n === 0n) throw new Error('Math ERROR');
    const num = surdMul(a, conj);
    if (!num) return null;
    const invDen = surdFromRat(ratDiv(rat(1n, 1n), denomRat));
    return surdMul(num, invDen);
  }
  if (b.size === 3) {
    const entries = [...b.entries()];
    const [k1, r1] = entries[0];
    const [k2, r2] = entries[1];
    const [k3, r3] = entries[2];
    const conj: SurdMap = new Map([
      [k1, r1],
      [k2, r2],
      [k3, ratNeg(r3)],
    ]);
    const num1 = surdMul(a, conj);
    const den1 = surdMul(b, conj);
    if (!num1 || !den1) return null;
    if (den1.size <= 2) return surdDiv(num1, den1);
  }
  return null;
}

export function surdToDecimal(m: SurdMap): Decimal {
  let total = new Decimal(0);
  for (const [k, r] of m) {
    const c = ratToDecimal(r);
    if (k === 1n) total = total.plus(c);
    else total = total.plus(c.times(new Decimal(k.toString()).sqrt()));
  }
  return total;
}

/**
 * Exact symbolic value: constPart + piPart * π
 */
export interface ExactVal {
  constPart: SurdMap;
  piPart: SurdMap;
}

export function exactFromRat(r: Rat): ExactVal {
  return { constPart: surdFromRat(r), piPart: surdZero() };
}

export function exactFromInt(n: number | bigint): ExactVal {
  return exactFromRat(rat(BigInt(n), 1n));
}

export function exactPi(coeff: Rat = rat(1n, 1n)): ExactVal {
  return { constPart: surdZero(), piPart: surdFromRat(coeff) };
}

export function exactFromNumberString(raw: string): ExactVal | null {
  const s = raw.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  if (s.length > 16) return null;
  const neg = s.startsWith('-');
  const clean = s.replace(/^[+-]/, '');
  const parts = clean.split('.');
  const intPart = parts[0] || '0';
  const fracPart = parts[1] || '';
  if (fracPart.length > 10) return null;
  const denom = 10n ** BigInt(fracPart.length);
  const num = BigInt(intPart + fracPart) * (neg ? -1n : 1n);
  return exactFromRat(rat(num, denom));
}

export function exactAdd(a: ExactVal, b: ExactVal): ExactVal | null {
  const c = surdAdd(a.constPart, b.constPart);
  const p = surdAdd(a.piPart, b.piPart);
  if (!c || !p) return null;
  return { constPart: c, piPart: p };
}

export function exactSub(a: ExactVal, b: ExactVal): ExactVal | null {
  return exactAdd(a, { constPart: surdNeg(b.constPart), piPart: surdNeg(b.piPart) });
}

export function exactNeg(a: ExactVal): ExactVal {
  return { constPart: surdNeg(a.constPart), piPart: surdNeg(a.piPart) };
}

export function exactMul(a: ExactVal, b: ExactVal): ExactVal | null {
  const aHasPi = !surdIsZero(a.piPart);
  const bHasPi = !surdIsZero(b.piPart);
  if (aHasPi && bHasPi) return null; // pi^2 falls back to decimal
  if (!aHasPi && !bHasPi) {
    const c = surdMul(a.constPart, b.constPart);
    return c ? { constPart: c, piPart: surdZero() } : null;
  }
  const pure = aHasPi ? b.constPart : a.constPart;
  const withPi = aHasPi ? a : b;
  const c = surdMul(withPi.constPart, pure);
  const p = surdMul(withPi.piPart, pure);
  if (!c || !p) return null;
  return { constPart: c, piPart: p };
}

export function exactDiv(a: ExactVal, b: ExactVal): ExactVal | null {
  const bHasPi = !surdIsZero(b.piPart);
  const bHasConst = !surdIsZero(b.constPart);
  if (!bHasPi && !bHasConst) throw new Error('Math ERROR');
  if (!bHasPi) {
    const c = surdDiv(a.constPart, b.constPart);
    const p = surdDiv(a.piPart, b.constPart);
    if (!c || !p) return null;
    return { constPart: c, piPart: p };
  }
  if (!bHasConst && surdIsZero(a.constPart)) {
    // Both pure multiples of pi -> pi cancels!
    const c = surdDiv(a.piPart, b.piPart);
    return c ? { constPart: c, piPart: surdZero() } : null;
  }
  return null;
}

export function exactToDecimal(e: ExactVal): Decimal {
  const PI = Decimal.acos(-1);
  return surdToDecimal(e.constPart).plus(surdToDecimal(e.piPart).times(PI));
}

export function exactPowInt(a: ExactVal, exp: number): ExactVal | null {
  if (!Number.isInteger(exp) || Math.abs(exp) > 12) return null;
  if (exp === 0) {
    if (surdIsZero(a.constPart) && surdIsZero(a.piPart)) throw new Error('Math ERROR');
    return exactFromInt(1);
  }
  if (exp < 0) {
    const pos = exactPowInt(a, -exp);
    if (!pos) return null;
    return exactDiv(exactFromInt(1), pos);
  }
  let res: ExactVal = exactFromInt(1);
  for (let i = 0; i < exp; i++) {
    const next = exactMul(res, a);
    if (!next) return null;
    res = next;
  }
  return res;
}

export function exactSqrt(a: ExactVal): ExactVal | null {
  if (!surdIsZero(a.piPart)) return null;
  const r = surdIsRat(a.constPart);
  if (!r) return null;
  if (r.n < 0n) throw new Error('Math ERROR');
  if (r.n === 0n) return exactFromInt(0);
  if (r.n > 10n ** 12n || r.d > 10n ** 12n) return null;
  // sqrt(n/d) = sqrt(n*d) / d
  const s = surdSingle(rat(1n, r.d), r.n * r.d);
  return s ? { constPart: s, piPart: surdZero() } : null;
}

export function exactCbrt(a: ExactVal): ExactVal | null {
  if (!surdIsZero(a.piPart)) return null;
  const r = surdIsRat(a.constPart);
  if (!r) return null;
  if (r.n === 0n) return exactFromInt(0);
  const neg = r.n < 0n;
  const an = absBig(r.n);
  const ad = r.d;
  const cn = exactIntegerRoot(an, 3);
  const cd = exactIntegerRoot(ad, 3);
  if (cn !== null && cd !== null) {
    return exactFromRat(rat(neg ? -cn : cn, cd));
  }
  return null;
}

function exactIntegerRoot(val: bigint, k: number): bigint | null {
  if (val === 0n) return 0n;
  if (val === 1n) return 1n;
  if (k <= 1) return val;
  const approx = Math.round(Math.pow(Number(val), 1 / k));
  for (let cand = BigInt(Math.max(1, approx - 2)); cand <= BigInt(approx + 2); cand++) {
    let p = 1n;
    for (let i = 0; i < k; i++) p *= cand;
    if (p === val) return cand;
  }
  return null;
}

export function exactRationalPow(base: ExactVal, exp: ExactVal): ExactVal | null {
  if (!surdIsZero(exp.piPart)) return null;
  const expRat = surdIsRat(exp.constPart);
  if (!expRat) return null;
  if (expRat.d === 1n) {
    return exactPowInt(base, Number(expRat.n));
  }
  if (!surdIsZero(base.piPart)) return null;
  const baseRat = surdIsRat(base.constPart);
  if (!baseRat) return null;
  if (expRat.d === 2n) {
    const root = exactSqrt(base);
    if (!root) return null;
    return exactPowInt(root, Number(expRat.n));
  }
  // Check exact k-th root of baseRat
  const k = Number(expRat.d);
  if (k > 10 || k < 2) return null;
  if (baseRat.n < 0n && k % 2 === 0) throw new Error('Math ERROR');
  const neg = baseRat.n < 0n;
  const rn = exactIntegerRoot(absBig(baseRat.n), k);
  const rd = exactIntegerRoot(baseRat.d, k);
  if (rn === null || rd === null) return null;
  return exactPowInt(exactFromRat(rat(neg ? -rn : rn, rd)), Number(expRat.n));
}

/**
 * Exact trig lookup table for multiples of 15 degrees (0..345).
 */
const EXACT_SIN_15: Array<() => ExactVal> = [
  () => exactFromInt(0), // 0
  () => ({ constPart: new Map([[6n, rat(1n, 4n)], [2n, rat(-1n, 4n)]]), piPart: surdZero() }), // 15: (√6 - √2)/4
  () => exactFromRat(rat(1n, 2n)), // 30
  () => ({ constPart: new Map([[2n, rat(1n, 2n)]]), piPart: surdZero() }), // 45: √2/2
  () => ({ constPart: new Map([[3n, rat(1n, 2n)]]), piPart: surdZero() }), // 60: √3/2
  () => ({ constPart: new Map([[6n, rat(1n, 4n)], [2n, rat(1n, 4n)]]), piPart: surdZero() }), // 75: (√6 + √2)/4
  () => exactFromInt(1), // 90
];

function sinExact15Index(idxMod24: number): ExactVal {
  const idx = ((idxMod24 % 24) + 24) % 24;
  if (idx <= 6) return EXACT_SIN_15[idx]();
  if (idx <= 12) return EXACT_SIN_15[12 - idx]();
  if (idx <= 18) return exactNeg(EXACT_SIN_15[idx - 12]());
  return exactNeg(EXACT_SIN_15[24 - idx]());
}

/**
 * Convert an ExactVal angle into an integer multiple of 15° (if exact).
 */
function angleTo15DegMultiple(val: ExactVal, unit: AngleUnit): number | null {
  if (unit === 'DEG') {
    if (!surdIsZero(val.piPart)) return null;
    const r = surdIsRat(val.constPart);
    if (!r) return null;
    const scaled = ratDiv(r, rat(15n, 1n));
    if (scaled.d !== 1n) return null;
    return Number(((scaled.n % 24n) + 24n) % 24n);
  }
  if (unit === 'GRAD') {
    if (!surdIsZero(val.piPart)) return null;
    const r = surdIsRat(val.constPart);
    if (!r) return null;
    // 15 deg = 50/3 grad => deg/15 = grad / (50/3) = 3*grad / 50
    const scaled = ratMul(r, rat(3n, 50n));
    if (scaled.d !== 1n) return null;
    return Number(((scaled.n % 24n) + 24n) % 24n);
  }
  // RAD: 15 deg = pi / 12
  if (!surdIsZero(val.constPart)) return null;
  const r = surdIsRat(val.piPart);
  if (!r) return null;
  const scaled = ratMul(r, rat(12n, 1n));
  if (scaled.d !== 1n) return null;
  return Number(((scaled.n % 24n) + 24n) % 24n);
}

export function exactTrig(fn: 'sin' | 'cos' | 'tan' | 'cot', val: ExactVal, unit: AngleUnit): ExactVal | null {
  const idx = angleTo15DegMultiple(val, unit);
  if (idx === null) return null;
  if (fn === 'sin') return sinExact15Index(idx);
  if (fn === 'cos') return sinExact15Index(idx + 6);
  const s = sinExact15Index(idx);
  const c = sinExact15Index(idx + 6);
  if (fn === 'tan') {
    if (surdIsZero(c.constPart)) throw new Error('Math ERROR');
    return exactDiv(s, c);
  }
  // cot
  if (surdIsZero(s.constPart)) throw new Error('Math ERROR');
  return exactDiv(c, s);
}

function surdEquals(a: SurdMap, b: SurdMap): boolean {
  if (a.size !== b.size) return false;
  for (const [k, r] of a) {
    const br = b.get(k);
    if (!br || br.n !== r.n || br.d !== r.d) return false;
  }
  return true;
}

function degToExactAngle(degNum: bigint, degDen: bigint, unit: AngleUnit): ExactVal {
  const deg = rat(degNum, degDen);
  if (unit === 'DEG') return exactFromRat(deg);
  if (unit === 'GRAD') return exactFromRat(ratMul(deg, rat(10n, 9n)));
  // RAD: deg * pi / 180
  return exactPi(ratDiv(deg, rat(180n, 1n)));
}

export function exactInvTrig(fn: 'asin' | 'acos' | 'atan' | 'acot', val: ExactVal, unit: AngleUnit): ExactVal | null {
  if (!surdIsZero(val.piPart)) return null;
  const m = val.constPart;

  if (fn === 'asin' || fn === 'acos') {
    const table: Array<{ v: SurdMap; deg: bigint }> = [
      { v: surdZero(), deg: 0n },
      { v: surdFromRat(rat(1n, 2n)), deg: 30n },
      { v: new Map([[2n, rat(1n, 2n)]]), deg: 45n },
      { v: new Map([[3n, rat(1n, 2n)]]), deg: 60n },
      { v: surdFromRat(rat(1n, 1n)), deg: 90n },
      { v: surdFromRat(rat(-1n, 2n)), deg: -30n },
      { v: new Map([[2n, rat(-1n, 2n)]]), deg: -45n },
      { v: new Map([[3n, rat(-1n, 2n)]]), deg: -60n },
      { v: surdFromRat(rat(-1n, 1n)), deg: -90n },
    ];
    for (const row of table) {
      if (surdEquals(m, row.v)) {
        const deg = fn === 'asin' ? row.deg : 90n - row.deg;
        return degToExactAngle(deg, 1n, unit);
      }
    }
    return null;
  }

  // atan / acot
  const tanTable: Array<{ v: SurdMap; deg: bigint }> = [
    { v: surdZero(), deg: 0n },
    { v: new Map([[3n, rat(1n, 3n)]]), deg: 30n },
    { v: surdFromRat(rat(1n, 1n)), deg: 45n },
    { v: new Map([[3n, rat(1n, 1n)]]), deg: 60n },
    { v: new Map([[3n, rat(-1n, 3n)]]), deg: -30n },
    { v: surdFromRat(rat(-1n, 1n)), deg: -45n },
    { v: new Map([[3n, rat(-1n, 1n)]]), deg: -60n },
  ];
  for (const row of tanTable) {
    if (surdEquals(m, row.v)) {
      const deg = fn === 'atan' ? row.deg : 90n - row.deg;
      return degToExactAngle(deg, 1n, unit);
    }
  }
  return null;
}

/**
 * Structured representation of an ExactVal for crisp Casio Natural-V.P.A.M. rendering + LaTeX.
 */
export interface ExactRenderPart {
  sign: '+' | '-';
  numTerms: Array<{ coeff: bigint; rad: bigint; hasPi: boolean }>;
  den: bigint;
}

export type ExactDisplay =
  | { kind: 'zero' }
  | { kind: 'mixed'; neg: boolean; whole: bigint; num: bigint; den: bigint }
  | { kind: 'parts'; parts: ExactRenderPart[] };

function formatSurdMapEntries(m: SurdMap, hasPi: boolean): Array<{ coeff: bigint; rad: bigint; hasPi: boolean }> {
  const entries = [...m.entries()].sort((a, b) => Number(a[0] - b[0]));
  return entries.map(([rad, r]) => ({ coeff: r.n, rad, hasPi }));
}

export function buildExactDisplay(val: ExactVal, fractionFormat: FractionFormat): ExactDisplay {
  const hasConst = !surdIsZero(val.constPart);
  const hasPi = !surdIsZero(val.piPart);
  if (!hasConst && !hasPi) return { kind: 'zero' };

  // Check pure rational for mixed fraction display (a b/c)
  if (!hasPi) {
    const r = surdIsRat(val.constPart);
    if (r && r.d > 1n && fractionFormat === 'ab/c' && absBig(r.n) > r.d) {
      const neg = r.n < 0n;
      const an = absBig(r.n);
      const whole = an / r.d;
      const rem = an % r.d;
      return { kind: 'mixed', neg, whole, num: rem, den: r.d };
    }
  }

  // Group constPart and piPart over a common denominator if clean, or separate parts
  const parts: ExactRenderPart[] = [];

  const pushGroup = (m: SurdMap, isPi: boolean) => {
    if (surdIsZero(m)) return;
    // Common denominator across terms in m
    let commonDen = 1n;
    for (const [, r] of m) {
      commonDen = (commonDen * r.d) / gcdBig(commonDen, r.d);
    }
    const entries = [...m.entries()].sort((a, b) => Number(a[0] - b[0]));
    const scaled = entries.map(([rad, r]) => ({
      coeff: r.n * (commonDen / r.d),
      rad,
      hasPi: isPi,
    }));
    // Determine overall sign (leading term sign)
    const firstNeg = scaled[0].coeff < 0n;
    const sign: '+' | '-' = firstNeg ? '-' : '+';
    const normalized = scaled.map((t) => ({
      ...t,
      coeff: firstNeg ? -t.coeff : t.coeff,
    }));
    parts.push({ sign, numTerms: normalized, den: commonDen });
  };

  pushGroup(val.constPart, false);
  pushGroup(val.piPart, true);

  // If both constPart and piPart are single rational fractions with same denominator, merge or keep clean
  return { kind: 'parts', parts };
}

function formatNumTermText(t: { coeff: bigint; rad: bigint; hasPi: boolean }, isFirst: boolean, forLatex: boolean): string {
  const neg = t.coeff < 0n;
  const ac = absBig(t.coeff);
  let prefix = '';
  if (isFirst) prefix = neg ? '-' : '';
  else prefix = neg ? ' - ' : ' + ';

  const hasSymbol = t.rad > 1n || t.hasPi;
  const coeffStr = ac === 1n && hasSymbol ? '' : ac.toString();
  const radStr =
    t.rad === 1n
      ? ''
      : forLatex
        ? `\\sqrt{${t.rad.toString()}}`
        : `√(${t.rad.toString()})`;
  const piStr = t.hasPi ? (forLatex ? '\\pi' : 'π') : '';
  return `${prefix}${coeffStr}${radStr}${piStr}`;
}

export function exactToText(val: ExactVal, fractionFormat: FractionFormat = 'd/c'): string {
  const disp = buildExactDisplay(val, fractionFormat);
  if (disp.kind === 'zero') return '0';
  if (disp.kind === 'mixed') {
    return `${disp.neg ? '-' : ''}${disp.whole} ${disp.num}/${disp.den}`;
  }
  return disp.parts
    .map((p, idx) => {
      const signPrefix = idx === 0 ? (p.sign === '-' ? '-' : '') : p.sign === '-' ? ' - ' : ' + ';
      const numStr = p.numTerms.map((t, ti) => formatNumTermText(t, ti === 0, false)).join('');
      if (p.den === 1n) return `${signPrefix}${numStr}`;
      const wrapped = p.numTerms.length > 1 ? `(${numStr})` : numStr;
      return `${signPrefix}${wrapped}/${p.den}`;
    })
    .join('');
}

export function exactToLatex(val: ExactVal, fractionFormat: FractionFormat = 'd/c'): string {
  const disp = buildExactDisplay(val, fractionFormat);
  if (disp.kind === 'zero') return '0';
  if (disp.kind === 'mixed') {
    return `${disp.neg ? '-' : ''}${disp.whole}\\frac{${disp.num}}{${disp.den}}`;
  }
  return disp.parts
    .map((p, idx) => {
      const signPrefix = idx === 0 ? (p.sign === '-' ? '-' : '') : p.sign === '-' ? ' - ' : ' + ';
      const numStr = p.numTerms.map((t, ti) => formatNumTermText(t, ti === 0, true)).join('');
      if (p.den === 1n) return `${signPrefix}${numStr}`;
      return `${signPrefix}\\frac{${numStr}}{${p.den}}`;
    })
    .join('');
}

export function serializeExact(val: ExactVal): SerializedExact {
  return {
    constTerms: [...val.constPart.entries()].map(([rad, r]) => [rad.toString(), r.n.toString(), r.d.toString()]),
    piTerms: [...val.piPart.entries()].map(([rad, r]) => [rad.toString(), r.n.toString(), r.d.toString()]),
  };
}

export function deserializeExact(s: SerializedExact): ExactVal {
  const constPart: SurdMap = new Map();
  for (const [rad, n, d] of s.constTerms) {
    constPart.set(BigInt(rad), rat(BigInt(n), BigInt(d)));
  }
  const piPart: SurdMap = new Map();
  for (const [rad, n, d] of s.piTerms) {
    piPart.set(BigInt(rad), rat(BigInt(n), BigInt(d)));
  }
  return { constPart, piPart };
}

// Keep unused export clean if needed
export { formatSurdMapEntries };
