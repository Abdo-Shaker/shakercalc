import React from 'react';
import { buildExactDisplay, deserializeExact, type ExactVal } from '../engine/exact';
import type { CursorPos, ExprItem, FractionFormat, Slot } from '../types/calculator';

interface SlotViewProps {
  slot: Slot;
  cursor: CursorPos;
  onFocusSlot: (slotId: string, index: number) => void;
  placeholder?: string;
  compact?: boolean;
}

export const SlotView: React.FC<SlotViewProps> = ({
  slot,
  cursor,
  onFocusSlot,
  placeholder,
  compact,
}) => {
  const isActive = cursor.slotId === slot.id;

  const renderCursorAt = (idx: number) => {
    if (!isActive || cursor.index !== idx) return null;
    return <span className="vpam-cursor" aria-hidden="true" />;
  };

  const handleSlotClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onFocusSlot(slot.id, slot.items.length);
  };

  if (slot.items.length === 0) {
    return (
      <span
        className={`vpam-slot vpam-slot-empty ${isActive ? 'vpam-slot-active' : ''} ${compact ? 'vpam-compact' : ''}`}
        onClick={handleSlotClick}
      >
        {isActive ? <span className="vpam-cursor" /> : <span className="vpam-box">{placeholder ?? '□'}</span>}
      </span>
    );
  }

  return (
    <span className={`vpam-slot ${compact ? 'vpam-compact' : ''}`} onClick={handleSlotClick}>
      {renderCursorAt(0)}
      {slot.items.map((item, idx) => (
        <React.Fragment key={`${slot.id}-${idx}`}>
          <span
            className="vpam-item-wrap"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              const after = e.clientX - rect.left > rect.width / 2;
              onFocusSlot(slot.id, after ? idx + 1 : idx);
            }}
          >
            <ItemView item={item} cursor={cursor} onFocusSlot={onFocusSlot} />
          </span>
          {renderCursorAt(idx + 1)}
        </React.Fragment>
      ))}
    </span>
  );
};

interface ItemViewProps {
  item: ExprItem;
  cursor: CursorPos;
  onFocusSlot: (slotId: string, index: number) => void;
}

const ItemView: React.FC<ItemViewProps> = ({ item, cursor, onFocusSlot }) => {
  switch (item.kind) {
    case 'char':
      if (item.ch === '×10^') {
        return <span className="vpam-tenpow">×10<sup className="vpam-tenpow-caret">▸</sup></span>;
      }
      return <span className="vpam-char">{item.ch}</span>;
    case 'token':
      return <span className="vpam-token">{item.label}</span>;
    case 'const':
      return <span className="vpam-const">{item.symbol}</span>;
    case 'conv':
      return <span className="vpam-conv">▸{item.label}</span>;
    case 'anschip': {
      if (
        !item.label.includes('.') &&
        !item.label.includes('×10^') &&
        item.value.kind === 'scalar' &&
        item.value.exact
      ) {
        return (
          <span className="vpam-anschip">
            <ExactResultView exact={deserializeExact(item.value.exact)} fractionFormat="d/c" />
          </span>
        );
      }
      const sciIdx = item.label.indexOf('×10^');
      if (sciIdx >= 0) {
        const mant = item.label.slice(0, sciIdx);
        const exp = item.label.slice(sciIdx + 4);
        return (
          <span className="vpam-anschip">
            {mant}×10<sup>{exp}</sup>
          </span>
        );
      }
      return <span className="vpam-anschip">{item.label}</span>;
    }
    case 'frac':
      return (
        <span className="vpam-frac">
          <span className="vpam-frac-num">
            <SlotView slot={item.num} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </span>
          <span className="vpam-frac-bar" />
          <span className="vpam-frac-den">
            <SlotView slot={item.den} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </span>
        </span>
      );
    case 'mixedfrac':
      return (
        <span className="vpam-mixed">
          <span className="vpam-mixed-whole">
            <SlotView slot={item.whole} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </span>
          <span className="vpam-frac">
            <span className="vpam-frac-num">
              <SlotView slot={item.num} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
            <span className="vpam-frac-bar" />
            <span className="vpam-frac-den">
              <SlotView slot={item.den} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
          </span>
        </span>
      );
    case 'sqrt':
      return (
        <span className="vpam-sqrt">
          <span className="vpam-sqrt-sign">√</span>
          <span className="vpam-sqrt-body">
            <SlotView slot={item.rad} cursor={cursor} onFocusSlot={onFocusSlot} />
          </span>
        </span>
      );
    case 'nroot':
      return (
        <span className="vpam-nroot">
          <sup className="vpam-nroot-idx">
            <SlotView slot={item.idx} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </sup>
          <span className="vpam-sqrt">
            <span className="vpam-sqrt-sign">√</span>
            <span className="vpam-sqrt-body">
              <SlotView slot={item.rad} cursor={cursor} onFocusSlot={onFocusSlot} />
            </span>
          </span>
        </span>
      );
    case 'pow':
      return (
        <span className="vpam-pow">
          <span className="vpam-pow-base">
            <SlotView slot={item.base} cursor={cursor} onFocusSlot={onFocusSlot} />
          </span>
          <sup className="vpam-pow-exp">
            <SlotView slot={item.exp} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </sup>
        </span>
      );
    case 'logbase':
      return (
        <span className="vpam-logbase">
          <span>log</span>
          <sub className="vpam-logbase-sub">
            <SlotView slot={item.base} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </sub>
          <span>(</span>
          <SlotView slot={item.arg} cursor={cursor} onFocusSlot={onFocusSlot} />
          <span>)</span>
        </span>
      );
    case 'abs':
      return (
        <span className="vpam-abs">
          <span className="vpam-abs-bar">|</span>
          <SlotView slot={item.inner} cursor={cursor} onFocusSlot={onFocusSlot} />
          <span className="vpam-abs-bar">|</span>
        </span>
      );
    case 'integral':
      return (
        <span className="vpam-bigop">
          <span className="vpam-bigop-limits">
            <span className="vpam-bigop-top">
              <SlotView slot={item.upper} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
            <span className="vpam-bigop-sym">∫</span>
            <span className="vpam-bigop-bot">
              <SlotView slot={item.lower} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
          </span>
          <span className="vpam-bigop-paren">(</span>
          <SlotView slot={item.fn} cursor={cursor} onFocusSlot={onFocusSlot} />
          <span className="vpam-bigop-paren">)dX</span>
        </span>
      );
    case 'deriv':
      return (
        <span className="vpam-deriv">
          <span className="vpam-frac vpam-frac-sm">
            <span className="vpam-frac-num">d</span>
            <span className="vpam-frac-bar" />
            <span className="vpam-frac-den">dX</span>
          </span>
          <span>(</span>
          <SlotView slot={item.fn} cursor={cursor} onFocusSlot={onFocusSlot} />
          <span>)</span>
          <sub className="vpam-deriv-at">
            |X=<SlotView slot={item.at} cursor={cursor} onFocusSlot={onFocusSlot} compact />
          </sub>
        </span>
      );
    case 'sum':
    case 'prod':
      return (
        <span className="vpam-bigop">
          <span className="vpam-bigop-limits">
            <span className="vpam-bigop-top">
              <SlotView slot={item.end} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
            <span className="vpam-bigop-sym">{item.kind === 'sum' ? 'Σ' : 'Π'}</span>
            <span className="vpam-bigop-bot">
              X=<SlotView slot={item.start} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
          </span>
          <span className="vpam-bigop-paren">(</span>
          <SlotView slot={item.fn} cursor={cursor} onFocusSlot={onFocusSlot} />
          <span className="vpam-bigop-paren">)</span>
        </span>
      );
    case 'limit':
      return (
        <span className="vpam-bigop">
          <span className="vpam-bigop-limits">
            <span className="vpam-lim-word">lim</span>
            <span className="vpam-bigop-bot">
              X→<SlotView slot={item.to} cursor={cursor} onFocusSlot={onFocusSlot} compact />
            </span>
          </span>
          <span className="vpam-bigop-paren">(</span>
          <SlotView slot={item.fn} cursor={cursor} onFocusSlot={onFocusSlot} />
          <span className="vpam-bigop-paren">)</span>
        </span>
      );
  }
};

interface ExactResultViewProps {
  exact: ExactVal;
  fractionFormat: FractionFormat;
}

export const ExactResultView: React.FC<ExactResultViewProps> = ({ exact, fractionFormat }) => {
  const disp = buildExactDisplay(exact, fractionFormat);
  if (disp.kind === 'zero') return <span>0</span>;
  if (disp.kind === 'mixed') {
    return (
      <span className="vpam-res-mixed">
        {disp.neg && <span>−</span>}
        <span>{disp.whole.toString()}</span>
        <span className="vpam-frac vpam-frac-res">
          <span className="vpam-frac-num">{disp.num.toString()}</span>
          <span className="vpam-frac-bar" />
          <span className="vpam-frac-den">{disp.den.toString()}</span>
        </span>
      </span>
    );
  }

  return (
    <span className="vpam-res-parts">
      {disp.parts.map((part, pIdx) => {
        const signStr = pIdx === 0 ? (part.sign === '-' ? '−' : '') : part.sign === '-' ? ' − ' : ' + ';
        const numContent = part.numTerms.map((t, tIdx) => {
          const neg = t.coeff < 0n;
          const ac = neg ? -t.coeff : t.coeff;
          const tSign = tIdx === 0 ? (neg ? '−' : '') : neg ? ' − ' : ' + ';
          const hasSym = t.rad > 1n || t.hasPi;
          const coeffStr = ac === 1n && hasSym ? '' : ac.toString();
          return (
            <React.Fragment key={tIdx}>
              <span>{tSign}{coeffStr}</span>
              {t.rad > 1n && (
                <span className="vpam-sqrt vpam-sqrt-res">
                  <span className="vpam-sqrt-sign">√</span>
                  <span className="vpam-sqrt-body">{t.rad.toString()}</span>
                </span>
              )}
              {t.hasPi && <span>π</span>}
            </React.Fragment>
          );
        });

        return (
          <React.Fragment key={pIdx}>
            {signStr && <span>{signStr}</span>}
            {part.den === 1n ? (
              <span>{numContent}</span>
            ) : (
              <span className="vpam-frac vpam-frac-res">
                <span className="vpam-frac-num">{numContent}</span>
                <span className="vpam-frac-bar" />
                <span className="vpam-frac-den">{part.den.toString()}</span>
              </span>
            )}
          </React.Fragment>
        );
      })}
    </span>
  );
};
