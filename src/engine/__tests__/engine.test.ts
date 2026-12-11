import Decimal from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { createSlot } from '../ast';
import { evaluateBaseN, formatBaseN } from '../basen';
import { solveCubic, solveLinear2x2, solveLinear3x3, solveQuadratic } from '../eqn';
import { evaluateSlot, formatEvalResultText, solveEquationSlot, type EvalEnv } from '../evaluator';
import { exactToText, serializeExact } from '../exact';
import { computeStatSummary, evalStatFunction } from '../stat';
import { generateFunctionTable } from '../table';
import type { CalcSettings, ExprItem, Slot } from '../../types/calculator';

function defaultSettings(overrides: Partial<CalcSettings> = {}): CalcSettings {
  return {
    angleUnit: 'DEG',
    displayMode: 'MthIO',
    fractionFormat: 'd/c',
    complexDisplay: 'a+bi',
    numberFormat: { kind: 'NORM', variant: 1 },
    statFreq: false,
    theme: 'classic',
    haptics: true,
    contrast: 5,
    ...overrides,
  };
}

function defaultEnv(overrides: Partial<EvalEnv> = {}): EvalEnv {
  return {
    mode: 'COMP',
    settings: defaultSettings(),
    vars: {},
    matrices: {
      MatA: { rows: 2, cols: 2, values: [[1, 2], [3, 4]] },
      MatB: { rows: 2, cols: 2, values: [[2, 0], [1, 2]] },
      MatC: { rows: 0, cols: 0, values: [] },
      MatAns: { rows: 0, cols: 0, values: [] },
    },
    vectors: {
      VctA: { dim: 3, values: [1, 2, 3] },
      VctB: { dim: 3, values: [4, 5, 6] },
      VctC: { dim: 2, values: [3, 4] },
      VctAns: { dim: 3, values: [0, 0, 0] },
    },
    ...overrides,
  };
}

function chars(s: string): ExprItem[] {
  return [...s].map((ch) => ({ kind: 'char', ch }));
}

describe('Exact Natural-V.P.A.M. & COMP evaluation', () => {
  it('computes exact rational fractions and S<=>D decimal', () => {
    // 1/2 + 1/3 = 5/6
    const slot = createSlot([
      { kind: 'frac', num: createSlot(chars('1')), den: createSlot(chars('2')) },
      { kind: 'char', ch: '+' },
      { kind: 'frac', num: createSlot(chars('1')), den: createSlot(chars('3')) },
    ]);
    const res = evaluateSlot(slot, defaultEnv());
    expect(exactToText(res.exact!, 'd/c')).toBe('5/6');
    expect(res.dec.toFixed(4)).toBe('0.8333');
  });

  it('simplifies surds and rationalizes denominators', () => {
    // sqrt(8) + sqrt(2) = 3*sqrt(2)
    const s1 = createSlot([
      { kind: 'sqrt', rad: createSlot(chars('8')) },
      { kind: 'char', ch: '+' },
      { kind: 'sqrt', rad: createSlot(chars('2')) },
    ]);
    const r1 = evaluateSlot(s1, defaultEnv());
    expect(exactToText(r1.exact!)).toBe('3√(2)');

    // 1 / (1 + sqrt(2)) = sqrt(2) - 1
    const s2 = createSlot([
      {
        kind: 'frac',
        num: createSlot(chars('1')),
        den: createSlot([...chars('1+'), { kind: 'sqrt', rad: createSlot(chars('2')) }]),
      },
    ]);
    const r2 = evaluateSlot(s2, defaultEnv());
    expect(r2.dec.toFixed(6)).toBe(new Decimal(2).sqrt().minus(1).toFixed(6));
    expect(exactToText(r2.exact!)).toContain('√(2)');
  });

  it('computes exact trig values in DEG and RAD', () => {
    // sin(60) in DEG -> √(3)/2
    const sDeg = createSlot([{ kind: 'token', label: 'sin(', fn: 'sin' }, ...chars('60)')]);
    const rDeg = evaluateSlot(sDeg, defaultEnv());
    expect(exactToText(rDeg.exact!)).toBe('√(3)/2');

    // sin(pi/4) in RAD -> √(2)/2
    const sRad = createSlot([
      { kind: 'token', label: 'sin(', fn: 'sin' },
      { kind: 'frac', num: createSlot(chars('π')), den: createSlot(chars('4')) },
      { kind: 'char', ch: ')' },
    ]);
    const rRad = evaluateSlot(sRad, defaultEnv({ settings: defaultSettings({ angleUnit: 'RAD' }) }));
    expect(exactToText(rRad.exact!)).toBe('√(2)/2');
  });

  it('follows Casio 6÷2(1+2) = 1 vs 6÷2×(1+2) = 9 implied multiplication precedence', () => {
    const implicit = createSlot(chars('6÷2(1+2)'));
    const explicit = createSlot(chars('6÷2×(1+2)'));
    expect(evaluateSlot(implicit, defaultEnv()).dec.toNumber()).toBe(1);
    expect(evaluateSlot(explicit, defaultEnv()).dec.toNumber()).toBe(9);
  });

  it('evaluates definite integral, derivative, summation, and SOLVE', () => {
    // ∫_0^1 X^2 dX = 1/3
    const integ = createSlot([
      {
        kind: 'integral',
        fn: createSlot([{ kind: 'pow', base: createSlot(chars('X')), exp: createSlot(chars('2')) }]),
        lower: createSlot(chars('0')),
        upper: createSlot(chars('1')),
      },
    ]);
    expect(evaluateSlot(integ, defaultEnv()).dec.toNumber()).toBeCloseTo(1 / 3, 10);

    // d/dX(X^3)|X=2 = 12
    const deriv = createSlot([
      {
        kind: 'deriv',
        fn: createSlot([{ kind: 'pow', base: createSlot(chars('X')), exp: createSlot(chars('3')) }]),
        at: createSlot(chars('2')),
      },
    ]);
    expect(evaluateSlot(deriv, defaultEnv()).dec.toNumber()).toBeCloseTo(12, 8);

    // sum_{X=1}^5 X = 15
    const sum = createSlot([
      {
        kind: 'sum',
        fn: createSlot(chars('X')),
        start: createSlot(chars('1')),
        end: createSlot(chars('5')),
      },
    ]);
    expect(evaluateSlot(sum, defaultEnv()).dec.toNumber()).toBe(15);

    // SOLVE X^2 - 9 = 0 near X=2 => 3
    const eq = createSlot([
      { kind: 'pow', base: createSlot(chars('X')), exp: createSlot(chars('2')) },
      ...chars('-9=0'),
    ]);
    const solved = solveEquationSlot(eq, 2, defaultEnv());
    expect(solved.x).toBeCloseTo(3, 8);
  });

  it('supports sexagesimal °′″ and log_a(b)', () => {
    const sexa = createSlot(chars('12°30°45°'));
    const res = evaluateSlot(sexa, defaultEnv());
    expect(res.dec.toNumber()).toBeCloseTo(12.5125, 8);
    expect(formatEvalResultText(res, defaultSettings(), false, 0, true)).toBe('12°30′45″');

    const logB = createSlot([{ kind: 'logbase', base: createSlot(chars('4')), arg: createSlot(chars('8')) }]);
    expect(exactToText(evaluateSlot(logB, defaultEnv()).exact!)).toBe('3/2');
  });
});

describe('CMPLX, MATRIX, VECTOR, BASE-N, EQN, STAT, TABLE modes', () => {
  it('handles CMPLX polar & rectangular arithmetic', () => {
    const env = defaultEnv({ mode: 'CMPLX' });
    // (1+i)^2 = 2i
    const s = createSlot([{ kind: 'pow', base: createSlot(chars('(1+i)')), exp: createSlot(chars('2')) }]);
    const v = evaluateSlot(s, env);
    expect(v.complex?.re.toNumber()).toBeCloseTo(0, 10);
    expect(v.complex?.im.toNumber()).toBeCloseTo(2, 10);

    // sqrt(-9) = 3i
    const sq = createSlot([{ kind: 'sqrt', rad: createSlot(chars('-9')) }]);
    expect(evaluateSlot(sq, env).complex?.im.toNumber()).toBe(3);
  });

  it('handles MATRIX determinant, inverse, and multiplication', () => {
    const env = defaultEnv({ mode: 'MATRIX' });
    // det(MatA) for [[1,2],[3,4]] = -2
    const detSlot = createSlot([
      { kind: 'token', label: 'det(', fn: 'det' },
      { kind: 'token', label: 'MatA', fn: 'MatA' },
      { kind: 'char', ch: ')' },
    ]);
    expect(evaluateSlot(detSlot, env).dec.toNumber()).toBe(-2);

    // MatA × MatB = [[4,4],[10,8]]
    const mulSlot = createSlot([
      { kind: 'token', label: 'MatA', fn: 'MatA' },
      { kind: 'char', ch: '×' },
      { kind: 'token', label: 'MatB', fn: 'MatB' },
    ]);
    expect(evaluateSlot(mulSlot, env).matrix?.values).toEqual([[4, 4], [10, 8]]);
  });

  it('handles VECTOR dot product and cross product', () => {
    const env = defaultEnv({ mode: 'VECTOR' });
    const dotSlot = createSlot([
      { kind: 'token', label: 'VctA', fn: 'VctA' },
      { kind: 'token', label: '•', fn: 'dot' },
      { kind: 'token', label: 'VctB', fn: 'VctB' },
    ]);
    expect(evaluateSlot(dotSlot, env).dec.toNumber()).toBe(32);

    const crossSlot = createSlot([
      { kind: 'token', label: 'VctA', fn: 'VctA' },
      { kind: 'char', ch: '×' },
      { kind: 'token', label: 'VctB', fn: 'VctB' },
    ]);
    expect(evaluateSlot(crossSlot, env).vector?.values).toEqual([-3, 6, -3]);
  });

  it('handles BASE-N 32-bit signed arithmetic and bitwise ops', () => {
    const hexAdd = createSlot([
      ...chars('FF+1'),
    ]);
    const val = evaluateBaseN(hexAdd, 'HEX', 0);
    expect(val).toBe(256);
    expect(formatBaseN(val, 'HEX')).toBe('00000100');

    const bitAnd = createSlot([
      ...chars('1100'),
      { kind: 'token', label: ' and ', fn: 'and' },
      ...chars('1010'),
    ]);
    expect(evaluateBaseN(bitAnd, 'BIN', 0)).toBe(0b1000);
  });

  it('solves EQN 2x2, 3x3, quadratic, and cubic equations', () => {
    const l2 = solveLinear2x2(2, 1, 5, 1, -1, 1);
    expect(l2).toEqual({ kind: 'linear2', x: 2, y: 1 });

    const l3 = solveLinear3x3([
      [1, 1, 1, 6],
      [0, 2, 5, -4],
      [2, 5, -1, 27],
    ]);
    expect(l3.kind).toBe('linear3');
    if (l3.kind === 'linear3') {
      expect(l3.x).toBeCloseTo(5, 8);
      expect(l3.y).toBeCloseTo(3, 8);
      expect(l3.z).toBeCloseTo(-2, 8);
    }

    const q = solveQuadratic(1, 0, 4);
    expect(q.kind).toBe('quad');
    if (q.kind === 'quad') {
      expect(q.x1).toEqual({ re: -0, im: 2 });
    }

    const c = solveCubic(1, -6, 11, -6); // (x-1)(x-2)(x-3)
    expect(c.kind).toBe('cubic');
    if (c.kind === 'cubic') {
      const reals = c.roots.map((r) => Math.round(r.re)).sort((a, b) => a - b);
      expect(reals).toEqual([1, 2, 3]);
    }
  });

  it('computes STAT 1-VAR, linear regression, and normal distribution', () => {
    const summary = computeStatSummary(
      [
        { x: 1, y: 3, freq: 1 },
        { x: 2, y: 5, freq: 1 },
        { x: 3, y: 7, freq: 1 },
        { x: 4, y: 9, freq: 1 },
      ],
      'A+BX'
    );
    expect(summary.meanX).toBe(2.5);
    expect(summary.regA).toBeCloseTo(1, 8);
    expect(summary.regB).toBeCloseTo(2, 8);
    expect(summary.regR).toBeCloseTo(1, 8);
    expect(evalStatFunction(summary, 'A+BX', 'P', 0)).toBeCloseTo(0.5, 5);
  });

  it('generates TABLE rows for f(x) and g(x)', () => {
    const fx: Slot = createSlot([{ kind: 'pow', base: createSlot(chars('X')), exp: createSlot(chars('2')) }]);
    const gx: Slot = createSlot(chars('2X+1'));
    const rows = generateFunctionTable(fx, gx, 0, 2, 1, defaultEnv());
    expect(rows).toEqual([
      { x: 0, fx: 0, gx: 1 },
      { x: 1, fx: 1, gx: 3 },
      { x: 2, fx: 4, gx: 5 },
    ]);
  });

  it('evaluates GCD, LCM, mod, divR, Ceil, Floor, Cot, Cot⁻¹ and Limit', () => {
    const gcdSlot = createSlot([{ kind: 'token', label: 'GCD(', fn: 'gcd' }, ...chars('24,36)')]);
    expect(evaluateSlot(gcdSlot, defaultEnv()).dec.toNumber()).toBe(12);

    const lcmSlot = createSlot([{ kind: 'token', label: 'LCM(', fn: 'lcm' }, ...chars('12,18)')]);
    expect(evaluateSlot(lcmSlot, defaultEnv()).dec.toNumber()).toBe(36);

    const modSlot = createSlot([...chars('17'), { kind: 'token', label: ' mod ', fn: 'mod' }, ...chars('5')]);
    expect(evaluateSlot(modSlot, defaultEnv()).dec.toNumber()).toBe(2);

    const divRSlot = createSlot([...chars('17'), { kind: 'token', label: ' ÷R ', fn: 'divR' }, ...chars('5')]);
    const divR = evaluateSlot(divRSlot, defaultEnv());
    expect(divR.kind).toBe('divrem');
    expect(divR.divrem?.q.toNumber()).toBe(3);
    expect(divR.divrem?.r.toNumber()).toBe(2);

    const ceilSlot = createSlot([{ kind: 'token', label: 'Ceil(', fn: 'ceil' }, ...chars('3.2)')]);
    const floorSlot = createSlot([{ kind: 'token', label: 'Floor(', fn: 'floor' }, ...chars('3.9)')]);
    expect(evaluateSlot(ceilSlot, defaultEnv()).dec.toNumber()).toBe(4);
    expect(evaluateSlot(floorSlot, defaultEnv()).dec.toNumber()).toBe(3);

    const cotSlot = createSlot([{ kind: 'token', label: 'Cot(', fn: 'cot' }, ...chars('30)')]);
    expect(exactToText(evaluateSlot(cotSlot, defaultEnv()).exact!)).toBe('√(3)');

    const acotSlot = createSlot([{ kind: 'token', label: 'Cot⁻¹(', fn: 'acot' }, ...chars('1)')]);
    expect(evaluateSlot(acotSlot, defaultEnv()).dec.toNumber()).toBe(45);

    // lim_{X->2} (X^2 - 4)/(X - 2) = 4
    const limSlot = createSlot([
      {
        kind: 'limit',
        fn: createSlot([
          {
            kind: 'frac',
            num: createSlot([{ kind: 'pow', base: createSlot(chars('X')), exp: createSlot(chars('2')) }, ...chars('-4')]),
            den: createSlot(chars('X-2')),
          },
        ]),
        to: createSlot(chars('2')),
      },
    ]);
    expect(evaluateSlot(limSlot, defaultEnv()).dec.toNumber()).toBeCloseTo(4, 6);
  });

  it('evaluates serialized ans-chip chains preserving exact fractions', () => {
    const first = evaluateSlot(createSlot(chars('95÷3')), defaultEnv());
    expect(exactToText(first.exact!)).toBe('95/3');

    const chained = createSlot([
      {
        kind: 'anschip',
        label: '95/3',
        value: {
          kind: 'scalar',
          dec: first.dec.toString(),
          exact: serializeExact(first.exact!),
        },
      },
      ...chars('÷3'),
    ]);
    const second = evaluateSlot(chained, defaultEnv());
    expect(exactToText(second.exact!)).toBe('95/9');
  });
});
