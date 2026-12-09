export type EqnResult =
  | { kind: 'error'; message: 'No-Solution' | 'Infinite Sol' | 'Math ERROR' }
  | { kind: 'linear2'; x: number; y: number }
  | { kind: 'linear3'; x: number; y: number; z: number }
  | {
      kind: 'quad';
      x1: { re: number; im: number };
      x2: { re: number; im: number };
      vertexX: number;
      vertexY: number;
      isMin: boolean;
    }
  | {
      kind: 'cubic';
      roots: Array<{ re: number; im: number }>;
    };

export function solveLinear2x2(
  a1: number, b1: number, c1: number,
  a2: number, b2: number, c2: number
): EqnResult {
  const det = a1 * b2 - a2 * b1;
  const dx = c1 * b2 - c2 * b1;
  const dy = a1 * c2 - a2 * c1;
  if (Math.abs(det) < 1e-13) {
    if (Math.abs(dx) < 1e-13 && Math.abs(dy) < 1e-13) {
      return { kind: 'error', message: 'Infinite Sol' };
    }
    return { kind: 'error', message: 'No-Solution' };
  }
  return { kind: 'linear2', x: dx / det, y: dy / det };
}

export function solveLinear3x3(rows: number[][]): EqnResult {
  // rows: 3x4 augmented matrix [a, b, c, d]
  const m = rows.map((r) => [...r]);
  const n = 3;
  let rank = 0;

  for (let col = 0; col < n; col++) {
    let pivotRow = rank;
    for (let r = rank + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivotRow][col])) pivotRow = r;
    }
    if (Math.abs(m[pivotRow][col]) < 1e-13) continue;
    [m[rank], m[pivotRow]] = [m[pivotRow], m[rank]];
    const piv = m[rank][col];
    for (let c = col; c <= n; c++) m[rank][c] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === rank) continue;
      const factor = m[r][col];
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[rank][c];
    }
    rank++;
  }

  if (rank < 3) {
    for (let r = rank; r < n; r++) {
      if (Math.abs(m[r][3]) > 1e-12) return { kind: 'error', message: 'No-Solution' };
    }
    return { kind: 'error', message: 'Infinite Sol' };
  }

  return { kind: 'linear3', x: m[0][3], y: m[1][3], z: m[2][3] };
}

export function solveQuadratic(a: number, b: number, c: number): EqnResult {
  if (Math.abs(a) < 1e-14) {
    if (Math.abs(b) < 1e-14) return { kind: 'error', message: 'Math ERROR' };
    const x = -c / b;
    return {
      kind: 'quad',
      x1: { re: x, im: 0 },
      x2: { re: x, im: 0 },
      vertexX: x,
      vertexY: 0,
      isMin: true,
    };
  }
  const disc = b * b - 4 * a * c;
  const vx = -b / (2 * a);
  const vy = a * vx * vx + b * vx + c;
  const isMin = a > 0;
  if (disc >= 0) {
    const s = Math.sqrt(disc);
    const x1 = (-b + s) / (2 * a);
    const x2 = (-b - s) / (2 * a);
    return {
      kind: 'quad',
      x1: { re: x1, im: 0 },
      x2: { re: x2, im: 0 },
      vertexX: vx,
      vertexY: vy,
      isMin,
    };
  }
  const im = Math.sqrt(-disc) / Math.abs(2 * a);
  return {
    kind: 'quad',
    x1: { re: vx, im },
    x2: { re: vx, im: -im },
    vertexX: vx,
    vertexY: vy,
    isMin,
  };
}

export function solveCubic(a: number, b: number, c: number, d: number): EqnResult {
  if (Math.abs(a) < 1e-14) {
    const q = solveQuadratic(b, c, d);
    if (q.kind === 'error') return q;
    if (q.kind === 'quad') return { kind: 'cubic', roots: [q.x1, q.x2] };
  }

  const p = (3 * a * c - b * b) / (3 * a * a);
  const q = (2 * b * b * b - 9 * a * b * c + 27 * a * a * d) / (27 * a * a * a);
  const shift = -b / (3 * a);
  const disc = (q * q) / 4 + (p * p * p) / 27;

  const snap = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v);

  if (disc > 1e-14) {
    const s = Math.sqrt(disc);
    const u = Math.cbrt(-q / 2 + s);
    const v = Math.cbrt(-q / 2 - s);
    const r1 = snap(u + v + shift);
    const realPart = snap(-(u + v) / 2 + shift);
    const imagPart = snap(((u - v) * Math.sqrt(3)) / 2);
    return {
      kind: 'cubic',
      roots: [
        { re: r1, im: 0 },
        { re: realPart, im: Math.abs(imagPart) },
        { re: realPart, im: -Math.abs(imagPart) },
      ],
    };
  }

  if (Math.abs(disc) <= 1e-14) {
    if (Math.abs(q) < 1e-14) {
      const r = snap(shift);
      return { kind: 'cubic', roots: [{ re: r, im: 0 }, { re: r, im: 0 }, { re: r, im: 0 }] };
    }
    const u = Math.cbrt(-q / 2);
    return {
      kind: 'cubic',
      roots: [
        { re: snap(2 * u + shift), im: 0 },
        { re: snap(-u + shift), im: 0 },
        { re: snap(-u + shift), im: 0 },
      ],
    };
  }

  // Three distinct real roots (Casus irreducibilis)
  const rho = Math.sqrt((-p * p * p) / 27);
  const cosArg = Math.max(-1, Math.min(1, -q / (2 * rho)));
  const phi = Math.acos(cosArg);
  const m = 2 * Math.sqrt(-p / 3);
  const r1 = snap(m * Math.cos(phi / 3) + shift);
  const r2 = snap(m * Math.cos((phi + 2 * Math.PI) / 3) + shift);
  const r3 = snap(m * Math.cos((phi + 4 * Math.PI) / 3) + shift);
  return {
    kind: 'cubic',
    roots: [
      { re: r1, im: 0 },
      { re: r2, im: 0 },
      { re: r3, im: 0 },
    ],
  };
}
