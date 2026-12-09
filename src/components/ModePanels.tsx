import React from 'react';
import type { EqnResult } from '../engine/eqn';
import type { StatSummary } from '../engine/stat';
import type {
  EqnSubMode,
  MatrixData,
  StatRow,
  StatSubMode,
  TableRow,
  VectorData,
} from '../types/calculator';

export function formatSmallNum(v: number): string {
  if (!Number.isFinite(v)) return 'Error';
  if (Math.abs(v) < 1e-12) return '0';
  return Number(v.toPrecision(10)).toString();
}

export function formatComplexSmall(re: number, im: number): string {
  const r = Math.abs(re) < 1e-12 ? 0 : re;
  const i = Math.abs(im) < 1e-12 ? 0 : im;
  if (i === 0) return formatSmallNum(r);
  const absI = Math.abs(i);
  const iStr = Math.abs(absI - 1) < 1e-12 ? 'i' : `${formatSmallNum(absI)}i`;
  if (r === 0) return `${i < 0 ? '−' : ''}${iStr}`;
  return `${formatSmallNum(r)}${i < 0 ? '−' : '+'}${iStr}`;
}

interface EqnViewProps {
  subMode: EqnSubMode;
  coeffs: number[][];
  result: EqnResult | null;
  onChangeCoeff: (r: number, c: number, val: number) => void;
  onSelectSubMode: (m: EqnSubMode) => void;
  onSolve: () => void;
}

export const EqnLcdView: React.FC<EqnViewProps> = ({
  subMode,
  coeffs,
  result,
  onChangeCoeff,
  onSelectSubMode,
  onSolve,
}) => {
  const colHeaders =
    subMode === '2x2'
      ? ['a', 'b', 'c']
      : subMode === '3x3'
        ? ['a', 'b', 'c', 'd']
        : subMode === 'QUAD'
          ? ['a', 'b', 'c']
          : ['a', 'b', 'c', 'd'];

  const rowCount = subMode === '2x2' ? 2 : subMode === '3x3' ? 3 : 1;
  const colCount = colHeaders.length;

  return (
    <div className="lcd-mode-box">
      <div className="lcd-mode-top">
        <select
          className="lcd-mini-select"
          value={subMode}
          onChange={(e) => onSelectSubMode(e.target.value as EqnSubMode)}
        >
          <option value="2x2">1: anX+bnY=cn</option>
          <option value="3x3">2: anX+bnY+cnZ=dn</option>
          <option value="QUAD">3: aX²+bX+c=0</option>
          <option value="CUBIC">4: aX³+bX²+cX+d=0</option>
        </select>
        <button type="button" className="lcd-mini-btn" onClick={onSolve}>
          Solve (=)
        </button>
      </div>

      {!result ? (
        <div className="lcd-table-scroll">
          <table className="lcd-grid-table">
            <thead>
              <tr>
                <th />
                {colHeaders.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rowCount }).map((_, r) => (
                <tr key={r}>
                  <td className="row-idx">{r + 1}</td>
                  {Array.from({ length: colCount }).map((__, c) => (
                    <td key={c}>
                      <input
                        type="number"
                        step="any"
                        className="lcd-cell-input"
                        value={coeffs[r]?.[c] ?? 0}
                        onChange={(e) => onChangeCoeff(r, c, Number(e.target.value || 0))}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="lcd-result-list">
          {result.kind === 'error' && <div className="lcd-err-msg">{result.message}</div>}
          {result.kind === 'linear2' && (
            <>
              <div>X = {formatSmallNum(result.x)}</div>
              <div>Y = {formatSmallNum(result.y)}</div>
            </>
          )}
          {result.kind === 'linear3' && (
            <>
              <div>X = {formatSmallNum(result.x)}</div>
              <div>Y = {formatSmallNum(result.y)}</div>
              <div>Z = {formatSmallNum(result.z)}</div>
            </>
          )}
          {result.kind === 'quad' && (
            <>
              <div>X₁ = {formatComplexSmall(result.x1.re, result.x1.im)}</div>
              <div>X₂ = {formatComplexSmall(result.x2.re, result.x2.im)}</div>
              <div>
                {result.isMin ? 'Min' : 'Max'} ({formatSmallNum(result.vertexX)}, {formatSmallNum(result.vertexY)})
              </div>
            </>
          )}
          {result.kind === 'cubic' &&
            result.roots.map((rt, idx) => (
              <div key={idx}>
                X{idx + 1} = {formatComplexSmall(rt.re, rt.im)}
              </div>
            ))}
        </div>
      )}
    </div>
  );
};

interface MatrixEditorProps {
  activeName: 'MatA' | 'MatB' | 'MatC';
  matrices: Record<'MatA' | 'MatB' | 'MatC' | 'MatAns', MatrixData>;
  onSelectMat: (name: 'MatA' | 'MatB' | 'MatC') => void;
  onResize: (name: 'MatA' | 'MatB' | 'MatC', rows: number, cols: number) => void;
  onChangeCell: (name: 'MatA' | 'MatB' | 'MatC', r: number, c: number, val: number) => void;
  onDoneToExpr: () => void;
}

export const MatrixEditorView: React.FC<MatrixEditorProps> = ({
  activeName,
  matrices,
  onSelectMat,
  onResize,
  onChangeCell,
  onDoneToExpr,
}) => {
  const mat = matrices[activeName];
  return (
    <div className="lcd-mode-box">
      <div className="lcd-mode-top">
        <select
          className="lcd-mini-select"
          value={activeName}
          onChange={(e) => onSelectMat(e.target.value as 'MatA' | 'MatB' | 'MatC')}
        >
          <option value="MatA">MatA</option>
          <option value="MatB">MatB</option>
          <option value="MatC">MatC</option>
        </select>
        <select
          className="lcd-mini-select"
          value={`${mat.rows}x${mat.cols}`}
          onChange={(e) => {
            const [r, c] = e.target.value.split('x').map(Number);
            onResize(activeName, r, c);
          }}
        >
          {[3, 2, 1].flatMap((r) =>
            [3, 2, 1].map((c) => (
              <option key={`${r}x${c}`} value={`${r}x${c}`}>
                {r}×{c}
              </option>
            ))
          )}
        </select>
        <button type="button" className="lcd-mini-btn" onClick={onDoneToExpr}>
          Calc (AC)
        </button>
      </div>
      <div className="lcd-table-scroll">
        <table className="lcd-grid-table">
          <tbody>
            {mat.values.map((row, r) => (
              <tr key={r}>
                <td className="row-idx">{r + 1}</td>
                {row.map((val, c) => (
                  <td key={c}>
                    <input
                      type="number"
                      step="any"
                      className="lcd-cell-input"
                      value={val}
                      onChange={(e) => onChangeCell(activeName, r, c, Number(e.target.value || 0))}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface VectorEditorProps {
  activeName: 'VctA' | 'VctB' | 'VctC';
  vectors: Record<'VctA' | 'VctB' | 'VctC' | 'VctAns', VectorData>;
  onSelectVct: (name: 'VctA' | 'VctB' | 'VctC') => void;
  onResize: (name: 'VctA' | 'VctB' | 'VctC', dim: 2 | 3) => void;
  onChangeCell: (name: 'VctA' | 'VctB' | 'VctC', idx: number, val: number) => void;
  onDoneToExpr: () => void;
}

export const VectorEditorView: React.FC<VectorEditorProps> = ({
  activeName,
  vectors,
  onSelectVct,
  onResize,
  onChangeCell,
  onDoneToExpr,
}) => {
  const vct = vectors[activeName];
  return (
    <div className="lcd-mode-box">
      <div className="lcd-mode-top">
        <select
          className="lcd-mini-select"
          value={activeName}
          onChange={(e) => onSelectVct(e.target.value as 'VctA' | 'VctB' | 'VctC')}
        >
          <option value="VctA">VctA</option>
          <option value="VctB">VctB</option>
          <option value="VctC">VctC</option>
        </select>
        <select
          className="lcd-mini-select"
          value={vct.dim}
          onChange={(e) => onResize(activeName, Number(e.target.value) as 2 | 3)}
        >
          <option value={3}>3-Dim</option>
          <option value={2}>2-Dim</option>
        </select>
        <button type="button" className="lcd-mini-btn" onClick={onDoneToExpr}>
          Calc (AC)
        </button>
      </div>
      <div className="lcd-table-scroll">
        <table className="lcd-grid-table">
          <thead>
            <tr>
              <th>x</th>
              <th>y</th>
              {vct.dim === 3 && <th>z</th>}
            </tr>
          </thead>
          <tbody>
            <tr>
              {vct.values.map((val, i) => (
                <td key={i}>
                  <input
                    type="number"
                    step="any"
                    className="lcd-cell-input"
                    value={val}
                    onChange={(e) => onChangeCell(activeName, i, Number(e.target.value || 0))}
                  />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface StatEditorProps {
  subMode: StatSubMode;
  rows: StatRow[];
  summary: StatSummary;
  showFreq: boolean;
  onSelectSubMode: (m: StatSubMode) => void;
  onChangeRows: (rows: StatRow[]) => void;
  onDoneToExpr: () => void;
}

export const StatEditorView: React.FC<StatEditorProps> = ({
  subMode,
  rows,
  summary,
  showFreq,
  onSelectSubMode,
  onChangeRows,
  onDoneToExpr,
}) => {
  const isTwoVar = subMode !== '1-VAR';
  const updateRow = (idx: number, patch: Partial<StatRow>) => {
    const next = rows.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChangeRows(next);
  };
  const addRow = () => onChangeRows([...rows, { x: 0, y: 0, freq: 1 }]);
  const removeRow = (idx: number) => {
    if (rows.length <= 1) return;
    onChangeRows(rows.filter((_, i) => i !== idx));
  };

  return (
    <div className="lcd-mode-box">
      <div className="lcd-mode-top">
        <select
          className="lcd-mini-select"
          value={subMode}
          onChange={(e) => onSelectSubMode(e.target.value as StatSubMode)}
        >
          <option value="1-VAR">1: 1-VAR</option>
          <option value="A+BX">2: A+BX</option>
          <option value="_+CX^2">3: _+CX²</option>
          <option value="ln X">4: ln X</option>
          <option value="e^X">5: e^X</option>
          <option value="A*B^X">6: A·B^X</option>
          <option value="A*X^B">7: A·X^B</option>
          <option value="1/X">8: 1/X</option>
        </select>
        <button type="button" className="lcd-mini-btn" onClick={addRow}>
          +Row
        </button>
        <button type="button" className="lcd-mini-btn" onClick={onDoneToExpr}>
          Calc (AC)
        </button>
      </div>
      <div className="lcd-table-scroll">
        <table className="lcd-grid-table">
          <thead>
            <tr>
              <th>#</th>
              <th>X</th>
              {isTwoVar && <th>Y</th>}
              {showFreq && <th>FREQ</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="row-idx">{i + 1}</td>
                <td>
                  <input
                    type="number"
                    step="any"
                    className="lcd-cell-input"
                    value={r.x}
                    onChange={(e) => updateRow(i, { x: Number(e.target.value || 0) })}
                  />
                </td>
                {isTwoVar && (
                  <td>
                    <input
                      type="number"
                      step="any"
                      className="lcd-cell-input"
                      value={r.y ?? 0}
                      onChange={(e) => updateRow(i, { y: Number(e.target.value || 0) })}
                    />
                  </td>
                )}
                {showFreq && (
                  <td>
                    <input
                      type="number"
                      min={0}
                      step="1"
                      className="lcd-cell-input"
                      value={r.freq}
                      onChange={(e) => updateRow(i, { freq: Math.max(0, Number(e.target.value || 0)) })}
                    />
                  </td>
                )}
                <td>
                  <button type="button" className="lcd-del-row" onClick={() => removeRow(i)}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lcd-stat-strip">
        <span>n={summary.n}</span>
        <span>x̄={formatSmallNum(summary.meanX)}</span>
        <span>σx={formatSmallNum(summary.popStdX)}</span>
        {isTwoVar && Number.isFinite(summary.regR) && <span>r={formatSmallNum(summary.regR)}</span>}
      </div>
    </div>
  );
};

interface TableLcdViewProps {
  rows: TableRow[];
  start: number;
  end: number;
  step: number;
  editingTarget: 'fx' | 'gx';
  onChangeTarget: (t: 'fx' | 'gx') => void;
  onChangeParams: (start: number, end: number, step: number) => void;
  onGenerate: () => void;
  onOpenGraph: () => void;
  onExportCsv: () => void;
}

export const TableLcdView: React.FC<TableLcdViewProps> = ({
  rows,
  start,
  end,
  step,
  editingTarget,
  onChangeTarget,
  onChangeParams,
  onGenerate,
  onOpenGraph,
  onExportCsv,
}) => {
  return (
    <div className="lcd-mode-box">
      <div className="lcd-mode-top">
        <button
          type="button"
          className={`lcd-mini-btn ${editingTarget === 'fx' ? 'active' : ''}`}
          onClick={() => onChangeTarget('fx')}
        >
          f(X)
        </button>
        <button
          type="button"
          className={`lcd-mini-btn ${editingTarget === 'gx' ? 'active' : ''}`}
          onClick={() => onChangeTarget('gx')}
        >
          g(X)
        </button>
        <button type="button" className="lcd-mini-btn" onClick={onGenerate}>
          Table
        </button>
        <button type="button" className="lcd-mini-btn" onClick={onOpenGraph}>
          Graph
        </button>
        {rows.length > 0 && (
          <button type="button" className="lcd-mini-btn" onClick={onExportCsv}>
            CSV
          </button>
        )}
      </div>

      <div className="lcd-table-params">
        <label>
          Start
          <input
            type="number"
            step="any"
            value={start}
            onChange={(e) => onChangeParams(Number(e.target.value), end, step)}
          />
        </label>
        <label>
          End
          <input
            type="number"
            step="any"
            value={end}
            onChange={(e) => onChangeParams(start, Number(e.target.value), step)}
          />
        </label>
        <label>
          Step
          <input
            type="number"
            step="any"
            value={step}
            onChange={(e) => onChangeParams(start, end, Number(e.target.value))}
          />
        </label>
      </div>

      {rows.length > 0 && (
        <div className="lcd-table-scroll">
          <table className="lcd-grid-table">
            <thead>
              <tr>
                <th>X</th>
                <th>f(X)</th>
                {rows[0].gx !== undefined && <th>g(X)</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{formatSmallNum(r.x)}</td>
                  <td>{typeof r.fx === 'number' ? formatSmallNum(r.fx) : r.fx}</td>
                  {r.gx !== undefined && (
                    <td>{typeof r.gx === 'number' ? formatSmallNum(r.gx) : r.gx}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
