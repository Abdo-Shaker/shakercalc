import type { StatRow, StatSubMode } from '../types/calculator';

export interface StatSummary {
  n: number;
  sumX: number;
  sumX2: number;
  meanX: number;
  popStdX: number;
  sampStdX: number;
  minX: number;
  q1: number;
  med: number;
  q3: number;
  maxX: number;
  // 2-Var additions
  sumY: number;
  sumY2: number;
  meanY: number;
  popStdY: number;
  sampStdY: number;
  minY: number;
  maxY: number;
  sumXY: number;
  sumX2Y: number;
  sumX3: number;
  sumX4: number;
  // Regression coefficients
  regA: number;
  regB: number;
  regC: number;
  regR: number;
}

function medianOfSorted(arr: number[]): number {
  const m = arr.length;
  if (m === 0) return NaN;
  const mid = Math.floor(m / 2);
  if (m % 2 === 1) return arr[mid];
  return (arr[mid - 1] + arr[mid]) / 2;
}

// Normal CDF P(t) = integral_{-inf}^{t} (1/sqrt(2pi)) e^{-z^2/2} dz
export function normalCDF(t: number): number {
  // Abramowitz & Stegun 7.1.26 erf approximation (accuracy < 1.5e-7)
  const sign = t < 0 ? -1 : 1;
  const x = Math.abs(t) / Math.SQRT2;
  const p = 0.3275911;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const tau = 1 / (1 + p * x);
  const y = 1 - (((((a5 * tau + a4) * tau + a3) * tau + a2) * tau + a1) * tau) * Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

function linearFit(xs: number[], ys: number[], freqs: number[]): { a: number; b: number; r: number } {
  let n = 0;
  let sx = 0, sy = 0, sx2 = 0, sy2 = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) {
    const f = freqs[i];
    const x = xs[i];
    const y = ys[i];
    n += f;
    sx += f * x;
    sy += f * y;
    sx2 += f * x * x;
    sy2 += f * y * y;
    sxy += f * x * y;
  }
  const denom = n * sx2 - sx * sx;
  if (n < 2 || Math.abs(denom) < 1e-15) return { a: NaN, b: NaN, r: NaN };
  const b = (n * sxy - sx * sy) / denom;
  const a = (sy - b * sx) / n;
  const rDen = Math.sqrt(Math.max(0, (n * sx2 - sx * sx) * (n * sy2 - sy * sy)));
  const r = rDen < 1e-15 ? NaN : (n * sxy - sx * sy) / rDen;
  return { a, b, r };
}

function solve3x3(A: number[][], rhs: number[]): [number, number, number] {
  const m = A.map((row, idx) => [...row, rhs[idx]]);
  for (let col = 0; col < 3; col++) {
    let piv = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    }
    if (Math.abs(m[piv][col]) < 1e-14) return [NaN, NaN, NaN];
    [m[col], m[piv]] = [m[piv], m[col]];
    const d = m[col][col];
    for (let c = col; c <= 3; c++) m[col][c] /= d;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const f = m[r][col];
      for (let c = col; c <= 3; c++) m[r][c] -= f * m[col][c];
    }
  }
  return [m[0][3], m[1][3], m[2][3]];
}

export function computeStatSummary(rows: StatRow[], subMode: StatSubMode): StatSummary {
  const valid = rows.filter((r) => Number.isFinite(r.x) && r.freq > 0);
  let n = 0;
  let sumX = 0, sumX2 = 0, sumX3 = 0, sumX4 = 0;
  let sumY = 0, sumY2 = 0, sumXY = 0, sumX2Y = 0;
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  const expandedX: number[] = [];

  for (const r of valid) {
    const f = r.freq;
    const x = r.x;
    const y = r.y ?? 0;
    n += f;
    sumX += f * x;
    sumX2 += f * x * x;
    sumX3 += f * x * x * x;
    sumX4 += f * x * x * x * x;
    sumY += f * y;
    sumY2 += f * y * y;
    sumXY += f * x * y;
    sumX2Y += f * x * x * y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (expandedX.length < 5000) {
      const copies = Math.min(Math.round(f), 500);
      for (let k = 0; k < copies; k++) expandedX.push(x);
    }
  }

  if (n === 0) {
    return {
      n: 0, sumX: 0, sumX2: 0, meanX: NaN, popStdX: NaN, sampStdX: NaN,
      minX: NaN, q1: NaN, med: NaN, q3: NaN, maxX: NaN,
      sumY: 0, sumY2: 0, meanY: NaN, popStdY: NaN, sampStdY: NaN,
      minY: NaN, maxY: NaN, sumXY: 0, sumX2Y: 0, sumX3: 0, sumX4: 0,
      regA: NaN, regB: NaN, regC: NaN, regR: NaN,
    };
  }

  const meanX = sumX / n;
  const meanY = sumY / n;
  const varPopX = Math.max(0, sumX2 / n - meanX * meanX);
  const varPopY = Math.max(0, sumY2 / n - meanY * meanY);
  const popStdX = Math.sqrt(varPopX);
  const popStdY = Math.sqrt(varPopY);
  const sampStdX = n > 1 ? Math.sqrt(Math.max(0, (sumX2 - n * meanX * meanX) / (n - 1))) : NaN;
  const sampStdY = n > 1 ? Math.sqrt(Math.max(0, (sumY2 - n * meanY * meanY) / (n - 1))) : NaN;

  expandedX.sort((a, b) => a - b);
  const med = medianOfSorted(expandedX);
  const half = Math.floor(expandedX.length / 2);
  const lower = expandedX.slice(0, half);
  const upper = expandedX.length % 2 === 1 ? expandedX.slice(half + 1) : expandedX.slice(half);
  const q1 = expandedX.length >= 2 ? medianOfSorted(lower) : expandedX[0];
  const q3 = expandedX.length >= 2 ? medianOfSorted(upper) : expandedX[0];

  let regA = NaN, regB = NaN, regC = NaN, regR = NaN;
  const xs = valid.map((r) => r.x);
  const ys = valid.map((r) => r.y ?? 0);
  const fs = valid.map((r) => r.freq);

  if (subMode === 'A+BX') {
    const f = linearFit(xs, ys, fs);
    regA = f.a; regB = f.b; regR = f.r;
  } else if (subMode === '_+CX^2') {
    const [a, b, c] = solve3x3(
      [
        [n, sumX, sumX2],
        [sumX, sumX2, sumX3],
        [sumX2, sumX3, sumX4],
      ],
      [sumY, sumXY, sumX2Y]
    );
    regA = a; regB = b; regC = c;
  } else if (subMode === 'ln X') {
    if (xs.every((x) => x > 0)) {
      const f = linearFit(xs.map(Math.log), ys, fs);
      regA = f.a; regB = f.b; regR = f.r;
    }
  } else if (subMode === 'e^X') {
    if (ys.every((y) => y > 0)) {
      const f = linearFit(xs, ys.map(Math.log), fs);
      regA = Math.exp(f.a); regB = f.b; regR = f.r;
    }
  } else if (subMode === 'A*B^X') {
    if (ys.every((y) => y > 0)) {
      const f = linearFit(xs, ys.map(Math.log), fs);
      regA = Math.exp(f.a); regB = Math.exp(f.b); regR = f.r;
    }
  } else if (subMode === 'A*X^B') {
    if (xs.every((x) => x > 0) && ys.every((y) => y > 0)) {
      const f = linearFit(xs.map(Math.log), ys.map(Math.log), fs);
      regA = Math.exp(f.a); regB = f.b; regR = f.r;
    }
  } else if (subMode === '1/X') {
    if (xs.every((x) => x !== 0)) {
      const f = linearFit(xs.map((x) => 1 / x), ys, fs);
      regA = f.a; regB = f.b; regR = f.r;
    }
  }

  return {
    n, sumX, sumX2, meanX, popStdX, sampStdX, minX, q1, med, q3, maxX,
    sumY, sumY2, meanY, popStdY, sampStdY, minY, maxY, sumXY, sumX2Y, sumX3, sumX4,
    regA, regB, regC, regR,
  };
}

export function evalStatFunction(
  summary: StatSummary,
  subMode: StatSubMode,
  key: string,
  arg?: number
): number {
  switch (key) {
    case 'n': return summary.n;
    case 'meanX': return summary.meanX;
    case 'sumX': return summary.sumX;
    case 'sumX2': return summary.sumX2;
    case 'popStdX': return summary.popStdX;
    case 'sampStdX': return summary.sampStdX;
    case 'minX': return summary.minX;
    case 'q1': return summary.q1;
    case 'med': return summary.med;
    case 'q3': return summary.q3;
    case 'maxX': return summary.maxX;
    case 'meanY': return summary.meanY;
    case 'sumY': return summary.sumY;
    case 'sumY2': return summary.sumY2;
    case 'popStdY': return summary.popStdY;
    case 'sampStdY': return summary.sampStdY;
    case 'minY': return summary.minY;
    case 'maxY': return summary.maxY;
    case 'sumXY': return summary.sumXY;
    case 'sumX2Y': return summary.sumX2Y;
    case 'sumX3': return summary.sumX3;
    case 'sumX4': return summary.sumX4;
    case 'A': return summary.regA;
    case 'B': return summary.regB;
    case 'C': return summary.regC;
    case 'r': return summary.regR;
    case 'P': return normalCDF(arg ?? 0);
    case 'Q': return normalCDF(arg ?? 0) - 0.5;
    case 'R': return 1 - normalCDF(arg ?? 0);
    case 't': {
      if (!Number.isFinite(summary.popStdX) || summary.popStdX === 0) throw new Error('Math ERROR');
      return ((arg ?? 0) - summary.meanX) / summary.popStdX;
    }
    case 'yHat': {
      const x = arg ?? 0;
      const { regA: A, regB: B, regC: C } = summary;
      if (subMode === 'A+BX') return A + B * x;
      if (subMode === '_+CX^2') return A + B * x + C * x * x;
      if (subMode === 'ln X') return A + B * Math.log(x);
      if (subMode === 'e^X') return A * Math.exp(B * x);
      if (subMode === 'A*B^X') return A * Math.pow(B, x);
      if (subMode === 'A*X^B') return A * Math.pow(x, B);
      if (subMode === '1/X') return A + B / x;
      throw new Error('Syntax ERROR');
    }
    case 'xHat': {
      const y = arg ?? 0;
      const { regA: A, regB: B } = summary;
      if (subMode === 'A+BX') return (y - A) / B;
      if (subMode === 'ln X') return Math.exp((y - A) / B);
      if (subMode === 'e^X') return Math.log(y / A) / B;
      if (subMode === 'A*B^X') return Math.log(y / A) / Math.log(B);
      if (subMode === 'A*X^B') return Math.pow(y / A, 1 / B);
      if (subMode === '1/X') return B / (y - A);
      throw new Error('Math ERROR');
    }
    default:
      throw new Error('Syntax ERROR');
  }
}
