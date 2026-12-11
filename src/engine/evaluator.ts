import Decimal from 'decimal.js';
import { CASIO_CONSTANTS, CASIO_CONVERSIONS } from '../data/constants';
import type {
  AngleUnit,
  CalcMode,
  CalcSettings,
  ComplexDisplay,
  ExprItem,
  MatrixData,
  Slot,
  VectorData,
} from '../types/calculator';
import {
  deserializeExact,
  exactAdd,
  exactCbrt,
  exactDiv,
  exactFromInt,
  exactFromNumberString,
  exactFromRat,
  exactInvTrig,
  exactMul,
  exactNeg,
  exactPi,
  exactPowInt,
  exactRationalPow,
  exactSqrt,
  exactSub,
  exactToDecimal,
  exactToText,
  exactTrig,
  rat,
  surdIsRat,
  surdIsZero,
  type ExactVal,
} from './exact';
import { formatDecimalCasio, formatEngineering, formatSexagesimal } from './formatter';

export interface ComplexVal {
  re: Decimal;
  im: Decimal;
  exactRe?: ExactVal | null;
  exactIm?: ExactVal | null;
}

export interface EvalValue {
  kind: 'scalar' | 'complex' | 'matrix' | 'vector' | 'polrec' | 'divrem';
  dec: Decimal;
  exact?: ExactVal | null;
  complex?: ComplexVal;
  matrix?: MatrixData;
  vector?: VectorData;
  polrec?: { label1: string; val1: Decimal; label2: string; val2: Decimal };
  divrem?: { q: Decimal; r: Decimal };
  displayOverride?: 'r<theta' | 'a+bi' | 'sexagesimal';
}

export interface EvalEnv {
  mode: CalcMode;
  settings: CalcSettings;
  vars: Record<string, EvalValue>;
  matrices: Record<'MatA' | 'MatB' | 'MatC' | 'MatAns', MatrixData>;
  vectors: Record<'VctA' | 'VctB' | 'VctC' | 'VctAns', VectorData>;
  statFuncs?: {
    evalStatFn: (name: string, arg?: number) => number;
  };
  onAssignVar?: (name: string, val: EvalValue) => void;
}

function scalarVal(dec: Decimal, exact: ExactVal | null = null): EvalValue {
  return { kind: 'scalar', dec, exact };
}

function exactOrDecScalar(exact: ExactVal | null, decFallback: () => Decimal): EvalValue {
  if (exact) return scalarVal(exactToDecimal(exact), exact);
  return scalarVal(decFallback(), null);
}

function toComplex(v: EvalValue): ComplexVal {
  if (v.kind === 'complex' && v.complex) return v.complex;
  if (v.kind === 'scalar') {
    return { re: v.dec, im: new Decimal(0), exactRe: v.exact ?? null, exactIm: exactFromInt(0) };
  }
  throw new Error('Syntax ERROR');
}

function angleToRadFactor(unit: AngleUnit): Decimal {
  const PI = Decimal.acos(-1);
  if (unit === 'RAD') return new Decimal(1);
  if (unit === 'DEG') return PI.div(180);
  return PI.div(200);
}

function radToAngleFactor(unit: AngleUnit): Decimal {
  const PI = Decimal.acos(-1);
  if (unit === 'RAD') return new Decimal(1);
  if (unit === 'DEG') return new Decimal(180).div(PI);
  return new Decimal(200).div(PI);
}

function factorialDec(n: number): Decimal {
  if (!Number.isInteger(n) || n < 0 || n > 69) {
    throw new Error('Math ERROR');
  }
  let res = new Decimal(1);
  for (let i = 2; i <= n; i++) res = res.times(i);
  return res;
}

function factorialExact(n: number): ExactVal | null {
  if (!Number.isInteger(n) || n < 0 || n > 20) return null;
  let f = 1n;
  for (let i = 2n; i <= BigInt(n); i++) f *= i;
  return exactFromInt(f);
}

function nPrDec(n: number, r: number): Decimal {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n || n > 100) {
    throw new Error('Math ERROR');
  }
  let res = new Decimal(1);
  for (let i = 0; i < r; i++) res = res.times(n - i);
  return res;
}

function nCrDec(n: number, r: number): Decimal {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0 || r > n || n > 100) {
    throw new Error('Math ERROR');
  }
  const k = Math.min(r, n - r);
  let res = new Decimal(1);
  for (let i = 1; i <= k; i++) {
    res = res.times(n - k + i).div(i);
  }
  return res.round();
}

function makeScalarExactMul(a: EvalValue, b: EvalValue): EvalValue {
  const ex = a.exact && b.exact ? exactMul(a.exact, b.exact) : null;
  return exactOrDecScalar(ex, () => a.dec.times(b.dec));
}

function makeScalarExactDiv(a: EvalValue, b: EvalValue): EvalValue {
  if (b.dec.isZero()) throw new Error('Math ERROR');
  const ex = a.exact && b.exact ? exactDiv(a.exact, b.exact) : null;
  return exactOrDecScalar(ex, () => a.dec.div(b.dec));
}

function makeScalarExactAdd(a: EvalValue, b: EvalValue): EvalValue {
  const ex = a.exact && b.exact ? exactAdd(a.exact, b.exact) : null;
  return exactOrDecScalar(ex, () => a.dec.plus(b.dec));
}

function makeScalarExactSub(a: EvalValue, b: EvalValue): EvalValue {
  const ex = a.exact && b.exact ? exactSub(a.exact, b.exact) : null;
  return exactOrDecScalar(ex, () => a.dec.minus(b.dec));
}

// Matrix & Vector operations used inside expressions
function matAdd(a: MatrixData, b: MatrixData, sign: 1 | -1): MatrixData {
  if (a.rows !== b.rows || a.cols !== b.cols) throw new Error('Dimension ERROR');
  return {
    rows: a.rows,
    cols: a.cols,
    values: a.values.map((row, r) => row.map((v, c) => v + sign * b.values[r][c])),
  };
}

function matMul(a: MatrixData, b: MatrixData): MatrixData {
  if (a.cols !== b.rows) throw new Error('Dimension ERROR');
  const values: number[][] = [];
  for (let i = 0; i < a.rows; i++) {
    const row: number[] = [];
    for (let j = 0; j < b.cols; j++) {
      let sum = 0;
      for (let k = 0; k < a.cols; k++) sum += a.values[i][k] * b.values[k][j];
      row.push(sum);
    }
    values.push(row);
  }
  return { rows: a.rows, cols: b.cols, values };
}

function matScale(a: MatrixData, k: number): MatrixData {
  return { rows: a.rows, cols: a.cols, values: a.values.map((r) => r.map((v) => v * k)) };
}

export function matDet(m: MatrixData): number {
  if (m.rows !== m.cols) throw new Error('Dimension ERROR');
  const a = m.values;
  if (m.rows === 1) return a[0][0];
  if (m.rows === 2) return a[0][0] * a[1][1] - a[0][1] * a[1][0];
  if (m.rows === 3) {
    return (
      a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
      a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
      a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
    );
  }
  throw new Error('Dimension ERROR');
}

export function matTrn(m: MatrixData): MatrixData {
  const values: number[][] = [];
  for (let c = 0; c < m.cols; c++) {
    const row: number[] = [];
    for (let r = 0; r < m.rows; r++) row.push(m.values[r][c]);
    values.push(row);
  }
  return { rows: m.cols, cols: m.rows, values };
}

export function matInv(m: MatrixData): MatrixData {
  if (m.rows !== m.cols) throw new Error('Dimension ERROR');
  const d = matDet(m);
  if (Math.abs(d) < 1e-14) throw new Error('Math ERROR');
  const a = m.values;
  if (m.rows === 1) return { rows: 1, cols: 1, values: [[1 / d]] };
  if (m.rows === 2) {
    return {
      rows: 2,
      cols: 2,
      values: [
        [a[1][1] / d, -a[0][1] / d],
        [-a[1][0] / d, a[0][0] / d],
      ],
    };
  }
  if (m.rows === 3) {
    const c00 = a[1][1] * a[2][2] - a[1][2] * a[2][1];
    const c01 = -(a[1][0] * a[2][2] - a[1][2] * a[2][0]);
    const c02 = a[1][0] * a[2][1] - a[1][1] * a[2][0];
    const c10 = -(a[0][1] * a[2][2] - a[0][2] * a[2][1]);
    const c11 = a[0][0] * a[2][2] - a[0][2] * a[2][0];
    const c12 = -(a[0][0] * a[2][1] - a[0][1] * a[2][0]);
    const c20 = a[0][1] * a[1][2] - a[0][2] * a[1][1];
    const c21 = -(a[0][0] * a[1][2] - a[0][2] * a[1][0]);
    const c22 = a[0][0] * a[1][1] - a[0][1] * a[1][0];
    return {
      rows: 3,
      cols: 3,
      values: [
        [c00 / d, c10 / d, c20 / d],
        [c01 / d, c11 / d, c21 / d],
        [c02 / d, c12 / d, c22 / d],
      ],
    };
  }
  throw new Error('Dimension ERROR');
}

function vctAdd(a: VectorData, b: VectorData, sign: 1 | -1): VectorData {
  if (a.dim !== b.dim) throw new Error('Dimension ERROR');
  return { dim: a.dim, values: a.values.map((v, i) => v + sign * b.values[i]) };
}

function vctDot(a: VectorData, b: VectorData): number {
  if (a.dim !== b.dim) throw new Error('Dimension ERROR');
  return a.values.reduce((acc, v, i) => acc + v * b.values[i], 0);
}

function vctCross(a: VectorData, b: VectorData): VectorData {
  if (a.dim !== b.dim) throw new Error('Dimension ERROR');
  const ax = a.values[0], ay = a.values[1], az = a.dim === 3 ? a.values[2] : 0;
  const bx = b.values[0], by = b.values[1], bz = b.dim === 3 ? b.values[2] : 0;
  return {
    dim: 3,
    values: [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx],
  };
}

function vctMag(a: VectorData): number {
  return Math.hypot(...a.values);
}

// Token stream for flat slot items
type PTok =
  | { t: 'num'; raw: string; val: EvalValue }
  | { t: 'sexa'; deg: number; min: number; sec: number }
  | { t: 'var'; name: string }
  | { t: 'op'; op: string }
  | { t: 'lparen'; fn?: string }
  | { t: 'rparen' }
  | { t: 'comma' }
  | { t: 'postfix'; op: string }
  | { t: 'conv'; code: number }
  | { t: 'disp'; kind: 'r<theta' | 'a+bi' }
  | { t: 'ast'; item: ExprItem };

function tokenizeSlot(slot: Slot, env: EvalEnv): PTok[] {
  const items = slot.items;
  const toks: PTok[] = [];
  let i = 0;

  while (i < items.length) {
    const it = items[i];
    if (it.kind === 'char') {
      const ch = it.ch;
      if (ch === ' ') {
        i++;
        continue;
      }
      // Number literal (including optional ×10^ exponent)
      if (/[0-9.]/.test(ch)) {
        let numStr = '';
        let dots = 0;
        while (i < items.length && items[i].kind === 'char') {
          const c = (items[i] as { kind: 'char'; ch: string }).ch;
          if (/[0-9]/.test(c)) {
            numStr += c;
            i++;
          } else if (c === '.') {
            dots++;
            if (dots > 1) throw new Error('Syntax ERROR');
            numStr += c;
            i++;
          } else {
            break;
          }
        }
        if (numStr === '.') throw new Error('Syntax ERROR');

        // Check sexagesimal sequence: 12°30°45° (using '°')
        if (i < items.length && items[i].kind === 'char' && (items[i] as { kind: 'char'; ch: string }).ch === '°') {
          // Peek if followed by another number + ° (sexagesimal D°M°S) or standalone angle °
          const degVal = Number(numStr);
          let j = i + 1;
          const readDigits = (): number | null => {
            let s = '';
            let d = 0;
            while (j < items.length && items[j].kind === 'char') {
              const cc = (items[j] as { kind: 'char'; ch: string }).ch;
              if (/[0-9]/.test(cc)) { s += cc; j++; }
              else if (cc === '.') { d++; if (d > 1) return null; s += cc; j++; }
              else break;
            }
            if (!s || s === '.') return null;
            return Number(s);
          };
          const minVal = readDigits();
          if (
            minVal !== null &&
            j < items.length &&
            items[j].kind === 'char' &&
            (items[j] as { kind: 'char'; ch: string }).ch === '°'
          ) {
            j++;
            let secVal = 0;
            const saveJ = j;
            const maybeSec = readDigits();
            if (
              maybeSec !== null &&
              j < items.length &&
              items[j].kind === 'char' &&
              (items[j] as { kind: 'char'; ch: string }).ch === '°'
            ) {
              secVal = maybeSec;
              j++;
            } else {
              j = saveJ;
            }
            i = j;
            toks.push({ t: 'sexa', deg: degVal, min: minVal, sec: secVal });
            continue;
          }
        }

        // Check ×10^ scientific notation literal
        if (i < items.length && items[i].kind === 'char' && (items[i] as { kind: 'char'; ch: string }).ch === '×10^') {
          i++;
          let expSign = '';
          if (i < items.length && items[i].kind === 'char') {
            const sc = (items[i] as { kind: 'char'; ch: string }).ch;
            if (sc === '-' || sc === '−') {
              expSign = '-';
              i++;
            } else if (sc === '+') {
              i++;
            }
          }
          let expDigits = '';
          while (i < items.length && items[i].kind === 'char' && /[0-9]/.test((items[i] as { kind: 'char'; ch: string }).ch)) {
            expDigits += (items[i] as { kind: 'char'; ch: string }).ch;
            i++;
          }
          if (!expDigits) throw new Error('Syntax ERROR');
          const sciStr = `${numStr}e${expSign}${expDigits}`;
          const d = new Decimal(sciStr);
          let ex: ExactVal | null = exactFromNumberString(numStr);
          const expNum = Number(expSign + expDigits);
          if (ex && Math.abs(expNum) <= 12) {
            const p10 = exactPowInt(exactFromInt(10), expNum);
            ex = p10 ? exactMul(ex, p10) : null;
          } else {
            ex = null;
          }
          toks.push({ t: 'num', raw: sciStr, val: scalarVal(d, ex) });
          continue;
        }

        const dec = new Decimal(numStr);
        const ex = exactFromNumberString(numStr);
        toks.push({ t: 'num', raw: numStr, val: scalarVal(dec, ex) });
        continue;
      }

      if (ch === '×10^') {
        // Standalone ×10^ after something -> treat as * 10^(...)
        toks.push({ t: 'op', op: '×10^' });
        i++;
        continue;
      }

      if (ch === 'π') {
        const PI = Decimal.acos(-1);
        toks.push({ t: 'num', raw: 'π', val: scalarVal(PI, exactPi()) });
        i++;
        continue;
      }
      if (ch === 'e') {
        toks.push({ t: 'num', raw: 'e', val: scalarVal(new Decimal(1).exp(), null) });
        i++;
        continue;
      }
      if (ch === '∞') {
        toks.push({ t: 'num', raw: '∞', val: scalarVal(new Decimal(Infinity), null) });
        i++;
        continue;
      }
      if (ch === 'i') {
        if (env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
        toks.push({
          t: 'num',
          raw: 'i',
          val: {
            kind: 'complex',
            dec: new Decimal(0),
            complex: {
              re: new Decimal(0),
              im: new Decimal(1),
              exactRe: exactFromInt(0),
              exactIm: exactFromInt(1),
            },
          },
        });
        i++;
        continue;
      }
      if (/^[A-FXYMt]$/.test(ch)) {
        toks.push({ t: 'var', name: ch });
        i++;
        continue;
      }
      if (ch === '(') {
        toks.push({ t: 'lparen' });
        i++;
        continue;
      }
      if (ch === ')') {
        toks.push({ t: 'rparen' });
        i++;
        continue;
      }
      if (ch === ',') {
        toks.push({ t: 'comma' });
        i++;
        continue;
      }
      if (ch === '!' || ch === '%' || ch === '°' || ch === 'ʳ' || ch === 'ᵍ') {
        toks.push({ t: 'postfix', op: ch });
        i++;
        continue;
      }
      if (ch === '+' || ch === '-' || ch === '−' || ch === '×' || ch === '÷' || ch === '*' || ch === '/' || ch === '∠' || ch === '=' || ch === '^') {
        const normalized = ch === '−' ? '-' : ch === '*' ? '×' : ch === '/' ? '÷' : ch;
        toks.push({ t: 'op', op: normalized });
        i++;
        continue;
      }
      throw new Error('Syntax ERROR');
    }

    if (it.kind === 'const') {
      const c = CASIO_CONSTANTS.find((x) => x.code === it.code);
      if (!c) throw new Error('Syntax ERROR');
      const d = new Decimal(c.value);
      const ex = exactFromNumberString(c.value);
      toks.push({ t: 'num', raw: c.symbol, val: scalarVal(d, ex) });
      i++;
      continue;
    }

    if (it.kind === 'conv') {
      toks.push({ t: 'conv', code: it.code });
      i++;
      continue;
    }

    if (it.kind === 'anschip') {
      const sv = it.value;
      if (sv.kind === 'complex') {
        const re = new Decimal(sv.re);
        const im = new Decimal(sv.im);
        toks.push({
          t: 'num',
          raw: it.label,
          val: {
            kind: 'complex',
            dec: re,
            complex: {
              re,
              im,
              exactRe: sv.exactRe ? deserializeExact(sv.exactRe) : null,
              exactIm: sv.exactIm ? deserializeExact(sv.exactIm) : null,
            },
          },
        });
      } else {
        const dec = new Decimal(sv.dec);
        const ex = sv.exact ? deserializeExact(sv.exact) : null;
        toks.push({ t: 'num', raw: it.label, val: scalarVal(dec, ex) });
      }
      i++;
      continue;
    }

    if (it.kind === 'token') {
      if (it.fn === 'Ans' || it.fn === 'PreAns' || it.fn === 'MatA' || it.fn === 'MatB' || it.fn === 'MatC' || it.fn === 'MatAns' || it.fn === 'VctA' || it.fn === 'VctB' || it.fn === 'VctC' || it.fn === 'VctAns') {
        toks.push({ t: 'var', name: it.fn });
      } else if (it.fn === 'Ran#') {
        const r = Math.floor(Math.random() * 1000) / 1000;
        toks.push({ t: 'num', raw: 'Ran#', val: scalarVal(new Decimal(r), exactFromNumberString(r.toFixed(3))) });
      } else if (it.fn === 'nPr' || it.fn === 'nCr' || it.fn === 'dot' || it.fn === 'mod' || it.fn === 'divR') {
        toks.push({ t: 'op', op: it.fn });
      } else if (it.fn === 'toPolar') {
        toks.push({ t: 'disp', kind: 'r<theta' });
      } else if (it.fn === 'toRect') {
        toks.push({ t: 'disp', kind: 'a+bi' });
      } else if (it.fn.startsWith('stat:')) {
        const statKey = it.fn.slice(5);
        if (it.label.endsWith('(')) {
          toks.push({ t: 'lparen', fn: it.fn });
        } else {
          if (!env.statFuncs) throw new Error('Syntax ERROR');
          const v = env.statFuncs.evalStatFn(statKey);
          toks.push({ t: 'num', raw: it.label, val: scalarVal(new Decimal(v), null) });
        }
      } else if (it.label.endsWith('(')) {
        toks.push({ t: 'lparen', fn: it.fn });
      } else {
        throw new Error('Syntax ERROR');
      }
      i++;
      continue;
    }

    // Structured AST nodes
    toks.push({ t: 'ast', item: it });
    i++;
  }

  return toks;
}

class Parser {
  private pos = 0;
  private toks: PTok[];
  private env: EvalEnv;
  constructor(toks: PTok[], env: EvalEnv) {
    this.toks = toks;
    this.env = env;
  }

  private peek(): PTok | undefined {
    return this.toks[this.pos];
  }

  private consume(): PTok {
    return this.toks[this.pos++];
  }

  parseTop(): EvalValue {
    if (this.toks.length === 0) throw new Error('Syntax ERROR');
    let val = this.parseAddSub();
    // Optional trailing conversion or complex display override
    const p = this.peek();
    if (p?.t === 'conv') {
      this.consume();
      val = applyConversion(val, p.code);
    } else if (p?.t === 'disp') {
      this.consume();
      if (this.env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
      val = { ...val, kind: 'complex', complex: toComplex(val), displayOverride: p.kind };
    }
    if (this.pos < this.toks.length) {
      throw new Error('Syntax ERROR');
    }
    return val;
  }

  private parseAddSub(): EvalValue {
    let left = this.parseMulDiv();
    while (true) {
      const p = this.peek();
      if (p?.t === 'op' && (p.op === '+' || p.op === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        left = applyBinaryAddSub(left, right, p.op, this.env);
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): EvalValue {
    let left = this.parseImplicitMul();
    while (true) {
      const p = this.peek();
      if (
        p?.t === 'op' &&
        (p.op === '×' || p.op === '÷' || p.op === 'nPr' || p.op === 'nCr' || p.op === 'dot' || p.op === 'mod' || p.op === 'divR')
      ) {
        this.consume();
        const right = this.parseImplicitMul();
        left = applyBinaryMulDiv(left, right, p.op, this.env);
      } else {
        break;
      }
    }
    return left;
  }

  private isImplicitMulNext(): boolean {
    const p = this.peek();
    if (!p) return false;
    return (
      p.t === 'lparen' ||
      p.t === 'var' ||
      p.t === 'ast' ||
      (p.t === 'num' && (p.raw === 'π' || p.raw === 'e' || p.raw === 'i' || p.raw === 'Ran#' || !/^\d/.test(p.raw)))
    );
  }

  private parseImplicitMul(): EvalValue {
    let left = this.parseUnary();
    while (this.isImplicitMulNext()) {
      const right = this.parseUnary();
      left = applyBinaryMulDiv(left, right, '×', this.env);
    }
    return left;
  }

  private parseUnary(): EvalValue {
    const p = this.peek();
    if (p?.t === 'op' && (p.op === '+' || p.op === '-')) {
      this.consume();
      const inner = this.parseUnary();
      if (p.op === '+') return inner;
      return negateVal(inner);
    }
    return this.parsePower();
  }

  private parsePower(): EvalValue {
    let base = this.parsePostfix();
    const p = this.peek();
    if (p?.t === 'op' && p.op === '^') {
      this.consume();
      const exp = this.parseUnary();
      base = applyPower(base, exp, this.env);
    } else if (p?.t === 'op' && p.op === '×10^') {
      this.consume();
      const exp = this.parseUnary();
      const tenPow = applyPower(scalarVal(new Decimal(10), exactFromInt(10)), exp, this.env);
      base = applyBinaryMulDiv(base, tenPow, '×', this.env);
    } else if (p?.t === 'op' && p.op === '∠') {
      if (this.env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
      this.consume();
      const angle = this.parseUnary();
      base = makePolarComplex(base, angle, this.env.settings.angleUnit);
    }
    return base;
  }

  private parsePostfix(): EvalValue {
    let val = this.parsePrimary();
    while (true) {
      const p = this.peek();
      if (p?.t === 'postfix') {
        this.consume();
        if (p.op === '!') {
          if (val.kind !== 'scalar') throw new Error('Math ERROR');
          const n = val.dec.toNumber();
          const fDec = factorialDec(n);
          const fEx = factorialExact(n);
          val = scalarVal(fDec, fEx);
        } else if (p.op === '%') {
          if (val.kind !== 'scalar') throw new Error('Math ERROR');
          val = makeScalarExactDiv(val, scalarVal(new Decimal(100), exactFromInt(100)));
        } else if (p.op === '°' || p.op === 'ʳ' || p.op === 'ᵍ') {
          // Angle unit conversion to current mode's unit
          const srcUnit: AngleUnit = p.op === '°' ? 'DEG' : p.op === 'ʳ' ? 'RAD' : 'GRAD';
          val = convertAngleUnit(val, srcUnit, this.env.settings.angleUnit);
        }
      } else {
        break;
      }
    }
    return val;
  }

  private parsePrimary(): EvalValue {
    const p = this.peek();
    if (!p) throw new Error('Syntax ERROR');

    if (p.t === 'num') {
      this.consume();
      return p.val;
    }

    if (p.t === 'sexa') {
      this.consume();
      if (p.min >= 60 || p.sec >= 60) {
        // Casio actually accepts minutes/seconds >= 60 and converts cleanly, e.g. 0°90' = 1.5
      }
      const num = p.deg * 3600 + p.min * 60 + p.sec;
      const exRat = exactFromNumberString(num.toString());
      const ex = exRat ? exactDiv(exRat, exactFromInt(3600)) : null;
      return {
        ...exactOrDecScalar(ex, () => new Decimal(p.deg).plus(new Decimal(p.min).div(60)).plus(new Decimal(p.sec).div(3600))),
        displayOverride: 'sexagesimal',
      };
    }

    if (p.t === 'var') {
      this.consume();
      if (p.name === 'MatA' || p.name === 'MatB' || p.name === 'MatC' || p.name === 'MatAns') {
        if (this.env.mode !== 'MATRIX') throw new Error('Syntax ERROR');
        const m = this.env.matrices[p.name];
        if (!m || m.rows === 0 || m.cols === 0) throw new Error('Dimension ERROR');
        return { kind: 'matrix', dec: new Decimal(0), matrix: m };
      }
      if (p.name === 'VctA' || p.name === 'VctB' || p.name === 'VctC' || p.name === 'VctAns') {
        if (this.env.mode !== 'VECTOR') throw new Error('Syntax ERROR');
        const v = this.env.vectors[p.name];
        if (!v || v.values.length === 0) throw new Error('Dimension ERROR');
        return { kind: 'vector', dec: new Decimal(0), vector: v };
      }
      const v = this.env.vars[p.name];
      if (!v) return scalarVal(new Decimal(0), exactFromInt(0));
      return v;
    }

    if (p.t === 'lparen') {
      this.consume();
      if (!p.fn) {
        const inner = this.parseAddSub();
        if (this.peek()?.t === 'rparen') this.consume();
        return inner;
      }
      // Function call with optional multiple comma-separated args
      const args: EvalValue[] = [];
      if (this.peek()?.t !== 'rparen') {
        args.push(this.parseAddSub());
        while (this.peek()?.t === 'comma') {
          this.consume();
          args.push(this.parseAddSub());
        }
      }
      if (this.peek()?.t === 'rparen') this.consume();
      return evalFunctionCall(p.fn, args, this.env);
    }

    if (p.t === 'ast') {
      this.consume();
      return evalAstItem(p.item, this.env);
    }

    throw new Error('Syntax ERROR');
  }
}

function convertAngleUnit(val: EvalValue, src: AngleUnit, dst: AngleUnit): EvalValue {
  if (val.kind !== 'scalar') throw new Error('Math ERROR');
  if (src === dst) return val;
  const PI = Decimal.acos(-1);
  // Exact conversion when possible
  if (src === 'DEG' && dst === 'RAD') {
    const ex = val.exact && surdIsZero(val.exact.piPart) ? exactMul(val.exact, exactPi(rat(1n, 180n))) : null;
    return exactOrDecScalar(ex, () => val.dec.times(PI).div(180));
  }
  if (src === 'DEG' && dst === 'GRAD') {
    const ex = val.exact ? exactMul(val.exact, exactFromRat(rat(10n, 9n))) : null;
    return exactOrDecScalar(ex, () => val.dec.times(10).div(9));
  }
  if (src === 'RAD' && dst === 'DEG') {
    const ex = val.exact ? exactDiv(exactMul(val.exact, exactFromInt(180))!, exactPi()) : null;
    return exactOrDecScalar(ex, () => val.dec.times(180).div(PI));
  }
  if (src === 'RAD' && dst === 'GRAD') {
    const ex = val.exact ? exactDiv(exactMul(val.exact, exactFromInt(200))!, exactPi()) : null;
    return exactOrDecScalar(ex, () => val.dec.times(200).div(PI));
  }
  if (src === 'GRAD' && dst === 'DEG') {
    const ex = val.exact ? exactMul(val.exact, exactFromRat(rat(9n, 10n))) : null;
    return exactOrDecScalar(ex, () => val.dec.times(9).div(10));
  }
  // GRAD -> RAD
  const ex = val.exact && surdIsZero(val.exact.piPart) ? exactMul(val.exact, exactPi(rat(1n, 200n))) : null;
  return exactOrDecScalar(ex, () => val.dec.times(PI).div(200));
}

function negateVal(v: EvalValue): EvalValue {
  if (v.kind === 'scalar') {
    return scalarVal(v.dec.neg(), v.exact ? exactNeg(v.exact) : null);
  }
  if (v.kind === 'complex' && v.complex) {
    return {
      kind: 'complex',
      dec: new Decimal(0),
      complex: {
        re: v.complex.re.neg(),
        im: v.complex.im.neg(),
        exactRe: v.complex.exactRe ? exactNeg(v.complex.exactRe) : null,
        exactIm: v.complex.exactIm ? exactNeg(v.complex.exactIm) : null,
      },
    };
  }
  if (v.kind === 'matrix' && v.matrix) {
    return { kind: 'matrix', dec: new Decimal(0), matrix: matScale(v.matrix, -1) };
  }
  if (v.kind === 'vector' && v.vector) {
    return { kind: 'vector', dec: new Decimal(0), vector: { dim: v.vector.dim, values: v.vector.values.map((x) => -x) } };
  }
  throw new Error('Syntax ERROR');
}

function applyBinaryAddSub(a: EvalValue, b: EvalValue, op: '+' | '-', env: EvalEnv): EvalValue {
  if (a.kind === 'matrix' && b.kind === 'matrix' && a.matrix && b.matrix) {
    return { kind: 'matrix', dec: new Decimal(0), matrix: matAdd(a.matrix, b.matrix, op === '+' ? 1 : -1) };
  }
  if (a.kind === 'vector' && b.kind === 'vector' && a.vector && b.vector) {
    return { kind: 'vector', dec: new Decimal(0), vector: vctAdd(a.vector, b.vector, op === '+' ? 1 : -1) };
  }
  if (a.kind === 'complex' || b.kind === 'complex') {
    if (env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
    const ca = toComplex(a);
    const cb = toComplex(b);
    const sign = op === '+' ? 1 : -1;
    const re = op === '+' ? ca.re.plus(cb.re) : ca.re.minus(cb.re);
    const im = op === '+' ? ca.im.plus(cb.im) : ca.im.minus(cb.im);
    const exactRe = ca.exactRe && cb.exactRe ? (sign === 1 ? exactAdd(ca.exactRe, cb.exactRe) : exactSub(ca.exactRe, cb.exactRe)) : null;
    const exactIm = ca.exactIm && cb.exactIm ? (sign === 1 ? exactAdd(ca.exactIm, cb.exactIm) : exactSub(ca.exactIm, cb.exactIm)) : null;
    return { kind: 'complex', dec: re, complex: { re, im, exactRe, exactIm } };
  }
  if (a.kind === 'scalar' && b.kind === 'scalar') {
    return op === '+' ? makeScalarExactAdd(a, b) : makeScalarExactSub(a, b);
  }
  throw new Error('Syntax ERROR');
}

function applyBinaryMulDiv(a: EvalValue, b: EvalValue, op: string, env: EvalEnv): EvalValue {
  if (op === 'dot') {
    if (a.kind === 'vector' && b.kind === 'vector' && a.vector && b.vector) {
      const d = vctDot(a.vector, b.vector);
      return scalarVal(new Decimal(d), exactFromNumberString(d.toString()));
    }
    throw new Error('Syntax ERROR');
  }

  if (op === '×') {
    if (a.kind === 'matrix' && b.kind === 'matrix' && a.matrix && b.matrix) {
      return { kind: 'matrix', dec: new Decimal(0), matrix: matMul(a.matrix, b.matrix) };
    }
    if (a.kind === 'matrix' && b.kind === 'scalar' && a.matrix) {
      return { kind: 'matrix', dec: new Decimal(0), matrix: matScale(a.matrix, b.dec.toNumber()) };
    }
    if (a.kind === 'scalar' && b.kind === 'matrix' && b.matrix) {
      return { kind: 'matrix', dec: new Decimal(0), matrix: matScale(b.matrix, a.dec.toNumber()) };
    }
    if (a.kind === 'vector' && b.kind === 'vector' && a.vector && b.vector) {
      return { kind: 'vector', dec: new Decimal(0), vector: vctCross(a.vector, b.vector) };
    }
    if (a.kind === 'vector' && b.kind === 'scalar' && a.vector) {
      const k = b.dec.toNumber();
      return { kind: 'vector', dec: new Decimal(0), vector: { dim: a.vector.dim, values: a.vector.values.map((v) => v * k) } };
    }
    if (a.kind === 'scalar' && b.kind === 'vector' && b.vector) {
      const k = a.dec.toNumber();
      return { kind: 'vector', dec: new Decimal(0), vector: { dim: b.vector.dim, values: b.vector.values.map((v) => v * k) } };
    }
  }

  if (op === '÷') {
    if (a.kind === 'vector' && b.kind === 'scalar' && a.vector) {
      const k = b.dec.toNumber();
      if (k === 0) throw new Error('Math ERROR');
      return { kind: 'vector', dec: new Decimal(0), vector: { dim: a.vector.dim, values: a.vector.values.map((v) => v / k) } };
    }
    if (a.kind === 'matrix' && b.kind === 'scalar' && a.matrix) {
      const k = b.dec.toNumber();
      if (k === 0) throw new Error('Math ERROR');
      return { kind: 'matrix', dec: new Decimal(0), matrix: matScale(a.matrix, 1 / k) };
    }
  }

  if (a.kind === 'complex' || b.kind === 'complex') {
    if (env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
    const ca = toComplex(a);
    const cb = toComplex(b);
    if (op === '×') {
      const re = ca.re.times(cb.re).minus(ca.im.times(cb.im));
      const im = ca.re.times(cb.im).plus(ca.im.times(cb.re));
      let exactRe: ExactVal | null = null;
      let exactIm: ExactVal | null = null;
      if (ca.exactRe && ca.exactIm && cb.exactRe && cb.exactIm) {
        const ac = exactMul(ca.exactRe, cb.exactRe);
        const bd = exactMul(ca.exactIm, cb.exactIm);
        const ad = exactMul(ca.exactRe, cb.exactIm);
        const bc = exactMul(ca.exactIm, cb.exactRe);
        if (ac && bd) exactRe = exactSub(ac, bd);
        if (ad && bc) exactIm = exactAdd(ad, bc);
      }
      return { kind: 'complex', dec: re, complex: { re, im, exactRe, exactIm } };
    }
    if (op === '÷') {
      const den = cb.re.pow(2).plus(cb.im.pow(2));
      if (den.isZero()) throw new Error('Math ERROR');
      const re = ca.re.times(cb.re).plus(ca.im.times(cb.im)).div(den);
      const im = ca.im.times(cb.re).minus(ca.re.times(cb.im)).div(den);
      let exactRe: ExactVal | null = null;
      let exactIm: ExactVal | null = null;
      if (ca.exactRe && ca.exactIm && cb.exactRe && cb.exactIm) {
        const c2 = exactMul(cb.exactRe, cb.exactRe);
        const d2 = exactMul(cb.exactIm, cb.exactIm);
        const exDen = c2 && d2 ? exactAdd(c2, d2) : null;
        if (exDen) {
          const ac = exactMul(ca.exactRe, cb.exactRe);
          const bd = exactMul(ca.exactIm, cb.exactIm);
          const bc = exactMul(ca.exactIm, cb.exactRe);
          const ad = exactMul(ca.exactRe, cb.exactIm);
          const numRe = ac && bd ? exactAdd(ac, bd) : null;
          const numIm = bc && ad ? exactSub(bc, ad) : null;
          if (numRe) exactRe = exactDiv(numRe, exDen);
          if (numIm) exactIm = exactDiv(numIm, exDen);
        }
      }
      return { kind: 'complex', dec: re, complex: { re, im, exactRe, exactIm } };
    }
    throw new Error('Math ERROR');
  }

  if (a.kind !== 'scalar' || b.kind !== 'scalar') throw new Error('Syntax ERROR');
  if (op === '×') return makeScalarExactMul(a, b);
  if (op === '÷') return makeScalarExactDiv(a, b);
  if (op === 'nPr') {
    const val = nPrDec(a.dec.toNumber(), b.dec.toNumber());
    return scalarVal(val, exactFromNumberString(val.toFixed(0)));
  }
  if (op === 'nCr') {
    const val = nCrDec(a.dec.toNumber(), b.dec.toNumber());
    return scalarVal(val, exactFromNumberString(val.toFixed(0)));
  }
  if (op === 'mod') {
    if (b.dec.isZero()) throw new Error('Math ERROR');
    const q = a.dec.div(b.dec).floor();
    const r = a.dec.minus(q.times(b.dec));
    const ex = r.isInteger() ? exactFromInt(BigInt(r.toFixed(0))) : null;
    return scalarVal(r, ex);
  }
  if (op === 'divR') {
    if (b.dec.isZero()) throw new Error('Math ERROR');
    const q = a.dec.div(b.dec).trunc();
    const r = a.dec.minus(q.times(b.dec));
    return { kind: 'divrem', dec: q, divrem: { q, r } };
  }
  throw new Error('Syntax ERROR');
}

function makePolarComplex(rVal: EvalValue, thetaVal: EvalValue, unit: AngleUnit): EvalValue {
  if (rVal.kind !== 'scalar' || thetaVal.kind !== 'scalar') throw new Error('Math ERROR');
  const r = rVal.dec;
  const rad = thetaVal.dec.times(angleToRadFactor(unit));
  const cosD = Decimal.cos(rad);
  const sinD = Decimal.sin(rad);
  const re = r.times(cosD);
  const im = r.times(sinD);

  let exactRe: ExactVal | null = null;
  let exactIm: ExactVal | null = null;
  if (rVal.exact && thetaVal.exact) {
    const cEx = exactTrig('cos', thetaVal.exact, unit);
    const sEx = exactTrig('sin', thetaVal.exact, unit);
    if (cEx) exactRe = exactMul(rVal.exact, cEx);
    if (sEx) exactIm = exactMul(rVal.exact, sEx);
  }
  return {
    kind: 'complex',
    dec: re,
    complex: { re, im, exactRe, exactIm },
  };
}

function applyPower(base: EvalValue, exp: EvalValue, env: EvalEnv): EvalValue {
  if (base.kind === 'matrix' && base.matrix) {
    if (exp.kind !== 'scalar' || !exp.dec.isInteger()) throw new Error('Math ERROR');
    const e = exp.dec.toNumber();
    if (e === -1) return { kind: 'matrix', dec: new Decimal(0), matrix: matInv(base.matrix) };
    if (e === 2) return { kind: 'matrix', dec: new Decimal(0), matrix: matMul(base.matrix, base.matrix) };
    if (e === 3) return { kind: 'matrix', dec: new Decimal(0), matrix: matMul(matMul(base.matrix, base.matrix), base.matrix) };
    throw new Error('Math ERROR');
  }

  if (base.kind === 'complex' || exp.kind === 'complex') {
    if (env.mode !== 'CMPLX') throw new Error('Math ERROR');
    const cb = toComplex(base);
    if (exp.kind !== 'scalar' || !exp.dec.isInteger()) throw new Error('Math ERROR');
    const n = exp.dec.toNumber();
    if (Math.abs(n) > 3) {
      // Casio fx-991ES PLUS restricts complex integer powers to -1, 1, 2, 3, but polar power works cleanly for any integer!
      if (Math.abs(n) > 100) throw new Error('Math ERROR');
    }
    if (n === 0) {
      if (cb.re.isZero() && cb.im.isZero()) throw new Error('Math ERROR');
      return {
        kind: 'complex',
        dec: new Decimal(1),
        complex: { re: new Decimal(1), im: new Decimal(0), exactRe: exactFromInt(1), exactIm: exactFromInt(0) },
      };
    }
    let res: EvalValue = { kind: 'complex', dec: new Decimal(1), complex: { re: new Decimal(1), im: new Decimal(0), exactRe: exactFromInt(1), exactIm: exactFromInt(0) } };
    const absN = Math.abs(n);
    const stepVal: EvalValue = { kind: 'complex', dec: cb.re, complex: cb };
    for (let i = 0; i < absN; i++) {
      res = applyBinaryMulDiv(res, stepVal, '×', env);
    }
    if (n < 0) {
      res = applyBinaryMulDiv(scalarVal(new Decimal(1), exactFromInt(1)), res, '÷', env);
    }
    return res;
  }

  if (base.kind !== 'scalar' || exp.kind !== 'scalar') throw new Error('Syntax ERROR');
  if (base.dec.isZero() && exp.dec.lte(0)) throw new Error('Math ERROR');

  // Negative base with fractional exponent
  if (base.dec.isNegative() && !exp.dec.isInteger()) {
    // Check if denominator is odd rational (e.g. (-8)^(1/3))
    const expRat = exp.exact && surdIsZero(exp.exact.piPart) ? surdIsRat(exp.exact.constPart) : null;
    if (expRat && expRat.d % 2n === 1n) {
      const mag = base.dec.abs().pow(exp.dec);
      const sign = expRat.n % 2n === 0n ? 1 : -1;
      const ex = base.exact && exp.exact ? exactRationalPow(base.exact, exp.exact) : null;
      return exactOrDecScalar(ex, () => (sign < 0 ? mag.neg() : mag));
    }
    throw new Error('Math ERROR');
  }

  const ex = base.exact && exp.exact ? exactRationalPow(base.exact, exp.exact) : null;
  return exactOrDecScalar(ex, () => {
    const r = base.dec.pow(exp.dec);
    if (!r.isFinite()) throw new Error('Math ERROR');
    return r;
  });
}

function evalFunctionCall(fn: string, args: EvalValue[], env: EvalEnv): EvalValue {
  const angleFactor = angleToRadFactor(env.settings.angleUnit);
  const invAngleFactor = radToAngleFactor(env.settings.angleUnit);

  if (fn === 'det') {
    if (args.length !== 1 || args[0].kind !== 'matrix' || !args[0].matrix) throw new Error('Syntax ERROR');
    const d = matDet(args[0].matrix);
    return scalarVal(new Decimal(d), exactFromNumberString(d.toString()));
  }
  if (fn === 'Trn') {
    if (args.length !== 1 || args[0].kind !== 'matrix' || !args[0].matrix) throw new Error('Syntax ERROR');
    return { kind: 'matrix', dec: new Decimal(0), matrix: matTrn(args[0].matrix) };
  }
  if (fn === 'Conjg') {
    if (args.length !== 1 || env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
    const c = toComplex(args[0]);
    return {
      kind: 'complex',
      dec: c.re,
      complex: { re: c.re, im: c.im.neg(), exactRe: c.exactRe, exactIm: c.exactIm ? exactNeg(c.exactIm) : null },
    };
  }
  if (fn === 'arg') {
    if (args.length !== 1 || env.mode !== 'CMPLX') throw new Error('Syntax ERROR');
    const c = toComplex(args[0]);
    if (c.re.isZero() && c.im.isZero()) throw new Error('Math ERROR');
    const theta = Decimal.atan2(c.im, c.re).times(invAngleFactor);
    return scalarVal(theta, null);
  }
  if (fn === 'Abs') {
    if (args.length !== 1) throw new Error('Syntax ERROR');
    const v = args[0];
    if (v.kind === 'complex' && v.complex) {
      const magSq = v.complex.re.pow(2).plus(v.complex.im.pow(2));
      let exMag: ExactVal | null = null;
      if (v.complex.exactRe && v.complex.exactIm) {
        const a2 = exactMul(v.complex.exactRe, v.complex.exactRe);
        const b2 = exactMul(v.complex.exactIm, v.complex.exactIm);
        const sum = a2 && b2 ? exactAdd(a2, b2) : null;
        if (sum) exMag = exactSqrt(sum);
      }
      return exactOrDecScalar(exMag, () => magSq.sqrt());
    }
    if (v.kind === 'vector' && v.vector) {
      const m = vctMag(v.vector);
      return scalarVal(new Decimal(m), null);
    }
    if (v.kind === 'scalar') {
      const ex = v.exact ? (v.dec.isNegative() ? exactNeg(v.exact) : v.exact) : null;
      return scalarVal(v.dec.abs(), ex);
    }
    throw new Error('Syntax ERROR');
  }

  if (fn === 'Pol') {
    if (args.length !== 2 || args[0].kind !== 'scalar' || args[1].kind !== 'scalar') throw new Error('Syntax ERROR');
    const x = args[0].dec;
    const y = args[1].dec;
    const r = x.pow(2).plus(y.pow(2)).sqrt();
    const theta = r.isZero() ? new Decimal(0) : Decimal.atan2(y, x).times(invAngleFactor);
    env.onAssignVar?.('X', scalarVal(r, null));
    env.onAssignVar?.('Y', scalarVal(theta, null));
    return { kind: 'polrec', dec: r, polrec: { label1: 'r', val1: r, label2: 'θ', val2: theta } };
  }

  if (fn === 'Rec') {
    if (args.length !== 2 || args[0].kind !== 'scalar' || args[1].kind !== 'scalar') throw new Error('Syntax ERROR');
    const r = args[0].dec;
    const rad = args[1].dec.times(angleFactor);
    const x = r.times(Decimal.cos(rad));
    const y = r.times(Decimal.sin(rad));
    env.onAssignVar?.('X', scalarVal(x, null));
    env.onAssignVar?.('Y', scalarVal(y, null));
    return { kind: 'polrec', dec: x, polrec: { label1: 'X', val1: x, label2: 'Y', val2: y } };
  }

  if (fn === 'RanInt#') {
    if (args.length !== 2 || args[0].kind !== 'scalar' || args[1].kind !== 'scalar') throw new Error('Syntax ERROR');
    const a = args[0].dec.toNumber();
    const b = args[1].dec.toNumber();
    if (!Number.isInteger(a) || !Number.isInteger(b) || a > b) throw new Error('Math ERROR');
    const r = Math.floor(Math.random() * (b - a + 1)) + a;
    return scalarVal(new Decimal(r), exactFromInt(r));
  }

  if (fn === 'gcd' || fn === 'lcm') {
    if (args.length < 2) throw new Error('Syntax ERROR');
    const nums = args.map((arg) => {
      if (arg.kind !== 'scalar' || !arg.dec.isInteger()) throw new Error('Math ERROR');
      return BigInt(arg.dec.toFixed(0));
    });
    const absB = (x: bigint) => (x < 0n ? -x : x);
    const gcd2 = (x: bigint, y: bigint) => {
      let a0 = absB(x);
      let b0 = absB(y);
      while (b0 !== 0n) {
        const tmp = a0 % b0;
        a0 = b0;
        b0 = tmp;
      }
      return a0;
    };
    if (fn === 'gcd') {
      if (nums.every((x) => x === 0n)) throw new Error('Math ERROR');
      const g = nums.reduce((acc, v) => gcd2(acc, v));
      return scalarVal(new Decimal(g.toString()), exactFromInt(g));
    }
    // lcm
    const l = nums.reduce((acc, v) => {
      if (acc === 0n || v === 0n) return 0n;
      return absB((acc / gcd2(acc, v)) * v);
    });
    return scalarVal(new Decimal(l.toString()), exactFromInt(l));
  }

  if (fn.startsWith('stat:')) {
    const key = fn.slice(5);
    if (args.length !== 1 || args[0].kind !== 'scalar' || !env.statFuncs) throw new Error('Syntax ERROR');
    const res = env.statFuncs.evalStatFn(key, args[0].dec.toNumber());
    return scalarVal(new Decimal(res), null);
  }

  if (args.length !== 1) throw new Error('Syntax ERROR');
  const a = args[0];
  if (a.kind !== 'scalar') throw new Error('Math ERROR');

  if (fn === 'sin' || fn === 'cos' || fn === 'tan' || fn === 'cot') {
    const ex = a.exact ? exactTrig(fn, a.exact, env.settings.angleUnit) : null;
    return exactOrDecScalar(ex, () => {
      const degEquiv = env.settings.angleUnit === 'DEG' ? a.dec : env.settings.angleUnit === 'GRAD' ? a.dec.times(0.9) : a.dec.times(180).div(Decimal.acos(-1));
      if (fn === 'tan') {
        const mod180 = degEquiv.mod(180).abs();
        if (mod180.minus(90).abs().lt(new Decimal('1e-12'))) throw new Error('Math ERROR');
      }
      if (fn === 'cot') {
        const mod180 = degEquiv.mod(180).abs();
        if (mod180.lt(new Decimal('1e-12')) || mod180.minus(180).abs().lt(new Decimal('1e-12'))) throw new Error('Math ERROR');
      }
      const rad = a.dec.times(angleFactor);
      const val =
        fn === 'sin'
          ? Decimal.sin(rad)
          : fn === 'cos'
            ? Decimal.cos(rad)
            : fn === 'tan'
              ? Decimal.tan(rad)
              : new Decimal(1).div(Decimal.tan(rad));
      return val.abs().lt(new Decimal('1e-14')) ? new Decimal(0) : val;
    });
  }

  if (fn === 'asin' || fn === 'acos' || fn === 'atan' || fn === 'acot') {
    if ((fn === 'asin' || fn === 'acos') && a.dec.abs().gt(1)) throw new Error('Math ERROR');
    const ex = a.exact ? exactInvTrig(fn, a.exact, env.settings.angleUnit) : null;
    return exactOrDecScalar(ex, () => {
      let rad: Decimal;
      if (fn === 'acot') {
        rad = a.dec.isZero()
          ? Decimal.acos(-1).div(2)
          : Decimal.atan(new Decimal(1).div(a.dec));
        if (a.dec.isNegative()) rad = rad.plus(Decimal.acos(-1));
      } else {
        rad = fn === 'asin' ? Decimal.asin(a.dec) : fn === 'acos' ? Decimal.acos(a.dec) : Decimal.atan(a.dec);
      }
      return rad.times(invAngleFactor);
    });
  }

  if (fn === 'ceil') {
    const c = a.dec.ceil();
    return scalarVal(c, c.isFinite() ? exactFromInt(BigInt(c.toFixed(0))) : null);
  }
  if (fn === 'floor') {
    const f = a.dec.floor();
    return scalarVal(f, f.isFinite() ? exactFromInt(BigInt(f.toFixed(0))) : null);
  }

  if (fn === 'sinh') return scalarVal(Decimal.sinh(a.dec), null);
  if (fn === 'cosh') return scalarVal(Decimal.cosh(a.dec), null);
  if (fn === 'tanh') return scalarVal(Decimal.tanh(a.dec), null);
  if (fn === 'asinh') return scalarVal(Decimal.asinh(a.dec), null);
  if (fn === 'acosh') {
    if (a.dec.lt(1)) throw new Error('Math ERROR');
    return scalarVal(Decimal.acosh(a.dec), null);
  }
  if (fn === 'atanh') {
    if (a.dec.abs().gte(1)) throw new Error('Math ERROR');
    return scalarVal(Decimal.atanh(a.dec), null);
  }

  if (fn === 'ln') {
    if (a.dec.lte(0)) throw new Error('Math ERROR');
    if (a.dec.eq(1)) return scalarVal(new Decimal(0), exactFromInt(0));
    return scalarVal(Decimal.ln(a.dec), null);
  }
  if (fn === 'log') {
    if (a.dec.lte(0)) throw new Error('Math ERROR');
    // Check exact power of 10
    const ex = evalExactLog(exactFromInt(10), a.exact ?? null);
    return exactOrDecScalar(ex, () => Decimal.log10(a.dec));
  }
  if (fn === 'exp') {
    if (a.dec.isZero()) return scalarVal(new Decimal(1), exactFromInt(1));
    return scalarVal(Decimal.exp(a.dec), null);
  }
  if (fn === 'tenPow') {
    const ex = a.exact && surdIsZero(a.exact.piPart) ? exactRationalPow(exactFromInt(10), a.exact) : null;
    return exactOrDecScalar(ex, () => new Decimal(10).pow(a.dec));
  }

  throw new Error('Syntax ERROR');
}

function evalExactLog(base: ExactVal, arg: ExactVal | null): ExactVal | null {
  if (!arg) return null;
  if (!surdIsZero(base.piPart) || !surdIsZero(arg.piPart)) return null;
  const br = surdIsRat(base.constPart);
  const ar = surdIsRat(arg.constPart);
  if (!br || !ar || br.d !== 1n || br.n <= 1n) return null;
  if (ar.n === 1n && ar.d === 1n) return exactFromInt(0);
  if (ar.n <= 0n || ar.d <= 0n) return null;

  // Check if both br and ar are integer powers of a shared root g (handles log_4(8) = 3/2, log_2(1/8) = -3)
  const b = br.n;
  const findPower = (target: bigint, root: bigint): number | null => {
    if (target === 1n) return 0;
    let p = 1n;
    for (let k = 1; k <= 30; k++) {
      p *= root;
      if (p === target) return k;
      if (p > target) break;
    }
    return null;
  };

  for (let g = 2n; g <= b; g++) {
    if (g > 1000n) break;
    const kb = findPower(b, g);
    if (kb === null) continue;
    if (ar.d === 1n) {
      const ka = findPower(ar.n, g);
      if (ka !== null) return exactFromRat(rat(BigInt(ka), BigInt(kb)));
    } else if (ar.n === 1n) {
      const ka = findPower(ar.d, g);
      if (ka !== null) return exactFromRat(rat(-BigInt(ka), BigInt(kb)));
    }
  }
  return null;
}

function evalAstItem(item: ExprItem, env: EvalEnv): EvalValue {
  switch (item.kind) {
    case 'frac': {
      const n = evalSlotInternal(item.num, env);
      const d = evalSlotInternal(item.den, env);
      return applyBinaryMulDiv(n, d, '÷', env);
    }
    case 'mixedfrac': {
      const w = evalSlotInternal(item.whole, env);
      const n = evalSlotInternal(item.num, env);
      const d = evalSlotInternal(item.den, env);
      const frac = makeScalarExactDiv(n, d);
      if (w.kind !== 'scalar' || frac.kind !== 'scalar') throw new Error('Math ERROR');
      if (w.dec.isNegative()) return makeScalarExactSub(w, frac);
      return makeScalarExactAdd(w, frac);
    }
    case 'sqrt': {
      const r = evalSlotInternal(item.rad, env);
      if (r.kind !== 'scalar') throw new Error('Math ERROR');
      if (r.dec.isNegative()) {
        if (env.mode === 'CMPLX') {
          const posEx = r.exact ? exactSqrt(exactNeg(r.exact)) : null;
          const im = r.dec.neg().sqrt();
          return {
            kind: 'complex',
            dec: new Decimal(0),
            complex: { re: new Decimal(0), im, exactRe: exactFromInt(0), exactIm: posEx },
          };
        }
        throw new Error('Math ERROR');
      }
      const ex = r.exact ? exactSqrt(r.exact) : null;
      return exactOrDecScalar(ex, () => r.dec.sqrt());
    }
    case 'nroot': {
      const idx = evalSlotInternal(item.idx, env);
      const rad = evalSlotInternal(item.rad, env);
      if (idx.kind !== 'scalar' || rad.kind !== 'scalar') throw new Error('Math ERROR');
      if (idx.dec.isZero()) throw new Error('Math ERROR');
      if (idx.dec.eq(3)) {
        const ex = rad.exact ? exactCbrt(rad.exact) : null;
        return exactOrDecScalar(ex, () => {
          const s = rad.dec.isNegative() ? -1 : 1;
          const v = rad.dec.abs().pow(new Decimal(1).div(3));
          return s < 0 ? v.neg() : v;
        });
      }
      const invExp = makeScalarExactDiv(scalarVal(new Decimal(1), exactFromInt(1)), idx);
      return applyPower(rad, invExp, env);
    }
    case 'pow': {
      const base = evalSlotInternal(item.base, env);
      const exp = evalSlotInternal(item.exp, env);
      return applyPower(base, exp, env);
    }
    case 'logbase': {
      const base = evalSlotInternal(item.base, env);
      const arg = evalSlotInternal(item.arg, env);
      if (base.kind !== 'scalar' || arg.kind !== 'scalar') throw new Error('Math ERROR');
      if (base.dec.lte(0) || base.dec.eq(1) || arg.dec.lte(0)) throw new Error('Math ERROR');
      const ex = evalExactLog(base.exact ?? null!, arg.exact ?? null);
      return exactOrDecScalar(ex, () => Decimal.ln(arg.dec).div(Decimal.ln(base.dec)));
    }
    case 'abs': {
      const inner = evalSlotInternal(item.inner, env);
      return evalFunctionCall('Abs', [inner], env);
    }
    case 'integral': {
      const a = evalSlotInternal(item.lower, env);
      const b = evalSlotInternal(item.upper, env);
      if (a.kind !== 'scalar' || b.kind !== 'scalar') throw new Error('Math ERROR');
      const res = integrateGaussKronrod((x) => evalFnWithX(item.fn, x, env), a.dec.toNumber(), b.dec.toNumber());
      const snapped = Math.abs(res) < 1e-13 ? 0 : res;
      return scalarVal(new Decimal(snapped), null);
    }
    case 'deriv': {
      const at = evalSlotInternal(item.at, env);
      if (at.kind !== 'scalar') throw new Error('Math ERROR');
      const res = numericDerivative((x) => evalFnWithX(item.fn, x, env), at.dec.toNumber());
      const snapped = Math.abs(res) < 1e-11 ? 0 : res;
      return scalarVal(new Decimal(snapped), null);
    }
    case 'sum': {
      const s = evalSlotInternal(item.start, env);
      const e = evalSlotInternal(item.end, env);
      if (s.kind !== 'scalar' || e.kind !== 'scalar') throw new Error('Math ERROR');
      const start = Math.ceil(s.dec.toNumber());
      const end = Math.floor(e.dec.toNumber());
      if (end - start > 50000) throw new Error('Math ERROR');
      let sum = new Decimal(0);
      let exSum: ExactVal | null = exactFromInt(0);
      const canExact = end - start <= 60;
      for (let k = start; k <= end; k++) {
        const v = evalSlotWithX(item.fn, k, env);
        sum = sum.plus(v.dec);
        if (canExact && exSum && v.exact) {
          exSum = exactAdd(exSum, v.exact);
        } else {
          exSum = null;
        }
      }
      return exactOrDecScalar(exSum, () => sum);
    }
    case 'prod': {
      const s = evalSlotInternal(item.start, env);
      const e = evalSlotInternal(item.end, env);
      if (s.kind !== 'scalar' || e.kind !== 'scalar') throw new Error('Math ERROR');
      const start = Math.ceil(s.dec.toNumber());
      const end = Math.floor(e.dec.toNumber());
      if (end - start > 50000) throw new Error('Math ERROR');
      let prod = new Decimal(1);
      let exProd: ExactVal | null = exactFromInt(1);
      const canExact = end - start <= 30;
      for (let k = start; k <= end; k++) {
        const v = evalSlotWithX(item.fn, k, env);
        prod = prod.times(v.dec);
        if (canExact && exProd && v.exact) {
          exProd = exactMul(exProd, v.exact);
        } else {
          exProd = null;
        }
      }
      return exactOrDecScalar(exProd, () => prod);
    }
    case 'limit': {
      const toVal = evalSlotInternal(item.to, env);
      if (toVal.kind !== 'scalar') throw new Error('Math ERROR');
      const target = toVal.dec.toNumber();
      const lim = evalNumericalLimit((x) => evalFnWithX(item.fn, x, env), target);
      if (!Number.isFinite(lim)) throw new Error('Math ERROR');
      const snapped = Math.abs(lim) < 1e-11 ? 0 : Math.abs(lim - Math.round(lim)) < 1e-8 ? Math.round(lim) : lim;
      const ex = Number.isInteger(snapped) ? exactFromInt(snapped) : null;
      return scalarVal(new Decimal(snapped), ex);
    }
    default:
      throw new Error('Syntax ERROR');
  }
}

function applyConversion(val: EvalValue, code: number): EvalValue {
  if (val.kind !== 'scalar') throw new Error('Math ERROR');
  const conv = CASIO_CONVERSIONS.find((c) => c.code === code);
  if (!conv) throw new Error('Syntax ERROR');
  if (conv.formula === 'F_TO_C') {
    // (F - 32) * 5 / 9
    const ex = val.exact ? exactMul(exactSub(val.exact, exactFromInt(32)) ?? val.exact, exactFromRat(rat(5n, 9n))) : null;
    return exactOrDecScalar(ex, () => val.dec.minus(32).times(5).div(9));
  }
  if (conv.formula === 'C_TO_F') {
    // C * 9 / 5 + 32
    const ex = val.exact ? exactAdd(exactMul(val.exact, exactFromRat(rat(9n, 5n))) ?? val.exact, exactFromInt(32)) : null;
    return exactOrDecScalar(ex, () => val.dec.times(9).div(5).plus(32));
  }
  const fDec = new Decimal(conv.factor!);
  const fEx = exactFromNumberString(conv.factor!);
  const ex = val.exact && fEx ? exactMul(val.exact, fEx) : null;
  return exactOrDecScalar(ex, () => val.dec.times(fDec));
}

function evalSlotWithX(slot: Slot, x: number, env: EvalEnv): EvalValue {
  const ex = Number.isInteger(x) ? exactFromInt(x) : exactFromNumberString(x.toString());
  const localEnv: EvalEnv = {
    ...env,
    vars: { ...env.vars, X: scalarVal(new Decimal(x), ex) },
  };
  return evalSlotInternal(slot, localEnv);
}

export function evalFnWithX(slot: Slot, x: number, env: EvalEnv): number {
  const v = evalSlotWithX(slot, x, env);
  if (v.kind !== 'scalar') throw new Error('Math ERROR');
  return v.dec.toNumber();
}

// 15-point Gauss-Kronrod G7-K15 quadrature nodes and weights on [-1, 1]
const GK_X = [
  0.0,
  0.2077849550078985, 0.4058451513773972, 0.5860872354676911,
  0.7415311855993944, 0.8648644233597691, 0.9491079123427585, 0.9914553711208126,
];
const GK_W15 = [
  0.2094821410847278,
  0.2044329400752989, 0.1903505780647854, 0.1690047266392679,
  0.1406532597155259, 0.1047900103222502, 0.0630920926299785, 0.0229353220105292,
];
const GK_W7 = [
  0.4179591836734694,
  0.0, 0.3818300505051189, 0.0,
  0.2797053914892766, 0.0, 0.1294849661688697, 0.0,
];

function gk15(f: (x: number) => number, a: number, b: number): { val: number; err: number } {
  const mid = 0.5 * (a + b);
  const half = 0.5 * (b - a);
  const f0 = f(mid);
  let res15 = GK_W15[0] * f0;
  let res7 = GK_W7[0] * f0;
  for (let i = 1; i < GK_X.length; i++) {
    const dx = half * GK_X[i];
    const fSum = f(mid - dx) + f(mid + dx);
    res15 += GK_W15[i] * fSum;
    if (GK_W7[i] !== 0) res7 += GK_W7[i] * fSum;
  }
  const val = res15 * half;
  const err = Math.abs(val - res7 * half);
  return { val, err };
}

export function integrateGaussKronrod(f: (x: number) => number, a: number, b: number): number {
  if (a === b) return 0;
  const sign = a > b ? -1 : 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const tol = 1e-10;

  const recurse = (l: number, r: number, depth: number): number => {
    const { val, err } = gk15(f, l, r);
    if (!Number.isFinite(val)) throw new Error('Math ERROR');
    if (err <= tol * Math.max(1, Math.abs(val)) || depth >= 10) return val;
    const m = 0.5 * (l + r);
    return recurse(l, m, depth + 1) + recurse(m, r, depth + 1);
  };

  return sign * recurse(lo, hi, 0);
}

export function numericDerivative(f: (x: number) => number, x: number): number {
  const h = Math.max(1e-5, Math.abs(x) * 1e-5);
  const d1 = (f(x + h) - f(x - h)) / (2 * h);
  const d2 = (f(x + h / 2) - f(x - h / 2)) / h;
  const rich = (4 * d2 - d1) / 3;
  if (!Number.isFinite(rich)) throw new Error('Math ERROR');
  return rich;
}

export function evalNumericalLimit(f: (x: number) => number, target: number): number {
  if (!Number.isFinite(target)) {
    const sign = target > 0 ? 1 : -1;
    const v1 = f(sign * 1e4);
    const v2 = f(sign * 1e5);
    const v3 = f(sign * 1e6);
    if (!Number.isFinite(v3)) throw new Error('Math ERROR');
    if (Math.abs(v3 - v2) < 1e-4 || Math.abs(v3 - v1) < 1e-3) return v3;
    throw new Error('Math ERROR');
  }
  const eps = 1e-6;
  const l1 = f(target - 1e-5);
  const l2 = f(target - eps);
  const r1 = f(target + 1e-5);
  const r2 = f(target + eps);
  if (!Number.isFinite(l2) || !Number.isFinite(r2)) throw new Error('Math ERROR');
  if (Math.abs(l2 - r2) > 1e-3 * Math.max(1, Math.abs(l2))) {
    throw new Error('Math ERROR');
  }
  const avg = 0.5 * (l2 + r2);
  if (Math.abs(avg - 0.5 * (l1 + r1)) < 1e-3 * Math.max(1, Math.abs(avg))) return avg;
  return avg;
}

/**
 * Evaluates a Slot expression cleanly.
 */
export function evalSlotInternal(slot: Slot, env: EvalEnv): EvalValue {
  const toks = tokenizeSlot(slot, env);
  const parser = new Parser(toks, env);
  return parser.parseTop();
}

export function evaluateSlot(slot: Slot, env: EvalEnv): EvalValue {
  return evalSlotInternal(slot, env);
}

/**
 * Casio SOLVE (Newton-Raphson + Secant) on an equation slot (supports '=' inside slot or LHS = 0).
 */
export function solveEquationSlot(
  slot: Slot,
  initialGuess: number,
  env: EvalEnv
): { x: number; residual: number } {
  const eqIdx = slot.items.findIndex((it) => it.kind === 'char' && it.ch === '=');
  let f: (x: number) => number;
  if (eqIdx >= 0) {
    const lhs: Slot = { id: 'lhs', items: slot.items.slice(0, eqIdx) };
    const rhs: Slot = { id: 'rhs', items: slot.items.slice(eqIdx + 1) };
    f = (x: number) => evalFnWithX(lhs, x, env) - evalFnWithX(rhs, x, env);
  } else {
    f = (x: number) => evalFnWithX(slot, x, env);
  }

  let x = Number.isFinite(initialGuess) ? initialGuess : 1;
  for (let iter = 0; iter < 80; iter++) {
    const fx = f(x);
    if (!Number.isFinite(fx)) throw new Error('Can’t Solve');
    if (Math.abs(fx) < 1e-12) return { x, residual: fx };
    const dfx = numericDerivative(f, x);
    if (!Number.isFinite(dfx) || Math.abs(dfx) < 1e-14) {
      x += 0.1;
      continue;
    }
    let step = fx / dfx;
    // Damping for stability
    if (Math.abs(step) > 100) step = Math.sign(step) * 100;
    const xNext = x - step;
    if (Math.abs(xNext - x) < 1e-12 && Math.abs(f(xNext)) < 1e-8) {
      return { x: xNext, residual: f(xNext) };
    }
    x = xNext;
  }
  const finalRes = f(x);
  if (Math.abs(finalRes) > 1e-4) throw new Error('Can’t Solve');
  return { x, residual: finalRes };
}

export function formatComplexOutput(
  c: ComplexVal,
  mode: ComplexDisplay,
  settings: CalcSettings,
  engShift: number = 0,
  preferExact: boolean = false
): string {
  const fmt = (d: Decimal) =>
    engShift !== 0
      ? formatEngineering(d, engShift).text
      : formatDecimalCasio(d, settings.numberFormat).text;

  if (mode === 'r<theta') {
    const r = c.re.pow(2).plus(c.im.pow(2)).sqrt();
    const factor = radToAngleFactor(settings.angleUnit);
    const theta = r.isZero() ? new Decimal(0) : Decimal.atan2(c.im, c.re).times(factor);
    return `${fmt(r)}∠${fmt(theta)}`;
  }

  const reSnap = c.re.abs().lt(new Decimal('1e-13')) ? new Decimal(0) : c.re;
  const imSnap = c.im.abs().lt(new Decimal('1e-13')) ? new Decimal(0) : c.im;
  if (imSnap.isZero()) {
    if (preferExact && c.exactRe && engShift === 0 && settings.displayMode === 'MthIO') {
      return exactToText(c.exactRe, settings.fractionFormat);
    }
    return fmt(reSnap);
  }

  const formatPart = (d: Decimal, ex: ExactVal | null | undefined): string => {
    if (preferExact && ex && engShift === 0 && settings.displayMode === 'MthIO') {
      return exactToText(ex, settings.fractionFormat);
    }
    return fmt(d);
  };

  if (reSnap.isZero()) {
    if (imSnap.eq(1)) return 'i';
    if (imSnap.eq(-1)) return '-i';
    return `${formatPart(imSnap, c.exactIm)}i`;
  }

  const reStr = formatPart(reSnap, c.exactRe);
  const imNeg = imSnap.isNegative();
  const absIm = imSnap.abs();
  let imStr = '';
  if (!absIm.eq(1)) {
    const absEx = c.exactIm ? (imNeg ? exactNeg(c.exactIm) : c.exactIm) : null;
    imStr = formatPart(absIm, absEx);
  }
  return `${reStr}${imNeg ? '-' : '+'}${imStr}i`;
}

export function formatEvalResultText(
  val: EvalValue,
  settings: CalcSettings,
  preferExact: boolean,
  engShift: number = 0,
  forceSexagesimal: boolean = false
): string {
  const fmt = (d: Decimal) =>
    engShift !== 0
      ? formatEngineering(d, engShift).text
      : formatDecimalCasio(d, settings.numberFormat).text;

  if (val.kind === 'divrem' && val.divrem) {
    return `${fmt(val.divrem.q)}, R=${fmt(val.divrem.r)}`;
  }
  if (val.kind === 'polrec' && val.polrec) {
    return `${val.polrec.label1}=${fmt(val.polrec.val1)}, ${val.polrec.label2}=${fmt(val.polrec.val2)}`;
  }
  if (val.kind === 'complex' && val.complex) {
    const disp = val.displayOverride === 'r<theta' || val.displayOverride === 'a+bi'
      ? val.displayOverride
      : settings.complexDisplay;
    return formatComplexOutput(val.complex, disp, settings, engShift, preferExact);
  }
  if (forceSexagesimal || val.displayOverride === 'sexagesimal') {
    return formatSexagesimal(val.dec);
  }
  if (preferExact && val.exact && settings.displayMode === 'MthIO' && engShift === 0) {
    return exactToText(val.exact, settings.fractionFormat);
  }
  return fmt(val.dec);
}
