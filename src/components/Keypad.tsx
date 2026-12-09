import React, { useRef } from 'react';
import type { BaseKind, CalcMode, ShiftState } from '../types/calculator';

export interface KeyAction {
  id: string;
  primary: React.ReactNode;
  shift?: React.ReactNode;
  alpha?: React.ReactNode;
  basenHint?: string;
  cmplxHint?: string;
  variant?: 'fn' | 'num' | 'op' | 'danger' | 'ctrl-shift' | 'ctrl-alpha' | 'ctrl-mode' | 'ctrl-on' | 'equals';
  disabledInBaseN?: boolean;
}

interface KeypadProps {
  mode: CalcMode;
  baseKind: BaseKind;
  shiftState: ShiftState;
  onKeyPress: (keyId: string, forceShift?: boolean) => void;
  onReplay: (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => void;
  onLongPressHint?: (label: string | null) => void;
}

interface KeyButtonProps {
  spec: KeyAction;
  mode: CalcMode;
  baseKind: BaseKind;
  onKeyPress: (keyId: string, forceShift?: boolean) => void;
  onLongPressHint?: (label: string | null) => void;
  compact?: boolean;
}

const KeyButton: React.FC<KeyButtonProps> = ({
  spec,
  mode,
  baseKind,
  onKeyPress,
  onLongPressHint,
  compact,
}) => {
  const timerRef = useRef<number | null>(null);
  const longFiredRef = useRef(false);
  const pointerDownRef = useRef(false);

  const canLongShift = Boolean(spec.shift) && spec.id !== 'SHIFT' && spec.id !== 'ALPHA' && spec.id !== 'AC' && spec.id !== 'DEL';

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    pointerDownRef.current = true;
    longFiredRef.current = false;
    if (canLongShift) {
      timerRef.current = window.setTimeout(() => {
        longFiredRef.current = true;
        pointerDownRef.current = false;
        onLongPressHint?.(typeof spec.shift === 'string' ? `SHIFT: ${spec.shift}` : 'SHIFT action');
        onKeyPress(spec.id, true);
        window.setTimeout(() => onLongPressHint?.(null), 650);
      }, 380);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    e.preventDefault();
    clearTimer();
    if (!pointerDownRef.current) return;
    pointerDownRef.current = false;
    if (!longFiredRef.current) {
      onKeyPress(spec.id, false);
    }
  };

  const handlePointerCancel = () => {
    clearTimer();
    pointerDownRef.current = false;
  };

  // Highlight BASE-N letter / base keys
  const isBaseN = mode === 'BASE-N';
  const showBaseHint = isBaseN && spec.basenHint;
  const showCmplxHint = mode === 'CMPLX' && spec.cmplxHint;

  // Disable invalid digits in BASE-N (e.g. 2-9 in BIN, 8-9 in OCT, A-F outside HEX)
  let dimmed = false;
  if (isBaseN) {
    if (baseKind === 'BIN' && ['2', '3', '4', '5', '6', '7', '8', '9'].includes(spec.id)) dimmed = true;
    if (baseKind === 'OCT' && ['8', '9'].includes(spec.id)) dimmed = true;
  }

  return (
    <div className={`key-cell ${compact ? 'key-cell-compact' : ''}`}>
      <div className="key-sublabels">
        <span className="key-lbl-shift">
          {showBaseHint ? <span className="key-lbl-basen">{spec.basenHint}</span> : spec.shift ?? ''}
        </span>
        <span className="key-lbl-alpha">
          {showCmplxHint ? <span className="key-lbl-cmplx">{spec.cmplxHint}</span> : spec.alpha ?? ''}
        </span>
      </div>
      <button
        type="button"
        className={`calc-key key-${spec.variant ?? 'fn'} ${dimmed ? 'key-dimmed' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerCancel}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={spec.id}
      >
        <span className="key-primary">{spec.primary}</span>
      </button>
    </div>
  );
};

export const Keypad: React.FC<KeypadProps> = ({
  mode,
  baseKind,
  shiftState,
  onKeyPress,
  onReplay,
  onLongPressHint,
}) => {
  const rowC: KeyAction[] = [
    { id: 'FRAC', primary: <span className="k-frac"><span>■</span><span className="k-frac-bar" /><span>□</span></span>, shift: '□ ■/□', variant: 'fn' },
    { id: 'SQRT', primary: '√■', shift: '³√■', variant: 'fn' },
    { id: 'X2', primary: <span>x<sup>2</sup></span>, shift: <span>x<sup>3</sup></span>, basenHint: 'DEC', variant: 'fn' },
    { id: 'POW', primary: <span>x<sup>■</sup></span>, shift: <span><sup>■</sup>√□</span>, basenHint: 'HEX', variant: 'fn' },
    { id: 'LOG', primary: 'log', shift: <span>10<sup>■</sup></span>, basenHint: 'BIN', variant: 'fn' },
    { id: 'LN', primary: 'ln', shift: <span>e<sup>■</sup></span>, basenHint: 'OCT', variant: 'fn' },
  ];

  const rowD: KeyAction[] = [
    { id: 'NEG', primary: '(−)', alpha: 'A', basenHint: 'A', variant: 'fn' },
    { id: 'DEG', primary: '° ′ ″', shift: 'FACT', alpha: 'B', basenHint: 'B', variant: 'fn' },
    { id: 'HYP', primary: 'hyp', shift: 'Abs', alpha: 'C', basenHint: 'C', variant: 'fn' },
    { id: 'SIN', primary: 'sin', shift: <span>sin<sup>−1</sup></span>, alpha: 'D', basenHint: 'D', variant: 'fn' },
    { id: 'COS', primary: 'cos', shift: <span>cos<sup>−1</sup></span>, alpha: 'E', basenHint: 'E', variant: 'fn' },
    { id: 'TAN', primary: 'tan', shift: <span>tan<sup>−1</sup></span>, alpha: 'F', basenHint: 'F', variant: 'fn' },
  ];

  const rowE: KeyAction[] = [
    { id: 'RCL', primary: 'RCL', shift: 'STO', variant: 'fn' },
    { id: 'ENG', primary: 'ENG', shift: '←', cmplxHint: 'i', variant: 'fn' },
    { id: 'LPAREN', primary: '(', shift: '%', variant: 'fn' },
    { id: 'RPAREN', primary: ')', shift: ',', alpha: 'X', variant: 'fn' },
    { id: 'SD', primary: 'S⇔D', shift: 'a b/c⇔d/c', alpha: 'Y', variant: 'fn' },
    { id: 'MPLUS', primary: 'M+', shift: 'M−', alpha: 'M', variant: 'fn' },
  ];

  const mainRows: KeyAction[][] = [
    [
      { id: '7', primary: '7', shift: 'CONST', variant: 'num' },
      { id: '8', primary: '8', shift: 'CONV', variant: 'num' },
      { id: '9', primary: '9', shift: 'CLR', variant: 'num' },
      { id: 'DEL', primary: 'DEL', shift: 'INS', variant: 'danger' },
      { id: 'AC', primary: 'AC', shift: 'OFF', variant: 'danger' },
    ],
    [
      { id: '4', primary: '4', shift: 'MATRIX', variant: 'num' },
      { id: '5', primary: '5', shift: 'VECTOR', variant: 'num' },
      { id: '6', primary: '6', shift: 'Π(', variant: 'num' },
      { id: 'MUL', primary: '×', shift: 'nPr', variant: 'op' },
      { id: 'DIV', primary: '÷', shift: 'nCr', variant: 'op' },
    ],
    [
      { id: '1', primary: '1', shift: 'STAT', variant: 'num' },
      { id: '2', primary: '2', shift: 'CMPLX', variant: 'num' },
      { id: '3', primary: '3', shift: 'BASE', variant: 'num' },
      { id: 'ADD', primary: '+', shift: 'Pol(', variant: 'op' },
      { id: 'SUB', primary: '−', shift: 'Rec(', variant: 'op' },
    ],
    [
      { id: '0', primary: '0', shift: 'Rnd', variant: 'num' },
      { id: 'DOT', primary: '•', shift: 'Ran#', alpha: 'RanInt', variant: 'num' },
      { id: 'EXP10', primary: '×10ˣ', shift: 'π', alpha: 'e', variant: 'num' },
      { id: 'ANS', primary: 'Ans', shift: 'DRG▸', alpha: 'PreAns', variant: 'num' },
      { id: 'EQ', primary: '=', shift: '≈', variant: 'equals' },
    ],
  ];

  return (
    <div className="keypad-root">
      {/* Top Casio Control Cluster + Replay Oval */}
      <div className="top-cluster">
        <div className="top-cluster-side">
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'SHIFT', primary: 'SHIFT', variant: 'ctrl-shift' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              compact
            />
            <KeyButton
              spec={{ id: 'ALPHA', primary: 'ALPHA', variant: 'ctrl-alpha' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              compact
            />
          </div>
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'CALC', primary: 'CALC', shift: 'SOLVE', alpha: '=', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              compact
            />
            <KeyButton
              spec={{ id: 'INTEGRAL', primary: '∫■', shift: 'd/dx', alpha: ':', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              compact
            />
          </div>
        </div>

        {/* Center 4-way REPLAY D-Pad */}
        <div className="replay-wrap">
          <div className={`replay-pad ${shiftState !== 'NONE' ? 'replay-lit' : ''}`}>
            <button type="button" className="replay-btn replay-up" onClick={() => onReplay('UP')} aria-label="Up">
              ▲
            </button>
            <button type="button" className="replay-btn replay-left" onClick={() => onReplay('LEFT')} aria-label="Left">
              ◀
            </button>
            <div className="replay-center">REPLAY</div>
            <button type="button" className="replay-btn replay-right" onClick={() => onReplay('RIGHT')} aria-label="Right">
              ▶
            </button>
            <button type="button" className="replay-btn replay-down" onClick={() => onReplay('DOWN')} aria-label="Down">
              ▼
            </button>
          </div>
        </div>

        <div className="top-cluster-side">
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'MODE', primary: 'MODE', shift: 'SETUP', variant: 'ctrl-mode' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              compact
            />
            <KeyButton
              spec={{ id: 'ON', primary: 'ON', variant: 'ctrl-on' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              compact
            />
          </div>
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'XINV', primary: <span>x<sup>−1</sup></span>, shift: 'x!', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              compact
            />
            <KeyButton
              spec={{ id: 'LOGBASE', primary: <span>log<sub>■</sub>□</span>, shift: 'Σ(', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              compact
            />
          </div>
        </div>
      </div>

      {/* Scientific 6-Column Rows */}
      <div className="sci-grid">
        {rowC.map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            compact
          />
        ))}
        {rowD.map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            compact
          />
        ))}
        {rowE.map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            compact
          />
        ))}
      </div>

      {/* Main 5-Column Digits & Operators */}
      <div className="num-grid">
        {mainRows.flat().map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
          />
        ))}
      </div>
    </div>
  );
};
