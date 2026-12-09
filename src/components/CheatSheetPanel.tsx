import React, { useMemo, useState } from 'react';
import { CHEAT_SHEET } from '../data/cheatsheet';
import { CASIO_CONSTANTS, CASIO_CONVERSIONS } from '../data/constants';

interface CheatSheetPanelProps {
  initialTab?: 'formulas' | 'const' | 'conv';
  currentExprLatex: string;
  currentResultLatex: string;
  currentResultText: string;
  onInsertConst: (code: number, symbol: string) => void;
  onInsertConv: (code: number, label: string) => void;
  onCopyText: (txt: string, label: string) => void;
  onClose: () => void;
}

export const CheatSheetPanel: React.FC<CheatSheetPanelProps> = ({
  initialTab = 'formulas',
  currentExprLatex,
  currentResultLatex,
  currentResultText,
  onInsertConst,
  onInsertConv,
  onCopyText,
  onClose,
}) => {
  const [tab, setTab] = useState<'formulas' | 'const' | 'conv'>(initialTab);
  const [search, setSearch] = useState('');

  const filteredConstants = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CASIO_CONSTANTS;
    return CASIO_CONSTANTS.filter(
      (c) =>
        String(c.code).padStart(2, '0').includes(q) ||
        c.symbol.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q)
    );
  }, [search]);

  const filteredConversions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return CASIO_CONVERSIONS;
    return CASIO_CONVERSIONS.filter(
      (c) =>
        String(c.code).padStart(2, '0').includes(q) ||
        c.label.toLowerCase().includes(q) ||
        c.from.toLowerCase().includes(q) ||
        c.to.toLowerCase().includes(q)
    );
  }, [search]);

  return (
    <div className="extra-panel">
      <div className="panel-header">
        <div className="panel-tabs">
          <button
            type="button"
            className={`tab-btn ${tab === 'formulas' ? 'active' : ''}`}
            onClick={() => setTab('formulas')}
          >
            Cheat Sheet
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'const' ? 'active' : ''}`}
            onClick={() => setTab('const')}
          >
            CONST (40)
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'conv' ? 'active' : ''}`}
            onClick={() => setTab('conv')}
          >
            CONV (40)
          </button>
        </div>
        <button type="button" className="pill-btn pill-close" onClick={onClose}>
          Done
        </button>
      </div>

      {/* Quick Export bar for active calculation */}
      <div className="export-bar">
        <span className="export-label">Export current:</span>
        <button
          type="button"
          className="pill-btn"
          onClick={() => onCopyText(currentResultText || '0', 'Result copied')}
        >
          Copy Result
        </button>
        <button
          type="button"
          className="pill-btn"
          onClick={() =>
            onCopyText(
              currentResultLatex ? `${currentExprLatex} = ${currentResultLatex}` : currentExprLatex,
              'LaTeX copied'
            )
          }
        >
          Copy LaTeX
        </button>
      </div>

      {tab !== 'formulas' && (
        <div className="panel-toolbar">
          <input
            type="search"
            className="panel-search"
            placeholder={tab === 'const' ? 'Search CONST 01–40 (e.g. Planck, c0, 28)...' : 'Search CONV 01–40 (e.g. km, mile, °F)...'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}

      <div className="panel-list">
        {tab === 'formulas' &&
          CHEAT_SHEET.map((cat) => (
            <div key={cat.id} className="cheat-section">
              <h4 className="cheat-cat-title">{cat.title}</h4>
              {cat.items.map((item, idx) => (
                <div key={idx} className="cheat-card">
                  <div className="cheat-name">{item.name}</div>
                  <div className="cheat-formula">{item.formula}</div>
                  {item.note && <div className="cheat-note">{item.note}</div>}
                </div>
              ))}
            </div>
          ))}

        {tab === 'const' &&
          filteredConstants.map((c) => (
            <button
              key={c.code}
              type="button"
              className="const-row"
              onClick={() => {
                onInsertConst(c.code, c.symbol);
                onClose();
              }}
            >
              <span className="const-code">{String(c.code).padStart(2, '0')}</span>
              <span className="const-sym">{c.symbol}</span>
              <span className="const-info">
                <span className="const-name">{c.name}</span>
                <span className="const-val">
                  {c.value} {c.unit !== '—' ? c.unit : ''}
                </span>
              </span>
            </button>
          ))}

        {tab === 'conv' &&
          filteredConversions.map((c) => (
            <button
              key={c.code}
              type="button"
              className="const-row"
              onClick={() => {
                onInsertConv(c.code, c.label);
                onClose();
              }}
            >
              <span className="const-code">{String(c.code).padStart(2, '0')}</span>
              <span className="const-sym">{c.label}</span>
              <span className="const-info">
                <span className="const-name">
                  {c.from} → {c.to}
                </span>
                <span className="const-val">
                  {c.factor ? `× ${c.factor}` : c.formula === 'F_TO_C' ? '(°F − 32) × 5/9' : '°C × 9/5 + 32'}
                </span>
              </span>
            </button>
          ))}
      </div>
    </div>
  );
};
