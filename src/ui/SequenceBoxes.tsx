// Animation ▸ Show play order on arrows: an F box (the request step) on every animated arrow, and a B box (the response
// step) on round trips. Typing in a box sets the step through the same commit as the Inspector's Play order fields, so
// undo, making room and the messages are the same. An overlay for editing only: nothing here is saved or exported.
import { useEffect, useRef, useState } from 'react';
import type { ConnectorElement, Point } from '../model/types';
import { keyText } from '../model/playlist';
import { resolveConnectorAnim } from '../engine/animation';
import { connectorPath, pointAt } from '../engine/connectors';
import { makeLookup } from '../engine/render';
import { isLifeline } from '../editor/hitTest';
import { SEQ_BOX_MIN_ZOOM, centerOn, setArrowStep } from '../store/commands';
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
        inputMode="decimal"
        onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))} // numbers and a period only (1, 1.10)
        onKeyDown={(e) => {
          e.stopPropagation(); // typing here never runs a shortcut
          // a play order is digits and periods: any other printable key is not typed (N and P are caught before this, to step)
          if (e.key.length === 1 && !/[0-9.]/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) e.preventDefault();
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
/** Order of request steps: [1] before [1, 10] before [2]. Shorter prefixes come first. */
const compareSteps = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === undefined) return -1;
    if (b[i] === undefined) return 1;
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
};
/** Where along an arrow to try a pill, nearest the middle first. */
const SLOTS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82];
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 4 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 4;

export function SequenceBoxes() {
  const [front, setFront] = useState<string | null>(null); // the pill last clicked: drawn on top, and the focused one (halo)
  const on = useUI((s) => s.seqBoxes);
  const view = useUI((s) => s.view);
  const presentation = useUI((s) => s.presentation);
  const draft = useUI((s) => s.draft);
  const playOrderMode = useUI((s) => s.playOrderMode);
  const doc = useDoc((s) => s.doc);
  const active = on && !presentation && !draft && !playOrderMode;

  // focusing a pill also selects its arrow, so the Inspector shows it (only with the Select tool: a drawing tool keeps its own selection)
  const focusPill = (id: string) => {
    setFront(id);
    const u = useUI.getState();
    if (u.tool === 'select') u.select([id]);
  };

  // a click outside the pills clears the focused one
  useEffect(() => {
    if (!front) return;
    const down = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest?.('.seq-pill')) setFront(null); };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [front]);

  // N / P move the focus to the next / previous numbered pill; Escape clears it. Runs before the shortcuts, so P is not the Pen tool here.
  useEffect(() => {
    if (!active || !front) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inBox = !!t?.closest?.('.seq-pill');
      const typing = !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) && !inBox;
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return; // in another field, keys are for typing
      if (e.key === 'Escape') { if (inBox) t!.blur(); setFront(null); return; }
      const k = e.key.toLowerCase();
      if (k !== 'n' && k !== 'p') return;
      if (inBox) t!.blur(); // N and P step from a box too, they never type into it
      const numbered = doc.elements
        .filter((c): c is ConnectorElement => c.type === 'connector' && !c.bar && !!c.seq?.f?.length && !isLifeline(c))
        .sort((a, b) => compareSteps(a.seq!.f!, b.seq!.f!));
      if (!numbered.length) return;
      e.preventDefault(); e.stopPropagation();
      const i = numbered.findIndex((c) => c.id === front);
      const next = k === 'n'
        ? (i < 0 ? numbered[0] : numbered[Math.min(i + 1, numbered.length - 1)])
        : (i < 0 ? numbered[numbered.length - 1] : numbered[Math.max(i - 1, 0)]);
      if (next.id === front) return; // at the end of the order
      focusPill(next.id);
      const path = connectorPath(next, makeLookup(doc, null));
      centerOn(pointAt(path, path.length * 0.5).pt); // the pill in focus goes to the middle of the canvas
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active, front, doc]);
  if (!active || view.zoom < SEQ_BOX_MIN_ZOOM) return null; // too small to read when zoomed out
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
        <div key={arrow.id} className={`seq-pill no-canvas${front === arrow.id ? ' focused' : ''}`} style={{ left: p.x, top: p.y }}
          onPointerDownCapture={() => focusPill(arrow.id)} onPointerDown={(e) => e.stopPropagation()}>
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
