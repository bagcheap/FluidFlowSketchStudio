// Drawing sequence diagrams by hand (toolbar ▸ Sequence): the same pieces the Mermaid importer makes.
// A participant is a box with a lifeline: a dashed line attached to the box at its bottom edge and at a point below
// it. Messages are arrows attached to two participants at one height, so they stay on the lifelines when the
// participants move. Pure document functions; the canvas gestures call them.
import type { AnimationSettings, BoxElement, ConnectorElement, ContainerElement, DiagramElement, Endpoint, FlowDocument, Point, ToolStyle } from '../model/types';
import { baseFields, makeConnector, makeShape } from '../model/defaults';
import { isLifeline } from '../editor/hitTest';
import { BAR_W, makeLookup, playSchedule } from '../engine/render';
import { connectorPath } from '../engine/connectors';
import { cmpKey, joinStep, keyText, labelKey, parseKey, responseKey, setActive, setLeg } from '../model/playlist';
import { resolveConnectorAnim } from '../engine/animation';

export { BAR_W };

export const SEQ_BOX = { w: 130, h: 50 };
export const SELF_H = 56; // height of a message to itself (a loop out to the right)
const NEW_LIFELINE = 360; // length of the first participant's lifeline
const BELOW_LAST = 40; // lifelines reach this far below the lowest message

/** A participant's lifeline, from the bottom of its box down to `bottom` (canvas y). */
export function lifelineFor(box: BoxElement, bottom: number, line: ToolStyle): ConnectorElement {
  const c = makeConnector({ x: 0, y: 0, elementId: box.id, anchor: { x: 0.5, y: 1 } }, onLifeline(box, bottom), line);
  c.routing = 'straight'; c.startHead = 'none'; c.endHead = 'none';
  c.style = { ...c.style, strokeStyle: 'dashed', strokeWidth: 1.5, stroke: '#868e96' };
  c.anim = { mode: 'none' };
  return c;
}

/** The point on a participant's lifeline at canvas height `y`. */
export function onLifeline(box: BoxElement, y: number): Endpoint {
  return { x: box.x + box.w / 2, y, elementId: box.id, anchor: { x: 0.5, y: (y - box.y) / Math.max(1, box.h) } };
}

export interface Participant { box: BoxElement; lifeline: ConnectorElement }

/** The participants on the page: boxes with a lifeline. */
export function participantsOf(doc: FlowDocument): Participant[] {
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const out: Participant[] = [];
  for (const e of doc.elements) {
    if (!isLifeline(e)) continue;
    const box = byId.get(e.start.elementId!);
    if (box && box.type !== 'connector') out.push({ box, lifeline: e });
  }
  return out;
}

/** The participant whose lifeline column (anywhere below its box, even past the lifeline's end) is under `p`. */
export function columnAt(doc: FlowDocument, p: Point, zoom: number, exclude?: string): Participant | null {
  const tol = 12 / zoom;
  let best: Participant | null = null, bd = Infinity;
  for (const pt of participantsOf(doc)) {
    const { box } = pt;
    if (box.id === exclude || box.rotation) continue;
    const d = Math.abs(p.x - (box.x + box.w / 2));
    if (d <= tol && p.y > box.y + box.h && d < bd) { best = pt; bd = d; }
  }
  return best;
}

/** Make the given participants' lifelines reach at least `y` (plus a little room below). */
export function extendLifelines(doc: FlowDocument, boxIds: string[], y: number): FlowDocument {
  const want = new Set(boxIds);
  return {
    ...doc,
    elements: doc.elements.map((e) => {
      if (!isLifeline(e) || !want.has(e.start.elementId!)) return e;
      const box = doc.elements.find((b) => b.id === e.start.elementId) as BoxElement | undefined;
      if (!box) return e;
      const end = box.y + (e.end.anchor?.y ?? 1) * box.h;
      return end >= y + BELOW_LAST ? e : { ...e, end: onLifeline(box, y + BELOW_LAST) };
    }),
  };
}

/**
 * Add a participant (box, or a pill for an actor) with its lifeline, centred on `at`. With others on the page it
 * lines up with them: same top, a lifeline as long as theirs, and never on top of another participant.
 */
export function addParticipant(doc: FlowDocument, at: Point, actor: boolean, tool: ToolStyle, line: ToolStyle): { doc: FlowDocument; id: string } {
  const others = participantsOf(doc);
  const { w, h } = SEQ_BOX;
  const y = others.length ? Math.min(...others.map((o) => o.box.y)) : at.y - h / 2;
  let x = at.x - w / 2;
  // step right past any participant this would overlap
  for (let guard = 0; guard < others.length + 1; guard++) {
    const hit = others.find((o) => x < o.box.x + o.box.w + 20 && x + w + 20 > o.box.x);
    if (!hit) break;
    x = hit.box.x + hit.box.w + 70;
  }
  const box = { ...makeShape(actor ? 'pill' : 'rectangle', x, y, w, h, tool), anim: { mode: 'off' as const } };
  const bottom = others.length ? Math.max(...others.map((o) => o.box.y + (o.lifeline.end.anchor?.y ?? 1) * o.box.h)) : y + h + NEW_LIFELINE;
  const lifeline = lifelineFor(box, bottom, line);
  return { doc: { ...doc, elements: [...doc.elements, lifeline, box] }, id: box.id };
}

/** A highlight travels the way its arrow points: out and back on a two-headed arrow; otherwise a remembered round trip becomes one-way. */
export function flowDirection(c: Pick<ConnectorElement, 'anim' | 'startHead' | 'endHead'>): ConnectorElement['anim'] {
  if (c.startHead !== 'none' && c.endHead !== 'none') return { ...c.anim, direction: 'roundTrip' }; // heads at both ends: out and back
  return c.anim?.direction === 'roundTrip' ? { ...c.anim, direction: 'forward' } : c.anim;
}

/** Style a message arrow between two participants: straight and level, label above; or a loop for a self-message. */
export function asMessage(c: ConnectorElement, from: BoxElement, to: BoxElement): ConnectorElement {
  const self = from.id === to.id;
  const dx = to.x + to.w / 2 - (from.x + from.w / 2);
  return {
    ...c,
    routing: self ? 'curved' : 'straight',
    curvature: self ? -1 : 0, // a loop out to the right
    labelPos: 0.5,
    anim: flowDirection(c), // a message flows from sender to receiver (out and back if it has two heads), whatever the arrow tool remembers
    labelOffset: self ? -(c.text.length * c.textStyle.fontSize * 0.275 + 40) : dx >= 0 ? -14 : 14, // above the arrow; beside a loop
  };
}

/** A message from one participant to another at height `y` (lifelines grow to reach it). */
export function addMessage(doc: FlowDocument, from: BoxElement, to: BoxElement, y: number, tool: ToolStyle): { doc: FlowDocument; id: string } {
  const fx = from.x + from.w / 2, tx = to.x + to.w / 2;
  const start = messageEnd(from, y, activeLevel(doc, from, y), tx), end = messageEnd(to, y, activeLevel(doc, to, y), fx);
  const c = asMessage(makeConnector(start, end, tool), from, to);
  return { doc: extendLifelines({ ...doc, elements: [...doc.elements, c] }, [from.id, to.id], y), id: c.id };
}

/** A message from a participant to itself, starting at height `y`. */
export function addSelfMessage(doc: FlowDocument, box: BoxElement, y: number, tool: ToolStyle): { doc: FlowDocument; id: string } {
  const right = (yy: number) => messageEnd(box, yy, activeLevel(doc, box, yy), Infinity); // the right edge of an active bar
  const c = asMessage(makeConnector(right(y), right(y + SELF_H), tool), box, box);
  return { doc: extendLifelines({ ...doc, elements: [...doc.elements, c] }, [box.id], y + SELF_H), id: c.id };
}

/** A block frame (loop, alt, opt…): a see-through titled container. Sits behind everything, so it never hides arrows. */
export function makeFrame(x: number, y: number, w: number, h: number, tool: ToolStyle, title = 'loop'): ContainerElement {
  return {
    ...baseFields(tool), type: 'container', x, y, w, h, text: title, members: [], anim: { mode: 'off' },
    style: { ...tool.style }, textStyle: { ...tool.textStyle },
  };
}

/** Put a frame at the back of the page. */
export function addFrameBehind(doc: FlowDocument, frame: DiagramElement): FlowDocument {
  return { ...doc, elements: [frame, ...doc.elements.filter((e) => e.id !== frame.id)] };
}

// ---- activation bars -------------------------------------------------------------------------------------------

/** How far each nested activation bar shifts right (UML style); the bar width is BAR_W from the renderer. */
const NEST_SHIFT = 6;
export const MIN_BAR = 20;

const barX = (box: BoxElement, level: number) => 0.5 + (level * NEST_SHIFT) / Math.max(1, box.w);

/** An activation bar on a participant's lifeline from y0 to y1 (canvas y); `level` 0 = on the lifeline, 1+ nested. */
export function makeBar(box: BoxElement, y0: number, y1: number, level: number, tool: ToolStyle): ConnectorElement {
  const top = Math.min(y0, y1), bottom = Math.max(y0, y1, top + MIN_BAR);
  const ax = barX(box, level);
  const c = makeConnector(
    { x: 0, y: 0, elementId: box.id, anchor: { x: ax, y: (top - box.y) / Math.max(1, box.h) } },
    { x: 0, y: 0, elementId: box.id, anchor: { x: ax, y: (bottom - box.y) / Math.max(1, box.h) } },
    tool,
  );
  return { ...c, bar: true, routing: 'straight', startHead: 'none', endHead: 'none', anim: { mode: 'none' }, text: '' };
}

/** The activation bars on a participant: their top and bottom (canvas y) and nesting level. */
export function barsOn(doc: FlowDocument, box: BoxElement): { c: ConnectorElement; y0: number; y1: number; level: number }[] {
  return doc.elements.flatMap((e) => {
    if (e.type !== 'connector' || !e.bar || e.start.elementId !== box.id || !e.start.anchor || !e.end.anchor) return [];
    const ya = box.y + e.start.anchor.y * box.h, yb = box.y + e.end.anchor.y * box.h;
    return [{ c: e, y0: Math.min(ya, yb), y1: Math.max(ya, yb), level: Math.round(((e.start.anchor.x - 0.5) * box.w) / NEST_SHIFT) }];
  });
}

/** How many activation bars cover height `y` on this participant (0 = none). */
export function activeLevel(doc: FlowDocument, box: BoxElement, y: number): number {
  return barsOn(doc, box).filter((b) => y >= b.y0 - 0.5 && y <= b.y1 + 0.5).length;
}

/**
 * Where a message touches a participant at height `y`: on the lifeline, or, while an activation bar is active
 * there, on the edge of the (innermost) bar facing the other end of the message.
 */
export function messageEnd(box: BoxElement, y: number, level: number, towardX: number): Endpoint {
  const p = onLifeline(box, y);
  if (level <= 0) return p;
  const cx = box.x + box.w / 2 + (level - 1) * NEST_SHIFT; // the innermost bar's centre
  const x = towardX >= cx ? cx + BAR_W / 2 : cx - BAR_W / 2;
  return { ...p, x, anchor: { x: (x - box.x) / Math.max(1, box.w), y: p.anchor!.y } };
}

/** Next free nesting level for a new bar on this participant from y0 to y1 (overlapping bars stack to the right). */
export function nextBarLevel(doc: FlowDocument, box: BoxElement, y0: number, y1: number): number {
  const top = Math.min(y0, y1), bottom = Math.max(y0, y1);
  const used = new Set(barsOn(doc, box).filter((b) => b.y0 < bottom && b.y1 > top).map((b) => b.level));
  let l = 0;
  while (used.has(l)) l++;
  return l;
}

/** Add an activation bar on a participant (nesting next to overlapping ones); lifelines grow to reach it. */
export function addBar(doc: FlowDocument, box: BoxElement, y0: number, y1: number, tool: ToolStyle): { doc: FlowDocument; id: string } {
  const c = makeBar(box, y0, y1, nextBarLevel(doc, box, y0, y1), tool);
  // just above the lifeline: bars sit on top of it, under the messages
  const life = doc.elements.findIndex((e) => isLifeline(e) && e.start.elementId === box.id);
  const els = [...doc.elements];
  els.splice(life >= 0 ? life + 1 : els.length, 0, c);
  return { doc: extendLifelines({ ...doc, elements: els }, [box.id], Math.max(y0, y1, Math.min(y0, y1) + MIN_BAR)), id: c.id };
}

// ---- message-by-message playback -------------------------------------------------------------------------------

/** The messages of the sequence diagram(s) on the page: arrows with both ends on participants (not lifelines or bars). */
export function messagesOf(doc: FlowDocument): ConnectorElement[] {
  const parts = new Set(participantsOf(doc).map((p) => p.box.id));
  const notLifeline = (e: DiagramElement): boolean => !isLifeline(e); // a plain boolean, not a type guard
  return doc.elements.filter((e): e is ConnectorElement =>
    e.type === 'connector' && !e.bar && notLifeline(e) && !!e.start.elementId && !!e.end.elementId
    && parts.has(e.start.elementId) && parts.has(e.end.elementId));
}

/** Top-to-bottom order (then left to right) of the given arrows, by where they start. */
export function inReadingOrder(doc: FlowDocument, arrows: ConnectorElement[]): ConnectorElement[] {
  const look = makeLookup(doc, null);
  const at = new Map(arrows.map((c) => [c.id, connectorPath(c, look).pts[0] ?? { x: 0, y: 0 }]));
  return [...arrows].sort((a, b) => at.get(a.id)!.y - at.get(b.id)!.y || at.get(a.id)!.x - at.get(b.id)!.x);
}

/** An arrow in the playlist: it has a request step and is in the playlist. */
const playing = (e: DiagramElement): e is ConnectorElement => e.type === 'connector' && !e.bar && !!e.seq?.on && !!e.seq.f;

/**
 * Message-by-message playback: each arrow gets its own step, in reading order, so they light up one after another.
 * Returns the number of steps. Arrows elsewhere on the page keep their numbers (an equal step plays together).
 */
export function setPlayOrder(doc: FlowDocument, ids: string[]): { doc: FlowDocument; steps: number } {
  const want = new Set(ids);
  const arrows = inReadingOrder(doc, doc.elements.filter((e): e is ConnectorElement => e.type === 'connector' && want.has(e.id) && !e.bar && !e.locked && !isLifeline(e)));
  if (!arrows.length) return { doc, steps: 0 };
  return { doc: writeKeys(doc, new Map(arrows.map((c, i) => [c.id, [i + 1]])), { travel: true }), steps: arrows.length };
}

/** The playlist on this page: each step's arrows, in step order (arrows with the same step play together). */
function groupsOf(doc: FlowDocument): { key: number[]; ids: string[] }[] {
  const byKey = new Map<string, { key: number[]; ids: string[] }>();
  for (const e of doc.elements) {
    if (!playing(e)) continue;
    const k = keyText(e.seq!.f!);
    const g = byKey.get(k) ?? { key: e.seq!.f!, ids: [] };
    g.ids.push(e.id);
    byKey.set(k, g);
  }
  return [...byKey.values()].sort((a, b) => cmpKey(a.key, b.key));
}

/** The playlist as steps: each step's arrow ids, in step order. Empty when nothing is in the playlist. */
export function readPlaySteps(doc: FlowDocument): string[][] {
  return groupsOf(doc).map((g) => g.ids);
}

/**
 * An arrow as it plays in the playlist: a travelling highlight, out and back if it has two heads, otherwise the way it
 * points (whatever the arrow tool remembers).
 */
const asPlaying = (c: ConnectorElement): ConnectorElement => ({ ...c, anim: { ...flowDirection(c), mode: 'travel' as const } });

/**
 * Write playlist numbers: each arrow in `keys` gets its step (equal steps play together; a response that no longer
 * comes after its request is dropped). Locked arrows are left alone. `reset`: arrows not in `keys` lose their numbers
 * and keep their own animation. `travel`: the arrows in `keys` are set to play as travelling highlights (as they
 * always have in a play order).
 */
export function writeKeys(doc: FlowDocument, keys: Map<string, number[]>, opts: { reset?: boolean; travel?: boolean } = {}): FlowDocument {
  let changed = false;
  const elements = doc.elements.map((e): DiagramElement => {
    if (e.type !== 'connector' || e.bar || e.locked) return e;
    const key = keys.get(e.id);
    if (key) {
      changed = true;
      const b = e.seq?.b && cmpKey(e.seq.b, key) > 0 ? e.seq.b : undefined;
      const placed: ConnectorElement = { ...e, seq: { on: true, f: key, ...(b ? { b } : {}) } };
      return opts.travel ? asPlaying(placed) : placed;
    }
    if (opts.reset && e.seq) {
      changed = true;
      const { seq: _s, ...rest } = e;
      void _s;
      return rest;
    }
    return e;
  });
  return changed ? { ...doc, elements } : doc;
}

/**
 * The step of each arrow in a list of steps (groups of arrow ids, in play order): a group with a label number takes
 * that number; a group without one follows the step before it as a sub-step (8, then 8.1, 8.2…).
 */
export function keysOfGroups(doc: FlowDocument, groups: string[][]): Map<string, number[]> {
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const out = new Map<string, number[]>();
  let prev: number[] | null = null;
  for (const g of groups) {
    let key: number[] | null = null;
    for (const id of g) {
      const e = byId.get(id);
      const k = e?.type === 'connector' ? labelKey(e.text) : null;
      if (k) { key = k; break; }
    }
    if (!key) key = !prev ? [1] : prev.length > 1 ? [prev[0], prev[1] + 1] : [prev[0], 1];
    for (const id of g) out.set(id, key);
    prev = key;
  }
  return out;
}

/**
 * Click in "Set play order": an arrow in the playlist comes out (later steps close up); otherwise it joins the last
 * step (Shift) or takes its own next step. `error` says why nothing changed.
 */
export function togglePlay(doc: FlowDocument, id: string, together: boolean): { doc: FlowDocument; error?: string } {
  const e = doc.elements.find((x) => x.id === id);
  if (e?.type !== 'connector') return { doc };
  if (playing(e)) return { doc: { ...doc, elements: setActive(doc.elements, id, false).elements } };
  const groups = groupsOf(doc);
  const r = together && groups.length ? joinStep(doc.elements, id, groups[groups.length - 1].key) : setActive(doc.elements, id, true);
  // the arrow now plays as a travelling highlight, as every arrow in a play order does
  const elements = r.elements.map((x) => (x.id === id && x.type === 'connector' && x.seq?.on && x.seq.f ? asPlaying(x) : x));
  return { doc: { ...doc, elements }, error: r.error };
}

/** What each arrow in the playlist is called: its step ("4"), with a letter when it plays with others ("4a", "4b"). */
export function playStepLabels(doc: FlowDocument): Map<string, string> {
  const out = new Map<string, string>();
  for (const g of groupsOf(doc)) {
    const text = keyText(g.key);
    g.ids.forEach((id, i) => out.set(id, g.ids.length > 1 && i < 26 ? `${text}${String.fromCharCode(97 + i)}` : text));
  }
  return out;
}

/**
 * The step number at the start of an arrow's label: "8a. Live MS Graph…" → { n: 8, sub: 'a', depth: 0 };
 * "3) Ask" → { n: 3, sub: '', depth: 0 }; "8a.1. Query SPO" → { n: 8, sub: 'a', depth: 1, path: '.1' } (a dotted
 * sub-step). The number must be followed by an optional letter, any ".1"-style levels, and then a full stop, bracket,
 * colon, dash, space or the end, so "2FA check" or "v2 API" don't count. Up to 999.
 */
export function labelStep(text: string): { n: number; sub: string; depth: number; path: string } | null {
  const m = /^\s*(\d{1,3})([a-z]?)((?:\.\d{1,3}[a-z]?){0,5})(?=$|[\s.):\-])/i.exec(text);
  if (!m) return null;
  const path = m[3].toLowerCase();
  return { n: Number(m[1]), sub: m[2].toLowerCase(), depth: (path.match(/\./g) ?? []).length, path };
}

/**
 * A play order from the arrows' labels: numbered arrows play in number order, arrows with the same number play
 * together (8a, 8b, 8c), and dotted sub-steps (8a.1, 8a.2…) play together right after them, before 9. An arrow without a number follows the arrow before it (`withFollowers`); one with nothing
 * numbered leading in isn't in the order.
 */
export function labelSteps(doc: FlowDocument): string[][] {
  return withFollowers(doc, numberedSteps(doc));
}

/** The numbered arrows alone, in label order (no followers). */
export function numberedSteps(doc: FlowDocument): string[][] {
  const notLifeline = (e: DiagramElement): boolean => !isLifeline(e);
  // one step per number and dotted level: 8a, 8b together; then 8a.1, 8a.2… together; then 9
  const byKey = new Map<string, { n: number; depth: number; arrows: { id: string; order: string }[] }>();
  for (const e of doc.elements) {
    if (e.type !== 'connector' || e.bar || e.locked || !notLifeline(e)) continue;
    const s = labelStep(e.text);
    if (!s) continue;
    const k = `${s.n}:${s.depth}`;
    const g = byKey.get(k) ?? { n: s.n, depth: s.depth, arrows: [] };
    g.arrows.push({ id: e.id, order: `${s.sub}${s.path.replace(/\d+/g, (d) => d.padStart(3, '0'))}` });
    byKey.set(k, g);
  }
  return [...byKey.values()].sort((a, b) => a.n - b.n || a.depth - b.depth).map((g) => g.arrows.sort((x, y) => x.order.localeCompare(y.order)).map((x) => x.id));
}

/**
 * Arrows not in the order follow the arrow before them: an arrow starting from a shape that an arrow in step k leads
 * into (the end it points at; either end of a two-headed arrow) plays in a step of its own right after step k, together
 * with any others that follow step k. The earliest such step wins; chains (an unnumbered arrow after another) follow
 * on in turn. Arrows with nothing in the order leading in stay out of it.
 */
export function withFollowers(doc: FlowDocument, steps: string[][], only?: Set<string>): string[][] {
  const notLifeline = (e: DiagramElement): boolean => !isLifeline(e);
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const out = steps.map((g) => [...g]);
  const placed = new Set(out.flat());
  /** The shapes an arrow leads into. */
  const into = (c: ConnectorElement): string[] => {
    const r: string[] = [];
    if (c.end.elementId && (c.endHead !== 'none' || c.startHead === 'none')) r.push(c.end.elementId);
    if (c.start.elementId && c.startHead !== 'none') r.push(c.start.elementId);
    return r;
  };
  /** The shapes an arrow starts from (either end of a two-headed arrow). */
  const from = (c: ConnectorElement): string[] => {
    const r: string[] = [];
    if (c.start.elementId) r.push(c.start.elementId);
    if (c.end.elementId && c.startHead !== 'none' && c.endHead !== 'none') r.push(c.end.elementId);
    return r;
  };
  let free = doc.elements.filter((e): e is ConnectorElement => e.type === 'connector' && !e.bar && !e.locked && notLifeline(e) && !placed.has(e.id) && (!only || only.has(e.id)) && !!e.start.elementId && !!e.end.elementId && e.start.elementId !== e.end.elementId);
  for (let pass = 0; pass < 100 && free.length; pass++) {
    // the earliest step leading into each free arrow's start
    const reach = new Map<string, number>(); // shape id -> earliest step leading into it
    out.forEach((g, k) => g.forEach((id) => { const c = byId.get(id); if (c?.type === 'connector') for (const s of into(c)) if (!reach.has(s)) reach.set(s, k); }));
    const after = new Map<number, string[]>();
    const left: ConnectorElement[] = [];
    for (const c of free) {
      const ks = from(c).map((s) => reach.get(s)).filter((k): k is number => k !== undefined);
      if (!ks.length) { left.push(c); continue; }
      const k = Math.min(...ks);
      after.set(k, [...(after.get(k) ?? []), c.id]);
    }
    if (!after.size) break;
    for (const k of [...after.keys()].sort((a, b) => b - a)) out.splice(k + 1, 0, after.get(k)!);
    free = left;
  }
  return out;
}

/** Take arrows out of the playlist for good: their numbers are removed and they keep their own animation. */
export function clearPlayOrder(doc: FlowDocument, ids: string[]): FlowDocument {
  const want = new Set(ids);
  return {
    ...doc,
    elements: doc.elements.map((e) => {
      if (!want.has(e.id) || e.type !== 'connector' || e.locked || !e.seq) return e;
      const { seq: _s, ...rest } = e;
      void _s;
      return rest;
    }),
  };
}

// ---- keeping step numbers tidy ------------------------------------------------------------------------------------

/** Arrows whose labels can carry step numbers (not lifelines, activation bars or locked arrows). */
function steppable(e: DiagramElement): e is ConnectorElement {
  return e.type === 'connector' && !e.bar && !e.locked && !isLifeline(e);
}

/** The label with its leading step number (and letter) replaced; dotted levels and the rest are kept. */
function withTop(text: string, top: string): string {
  return text.replace(/^(\s*)\d{1,3}[a-z]?/i, (_m, sp: string) => `${sp}${top}`);
}

/**
 * The label order for keeping an existing order up to date: numbered arrows by number, and arrows without a number
 * only if they are already in the order (they keep following the arrow before them). Anything else (an arrow just
 * drawn, or labelled without a clear number) isn't placed, so it plays after the order. `drop` leaves arrows out
 * of the followers (one whose number was just removed goes to the end).
 */
export function labelStepsKeeping(doc: FlowDocument, drop: string[] = []): string[][] {
  const placed = new Set(doc.elements.filter((e) => playing(e) && !drop.includes(e.id)).map((e) => e.id));
  return withFollowers(doc, numberedSteps(doc), placed);
}

/**
 * Do the play windows on this page match the order the labels give (`labelStepsKeeping`)? Order inside a step
 * doesn't matter; arrows not in the order (one just drawn, not labelled yet) don't count against it.
 */
export function orderFollowsLabels(doc: FlowDocument): boolean {
  const played = readPlaySteps(doc);
  if (!played.length) return false;
  const want = labelStepsKeeping(doc);
  const key = (s: string[][]) => s.map((g) => [...g].sort().join(',')).join('|');
  return key(played) === key(want);
}

/**
 * Typing a plain step number that another arrow already has ("7b" → "8" while another arrow is "8") makes room for it,
 * like a numbered list: every other arrow numbered 8 or more moves up by one (8 → 9, 8a.1 → 9a.1, 9 → 10…). Nothing
 * moves when the number didn't change ("7a" → "7"), when it has a letter ("8a" joins step 8), or when no other arrow
 * has it. Returns the arrows renumbered.
 */
export function makeRoomForStep(doc: FlowDocument, id: string, oldText: string, newText: string): { doc: FlowDocument; shifted: number } {
  const now = labelStep(newText), was = labelStep(oldText);
  if (!now || now.sub || now.depth || (was && was.n === now.n)) return { doc, shifted: 0 };
  const N = now.n;
  const others = doc.elements.filter((e): e is ConnectorElement => steppable(e) && e.id !== id);
  if (!others.some((e) => labelStep(e.text)?.n === N)) return { doc, shifted: 0 };
  let shifted = 0;
  const elements = doc.elements.map((e) => {
    if (e.id === id || !steppable(e)) return e;
    const s = labelStep(e.text);
    if (!s || s.n < N || s.n >= 999) return e;
    shifted++;
    return { ...e, text: withTop(e.text, `${s.n + 1}${s.sub}`) };
  });
  return { doc: { ...doc, elements }, shifted };
}

/**
 * Renumber the arrows' labels to match the play order (or, with none set, the label order): numbered arrows in each
 * step get 1, 2, 3… in turn, with letters when a step has several (4a, 4b); dotted sub-steps keep their levels under
 * their parent's new number (8a.1 → 7a.1). Arrows without a number keep their labels and add no number. Locked arrows
 * aren't changed. Returns how many labels changed.
 */
export function renumberSteps(doc: FlowDocument): { doc: FlowDocument; changed: number } {
  const steps = readPlaySteps(doc).length ? readPlaySteps(doc) : labelSteps(doc);
  const byId = new Map(doc.elements.map((e) => [e.id, e]));
  const newText = new Map<string, string>();
  const keyOf = new Map<string, number[]>(); // the playlist numbers to match the new labels
  const tops = new Map<string, string>(); // old "8a" -> new "7a"
  const firstOf = new Map<number, number>(); // old 8 -> new 7
  let k = 0;
  const deeper: { c: ConnectorElement; s: NonNullable<ReturnType<typeof labelStep>> }[] = [];
  for (const g of steps) {
    const top = g.map((id) => byId.get(id)).filter((e): e is ConnectorElement => !!e && steppable(e))
      .map((c) => ({ c, s: labelStep(c.text) })).filter((x): x is { c: ConnectorElement; s: NonNullable<ReturnType<typeof labelStep>> } => !!x.s);
    const level0 = top.filter((x) => x.s.depth === 0);
    deeper.push(...top.filter((x) => x.s.depth > 0));
    if (!level0.length) continue;
    k++;
    level0.forEach((x, i) => {
      const t = `${k}${level0.length > 1 && i < 26 ? String.fromCharCode(97 + i) : ''}`;
      if (!tops.has(`${x.s.n}${x.s.sub}`)) tops.set(`${x.s.n}${x.s.sub}`, t);
      if (!firstOf.has(x.s.n)) firstOf.set(x.s.n, k);
      newText.set(x.c.id, withTop(x.c.text, t));
      keyOf.set(x.c.id, [k]);
    });
  }
  for (const { c, s } of deeper) {
    const t = tops.get(`${s.n}${s.sub}`) ?? (firstOf.has(s.n) ? `${firstOf.get(s.n)}${s.sub}` : null);
    if (t) {
      newText.set(c.id, withTop(c.text, t));
      keyOf.set(c.id, [Number.parseInt(t, 10), ...s.path.split('.').filter(Boolean).map((p) => Number.parseInt(p, 10))]);
    }
  }
  let changed = 0;
  const elements = doc.elements.map((e) => {
    const t = newText.get(e.id);
    if (t === undefined || t === e.text || e.type !== 'connector') return e;
    changed++;
    return { ...e, text: t };
  });
  return { doc: writeKeys({ ...doc, elements }, keyOf), changed };
}

/**
 * Step numbers in `gone` that no arrow has any more close up, like a numbered list: every arrow numbered above a gap
 * moves down by one per gap below it (with 3 gone: 4 → 3, 4a.1 → 3a.1, 5 → 4…). A number some arrow still has (3a
 * left after 3b was deleted) isn't a gap. `except` (the arrow being edited) keeps the number typed for it.
 */
export function closeStepGaps(doc: FlowDocument, gone: number[], except?: string): { doc: FlowDocument; shifted: number } {
  const present = new Set(doc.elements.filter(steppable).map((e) => labelStep(e.text)?.n).filter((n): n is number => n !== undefined));
  const gaps = [...new Set(gone)].filter((g) => !present.has(g)).sort((a, b) => a - b);
  if (!gaps.length) return { doc, shifted: 0 };
  let shifted = 0;
  const elements = doc.elements.map((e) => {
    if (e.id === except || !steppable(e)) return e;
    const s = labelStep(e.text);
    const by = s ? gaps.filter((g) => g < s.n).length : 0;
    if (!s || !by) return e;
    shifted++;
    return { ...e, text: withTop(e.text, `${s.n - by}${s.sub}`) };
  });
  return { doc: { ...doc, elements }, shifted };
}

/** The step numbers of arrows in `before` that aren't in `after` (deleted). */
export function deletedStepNumbers(before: FlowDocument, after: FlowDocument): number[] {
  const still = new Set(after.elements.map((e) => e.id));
  return before.elements.filter((e) => steppable(e) && !still.has(e.id)).map((e) => labelStep((e as ConnectorElement).text)?.n).filter((n): n is number => n !== undefined);
}

/**
 * An arrow's label changed from `oldText` to `newText`: its old number closes up if no other arrow has it (removing
 * "3." makes 4 the new 3), then the new number makes room if it's taken (`makeRoomForStep`). Together that reads like
 * moving an item in a numbered list. Returns how many other arrows were renumbered.
 */
export function renumberForEdit(doc: FlowDocument, id: string, oldText: string, newText: string): { doc: FlowDocument; shifted: number } {
  const was = labelStep(oldText), now = labelStep(newText);
  let d = doc, shifted = 0;
  if (was && was.depth === 0 && now?.n !== was.n) ({ doc: d, shifted } = closeStepGaps(d, [was.n], id));
  const r = makeRoomForStep(d, id, oldText, newText);
  return { doc: r.doc, shifted: shifted + r.shifted };
}

/**
 * Arrows playing one after another set the loop length: long enough for every step at the shared arrow speed (more or
 * longer arrows, a longer loop). Nothing changes when no arrow is in an order.
 */
export function fitLoopToPlay(d: FlowDocument): FlowDocument {
  const s = playSchedule(d).seconds;
  if (!s) return d;
  return { ...d, animation: { ...d.animation, duration: Math.min(120, Math.max(1, Math.ceil(s * 10) / 10)), loop: true, seamless: true } };
}

// ---- the playlist as edits happen ---------------------------------------------------------------------------------

/** Does this arrow animate (its own setting, or the document's)? One that doesn't never takes a step. */
const movesIn = (anim: AnimationSettings, c: ConnectorElement): boolean => !c.bar && resolveConnectorAnim(anim, c).mode !== 'none';
const hasPlaylist = (els: DiagramElement[]): boolean => els.some((e) => playing(e));
const numbersOf = (els: DiagramElement[]): Map<string, string> => new Map(els.flatMap((e) => (e.type === 'connector' ? [[e.id, JSON.stringify(e.seq ?? null)] as [string, string]] : [])));

/**
 * The labels that showed an arrow's old step number show its new one (digits only; a letter and the rest are kept). A
 * label that never matched the playlist is left alone. Only while labels can carry numbers (until labels are text only).
 */
export function followLabels(before: DiagramElement[], after: DiagramElement[]): DiagramElement[] {
  const was = new Map<string, number>();
  for (const e of before) if (e.type === 'connector' && e.seq?.f) was.set(e.id, e.seq.f[0]);
  return after.map((e) => {
    if (e.type !== 'connector' || !e.seq?.f || e.locked) return e;
    const old = was.get(e.id), now = e.seq.f[0];
    if (old === undefined || old === now) return e;
    const top = labelStep(e.text);
    if (!top || top.n !== old) return e;
    return { ...e, text: e.text.replace(/^(\s*)\d{1,3}/, `$1${now}`) };
  });
}

/**
 * Keep the playlist in step with an edit (the document store runs this after every edit; the rules are in
 * docs/design/play-order.md):
 *  - an arrow whose animation is turned off leaves the playlist (its numbers are kept); one turned back on rejoins it;
 *  - a new animated arrow joins the playlist after the arrow leading into it, when the page already has a playlist
 *    (on a page without one, arrows animate together as they always did);
 *  - when the playlist changed, the loop is fitted to it, and labels that showed an arrow's old step show the new one.
 */
export function finishPlaylist(before: FlowDocument, after: FlowDocument): FlowDocument {
  if (before.activePage !== after.activePage) return after;
  const was = new Map(before.elements.map((e) => [e.id, e]));
  let els = after.elements;
  const current = (id: string): ConnectorElement | undefined => els.find((e): e is ConnectorElement => e.id === id && e.type === 'connector');
  // animation turned off or back on
  for (const e of after.elements) {
    if (e.type !== 'connector' || e.bar || e.locked) continue;
    const prev = was.get(e.id);
    if (prev?.type !== 'connector') continue;
    const now = movesIn(after.animation, e), then = movesIn(before.animation, prev);
    const c = current(e.id);
    if (now === then || !c) continue;
    if (!now) { if (c.seq?.on && c.seq.f) els = setActive(els, e.id, false).elements; }
    else if (c.seq ? !c.seq.on : hasPlaylist(els)) els = setActive(els, e.id, true).elements;
  }
  // new animated arrows join the playlist (when there is one to join)
  for (const e of after.elements) {
    if (e.type !== 'connector' || e.bar || e.locked || was.has(e.id)) continue;
    const c = current(e.id);
    if (!c || c.seq || !movesIn(after.animation, c) || !hasPlaylist(els)) continue;
    els = setActive(els, e.id, true).elements;
  }
  // did the playlist change? (by these changes or by the caller's; new arrows that stay out of it don't count)
  const a = numbersOf(before.elements), b = numbersOf(els);
  const changed = [...new Set([...a.keys(), ...b.keys()])].some((id) => {
    const x = a.get(id) ?? 'null', y = b.get(id) ?? 'null';
    return x !== y && (x !== 'null' || y !== 'null');
  });
  if (!changed) return els === after.elements ? after : { ...after, elements: els };
  const fitted = fitLoopToPlay({ ...after, elements: els });
  return { ...fitted, elements: followLabels(before.elements, fitted.elements) };
}

/** Put arrows in the play order, or take them out (their numbers are kept). One that wouldn't animate becomes a travelling highlight. */
export function setInOrder(doc: FlowDocument, ids: string[], on: boolean): FlowDocument {
  let els = doc.elements;
  for (const id of ids) {
    const c = els.find((e): e is ConnectorElement => e.id === id && e.type === 'connector');
    if (!c || c.locked || c.bar) continue;
    if (on && !movesIn(doc.animation, c)) els = els.map((e) => (e.id === id ? asPlaying(c) : e));
    const r = setActive(els, id, on);
    if (!r.error) els = r.elements;
  }
  return els === doc.elements ? doc : { ...doc, elements: els };
}

/**
 * The Inspector's step field: a request step ("4", "8.1") for an arrow, or its response ("b"). An empty request step takes
 * the arrow out of the order. Moves the other steps to make room, or closes the gap left behind. `error` says why not.
 */
export function setStep(doc: FlowDocument, id: string, leg: 'f' | 'b', text: string): { doc: FlowDocument; error?: string } {
  const c = doc.elements.find((e): e is ConnectorElement => e.id === id && e.type === 'connector');
  if (!c) return { doc, error: 'That arrow is not on this page.' };
  if (leg === 'f' && !text.trim()) return { doc: setInOrder(doc, [id], false) };
  const k = text.trim() ? parseKey(text) : null;
  if (text.trim() && !k) return { doc, error: 'A step is a number like 4 or 8.1.' };
  let base = doc;
  if (leg === 'f') {
    base = setInOrder(doc, [id], true); // back in the order first (its old numbers return), then moved
  }
  const r = setLeg(base.elements, id, leg, k);
  if (r.error) return { doc, error: r.error };
  return { doc: { ...base, elements: r.elements } };
}

/** Add a response step to a round trip: the first step after the request that nothing uses (nothing shifts). */
export function addResponse(doc: FlowDocument, id: string): { doc: FlowDocument; error?: string } {
  const k = responseKey(doc.elements, id);
  if (!k) return { doc, error: 'Give the arrow its request step first: the response comes after it.' };
  const r = setLeg(doc.elements, id, 'b', k);
  return r.error ? { doc, error: r.error } : { doc: { ...doc, elements: r.elements } };
}

/** The note shown when pointing at an arrow: its steps, or that it isn't in the play order. */
export function orderNote(c: ConnectorElement): string {
  if (c.seq?.on && c.seq.f) return `F: ${keyText(c.seq.f)}${c.seq.b ? `; B: ${keyText(c.seq.b)}` : ''}`;
  if (c.seq?.f) return `Out of the play order (F: ${keyText(c.seq.f)})`;
  return 'Not in the play order';
}

