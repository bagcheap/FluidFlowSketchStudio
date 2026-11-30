// The live editing surface: a <canvas> showing renderDocumentAtTime() every frame,
// plus an SVG overlay for (static, non-animated) selection handles, guides and previews.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { BoxElement, ConnectorElement, DiagramElement, Endpoint, FlowDocument, Point, ShapeKind, ToolStyle } from '../model/types';
import { isCycleKey } from '../ui/modifiers';
import { colorLabel } from '../ui/colorNames';
import { cycleFill, makeConnector, makeShape, makeText, newSeed, seqStyleKey, SHAPE_DEFAULT_SIZE, styleKey, uid } from '../model/defaults';
import { deleteElements, getElement, mapElements, useDoc } from '../store/docStore';
import { useUI } from '../store/uiStore';
import { renderDocumentAtTime, makeLookup, boxCorners, elementBounds, hasCamera, MIN_LABEL_W } from '../engine/render';
import { drawFrame } from '../engine/canvasRenderer';
import { imageMap, onImageLoaded } from '../engine/images';
import { connectorPath, isHorizontal, labelPlacement, moveElbowSegment, pointAt, tidyElbow } from '../engine/connectors';
import { orderNote, playStepLabels } from '../store/sequence';
import { routeArrowsAround, spreadEnds } from '../layout/routeArrows';
import { STILL } from '../engine/animation';
import { toLocal, toWorld } from '../engine/connectors';
import { boxAt, connectorLabelBox, hitTest, isLifeline, lifelineAt, nearestPort, portAnchors, portPositions } from './hitTest';
import { SequenceBoxes } from '../ui/SequenceBoxes';
import { addConnectedCopy, canQuickConnect, handleLocal, QUICK_SHAPES, SIDES, type Side } from '../store/quickConnect';
import { activeLevel, addBar, addFrameBehind, addParticipant, addSelfMessage, asMessage, columnAt, extendLifelines, makeBar, makeFrame, messageEnd, MIN_BAR, nextBarLevel, onLifeline } from '../store/sequence';
import { ShapeIcon } from '../ui/ShapeIcon';
import { SHAPE_LABELS } from '../engine/shapes';
import { Copy } from 'lucide-react';
import { liveCameraView, visibleArea } from '../store/commands';
import { afterDelete, applyStyle, clearAllPlayOrder, setAnimation, cloneElements, endPlayOrder, playOrderClick, dropSvgIcons, expandGroups, fitShapeToText, fitTextHeight, importIconLibraryFiles, insertIcon, insertImage, quickConnect, stage, styleOf, zoomAt } from '../store/commands';
import { ICON_DRAG_TYPE } from '../ui/IconsPanel';
import { TextEditor } from './TextEditor';
import { placeSizeMarks, sizeSnap, spacingSnap, type GapMark } from './spacing';
import { FindBar } from '../ui/FindBar';
import { ReviewPanel } from '../ui/ReviewPanel';
import { AgentPanel } from '../ui/AgentPanel';
import type { PageDiff } from '../ai/diff';
import { findMatches } from '../store/find';
import { updateMembership, withMembers } from '../store/containers';

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
const HANDLES: [Handle, number, number][] = [['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5]];

/**
 * Elbow arrows with a set route (waypoints) attached to the shapes being moved or resized, but not moving with them:
 * they drop their waypoints while the shapes move and are routed round the shapes again on release, instead of
 * bending back to waypoints that no longer fit.
 */
function attachedElbows(d: FlowDocument, moving: Iterable<string>): string[] {
  const set = new Set(moving);
  return d.elements.filter((c) => c.type === 'connector' && c.routing === 'elbow' && c.bends.length > 0 && !set.has(c.id)
    && ((!!c.start.elementId && set.has(c.start.elementId)) || (!!c.end.elementId && set.has(c.end.elementId)))).map((c) => c.id);
}
/** Spread the arrows meeting the shapes at either end of this arrow, so they don't share one point. */
function spreadAround(d: FlowDocument, connectorId: string): FlowDocument {
  const c = getElement(d, connectorId);
  return c?.type === 'connector' ? spreadEnds(d, [c.start.elementId, c.end.elementId]) : d;
}
const clearBends = (d: FlowDocument, ids: string[]): FlowDocument =>
  ids.length ? mapElements(d, ids, (c) => ({ ...(c as ConnectorElement), bends: [] })) : d;

type Interaction =
  | { k: 'pan'; sx: number; sy: number; vx: number; vy: number }
  | { k: 'create'; id: string; start: Point; moved: boolean; onExisting: boolean; cycled?: { key: string; ts: ToolStyle } } // cycled: Cmd-drawn, fill moved to the next colour
  | { k: 'connect'; id: string; start: Point; moved: boolean }
  | { k: 'move'; ids: string[]; top: string[]; start: Point; orig: FlowDocument; moved: boolean; dupDone: boolean; shiftToggle?: string[]; reroute: string[] } // ids = top + everything inside moved containers; shiftToggle: a Shift-click without a drag deselects these
  | { k: 'resize'; id: string; handle: Handle; orig: BoxElement; reroute: string[] }
  | { k: 'resizeMulti'; ids: string[]; handle: Handle; box: { x: number; y: number; w: number; h: number }; orig: FlowDocument; reroute: string[] }
  | { k: 'rotate'; id: string; orig: BoxElement; startAngle: number }
  | { k: 'marquee'; start: Point; cur: Point; additive: string[] }
  | { k: 'endpoint'; id: string; which: 'start' | 'end'; moved?: boolean }
  | { k: 'bend'; id: string; index: number }
  | { k: 'label'; id: string; start: Point; center: Point; orig: FlowDocument; moved: boolean } // dragging an arrow's label
  | { k: 'labelWidth'; id: string; cx: number; side: number } // a label's side handle: its width (symmetric about its centre)
  | { k: 'segment'; id: string; control: Point[]; index: number; horiz: boolean; moved: boolean } // sliding a segment of an elbow arrow
  | { k: 'freehand'; id: string; pts: Point[] }
  | { k: 'erase'; ids: Set<string>; base: FlowDocument }
  | { k: 'quick'; src: string; side: Side; start: Point; connId: string | null } // dragging from a quick-connect handle
  | { k: 'seqmsg'; id: string; from: string; y: number; start: Point; moved: boolean } // Sequence ▸ Message / Reply: lifeline to lifeline, level
  | { k: 'seqframe'; id: string; start: Point; moved: boolean } // Sequence ▸ Frame: drag out a loop/alt frame
  | { k: 'seqbar'; id: string; box: string; y0: number; level: number; moved: boolean }; // Sequence ▸ Activation: drag along a lifeline

/** Distance (screen px) of the quick-connect handles from a shape's sides. */
const QC_OFF = 40;

interface Overlay {
  marquee?: { x: number; y: number; w: number; h: number };
  guides?: { x1: number; y1: number; x2: number; y2: number }[];
  spacing?: GapMark[]; // equal-spacing guides: gaps that are equal while dragging
  target?: string | null;
  port?: Point | null;
  hover?: string | null; // shape under the pointer (Select tool): shows its quick-connect handles
  arrow?: string | null; // arrow under the pointer (Select tool): its place in the play order, beside it
}

const isEditable = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export function Canvas() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const doc = useDoc((s) => s.doc);
  const selection = useUI((s) => s.selection);
  const view = useUI((s) => s.view);
  const editingId = useUI((s) => s.editingId);
  const playOrderMode = useUI((s) => s.playOrderMode);
  const seqBoxes = useUI((s) => s.seqBoxes);
  const presentation = useUI((s) => s.presentation);
  const playing = useUI((s) => s.playing);
  const find = useUI((s) => s.find);
  // camera moves: while playing, the camera decides what the canvas shows, so the editing overlay is hidden
  const cameraLive = playing && hasCamera(doc);
  const [size, setSize] = useState({ w: 1200, h: 800 });
  const [overlay, setOverlay] = useState<Overlay>({});
  const [spaceDown, setSpaceDown] = useState(false);
  const inter = useRef<Interaction | null>(null);
  // quick-connect picker: opens after resting on a handle; offers a copy, recent shapes and basic shapes
  const [qcPop, setQcPop] = useState<{ id: string; side: Side } | null>(null);
  const qcTimer = useRef<{ key: string; t: number } | null>(null);
  const clearQcTimer = () => { if (qcTimer.current) { clearTimeout(qcTimer.current.t); qcTimer.current = null; } };
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ d: number; zoom: number; cx: number; cy: number } | null>(null);
  const redraw = useRef(true);
  // a text element created by clicking, until its first edit finishes (so create + type is one undo step)
  const newText = useRef<{ id: string; after: FlowDocument } | null>(null);

  // ---- resize --------------------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      stage.w = r.width; stage.h = r.height;
      setSize({ w: r.width, h: r.height });
      redraw.current = true;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---- render loop ------------------------------------------------------------
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastKey = '';
    let lastDraft: unknown = null;
    const off = onImageLoaded(() => { redraw.current = true; });
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const u = useUI.getState();
      const d = useDoc.getState();
      const a = d.doc.animation;
      if (u.playing) {
        let t = u.time + dt * a.playbackSpeed;
        if (t >= a.duration) {
          if (a.loop) t %= a.duration; else { t = a.duration; u.setPlaying(false); }
        }
        u.setTime(t);
      }
      const it = inter.current;
      const susp = u.prefs.suspendWhileDragging && it && (it.k === 'move' || it.k === 'resize' || it.k === 'rotate' || it.k === 'resizeMulti')
        ? new Set(it.k === 'move' || it.k === 'resizeMulti' ? it.ids : [it.id]) : undefined;
      const draft = u.draft;
      const shown = draft && !draft.original ? draft.doc : d.doc; // an AI draft is shown instead of the document while it is reviewed
      const cam = liveCameraView(shown, u.time);
      const view = cam ?? u.view;
      if (draft !== lastDraft) { lastDraft = draft; redraw.current = true; }
      const key = `${d.revision}|${u.time.toFixed(4)}|${view.x},${view.y},${view.zoom}|${stage.w}x${stage.h}|${u.editingId}|${susp ? [...susp].join() : ''}`;
      if (key === lastKey && !redraw.current) return;
      lastKey = key; redraw.current = false;
      const c = canvasRef.current;
      if (!c) return;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      const W = Math.round(stage.w * dpr), H = Math.round(stage.h * dpr);
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const ctx = c.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = shown.canvas.background;
      ctx.fillRect(0, 0, W, H);
      if (!u.presentation) drawGrid(ctx, shown, view, dpr);
      const frame = renderDocumentAtTime(shown, u.time, {
        flags: { suspended: susp },
        hide: u.editingId ? new Set([u.editingId]) : undefined,
        cull: { x: view.x, y: view.y, w: stage.w / view.zoom, h: stage.h / view.zoom },
      });
      // a step caption stays in the part of the canvas not under the toolbar and Inspector
      const va = visibleArea();
      drawFrame(ctx, frame, { images: imageMap(shown.assets), originX: view.x, originY: view.y, scale: view.zoom * dpr, captionArea: { x: 0, y: va.top * dpr, w: va.w * dpr, h: va.h * dpr } });
      if (draft && !draft.original) drawDraftMarks(ctx, draft, view, dpr);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); off(); };
  }, []);

  // ---- coordinate helpers --------------------------------------------------------
  const toWorldPt = useCallback((e: { clientX: number; clientY: number }): Point => {
    const r = wrapRef.current!.getBoundingClientRect();
    const v = useUI.getState().view;
    return { x: v.x + (e.clientX - r.left) / v.zoom, y: v.y + (e.clientY - r.top) / v.zoom };
  }, []);
  const toScreen = (p: Point) => ({ x: (p.x - view.x) * view.zoom, y: (p.y - view.y) * view.zoom });

  // ---- handle geometry (static) --------------------------------------------------
  const selEls = selection.map((id) => getElement(doc, id)).filter(Boolean) as DiagramElement[];
  const single = selEls.length === 1 ? selEls[0] : null;
  const singleBox = single && single.type !== 'connector' ? single : null;
  const singleConn = single && single.type === 'connector' ? single : null;
  const multiBox = (() => {
    if (selEls.length < 2) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const e of selEls) {
      const pts = e.type === 'connector' ? connectorPath(e, makeLookup(doc, null)).control : boxCorners(e);
      for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  })();

  // quick-connect handles: on the selected shape and on the shape under the pointer (Select tool only)
  const quickEls = (() => {
    if (presentation || editingId || useUI.getState().tool !== 'select') return [];
    const hov = overlay.hover ? getElement(doc, overlay.hover) : null;
    const out: BoxElement[] = [];
    if (canQuickConnect(singleBox)) out.push(singleBox);
    if (canQuickConnect(hov) && hov.id !== singleBox?.id) out.push(hov);
    return out;
  })();
  const quickHandles = (el: BoxElement) => SIDES.map((side) => ({ side, p: toWorld(el, STILL, handleLocal(el, side, QC_OFF / view.zoom)) }));

  /** A selected arrow's label box and its two side handles (width), or null when it has no label or is being edited. */
  function labelHandles(c: ConnectorElement): { box: { x: number; y: number; w: number; h: number }; handles: [number, Point][] } | null {
    if (!c.text || editingId === c.id) return null;
    const box = connectorLabelBox(doc, c);
    if (!box) return null;
    const cy = box.y + box.h / 2;
    return { box, handles: [[-1, { x: box.x, y: cy }], [1, { x: box.x + box.w, y: cy }]] };
  }

  /** The draggable segments of an elbow route (long enough to grab), with their middles. */
  function elbowSegments(control: Point[]): { k: number; mid: Point; horiz: boolean; len: number }[] {
    const out: { k: number; mid: Point; horiz: boolean; len: number }[] = [];
    for (let k = 0; k < control.length - 1; k++) {
      const a = control[k], b = control[k + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len * view.zoom >= 18) out.push({ k, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, horiz: isHorizontal(a, b), len });
    }
    return out;
  }

  function handleAt(p: Point): { kind: 'resize' | 'rotate' | 'endpoint' | 'bend' | 'addBend' | 'multi' | 'quick' | 'labelWidth' | 'segment'; horiz?: boolean; handle?: Handle; which?: 'start' | 'end'; index?: number; side?: Side; id?: string } | null {
    const r = 9 / view.zoom;
    const near = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y) < r;
    if (singleBox && !singleBox.locked) {
      if (singleBox.type !== 'container' && near(toWorld(singleBox, STILL, { x: singleBox.w / 2, y: -26 / view.zoom }))) return { kind: 'rotate' }; // containers stay upright
      for (const [h, fx, fy] of HANDLES) {
        if (singleBox.type === 'text' && h !== 'e' && h !== 'w') continue; // a text box resizes by its width only
        if (near(toWorld(singleBox, STILL, { x: fx * singleBox.w, y: fy * singleBox.h }))) return { kind: 'resize', handle: h };
      }
    }
    for (const el of quickEls) for (const q of quickHandles(el)) if (near(q.p)) return { kind: 'quick', side: q.side, id: el.id };
    if (singleConn && !singleConn.locked) {
      const path = connectorPath(singleConn, makeLookup(doc, null));
      // ends and the label's side handles (index -1 = left, 1 = right) can overlap on a short arrow: take the nearest
      const lb = labelHandles(singleConn);
      const cands: [Point, NonNullable<ReturnType<typeof handleAt>>][] = [
        [path.pts[path.pts.length - 1], { kind: 'endpoint', which: 'end' }],
        [path.pts[0], { kind: 'endpoint', which: 'start' }],
        ...(lb ? lb.handles.map(([side, q]) => [q, { kind: 'labelWidth', index: side }] as [Point, NonNullable<ReturnType<typeof handleAt>>]) : []),
      ];
      let best: NonNullable<ReturnType<typeof handleAt>> | null = null, bd = r;
      for (const [q, h] of cands) { const dd = Math.hypot(q.x - p.x, q.y - p.y); if (dd < bd) { bd = dd; best = h; } }
      if (best) return best;
      if (singleConn.routing === 'elbow') {
        // elbow arrows: a handle in the middle of each segment slides it sideways (no free bend points)
        for (const sg of elbowSegments(path.control)) if (near(sg.mid)) return { kind: 'segment', index: sg.k, horiz: sg.horiz };
        return null;
      }
      for (let i = 0; i < singleConn.bends.length; i++) if (near(singleConn.bends[i])) return { kind: 'bend', index: i };
      const ctrl = [path.pts[0], ...singleConn.bends, path.pts[path.pts.length - 1]];
      for (let i = 0; i < ctrl.length - 1; i++) {
        const m = { x: (ctrl[i].x + ctrl[i + 1].x) / 2, y: (ctrl[i].y + ctrl[i + 1].y) / 2 };
        if (near(m)) return { kind: 'addBend', index: i };
      }
    }
    if (multiBox && !selEls.some((e) => e.locked)) {
      for (const [h, fx, fy] of HANDLES) {
        if (h.length !== 2) continue;
        if (near({ x: multiBox.x + fx * multiBox.w, y: multiBox.y + fy * multiBox.h })) return { kind: 'multi', handle: h };
      }
    }
    return null;
  }

  // ---- pointer handlers ------------------------------------------------------------
  const onPointerDown = (e: React.PointerEvent) => {
    if (isEditable(e.target) || (e.target as HTMLElement).closest('.no-canvas')) return;
    clearQcTimer();
    if (qcPop) setQcPop(null);
    const u = useUI.getState();
    // the camera is showing a step, not the editor's view: a click pauses, back to the view you were editing in
    if (!u.presentation && u.playing && hasCamera(useDoc.getState().doc)) { u.setPlaying(false); return; }
    if (u.editingId) { (document.activeElement as HTMLElement)?.blur?.(); }
    wrapRef.current!.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // pinch-zoom: abandon whatever single-pointer gesture started
      if (inter.current && inter.current.k !== 'pan') useDoc.getState().cancel();
      inter.current = null;
      const [a, b] = [...pointers.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: u.view.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
      return;
    }
    const p = toWorldPt(e);
    const D = useDoc.getState();
    const d = D.doc;
    if (u.presentation) return;
    if (e.button === 1 || spaceDown || u.tool === 'hand') {
      inter.current = { k: 'pan', sx: e.clientX, sy: e.clientY, vx: u.view.x, vy: u.view.y };
      return;
    }
    if (u.draft) return; // an AI draft is shown: look (and pan), don't edit
    if (e.button !== 0) return;
    // "Set play order": a click on an arrow numbers it (Shift: same step as the last one); nothing else happens
    if (u.playOrderMode) {
      const hit = hitTest(d, p, u.view.zoom, (x) => x.type === 'connector' && !x.bar && !isLifeline(x));
      if (hit) playOrderClick(hit.id, e.shiftKey);
      return;
    }

    switch (u.tool) {
      case 'select': {
        const h = handleAt(p);
        if (h?.kind === 'quick') {
          D.begin();
          inter.current = { k: 'quick', src: h.id!, side: h.side!, start: p, connId: null };
          setOverlay((o) => ({ ...o, hover: null }));
          return;
        }
        if (h) {
          D.begin();
          if (h.kind === 'rotate' && singleBox) {
            const c = { x: singleBox.x + singleBox.w / 2, y: singleBox.y + singleBox.h / 2 };
            inter.current = { k: 'rotate', id: singleBox.id, orig: singleBox, startAngle: Math.atan2(p.y - c.y, p.x - c.x) };
          } else if (h.kind === 'resize' && singleBox) inter.current = { k: 'resize', id: singleBox.id, handle: h.handle!, orig: singleBox, reroute: attachedElbows(d, withMembers(d, [singleBox.id])) };
          else if (h.kind === 'multi' && multiBox) inter.current = { k: 'resizeMulti', ids: selection, handle: h.handle!, box: multiBox, orig: d, reroute: attachedElbows(d, selection) };
          else if (h.kind === 'endpoint' && singleConn) inter.current = { k: 'endpoint', id: singleConn.id, which: h.which! };
          else if (h.kind === 'bend' && singleConn) inter.current = { k: 'bend', id: singleConn.id, index: h.index! };
          else if (h.kind === 'segment' && singleConn) {
            inter.current = { k: 'segment', id: singleConn.id, control: connectorPath(singleConn, makeLookup(d, null)).control, index: h.index!, horiz: !!h.horiz, moved: false };
          }
          else if (h.kind === 'labelWidth' && singleConn) {
            const lb = connectorLabelBox(d, singleConn)!;
            inter.current = { k: 'labelWidth', id: singleConn.id, cx: lb.x + lb.w / 2, side: h.index! };
          }
          else if (h.kind === 'addBend' && singleConn) {
            D.live((dd) => mapElements(dd, [singleConn.id], (c) => { const cc = c as ConnectorElement; const b = [...cc.bends]; b.splice(h.index!, 0, p); return { ...cc, bends: b }; }));
            inter.current = { k: 'bend', id: singleConn.id, index: h.index! };
          }
          return;
        }
        const hit = hitTest(d, p, u.view.zoom);
        // pressing on an arrow's label drags just the label (Visio-style); the arrow stays where it is
        if (hit?.type === 'connector' && !hit.locked && !e.shiftKey && !e.altKey && !isCycleKey(e) && !(u.selection.length > 1 && u.selection.includes(hit.id)) && expandGroups(d, [hit.id]).length === 1) {
          const lb = connectorLabelBox(d, hit);
          if (lb && p.x >= lb.x && p.x <= lb.x + lb.w && p.y >= lb.y && p.y <= lb.y + lb.h) {
            u.select([hit.id]);
            D.begin();
            inter.current = { k: 'label', id: hit.id, start: p, center: { x: lb.x + lb.w / 2, y: lb.y + lb.h / 2 }, orig: d, moved: false };
            return;
          }
        }
        if (hit) {
          let ids = expandGroups(d, [hit.id]);
          // Shift: a click adds the shape to the selection (or, if it's already in it, takes it out on release);
          // a drag moves the selection, kept horizontal or vertical (Visio/PowerPoint)
          let shiftToggle: string[] | undefined;
          if (e.shiftKey) {
            const cur = new Set(u.selection);
            if (ids.every((id) => cur.has(id))) shiftToggle = ids;
            else { ids.forEach((id) => cur.add(id)); u.select([...cur]); }
            ids = useUI.getState().selection;
          } else if (!ids.every((id) => u.selection.includes(id))) u.select(ids);
          else ids = u.selection;
          if (ids.every((id) => getElement(d, id)?.locked)) return;
          D.begin();
          const top = useUI.getState().selection.filter((id) => !getElement(d, id)?.locked);
          const moving = withMembers(d, top);
          inter.current = { k: 'move', ids: moving, top, start: p, orig: d, moved: false, dupDone: false, shiftToggle, reroute: attachedElbows(d, moving) };
          return;
        }
        inter.current = { k: 'marquee', start: p, cur: p, additive: e.shiftKey ? u.selection : [] };
        if (!e.shiftKey) u.select([]);
        return;
      }
      case 'shape': {
        const existing = hitTest(d, p, u.view.zoom);
        const key = styleKey('shape', u.shapeKind);
        // Cmd (Ctrl on Windows/Linux) held: this shape gets the next fill colour, remembered once it is drawn
        const cycled = isCycleKey(e) ? { key, ts: cycleFill(u.toolStyle(key)) } : undefined;
        const ts = cycled?.ts ?? u.toolStyle(key);
        const el = makeShape(u.shapeKind, p.x, p.y, 1, 1, ts);
        D.begin();
        D.live((dd) => ({ ...dd, elements: [...dd.elements, el] }));
        inter.current = { k: 'create', id: el.id, start: p, moved: false, onExisting: !!existing, cycled };
        return;
      }
      case 'arrow':
      case 'line': {
        const ts = u.toolStyle(u.tool);
        const target = boxAt(d, p, u.view.zoom);
        const start: Endpoint = target ? attachEndpoint(target, p, null) : lifelineAt(d, p, u.view.zoom) ?? { x: p.x, y: p.y, elementId: null, anchor: null };
        const el = makeConnector(start, { x: p.x, y: p.y, elementId: null, anchor: null }, ts);
        D.begin();
        D.live((dd) => ({ ...dd, elements: [...dd.elements, el] }));
        inter.current = { k: 'connect', id: el.id, start: p, moved: false };
        return;
      }
      case 'seq': {
        const ts = u.toolStyle(seqStyleKey(u.seqKind));
        if (u.seqKind === 'participant' || u.seqKind === 'actor') {
          const r = addParticipant(d, p, u.seqKind === 'actor', ts, u.toolStyle('line'));
          D.commit(() => r.doc);
          afterCreate(r.id); // selected: type its name
          return;
        }
        if (u.seqKind === 'frame') {
          const f = makeFrame(p.x, p.y, 1, 1, ts);
          D.begin();
          D.live((dd) => addFrameBehind({ ...dd, elements: [...dd.elements, f] }, f));
          inter.current = { k: 'seqframe', id: f.id, start: p, moved: false };
          return;
        }
        const col = columnAt(d, p, u.view.zoom);
        if (!col) { u.setHint('Start on a lifeline (the dashed line under a participant). Add participants first if there are none.'); return; }
        if (u.seqKind === 'activation') {
          const level = nextBarLevel(d, col.box, p.y, p.y + MIN_BAR);
          const bar = makeBar(col.box, p.y, p.y + MIN_BAR, level, ts);
          D.begin();
          D.live((dd) => ({ ...dd, elements: [...dd.elements, bar] }));
          inter.current = { k: 'seqbar', id: bar.id, box: col.box.id, y0: p.y, level, moved: false };
          return;
        }
        if (u.seqKind === 'self') {
          const r = addSelfMessage(d, col.box, p.y, ts);
          D.commit(() => r.doc);
          afterCreate(r.id);
          return;
        }
        // message or reply: a live arrow from this lifeline, kept level
        const c = asMessage(makeConnector(onLifeline(col.box, p.y), { x: p.x, y: p.y, elementId: null, anchor: null }, ts), col.box, col.box);
        D.begin();
        D.live((dd) => ({ ...dd, elements: [...dd.elements, { ...c, routing: 'straight', curvature: 0 }] }));
        inter.current = { k: 'seqmsg', id: c.id, from: col.box.id, y: p.y, start: p, moved: false };
        return;
      }
      case 'freehand':
      case 'highlighter': {
        const ts = u.toolStyle(u.tool);
        const id = uid();
        const el: DiagramElement = { id, type: 'freehand', x: p.x, y: p.y, w: 1, h: 1, rotation: 0, locked: false, groupIds: [], seed: newSeed(), style: { ...ts.style }, text: '', textStyle: { ...ts.textStyle }, points: [[0, 0]], highlighter: u.tool === 'highlighter', ...(ts.shapeAnim ? { anim: { ...ts.shapeAnim } } : {}) };
        D.begin();
        D.live((dd) => ({ ...dd, elements: [...dd.elements, el] }));
        inter.current = { k: 'freehand', id, pts: [p] };
        return;
      }
      case 'text': {
        const hit = hitTest(d, p, u.view.zoom, (x) => x.type === 'text' || x.type === 'shape');
        if (hit) { startTextEdit(hit.id); return; }
        createTextAt(p);
        return;
      }
      case 'image':
        void insertImage(undefined, p);
        return;
      case 'eraser': {
        D.begin();
        inter.current = { k: 'erase', ids: new Set(), base: D.doc };
        eraseAt(p);
        return;
      }
      case 'painter': {
        const hit = hitTest(d, p, u.view.zoom);
        if (!hit) return;
        if (!u.copiedStyle || e.altKey) { u.setCopiedStyle(styleOf(hit)); u.setHint('Style picked — click objects to apply it (Alt+click to pick again, Esc to finish)'); }
        else applyStyle(expandGroups(d, [hit.id]), u.copiedStyle);
        return;
      }
    }
  };

  function attachEndpoint(target: BoxElement, p: Point, other: Point | null): Endpoint {
    // snap to a port when close, otherwise "auto" (aims at the other end)
    const ports = portPositions(target);
    const anchors = portAnchors(target);
    const r = 14 / useUI.getState().view.zoom;
    const i = nearestPort(ports, p, r); // ports are closer together now (three a side): take the nearest
    if (i !== null) return { x: p.x, y: p.y, elementId: target.id, anchor: anchors[i] };
    void other;
    return { x: p.x, y: p.y, elementId: target.id, anchor: null };
  }

  function eraseAt(p: Point) {
    const it = inter.current;
    if (!it || it.k !== 'erase') return;
    const d = useDoc.getState().doc;
    const hit = hitTest(d, p, useUI.getState().view.zoom, (x) => !x.locked);
    if (hit && !it.ids.has(hit.id)) {
      const ids = expandGroups(d, [hit.id]);
      ids.forEach((id) => it.ids.add(id));
      useDoc.getState().live((dd) => deleteElements(dd, new Set(ids)));
    }
  }

  function createTextAt(p: Point) {
    const u = useUI.getState();
    const ts = u.toolStyle('text');
    const el = makeText(p.x, p.y - ts.textStyle.fontSize * 0.7, '', ts);
    useDoc.getState().commit((dd) => ({ ...dd, elements: [...dd.elements, el] }));
    newText.current = { id: el.id, after: useDoc.getState().doc };
    u.select([el.id]);
    u.setEditing(el.id);
  }

  function startTextEdit(id: string) {
    const d = useDoc.getState().doc;
    const el = getElement(d, id);
    if (!el || el.locked || el.type === 'image' || el.type === 'freehand') return;
    useUI.getState().select([id]);
    useUI.getState().setEditing(id);
  }

  // Right-click: select what is under the pointer (keeping a selection it belongs to), then show the menu.
  // Inside the text editor the browser's own menu stays (spelling suggestions).
  const onContextMenu = (e: React.MouseEvent) => {
    if (isEditable(e.target)) return;
    e.preventDefault();
    const u = useUI.getState();
    if (u.presentation || u.draft || (e.target as HTMLElement).closest('.no-canvas')) return;
    const d = useDoc.getState().doc;
    const hit = hitTest(d, toWorldPt(e), u.view.zoom);
    if (!hit) u.select([]);
    else if (!u.selection.includes(hit.id)) { u.setTool('select'); u.select(expandGroups(d, [hit.id])); }
    u.setContextMenu({ x: e.clientX, y: e.clientY });
  };

  // Pointer events always report detail=0, so double-clicks are handled here.
  const onDoubleClick = (e: React.MouseEvent) => {
    if (isEditable(e.target) || (e.target as HTMLElement).closest('.no-canvas')) return;
    const u = useUI.getState();
    if (u.presentation || u.playOrderMode || !['select', 'shape', 'text'].includes(u.tool)) return;
    const p = toWorldPt(e);
    const d = useDoc.getState().doc;
    // double-click a waypoint of a straight or curved arrow to remove it
    const h = u.tool === 'select' ? handleAt(p) : null;
    if (h?.kind === 'bend' && singleConn) {
      useDoc.getState().commit((dd) => mapElements(dd, [singleConn.id], (c) => { const cc = c as ConnectorElement; return { ...cc, bends: cc.bends.filter((_, i) => i !== h.index) }; }));
      return;
    }
    const hit = hitTest(d, p, u.view.zoom);
    if (hit) startTextEdit(hit.id);
    else if (u.tool === 'select') createTextAt(p);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const r = wrapRef.current!.getBoundingClientRect();
      const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
      const v = useUI.getState().view;
      zoomAt((pinch.current.zoom * dist) / pinch.current.d / v.zoom, cx, cy);
      const pcx = pinch.current.cx - r.left, pcy = pinch.current.cy - r.top;
      const v2 = useUI.getState().view;
      useUI.getState().setView({ x: v2.x - (cx - pcx) / v2.zoom, y: v2.y - (cy - pcy) / v2.zoom });
      pinch.current.cx = (a.x + b.x) / 2; pinch.current.cy = (a.y + b.y) / 2;
      return;
    }
    const it = inter.current;
    const p = toWorldPt(e);
    const u = useUI.getState();
    const D = useDoc.getState();
    if (!it) {
      if (u.draft) return; // no hover handles over an AI draft
      if ((e.target as HTMLElement).closest?.('.qc-pop')) return; // over the quick-connect picker
      // hover feedback for connector tools
      if (u.tool === 'arrow' || u.tool === 'line') {
        const t = boxAt(D.doc, p, u.view.zoom)?.id ?? lifelineAt(D.doc, p, u.view.zoom)?.elementId ?? null;
        if (t !== (overlay.target ?? null)) setOverlay((o) => ({ ...o, target: t }));
      } else if (overlay.target) setOverlay((o) => ({ ...o, target: null }));
      if (u.tool === 'select' && !u.editingId) {
        // keep the hovered shape while the pointer is near it, so its handles (just outside it) can be reached
        const cur = overlay.hover ? getElement(D.doc, overlay.hover) : null;
        const m = (QC_OFF + 14) / u.view.zoom;
        const keep = canQuickConnect(cur) && p.x > cur.x - m && p.x < cur.x + cur.w + m && p.y > cur.y - m && p.y < cur.y + cur.h + m
          && !hitTest(D.doc, p, u.view.zoom, (x) => x.id !== cur.id && canQuickConnect(x));
        const hov = keep ? cur!.id : (hitTest(D.doc, p, u.view.zoom, canQuickConnect)?.id ?? null);
        if (hov !== (overlay.hover ?? null)) setOverlay((o) => ({ ...o, hover: hov }));
        // the arrow under the pointer (where there is no shape): its place in the play order
        const arrowHere = hov ? null : (hitTest(D.doc, p, u.view.zoom, (x) => x.type === 'connector' && !x.bar && !isLifeline(x))?.id ?? null);
        if (arrowHere !== (overlay.arrow ?? null)) setOverlay((o) => ({ ...o, arrow: arrowHere }));
        // resting on a quick-connect handle opens the shape picker
        const h = handleAt(p);
        if (h?.kind === 'quick') {
          const key = h.id! + h.side!;
          if (qcTimer.current?.key !== key && !(qcPop && qcPop.id === h.id && qcPop.side === h.side)) {
            clearQcTimer();
            qcTimer.current = { key, t: window.setTimeout(() => { qcTimer.current = null; setQcPop({ id: h.id!, side: h.side! }); }, 350) };
          }
        } else {
          clearQcTimer();
          if (qcPop) {
            const el = getElement(D.doc, qcPop.id) as BoxElement | undefined;
            const hp = el && toWorld(el, STILL, handleLocal(el, qcPop.side, QC_OFF / u.view.zoom));
            if (!hp || Math.hypot(hp.x - p.x, hp.y - p.y) * u.view.zoom > 30) setQcPop(null);
          }
        }
      } else if (overlay.hover || overlay.arrow) setOverlay((o) => ({ ...o, hover: null, arrow: null }));
      updateCursor(p);
      return;
    }
    switch (it.k) {
      case 'pan': {
        const z = u.view.zoom;
        u.setView({ x: it.vx - (e.clientX - it.sx) / z, y: it.vy - (e.clientY - it.sy) / z });
        return;
      }
      case 'create': {
        const dx = p.x - it.start.x, dy = p.y - it.start.y;
        if (!it.moved && Math.hypot(dx, dy) * u.view.zoom < 4) return;
        it.moved = true;
        let w = Math.abs(dx), h = Math.abs(dy);
        if (e.shiftKey) { const m = Math.max(w, h); w = m; h = m; }
        // same size as a neighbour: a width or height close to another shape's snaps to it (not with Shift: square)
        let marks: GapMark[] | undefined;
        const created = getElement(D.doc, it.id);
        if (!e.shiftKey && u.prefs.smartGuides && created && created.type !== 'text' && created.type !== 'freehand') {
          const s = sizeSnap({ x: dx < 0 ? it.start.x - w : it.start.x, y: dy < 0 ? it.start.y - h : it.start.y, w, h }, sizePeers(D.doc, [it.id]), 6 / u.view.zoom, { w: true, h: true });
          if (s.w !== undefined) w = s.w;
          if (s.h !== undefined) h = s.h;
          marks = s.marks;
        }
        const x = dx < 0 ? it.start.x - w : it.start.x, y = dy < 0 ? it.start.y - h : it.start.y;
        if (marks?.length) marks = placeSizeMarks(marks, { x, y, w, h });
        setOverlay((o) => ({ ...o, spacing: marks?.length ? marks : undefined }));
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, x, y, w: Math.max(1, w), h: Math.max(1, h) })));
        return;
      }
      case 'connect': {
        if (!it.moved && Math.hypot(p.x - it.start.x, p.y - it.start.y) * u.view.zoom < 4) return;
        it.moved = true;
        const c = getElement(D.doc, it.id) as ConnectorElement;
        let q = p;
        if (e.shiftKey && !c.start.elementId) q = snapAngle(c.start, p);
        const target = boxAt(D.doc, q, u.view.zoom, c.start.elementId ?? undefined);
        const end: Endpoint = target ? attachEndpoint(target, q, null) : lifelineAt(D.doc, q, u.view.zoom, c.start.elementId ?? undefined) ?? { x: q.x, y: q.y, elementId: null, anchor: null };
        setOverlay((o) => ({ ...o, target: end.elementId }));
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), end })));
        return;
      }
      case 'seqmsg': {
        if (!it.moved && Math.hypot(p.x - it.start.x, p.y - it.start.y) * u.view.zoom < 4) return;
        it.moved = true;
        const to = columnAt(D.doc, { x: p.x, y: it.y }, u.view.zoom, it.from);
        const from = getElement(D.doc, it.from) as BoxElement;
        setOverlay((o) => ({ ...o, target: to?.box.id ?? null }));
        D.live((d) => mapElements(d, [it.id], (el) => {
          const c = el as ConnectorElement;
          return to ? asMessage({ ...c, end: onLifeline(to.box, it.y) }, from, to.box) : { ...c, end: { x: p.x, y: it.y, elementId: null, anchor: null } };
        }));
        return;
      }
      case 'seqbar': {
        if (!it.moved && Math.abs(p.y - it.y0) * u.view.zoom < 4) return;
        it.moved = true;
        const box = getElement(D.doc, it.box) as BoxElement;
        const nb = makeBar(box, it.y0, p.y, it.level, u.toolStyle(seqStyleKey('activation')));
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, start: nb.start, end: nb.end } as ConnectorElement)));
        return;
      }
      case 'seqframe': {
        if (!it.moved && Math.hypot(p.x - it.start.x, p.y - it.start.y) * u.view.zoom < 4) return;
        it.moved = true;
        const x = Math.min(it.start.x, p.x), y = Math.min(it.start.y, p.y);
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, x, y, w: Math.max(40, Math.abs(p.x - it.start.x)), h: Math.max(30, Math.abs(p.y - it.start.y)) })));
        return;
      }
      case 'quick': {
        if (!it.connId) {
          if (Math.hypot(p.x - it.start.x, p.y - it.start.y) * u.view.zoom < 6) return;
          const c = makeConnector({ x: 0, y: 0, elementId: it.src, anchor: null }, { x: p.x, y: p.y, elementId: null, anchor: null }, u.toolStyle('arrow'));
          it.connId = c.id;
          D.live((d) => ({ ...d, elements: [...d.elements, c] }));
        }
        const target = boxAt(D.doc, p, u.view.zoom, it.src);
        const end: Endpoint = target && target.type !== 'container' ? attachEndpoint(target, p, null) : { x: p.x, y: p.y, elementId: null, anchor: null };
        setOverlay((o) => ({ ...o, target: end.elementId }));
        const id = it.connId;
        D.live((d) => mapElements(d, [id], (el) => ({ ...(el as ConnectorElement), end })));
        return;
      }
      case 'endpoint': {
        const c = getElement(D.doc, it.id) as ConnectorElement;
        if (c.bar && c.start.elementId) {
          // an activation bar's end: slide along its lifeline (at least MIN_BAR long, never above the box)
          const box = getElement(D.doc, c.start.elementId) as BoxElement;
          const other = box.y + (it.which === 'start' ? c.end.anchor!.y : c.start.anchor!.y) * box.h;
          let y = Math.max(box.y + box.h + 4, p.y);
          if (it.which === 'end') y = Math.max(y, other + MIN_BAR); else y = Math.min(y, other - MIN_BAR);
          const ax = c.start.anchor!.x;
          const ep = { x: 0, y: 0, elementId: box.id, anchor: { x: ax, y: (y - box.y) / Math.max(1, box.h) } };
          D.live((d) => extendLifelines(mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), [it.which]: ep })), [box.id], y));
          return;
        }
        const owner = isLifeline(c) && it.which === 'end' ? getElement(D.doc, c.start.elementId!) : null;
        if (owner && owner.type !== 'connector') {
          // a lifeline's bottom end: drag to lengthen or shorten it; it stays under its participant
          const y = Math.max(owner.y + owner.h + 20, p.y);
          D.live((d) => mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), end: { x: owner.x + owner.w / 2, y, elementId: owner.id, anchor: { x: 0.5, y: (y - owner.y) / Math.max(1, owner.h) } } })));
          return;
        }
        const otherId = (it.which === 'start' ? c.end : c.start).elementId ?? undefined;
        const target = e.altKey ? null : boxAt(D.doc, p, u.view.zoom, otherId);
        const onLifeline = !target && !e.altKey ? lifelineAt(D.doc, p, u.view.zoom) : null; // a sequence-diagram lifeline: attach at this height
        const ep: Endpoint = target ? attachEndpoint(target, p, null) : onLifeline ?? { x: p.x, y: p.y, elementId: null, anchor: null };
        setOverlay((o) => ({ ...o, target: ep.elementId }));
        it.moved = true;
        // moving an end drops the old waypoints: the arrow takes a fresh route instead of bending back to them
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), [it.which]: ep, bends: [] })));
        return;
      }
      case 'bend': {
        D.live((d) => mapElements(d, [it.id], (el) => { const c = el as ConnectorElement; const b = [...c.bends]; b[it.index] = snapPt(p); return { ...c, bends: b }; }));
        return;
      }
      case 'segment': {
        const q = snapPt(p);
        it.moved = true;
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), bends: moveElbowSegment(it.control, it.index, it.horiz ? q.y : q.x) })));
        return;
      }
      case 'labelWidth': {
        const w = Math.round(Math.max(MIN_LABEL_W, 2 * (p.x - it.cx) * it.side));
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), labelWidth: w })));
        return;
      }
      case 'label': {
        const dx = p.x - it.start.x, dy = p.y - it.start.y;
        if (!it.moved && Math.hypot(dx, dy) * u.view.zoom < 3) return;
        it.moved = true;
        const c = getElement(it.orig, it.id) as ConnectorElement;
        const place = labelPlacement(connectorPath(c, makeLookup(it.orig, null)), { x: it.center.x + dx, y: it.center.y + dy });
        if (Math.abs(place.labelOffset) * u.view.zoom < 6) place.labelOffset = 0; // snaps back onto the line
        D.live(() => mapElements(it.orig, [it.id], (el) => ({ ...(el as ConnectorElement), ...place })));
        return;
      }
      case 'move': {
        let dx = p.x - it.start.x, dy = p.y - it.start.y;
        if (!it.moved && Math.hypot(dx, dy) * u.view.zoom < 3) return;
        if (!it.moved && (e.altKey || isCycleKey(e)) && !it.dupDone) {
          // ⌘-drag (Ctrl-drag on Windows/Linux, like Visio) or Alt/Option-drag duplicates: originals stay, copies move
          it.dupDone = true;
          it.reroute = []; // the originals stay put: their arrows keep their routes
          const clones = cloneElements(it.orig, it.ids.map((id) => getElement(it.orig, id)!), 0, 0);
          D.live((d) => ({ ...d, elements: [...d.elements, ...clones] }));
          const cloneOf = new Map(it.ids.map((id, i) => [id, clones[i].id]));
          it.orig = useDoc.getState().doc;
          it.ids = clones.map((c) => c.id);
          it.top = it.top.map((id) => cloneOf.get(id)!);
          u.select(it.top);
        }
        it.moved = true;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const snapped = snapMove(it.orig, it.ids, dx, dy);
        dx = snapped.dx; dy = snapped.dy;
        setOverlay((o) => ({ ...o, guides: snapped.guides, spacing: snapped.spacing }));
        const ids = new Set(it.ids);
        D.live(() => clearBends(mapElements(it.orig, ids, (el) => {
          if (el.type === 'connector') {
            const mv = (q: Endpoint) => (q.elementId ? q : { ...q, x: q.x + dx, y: q.y + dy });
            return { ...el, start: mv(el.start), end: mv(el.end), bends: el.bends.map((b) => ({ x: b.x + dx, y: b.y + dy })) };
          }
          return { ...el, x: el.x + dx, y: el.y + dy };
        }), it.reroute));
        return;
      }
      case 'resize': {
        const keep = e.shiftKey || it.orig.type === 'image' && !e.altKey;
        let res = resizeBox(it.orig, it.handle, p, keep);
        // same size as a neighbour (unrotated shapes, icons and pictures; not when keeping proportions)
        let marks: GapMark[] | undefined;
        if (!keep && u.prefs.smartGuides && it.orig.rotation % 360 === 0 && res.type !== 'text' && res.type !== 'freehand' && res.type !== 'container') {
          const hd = it.handle;
          const s = sizeSnap(res, sizePeers(D.doc, [it.id]), 6 / u.view.zoom, { w: hd.includes('w') || hd.includes('e'), h: hd.includes('n') || hd.includes('s') });
          if (s.w !== undefined || s.h !== undefined) {
            const w = s.w ?? res.w, hh = s.h ?? res.h;
            res = { ...res, w, h: hh, x: hd.includes('w') ? res.x + res.w - w : res.x, y: hd.includes('n') ? res.y + res.h - hh : res.y };
            marks = placeSizeMarks(s.marks, res);
          }
        }
        setOverlay((o) => ({ ...o, spacing: marks }));
        D.live((d) => clearBends(mapElements(d, [it.id], () => res), it.reroute));
        return;
      }
      case 'resizeMulti': {
        const b = it.box;
        const ax = it.handle.includes('w') ? b.x + b.w : b.x, ay = it.handle.includes('n') ? b.y + b.h : b.y;
        let sx = Math.max(0.05, Math.abs(p.x - ax) / Math.max(1, b.w)), sy = Math.max(0.05, Math.abs(p.y - ay) / Math.max(1, b.h));
        if (e.shiftKey) { const s = Math.max(sx, sy); sx = s; sy = s; }
        const ids = new Set(it.ids);
        const fx = (x: number) => ax + (x - ax) * sx, fy = (y: number) => ay + (y - ay) * sy;
        D.live(() => clearBends(mapElements(it.orig, ids, (el) => {
          if (el.type === 'connector') {
            const mv = (q: Endpoint) => (q.elementId ? q : { ...q, x: fx(q.x), y: fy(q.y) });
            return { ...el, start: mv(el.start), end: mv(el.end), bends: el.bends.map((q) => ({ x: fx(q.x), y: fy(q.y) })) };
          }
          return { ...el, x: fx(el.x), y: fy(el.y), w: el.w * sx, h: el.h * sy };
        }), it.reroute));
        return;
      }
      case 'rotate': {
        const o = it.orig;
        const c = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
        let deg = o.rotation + ((Math.atan2(p.y - c.y, p.x - c.x) - it.startAngle) * 180) / Math.PI;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        deg = ((deg % 360) + 540) % 360 - 180;
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, rotation: Math.round(deg * 10) / 10 })));
        return;
      }
      case 'marquee': {
        it.cur = p;
        const r = { x: Math.min(it.start.x, p.x), y: Math.min(it.start.y, p.y), w: Math.abs(p.x - it.start.x), h: Math.abs(p.y - it.start.y) };
        setOverlay((o) => ({ ...o, marquee: r }));
        const inside = D.doc.elements.filter((el) => {
          const pts = el.type === 'connector' ? connectorPath(el, makeLookup(D.doc, null)).control : boxCorners(el);
          return pts.every((q) => q.x >= r.x && q.x <= r.x + r.w && q.y >= r.y && q.y <= r.y + r.h);
        }).map((el) => el.id);
        u.select([...it.additive, ...expandGroups(D.doc, inside)]);
        return;
      }
      case 'freehand': {
        const last = it.pts[it.pts.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) * u.view.zoom < 1.5) return;
        it.pts.push(p);
        const xs = it.pts.map((q) => q.x), ys = it.pts.map((q) => q.y);
        const x0 = Math.min(...xs), y0 = Math.min(...ys);
        const w = Math.max(1, Math.max(...xs) - x0), h = Math.max(1, Math.max(...ys) - y0);
        const points = it.pts.map((q) => [(q.x - x0) / w, (q.y - y0) / h] as [number, number]);
        D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, x: x0, y: y0, w, h, points } as DiagramElement)));
        return;
      }
      case 'erase': eraseAt(p); return;
      default: return;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; return; }
    const it = inter.current;
    inter.current = null;
    setOverlay((o) => ({ ...o, marquee: undefined, guides: undefined, spacing: undefined, target: null }));
    if (!it) return;
    const D = useDoc.getState();
    const u = useUI.getState();
    switch (it.k) {
      case 'create': {
        if (!it.moved) {
          if (it.onExisting) { D.cancel(); u.setHint('Tip: drag to draw on top of a shape · double-click a shape to edit its text'); return; }
          const [w, h] = SHAPE_DEFAULT_SIZE[u.shapeKind] ?? [160, 80];
          D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, x: it.start.x - w / 2, y: it.start.y - h / 2, w, h })));
        } else {
          D.live((d) => mapElements(d, [it.id], (el) => (el.w < 4 || el.h < 4 ? { ...el, w: Math.max(el.w, 20), h: Math.max(el.h, 20) } : el)));
        }
        D.live((d) => updateMembership(d, [it.id])); // drawn inside a container: it joins it
        D.end();
        if (it.cycled) { u.setToolStyle(it.cycled.key, it.cycled.ts); u.toast(`Fill: ${colorLabel(it.cycled.ts.style.fill)}`); }
        afterCreate(it.id);
        return;
      }
      case 'seqmsg': {
        const c = getElement(D.doc, it.id) as ConnectorElement | undefined;
        if (!it.moved || !c) {
          // a click on a lifeline with Message: a message to itself
          D.cancel();
          const box = getElement(D.doc, it.from) as BoxElement | undefined;
          if (box) { const r = addSelfMessage(D.doc, box, it.y, u.toolStyle(seqStyleKey(u.seqKind))); D.commit(() => r.doc); afterCreate(r.id); }
          return;
        }
        if (!c.end.elementId) { D.cancel(); u.setHint('Drop the message on another lifeline'); return; }
        D.live((d) => {
          // touch the edge of an activation bar where one is active
          const a = getElement(d, it.from) as BoxElement, b = getElement(d, c.end.elementId!) as BoxElement;
          const ends = { start: messageEnd(a, it.y, activeLevel(d, a, it.y), b.x + b.w / 2), end: messageEnd(b, it.y, activeLevel(d, b, it.y), a.x + a.w / 2) };
          return extendLifelines(mapElements(d, [it.id], (el) => ({ ...el, ...ends } as ConnectorElement)), [it.from, c.end.elementId!], it.y);
        });
        D.end();
        afterCreate(it.id); // selected: type its text
        return;
      }
      case 'seqbar': {
        const box = getElement(D.doc, it.box) as BoxElement;
        // a click: a short bar; then the bar is redone with addBar so it sits under the messages and the lifeline grows
        const bar = getElement(D.doc, it.id) as ConnectorElement;
        const y1 = it.moved ? box.y + bar.end.anchor!.y * box.h : it.y0 + 60;
        D.live((d) => {
          const r = addBar({ ...d, elements: d.elements.filter((e) => e.id !== it.id) }, box, it.y0, y1, u.toolStyle(seqStyleKey('activation')));
          return { ...r.doc, elements: r.doc.elements.map((e) => (e.id === r.id ? { ...e, id: it.id } : e)) };
        });
        D.end();
        afterCreate(it.id);
        return;
      }
      case 'seqframe': {
        if (!it.moved) D.live((d) => mapElements(d, [it.id], (el) => ({ ...el, x: it.start.x, y: it.start.y, w: 320, h: 160 })));
        D.end();
        u.select([it.id]);
        u.setEditing(it.id); // type the title (loop, alt, opt…)
        return;
      }
      case 'quick': {
        if (!it.connId) { D.cancel(); quickConnect(it.side, it.src); return; } // a click: add a connected copy on that side
        const c = getElement(D.doc, it.connId) as ConnectorElement | undefined;
        if (c && !c.end.elementId) {
          // dropped on empty canvas: a connected copy of the shape appears there
          const r = addConnectedCopy(D.doc, it.src, u.toolStyle('arrow'), { center: toWorldPt(e), connectorId: it.connId });
          if (r) { D.live(() => r.doc); D.end(); u.select([r.id]); return; }
        }
        if (c) D.live((d) => spreadAround(d, c.id));
        D.end();
        return;
      }
      case 'connect': {
        if (!it.moved) {
          const c = getElement(D.doc, it.id) as ConnectorElement;
          const s = c.start;
          D.live((d) => mapElements(d, [it.id], (el) => ({ ...(el as ConnectorElement), end: { x: it.start.x + 140, y: it.start.y, elementId: null, anchor: null }, start: s.elementId ? s : { ...s } })));
        }
        D.live((d) => spreadAround(d, it.id)); // arrows meeting the same side of a shape don't bunch up
        D.end();
        afterCreate(it.id);
        return;
      }
      case 'freehand': {
        if (it.pts.length < 2) { D.cancel(); return; }
        D.live((d) => updateMembership(d, [it.id]));
        D.end();
        return;
      }
      case 'move':
        if (!it.moved) {
          D.cancel();
          if (it.shiftToggle) { const out = new Set(it.shiftToggle); u.select(u.selection.filter((id) => !out.has(id))); return; } // Shift-click on a selected shape
          const h = hitTest(D.doc, toWorldPt(e), u.view.zoom);
          if (h && !e.shiftKey && u.selection.length > 1) u.select(expandGroups(D.doc, [h.id]));
          return;
        }
        // dropped shapes join the container they land in, or leave the one they were dragged out of
        D.live((d) => updateMembership(d, it.top));
        if (it.reroute.length) D.live((d) => routeArrowsAround(d, it.reroute, { keepAnchors: true }).doc); // their arrows find a fresh way round, from where they were attached
        D.end();
        return;
      case 'label':
        if (it.moved) D.end(); else D.cancel();
        return;
      case 'endpoint': {
        // an elbow arrow between two shapes then finds its way round the shapes (keeping the snap point it was dropped on)
        if (it.moved) D.live((d) => {
          const c = getElement(d, it.id);
          return c?.type === 'connector' && c.routing === 'elbow' && c.start.elementId && c.end.elementId ? routeArrowsAround(d, [c.id], { keepAnchors: true }).doc : d;
        });
        if (it.moved) D.live((d) => spreadAround(d, it.id));
        D.end();
        return;
      }
      case 'segment': {
        if (!it.moved) { D.cancel(); return; }
        // drop corners that ended up on a straight run (a segment dragged into line with its neighbour)
        D.live((d) => mapElements(d, [it.id], (el) => {
          const c = el as ConnectorElement;
          const ctl = connectorPath(c, makeLookup(d, null)).control;
          return { ...c, bends: tidyElbow(ctl[0], c.bends, ctl[ctl.length - 1]) };
        }));
        D.end();
        return;
      }
      case 'marquee': return;
      case 'pan': return;
      case 'erase': {
        // erased arrows' playlist steps close up
        if (it.ids.size) D.live((d) => afterDelete(it.base, d));
        D.end();
        return;
      }
      case 'resize':
      case 'resizeMulti':
        D.live((d) => updateMembership(d, it.k === 'resize' ? [it.id] : it.ids));
        if (it.reroute.length) D.live((d) => routeArrowsAround(d, it.reroute, { keepAnchors: true }).doc);
        D.end();
        return;
      default:
        D.end();
    }
  };

  /** A new shape or arrow is selected (the Inspector shows it, typing labels it); the tool stays unless continuous drawing is off. */
  function afterCreate(id: string) {
    const u = useUI.getState();
    if (!u.prefs.continuousDrawing) u.setTool('select');
    u.select([id]);
  }

  function snapPt(p: Point): Point {
    const u = useUI.getState();
    if (!u.prefs.snapToGrid) return p;
    const g = useDoc.getState().doc.canvas.gridSize;
    return { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g };
  }

  function snapAngle(from: Point, p: Point): Point {
    const a = Math.atan2(p.y - from.y, p.x - from.x);
    const s = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    return { x: from.x + Math.cos(s) * d, y: from.y + Math.sin(s) * d };
  }

  function snapMove(orig: FlowDocument, ids: string[], dx: number, dy: number) {
    const u = useUI.getState();
    const guides: Overlay['guides'] = [];
    const spacing: GapMark[] = [];
    const moving = ids.map((id) => getElement(orig, id)).filter((x): x is BoxElement => !!x && x.type !== 'connector');
    if (!moving.length) return { dx, dy, guides, spacing };
    const x0 = Math.min(...moving.map((m) => m.x)) + dx, x1 = Math.max(...moving.map((m) => m.x + m.w)) + dx;
    const y0 = Math.min(...moving.map((m) => m.y)) + dy, y1 = Math.max(...moving.map((m) => m.y + m.h)) + dy;
    if (u.prefs.snapToGrid) {
      const g = orig.canvas.gridSize;
      return { dx: dx + Math.round(x0 / g) * g - x0, dy: dy + Math.round(y0 / g) * g - y0, guides, spacing };
    }
    if (!u.prefs.smartGuides) return { dx, dy, guides, spacing };
    const tol = 6 / u.view.zoom;
    const others = orig.elements.filter((o): o is BoxElement => o.type !== 'connector' && !ids.includes(o.id) && o.rotation === 0);
    let bx: { d: number; v: number } | null = null, by: { d: number; v: number } | null = null;
    const mx = [x0, (x0 + x1) / 2, x1], my = [y0, (y0 + y1) / 2, y1];
    for (const o of others) {
      for (const ox of [o.x, o.x + o.w / 2, o.x + o.w]) for (const m of mx) { const d = ox - m; if (Math.abs(d) < tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v: ox }; }
      for (const oy of [o.y, o.y + o.h / 2, o.y + o.h]) for (const m of my) { const d = oy - m; if (Math.abs(d) < tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v: oy }; }
    }
    // equal spacing to the neighbours in the same row/column (not containers or pen strokes); the nearer snap wins
    const peers = others.filter((o) => o.type !== 'container' && o.type !== 'freehand');
    const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    const sx = spacingSnap(box, peers, true, tol), sy = spacingSnap(box, peers, false, tol);
    // when both snaps land on the same spot, both are shown
    if (sx && (!bx || Math.abs(sx.d) <= Math.abs(bx.d) + 0.5)) { spacing.push(...sx.marks); if (bx && Math.abs(sx.d - bx.d) >= 0.5) bx = null; else if (bx) bx = { ...bx, d: sx.d }; if (!bx) dx += sx.d; }
    if (sy && (!by || Math.abs(sy.d) <= Math.abs(by.d) + 0.5)) { spacing.push(...sy.marks); if (by && Math.abs(sy.d - by.d) >= 0.5) by = null; else if (by) by = { ...by, d: sy.d }; if (!by) dy += sy.d; }
    if (bx) { dx += bx.d; guides.push({ x1: bx.v, y1: Math.min(y0, ...others.map((o) => o.y)) - 20, x2: bx.v, y2: Math.max(y1, ...others.map((o) => o.y + o.h)) + 20 }); }
    if (by) { dy += by.d; guides.push({ x1: Math.min(x0, ...others.map((o) => o.x)) - 20, y1: by.v, x2: Math.max(x1, ...others.map((o) => o.x + o.w)) + 20, y2: by.v }); }
    // the y snap moved the box: the x marks sit in the middle of the rows, which hardly moves, so they're kept as found
    return { dx, dy, guides, spacing };
  }

  function updateCursor(p: Point) {
    const el = wrapRef.current;
    if (!el) return;
    const u = useUI.getState();
    let c = 'default';
    if (spaceDown || u.tool === 'hand') c = 'grab';
    else if (u.playOrderMode) c = hitTest(useDoc.getState().doc, p, u.view.zoom, (x) => x.type === 'connector' && !x.bar && !isLifeline(x)) ? 'pointer' : 'default';
    else if (u.tool === 'select') {
      const h = handleAt(p);
      if (h?.kind === 'rotate') c = 'grab';
      else if (h?.kind === 'quick') c = 'pointer';
      else if (h?.kind === 'labelWidth') c = 'ew-resize';
      else if (h?.kind === 'segment') c = h.horiz ? 'ns-resize' : 'ew-resize';
      else if (h?.kind === 'resize' || h?.kind === 'multi') c = ({ n: 'ns', s: 'ns', e: 'ew', w: 'ew', nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw' } as const)[h.handle!] + '-resize';
      else if (h) c = 'crosshair';
      else if (hitTest(useDoc.getState().doc, p, u.view.zoom)) c = 'move';
    } else if (u.tool === 'text') c = 'text';
    else if (u.tool === 'eraser' || u.tool === 'painter') c = 'cell';
    else c = 'crosshair';
    el.style.cursor = c;
  }

  // ---- wheel / keyboard pan ------------------------------------------------------
  useEffect(() => {
    const el = wrapRef.current!;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.no-canvas')) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const u = useUI.getState();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), e.clientX - r.left, e.clientY - r.top);
      } else {
        const k = e.deltaMode === 1 ? 20 : 1;
        const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
        u.setView({ x: u.view.x + dx / u.view.zoom, y: u.view.y + dy / u.view.zoom });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !isEditable(e.target) && !e.repeat) { setSpaceDown(true); el.style.cursor = 'grab'; e.preventDefault(); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') { setSpaceDown(false); el.style.cursor = 'default'; } };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => { el.removeEventListener('wheel', onWheel); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }, []);

  // Esc closes the quick-connect picker (and then, as always, returns to Select)
  useEffect(() => {
    if (!qcPop) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setQcPop(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [qcPop]);
  useEffect(() => () => clearQcTimer(), []);

  // Escape while an interaction is in progress cancels it and returns to Select (handled before global shortcuts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !inter.current) return;
      const it = inter.current;
      inter.current = null;
      if (it.k !== 'pan' && it.k !== 'marquee') useDoc.getState().cancel();
      setOverlay({});
      if (useUI.getState().tool !== 'select') useUI.getState().setTool('select');
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // ---- drag & drop files ----------------------------------------------------------------
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const icon = e.dataTransfer.getData(ICON_DRAG_TYPE); // "<set>:<name>" dragged from the Icons panel
    if (icon) { const i = icon.indexOf(':'); void insertIcon(icon.slice(0, i), icon.slice(i + 1), toWorldPt(e)); return; }
    const files = [...(e.dataTransfer.files ?? [])];
    const svgs = files.filter((f) => f.type === 'image/svg+xml' || /\.svg$/i.test(f.name));
    if (svgs.length) { void dropSvgIcons(svgs, toWorldPt(e)); return; }
    if (files.some((f) => /\.(flowsketchlib|zip)$/i.test(f.name))) { void importIconLibraryFiles(files); return; }
    const f = files[0];
    if (!f) return;
    if (f.type.startsWith('image/')) void insertImage(f, toWorldPt(e));
    else window.dispatchEvent(new CustomEvent('flowsketch:openfile', { detail: f }));
  };

  // ---- overlay rendering (static geometry) ------------------------------------------------
  const z = view.zoom;
  const hs = 8 / z;
  const accent = 'var(--accent)';
  const overlayEls: JSX.Element[] = [];
  if (!presentation && find?.query) {
    // find: every match on this page outlined, the current one stronger
    const ms = findMatches(doc, find.query, find);
    const cur = find.index >= 0 ? ms[Math.min(find.index, ms.length - 1)] : undefined;
    const seen = new Set<string>();
    for (const m of ms) {
      if (m.pageId !== doc.activePage || seen.has(m.id)) continue;
      seen.add(m.id);
      const el = getElement(doc, m.id);
      if (!el) continue;
      const b = elementBounds(doc, el), on = cur?.id === m.id, pad = 5 / z;
      overlayEls.push(<rect key={'find' + m.id} x={b.x - pad} y={b.y - pad} width={b.w + 2 * pad} height={b.h + 2 * pad} rx={6 / z}
        fill={on ? 'rgba(250, 176, 5, .16)' : 'rgba(250, 204, 21, .10)'} stroke={on ? '#f08c00' : '#fab005'} strokeWidth={(on ? 2.5 : 1.5) / z} />);
    }
  }
  if (!presentation) {
    for (const el of selEls) {
      if (el.type === 'connector') continue;
      const pts = boxCorners(el);
      overlayEls.push(<polygon key={'sel' + el.id} points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={el.locked ? '#9ca3af' : accent} strokeWidth={1.25 / z} strokeDasharray={el.locked ? `${4 / z} ${3 / z}` : undefined} />);
    }
    for (const el of selEls) {
      if (el.type !== 'connector') continue;
      const path = connectorPath(el, makeLookup(doc, null));
      overlayEls.push(<polyline key={'csel' + el.id} points={path.pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={accent} strokeOpacity={0.35} strokeWidth={(el.style.strokeWidth + 6) / z} strokeLinecap="round" />);
    }
    if (singleBox && !singleBox.locked && !editingId) {
      if (singleBox.type !== 'container') {
        const rp = toWorld(singleBox, STILL, { x: singleBox.w / 2, y: -26 / z });
        const top = toWorld(singleBox, STILL, { x: singleBox.w / 2, y: 0 });
        overlayEls.push(<line key="rotl" x1={top.x} y1={top.y} x2={rp.x} y2={rp.y} stroke={accent} strokeWidth={1 / z} />);
        overlayEls.push(<circle key="rot" cx={rp.x} cy={rp.y} r={hs * 0.6} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} />);
      }
      for (const [h, fx, fy] of HANDLES) {
        if (singleBox.type === 'text' && h !== 'e' && h !== 'w') continue; // a text box resizes by its width only
        const p = toWorld(singleBox, STILL, { x: fx * singleBox.w, y: fy * singleBox.h });
        overlayEls.push(<rect key={h} x={p.x - hs / 2} y={p.y - hs / 2} width={hs} height={hs} rx={2 / z} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} transform={`rotate(${singleBox.rotation} ${p.x} ${p.y})`} />);
      }
    }
    if (singleConn && !singleConn.locked) {
      const path = connectorPath(singleConn, makeLookup(doc, null));
      const ends = [path.pts[0], path.pts[path.pts.length - 1]];
      const elbow = singleConn.routing === 'elbow';
      if (elbow) {
        // a bar across the middle of each segment: drag it to slide the segment sideways
        for (const sg of elbowSegments(path.control)) {
          const w = hs * 1.5, h = hs * 0.55;
          overlayEls.push(<rect key={'seg' + sg.k} x={sg.mid.x - (sg.horiz ? w : h) / 2} y={sg.mid.y - (sg.horiz ? h : w) / 2} width={sg.horiz ? w : h} height={sg.horiz ? h : w} rx={h / 2} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} />);
        }
      } else {
        const ctrl = [ends[0], ...singleConn.bends, ends[1]];
        for (let i = 0; i < ctrl.length - 1; i++) {
          const m = { x: (ctrl[i].x + ctrl[i + 1].x) / 2, y: (ctrl[i].y + ctrl[i + 1].y) / 2 };
          overlayEls.push(<circle key={'mid' + i} cx={m.x} cy={m.y} r={hs * 0.45} fill={accent} fillOpacity={0.35} stroke="none" />);
        }
      }
      const lh = labelHandles(singleConn);
      if (lh) {
        overlayEls.push(<rect key="lbox" x={lh.box.x} y={lh.box.y} width={lh.box.w} height={lh.box.h} rx={4 / z} fill="none" stroke={accent} strokeDasharray={`${3 / z} ${3 / z}`} strokeWidth={1 / z} />);
        for (const [side, q] of lh.handles) overlayEls.push(<rect key={'lw' + side} x={q.x - hs * 0.3} y={q.y - hs * 0.6} width={hs * 0.6} height={hs * 1.2} rx={2 / z} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} />);
      }
      if (!elbow) singleConn.bends.forEach((b, i) => overlayEls.push(<circle key={'b' + i} cx={b.x} cy={b.y} r={hs * 0.55} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} />));
      ends.forEach((p, i) => {
        const attached = !!(i === 0 ? singleConn.start : singleConn.end).elementId;
        overlayEls.push(<circle key={'e' + i} cx={p.x} cy={p.y} r={hs * 0.65} fill={attached ? accent : 'var(--panel)'} stroke={accent} strokeWidth={1.5 / z} />);
      });
    }
    if (multiBox) {
      overlayEls.push(<rect key="mb" x={multiBox.x} y={multiBox.y} width={multiBox.w} height={multiBox.h} fill="none" stroke={accent} strokeDasharray={`${4 / z} ${4 / z}`} strokeWidth={1 / z} />);
      for (const [h, fx, fy] of HANDLES) if (h.length === 2) overlayEls.push(<rect key={'m' + h} x={multiBox.x + fx * multiBox.w - hs / 2} y={multiBox.y + fy * multiBox.h - hs / 2} width={hs} height={hs} rx={2 / z} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} />);
    }
    if (!inter.current) {
      for (const el of quickEls) {
        for (const { side, p } of quickHandles(el)) {
          const a = ({ n: -90, e: 0, s: 90, w: 180 } as const)[side] + el.rotation;
          const r = 7 / z;
          overlayEls.push(
            <g key={`qc${el.id}${side}`} className="quick-handle" transform={`translate(${p.x} ${p.y}) rotate(${a})`}>
              <circle r={r * 1.35} fill="var(--panel)" fillOpacity={0.9} stroke={accent} strokeOpacity={0.5} strokeWidth={1 / z} />
              <path d={`M ${-r * 0.55} ${-r * 0.6} L ${r * 0.6} 0 L ${-r * 0.55} ${r * 0.6}`} fill="none" stroke={accent} strokeWidth={1.8 / z} strokeLinecap="round" strokeLinejoin="round" />
            </g>,
          );
        }
      }
    }
    const target = overlay.target ? getElement(doc, overlay.target) : null;
    if (target && target.type !== 'connector') {
      overlayEls.push(<polygon key="tgt" points={boxCorners(target).map((p) => `${p.x},${p.y}`).join(' ')} fill={accent} fillOpacity={0.06} stroke={accent} strokeWidth={2 / z} />);
      portPositions(target).forEach((p, i) => overlayEls.push(<circle key={'port' + i} cx={p.x} cy={p.y} r={5 / z} fill="var(--panel)" stroke={accent} strokeWidth={1.5 / z} />));
    }
    if (overlay.marquee) {
      const m = overlay.marquee;
      overlayEls.push(<rect key="mq" x={m.x} y={m.y} width={m.w} height={m.h} fill={accent} fillOpacity={0.07} stroke={accent} strokeWidth={1 / z} />);
    }
    if (playOrderMode) {
      // a numbered badge on every arrow: its step in the play order (hollow = not in the order, stays still while there is an order)
      const stepOf = playStepLabels(doc); // "4", or "4a", "4b" for arrows that play together
      for (const el of doc.elements) {
        if (el.type !== 'connector' || el.bar) continue;
        const lifeline: boolean = isLifeline(el); // (a plain boolean, so the arrow's type isn't narrowed away)
        if (lifeline) continue;
        const path = connectorPath(el, makeLookup(doc, null));
        const { pt } = pointAt(path, path.length * (el.text ? 0.22 : 0.5)); // clear of a label in the middle
        const n = stepOf.get(el.id);
        const r = (n && n.length > 2 ? 13 : 11) / z;
        overlayEls.push(
          <g key={'ord' + el.id} opacity={el.locked ? 0.4 : 1}>
            <circle cx={pt.x} cy={pt.y} r={r} fill={n ? accent : 'var(--panel)'} stroke={accent} strokeWidth={1.5 / z} strokeDasharray={n ? undefined : `${3 / z} ${2 / z}`} />
            {n && <text x={pt.x} y={pt.y} fill="#fff" fontSize={(n.length > 1 ? 10.5 : 12) / z} fontWeight={700} textAnchor="middle" dominantBaseline="central" fontFamily="Inter, system-ui, sans-serif">{n}</text>}
          </g>,
        );
      }
    }
    // the arrow under the pointer: its place in the play order (F, B) beside its middle; with the F/B boxes on, its note
    // instead (the boxes already show the steps), below the arrow so it doesn't cover them
    const hoverArrow = overlay.arrow && !playOrderMode ? getElement(doc, overlay.arrow) : undefined;
    if (hoverArrow?.type === 'connector') {
      const path = connectorPath(hoverArrow, makeLookup(doc, null));
      const { pt } = pointAt(path, path.length * 0.5);
      if (seqBoxes) {
        const lines = (hoverArrow.note ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6).map((l) => (l.length > 60 ? `${l.slice(0, 59)}…` : l));
        if (lines.length) {
          const lh = 16 / z, w = (Math.max(...lines.map((l) => l.length)) * 6.6 + 18) / z, top = pt.y + 18 / z, h = lines.length * lh + 10 / z;
          overlayEls.push(
            <g key="arrow-note" pointerEvents="none">
              <rect x={pt.x - w / 2} y={top} width={w} height={h} rx={6 / z} fill="var(--panel)" stroke={accent} strokeWidth={1 / z} />
              {lines.map((l, i) => <text key={i} x={pt.x} y={top + 5 / z + lh * (i + 0.5)} fill="var(--fg)" fontSize={12 / z} textAnchor="middle" dominantBaseline="central" fontFamily="Inter, system-ui, sans-serif">{l}</text>)}
            </g>,
          );
        }
      } else {
        const note = orderNote(hoverArrow);
        const w = (note.length * 6.6 + 18) / z, h = 22 / z, cy = pt.y - 22 / z;
        overlayEls.push(
          <g key="arrow-note" pointerEvents="none">
            <rect x={pt.x - w / 2} y={cy - h / 2} width={w} height={h} rx={h / 2} fill="var(--panel)" stroke={accent} strokeWidth={1 / z} />
            <text x={pt.x} y={cy} fill={accent} fontSize={12 / z} fontWeight={600} textAnchor="middle" dominantBaseline="central" fontFamily="Inter, system-ui, sans-serif">{note}</text>
          </g>,
        );
      }
    }
    overlay.spacing?.forEach((g, i) => {
      // a measurement: the gap with a short tick at each end and its size, in pink like the alignment guides
      const vert = g.x1 === g.x2, t = 5 / z;
      overlayEls.push(<g key={'sp' + i} stroke="#ec4899" strokeWidth={1.25 / z}>
        <line x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} />
        {vert ? <><line x1={g.x1 - t} y1={g.y1} x2={g.x1 + t} y2={g.y1} /><line x1={g.x2 - t} y1={g.y2} x2={g.x2 + t} y2={g.y2} /></>
          : <><line x1={g.x1} y1={g.y1 - t} x2={g.x1} y2={g.y1 + t} /><line x1={g.x2} y1={g.y2 - t} x2={g.x2} y2={g.y2 + t} /></>}
        <text x={(g.x1 + g.x2) / 2 + (vert ? 7 / z : 0)} y={(g.y1 + g.y2) / 2 - (vert ? 0 : 7 / z)} fill="#ec4899" stroke="none" fontSize={11 / z}
          textAnchor={vert ? 'start' : 'middle'} dominantBaseline={vert ? 'middle' : 'auto'} fontFamily="Inter, system-ui, sans-serif">{Math.round(g.gap)}</text>
      </g>);
    });
    overlay.guides?.forEach((g, i) => overlayEls.push(<line key={'g' + i} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke="#ec4899" strokeWidth={1 / z} strokeDasharray={`${3 / z} ${3 / z}`} />));
  }

  return (
    <div
      ref={wrapRef}
      className="stage"
      data-testid="stage"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => { if (!inter.current && (overlay.hover || overlay.arrow)) setOverlay((o) => ({ ...o, hover: null, arrow: null })); }}
      onDoubleClick={onDoubleClick}
      // a click that just opened the text editor must not let the browser move focus off it (blur commits/deletes the text)
      onMouseDown={(e) => { if (useUI.getState().editingId && !isEditable(e.target)) e.preventDefault(); }}
      onContextMenu={onContextMenu}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      role="application"
      aria-label="Diagram canvas"
    >
      <canvas ref={canvasRef} className="stage-canvas" style={{ width: size.w, height: size.h }} />
      <svg className="stage-overlay" width={size.w} height={size.h} aria-hidden style={cameraLive ? { display: 'none' } : undefined}>
        <g transform={`scale(${z}) translate(${-view.x} ${-view.y})`}>{overlayEls}</g>
      </svg>
      {!presentation && <FindBar />}
      {!presentation && <ReviewPanel />}
      {!presentation && <AgentPanel />}
      {playOrderMode && !presentation && (
        <div className="order-bar no-canvas" role="toolbar" aria-label="Set play order">
          <span><b>Play order:</b> click arrows in turn · Shift: same step · again: remove</span>
          <button className={`btn small ${doc.animation.captions ? 'on' : ''}`} aria-pressed={!!doc.animation.captions} title="Show each step's arrow labels as a subtitle while it plays" onClick={() => setAnimation({ captions: !doc.animation.captions })}>Captions</button>
          <button className={`btn small ${doc.animation.stepFocus ? 'on' : ''}`} aria-pressed={!!doc.animation.stepFocus} title="Make the shapes in the playing step glow and dim the rest" onClick={() => setAnimation({ stepFocus: !doc.animation.stepFocus })}>Highlight</button>
          <button className={`btn small ${doc.animation.camera ? 'on' : ''}`} aria-pressed={!!doc.animation.camera} title="Zoom to each step as it plays, then back out to the whole picture" onClick={() => setAnimation({ camera: !doc.animation.camera })}>Camera</button>
          <button className="btn small" onClick={clearAllPlayOrder}>Clear</button>
          <button className="btn small primary" onClick={endPlayOrder}>Done</button>
        </div>
      )}
      <SequenceBoxes />
      {qcPop && !editingId && !presentation && (() => {
        const src = getElement(doc, qcPop.id);
        if (!canQuickConnect(src)) return null;
        const hp = toScreen(toWorld(src, STILL, handleLocal(src, qcPop.side, QC_OFF / z)));
        const recent = useUI.getState().prefs.recentQuickShapes;
        const kinds = [...new Set<ShapeKind>([...recent, ...QUICK_SHAPES])].slice(0, 15);
        const W = 204, H = Math.ceil((kinds.length + 1) / 4) * 44 + 12, g = 16;
        const at = (side: Side) => (side === 'e' ? { x: hp.x + g, y: hp.y - H / 2 } : side === 'w' ? { x: hp.x - g - W, y: hp.y - H / 2 }
          : side === 'n' ? { x: hp.x - W / 2, y: hp.y - g - H } : { x: hp.x - W / 2, y: hp.y + g });
        const fits = (q: Point) => q.x >= 8 && q.y >= 8 && q.x + W <= size.w - 8 && q.y + H <= size.h - 8;
        // the side it points to, else the opposite side of the handle, else beside it: never on top of the handle
        const order: Side[] = { e: ['e', 's', 'n', 'w'], w: ['w', 's', 'n', 'e'], n: ['n', 'e', 'w', 's'], s: ['s', 'e', 'w', 'n'] }[qcPop.side] as Side[];
        const pos = at(order.find((sd) => fits(at(sd))) ?? qcPop.side);
        const left = Math.max(8, Math.min(size.w - W - 8, pos.x)), top = Math.max(8, Math.min(size.h - H - 8, pos.y));
        const pick = (kind?: ShapeKind) => { const q = qcPop; setQcPop(null); quickConnect(q.side, q.id, kind); };
        return (
          <div className="shape-pop qc-pop no-canvas" role="menu" aria-label="Add a connected shape" style={{ left, top }} onMouseLeave={() => setQcPop(null)}>
            <button role="menuitem" className="shape-cell copy" title="Copy of this shape (same style)" aria-label="Copy of this shape" onClick={() => pick()}>
              <Copy size={20} />
            </button>
            {kinds.map((k) => (
              <button key={k} role="menuitem" className={`shape-cell ${recent.includes(k) ? 'recent' : ''}`} title={SHAPE_LABELS[k]} aria-label={SHAPE_LABELS[k]} onClick={() => pick(k)}>
                <ShapeIcon kind={k} size={22} />
              </button>
            ))}
          </div>
        );
      })()}
      {editingId && <TextEditor key={editingId} id={editingId} toScreen={toScreen} onDone={(id, text) => {
        const D = useDoc.getState();
        const el = getElement(D.doc, id);
        useUI.getState().setEditing(null);
        const fresh = newText.current?.id === id ? newText.current : null;
        newText.current = null;
        if (!el) return;
        if (fresh && D.doc === fresh.after) {
          // nothing else changed since the click: replace the empty creation with the finished text
          D.revertLast();
          if (!text.trim()) { useUI.getState().select([]); return; }
          D.commit((d) => updateMembership({ ...d, elements: [...d.elements, fitShapeToText({ ...el, text } as DiagramElement)] }, [id]));
          return;
        }
        if (el.type === 'text' && !text.trim()) { D.commit((d) => deleteElements(d, new Set([id]))); useUI.getState().select([]); return; }
        if (text === el.text) return;
        if (el.type === 'connector') {
          // labels are text: the play order doesn't change
          D.commit((d) => mapElements(d, [id], (x) => ({ ...x, text } as DiagramElement)));
          return;
        }
        // typing a label on an icon whose label is hidden shows it
        D.commit((d) => updateMembership(mapElements(d, [id], (x) => (x.type === 'text' ? fitTextHeight({ ...x, text } as DiagramElement) : fitShapeToText({ ...x, text, ...(x.type === 'icon' && x.labelPos === 'none' && text.trim() ? { labelPos: 'below' } : {}) } as DiagramElement))), [id])); // a shape that grew to fit its text grows its container too
      }} />}
    </div>
  );
}

/** Shapes, icons and pictures whose size a new or resized box can match (unrotated; not containers, text or pen). */
function sizePeers(doc: FlowDocument, exclude: string[]): BoxElement[] {
  return doc.elements.filter((o): o is BoxElement => (o.type === 'shape' || o.type === 'icon' || o.type === 'image') && !exclude.includes(o.id) && o.rotation % 360 === 0);
}

function resizeBox(o: BoxElement, h: Handle, p: Point, keepRatio: boolean): BoxElement {
  const l = toLocal(o, STILL, p);
  let x0 = 0, y0 = 0, x1 = o.w, y1 = o.h;
  if (h.includes('w')) x0 = l.x; if (h.includes('e')) x1 = l.x;
  if (h.includes('n')) y0 = l.y; if (h.includes('s')) y1 = l.y;
  let w = Math.abs(x1 - x0), hh = Math.abs(y1 - y0);
  if (keepRatio && h.length === 2) {
    const r = o.w / Math.max(1, o.h);
    if (w / Math.max(1, hh) > r) hh = w / r; else w = hh * r;
    if (h.includes('w')) x0 = x1 - w; else x1 = x0 + w;
    if (h.includes('n')) y0 = y1 - hh; else y1 = y0 + hh;
  }
  w = Math.max(4, w); hh = Math.max(4, hh);
  const lc = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const wc = toWorld(o, STILL, lc);
  let res: BoxElement = { ...o, w, h: hh, x: wc.x - w / 2, y: wc.y - hh / 2 };
  if (o.type === 'text') {
    // text keeps its height = content; scale font on corner drags
    if (h.length === 2) {
      const s = w / Math.max(1, o.w);
      res = { ...res, textStyle: { ...o.textStyle, fontSize: Math.max(6, Math.round(o.textStyle.fontSize * s * 10) / 10) } } as BoxElement;
    }
    res = fitTextHeight(res) as BoxElement; // the width is the one the user drags; only the height follows the text
    if (h.length === 1) res = { ...res, w } as BoxElement;
  }
  return res;
}

const gridTiles = new Map<string, HTMLCanvasElement>();

/** Grid drawn with a cached repeating pattern: one fill per frame instead of thousands of dots. */
function drawGrid(ctx: CanvasRenderingContext2D, doc: FlowDocument, v: { x: number; y: number; zoom: number }, dpr: number) {
  if (doc.canvas.grid === 'none') return;
  let g = doc.canvas.gridSize;
  while (g * v.zoom < 12) g *= 2;
  const step = g * v.zoom * dpr; // device px between grid points
  const dark = isDarkColor(doc.canvas.background); // a light grid on a dark canvas
  const key = `${doc.canvas.grid}|${step.toFixed(2)}|${dpr}|${dark}`;
  let tile = gridTiles.get(key);
  if (!tile) {
    const n = Math.max(2, Math.round(step));
    tile = document.createElement('canvas');
    tile.width = tile.height = n;
    const t = tile.getContext('2d')!;
    t.fillStyle = t.strokeStyle = dark ? 'rgba(220,226,240,0.22)' : 'rgba(100,100,120,0.24)';
    if (doc.canvas.grid === 'dots') { const r = Math.max(0.9, 1.1 * dpr); t.fillRect(0, 0, r, r); }
    else { t.globalAlpha = 0.5; t.fillRect(0, 0, n, 1); t.fillRect(0, 0, 1, n); }
    if (gridTiles.size > 40) gridTiles.clear();
    gridTiles.set(key, tile);
  }
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return;
  const scale = step / tile.width;
  const ox = ((-v.x * v.zoom * dpr) % step + step) % step, oy = ((-v.y * v.zoom * dpr) % step + step) % step;
  pat.setTransform(new DOMMatrix([scale, 0, 0, scale, ox, oy]));
  ctx.save();
  ctx.fillStyle = pat;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

/** Is a #rrggbb colour dark (so a light grid shows on it)? */
function isDarkColor(c: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c.trim());
  if (!m) return false;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4;
}

/** Outlines over an AI draft: green = added, amber = changed, red dashed = removed (where it was). */
function drawDraftMarks(ctx: CanvasRenderingContext2D, draft: { doc: FlowDocument; diff: PageDiff }, view: { x: number; y: number; zoom: number }, dpr: number) {
  const k = view.zoom * dpr, pad = 6 / view.zoom;
  const rect = (b: { x: number; y: number; w: number; h: number }, colour: string, dash: number[]) => {
    ctx.save();
    ctx.strokeStyle = colour; ctx.lineWidth = 2 * dpr; ctx.setLineDash(dash.map((x) => x * dpr));
    ctx.strokeRect((b.x - pad - view.x) * k, (b.y - pad - view.y) * k, (b.w + 2 * pad) * k, (b.h + 2 * pad) * k);
    ctx.restore();
  };
  const bounds = (id: string) => {
    const e = draft.doc.elements.find((x) => x.id === id);
    if (!e) return null;
    if (e.type !== 'connector') return elementBounds(draft.doc, e);
    const pts = connectorPath(e, makeLookup(draft.doc, null)).pts;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  for (const r of draft.diff.removed) if (r.bounds) rect(r.bounds, '#e03131', [6, 4]);
  for (const c of draft.diff.changed) { const b = bounds(c.id); if (b) rect(b, '#f08c00', []); }
  for (const id of draft.diff.added) { const b = bounds(id); if (b) rect(b, '#2f9e44', []); }
}
