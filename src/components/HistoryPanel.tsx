import React, { useMemo, useState } from 'react';
import type { HistoryEntry, SavedFormula } from '../types/calculator';

interface HistoryPanelProps {
  history: HistoryEntry[];
  formulas: SavedFormula[];
  onLoadExpr: (entry: HistoryEntry) => void;
  onSaveFormulaFromHistory: (entry: HistoryEntry, name: string) => void;
  onLoadFormula: (f: SavedFormula) => void;
  onDeleteFormula: (id: string) => void;
  onClearHistory: () => void;
  onCopyText: (txt: string, label: string) => void;
  onClose: () => void;
}

export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  history,
  formulas,
  onLoadExpr,
  onSaveFormulaFromHistory,
  onLoadFormula,
  onDeleteFormula,
  onClearHistory,
  onCopyText,
  onClose,
}) => {
  const [tab, setTab] = useState<'history' | 'formulas'>('history');
  const [query, setQuery] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [formulaName, setFormulaName] = useState('');

  const filteredHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) => h.exprText.toLowerCase().includes(q) || h.resultText.toLowerCase().includes(q)
    );
  }, [history, query]);

  const filteredFormulas = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return formulas;
    return formulas.filter(
      (f) => f.name.toLowerCase().includes(q) || f.exprText.toLowerCase().includes(q)
    );
  }, [formulas, query]);

  const exportHistoryCsv = () => {
    const rows = ['Timestamp,Mode,Expression,Result,LaTeX'];
    for (const h of history) {
      const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
      rows.push([
        esc(new Date(h.timestamp).toISOString()),
        esc(h.mode),
        esc(h.exprText),
        esc(h.resultText),
        esc(h.latex),
      ].join(','));
    }
    onCopyText(rows.join('\n'), 'CSV copied');
  };

  return (
    <div className="extra-panel">
      <div className="panel-header">
        <div className="panel-tabs">
          <button
            type="button"
            className={`tab-btn ${tab === 'history' ? 'active' : ''}`}
            onClick={() => setTab('history')}
          >
            History ({history.length})
          </button>
          <button
            type="button"
            className={`tab-btn ${tab === 'formulas' ? 'active' : ''}`}
            onClick={() => setTab('formulas')}
          >
            Saved Formulas ({formulas.length})
          </button>
        </div>
        <button type="button" className="pill-btn pill-close" onClick={onClose}>
          Done
        </button>
      </div>

      <div className="panel-toolbar">
        <input
          type="search"
          className="panel-search"
          placeholder={tab === 'history' ? 'Search calculations...' : 'Search saved formulas...'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {tab === 'history' && history.length > 0 && (
          <>
            <button type="button" className="pill-btn" onClick={exportHistoryCsv}>
              Export CSV
            </button>
            <button type="button" className="pill-btn pill-danger" onClick={onClearHistory}>
              Clear
            </button>
          </>
        )}
      </div>

      <div className="panel-list">
        {tab === 'history' && (
          <>
            {filteredHistory.length === 0 && (
              <div className="panel-empty">No matching calculations yet.</div>
            )}
            {filteredHistory.map((h) => (
              <div key={h.id} className="history-card">
                <div className="history-meta">
                  <span className="badge">{h.mode}</span>
                  <span>{new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <button type="button" className="history-body" onClick={() => onLoadExpr(h)}>
                  <div className="history-expr">{h.exprText}</div>
                  <div className="history-res">= {h.resultText}</div>
                </button>
                <div className="history-actions">
                  <button type="button" onClick={() => onLoadExpr(h)}>Reuse</button>
                  <button type="button" onClick={() => onCopyText(h.resultText, 'Result copied')}>Copy</button>
                  <button
                    type="button"
                    onClick={() => onCopyText(`${h.latex} = ${h.resultLatex}`, 'LaTeX copied')}
                  >
                    LaTeX
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavingId(savingId === h.id ? null : h.id);
                      setFormulaName('');
                    }}
                  >
                    Save
                  </button>
                </div>
                {savingId === h.id && (
                  <div className="save-formula-row">
                    <input
                      type="text"
                      placeholder="Formula name (e.g. Kinetic Energy)"
                      value={formulaName}
                      onChange={(e) => setFormulaName(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onSaveFormulaFromHistory(h, formulaName.trim() || h.exprText.slice(0, 24));
                        setSavingId(null);
                      }}
                    >
                      Pin
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}

        {tab === 'formulas' && (
          <>
            {filteredFormulas.length === 0 && (
              <div className="panel-empty">
                No saved formulas yet. Tap <b>Save</b> on any calculation in History to pin reusable formulas here!
              </div>
            )}
            {filteredFormulas.map((f) => (
              <div key={f.id} className="history-card">
                <div className="history-meta">
                  <strong>{f.name}</strong>
                  <button type="button" className="inline-del" onClick={() => onDeleteFormula(f.id)}>
                    Delete
                  </button>
                </div>
                <button type="button" className="history-body" onClick={() => onLoadFormula(f)}>
                  <div className="history-expr">{f.exprText}</div>
                </button>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
};
