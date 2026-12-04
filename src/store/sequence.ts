// Drawing sequence diagrams by hand (toolbar ▸ Sequence): the same pieces the Mermaid importer makes.
// A participant is a box with a lifeline: a dashed line attached to the box at its bottom edge and at a point below
// it. Messages are arrows attached to two participants at one height, so they stay on the lifelines when the
// participants move. Pure document functions; the canvas gestures call them.
import type { AnimationSettings, BoxElement, ConnectorElement, ContainerElement, DiagramElement, Endpoint, FlowDocument, Point, SeqKey, ToolStyle } from '../model/types';
import { baseFields, makeConnector, makeShape } from '../model/defaults';
import { isLifeline } from '../editor/hitTest';
import { BAR_W, makeLookup, playSchedule } from '../engine/render';
import { connectorPath } from '../engine/connectors';
import { cmpKey, entriesOf, joinStep, keyText, labelKey, parseKey, responseKey, setActive, setLeg, stripNumber } from '../model/playlist';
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
/** At creation only (sequence messages and imports): two arrowheads make a message out and back. Not applied to existing arrows. */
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
 * Message-by-message playback: each arrow gets its own step, so they light up one after another. By default the arrows
 * are taken in reading order (top to bottom); `inGivenOrder` keeps the order of `ids` (a sequence diagram's messages come
 * in the order the text gives them). Returns the number of steps. Arrows elsewhere on the page keep their numbers.
 */
export function setPlayOrder(doc: FlowDocument, ids: string[], inGivenOrder = false): { doc: FlowDocument; steps: number } {
  const want = new Set(ids);
  const picked = doc.elements.filter((e): e is ConnectorElement => e.type === 'connector' && want.has(e.id) && !e.bar && !e.locked && !isLifeline(e));
  const arrows = inGivenOrder ? ids.map((id) => picked.find((c) => c.id === id)).filter((c): c is ConnectorElement => !!c) : inReadingOrder(doc, picked);
  if (!arrows.length) return { doc, steps: 0 };
  return { doc: writeKeys(doc, new Map(arrows.map((c, i) => [c.id, [i + 1]])), { travel: true }), steps: arrows.length };
}

/**
 * Mermaid import: arrows whose labels start with step numbers ("1. ask", "4a. up") play in that order, and the numbers
 * come out of their text (the play order holds them now). Only what the import added (elements of `after` that aren't
 * in `before`) is read, so the page's own play order stays as it is. With fewer than two numbered arrows nothing
 * changes: one number isn't an order.
 */
export function orderFromPrefixes(before: FlowDocument, after: FlowDocument): FlowDocument {
  const had = new Set(before.elements.map((e) => e.id));
  const doc = after;
  const want = new Set(doc.elements.filter((e) => !had.has(e.id)).map((e) => e.id));
  const sub: FlowDocument = { ...doc, elements: doc.elements.filter((e) => want.has(e.id)) };
  const numbered = new Set(numberedSteps(sub).flat());
  if (numbered.size < 2) return doc;
  const keys = keysOfGroups(sub, labelSteps(sub));
  const elements = doc.elements.map((e) => (e.type === 'connector' && numbered.has(e.id) ? { ...e, text: stripNumber(e.text) } : e));
  return writeKeys({ ...doc, elements }, keys, { travel: true });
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
// Putting an arrow in the order only makes it travel: its direction is its own setting, not its arrowheads'.
const asPlaying = (c: ConnectorElement): ConnectorElement => ({ ...c, anim: { ...c.anim, mode: 'travel' as const } });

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

/**
 * Arrows playing one after another set the loop length: long enough for every step at the shared arrow speed (more or
 * longer arrows, a longer loop). Nothing changes when no arrow is in an order.
 */
export function fitLoopToPlay(d: FlowDocument): FlowDocument {
  const s = playSchedule(d).seconds;
  if (!s) return d;
  return { ...d, animation: { ...d.animation, duration: Math.min(120, Math.max(1, Math.ceil(s * 10) / 10)), loop: true, seamless: true } };
}

/**
 * The loop follows the play order automatically: fit it when there is one, and return the same document when the loop
 * already fits (so a commit that changes nothing here adds no history step).
 */
export function fitLoopIfChanged(d: FlowDocument): FlowDocument {
  const f = fitLoopToPlay(d);
  const a = f.animation, b = d.animation;
  return a.duration === b.duration && a.loop === b.loop && a.seamless === b.seamless ? d : f;
}

// ---- the playlist as edits happen ---------------------------------------------------------------------------------

/** Does this arrow animate (its own setting, or the document's)? One that doesn't never takes a step. */
const movesIn = (anim: AnimationSettings, c: ConnectorElement): boolean => !c.bar && resolveConnectorAnim(anim, c).mode !== 'none';
const hasPlaylist = (els: DiagramElement[]): boolean => els.some((e) => playing(e));

/**
 * Keep the playlist in step with an edit (the document store runs this after every edit; the rules are in
 * docs/design/play-order.md):
 *  - an arrow whose animation is turned off leaves the playlist (its numbers are kept); one turned back on rejoins it;
 *  - a new animated arrow joins the playlist after the arrow leading into it, when the page already has a playlist
 *    (on a page without one, arrows animate together as they always did);
 *  - when the playlist changed, the loop is fitted to it. (Labels are text: they never change the order.)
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
  // the loop follows the order every time: the playlist itself, or anything that changes how long its arrows take
  return fitLoopIfChanged(els === after.elements ? after : { ...after, elements: els });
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
/**
 * Typing a step (request or response) that exactly one other arrow in the order already has on the same leg swaps the
 * two arrows' steps on that leg (5 and 8 trade places, nothing else moves). Returns null when it isn't a plain swap.
 */
function swapSteps(doc: FlowDocument, c: ConnectorElement, leg: 'f' | 'b', k: SeqKey): { doc: FlowDocument; error?: string } | null {
  const cur = c.seq?.[leg];
  if (!c.seq?.on || !c.seq.f || !cur || keyText(cur) === keyText(k)) return null;
  const same = entriesOf(doc.elements).filter((e) => e.id !== c.id && e.leg === leg && keyText(e.key) === keyText(k));
  if (same.length !== 1) return null;
  const other = doc.elements.find((e): e is ConnectorElement => e.id === same[0].id && e.type === 'connector');
  if (!other?.seq?.f || !other.seq[leg]) return null;
  if (leg === 'f') {
    if (c.seq.b && cmpKey(c.seq.b, k) <= 0) return { doc, error: 'Swapping would put this arrow\'s response before its request.' };
    if (other.seq.b && cmpKey(other.seq.b, cur) <= 0) return { doc, error: 'Swapping would put the other arrow\'s response before its request.' };
  } else {
    if (cmpKey(k, c.seq.f) <= 0) return { doc, error: 'A response comes after its request.' };
    if (cmpKey(cur, other.seq.f) <= 0) return { doc, error: 'Swapping would put the other arrow\'s response before its request.' };
  }
  const elements = doc.elements.map((e) => {
    if (e.id === c.id && e.type === 'connector') return { ...e, seq: { ...e.seq!, [leg]: k } };
    if (e.id === other.id && e.type === 'connector') return { ...e, seq: { ...e.seq!, [leg]: cur } };
    return e;
  });
  return { doc: { ...doc, elements } };
}

export function setStep(doc: FlowDocument, id: string, leg: 'f' | 'b', text: string): { doc: FlowDocument; error?: string } {
  const c = doc.elements.find((e): e is ConnectorElement => e.id === id && e.type === 'connector');
  if (!c) return { doc, error: 'That arrow is not on this page.' };
  if (leg === 'f' && !text.trim()) return { doc: setInOrder(doc, [id], false) };
  const k = text.trim() ? parseKey(text) : null;
  if (text.trim() && !k) return { doc, error: 'A step is a number like 4 or 8.1.' };
  if (k) {
    const swap = swapSteps(doc, c, leg, k);
    if (swap) return swap;
  }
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

