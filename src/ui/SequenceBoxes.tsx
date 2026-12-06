// Animation ▸ Show play order on arrows: an F box (the request step) on every animated arrow, and a B box (the response
// step) on round trips. Typing in a box sets the step through the same commit as the Inspector's Play order fields, so
// undo, making room and the messages are the same. An overlay for editing only: nothing here is saved or exported.
import { useEffect, useRef, useState } from 'react';
import type { Point } from '../model/types';
import { keyText } from '../model/playlist';
import { resolveConnectorAnim } from '../engine/animation';
import { connectorPath, pointAt } from '../engine/connectors';
import { makeLookup } from '../engine/render';
import { isLifeline } from '../editor/hitTest';
import { SEQ_BOX_MIN_ZOOM, setArrowStep } from '../store/commands';
import { useDoc } from '../store/docStore';
import { useUI } from '../store/uiStore';

/** One step box. It commits on Enter or when it loses focus; Escape puts the stored step back. */
function StepBox({ id, ref_, leg, value, locked }: { id: string; ref_: string; leg: 'f' | 'b'; value: string; locked: boolean }) {
  const [text, setText] = useState(value);
  const cancel = useRef(false);
  useEffect(() => setText(value), [value]); // the document changed elsewhere (undo, the Inspector, typing in another box)
  const name = leg === 'f' ? 'Request' : 'Response';
  return (
    <label className="seq-pill-field" title={`${name} step`}>
      <span>{leg === 'f' ? 'F' : 'B'}</span>
      <input
        aria-label={`${name} step of ${ref_}`}
        value={text}
        placeholder={leg === 'f' ? 'out' : 'none'}
        disabled={locked}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // typing here never runs a shortcut
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { cancel.current = true; e.currentTarget.blur(); }
        }}
        onBlur={() => {
          if (cancel.current) { cancel.current = false; setText(value); return; }
          if (text.trim() === value.trim()) return;
          if (!setArrowStep(id, leg, text)) setText(value); // refused (a message says why): show the stored step again
        }}
      />
    </label>
  );
}

/** Screen size (px) of one pill: a request box, or request and response. Used to keep pills from covering each other. */
const pillSize = (roundTrip: boolean) => ({ w: roundTrip ? 170 : 92, h: 30 });
/** Where along an arrow to try a pill, nearest the middle first. */
const SLOTS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82];
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 4 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 4;

export function SequenceBoxes() {
  const [front, setFront] = useState<string | null>(null); // the pill last clicked: drawn on top of the others
  const on = useUI((s) => s.seqBoxes);
  const view = useUI((s) => s.view);
  const presentation = useUI((s) => s.presentation);
  const draft = useUI((s) => s.draft);
  const playOrderMode = useUI((s) => s.playOrderMode);
  const doc = useDoc((s) => s.doc);
  if (!on || presentation || draft || playOrderMode || view.zoom < SEQ_BOX_MIN_ZOOM) return null; // too small to read when zoomed out
  const z = view.zoom;
  const toScreen = (p: Point): Point => ({ x: (p.x - view.x) * z, y: (p.y - view.y) * z });
  const placed: { x: number; y: number; w: number; h: number; id: string }[] = [];
  const pills: { id: string; node: JSX.Element }[] = [];
  for (const c of doc.elements) {
    if (c.type !== 'connector' || c.bar) continue;
    const lifeline: boolean = isLifeline(c); // (a plain boolean, so the arrow's type isn't narrowed away)
    if (lifeline) continue;
    const r = resolveConnectorAnim(doc.animation, c);
    if (r.mode === 'none' && !c.seq) continue; // a still arrow outside the order has nothing to show
    const arrow = c; // (a connector)
    const roundTrip = r.direction === 'roundTrip' || !!arrow.seq?.b;
    // on the arrow's line, at the first spot along it that no other pill covers; if every spot is taken, stack below
    const path = connectorPath(arrow, makeLookup(doc, null));
    const size = pillSize(roundTrip);
    const spots = SLOTS.map((f) => toScreen(pointAt(path, path.length * f).pt));
    let spot = spots.find((q) => !placed.some((b) => overlaps({ x: q.x, y: q.y, ...size }, b)));
    if (!spot) {
      spot = { ...spots[0] };
      for (let k = 1; k < 40 && placed.some((b) => overlaps({ x: spot!.x, y: spot!.y, ...size }, b)); k++) spot = { x: spots[0].x, y: spots[0].y + k * (size.h + 6) };
    }
    const p = spot;
    placed.push({ x: p.x, y: p.y, ...size, id: arrow.id });
    const name = arrow.ref ?? arrow.id;
    pills.push({
      id: arrow.id,
      node: (
        <div key={arrow.id} className="seq-pill no-canvas" style={{ left: p.x, top: p.y }}
          onPointerDownCapture={() => setFront(arrow.id)} onPointerDown={(e) => e.stopPropagation()}>
          <StepBox id={arrow.id} ref_={name} leg="f" value={arrow.seq?.f ? keyText(arrow.seq.f) : ''} locked={!!arrow.locked} />
          {roundTrip && <StepBox id={arrow.id} ref_={name} leg="b" value={arrow.seq?.b ? keyText(arrow.seq.b) : ''} locked={!!arrow.locked} />}
        </div>
      ),
    });
  }
  // the pill last clicked is drawn last, so it sits on top of any it overlaps
  const ordered = pills.filter((x) => x.id !== front).concat(pills.filter((x) => x.id === front));
  return <div className="seq-pills">{ordered.map((x) => x.node)}</div>;
}
