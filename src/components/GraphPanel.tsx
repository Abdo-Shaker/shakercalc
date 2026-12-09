import React, { useEffect, useMemo, useRef, useState } from 'react';
import { slotToText } from '../engine/ast';
import { evalFnWithX, type EvalEnv } from '../engine/evaluator';
import type { Slot } from '../types/calculator';

interface GraphPanelProps {
  fxSlot: Slot;
  gxSlot: Slot | null;
  env: EvalEnv;
  onClose: () => void;
  onEditFx?: () => void;
}

interface Viewport {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

interface KeyPoint {
  kind: 'root' | 'extrema' | 'intersect';
  label: string;
  x: number;
  y: number;
}

function niceStep(range: number): number {
  const rough = range / 8;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow;
  if (norm < 1.5) return pow;
  if (norm < 3.5) return 2 * pow;
  if (norm < 7.5) return 5 * pow;
  return 10 * pow;
}

function bisectZero(fn: (x: number) => number, a: number, b: number): number | null {
  let fa = fn(a);
  let fb = fn(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null;
  if (fa * fb > 0) return null;
  let lo = a, hi = b;
  for (let i = 0; i < 32; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = fn(mid);
    if (!Number.isFinite(fm)) return null;
    if (Math.abs(fm) < 1e-12) return mid;
    if (fa * fm <= 0) {
      hi = mid;
      fb = fm;
    } else {
      lo = mid;
      fa = fm;
    }
  }
  return 0.5 * (lo + hi);
}

export const GraphPanel: React.FC<GraphPanelProps> = ({
  fxSlot,
  gxSlot,
  env,
  onClose,
  onEditFx,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewport, setViewport] = useState<Viewport>({ xMin: -10, xMax: 10, yMin: -8, yMax: 8 });
  const [traceX, setTraceX] = useState<number | null>(null);
  const [showFeatures, setShowFeatures] = useState(true);
  const dragRef = useRef<{ x: number; y: number; vp: Viewport } | null>(null);
  const pinchRef = useRef<{ dist: number; vp: Viewport } | null>(null);

  // Unlock orientation inside Grapher if native Android bridge is present
  useEffect(() => {
    const bridge = (window as unknown as { AndroidOrientation?: { setLandscapeAllowed?: (allow: boolean) => void } })
      .AndroidOrientation;
    bridge?.setLandscapeAllowed?.(true);
    return () => {
      bridge?.setLandscapeAllowed?.(false);
    };
  }, []);

  const hasFx = fxSlot.items.length > 0;
  const hasGx = Boolean(gxSlot && gxSlot.items.length > 0);

  const safeEvalF = useMemo(
    () => (x: number) => {
      if (!hasFx) return NaN;
      try {
        return evalFnWithX(fxSlot, x, env);
      } catch {
        return NaN;
      }
    },
    [fxSlot, hasFx, env]
  );

  const safeEvalG = useMemo(
    () => (x: number) => {
      if (!hasGx || !gxSlot) return NaN;
      try {
        return evalFnWithX(gxSlot, x, env);
      } catch {
        return NaN;
      }
    },
    [gxSlot, hasGx, env]
  );

  // Compute roots, extrema, and intersections in current viewport
  const keyPoints = useMemo<KeyPoint[]>(() => {
    if (!showFeatures || !hasFx) return [];
    const pts: KeyPoint[] = [];
    const samples = 240;
    const dx = (viewport.xMax - viewport.xMin) / samples;

    let prevX = viewport.xMin;
    let prevF = safeEvalF(prevX);
    let prevG = hasGx ? safeEvalG(prevX) : NaN;
    let prevSlope = NaN;

    for (let i = 1; i <= samples; i++) {
      const x = viewport.xMin + i * dx;
      const f = safeEvalF(x);
      const g = hasGx ? safeEvalG(x) : NaN;

      // Root of f(x)
      if (Number.isFinite(prevF) && Number.isFinite(f)) {
        if (prevF === 0 || (prevF * f < 0 && Math.abs(prevF - f) < (viewport.yMax - viewport.yMin) * 0.8)) {
          const r = prevF === 0 ? prevX : bisectZero(safeEvalF, prevX, x);
          if (r !== null && pts.length < 18) {
            pts.push({ kind: 'root', label: 'Root', x: r, y: 0 });
          }
        }
        const slope = (f - prevF) / dx;
        if (Number.isFinite(prevSlope) && prevSlope * slope < 0) {
          const ex = prevX - dx * 0.5;
          const ey = safeEvalF(ex);
          if (Number.isFinite(ey) && pts.length < 18) {
            pts.push({
              kind: 'extrema',
              label: prevSlope > 0 ? 'Max' : 'Min',
              x: ex,
              y: ey,
            });
          }
        }
        prevSlope = slope;
      } else {
        prevSlope = NaN;
      }

      // Intersection f(x) = g(x)
      if (hasGx && Number.isFinite(prevF) && Number.isFinite(f) && Number.isFinite(prevG) && Number.isFinite(g)) {
        const d0 = prevF - prevG;
        const d1 = f - g;
        if (d0 === 0 || d0 * d1 < 0) {
          const ix = d0 === 0 ? prevX : bisectZero((xx) => safeEvalF(xx) - safeEvalG(xx), prevX, x);
          if (ix !== null && pts.length < 24) {
            pts.push({ kind: 'intersect', label: 'f=g', x: ix, y: safeEvalF(ix) });
          }
        }
      }

      prevX = x;
      prevF = f;
      prevG = g;
    }
    return pts;
  }, [showFeatures, hasFx, hasGx, viewport, safeEvalF, safeEvalG]);

  // Draw canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;

    const toPxX = (x: number) => ((x - viewport.xMin) / (viewport.xMax - viewport.xMin)) * w;
    const toPxY = (y: number) => h - ((y - viewport.yMin) / (viewport.yMax - viewport.yMin)) * h;

    // Background
    ctx.fillStyle = '#0f141c';
    ctx.fillRect(0, 0, w, h);

    // Grid
    const stepX = niceStep(viewport.xMax - viewport.xMin);
    const stepY = niceStep(viewport.yMax - viewport.yMin);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(255,255,255,0.45)';

    const startX = Math.ceil(viewport.xMin / stepX) * stepX;
    for (let x = startX; x <= viewport.xMax; x += stepX) {
      const px = toPxX(x);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
      if (Math.abs(x) > 1e-9) {
        const yZero = Math.min(Math.max(toPxY(0) + 12, 12), h - 4);
        ctx.fillText(Number(x.toPrecision(4)).toString(), px + 2, yZero);
      }
    }

    const startY = Math.ceil(viewport.yMin / stepY) * stepY;
    for (let y = startY; y <= viewport.yMax; y += stepY) {
      const py = toPxY(y);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(w, py);
      ctx.stroke();
      if (Math.abs(y) > 1e-9) {
        const xZero = Math.min(Math.max(toPxX(0) + 4, 4), w - 34);
        ctx.fillText(Number(y.toPrecision(4)).toString(), xZero, py - 3);
      }
    }

    // Axes
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.4;
    if (viewport.xMin <= 0 && viewport.xMax >= 0) {
      const ax = toPxX(0);
      ctx.beginPath();
      ctx.moveTo(ax, 0);
      ctx.lineTo(ax, h);
      ctx.stroke();
    }
    if (viewport.yMin <= 0 && viewport.yMax >= 0) {
      const ay = toPxY(0);
      ctx.beginPath();
      ctx.moveTo(0, ay);
      ctx.lineTo(w, ay);
      ctx.stroke();
    }

    const plotCurve = (fn: (x: number) => number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      let penDown = false;
      let prevPy = 0;
      const steps = Math.max(300, Math.floor(w * 1.5));
      for (let i = 0; i <= steps; i++) {
        const x = viewport.xMin + (i / steps) * (viewport.xMax - viewport.xMin);
        const y = fn(x);
        if (!Number.isFinite(y) || Math.abs(y) > 1e6) {
          penDown = false;
          continue;
        }
        const px = (i / steps) * w;
        const py = toPxY(y);
        if (!penDown || Math.abs(py - prevPy) > h * 0.8) {
          ctx.moveTo(px, py);
          penDown = true;
        } else {
          ctx.lineTo(px, py);
        }
        prevPy = py;
      }
      ctx.stroke();
    };

    if (hasFx) plotCurve(safeEvalF, '#38bdf8');
    if (hasGx) plotCurve(safeEvalG, '#fbbf24');

    // Key feature dots
    for (const kp of keyPoints) {
      const px = toPxX(kp.x);
      const py = toPxY(kp.y);
      if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;
      ctx.fillStyle = kp.kind === 'root' ? '#4ade80' : kp.kind === 'intersect' ? '#f472b6' : '#facc15';
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Trace crosshair
    if (traceX !== null && hasFx) {
      const y = safeEvalF(traceX);
      const px = toPxX(traceX);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
      ctx.setLineDash([]);
      if (Number.isFinite(y)) {
        const py = toPxY(y);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [viewport, hasFx, hasGx, safeEvalF, safeEvalG, keyPoints, traceX]);

  const zoomBy = (factor: number) => {
    setViewport((vp) => {
      const cx = (vp.xMin + vp.xMax) / 2;
      const cy = (vp.yMin + vp.yMax) / 2;
      const hw = ((vp.xMax - vp.xMin) / 2) * factor;
      const hh = ((vp.yMax - vp.yMin) / 2) * factor;
      return { xMin: cx - hw, xMax: cx + hw, yMin: cy - hh, yMax: cy + hh };
    });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 1) {
      dragRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, vp: viewport };
    } else if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      pinchRef.current = { dist, vp: viewport };
      dragRef.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (e.touches.length === 1 && dragRef.current) {
      const dxPx = e.touches[0].clientX - dragRef.current.x;
      const dyPx = e.touches[0].clientY - dragRef.current.y;
      const { vp } = dragRef.current;
      const dxVal = (dxPx / rect.width) * (vp.xMax - vp.xMin);
      const dyVal = (dyPx / rect.height) * (vp.yMax - vp.yMin);
      setViewport({
        xMin: vp.xMin - dxVal,
        xMax: vp.xMax - dxVal,
        yMin: vp.yMin + dyVal,
        yMax: vp.yMax + dyVal,
      });
    } else if (e.touches.length === 2 && pinchRef.current) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      if (dist > 10) {
        const scale = pinchRef.current.dist / dist;
        const { vp } = pinchRef.current;
        const cx = (vp.xMin + vp.xMax) / 2;
        const cy = (vp.yMin + vp.yMax) / 2;
        const hw = ((vp.xMax - vp.xMin) / 2) * scale;
        const hh = ((vp.yMax - vp.yMin) / 2) * scale;
        setViewport({ xMin: cx - hw, xMax: cx + hw, yMin: cy - hh, yMax: cy + hh });
      }
    }
  };

  const handleCanvasPointer = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = viewport.xMin + ((e.clientX - rect.left) / rect.width) * (viewport.xMax - viewport.xMin);
    setTraceX(x);
  };

  const traceFy = traceX !== null ? safeEvalF(traceX) : NaN;
  const traceGy = traceX !== null && hasGx ? safeEvalG(traceX) : NaN;

  return (
    <div className="extra-panel graph-panel">
      <div className="panel-header">
        <div>
          <div className="panel-title">2D Function Grapher</div>
          <div className="panel-sub">
            {hasFx ? `f(X) = ${slotToText(fxSlot)}` : 'No f(X) set yet'}
            {hasGx && gxSlot ? `  |  g(X) = ${slotToText(gxSlot)}` : ''}
          </div>
        </div>
        <div className="panel-header-actions">
          {onEditFx && (
            <button type="button" className="pill-btn" onClick={onEditFx}>
              Edit f(X)
            </button>
          )}
          <button type="button" className="pill-btn pill-close" onClick={onClose}>
            Done
          </button>
        </div>
      </div>

      <div className="graph-canvas-wrap">
        <canvas
          ref={canvasRef}
          className="graph-canvas"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onClick={handleCanvasPointer}
        />
        <div className="graph-controls">
          <button type="button" onClick={() => zoomBy(0.75)} aria-label="Zoom in">+</button>
          <button type="button" onClick={() => zoomBy(1.35)} aria-label="Zoom out">−</button>
          <button
            type="button"
            onClick={() => {
              setViewport({ xMin: -10, xMax: 10, yMin: -8, yMax: 8 });
              setTraceX(null);
            }}
          >
            Reset
          </button>
          <button
            type="button"
            className={showFeatures ? 'active' : ''}
            onClick={() => setShowFeatures((s) => !s)}
          >
            Pts
          </button>
        </div>
      </div>

      <div className="graph-footer">
        <div className="graph-trace-bar">
          {traceX !== null ? (
            <span>
              Trace: <b>X</b>={traceX.toFixed(4)} &nbsp; <b>f(X)</b>=
              {Number.isFinite(traceFy) ? traceFy.toFixed(5) : 'undef'}
              {hasGx && (
                <>
                  &nbsp; <b>g(X)</b>={Number.isFinite(traceGy) ? traceGy.toFixed(5) : 'undef'}
                </>
              )}
            </span>
          ) : (
            <span>Drag to pan · Pinch or +/− to zoom · Tap curve to trace</span>
          )}
        </div>
        {showFeatures && keyPoints.length > 0 && (
          <div className="graph-keypoints">
            {keyPoints.slice(0, 6).map((kp, i) => (
              <button
                key={i}
                type="button"
                className={`kp-chip kp-${kp.kind}`}
                onClick={() => setTraceX(kp.x)}
              >
                {kp.label} ({kp.x.toFixed(3)}, {kp.y.toFixed(3)})
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
