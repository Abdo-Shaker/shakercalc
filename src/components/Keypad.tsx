import React, { useRef } from 'react';
import type { BaseKind, CalcMode, ShiftState } from '../types/calculator';

export interface KeyAction {
  id: string;
  primary: React.ReactNode;
  shift?: React.ReactNode;
  alpha?: React.ReactNode;
  secondPrimary?: React.ReactNode;
  basenHint?: string;
  cmplxHint?: string;
  variant?:
    | 'fn'
    | 'num'
    | 'op'
    | 'danger'
    | 'ctrl-shift'
    | 'ctrl-alpha'
    | 'ctrl-mode'
    | 'ctrl-2nd'
    | 'equals';
}

interface KeypadProps {
  mode: CalcMode;
  baseKind: BaseKind;
  shiftState: ShiftState;
  secondActive: boolean;
  onKeyPress: (keyId: string, forceShift?: boolean) => void;
  onReplay: (dir: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT') => void;
  onCenterReplay?: () => void;
  onLongPressHint?: (label: string | null) => void;
}

interface KeyButtonProps {
  spec: KeyAction;
  mode: CalcMode;
  baseKind: BaseKind;
  shiftState: ShiftState;
  secondActive: boolean;
  onKeyPress: (keyId: string, forceShift?: boolean) => void;
  onLongPressHint?: (label: string | null) => void;
  shape: 'pill' | 'num';
}

const KeyButton: React.FC<KeyButtonProps> = ({
  spec,
  mode,
  baseKind,
  shiftState,
  secondActive,
  onKeyPress,
  onLongPressHint,
  shape,
}) => {
  const timerRef = useRef<number | null>(null);
  const longFiredRef = useRef(false);
  const pointerDownRef = useRef(false);

  const canLongShift =
    Boolean(spec.shift) &&
    spec.id !== 'SHIFT' &&
    spec.id !== 'ALPHA' &&
    spec.id !== '2ND' &&
    spec.id !== 'DEL' &&
    spec.id !== 'MODE';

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

  const isBaseN = mode === 'BASE-N';
  const showBaseHint = isBaseN && spec.basenHint;
  const showCmplxHint = mode === 'CMPLX' && spec.cmplxHint;

  let dimmed = false;
  if (isBaseN) {
    if (baseKind === 'BIN' && ['2', '3', '4', '5', '6', '7', '8', '9'].includes(spec.id)) dimmed = true;
    if (baseKind === 'OCT' && ['8', '9'].includes(spec.id)) dimmed = true;
  }

  const faceLabel = secondActive && spec.secondPrimary ? spec.secondPrimary : spec.primary;
  const isFlipped = secondActive && Boolean(spec.secondPrimary);

  const isCtrlActive =
    (spec.id === 'SHIFT' && shiftState === 'SHIFT') ||
    (spec.id === 'ALPHA' && shiftState === 'ALPHA') ||
    (spec.id === '2ND' && secondActive);

  return (
    <div className={`key-cell key-cell-${shape}`}>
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
        className={`calc-key key-${spec.variant ?? 'fn'} key-shape-${shape} ${dimmed ? 'key-dimmed' : ''} ${
          isFlipped ? 'key-2nd-flipped' : ''
        } ${isCtrlActive ? 'key-ctrl-active' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerCancel}
        onPointerCancel={handlePointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={spec.id}
      >
        <span className="key-primary">{faceLabel}</span>
      </button>
    </div>
  );
};

export const Keypad: React.FC<KeypadProps> = ({
  mode,
  baseKind,
  shiftState,
  secondActive,
  onKeyPress,
  onReplay,
  onCenterReplay,
  onLongPressHint,
}) => {
  const rowC: KeyAction[] = [
    { id: 'FRAC', primary: 'x/y', shift: 'x y/z', alpha: '÷R', secondPrimary: '÷R', variant: 'fn' },
    { id: 'SQRT', primary: '√x', shift: '³√x', alpha: 'mod', secondPrimary: 'mod', variant: 'fn' },
    { id: 'X2', primary: <span>x<sup>2</sup></span>, shift: <span>x<sup>3</sup></span>, alpha: 'CLR', secondPrimary: <span>x<sup>3</sup></span>, basenHint: 'DEC', variant: 'fn' },
    { id: 'POW', primary: <span>x<sup>y</sup></span>, shift: <span><sup>x</sup>√y</span>, alpha: 'ⁿ√', secondPrimary: <span><sup>x</sup>√y</span>, basenHint: 'HEX', variant: 'fn' },
    { id: 'LOG', primary: 'Log', shift: <span>10<sup>x</sup></span>, secondPrimary: <span>10<sup>x</sup></span>, basenHint: 'BIN', variant: 'fn' },
    { id: 'LN', primary: 'Ln', shift: <span>e<sup>x</sup></span>, alpha: 't', secondPrimary: <span>e<sup>x</sup></span>, basenHint: 'OCT', variant: 'fn' },
  ];

  const rowD: KeyAction[] = [
    { id: 'NEG', primary: '(−)', shift: '∠', alpha: 'a', secondPrimary: '∠', basenHint: 'A', variant: 'fn' },
    { id: 'DEG', primary: '° ′ ″', shift: 'FACT', alpha: 'b', secondPrimary: 'FACT', basenHint: 'B', variant: 'fn' },
    { id: 'HYP', primary: 'hyp', shift: '|x|', alpha: 'c', secondPrimary: '|x|', basenHint: 'C', variant: 'fn' },
    { id: 'SIN', primary: 'Sin', shift: <span>Sin<sup>−1</sup></span>, alpha: 'd', secondPrimary: <span>Sin<sup>−1</sup></span>, basenHint: 'D', variant: 'fn' },
    { id: 'COS', primary: 'Cos', shift: <span>Cos<sup>−1</sup></span>, alpha: 'e', secondPrimary: <span>Cos<sup>−1</sup></span>, basenHint: 'E', variant: 'fn' },
    { id: 'TAN', primary: 'Tan', shift: <span>Tan<sup>−1</sup></span>, alpha: 'f', secondPrimary: <span>Tan<sup>−1</sup></span>, basenHint: 'F', variant: 'fn' },
  ];

  const rowE: KeyAction[] = [
    { id: 'RCL', primary: 'RCL', shift: 'STO', alpha: 'CLRv', secondPrimary: 'CLRv', variant: 'fn' },
    { id: 'ENG', primary: 'ENG', shift: 'i', alpha: 'Cot', secondPrimary: 'Cot', cmplxHint: 'i', variant: 'fn' },
    { id: 'LPAREN', primary: '(', shift: '%', alpha: <span>Cot<sup>−1</sup></span>, secondPrimary: <span>Cot<sup>−1</sup></span>, variant: 'fn' },
    { id: 'RPAREN', primary: ')', shift: ',', alpha: 'x', secondPrimary: ',', variant: 'fn' },
    { id: 'SD', primary: 'S⇌D', shift: 'x/y→a', alpha: 'y', secondPrimary: 'x y/z', variant: 'fn' },
    { id: 'MPLUS', primary: 'M+', shift: 'M−', alpha: 'm', secondPrimary: 'M−', variant: 'fn' },
  ];

  const mainRows: KeyAction[][] = [
    [
      { id: '7', primary: '7', shift: 'CONST', secondPrimary: 'CONST', variant: 'num' },
      { id: '8', primary: '8', shift: 'CONV', alpha: 'SI', secondPrimary: 'SI', variant: 'num' },
      { id: '9', primary: '9', shift: 'Limit', alpha: '∞', secondPrimary: 'Limit', variant: 'num' },
      { id: 'DEL', primary: '⌫', variant: 'danger' },
      { id: 'AC', primary: 'AC', shift: 'CLR ALL', variant: 'danger' },
    ],
    [
      { id: '4', primary: '4', shift: 'MATRIX', alpha: '⊞', secondPrimary: 'MAT', variant: 'num' },
      { id: '5', primary: '5', shift: 'VECTOR', secondPrimary: 'VCT', variant: 'num' },
      { id: '6', primary: '6', shift: 'FUNC', alpha: 'HELP', secondPrimary: 'FUNC', variant: 'num' },
      { id: 'MUL', primary: '×', shift: 'nPr', alpha: 'GCD', secondPrimary: 'GCD', variant: 'op' },
      { id: 'DIV', primary: '÷', shift: 'nCr', alpha: 'LCM', secondPrimary: 'LCM', variant: 'op' },
    ],
    [
      { id: '1', primary: '1', shift: 'STAT', secondPrimary: 'STAT', variant: 'num' },
      { id: '2', primary: '2', shift: 'CMPLX', secondPrimary: 'CMPLX', variant: 'num' },
      { id: '3', primary: '3', shift: 'DISTR', secondPrimary: 'BASE', variant: 'num' },
      { id: 'ADD', primary: '+', shift: 'Pol', alpha: 'Ceil', secondPrimary: 'Ceil', variant: 'op' },
      { id: 'SUB', primary: '−', shift: 'Rec', alpha: 'Floor', secondPrimary: 'Floor', variant: 'op' },
    ],
    [
      { id: '0', primary: '0', shift: 'COPY', alpha: 'PASTE', secondPrimary: 'COPY', variant: 'num' },
      { id: 'DOT', primary: '.', shift: 'Ran#', alpha: 'RanInt', secondPrimary: 'Ran#', variant: 'num' },
      { id: 'EXP10', primary: 'Exp', shift: 'π', alpha: 'e', secondPrimary: 'π', variant: 'num' },
      { id: 'ANS', primary: 'Ans', alpha: 'PreAns', secondPrimary: '∞', variant: 'num' },
      { id: 'EQ', primary: '=', shift: 'History', secondPrimary: 'Hist', variant: 'equals' },
    ],
  ];

  return (
    <div className="keypad-root">
      {/* Top Casio Control Cluster + Squircle Diagonal D-Pad */}
      <div className="top-cluster">
        <div className="top-cluster-side">
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'SHIFT', primary: 'SHIFT', variant: 'ctrl-shift' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              shape="pill"
            />
            <KeyButton
              spec={{ id: 'ALPHA', primary: 'ALPHA', variant: 'ctrl-alpha' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              shape="pill"
            />
          </div>
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'CALC', primary: 'CALC', shift: 'SOLVE', alpha: '=', secondPrimary: 'SOLVE', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              shape="pill"
            />
            <KeyButton
              spec={{ id: 'INTEGRAL', primary: '∫dx', shift: 'd/dx', alpha: ';', secondPrimary: 'd/dx', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              shape="pill"
            />
          </div>
        </div>

        {/* Center Squircle D-Pad with diagonal cross & center circle */}
        <div className="replay-wrap">
          <div className={`replay-pad ${shiftState !== 'NONE' || secondActive ? 'replay-lit' : ''}`}>
            <svg className="replay-cross-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <line x1="6" y1="6" x2="94" y2="94" />
              <line x1="94" y1="6" x2="6" y2="94" />
            </svg>
            <button type="button" className="replay-btn replay-up" onClick={() => onReplay('UP')} aria-label="Up">
              ▲
            </button>
            <button type="button" className="replay-btn replay-left" onClick={() => onReplay('LEFT')} aria-label="Left">
              ◀
            </button>
            <button
              type="button"
              className="replay-center-dot"
              onClick={onCenterReplay}
              aria-label="Select"
            />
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
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              shape="pill"
            />
            <KeyButton
              spec={{ id: '2ND', primary: '2nd', variant: 'ctrl-2nd' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              shape="pill"
            />
          </div>
          <div className="top-pair">
            <KeyButton
              spec={{ id: 'XINV', primary: <span>x<sup>−1</sup></span>, shift: 'x!', alpha: '><=', secondPrimary: 'x!', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              shape="pill"
            />
            <KeyButton
              spec={{ id: 'LOGBASE', primary: <span>Log<sub>x</sub>y</span>, shift: 'Σ', alpha: 'Π', secondPrimary: 'Π', variant: 'fn' }}
              mode={mode}
              baseKind={baseKind}
              shiftState={shiftState}
              secondActive={secondActive}
              onKeyPress={onKeyPress}
              onLongPressHint={onLongPressHint}
              shape="pill"
            />
          </div>
        </div>
      </div>

      {/* Scientific 6-Column Pill Rows */}
      <div className="sci-grid">
        {rowC.map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            shiftState={shiftState}
            secondActive={secondActive}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            shape="pill"
          />
        ))}
        {rowD.map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            shiftState={shiftState}
            secondActive={secondActive}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            shape="pill"
          />
        ))}
        {rowE.map((spec) => (
          <KeyButton
            key={spec.id}
            spec={spec}
            mode={mode}
            baseKind={baseKind}
            shiftState={shiftState}
            secondActive={secondActive}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            shape="pill"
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
            shiftState={shiftState}
            secondActive={secondActive}
            onKeyPress={onKeyPress}
            onLongPressHint={onLongPressHint}
            shape="num"
          />
        ))}
      </div>
    </div>
  );
};
