import type { Slot, TableRow } from '../types/calculator';
import { evalFnWithX, type EvalEnv } from './evaluator';

export function generateFunctionTable(
  fxSlot: Slot,
  gxSlot: Slot | null,
  start: number,
  end: number,
  step: number,
  env: EvalEnv,
  maxRows = 100
): TableRow[] {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(step) || step <= 0) {
    throw new Error('Range ERROR');
  }
  if (end < start) {
    throw new Error('Range ERROR');
  }
  const count = Math.floor((end - start) / step + 1e-9) + 1;
  if (count > maxRows) {
    throw new Error('Insufficient MEM');
  }

  const rows: TableRow[] = [];
  for (let i = 0; i < count; i++) {
    const x = Number((start + i * step).toPrecision(12));
    let fx: number | string;
    try {
      const v = evalFnWithX(fxSlot, x, env);
      fx = Number.isFinite(v) ? v : 'Error';
    } catch {
      fx = 'Error';
    }
    let gx: number | string | undefined;
    if (gxSlot && gxSlot.items.length > 0) {
      try {
        const v = evalFnWithX(gxSlot, x, env);
        gx = Number.isFinite(v) ? v : 'Error';
      } catch {
        gx = 'Error';
      }
    }
    rows.push({ x, fx, gx });
  }
  return rows;
}
