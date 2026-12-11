export type CalcMode =
  | 'COMP'
  | 'CMPLX'
  | 'STAT'
  | 'BASE-N'
  | 'EQN'
  | 'MATRIX'
  | 'TABLE'
  | 'VECTOR';

export type AngleUnit = 'DEG' | 'RAD' | 'GRAD';
export type DisplayMode = 'MthIO' | 'LineIO';
export type FractionFormat = 'ab/c' | 'd/c';
export type ComplexDisplay = 'a+bi' | 'r<theta';
export type BaseKind = 'DEC' | 'HEX' | 'BIN' | 'OCT';
export type ThemeMode = 'mint' | 'oled-dark' | 'classic' | 'modern-light';

export type NumberFormat =
  | { kind: 'NORM'; variant: 1 | 2 }
  | { kind: 'FIX'; digits: number }
  | { kind: 'SCI'; digits: number };

export type StatSubMode =
  | '1-VAR'
  | 'A+BX'
  | '_+CX^2'
  | 'ln X'
  | 'e^X'
  | 'A*B^X'
  | 'A*X^B'
  | '1/X';

export type EqnSubMode = '2x2' | '3x3' | 'QUAD' | 'CUBIC';

export type ShiftState = 'NONE' | 'SHIFT' | 'ALPHA';

export interface Slot {
  id: string;
  items: ExprItem[];
}

export interface SerializedExact {
  constTerms: Array<[string, string, string]>; // [rad, n, d]
  piTerms: Array<[string, string, string]>;
}

export type SerializedChipValue =
  | { kind: 'scalar'; dec: string; exact?: SerializedExact | null }
  | {
      kind: 'complex';
      re: string;
      im: string;
      exactRe?: SerializedExact | null;
      exactIm?: SerializedExact | null;
    };

export type ExprItem =
  | { kind: 'char'; ch: string }
  | { kind: 'token'; label: string; fn: string }
  | { kind: 'const'; code: number; symbol: string }
  | { kind: 'conv'; code: number; label: string }
  | { kind: 'anschip'; label: string; value: SerializedChipValue }
  | { kind: 'frac'; num: Slot; den: Slot }
  | { kind: 'mixedfrac'; whole: Slot; num: Slot; den: Slot }
  | { kind: 'sqrt'; rad: Slot }
  | { kind: 'nroot'; idx: Slot; rad: Slot }
  | { kind: 'pow'; base: Slot; exp: Slot }
  | { kind: 'logbase'; base: Slot; arg: Slot }
  | { kind: 'abs'; inner: Slot }
  | { kind: 'integral'; fn: Slot; lower: Slot; upper: Slot }
  | { kind: 'deriv'; fn: Slot; at: Slot }
  | { kind: 'sum'; fn: Slot; start: Slot; end: Slot }
  | { kind: 'prod'; fn: Slot; start: Slot; end: Slot }
  | { kind: 'limit'; fn: Slot; to: Slot };

export interface CursorPos {
  slotId: string;
  index: number;
}

export interface SciConstant {
  code: number;
  symbol: string;
  name: string;
  value: string;
  unit: string;
}

export interface UnitConversion {
  code: number;
  from: string;
  to: string;
  label: string;
  /** Multiply value by factor (or special temperature formula) */
  factor?: string;
  formula?: 'F_TO_C' | 'C_TO_F';
}

export interface CalcSettings {
  angleUnit: AngleUnit;
  displayMode: DisplayMode;
  fractionFormat: FractionFormat;
  complexDisplay: ComplexDisplay;
  numberFormat: NumberFormat;
  statFreq: boolean;
  theme: ThemeMode;
  haptics: boolean;
  contrast: number; // 0..10
}

export interface HistoryEntry {
  id: string;
  timestamp: number;
  mode: CalcMode;
  expr: Slot;
  exprText: string;
  latex: string;
  resultText: string;
  resultLatex: string;
  pinned?: boolean;
}

export interface SavedFormula {
  id: string;
  name: string;
  note?: string;
  expr: Slot;
  exprText: string;
  createdAt: number;
}

export type ActiveExtraPanel = 'NONE' | 'GRAPH' | 'HISTORY' | 'CHEATSHEET' | 'CONST_CONV';

export interface MatrixData {
  rows: number;
  cols: number;
  values: number[][];
}

export interface VectorData {
  dim: 2 | 3;
  values: number[];
}

export interface StatRow {
  x: number;
  y?: number;
  freq: number;
}

export interface TableRow {
  x: number;
  fx: number | string;
  gx?: number | string;
}
