import { useState } from 'react';
import type { Engine } from '../game/sim/engine';
import type { Tool, UISnapshot } from '../game/types';
import { fmtMoney } from '../game/util';
import { MIN_ZOOM, MAX_ZOOM } from '../game/render/camera';

/** Progressive objectives card (bottom-left). */
export function ObjectivesPanel({ snap }: { snap: UISnapshot }) {
  const [open, setOpen] = useState(true);
  const done = snap.objectives.filter((o) => o.done).length;
  const next = snap.objectives.filter((o) => !o.done).slice(0, 3);
  if (!snap.objectives.length || done === snap.objectives.length) return null;
  return (
    <div className="objectives">
      <button className="objectives-head" onClick={() => setOpen(!open)}>
        <span>🎯 Objectives</span>
        <span className="dim">
          {done}/{snap.objectives.length} {open ? '▾' : '▸'}
        </span>
      </button>
      {open && (
        <div className="objectives-list">
          {next.map((o, i) => (
            <div key={o.id} className={i === 0 ? 'objective first' : 'objective'}>
              <b>{o.title}</b>
              {i === 0 && <small>{o.desc}</small>}
              <small className="reward">Reward {fmtMoney(o.reward)}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const HINTS: Record<Tool, string> = {
  select: 'Drag to pan · scroll to zoom · click a route, stop or station to inspect it',
  busRoute: 'Click along streets to place bus stops · right-click undoes · Esc cancels',
  tramRoute: 'Click along main roads to lay tram stops and track · right-click undoes',
  tubeLine: 'Click to place stations — click existing stations to create interchanges',
  boatRoute: 'Click the blue piers along the Thames to call at them',
  delete: 'Click one of your routes (or an unused stop) to demolish it',
};

/** One-line contextual help for the active tool. */
export function HintBar({ snap }: { snap: UISnapshot }) {
  return <div className="hintbar">{HINTS[snap.tool]}</div>;
}

/** Zoom in / out / fit controls (bottom-right). */
export function ZoomControls({ engine }: { engine: Engine }) {
  const zoomBy = (f: number) => {
    const cam = engine.camera;
    cam.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * f));
  };
  const reset = () => {
    engine.camera.x = 0;
    engine.camera.y = 300;
    engine.camera.zoom = 0.09;
  };
  return (
    <div className="zoomctl">
      <button onClick={() => zoomBy(1.45)} title="Zoom in">
        +
      </button>
      <button onClick={() => zoomBy(1 / 1.45)} title="Zoom out">
        −
      </button>
      <button onClick={reset} title="Fit whole map">
        ⌂
      </button>
    </div>
  );
}
