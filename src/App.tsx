import Decimal from 'decimal.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheatSheetPanel } from './components/CheatSheetPanel';
import { ExactResultView, SlotView } from './components/ExprRenderer';
import { GraphPanel } from './components/GraphPanel';
import { HistoryPanel } from './components/HistoryPanel';
import { Keypad } from './components/Keypad';
import {
  EqnLcdView,
  MatrixEditorView,
  StatEditorView,
  TableLcdView,
  VectorEditorView,
  formatSmallNum,
} from './components/ModePanels';
import { CASIO_CONSTANTS, CASIO_CONVERSIONS } from './data/constants';
import {
  cloneSlot,
  createSlot,
  deleteAtCursor,
  insertItemsAtCursor,
  moveCursor,
  slotHasVariableX,
  slotToLatex,
  slotToText,
  wrapPrecedingAtomWithFrac,
  wrapPrecedingAtomWithPower,
} from './engine/ast';
import { evaluateBaseN, formatBaseN, formatBaseNShort } from './engine/basen';
import {
  solveCubic,
  solveLinear2x2,
  solveLinear3x3,
  solveQuadratic,
  type EqnResult,
} from './engine/eqn';
import {
  evaluateSlot,
  formatComplexOutput,
  formatEvalResultText,
  solveEquationSlot,
  type EvalEnv,
  type EvalValue,
} from './engine/evaluator';
import { exactFromInt, exactToLatex, exactToText, serializeExact } from './engine/exact';
import { formatDecimalCasio, formatEngineering, formatSexagesimal } from './engine/formatter';
import { computeStatSummary, evalStatFunction } from './engine/stat';
import { generateFunctionTable } from './engine/table';
import type {
  ActiveExtraPanel,
  BaseKind,
  CalcMode,
  CalcSettings,
  CursorPos,
  EqnSubMode,
  ExprItem,
  HistoryEntry,
  MatrixData,
  SavedFormula,
  SerializedChipValue,
  ShiftState,
  Slot,
  StatRow,
  StatSubMode,
  TableRow,
  ThemeMode,
  VectorData,
} from './types/calculator';
import { triggerHaptic } from './utils/haptics';

const STORAGE_SETTINGS = 'shakercalc_settings_v2';
const STORAGE_HISTORY = 'shakercalc_history_v1';
const STORAGE_FORMULAS = 'shakercalc_formulas_v1';
const STORAGE_VARS = 'shakercalc_vars_v1';

const DEFAULT_SETTINGS: CalcSettings = {
  angleUnit: 'DEG',
  displayMode: 'MthIO',
  fractionFormat: 'd/c',
  complexDisplay: 'a+bi',
  numberFormat: { kind: 'NORM', variant: 1 },
  statFreq: false,
  theme: 'mint',
  haptics: true,
  contrast: 6,
};

type LcdMenuState =
  | null
  | { kind: 'MODE' }
  | { kind: 'SETUP'; page: 1 | 2 }
  | { kind: 'SETUP_DIGITS'; target: 'FIX' | 'SCI' | 'NORM' }
  | { kind: 'CLR' }
  | { kind: 'HYP'; inverse: boolean }
  | { kind: 'CMPLX' }
  | { kind: 'BASE'; page: 1 | 2 }
  | { kind: 'MATRIX' }
  | { kind: 'VECTOR' }
  | { kind: 'STAT'; sub?: 'MAIN' | 'SUM' | 'VAR' | 'MINMAX' | 'REG' | 'DISTR' }
  | { kind: 'DRG' }
  | { kind: 'FUNC' }
  | { kind: 'SI' }
  | { kind: 'LCD_MORE'; rowId: string }
  | { kind: 'CODE_INPUT'; target: 'CONST' | 'CONV'; digits: string }
  | { kind: 'PROMPT_VARS'; action: 'CALC' | 'SOLVE'; varNames: string[]; idx: number; input: string }
  | { kind: 'RCL_VIEW' };

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function collectVariables(slot: Slot, out = new Set<string>()): string[] {
  for (const it of slot.items) {
    if (it.kind === 'char' && /^[A-FXYMt]$/.test(it.ch)) {
      out.add(it.ch);
    } else if (it.kind === 'frac') {
      collectVariables(it.num, out);
      collectVariables(it.den, out);
    } else if (it.kind === 'mixedfrac') {
      collectVariables(it.whole, out);
      collectVariables(it.num, out);
      collectVariables(it.den, out);
    } else if (it.kind === 'sqrt') {
      collectVariables(it.rad, out);
    } else if (it.kind === 'nroot') {
      collectVariables(it.idx, out);
      collectVariables(it.rad, out);
    } else if (it.kind === 'pow') {
      collectVariables(it.base, out);
      collectVariables(it.exp, out);
    } else if (it.kind === 'logbase') {
      collectVariables(it.base, out);
      collectVariables(it.arg, out);
    } else if (it.kind === 'abs') {
      collectVariables(it.inner, out);
    } else if (it.kind === 'integral' || it.kind === 'sum' || it.kind === 'prod') {
      collectVariables(it.fn, out);
      if (it.kind === 'integral') {
        collectVariables(it.lower, out);
        collectVariables(it.upper, out);
      } else {
        collectVariables(it.start, out);
        collectVariables(it.end, out);
      }
    } else if (it.kind === 'deriv') {
      collectVariables(it.fn, out);
      collectVariables(it.at, out);
    } else if (it.kind === 'limit') {
      collectVariables(it.fn, out);
      collectVariables(it.to, out);
    }
  }
  return ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y', 'M', 't'].filter((v) => out.has(v));
}

interface WorksheetRow {
  id: string;
  slot: Slot;
  evalResult: EvalValue | null;
  baseResult: number | null;
  errorMsg: string | null;
  solveResultText: string | null;
  preferExact: boolean;
  engShift: number;
  forceSexagesimal: boolean;
}

let nextRowSeq = 1;
function makeWorksheetRow(slot?: Slot): WorksheetRow {
  return {
    id: `r${nextRowSeq++}`,
    slot: slot ?? createSlot(),
    evalResult: null,
    baseResult: null,
    errorMsg: null,
    solveResultText: null,
    preferExact: true,
    engShift: 0,
    forceSexagesimal: false,
  };
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<CalcSettings>(() => loadJson(STORAGE_SETTINGS, DEFAULT_SETTINGS));
  const [mode, setMode] = useState<CalcMode>('COMP');
  const [shiftState, setShiftState] = useState<ShiftState>('NONE');
  const [secondActive, setSecondActive] = useState(false);
  const [stoPending, setStoPending] = useState(false);
  const [rclPending, setRclPending] = useState(false);

  const [worksheetRows, setWorksheetRows] = useState<WorksheetRow[]>(() => [makeWorksheetRow()]);
  const [activeRowId, setActiveRowId] = useState<string>(() => worksheetRows[0]?.id ?? 'r1');
  const [cursor, setCursor] = useState<CursorPos>(() => ({
    slotId: worksheetRows[0]?.slot.id ?? 's1',
    index: 0,
  }));
  const [justEvaluated, setJustEvaluated] = useState(false);
  const lcdScrollRef = useRef<HTMLDivElement | null>(null);

  const activeRow = useMemo(
    () => worksheetRows.find((r) => r.id === activeRowId) ?? worksheetRows[worksheetRows.length - 1],
    [worksheetRows, activeRowId]
  );

  const activeRowIdRef = useRef<string>(activeRow.id);
  activeRowIdRef.current = activeRow.id;

  const focusRow = useCallback((rowId: string) => {
    activeRowIdRef.current = rowId;
    setActiveRowId(rowId);
  }, []);

  const exprRoot = activeRow.slot;
  const lastEval = activeRow.evalResult;
  const errorMsg = activeRow.errorMsg;
  const solveResultText = activeRow.solveResultText;
  const preferExact = activeRow.preferExact;
  const engShift = activeRow.engShift;
  const forceSexagesimal = activeRow.forceSexagesimal;

  const updateRow = useCallback((rowId: string, patch: Partial<WorksheetRow> | ((r: WorksheetRow) => WorksheetRow)) => {
    setWorksheetRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        return typeof patch === 'function' ? patch(r) : { ...r, ...patch };
      })
    );
  }, []);

  const updateActiveRow = useCallback(
    (patch: Partial<WorksheetRow> | ((r: WorksheetRow) => WorksheetRow)) => {
      updateRow(activeRowIdRef.current, patch);
    },
    [updateRow]
  );

  const setExprRoot = useCallback(
    (slot: Slot) => updateActiveRow({ slot }),
    [updateActiveRow]
  );
  const setLastEval = useCallback(
    (evalResult: EvalValue | null) => updateActiveRow({ evalResult }),
    [updateActiveRow]
  );
  const setErrorMsg = useCallback(
    (err: string | null) => updateActiveRow({ errorMsg: err }),
    [updateActiveRow]
  );
  const setSolveResultText = useCallback(
    (txt: string | null) => updateActiveRow({ solveResultText: txt }),
    [updateActiveRow]
  );
  const setPreferExact = useCallback(
    (val: boolean | ((p: boolean) => boolean)) =>
      updateActiveRow((r) => ({ ...r, preferExact: typeof val === 'function' ? val(r.preferExact) : val })),
    [updateActiveRow]
  );
  const setEngShift = useCallback(
    (val: number | ((e: number) => number)) =>
      updateActiveRow((r) => ({ ...r, engShift: typeof val === 'function' ? val(r.engShift) : val })),
    [updateActiveRow]
  );
  const setForceSexagesimal = useCallback(
    (val: boolean | ((f: boolean) => boolean)) =>
      updateActiveRow((r) => ({ ...r, forceSexagesimal: typeof val === 'function' ? val(r.forceSexagesimal) : val })),
    [updateActiveRow]
  );

  const scrollLcdToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      if (lcdScrollRef.current) {
        lcdScrollRef.current.scrollTop = lcdScrollRef.current.scrollHeight;
      }
    });
  }, []);

  // Variables & Memory
  const [storedNums, setStoredNums] = useState<Record<string, number>>(() =>
    loadJson(STORAGE_VARS, { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0, Y: 0, M: 0 })
  );
  const [ansValue, setAnsValue] = useState<EvalValue>({
    kind: 'scalar',
    dec: new Decimal(0),
    exact: exactFromInt(0),
  });
  const [preAnsValue, setPreAnsValue] = useState<EvalValue>({
    kind: 'scalar',
    dec: new Decimal(0),
    exact: exactFromInt(0),
  });

  // BASE-N state
  const [baseKind, setBaseKind] = useState<BaseKind>('DEC');
  const [baseResult, setBaseResult] = useState<number>(0);

  // MATRIX & VECTOR state
  const [matrices, setMatrices] = useState<Record<'MatA' | 'MatB' | 'MatC' | 'MatAns', MatrixData>>({
    MatA: { rows: 2, cols: 2, values: [[1, 0], [0, 1]] },
    MatB: { rows: 2, cols: 2, values: [[1, 2], [3, 4]] },
    MatC: { rows: 2, cols: 2, values: [[0, 0], [0, 0]] },
    MatAns: { rows: 2, cols: 2, values: [[0, 0], [0, 0]] },
  });
  const [activeMatEdit, setActiveMatEdit] = useState<'MatA' | 'MatB' | 'MatC' | null>(null);

  const [vectors, setVectors] = useState<Record<'VctA' | 'VctB' | 'VctC' | 'VctAns', VectorData>>({
    VctA: { dim: 3, values: [1, 0, 0] },
    VctB: { dim: 3, values: [0, 1, 0] },
    VctC: { dim: 3, values: [0, 0, 1] },
    VctAns: { dim: 3, values: [0, 0, 0] },
  });
  const [activeVctEdit, setActiveVctEdit] = useState<'VctA' | 'VctB' | 'VctC' | null>(null);

  // EQN state
  const [eqnSubMode, setEqnSubMode] = useState<EqnSubMode>('2x2');
  const [eqnCoeffs, setEqnCoeffs] = useState<number[][]>([
    [1, 1, 5, 0],
    [1, -1, 1, 0],
    [0, 0, 1, 0],
  ]);
  const [eqnResult, setEqnResult] = useState<EqnResult | null>(null);

  // STAT state
  const [statSubMode, setStatSubMode] = useState<StatSubMode>('1-VAR');
  const [statRows, setStatRows] = useState<StatRow[]>([
    { x: 1, y: 2, freq: 1 },
    { x: 2, y: 4, freq: 1 },
    { x: 3, y: 6, freq: 1 },
  ]);
  const [statEditingData, setStatEditingData] = useState(false);

  // TABLE & GRAPHER state
  const [tableFx, setTableFx] = useState<Slot>(() =>
    createSlot([{ kind: 'pow', base: createSlot([{ kind: 'char', ch: 'X' }]), exp: createSlot([{ kind: 'char', ch: '2' }]) }])
  );
  const [tableGx, setTableGx] = useState<Slot>(() =>
    createSlot([
      { kind: 'char', ch: '2' },
      { kind: 'char', ch: 'X' },
      { kind: 'char', ch: '+' },
      { kind: 'char', ch: '1' },
    ])
  );
  const [tableTarget, setTableTarget] = useState<'fx' | 'gx'>('fx');
  const [tableParams, setTableParams] = useState({ start: -3, end: 3, step: 1 });
  const [tableRows, setTableRows] = useState<TableRow[]>([]);
  const [tableCursor, setTableCursor] = useState<CursorPos>({ slotId: tableFx.id, index: tableFx.items.length });

  // History & Saved Formulas & Extras
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadJson(STORAGE_HISTORY, []));
  const [formulas, setFormulas] = useState<SavedFormula[]>(() => loadJson(STORAGE_FORMULAS, []));
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [activeExtra, setActiveExtra] = useState<ActiveExtraPanel>('NONE');
  const [cheatInitialTab, setCheatInitialTab] = useState<'formulas' | 'const' | 'conv'>('formulas');
  const [menu, setMenu] = useState<LcdMenuState>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Persist settings, history, formulas, vars
  useEffect(() => {
    localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(settings));
  }, [settings]);
  useEffect(() => {
    localStorage.setItem(STORAGE_HISTORY, JSON.stringify(history.slice(0, 120)));
  }, [history]);
  useEffect(() => {
    localStorage.setItem(STORAGE_FORMULAS, JSON.stringify(formulas));
  }, [formulas]);
  useEffect(() => {
    localStorage.setItem(STORAGE_VARS, JSON.stringify(storedNums));
  }, [storedNums]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 1800);
  }, []);

  const copyToClipboard = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast(label);
      } catch {
        showToast('Clipboard blocked');
      }
    },
    [showToast]
  );

  const statSummary = useMemo(
    () => computeStatSummary(statRows, statSubMode),
    [statRows, statSubMode]
  );

  const evalEnv = useMemo<EvalEnv>(() => {
    const vars: Record<string, EvalValue> = {};
    for (const [k, v] of Object.entries(storedNums)) {
      vars[k] = { kind: 'scalar', dec: new Decimal(v), exact: null };
    }
    vars['Ans'] = ansValue;
    vars['PreAns'] = preAnsValue;
    return {
      mode,
      settings,
      vars,
      matrices,
      vectors,
      statFuncs: {
        evalStatFn: (name, arg) => evalStatFunction(statSummary, statSubMode, name, arg),
      },
      onAssignVar: (name, val) => {
        if (val.kind === 'scalar') {
          setStoredNums((prev) => ({ ...prev, [name]: val.dec.toNumber() }));
        }
      },
    };
  }, [mode, settings, storedNums, ansValue, preAnsValue, matrices, vectors, statSummary, statSubMode]);

  // Active slot & cursor depend on whether we are in TABLE editor or main expression editor
  const activeSlot = mode === 'TABLE' ? (tableTarget === 'fx' ? tableFx : tableGx) : exprRoot;
  const activeCursor = mode === 'TABLE' ? tableCursor : cursor;

  const currentResultText = useMemo(() => {
    if (errorMsg) return errorMsg;
    if (solveResultText) return solveResultText;
    if (mode === 'BASE-N') return formatBaseN(baseResult, baseKind);
    if (!lastEval) return '';
    if (lastEval.kind === 'matrix' && lastEval.matrix) {
      return lastEval.matrix.values.map((r) => `[${r.map(formatSmallNum).join(', ')}]`).join('\n');
    }
    if (lastEval.kind === 'vector' && lastEval.vector) {
      return `[${lastEval.vector.values.map(formatSmallNum).join(', ')}]`;
    }
    return formatEvalResultText(lastEval, settings, preferExact, engShift, forceSexagesimal);
  }, [errorMsg, solveResultText, mode, baseResult, baseKind, lastEval, settings, preferExact, engShift, forceSexagesimal]);

  const currentExprLatex = useMemo(() => slotToLatex(activeSlot), [activeSlot]);
  const currentResultLatex = useMemo(() => {
    if (!lastEval) return currentResultText;
    if (lastEval.exact && preferExact && settings.displayMode === 'MthIO' && engShift === 0 && !forceSexagesimal) {
      return exactToLatex(lastEval.exact, settings.fractionFormat);
    }
    return currentResultText;
  }, [lastEval, currentResultText, preferExact, settings, engShift, forceSexagesimal]);

  const setActiveSlotAndCursor = useCallback(
    (nextSlot: Slot, nextCur: CursorPos) => {
      if (mode === 'TABLE') {
        if (tableTarget === 'fx') setTableFx(nextSlot);
        else setTableGx(nextSlot);
        setTableCursor(nextCur);
      } else {
        setExprRoot(nextSlot);
        setCursor(nextCur);
      }
    },
    [mode, tableTarget, setExprRoot]
  );

  const clearOutputState = useCallback(() => {
    updateActiveRow({
      errorMsg: null,
      solveResultText: null,
      engShift: 0,
      forceSexagesimal: false,
    });
  }, [updateActiveRow]);

  const buildRowResultLabel = useCallback(
    (row: WorksheetRow): string => {
      if (mode === 'BASE-N') return formatBaseNShort(row.baseResult ?? baseResult, baseKind);
      const val = row.evalResult;
      if (!val) return '';
      if (val.kind === 'complex' && val.complex) {
        const disp =
          val.displayOverride === 'r<theta' || val.displayOverride === 'a+bi'
            ? val.displayOverride
            : settings.complexDisplay;
        return formatComplexOutput(val.complex, disp, settings, row.engShift, row.preferExact);
      }
      if (row.forceSexagesimal || val.displayOverride === 'sexagesimal') {
        return formatSexagesimal(val.dec);
      }
      if (row.engShift !== 0 && val.kind === 'scalar') {
        return formatEngineering(val.dec, row.engShift).text;
      }
      if (row.preferExact && val.exact && settings.displayMode === 'MthIO') {
        return exactToText(val.exact, settings.fractionFormat);
      }
      return formatDecimalCasio(val.dec, settings.numberFormat).text;
    },
    [mode, baseResult, baseKind, settings]
  );

  const buildAnsChipFromRow = useCallback(
    (row: WorksheetRow): ExprItem | null => {
      if (mode === 'BASE-N' && (row.baseResult !== null || baseResult !== 0)) {
        return { kind: 'token', label: 'Ans', fn: 'Ans' };
      }
      const val = row.evalResult;
      if (!val) return null;
      if (val.kind === 'matrix') return { kind: 'token', label: 'MatAns', fn: 'MatAns' };
      if (val.kind === 'vector') return { kind: 'token', label: 'VctAns', fn: 'VctAns' };

      const label = buildRowResultLabel(row);
      let value: SerializedChipValue;
      if (val.kind === 'complex' && val.complex) {
        value = {
          kind: 'complex',
          re: val.complex.re.toString(),
          im: val.complex.im.toString(),
          exactRe: val.complex.exactRe ? serializeExact(val.complex.exactRe) : null,
          exactIm: val.complex.exactIm ? serializeExact(val.complex.exactIm) : null,
        };
      } else {
        value = {
          kind: 'scalar',
          dec: val.dec.toString(),
          exact: val.exact ? serializeExact(val.exact) : null,
        };
      }
      return { kind: 'anschip', label, value };
    },
    [mode, baseResult, buildRowResultLabel]
  );

  const spawnRowAndFocus = useCallback(
    (slot: Slot, nextCur: CursorPos) => {
      const nextRow = makeWorksheetRow(slot);
      setWorksheetRows((prev) => [...prev, nextRow]);
      focusRow(nextRow.id);
      setCursor(nextCur);
      setJustEvaluated(false);
      scrollLcdToBottom();
    },
    [focusRow, scrollLcdToBottom]
  );

  const insertItems = useCallback(
    (items: ExprItem[], cursorOverride?: CursorPos) => {
      if (justEvaluated && mode !== 'TABLE') {
        const fresh = createSlot(items);
        const targetCur = cursorOverride ?? { slotId: fresh.id, index: fresh.items.length };
        spawnRowAndFocus(fresh, targetCur);
        return;
      }
      clearOutputState();
      setJustEvaluated(false);
      const { root, cursor: nextCur } = insertItemsAtCursor(activeSlot, activeCursor, items, cursorOverride);
      setActiveSlotAndCursor(root, nextCur);
    },
    [justEvaluated, mode, spawnRowAndFocus, clearOutputState, activeSlot, activeCursor, setActiveSlotAndCursor]
  );

  const chainWithOperator = useCallback(
    (opType: 'item' | 'frac' | 'pow-2' | 'pow-3' | 'pow--1' | 'pow-open', opItem?: ExprItem) => {
      const chip = buildAnsChipFromRow(activeRow);
      if (!chip) return false;

      if (opType === 'frac') {
        const num = createSlot([chip]);
        const den = createSlot();
        const fresh = createSlot([{ kind: 'frac', num, den }]);
        spawnRowAndFocus(fresh, { slotId: den.id, index: 0 });
        return true;
      }
      if (opType === 'pow-2' || opType === 'pow-3' || opType === 'pow--1' || opType === 'pow-open') {
        const base = createSlot([chip]);
        const expItems: ExprItem[] =
          opType === 'pow-2'
            ? [{ kind: 'char', ch: '2' }]
            : opType === 'pow-3'
              ? [{ kind: 'char', ch: '3' }]
              : opType === 'pow--1'
                ? [{ kind: 'char', ch: '-' }, { kind: 'char', ch: '1' }]
                : [];
        const exp = createSlot(expItems);
        const fresh = createSlot([{ kind: 'pow', base, exp }]);
        const nextCur =
          opType === 'pow-open'
            ? { slotId: exp.id, index: 0 }
            : { slotId: fresh.id, index: 1 };
        spawnRowAndFocus(fresh, nextCur);
        return true;
      }
      if (opItem) {
        const fresh = createSlot([chip, opItem]);
        spawnRowAndFocus(fresh, { slotId: fresh.id, index: 2 });
        return true;
      }
      return false;
    },
    [activeRow, buildAnsChipFromRow, spawnRowAndFocus]
  );

  const handleClearAll = useCallback(
    (forceWholeSheet = false) => {
      setMenu(null);
      setShiftState('NONE');
      setSecondActive(false);
      setStoPending(false);
      setRclPending(false);
      setHistoryIdx(-1);
      setJustEvaluated(false);
      if (mode === 'TABLE') {
        clearOutputState();
        const fresh = createSlot();
        setActiveSlotAndCursor(fresh, { slotId: fresh.id, index: 0 });
      } else if (mode === 'EQN') {
        setEqnResult(null);
      } else if (mode === 'MATRIX' && activeMatEdit) {
        setActiveMatEdit(null);
      } else if (mode === 'VECTOR' && activeVctEdit) {
        setActiveVctEdit(null);
      } else if (mode === 'STAT' && statEditingData) {
        setStatEditingData(false);
      } else {
        const isCurrentEmpty =
          activeRow.slot.items.length === 0 &&
          !activeRow.evalResult &&
          !activeRow.errorMsg &&
          !activeRow.solveResultText;
        if (forceWholeSheet || isCurrentEmpty || worksheetRows.length <= 1) {
          const freshRow = makeWorksheetRow();
          setWorksheetRows([freshRow]);
          focusRow(freshRow.id);
          setCursor({ slotId: freshRow.slot.id, index: 0 });
        } else {
          const freshSlot = createSlot();
          updateActiveRow({
            slot: freshSlot,
            evalResult: null,
            baseResult: null,
            errorMsg: null,
            solveResultText: null,
            engShift: 0,
            forceSexagesimal: false,
          });
          setCursor({ slotId: freshSlot.id, index: 0 });
        }
      }
    },
    [
      mode,
      activeMatEdit,
      activeVctEdit,
      statEditingData,
      activeRow,
      worksheetRows.length,
      clearOutputState,
      focusRow,
      setActiveSlotAndCursor,
      updateActiveRow,
    ]
  );

  const executeEvaluation = useCallback(
    (forceDecimal = false, customVars?: Record<string, number>) => {
      clearOutputState();
      setMenu(null);

      if (mode === 'EQN') {
        let res: EqnResult;
        if (eqnSubMode === '2x2') {
          res = solveLinear2x2(
            eqnCoeffs[0][0], eqnCoeffs[0][1], eqnCoeffs[0][2],
            eqnCoeffs[1][0], eqnCoeffs[1][1], eqnCoeffs[1][2]
          );
        } else if (eqnSubMode === '3x3') {
          res = solveLinear3x3(eqnCoeffs.slice(0, 3).map((r) => r.slice(0, 4)));
        } else if (eqnSubMode === 'QUAD') {
          res = solveQuadratic(eqnCoeffs[0][0], eqnCoeffs[0][1], eqnCoeffs[0][2]);
        } else {
          res = solveCubic(eqnCoeffs[0][0], eqnCoeffs[0][1], eqnCoeffs[0][2], eqnCoeffs[0][3]);
        }
        setEqnResult(res);
        return;
      }

      if (mode === 'TABLE') {
        try {
          const rows = generateFunctionTable(
            tableFx,
            tableGx.items.length > 0 ? tableGx : null,
            tableParams.start,
            tableParams.end,
            tableParams.step,
            evalEnv
          );
          setTableRows(rows);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Range ERROR');
        }
        return;
      }

      if (mode === 'BASE-N') {
        try {
          if (exprRoot.items.length === 0) return;
          const v = evaluateBaseN(exprRoot, baseKind, baseResult);
          setBaseResult(v);
          updateActiveRow({ baseResult: v, errorMsg: null, solveResultText: null });
          setJustEvaluated(true);
          scrollLcdToBottom();
          const formatted = formatBaseN(v, baseKind);
          const entry: HistoryEntry = {
            id: `${Date.now()}-${Math.random()}`,
            timestamp: Date.now(),
            mode,
            expr: cloneSlot(exprRoot),
            exprText: slotToText(exprRoot),
            latex: slotToLatex(exprRoot),
            resultText: `${formatted} (${baseKind})`,
            resultLatex: formatted,
          };
          setHistory((prev) => [entry, ...prev].slice(0, 120));
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : 'Syntax ERROR');
          setJustEvaluated(false);
        }
        return;
      }

      if (exprRoot.items.length === 0) return;

      // Check for STO inside expression or normal eval
      const runEnv: EvalEnv = customVars
        ? {
            ...evalEnv,
            vars: {
              ...evalEnv.vars,
              ...Object.fromEntries(
                Object.entries(customVars).map(([k, val]) => [
                  k,
                  { kind: 'scalar' as const, dec: new Decimal(val), exact: null },
                ])
              ),
            },
          }
        : evalEnv;

      try {
        const val = evaluateSlot(exprRoot, runEnv);
        setPreAnsValue(ansValue);
        setAnsValue(val);
        if (val.kind === 'matrix' && val.matrix) {
          setMatrices((prev) => ({ ...prev, MatAns: val.matrix! }));
        }
        if (val.kind === 'vector' && val.vector) {
          setVectors((prev) => ({ ...prev, VctAns: val.vector! }));
        }
        const useExact = !forceDecimal && settings.displayMode === 'MthIO';
        updateActiveRow({
          evalResult: val,
          preferExact: useExact,
          errorMsg: null,
          solveResultText: null,
          engShift: 0,
          forceSexagesimal: false,
        });
        setJustEvaluated(true);
        setHistoryIdx(-1);
        scrollLcdToBottom();

        const resText =
          val.kind === 'matrix' && val.matrix
            ? `MatAns (${val.matrix.rows}×${val.matrix.cols})`
            : val.kind === 'vector' && val.vector
              ? `VctAns (${val.vector.values.map(formatSmallNum).join(', ')})`
              : formatEvalResultText(val, settings, useExact, 0, false);

        const resLatex =
          val.exact && useExact ? exactToLatex(val.exact, settings.fractionFormat) : resText;

        const entry: HistoryEntry = {
          id: `${Date.now()}-${Math.random()}`,
          timestamp: Date.now(),
          mode,
          expr: cloneSlot(exprRoot),
          exprText: slotToText(exprRoot),
          latex: slotToLatex(exprRoot),
          resultText: resText,
          resultLatex: resLatex,
        };
        setHistory((prev) => [entry, ...prev].slice(0, 120));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Math ERROR');
        setJustEvaluated(false);
      }
    },
    [
      mode,
      eqnSubMode,
      eqnCoeffs,
      tableFx,
      tableGx,
      tableParams,
      evalEnv,
      exprRoot,
      baseKind,
      baseResult,
      ansValue,
      settings,
      clearOutputState,
      updateActiveRow,
      scrollLcdToBottom,
      setErrorMsg,
    ]
  );

  const handleMenuPick = useCallback(
    (numKey: string) => {
      if (!menu) return;
      const n = Number(numKey);

      if (menu.kind === 'MODE') {
        const modes: CalcMode[] = ['COMP', 'CMPLX', 'STAT', 'BASE-N', 'EQN', 'MATRIX', 'TABLE', 'VECTOR'];
        const chosen = modes[n - 1];
        if (!chosen) return;
        setMode(chosen);
        setMenu(null);
        setErrorMsg(null);
        setLastEval(null);
        setEqnResult(null);
        setActiveMatEdit(chosen === 'MATRIX' ? 'MatA' : null);
        setActiveVctEdit(chosen === 'VECTOR' ? 'VctA' : null);
        setStatEditingData(chosen === 'STAT');
        if (chosen === 'TABLE') {
          setTableCursor({ slotId: tableFx.id, index: tableFx.items.length });
        } else {
          const freshRow = makeWorksheetRow();
          setWorksheetRows([freshRow]);
          focusRow(freshRow.id);
          setCursor({ slotId: freshRow.slot.id, index: 0 });
          setJustEvaluated(false);
        }
        return;
      }

      if (menu.kind === 'SETUP') {
        if (menu.page === 1) {
          if (n === 1) setSettings((s) => ({ ...s, displayMode: 'MthIO' }));
          else if (n === 2) setSettings((s) => ({ ...s, displayMode: 'LineIO' }));
          else if (n === 3) setSettings((s) => ({ ...s, angleUnit: 'DEG' }));
          else if (n === 4) setSettings((s) => ({ ...s, angleUnit: 'RAD' }));
          else if (n === 5) setSettings((s) => ({ ...s, angleUnit: 'GRAD' }));
          else if (n === 6) {
            setMenu({ kind: 'SETUP_DIGITS', target: 'FIX' });
            return;
          } else if (n === 7) {
            setMenu({ kind: 'SETUP_DIGITS', target: 'SCI' });
            return;
          } else if (n === 8) {
            setMenu({ kind: 'SETUP_DIGITS', target: 'NORM' });
            return;
          }
          setMenu(null);
        } else {
          if (n === 1) setSettings((s) => ({ ...s, fractionFormat: 'ab/c' }));
          else if (n === 2) setSettings((s) => ({ ...s, fractionFormat: 'd/c' }));
          else if (n === 3)
            setSettings((s) => ({ ...s, complexDisplay: s.complexDisplay === 'a+bi' ? 'r<theta' : 'a+bi' }));
          else if (n === 4) setSettings((s) => ({ ...s, statFreq: !s.statFreq }));
          else if (n === 5) {
            const themes: ThemeMode[] = ['mint', 'oled-dark', 'classic', 'modern-light'];
            setSettings((s) => ({ ...s, theme: themes[(themes.indexOf(s.theme) + 1) % themes.length] }));
          } else if (n === 6) {
            setSettings((s) => ({ ...s, haptics: !s.haptics }));
          }
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'SETUP_DIGITS') {
        const target = menu.target;
        if (target === 'NORM') {
          if (n === 1 || n === 2) {
            setSettings((s) => ({ ...s, numberFormat: { kind: 'NORM', variant: n } }));
            setMenu(null);
          }
        } else if (n >= 0 && n <= 9) {
          setSettings((s) => ({ ...s, numberFormat: { kind: target, digits: n } }));
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'CLR') {
        if (n === 1) {
          setSettings((s) => ({
            ...DEFAULT_SETTINGS,
            theme: s.theme,
            haptics: s.haptics,
          }));
          showToast('Setup reset');
        } else if (n === 2) {
          setStoredNums({ A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0, Y: 0, M: 0 });
          setAnsValue({ kind: 'scalar', dec: new Decimal(0), exact: exactFromInt(0) });
          showToast('Memory cleared');
        } else if (n === 3) {
          setSettings(DEFAULT_SETTINGS);
          setStoredNums({ A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0, Y: 0, M: 0 });
          setAnsValue({ kind: 'scalar', dec: new Decimal(0), exact: exactFromInt(0) });
          handleClearAll(true);
          showToast('All cleared');
        }
        setMenu(null);
        return;
      }

      if (menu.kind === 'HYP') {
        const fns = menu.inverse
          ? ['asinh', 'acosh', 'atanh']
          : ['sinh', 'cosh', 'tanh'];
        const labels = menu.inverse
          ? ['sinh⁻¹(', 'cosh⁻¹(', 'tanh⁻¹(']
          : ['sinh(', 'cosh(', 'tanh('];
        if (n >= 1 && n <= 3) {
          insertItems([{ kind: 'token', label: labels[n - 1], fn: fns[n - 1] }]);
          setMenu(null);
        } else if (n >= 4 && n <= 6) {
          const invFns = ['asinh', 'acosh', 'atanh'];
          const invLabels = ['sinh⁻¹(', 'cosh⁻¹(', 'tanh⁻¹('];
          insertItems([{ kind: 'token', label: invLabels[n - 4], fn: invFns[n - 4] }]);
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'CMPLX') {
        if (n === 1) insertItems([{ kind: 'token', label: 'arg(', fn: 'arg' }]);
        else if (n === 2) insertItems([{ kind: 'token', label: 'Conjg(', fn: 'Conjg' }]);
        else if (n === 3) {
          const it: ExprItem = { kind: 'token', label: '▸r∠θ', fn: 'toPolar' };
          if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
        } else if (n === 4) {
          const it: ExprItem = { kind: 'token', label: '▸a+bi', fn: 'toRect' };
          if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
        }
        setMenu(null);
        return;
      }

      if (menu.kind === 'BASE') {
        if (menu.page === 1) {
          const chainOrInsert = (it: ExprItem) => {
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
          };
          if (n === 1) chainOrInsert({ kind: 'token', label: ' and ', fn: 'and' });
          else if (n === 2) chainOrInsert({ kind: 'token', label: ' or ', fn: 'or' });
          else if (n === 3) chainOrInsert({ kind: 'token', label: ' xor ', fn: 'xor' });
          else if (n === 4) chainOrInsert({ kind: 'token', label: ' xnor ', fn: 'xnor' });
          else if (n === 5) insertItems([{ kind: 'token', label: 'Not(', fn: 'Not' }]);
          else if (n === 6) insertItems([{ kind: 'token', label: 'Neg(', fn: 'Neg' }]);
          setMenu(null);
        } else {
          const prefs = ['ᵈ', 'ʰ', 'ᵇ', 'ᵒ'];
          if (n >= 1 && n <= 4) {
            insertItems([{ kind: 'char', ch: prefs[n - 1] }]);
            setMenu(null);
          }
        }
        return;
      }

      if (menu.kind === 'MATRIX') {
        if (n === 1) {
          setActiveMatEdit('MatA');
          setMenu(null);
        } else if (n === 2) {
          setActiveMatEdit(null);
          insertItems([{ kind: 'token', label: 'MatA', fn: 'MatA' }]);
          setMenu(null);
        } else if (n === 3) {
          setActiveMatEdit(null);
          insertItems([{ kind: 'token', label: 'MatB', fn: 'MatB' }]);
          setMenu(null);
        } else if (n === 4) {
          setActiveMatEdit(null);
          insertItems([{ kind: 'token', label: 'MatC', fn: 'MatC' }]);
          setMenu(null);
        } else if (n === 5) {
          setActiveMatEdit(null);
          insertItems([{ kind: 'token', label: 'MatAns', fn: 'MatAns' }]);
          setMenu(null);
        } else if (n === 6) {
          setActiveMatEdit(null);
          insertItems([{ kind: 'token', label: 'det(', fn: 'det' }]);
          setMenu(null);
        } else if (n === 7) {
          setActiveMatEdit(null);
          insertItems([{ kind: 'token', label: 'Trn(', fn: 'Trn' }]);
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'VECTOR') {
        if (n === 1) {
          setActiveVctEdit('VctA');
          setMenu(null);
        } else if (n === 2) {
          setActiveVctEdit(null);
          insertItems([{ kind: 'token', label: 'VctA', fn: 'VctA' }]);
          setMenu(null);
        } else if (n === 3) {
          setActiveVctEdit(null);
          insertItems([{ kind: 'token', label: 'VctB', fn: 'VctB' }]);
          setMenu(null);
        } else if (n === 4) {
          setActiveVctEdit(null);
          insertItems([{ kind: 'token', label: 'VctC', fn: 'VctC' }]);
          setMenu(null);
        } else if (n === 5) {
          setActiveVctEdit(null);
          insertItems([{ kind: 'token', label: 'VctAns', fn: 'VctAns' }]);
          setMenu(null);
        } else if (n === 6) {
          setActiveVctEdit(null);
          const it: ExprItem = { kind: 'token', label: '•', fn: 'dot' };
          if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'STAT') {
        const sub = menu.sub ?? 'MAIN';
        if (sub === 'MAIN') {
          if (n === 1 || n === 2) {
            setStatEditingData(true);
            setMenu(null);
          } else if (n === 3) setMenu({ kind: 'STAT', sub: 'SUM' });
          else if (n === 4) setMenu({ kind: 'STAT', sub: 'VAR' });
          else if (n === 5) setMenu({ kind: 'STAT', sub: statSubMode === '1-VAR' ? 'MINMAX' : 'REG' });
          else if (n === 6) setMenu({ kind: 'STAT', sub: 'DISTR' });
          return;
        }
        setStatEditingData(false);
        const pickStatToken = (label: string, key: string) => {
          insertItems([{ kind: 'token', label, fn: `stat:${key}` }]);
          setMenu(null);
        };
        if (sub === 'SUM') {
          if (n === 1) pickStatToken('Σx²', 'sumX2');
          else if (n === 2) pickStatToken('Σx', 'sumX');
          else if (n === 3) pickStatToken('Σy²', 'sumY2');
          else if (n === 4) pickStatToken('Σy', 'sumY');
          else if (n === 5) pickStatToken('Σxy', 'sumXY');
        } else if (sub === 'VAR') {
          if (n === 1) pickStatToken('n', 'n');
          else if (n === 2) pickStatToken('x̄', 'meanX');
          else if (n === 3) pickStatToken('σx', 'popStdX');
          else if (n === 4) pickStatToken('sx', 'sampStdX');
          else if (n === 5) pickStatToken('ȳ', 'meanY');
          else if (n === 6) pickStatToken('σy', 'popStdY');
          else if (n === 7) pickStatToken('sy', 'sampStdY');
        } else if (sub === 'MINMAX') {
          if (n === 1) pickStatToken('minX', 'minX');
          else if (n === 2) pickStatToken('maxX', 'maxX');
          else if (n === 3) pickStatToken('Q1', 'q1');
          else if (n === 4) pickStatToken('Med', 'med');
          else if (n === 5) pickStatToken('Q3', 'q3');
        } else if (sub === 'REG') {
          if (n === 1) pickStatToken('A', 'A');
          else if (n === 2) pickStatToken('B', 'B');
          else if (n === 3) pickStatToken(statSubMode === '_+CX^2' ? 'C' : 'r', statSubMode === '_+CX^2' ? 'C' : 'r');
          else if (n === 4) pickStatToken('x̂(', 'xHat');
          else if (n === 5) pickStatToken('ŷ(', 'yHat');
        } else if (sub === 'DISTR') {
          if (n === 1) pickStatToken('P(', 'P');
          else if (n === 2) pickStatToken('Q(', 'Q');
          else if (n === 3) pickStatToken('R(', 'R');
          else if (n === 4) pickStatToken('▸t(', 't');
        }
        return;
      }

      if (menu.kind === 'DRG') {
        const syms = ['°', 'ʳ', 'ᵍ'];
        if (n >= 1 && n <= 3) {
          insertItems([{ kind: 'char', ch: syms[n - 1] }]);
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'FUNC') {
        if (n === 1) insertItems([{ kind: 'token', label: 'GCD(', fn: 'gcd' }]);
        else if (n === 2) insertItems([{ kind: 'token', label: 'LCM(', fn: 'lcm' }]);
        else if (n === 3) insertItems([{ kind: 'token', label: 'Ceil(', fn: 'ceil' }]);
        else if (n === 4) insertItems([{ kind: 'token', label: 'Floor(', fn: 'floor' }]);
        else if (n === 5) insertItems([{ kind: 'token', label: 'Cot(', fn: 'cot' }]);
        else if (n === 6) insertItems([{ kind: 'token', label: 'Cot⁻¹(', fn: 'acot' }]);
        else if (n === 7) {
          const fn = createSlot();
          const to = createSlot();
          insertItems([{ kind: 'limit', fn, to }], { slotId: fn.id, index: 0 });
        } else if (n === 8) {
          const fn = createSlot();
          const start = createSlot();
          const end = createSlot();
          insertItems([{ kind: 'prod', fn, start, end }], { slotId: fn.id, index: 0 });
        }
        setMenu(null);
        return;
      }

      if (menu.kind === 'SI') {
        const exps = ['3', '6', '9', '12', '-3', '-6', '-9', '-12'];
        const expStr = exps[n - 1];
        if (expStr) {
          insertItems([
            { kind: 'char', ch: '×10^' },
            ...[...expStr].map((ch) => ({ kind: 'char' as const, ch })),
          ]);
          setMenu(null);
        }
        return;
      }

      if (menu.kind === 'CODE_INPUT') {
        if (!/^\d$/.test(numKey)) return;
        const nextDigits = menu.digits + numKey;
        if (nextDigits.length >= 2) {
          const code = Number(nextDigits);
          if (menu.target === 'CONST') {
            const c = CASIO_CONSTANTS.find((x) => x.code === code);
            if (c) insertItems([{ kind: 'const', code: c.code, symbol: c.symbol }]);
            else showToast('CONST 01–40 only');
          } else {
            const c = CASIO_CONVERSIONS.find((x) => x.code === code);
            if (c) {
              const it: ExprItem = { kind: 'conv', code: c.code, label: c.label };
              if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            } else showToast('CONV 01–40 only');
          }
          setMenu(null);
        } else {
          setMenu({ ...menu, digits: nextDigits });
        }
      }
    },
    [
      menu,
      showToast,
      handleClearAll,
      insertItems,
      statSubMode,
      tableFx.id,
      tableFx.items.length,
      justEvaluated,
      chainWithOperator,
    ]
  );

  const handleKeyPress = useCallback(
    (keyId: string, forceShift = false) => {
      const isControl = keyId === 'SHIFT' || keyId === 'ALPHA' || keyId === 'AC' || keyId === 'EQ';
      void triggerHaptic(isControl || forceShift ? 'medium' : 'light', settings.haptics);

      if (keyId === 'SHIFT') {
        setSecondActive(false);
        setShiftState((s) => (s === 'SHIFT' ? 'NONE' : 'SHIFT'));
        return;
      }
      if (keyId === 'ALPHA') {
        setSecondActive(false);
        setShiftState((s) => (s === 'ALPHA' ? 'NONE' : 'ALPHA'));
        return;
      }
      if (keyId === '2ND') {
        setShiftState('NONE');
        setSecondActive((s) => !s);
        return;
      }
      if (keyId === 'AC') {
        if (forceShift || shiftState === 'SHIFT') {
          setShiftState('NONE');
          setSecondActive(false);
          setMenu({ kind: 'CLR' });
          return;
        }
        handleClearAll();
        return;
      }

      const wasSecond = secondActive;
      const effShift: ShiftState = forceShift ? 'SHIFT' : shiftState;
      setShiftState('NONE');
      if (wasSecond && !forceShift) {
        setSecondActive(false);
      }

      // Handle interactive variable prompt for CALC / SOLVE
      if (menu?.kind === 'PROMPT_VARS') {
        if (/^[0-9.]$/.test(keyId) || keyId === 'DOT' || keyId === 'NEG') {
          const ch = keyId === 'DOT' ? '.' : keyId === 'NEG' ? '-' : keyId;
          setMenu({ ...menu, input: menu.input + ch });
          return;
        }
        if (keyId === 'DEL') {
          setMenu({ ...menu, input: menu.input.slice(0, -1) });
          return;
        }
        if (keyId === 'EQ') {
          const varName = menu.varNames[menu.idx];
          const val = Number(menu.input || '0');
          const nextNums = { ...storedNums, [varName]: val };
          setStoredNums(nextNums);
          if (menu.idx + 1 < menu.varNames.length) {
            const nextV = menu.varNames[menu.idx + 1];
            setMenu({ ...menu, idx: menu.idx + 1, input: String(nextNums[nextV] ?? 0) });
          } else {
            const action = menu.action;
            setMenu(null);
            if (action === 'CALC') {
              executeEvaluation(false, nextNums);
            } else {
              try {
                const { x, residual } = solveEquationSlot(exprRoot, val, {
                  ...evalEnv,
                  vars: {
                    ...evalEnv.vars,
                    X: { kind: 'scalar', dec: new Decimal(xOr(val)), exact: null },
                  },
                });
                setStoredNums((p) => ({ ...p, X: x }));
                const xEval: EvalValue = { kind: 'scalar', dec: new Decimal(x), exact: null };
                setAnsValue(xEval);
                setLastEval(xEval);
                setSolveResultText(`X = ${formatDecimalCasio(new Decimal(x), settings.numberFormat).text}   (L−R = ${residual.toExponential(2)})`);
              } catch (err) {
                setErrorMsg(err instanceof Error ? err.message : "Can't Solve");
              }
            }
          }
          return;
        }
      }

      // Handle STO / RCL pending variable key
      const varMap: Record<string, string> = {
        NEG: 'A',
        DEG: 'B',
        HYP: 'C',
        SIN: 'D',
        COS: 'E',
        TAN: 'F',
        RPAREN: 'X',
        SD: 'Y',
        MPLUS: 'M',
      };
      if (stoPending) {
        setStoPending(false);
        const vName = varMap[keyId];
        if (vName) {
          let valToStore = ansValue.dec.toNumber();
          if (exprRoot.items.length > 0 && !lastEval) {
            try {
              const ev = evaluateSlot(exprRoot, evalEnv);
              if (ev.kind === 'scalar') valToStore = ev.dec.toNumber();
            } catch {
              // ignore
            }
          } else if (lastEval && lastEval.kind === 'scalar') {
            valToStore = lastEval.dec.toNumber();
          }
          setStoredNums((prev) => ({ ...prev, [vName]: valToStore }));
          showToast(`Stored → ${vName} (${formatSmallNum(valToStore)})`);
          return;
        }
      }
      if (rclPending) {
        setRclPending(false);
        const vName = varMap[keyId];
        if (vName) {
          setMenu(null);
          insertItems([{ kind: 'char', ch: vName }]);
          return;
        }
      }

      // If an LCD menu is open and user presses a digit key 0-9, route directly to menu!
      if (menu && /^[0-9]$/.test(keyId)) {
        handleMenuPick(keyId);
        return;
      }

      // MODE / SETUP
      if (keyId === 'MODE') {
        if (effShift === 'SHIFT') {
          setMenu({ kind: 'SETUP', page: 1 });
        } else {
          setMenu((cur) => (cur?.kind === 'MODE' ? null : { kind: 'MODE' }));
        }
        return;
      }

      // DEL / INS
      if (keyId === 'DEL') {
        if (menu?.kind === 'CODE_INPUT') {
          setMenu({ ...menu, digits: menu.digits.slice(0, -1) });
          return;
        }
        setJustEvaluated(false);
        clearOutputState();
        const { root, cursor: nextCur } = deleteAtCursor(activeSlot, activeCursor);
        setActiveSlotAndCursor(root, nextCur);
        return;
      }

      // Equals / Approximate / History (SHIFT+= or 2nd+=)
      if (keyId === 'EQ') {
        if (effShift === 'SHIFT' || wasSecond) {
          setActiveExtra('HISTORY');
          return;
        }
        executeEvaluation(false);
        return;
      }

      // 2nd flipped-pad mode (executes secondary functions shown directly on keys)
      if (wasSecond && effShift === 'NONE') {
        switch (keyId) {
          case 'FRAC': {
            const it: ExprItem = { kind: 'token', label: ' ÷R ', fn: 'divR' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'SQRT': {
            const it: ExprItem = { kind: 'token', label: ' mod ', fn: 'mod' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'X2': {
            if (justEvaluated && mode !== 'TABLE' && chainWithOperator('pow-3')) return;
            const { root, cursor: nextCur } = wrapPrecedingAtomWithPower(
              activeSlot,
              activeCursor,
              [{ kind: 'char', ch: '3' }],
              false
            );
            setActiveSlotAndCursor(root, nextCur);
            return;
          }
          case 'POW': {
            const idx = createSlot();
            const rad = createSlot();
            insertItems([{ kind: 'nroot', idx, rad }], { slotId: idx.id, index: 0 });
            return;
          }
          case 'LOG': {
            const base = createSlot([{ kind: 'char', ch: '1' }, { kind: 'char', ch: '0' }]);
            const exp = createSlot();
            insertItems([{ kind: 'pow', base, exp }], { slotId: exp.id, index: 0 });
            return;
          }
          case 'LN': {
            const base = createSlot([{ kind: 'char', ch: 'e' }]);
            const exp = createSlot();
            insertItems([{ kind: 'pow', base, exp }], { slotId: exp.id, index: 0 });
            return;
          }
          case 'NEG':
            if (mode === 'CMPLX') {
              const it: ExprItem = { kind: 'char', ch: '∠' };
              if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            } else showToast('∠ is for CMPLX mode');
            return;
          case 'DEG':
            if (lastEval && lastEval.kind === 'scalar' && lastEval.dec.isInteger()) {
              let n = Math.abs(lastEval.dec.toNumber());
              if (n >= 2 && n <= 1e12) {
                const factors: string[] = [];
                for (let p = 2; p * p <= n; p++) {
                  let cnt = 0;
                  while (n % p === 0) {
                    n /= p;
                    cnt++;
                  }
                  if (cnt > 0) factors.push(cnt > 1 ? `${p}^${cnt}` : `${p}`);
                }
                if (n > 1) factors.push(`${n}`);
                setSolveResultText(`FACT: ${factors.join(' × ')}`);
                return;
              }
            }
            showToast('FACT works on integer results');
            return;
          case 'HYP': {
            const inner = createSlot();
            insertItems([{ kind: 'abs', inner }], { slotId: inner.id, index: 0 });
            return;
          }
          case 'SIN':
            insertItems([{ kind: 'token', label: 'sin⁻¹(', fn: 'asin' }]);
            return;
          case 'COS':
            insertItems([{ kind: 'token', label: 'cos⁻¹(', fn: 'acos' }]);
            return;
          case 'TAN':
            insertItems([{ kind: 'token', label: 'tan⁻¹(', fn: 'atan' }]);
            return;
          case 'RCL':
            setStoredNums({ A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0, Y: 0, M: 0, t: 0 });
            showToast('Variables cleared (CLRv)');
            return;
          case 'ENG':
            insertItems([{ kind: 'token', label: 'Cot(', fn: 'cot' }]);
            return;
          case 'LPAREN':
            insertItems([{ kind: 'token', label: 'Cot⁻¹(', fn: 'acot' }]);
            return;
          case 'RPAREN':
            insertItems([{ kind: 'char', ch: ',' }]);
            return;
          case 'SD':
            setSettings((s) => ({ ...s, fractionFormat: s.fractionFormat === 'd/c' ? 'ab/c' : 'd/c' }));
            setPreferExact(true);
            return;
          case 'MPLUS':
            if (lastEval && lastEval.kind === 'scalar') {
              const v = lastEval.dec.toNumber();
              setStoredNums((prev) => ({ ...prev, M: (prev.M ?? 0) - v }));
              showToast('M− subtracted');
            }
            return;
          case 'CALC':
            if (exprRoot.items.length > 0) {
              setMenu({
                kind: 'PROMPT_VARS',
                action: 'SOLVE',
                varNames: ['X'],
                idx: 0,
                input: String(storedNums['X'] ?? 0),
              });
            }
            return;
          case 'INTEGRAL': {
            const fn = createSlot();
            const at = createSlot();
            insertItems([{ kind: 'deriv', fn, at }], { slotId: fn.id, index: 0 });
            return;
          }
          case 'XINV': {
            const it: ExprItem = { kind: 'char', ch: '!' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'LOGBASE': {
            const fn = createSlot();
            const start = createSlot();
            const end = createSlot();
            insertItems([{ kind: 'prod', fn, start, end }], { slotId: fn.id, index: 0 });
            return;
          }
          case '7':
            setMenu({ kind: 'CODE_INPUT', target: 'CONST', digits: '' });
            return;
          case '8':
            setMenu({ kind: 'SI' });
            return;
          case '9': {
            const fn = createSlot();
            const to = createSlot();
            insertItems([{ kind: 'limit', fn, to }], { slotId: fn.id, index: 0 });
            return;
          }
          case '4':
            if (mode === 'MATRIX') setMenu({ kind: 'MATRIX' });
            else setActiveMatEdit('MatA');
            return;
          case '5':
            if (mode === 'VECTOR') setMenu({ kind: 'VECTOR' });
            else setActiveVctEdit('VctA');
            return;
          case '6':
            setMenu({ kind: 'FUNC' });
            return;
          case 'MUL':
            insertItems([{ kind: 'token', label: 'GCD(', fn: 'gcd' }]);
            return;
          case 'DIV':
            insertItems([{ kind: 'token', label: 'LCM(', fn: 'lcm' }]);
            return;
          case '1':
            if (mode === 'STAT') setMenu({ kind: 'STAT', sub: 'MAIN' });
            else showToast('Switch to STAT via MODE → 3');
            return;
          case '2':
            if (mode === 'CMPLX') setMenu({ kind: 'CMPLX' });
            else showToast('Switch to CMPLX via MODE → 2');
            return;
          case '3':
            if (mode === 'BASE-N') setMenu({ kind: 'BASE', page: 1 });
            else if (mode === 'STAT') setMenu({ kind: 'STAT', sub: 'DISTR' });
            else showToast('Use MODE → 3 (STAT) or 4 (BASE-N)');
            return;
          case 'ADD':
            insertItems([{ kind: 'token', label: 'Ceil(', fn: 'ceil' }]);
            return;
          case 'SUB':
            insertItems([{ kind: 'token', label: 'Floor(', fn: 'floor' }]);
            return;
          case '0': {
            const toCopy = currentResultText || slotToText(activeSlot);
            void copyToClipboard(toCopy, 'Copied');
            return;
          }
          case 'DOT':
            insertItems([{ kind: 'token', label: 'Ran#', fn: 'Ran#' }]);
            return;
          case 'EXP10':
            insertItems([{ kind: 'char', ch: 'π' }]);
            return;
          case 'ANS':
            insertItems([{ kind: 'char', ch: '∞' }]);
            return;
        }
      }

      // ALPHA lavender layer (variables a-f, x, y, m, t + extra lavender functions)
      if (effShift === 'ALPHA') {
        const alphaVar = varMap[keyId];
        if (alphaVar) {
          insertItems([{ kind: 'char', ch: alphaVar }]);
          return;
        }
        if (keyId === 'LN') {
          insertItems([{ kind: 'char', ch: 't' }]);
          return;
        }
        if (keyId === 'CALC') {
          insertItems([{ kind: 'char', ch: '=' }]);
          return;
        }
        if (keyId === 'INTEGRAL') {
          insertItems([{ kind: 'char', ch: ',' }]);
          return;
        }
        if (keyId === 'XINV') {
          insertItems([{ kind: 'char', ch: '=' }]);
          return;
        }
        if (keyId === 'LOGBASE') {
          const fn = createSlot();
          const start = createSlot();
          const end = createSlot();
          insertItems([{ kind: 'prod', fn, start, end }], { slotId: fn.id, index: 0 });
          return;
        }
        if (keyId === 'FRAC') {
          const it: ExprItem = { kind: 'token', label: ' ÷R ', fn: 'divR' };
          if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
          return;
        }
        if (keyId === 'SQRT') {
          const it: ExprItem = { kind: 'token', label: ' mod ', fn: 'mod' };
          if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
          return;
        }
        if (keyId === 'X2') {
          handleClearAll(true);
          return;
        }
        if (keyId === 'POW') {
          const idx = createSlot();
          const rad = createSlot();
          insertItems([{ kind: 'nroot', idx, rad }], { slotId: idx.id, index: 0 });
          return;
        }
        if (keyId === 'RCL') {
          setStoredNums({ A: 0, B: 0, C: 0, D: 0, E: 0, F: 0, X: 0, Y: 0, M: 0, t: 0 });
          showToast('Variables cleared (CLRv)');
          return;
        }
        if (keyId === 'ENG') {
          insertItems([{ kind: 'token', label: 'Cot(', fn: 'cot' }]);
          return;
        }
        if (keyId === 'LPAREN') {
          insertItems([{ kind: 'token', label: 'Cot⁻¹(', fn: 'acot' }]);
          return;
        }
        if (keyId === '8') {
          setMenu({ kind: 'SI' });
          return;
        }
        if (keyId === '9') {
          insertItems([{ kind: 'char', ch: '∞' }]);
          return;
        }
        if (keyId === '4') {
          setMenu({ kind: 'MATRIX' });
          return;
        }
        if (keyId === '6') {
          setCheatInitialTab('formulas');
          setActiveExtra('CHEATSHEET');
          return;
        }
        if (keyId === 'MUL') {
          insertItems([{ kind: 'token', label: 'GCD(', fn: 'gcd' }]);
          return;
        }
        if (keyId === 'DIV') {
          insertItems([{ kind: 'token', label: 'LCM(', fn: 'lcm' }]);
          return;
        }
        if (keyId === 'ADD') {
          insertItems([{ kind: 'token', label: 'Ceil(', fn: 'ceil' }]);
          return;
        }
        if (keyId === 'SUB') {
          insertItems([{ kind: 'token', label: 'Floor(', fn: 'floor' }]);
          return;
        }
        if (keyId === '0') {
          void (async () => {
            try {
              const txt = (await navigator.clipboard.readText()).trim();
              const clean = txt.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');
              const valid = [...clean].filter((ch) => /^[0-9.+−×÷()πeA-FXYMt,]$/.test(ch));
              if (valid.length > 0) {
                insertItems(valid.map((ch) => ({ kind: 'char' as const, ch })));
                showToast('Pasted');
              } else {
                showToast('Nothing numeric to paste');
              }
            } catch {
              showToast('Clipboard unavailable');
            }
          })();
          return;
        }
        if (keyId === 'EXP10') {
          insertItems([{ kind: 'char', ch: 'e' }]);
          return;
        }
        if (keyId === 'DOT') {
          insertItems([{ kind: 'token', label: 'RanInt#(', fn: 'RanInt#' }]);
          return;
        }
        if (keyId === 'ANS') {
          insertItems([{ kind: 'token', label: 'PreAns', fn: 'PreAns' }]);
          return;
        }
      }

      // BASE-N special keys (DEC / HEX / BIN / OCT and A-F)
      if (mode === 'BASE-N' && effShift === 'NONE') {
        if (keyId === 'X2') {
          setBaseKind('DEC');
          return;
        }
        if (keyId === 'POW') {
          setBaseKind('HEX');
          return;
        }
        if (keyId === 'LOG') {
          setBaseKind('BIN');
          return;
        }
        if (keyId === 'LN') {
          setBaseKind('OCT');
          return;
        }
        if (baseKind === 'HEX' && varMap[keyId] && /^[A-F]$/.test(varMap[keyId])) {
          insertItems([{ kind: 'char', ch: varMap[keyId] }]);
          return;
        }
      }

      // CMPLX shortcut keys: ENG -> i, NEG -> ∠? (keep ENG->i and SHIFT+ENG->∠ or CMPLX)
      if (mode === 'CMPLX' && keyId === 'ENG' && effShift === 'NONE') {
        insertItems([{ kind: 'char', ch: 'i' }]);
        return;
      }
      if (mode === 'CMPLX' && keyId === 'NEG' && effShift === 'SHIFT') {
        const it: ExprItem = { kind: 'char', ch: '∠' };
        if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
        return;
      }

      // Digit & basic operators
      const digitOrOp: Record<string, string> = {
        '0': '0', '1': '1', '2': '2', '3': '3', '4': '4',
        '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',
        DOT: '.', ADD: '+', SUB: '−', MUL: '×', DIV: '÷',
        LPAREN: '(', RPAREN: ')', NEG: '−',
      };

      // Handle SHIFT functions first
      if (effShift === 'SHIFT') {
        switch (keyId) {
          case 'CALC': {
            if (exprRoot.items.length === 0) return;
            setMenu({
              kind: 'PROMPT_VARS',
              action: 'SOLVE',
              varNames: ['X'],
              idx: 0,
              input: String(storedNums['X'] ?? 0),
            });
            return;
          }
          case 'INTEGRAL': {
            const fn = createSlot();
            const at = createSlot();
            insertItems([{ kind: 'deriv', fn, at }], { slotId: fn.id, index: 0 });
            return;
          }
          case 'XINV': {
            const it: ExprItem = { kind: 'char', ch: '!' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'LOGBASE': {
            const fn = createSlot();
            const start = createSlot();
            const end = createSlot();
            insertItems([{ kind: 'sum', fn, start, end }], { slotId: fn.id, index: 0 });
            return;
          }
          case 'FRAC': {
            const whole = createSlot();
            const num = createSlot();
            const den = createSlot();
            insertItems([{ kind: 'mixedfrac', whole, num, den }], { slotId: whole.id, index: 0 });
            return;
          }
          case 'SQRT': {
            const idxSlot = createSlot([{ kind: 'char', ch: '3' }]);
            const rad = createSlot();
            insertItems([{ kind: 'nroot', idx: idxSlot, rad }], { slotId: rad.id, index: 0 });
            return;
          }
          case 'X2': {
            if (justEvaluated && mode !== 'TABLE' && chainWithOperator('pow-3')) return;
            const { root, cursor: nextCur } = wrapPrecedingAtomWithPower(
              activeSlot,
              activeCursor,
              [{ kind: 'char', ch: '3' }],
              false
            );
            setActiveSlotAndCursor(root, nextCur);
            return;
          }
          case 'POW': {
            const idx = createSlot();
            const rad = createSlot();
            insertItems([{ kind: 'nroot', idx, rad }], { slotId: idx.id, index: 0 });
            return;
          }
          case 'LOG': {
            const base = createSlot([{ kind: 'char', ch: '1' }, { kind: 'char', ch: '0' }]);
            const exp = createSlot();
            insertItems([{ kind: 'pow', base, exp }], { slotId: exp.id, index: 0 });
            return;
          }
          case 'LN': {
            const base = createSlot([{ kind: 'char', ch: 'e' }]);
            const exp = createSlot();
            insertItems([{ kind: 'pow', base, exp }], { slotId: exp.id, index: 0 });
            return;
          }
          case 'DEG': {
            // Prime factorization (if integer result displayed!)
            if (lastEval && lastEval.kind === 'scalar' && lastEval.dec.isInteger()) {
              let n = Math.abs(lastEval.dec.toNumber());
              if (n >= 2 && n <= 1e12) {
                const factors: string[] = [];
                for (let p = 2; p * p <= n; p++) {
                  let cnt = 0;
                  while (n % p === 0) {
                    n /= p;
                    cnt++;
                  }
                  if (cnt > 0) factors.push(cnt > 1 ? `${p}^${cnt}` : `${p}`);
                }
                if (n > 1) factors.push(`${n}`);
                setSolveResultText(`FACT: ${factors.join(' × ')}`);
                return;
              }
            }
            showToast('FACT works on integer results');
            return;
          }
          case 'HYP': {
            const inner = createSlot();
            insertItems([{ kind: 'abs', inner }], { slotId: inner.id, index: 0 });
            return;
          }
          case 'SIN':
            insertItems([{ kind: 'token', label: 'sin⁻¹(', fn: 'asin' }]);
            return;
          case 'COS':
            insertItems([{ kind: 'token', label: 'cos⁻¹(', fn: 'acos' }]);
            return;
          case 'TAN':
            insertItems([{ kind: 'token', label: 'tan⁻¹(', fn: 'atan' }]);
            return;
          case 'RCL':
            setStoPending(true);
            showToast('STO: tap A–F, X, Y, or M');
            return;
          case 'ENG':
            if (mode === 'CMPLX') {
              insertItems([{ kind: 'char', ch: 'i' }]);
            } else if (lastEval && lastEval.kind === 'scalar') {
              setEngShift((e) => e - 1);
            }
            return;
          case 'LPAREN': {
            const it: ExprItem = { kind: 'char', ch: '%' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'RPAREN':
            insertItems([{ kind: 'char', ch: ',' }]);
            return;
          case 'SD':
            setSettings((s) => ({ ...s, fractionFormat: s.fractionFormat === 'd/c' ? 'ab/c' : 'd/c' }));
            setPreferExact(true);
            return;
          case 'MPLUS':
            if (lastEval && lastEval.kind === 'scalar') {
              const v = lastEval.dec.toNumber();
              setStoredNums((prev) => ({ ...prev, M: (prev.M ?? 0) - v }));
              showToast('M− subtracted');
            }
            return;
          case '7':
            setMenu({ kind: 'CODE_INPUT', target: 'CONST', digits: '' });
            return;
          case '8':
            setMenu({ kind: 'CODE_INPUT', target: 'CONV', digits: '' });
            return;
          case '9': {
            const fn = createSlot();
            const to = createSlot();
            insertItems([{ kind: 'limit', fn, to }], { slotId: fn.id, index: 0 });
            return;
          }
          case '1':
            if (mode === 'STAT') setMenu({ kind: 'STAT', sub: 'MAIN' });
            else showToast('Switch to STAT via MODE → 3');
            return;
          case '2':
            if (mode === 'CMPLX') setMenu({ kind: 'CMPLX' });
            else showToast('Switch to CMPLX via MODE → 2');
            return;
          case '3':
            if (mode === 'BASE-N') setMenu({ kind: 'BASE', page: 1 });
            else if (mode === 'STAT') setMenu({ kind: 'STAT', sub: 'DISTR' });
            else showToast('Switch to STAT via MODE → 3');
            return;
          case '4':
            if (mode === 'MATRIX') setMenu({ kind: 'MATRIX' });
            else showToast('Switch to MATRIX via MODE → 6');
            return;
          case '5':
            if (mode === 'VECTOR') setMenu({ kind: 'VECTOR' });
            else showToast('Switch to VECTOR via MODE → 8');
            return;
          case '6':
            setMenu({ kind: 'FUNC' });
            return;
          case 'MUL': {
            const it: ExprItem = { kind: 'token', label: 'P', fn: 'nPr' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'DIV': {
            const it: ExprItem = { kind: 'token', label: 'C', fn: 'nCr' };
            if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            return;
          }
          case 'ADD':
            insertItems([{ kind: 'token', label: 'Pol(', fn: 'Pol' }]);
            return;
          case 'SUB':
            insertItems([{ kind: 'token', label: 'Rec(', fn: 'Rec' }]);
            return;
          case '0': {
            const toCopy = currentResultText || slotToText(activeSlot);
            void copyToClipboard(toCopy, 'Copied');
            return;
          }
          case 'DOT':
            insertItems([{ kind: 'token', label: 'Ran#', fn: 'Ran#' }]);
            return;
          case 'EXP10':
            insertItems([{ kind: 'char', ch: 'π' }]);
            return;
          case 'ANS':
            setMenu({ kind: 'DRG' });
            return;
        }
      }

      // Primary actions
      switch (keyId) {
        case 'CALC': {
          if (exprRoot.items.length === 0) return;
          const vars = collectVariables(exprRoot);
          if (vars.length === 0) {
            executeEvaluation();
          } else {
            setMenu({
              kind: 'PROMPT_VARS',
              action: 'CALC',
              varNames: vars,
              idx: 0,
              input: String(storedNums[vars[0]] ?? 0),
            });
          }
          return;
        }
        case 'INTEGRAL': {
          const fn = createSlot();
          const lower = createSlot();
          const upper = createSlot();
          insertItems([{ kind: 'integral', fn, lower, upper }], { slotId: fn.id, index: 0 });
          return;
        }
        case 'XINV': {
          if (justEvaluated && mode !== 'TABLE' && chainWithOperator('pow--1')) return;
          const { root, cursor: nextCur } = wrapPrecedingAtomWithPower(
            activeSlot,
            activeCursor,
            [{ kind: 'char', ch: '-' }, { kind: 'char', ch: '1' }],
            false
          );
          setActiveSlotAndCursor(root, nextCur);
          return;
        }
        case 'LOGBASE': {
          const base = createSlot();
          const arg = createSlot();
          insertItems([{ kind: 'logbase', base, arg }], { slotId: base.id, index: 0 });
          return;
        }
        case 'FRAC': {
          if (justEvaluated && mode !== 'TABLE') {
            if (settings.displayMode === 'MthIO' && chainWithOperator('frac')) return;
            if (chainWithOperator('item', { kind: 'char', ch: '÷' })) return;
          }
          if (settings.displayMode === 'MthIO') {
            const { root, cursor: nextCur } = wrapPrecedingAtomWithFrac(activeSlot, activeCursor);
            setActiveSlotAndCursor(root, nextCur);
          } else {
            insertItems([{ kind: 'char', ch: '÷' }]);
          }
          return;
        }
        case 'SQRT': {
          const rad = createSlot();
          insertItems([{ kind: 'sqrt', rad }], { slotId: rad.id, index: 0 });
          return;
        }
        case 'X2': {
          if (justEvaluated && mode !== 'TABLE' && chainWithOperator('pow-2')) return;
          const { root, cursor: nextCur } = wrapPrecedingAtomWithPower(
            activeSlot,
            activeCursor,
            [{ kind: 'char', ch: '2' }],
            false
          );
          setActiveSlotAndCursor(root, nextCur);
          return;
        }
        case 'POW': {
          if (justEvaluated && mode !== 'TABLE' && chainWithOperator('pow-open')) return;
          const { root, cursor: nextCur } = wrapPrecedingAtomWithPower(activeSlot, activeCursor, [], true);
          setActiveSlotAndCursor(root, nextCur);
          return;
        }
        case 'LOG':
          insertItems([{ kind: 'token', label: 'log(', fn: 'log' }]);
          return;
        case 'LN':
          insertItems([{ kind: 'token', label: 'ln(', fn: 'ln' }]);
          return;
        case 'DEG':
          if (lastEval && exprRoot.items.length > 0 && !forceSexagesimal && lastEval.kind === 'scalar') {
            // If just evaluated and user taps ° ' " immediately? Wait: if they're typing an angle like 12°30', insert °!
            // Casio toggles sexagesimal result when pressing ° ' " right after '=' (if cursor hasn't typed)!
            // Let's check: if lastEval is shown and user taps ° ' " right after digits vs empty, wait:
            // On Casio, pressing ° ' " after '=' converts result to DMS, UNLESS typing inside an expression!
            // Let's check if cursor is right after a number in expression -> insert '°'; else toggle DMS!
            const prevItem = activeSlot.items[activeCursor.index - 1];
            if (prevItem && prevItem.kind === 'char' && /[0-9.]/.test(prevItem.ch)) {
              insertItems([{ kind: 'char', ch: '°' }]);
            } else {
              setForceSexagesimal((f) => !f);
            }
          } else {
            insertItems([{ kind: 'char', ch: '°' }]);
          }
          return;
        case 'HYP':
          setMenu({ kind: 'HYP', inverse: false });
          return;
        case 'SIN':
          insertItems([{ kind: 'token', label: 'sin(', fn: 'sin' }]);
          return;
        case 'COS':
          insertItems([{ kind: 'token', label: 'cos(', fn: 'cos' }]);
          return;
        case 'TAN':
          insertItems([{ kind: 'token', label: 'tan(', fn: 'tan' }]);
          return;
        case 'RCL':
          setRclPending(true);
          setMenu({ kind: 'RCL_VIEW' });
          return;
        case 'ENG':
          if (lastEval && lastEval.kind === 'scalar') {
            setEngShift((e) => e + 1);
          }
          return;
        case 'SD':
          if (lastEval) {
            setEngShift(0);
            setForceSexagesimal(false);
            setPreferExact((p) => !p);
          }
          return;
        case 'MPLUS':
          if (lastEval && lastEval.kind === 'scalar') {
            const v = lastEval.dec.toNumber();
            setStoredNums((prev) => ({ ...prev, M: (prev.M ?? 0) + v }));
            showToast('M+ added');
          } else if (exprRoot.items.length > 0) {
            try {
              const ev = evaluateSlot(exprRoot, evalEnv);
              if (ev.kind === 'scalar') {
                setStoredNums((prev) => ({ ...prev, M: (prev.M ?? 0) + ev.dec.toNumber() }));
                setLastEval(ev);
                setAnsValue(ev);
                showToast('M+ evaluated & added');
              }
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Math ERROR');
            }
          }
          return;
        case 'EXP10': {
          const it: ExprItem = { kind: 'char', ch: '×10^' };
          if (!(justEvaluated && mode !== 'TABLE' && chainWithOperator('item', it))) {
            insertItems([it]);
          }
          return;
        }
        case 'ANS':
          insertItems([{ kind: 'token', label: 'Ans', fn: 'Ans' }]);
          return;
      }

      if (digitOrOp[keyId]) {
        const ch = digitOrOp[keyId];
        const isBinaryOpKey = keyId === 'ADD' || keyId === 'SUB' || keyId === 'MUL' || keyId === 'DIV';
        if (isBinaryOpKey && justEvaluated && mode !== 'TABLE') {
          if (chainWithOperator('item', { kind: 'char', ch })) return;
        }
        insertItems([{ kind: 'char', ch }]);
      }
    },
    [
      settings,
      shiftState,
      secondActive,
      menu,
      stoPending,
      rclPending,
      mode,
      baseKind,
      handleClearAll,
      showToast,
      storedNums,
      executeEvaluation,
      exprRoot,
      evalEnv,
      ansValue,
      lastEval,
      insertItems,
      handleMenuPick,
      activeSlot,
      activeCursor,
      setActiveSlotAndCursor,
      forceSexagesimal,
      copyToClipboard,
      currentResultText,
      justEvaluated,
      chainWithOperator,
      setLastEval,
      setErrorMsg,
      setSolveResultText,
      setEngShift,
      setForceSexagesimal,
      setPreferExact,
    ]
  );

  const handleReplay = useCallback(
    (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => {
      void triggerHaptic('light', settings.haptics);

      if (menu?.kind === 'SETUP' && (dir === 'UP' || dir === 'DOWN')) {
        setMenu({ kind: 'SETUP', page: menu.page === 1 ? 2 : 1 });
        return;
      }
      if (menu?.kind === 'BASE' && (dir === 'UP' || dir === 'DOWN')) {
        setMenu({ kind: 'BASE', page: menu.page === 1 ? 2 : 1 });
        return;
      }

      if (dir === 'LEFT' || dir === 'RIGHT') {
        setJustEvaluated(false);
      }

      if ((dir === 'UP' || dir === 'DOWN') && activeCursor.slotId === activeSlot.id && mode !== 'TABLE') {
        // Replay history if at root slot
        if (history.length > 0) {
          const nextIdx =
            dir === 'UP'
              ? Math.min(history.length - 1, historyIdx + 1)
              : Math.max(-1, historyIdx - 1);
          setHistoryIdx(nextIdx);
          if (nextIdx >= 0) {
            const h = history[nextIdx];
            const cloned = cloneSlot(h.expr);
            setExprRoot(cloned);
            setCursor({ slotId: cloned.id, index: cloned.items.length });
            setErrorMsg(null);
            setJustEvaluated(false);
            return;
          }
        }
      }

      const nextCur = moveCursor(activeSlot, activeCursor, dir);
      if (mode === 'TABLE') setTableCursor(nextCur);
      else setCursor(nextCur);
    },
    [
      settings.haptics,
      menu,
      activeCursor,
      activeSlot,
      mode,
      history,
      historyIdx,
      setExprRoot,
      setErrorMsg,
    ]
  );

  const openGrapher = () => {
    // If user is in COMP and has an expression with X, sync it into Grapher automatically!
    if (mode !== 'TABLE' && exprRoot.items.length > 0 && slotHasVariableX(exprRoot)) {
      setTableFx(cloneSlot(exprRoot));
      setTableGx(createSlot());
    }
    setActiveExtra('GRAPH');
  };

  const renderLcdResultForRow = (row: WorksheetRow) => {
    if (row.errorMsg) {
      return <div className="lcd-error">{row.errorMsg}</div>;
    }
    if (row.solveResultText) {
      return <div className="lcd-solve-res">{row.solveResultText}</div>;
    }
    if (mode === 'BASE-N') {
      const bVal = row.baseResult ?? (row.id === activeRow.id ? baseResult : null);
      if (bVal === null) return null;
      return (
        <div className="lcd-basen-out">
          <div className="lcd-basen-main">
            <span className="lcd-basen-tag">{baseKind}</span>
            <span className="lcd-basen-val">{formatBaseN(bVal, baseKind)}</span>
          </div>
          <div className="lcd-basen-mini">
            <span>D:{formatBaseNShort(bVal, 'DEC')}</span>
            <span>H:{formatBaseNShort(bVal, 'HEX')}</span>
            <span>O:{formatBaseNShort(bVal, 'OCT')}</span>
          </div>
        </div>
      );
    }
    const ev = row.evalResult;
    if (!ev) return null;

    if (ev.kind === 'matrix' && ev.matrix) {
      return (
        <div className="lcd-mat-res">
          <span className="lcd-mat-bracket">[</span>
          <div className="lcd-mat-grid">
            {ev.matrix.values.map((r, ri) => (
              <div key={ri} className="lcd-mat-row">
                {r.map((val, c) => (
                  <span key={c}>{formatSmallNum(val)}</span>
                ))}
              </div>
            ))}
          </div>
          <span className="lcd-mat-bracket">]</span>
        </div>
      );
    }

    if (ev.kind === 'vector' && ev.vector) {
      return (
        <div className="lcd-mat-res">
          <span>[ {ev.vector.values.map(formatSmallNum).join(' , ')} ]</span>
        </div>
      );
    }

    if (ev.kind === 'divrem' && ev.divrem) {
      const fq = formatDecimalCasio(ev.divrem.q, settings.numberFormat).text;
      const fr = formatDecimalCasio(ev.divrem.r, settings.numberFormat).text;
      return (
        <div className="lcd-polrec">
          <span>Q = {fq}</span>
          <span>R = {fr}</span>
        </div>
      );
    }

    if (ev.kind === 'polrec' && ev.polrec) {
      const f1 = formatDecimalCasio(ev.polrec.val1, settings.numberFormat).text;
      const f2 = formatDecimalCasio(ev.polrec.val2, settings.numberFormat).text;
      return (
        <div className="lcd-polrec">
          <span>{ev.polrec.label1} = {f1}</span>
          <span>{ev.polrec.label2} = {f2}</span>
        </div>
      );
    }

    if (row.forceSexagesimal) {
      return <div className="lcd-res-text">{formatSexagesimal(ev.dec)}</div>;
    }

    if (row.engShift !== 0 && ev.kind === 'scalar') {
      const eng = formatEngineering(ev.dec, row.engShift);
      return (
        <div className="lcd-res-text">
          {eng.mantissa}×10<sup>{eng.exponent}</sup>
        </div>
      );
    }

    if (ev.kind === 'complex' && ev.complex) {
      const disp =
        ev.displayOverride === 'r<theta' || ev.displayOverride === 'a+bi'
          ? ev.displayOverride
          : settings.complexDisplay;
      return (
        <div className="lcd-res-text">
          {formatComplexOutput(ev.complex, disp, settings, 0, row.preferExact)}
        </div>
      );
    }

    if (row.preferExact && ev.exact && settings.displayMode === 'MthIO') {
      return (
        <div className="lcd-res-exact">
          <ExactResultView exact={ev.exact} fractionFormat={settings.fractionFormat} />
        </div>
      );
    }

    const decFmt = formatDecimalCasio(ev.dec, settings.numberFormat);
    return (
      <div className="lcd-res-text">
        {decFmt.exponent !== null ? (
          <>
            {decFmt.mantissa}×10<sup>{decFmt.exponent}</sup>
          </>
        ) : (
          decFmt.text
        )}
      </div>
    );
  };

  const renderLcdMenuOverlay = () => {
    if (!menu) return null;
    const itemBtn = (n: string, label: string) => (
      <button key={n} type="button" className="lcd-menu-item" onClick={() => handleMenuPick(n)}>
        <b>{n}:</b> {label}
      </button>
    );

    if (menu.kind === 'MODE') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-grid">
            {itemBtn('1', 'COMP')}
            {itemBtn('2', 'CMPLX')}
            {itemBtn('3', 'STAT')}
            {itemBtn('4', 'BASE-N')}
            {itemBtn('5', 'EQN')}
            {itemBtn('6', 'MATRIX')}
            {itemBtn('7', 'TABLE')}
            {itemBtn('8', 'VECTOR')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'SETUP') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">
            SETUP ({menu.page}/2) — ▲/▼ page
            <button type="button" className="lcd-mini-btn" onClick={() => setMenu({ kind: 'SETUP', page: menu.page === 1 ? 2 : 1 })}>
              Page
            </button>
          </div>
          {menu.page === 1 ? (
            <div className="lcd-menu-grid">
              {itemBtn('1', 'MthIO')}
              {itemBtn('2', 'LineIO')}
              {itemBtn('3', 'Deg')}
              {itemBtn('4', 'Rad')}
              {itemBtn('5', 'Gra')}
              {itemBtn('6', 'Fix')}
              {itemBtn('7', 'Sci')}
              {itemBtn('8', 'Norm')}
            </div>
          ) : (
            <div className="lcd-menu-grid">
              {itemBtn('1', 'ab/c')}
              {itemBtn('2', 'd/c')}
              {itemBtn('3', `CMPLX (${settings.complexDisplay})`)}
              {itemBtn('4', `STAT Freq (${settings.statFreq ? 'ON' : 'OFF'})`)}
              {itemBtn('5', `Theme (${settings.theme})`)}
              {itemBtn('6', `Haptics (${settings.haptics ? 'ON' : 'OFF'})`)}
            </div>
          )}
        </div>
      );
    }
    if (menu.kind === 'SETUP_DIGITS') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">
            {menu.target === 'NORM' ? 'Norm 1~2?' : `${menu.target} 0~9?`}
          </div>
          <div className="lcd-menu-grid">
            {(menu.target === 'NORM' ? ['1', '2'] : ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']).map((d) =>
              itemBtn(d, menu.target === 'NORM' ? `Norm ${d}` : `${d} digits`)
            )}
          </div>
        </div>
      );
    }
    if (menu.kind === 'CLR') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">Clear?</div>
          <div className="lcd-menu-grid">
            {itemBtn('1', 'Setup')}
            {itemBtn('2', 'Memory')}
            {itemBtn('3', 'All')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'HYP') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-grid">
            {itemBtn('1', 'sinh')}
            {itemBtn('2', 'cosh')}
            {itemBtn('3', 'tanh')}
            {itemBtn('4', 'sinh⁻¹')}
            {itemBtn('5', 'cosh⁻¹')}
            {itemBtn('6', 'tanh⁻¹')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'CMPLX') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-grid">
            {itemBtn('1', 'arg(')}
            {itemBtn('2', 'Conjg(')}
            {itemBtn('3', '▶r∠θ')}
            {itemBtn('4', '▶a+bi')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'BASE') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">
            BASE ({menu.page}/2)
            <button type="button" className="lcd-mini-btn" onClick={() => setMenu({ kind: 'BASE', page: menu.page === 1 ? 2 : 1 })}>
              Page
            </button>
          </div>
          {menu.page === 1 ? (
            <div className="lcd-menu-grid">
              {itemBtn('1', 'and')}
              {itemBtn('2', 'or')}
              {itemBtn('3', 'xor')}
              {itemBtn('4', 'xnor')}
              {itemBtn('5', 'Not(')}
              {itemBtn('6', 'Neg(')}
            </div>
          ) : (
            <div className="lcd-menu-grid">
              {itemBtn('1', 'd (dec prefix)')}
              {itemBtn('2', 'h (hex prefix)')}
              {itemBtn('3', 'b (bin prefix)')}
              {itemBtn('4', 'o (oct prefix)')}
            </div>
          )}
        </div>
      );
    }
    if (menu.kind === 'MATRIX') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-grid">
            {itemBtn('1', 'Edit Data')}
            {itemBtn('2', 'MatA')}
            {itemBtn('3', 'MatB')}
            {itemBtn('4', 'MatC')}
            {itemBtn('5', 'MatAns')}
            {itemBtn('6', 'det(')}
            {itemBtn('7', 'Trn(')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'VECTOR') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-grid">
            {itemBtn('1', 'Edit Data')}
            {itemBtn('2', 'VctA')}
            {itemBtn('3', 'VctB')}
            {itemBtn('4', 'VctC')}
            {itemBtn('5', 'VctAns')}
            {itemBtn('6', 'Dot (•)')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'STAT') {
      const sub = menu.sub ?? 'MAIN';
      if (sub === 'MAIN') {
        return (
          <div className="lcd-menu-overlay">
            <div className="lcd-menu-grid">
              {itemBtn('1', 'Type')}
              {itemBtn('2', 'Data')}
              {itemBtn('3', 'Sum')}
              {itemBtn('4', 'Var')}
              {itemBtn('5', statSubMode === '1-VAR' ? 'MinMax' : 'Reg')}
              {itemBtn('6', 'Distr')}
            </div>
          </div>
        );
      }
      if (sub === 'SUM') {
        return (
          <div className="lcd-menu-overlay">
            <div className="lcd-menu-grid">
              {itemBtn('1', 'Σx²')}
              {itemBtn('2', 'Σx')}
              {itemBtn('3', 'Σy²')}
              {itemBtn('4', 'Σy')}
              {itemBtn('5', 'Σxy')}
            </div>
          </div>
        );
      }
      if (sub === 'VAR') {
        return (
          <div className="lcd-menu-overlay">
            <div className="lcd-menu-grid">
              {itemBtn('1', 'n')}
              {itemBtn('2', 'x̄')}
              {itemBtn('3', 'σx')}
              {itemBtn('4', 'sx')}
              {itemBtn('5', 'ȳ')}
              {itemBtn('6', 'σy')}
              {itemBtn('7', 'sy')}
            </div>
          </div>
        );
      }
      if (sub === 'MINMAX') {
        return (
          <div className="lcd-menu-overlay">
            <div className="lcd-menu-grid">
              {itemBtn('1', 'minX')}
              {itemBtn('2', 'maxX')}
              {itemBtn('3', 'Q1')}
              {itemBtn('4', 'Med')}
              {itemBtn('5', 'Q3')}
            </div>
          </div>
        );
      }
      if (sub === 'REG') {
        return (
          <div className="lcd-menu-overlay">
            <div className="lcd-menu-grid">
              {itemBtn('1', 'A')}
              {itemBtn('2', 'B')}
              {itemBtn('3', statSubMode === '_+CX^2' ? 'C' : 'r')}
              {itemBtn('4', 'x̂(')}
              {itemBtn('5', 'ŷ(')}
            </div>
          </div>
        );
      }
      if (sub === 'DISTR') {
        return (
          <div className="lcd-menu-overlay">
            <div className="lcd-menu-grid">
              {itemBtn('1', 'P(')}
              {itemBtn('2', 'Q(')}
              {itemBtn('3', 'R(')}
              {itemBtn('4', '▸t(')}
            </div>
          </div>
        );
      }
    }
    if (menu.kind === 'DRG') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-grid">
            {itemBtn('1', '° (Deg)')}
            {itemBtn('2', 'ʳ (Rad)')}
            {itemBtn('3', 'ᵍ (Grad)')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'FUNC') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">Extra Functions</div>
          <div className="lcd-menu-grid">
            {itemBtn('1', 'GCD(')}
            {itemBtn('2', 'LCM(')}
            {itemBtn('3', 'Ceil(')}
            {itemBtn('4', 'Floor(')}
            {itemBtn('5', 'Cot(')}
            {itemBtn('6', 'Cot⁻¹(')}
            {itemBtn('7', 'lim X→')}
            {itemBtn('8', 'Π(')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'SI') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">SI Metric Prefixes</div>
          <div className="lcd-menu-grid">
            {itemBtn('1', 'k (10³)')}
            {itemBtn('2', 'M (10⁶)')}
            {itemBtn('3', 'G (10⁹)')}
            {itemBtn('4', 'T (10¹²)')}
            {itemBtn('5', 'm (10⁻³)')}
            {itemBtn('6', 'μ (10⁻⁶)')}
            {itemBtn('7', 'n (10⁻⁹)')}
            {itemBtn('8', 'p (10⁻¹²)')}
          </div>
        </div>
      );
    }
    if (menu.kind === 'LCD_MORE') {
      const targetRow = worksheetRows.find((r) => r.id === menu.rowId) ?? activeRow;
      const rowResText = targetRow.evalResult
        ? buildRowResultLabel(targetRow)
        : targetRow.solveResultText || slotToText(targetRow.slot);
      const rowExprLatex = slotToLatex(targetRow.slot);
      const rowResLatex =
        targetRow.evalResult?.exact && targetRow.preferExact && settings.displayMode === 'MthIO'
          ? exactToLatex(targetRow.evalResult.exact, settings.fractionFormat)
          : rowResText;
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">
            Row Actions
            <button type="button" className="lcd-mini-btn" onClick={() => setMenu(null)}>
              Close
            </button>
          </div>
          <div className="lcd-menu-grid">
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                void copyToClipboard(rowResText || slotToText(targetRow.slot), 'Copied');
                setMenu(null);
              }}
            >
              Copy Result
            </button>
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                void copyToClipboard(
                  rowResLatex ? `${rowExprLatex} = ${rowResLatex}` : rowExprLatex,
                  'LaTeX copied'
                );
                setMenu(null);
              }}
            >
              Copy LaTeX
            </button>
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                const chip = buildAnsChipFromRow(targetRow);
                setMenu(null);
                if (chip) {
                  const fresh = createSlot([chip]);
                  spawnRowAndFocus(fresh, { slotId: fresh.id, index: 1 });
                } else {
                  const cloned = cloneSlot(targetRow.slot);
                  spawnRowAndFocus(cloned, { slotId: cloned.id, index: cloned.items.length });
                }
              }}
            >
              Use in New Row
            </button>
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                if (targetRow.slot.items.length > 0) {
                  setFormulas((prev) => [
                    {
                      id: `${Date.now()}`,
                      name: slotToText(targetRow.slot).slice(0, 24),
                      expr: cloneSlot(targetRow.slot),
                      exprText: slotToText(targetRow.slot),
                      createdAt: Date.now(),
                    },
                    ...prev,
                  ]);
                  showToast('Formula saved');
                }
                setMenu(null);
              }}
            >
              Save Formula
            </button>
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                setMenu(null);
                openGrapher();
              }}
            >
              Plot Graph
            </button>
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                if (worksheetRows.length > 1) {
                  const remaining = worksheetRows.filter((r) => r.id !== targetRow.id);
                  setWorksheetRows(remaining);
                  const last = remaining[remaining.length - 1];
                  focusRow(last.id);
                  setCursor({ slotId: last.slot.id, index: last.slot.items.length });
                  setMenu(null);
                } else {
                  handleClearAll(true);
                }
              }}
            >
              Delete Row
            </button>
            <button
              type="button"
              className="lcd-menu-item"
              onClick={() => {
                handleClearAll(true);
              }}
            >
              Clear All
            </button>
          </div>
        </div>
      );
    }
    if (menu.kind === 'CODE_INPUT') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">
            {menu.target === 'CONST' ? 'Constant number (01–40)?' : 'Conversion number (01–40)?'}
            <button
              type="button"
              className="lcd-mini-btn"
              onClick={() => {
                setCheatInitialTab(menu.target === 'CONST' ? 'const' : 'conv');
                setActiveExtra('CHEATSHEET');
                setMenu(null);
              }}
            >
              Browse
            </button>
          </div>
          <div className="lcd-code-box">[{menu.digits.padEnd(2, '_')}]</div>
        </div>
      );
    }
    if (menu.kind === 'PROMPT_VARS') {
      const vName = menu.varNames[menu.idx];
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">
            {menu.action === 'SOLVE' ? `SOLVE — Initial ${vName}?` : `CALC — ${vName}?`}
          </div>
          <div className="lcd-code-box">
            {vName} = {menu.input || '0'} <span className="vpam-cursor" />
          </div>
          <div className="lcd-prompt-hint">Type value and press =</div>
        </div>
      );
    }
    if (menu.kind === 'RCL_VIEW') {
      return (
        <div className="lcd-menu-overlay">
          <div className="lcd-menu-title">RCL — Tap key (A–F, X, Y, M)</div>
          <div className="lcd-rcl-grid">
            {['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y', 'M'].map((k) => (
              <button
                key={k}
                type="button"
                className="lcd-menu-item"
                onClick={() => {
                  setRclPending(false);
                  setMenu(null);
                  insertItems([{ kind: 'char', ch: k }]);
                }}
              >
                <b>{k}=</b>
                {formatSmallNum(storedNums[k] ?? 0)}
              </button>
            ))}
          </div>
        </div>
      );
    }
    return null;
  };

  const cycleTheme = () => {
    const order: ThemeMode[] = ['mint', 'oled-dark', 'classic', 'modern-light'];
    const labels: Record<ThemeMode, string> = {
      mint: 'Mint-LCD',
      'oled-dark': 'OLED Dark',
      classic: 'Classic Casio',
      'modern-light': 'Modern Light',
    };
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    setSettings((s) => ({ ...s, theme: next }));
    showToast(`Theme: ${labels[next]}`);
  };

  const cycleAngleUnit = () => {
    const units: Array<'DEG' | 'RAD' | 'GRAD'> = ['DEG', 'RAD', 'GRAD'];
    const next = units[(units.indexOf(settings.angleUnit) + 1) % units.length];
    setSettings((s) => ({ ...s, angleUnit: next }));
  };

  const fmtFlag =
    settings.numberFormat.kind === 'FIX'
      ? `FIX-${settings.numberFormat.digits}`
      : settings.numberFormat.kind === 'SCI'
        ? `SCI-${settings.numberFormat.digits}`
        : `NORM-${settings.numberFormat.variant}`;

  return (
    <div className={`app-shell theme-${settings.theme}`}>
      <div className="calc-chassis">
        {/* Top Status Indicators above LCD (matching screenshot) */}
        <header className="top-status-bar">
          <span className={shiftState === 'SHIFT' ? 'ind-on ind-s' : 'ind-off'}>S</span>
          <span className={shiftState === 'ALPHA' ? 'ind-on ind-a' : 'ind-off'}>A</span>
          <span className={secondActive ? 'ind-on ind-2nd' : 'ind-off'}>2nd</span>
          <span className={(storedNums['M'] ?? 0) !== 0 ? 'ind-on' : 'ind-off'}>M</span>
          <span className={stoPending ? 'ind-on' : 'ind-off'}>STO</span>
          <span className={rclPending ? 'ind-on' : 'ind-off'}>RCL</span>
          <span className="ind-on">{fmtFlag}</span>
          <span className={settings.displayMode === 'MthIO' ? 'ind-on' : 'ind-off'}>MATH</span>
          <span className="ind-on">{mode === 'BASE-N' ? baseKind : 'DECI'}</span>
          {mode !== 'COMP' && <span className="ind-mode-tag">{mode}</span>}
        </header>

        {/* Rounded Mint/Sage LCD Screen */}
        <section className="lcd-bezel">
          <div className="lcd-screen">
            {/* LCD Interactive Body */}
            <div className="lcd-body" ref={lcdScrollRef}>
              {menu ? (
                renderLcdMenuOverlay()
              ) : mode === 'EQN' ? (
                <EqnLcdView
                  subMode={eqnSubMode}
                  coeffs={eqnCoeffs}
                  result={eqnResult}
                  onSelectSubMode={(m) => {
                    setEqnSubMode(m);
                    setEqnResult(null);
                  }}
                  onChangeCoeff={(r, c, val) => {
                    setEqnCoeffs((prev) =>
                      prev.map((row, ri) => (ri === r ? row.map((v, ci) => (ci === c ? val : v)) : row))
                    );
                  }}
                  onSolve={() => executeEvaluation()}
                />
              ) : mode === 'MATRIX' && activeMatEdit ? (
                <MatrixEditorView
                  activeName={activeMatEdit}
                  matrices={matrices}
                  onSelectMat={(m) => setActiveMatEdit(m)}
                  onResize={(name, rows, cols) => {
                    setMatrices((prev) => {
                      const old = prev[name];
                      const values = Array.from({ length: rows }, (_, r) =>
                        Array.from({ length: cols }, (__, c) => old.values[r]?.[c] ?? 0)
                      );
                      return { ...prev, [name]: { rows, cols, values } };
                    });
                  }}
                  onChangeCell={(name, r, c, val) => {
                    setMatrices((prev) => {
                      const m = prev[name];
                      const values = m.values.map((row, ri) =>
                        ri === r ? row.map((v, ci) => (ci === c ? val : v)) : row
                      );
                      return { ...prev, [name]: { ...m, values } };
                    });
                  }}
                  onDoneToExpr={() => setActiveMatEdit(null)}
                />
              ) : mode === 'VECTOR' && activeVctEdit ? (
                <VectorEditorView
                  activeName={activeVctEdit}
                  vectors={vectors}
                  onSelectVct={(v) => setActiveVctEdit(v)}
                  onResize={(name, dim) => {
                    setVectors((prev) => {
                      const old = prev[name];
                      const values = Array.from({ length: dim }, (_, i) => old.values[i] ?? 0);
                      return { ...prev, [name]: { dim, values } };
                    });
                  }}
                  onChangeCell={(name, idx, val) => {
                    setVectors((prev) => {
                      const v = prev[name];
                      const values = v.values.map((x, i) => (i === idx ? val : x));
                      return { ...prev, [name]: { ...v, values } };
                    });
                  }}
                  onDoneToExpr={() => setActiveVctEdit(null)}
                />
              ) : mode === 'STAT' && statEditingData ? (
                <StatEditorView
                  subMode={statSubMode}
                  rows={statRows}
                  summary={statSummary}
                  showFreq={settings.statFreq}
                  onSelectSubMode={(m) => setStatSubMode(m)}
                  onChangeRows={(rows) => setStatRows(rows)}
                  onDoneToExpr={() => setStatEditingData(false)}
                />
              ) : mode === 'TABLE' ? (
                <>
                  <div className="lcd-table-fn-label">
                    {tableTarget === 'fx' ? 'f(X) =' : 'g(X) ='}
                  </div>
                  <div className="lcd-expr-area">
                    <SlotView
                      slot={activeSlot}
                      cursor={activeCursor}
                      onFocusSlot={(slotId, index) => setTableCursor({ slotId, index })}
                    />
                  </div>
                  <TableLcdView
                    rows={tableRows}
                    start={tableParams.start}
                    end={tableParams.end}
                    step={tableParams.step}
                    editingTarget={tableTarget}
                    onChangeTarget={(t) => {
                      setTableTarget(t);
                      const s = t === 'fx' ? tableFx : tableGx;
                      setTableCursor({ slotId: s.id, index: s.items.length });
                    }}
                    onChangeParams={(start, end, step) => setTableParams({ start, end, step })}
                    onGenerate={() => executeEvaluation()}
                    onOpenGraph={() => setActiveExtra('GRAPH')}
                    onExportCsv={() => {
                      const hasG = tableRows.some((r) => r.gx !== undefined);
                      const lines = [hasG ? 'X,f(X),g(X)' : 'X,f(X)'];
                      for (const r of tableRows) {
                        lines.push(hasG ? `${r.x},${r.fx},${r.gx ?? ''}` : `${r.x},${r.fx}`);
                      }
                      void copyToClipboard(lines.join('\n'), 'Table CSV copied');
                    }}
                  />
                </>
              ) : (
                <div className="lcd-worksheet">
                  {worksheetRows.map((row, idx) => {
                    const isActive = row.id === activeRow.id;
                    const hasOut = Boolean(
                      row.evalResult ||
                        row.errorMsg ||
                        row.solveResultText ||
                        (mode === 'BASE-N' && (row.baseResult !== null || isActive))
                    );
                    return (
                      <div key={row.id} className={`lcd-row ${idx > 0 ? 'lcd-row-divided' : ''} ${isActive ? 'lcd-row-active' : ''}`}>
                        <div
                          className="lcd-row-expr-line"
                          onClick={() => {
                            if (!isActive) {
                              focusRow(row.id);
                              setCursor({ slotId: row.slot.id, index: row.slot.items.length });
                              setJustEvaluated(false);
                            }
                          }}
                        >
                          <div className="lcd-expr-area">
                            <SlotView
                              slot={row.slot}
                              cursor={isActive ? activeCursor : { slotId: '__none__', index: -1 }}
                              onFocusSlot={(slotId, index) => {
                                focusRow(row.id);
                                setCursor({ slotId, index });
                                setJustEvaluated(false);
                              }}
                            />
                          </div>
                          <button
                            type="button"
                            className="lcd-row-dots"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenu({ kind: 'LCD_MORE', rowId: row.id });
                            }}
                            aria-label="Row actions"
                          >
                            ⋮
                          </button>
                        </div>
                        {hasOut && (
                          <div className="lcd-row-res-line">
                            <button
                              type="button"
                              className="lcd-row-dots lcd-res-dots"
                              onClick={() => setMenu({ kind: 'LCD_MORE', rowId: row.id })}
                              aria-label="Result actions"
                            >
                              ⋮
                            </button>
                            <div className="lcd-result-area">{renderLcdResultForRow(row)}</div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          {toast && <div className="toast-pill">{toast}</div>}
        </section>

        {/* Middle Action Toolbar Strip right below LCD (matching screenshot) */}
        <nav className="mid-toolbar" aria-label="Calculator tools">
          <div className="mid-toolbar-left">
            <button
              type="button"
              className="tool-circle"
              onClick={() => setMenu((m) => (m?.kind === 'MODE' ? null : { kind: 'MODE' }))}
              title="Modes"
              aria-label="Modes menu"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" strokeWidth="2.2" fill="none">
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </svg>
            </button>

            <button
              type="button"
              className="tool-graph-pill"
              onClick={openGrapher}
              title="2D Function Grapher"
            >
              <svg viewBox="0 0 24 24" width="14" height="14" stroke="currentColor" strokeWidth="2" fill="none">
                <path d="M3 18 Q 8 6, 12 12 T 21 5" />
                <line x1="3" y1="19" x2="21" y2="19" strokeOpacity="0.45" />
              </svg>
              <span>GRAPH</span>
            </button>

            <button
              type="button"
              className="tool-circle"
              onClick={cycleTheme}
              title="Switch Theme"
              aria-label="Theme"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" strokeWidth="1.9" fill="none">
                <circle cx="12" cy="12" r="8.5" />
                <circle cx="9.5" cy="10" r="1.1" fill="currentColor" />
                <circle cx="14" cy="9.5" r="1.1" fill="currentColor" />
                <circle cx="15" cy="13.5" r="1.1" fill="currentColor" />
              </svg>
            </button>

            <button
              type="button"
              className="tool-circle"
              onClick={() => {
                setCheatInitialTab('formulas');
                setActiveExtra('CHEATSHEET');
              }}
              title="Formulas, CONST & CONV"
              aria-label="Cheat Sheet and Constants"
            >
              <span className="tool-sigma">Σ</span>
            </button>

            <button
              type="button"
              className="tool-circle"
              onClick={() => setMenu((m) => (m?.kind === 'SETUP' ? null : { kind: 'SETUP', page: 1 }))}
              title="Setup"
              aria-label="Setup"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" strokeWidth="1.9" fill="none">
                <circle cx="12" cy="12" r="3" />
                <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
              </svg>
            </button>

            <button
              type="button"
              className="tool-circle"
              onClick={() => setActiveExtra('HISTORY')}
              title="History & Saved Formulas"
              aria-label="History"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" strokeWidth="1.9" fill="none">
                <circle cx="12" cy="12" r="8.5" />
                <polyline points="12 7.5 12 12 15.5 14" />
              </svg>
            </button>
          </div>

          <button
            type="button"
            className="tool-angle-pill"
            onClick={cycleAngleUnit}
            title="Cycle DEG / RAD / GRAD"
          >
            {settings.angleUnit}
          </button>
        </nav>

        {/* Authentic Reference-Styled Keypad */}
        <Keypad
          mode={mode}
          baseKind={baseKind}
          shiftState={shiftState}
          secondActive={secondActive}
          onKeyPress={handleKeyPress}
          onReplay={handleReplay}
          onCenterReplay={() => {
            if (menu) setMenu(null);
            else executeEvaluation(false);
          }}
          onLongPressHint={(lbl) => lbl && showToast(lbl)}
        />
      </div>

      {/* Extra Modals / Drawers */}
      {activeExtra === 'GRAPH' && (
        <div className="extra-overlay">
          <GraphPanel
            fxSlot={tableFx}
            gxSlot={tableGx.items.length > 0 ? tableGx : null}
            env={evalEnv}
            onEditFx={() => {
              setMode('TABLE');
              setTableTarget('fx');
              setTableCursor({ slotId: tableFx.id, index: tableFx.items.length });
              setActiveExtra('NONE');
            }}
            onClose={() => setActiveExtra('NONE')}
          />
        </div>
      )}

      {activeExtra === 'HISTORY' && (
        <div className="extra-overlay">
          <HistoryPanel
            history={history}
            formulas={formulas}
            onLoadExpr={(entry) => {
              const cloned = cloneSlot(entry.expr);
              setMode(entry.mode === 'BASE-N' ? 'BASE-N' : 'COMP');
              spawnRowAndFocus(cloned, { slotId: cloned.id, index: cloned.items.length });
              setActiveExtra('NONE');
            }}
            onSaveFormulaFromHistory={(entry, name) => {
              setFormulas((prev) => [
                {
                  id: `${Date.now()}`,
                  name,
                  expr: cloneSlot(entry.expr),
                  exprText: entry.exprText,
                  createdAt: Date.now(),
                },
                ...prev,
              ]);
              showToast('Formula saved');
            }}
            onLoadFormula={(f) => {
              const cloned = cloneSlot(f.expr);
              setMode('COMP');
              spawnRowAndFocus(cloned, { slotId: cloned.id, index: cloned.items.length });
              setActiveExtra('NONE');
            }}
            onDeleteFormula={(id) => setFormulas((prev) => prev.filter((f) => f.id !== id))}
            onClearHistory={() => setHistory([])}
            onCopyText={(txt, lbl) => void copyToClipboard(txt, lbl)}
            onClose={() => setActiveExtra('NONE')}
          />
        </div>
      )}

      {activeExtra === 'CHEATSHEET' && (
        <div className="extra-overlay">
          <CheatSheetPanel
            initialTab={cheatInitialTab}
            currentExprLatex={currentExprLatex}
            currentResultLatex={currentResultLatex}
            currentResultText={currentResultText}
            onInsertConst={(code, symbol) => insertItems([{ kind: 'const', code, symbol }])}
            onInsertConv={(code, label) => {
              const it: ExprItem = { kind: 'conv', code, label };
              if (!(justEvaluated && chainWithOperator('item', it))) insertItems([it]);
            }}
            onCopyText={(txt, lbl) => void copyToClipboard(txt, lbl)}
            onClose={() => setActiveExtra('NONE')}
          />
        </div>
      )}
    </div>
  );
};

function xOr(val: number): number {
  return Number.isFinite(val) ? val : 0;
}

export default App;
