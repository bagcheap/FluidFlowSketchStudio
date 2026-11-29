// The playlist: which arrow plays when, stored as numbers on each arrow (see docs/design/play-order.md). Pure rules:
// numbering, making room, closing gaps, hiding and restoring, and the migration of files that stored the order as
// play windows and numbers in labels. Nothing here touches the editor or the renderer. Works on one page's elements.
import type { AnimationSettings, ArrowSeq, ConnectorElement, DiagramElement, FlowDocument, SeqKey } from './types';
import { resolveConnectorAnim } from '../engine/animation';

export const MAX_STEP = 9999;
export const MAX_DEPTH = 5; // sub-levels below a step

type Els = DiagramElement[];
type Leg = 'f' | 'b';
interface Skip { id: string; leg: Leg }
export interface Entry { id: string; leg: Leg; key: SeqKey }
export type LegResult = { elements: Els; error?: string };

/** Lexicographic order of keys: [8] < [8, 1] < [9]. */
export function cmpKey(a: SeqKey, b: SeqKey): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

/** "8", "8.1" → [8], [8, 1]; anything else (letters, empty, too big or too deep) → null. */
export function parseKey(text: string): SeqKey | null {
  const t = text.trim();
  if (!/^\d{1,4}(\.\d{1,4}){0,5}$/.test(t)) return null;
  return t.split('.').map(Number);
}

export const keyText = (k: SeqKey): string => k.join('.');

/** A key read from a file or input: whole numbers in range, one to MAX_DEPTH+1 levels. */
export function validKey(v: unknown): SeqKey | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_DEPTH + 1) return null;
  return v.every((x) => Number.isInteger(x) && x >= 0 && x <= MAX_STEP) ? [...v] : null;
}

const arrowsOf = (els: Els): ConnectorElement[] => els.filter((e): e is ConnectorElement => e.type === 'connector' && !e.bar);

/** Every playlist entry on this page (active arrows only), excluding one leg if asked. */
export function entriesOf(els: Els, skip?: Skip): Entry[] {
  const out: Entry[] = [];
  for (const c of arrowsOf(els)) {
    if (!c.seq?.on) continue;
    if (c.seq.f && !(skip && skip.id === c.id && skip.leg === 'f')) out.push({ id: c.id, leg: 'f', key: c.seq.f });
    if (c.seq.b && !(skip && skip.id === c.id && skip.leg === 'b')) out.push({ id: c.id, leg: 'b', key: c.seq.b });
  }
  return out;
}

/** The playlist as steps: each distinct key in order, with the legs that play there. */
export function stepsOf(els: Els): { key: SeqKey; legs: { id: string; leg: Leg }[] }[] {
  const byKey = new Map<string, { key: SeqKey; legs: { id: string; leg: Leg }[] }>();
  for (const e of entriesOf(els)) {
    const k = keyText(e.key);
    const s = byKey.get(k) ?? { key: e.key, legs: [] };
    s.legs.push({ id: e.id, leg: e.leg });
    byKey.set(k, s);
  }
  return [...byKey.values()].sort((a, b) => cmpKey(a.key, b.key));
}

/** The highest step number in use (sub-levels count under their step), 0 when the playlist is empty. */
export function maxStep(els: Els): number {
  return entriesOf(els).reduce((m, e) => Math.max(m, e.key[0]), 0);
}

const replaceArrow = (els: Els, id: string, f: (c: ConnectorElement) => ConnectorElement): Els =>
  els.map((e) => (e.id === id && e.type === 'connector' ? f(e) : e));

/** Move every playlist leg (except `skip`) whose step matches `pred` by `by`; sub-levels move with their step. */
function shift(els: Els, pred: (step: number) => boolean, by: 1 | -1, skip?: Skip): Els {
  const move = (k: SeqKey): SeqKey => (pred(k[0]) ? [k[0] + by, ...k.slice(1)] : k);
  return els.map((e) => {
    if (e.type !== 'connector' || !e.seq?.on) return e;
    const f = e.seq.f && !(skip && skip.id === e.id && skip.leg === 'f') ? move(e.seq.f) : e.seq.f;
    const b = e.seq.b && !(skip && skip.id === e.id && skip.leg === 'b') ? move(e.seq.b) : e.seq.b;
    if (f === e.seq.f && b === e.seq.b) return e;
    return { ...e, seq: { ...e.seq, ...(f ? { f } : {}), ...(b ? { b } : {}) } };
  });
}

/** A step (integer) was just emptied: if nothing else plays there, everything above it moves down. Step 0 never closes. */
function closeGap(els: Els, step: number, skip?: Skip): Els {
  if (step <= 0) return els;
  if (entriesOf(els, skip).some((e) => e.key[0] === step)) return els;
  return shift(els, (s) => s > step, -1, skip);
}

/** A whole step is about to be taken: if another leg already plays there, that step and above move up. Sub-levels and 0 never shift. */
function makeRoom(els: Els, key: SeqKey, skip: Skip): Els {
  if (key.length !== 1 || key[0] === 0) return els;
  if (!entriesOf(els, skip).some((e) => e.key[0] === key[0])) return els;
  return shift(els, (s) => s >= key[0], 1, skip);
}

/** The arrow that leads into this arrow's start (highest key among them), if it has a request step. */
/**
 * The latest request step among the playlist arrows that arrive at the shape this arrow starts from (`at` 'start') or
 * ends at (`at` 'end'), not counting the arrow itself. Null when nothing arrives there.
 */
export function arrivingKey(els: Els, id: string, at: 'start' | 'end'): SeqKey | null {
  const c = arrowsOf(els).find((x) => x.id === id);
  const shape = at === 'start' ? c?.start.elementId : c?.end.elementId;
  if (!c || !shape) return null;
  let best: SeqKey | null = null;
  for (const o of arrowsOf(els)) {
    if (o.id === id || !o.seq?.on || !o.seq.f || o.end.elementId !== shape) continue;
    if (!best || cmpKey(o.seq.f, best) > 0) best = o.seq.f;
  }
  return best;
}

/** The step a request leads from: the arrow that leads into its start shape. */
export function leadingKey(els: Els, id: string): SeqKey | null {
  return arrivingKey(els, id, 'start');
}

/**
 * The request step for an arrow that joins the playlist: right after the arrow that leads into it, or after the last
 * step on the page when nothing leads in. Nothing else moves here; the caller makes room.
 */
export function defaultKey(els: Els, id: string): SeqKey {
  const lead = leadingKey(els, id);
  if (lead) return [lead[0] + 1];
  return [Math.max(1, maxStep(els) + 1)];
}

/**
 * The response step for a round trip, placed the way a request is: after the request, and after every playlist arrow
 * that arrives at the shape the response starts from (the responder's own work for this call). It goes in the first
 * free sub-step right after that point (4.1 after 4), so no other step moves; a whole step is used only when the
 * sub-steps are all taken.
 */
export function responseKey(els: Els, id: string): SeqKey | null {
  const c = arrowsOf(els).find((x) => x.id === id);
  if (!c?.seq?.f) return null;
  let base = c.seq.f;
  const arrival = arrivingKey(els, id, 'end');
  if (arrival && cmpKey(arrival, base) > 0) base = arrival;
  // right after that point: a sub-step (4.1 after 4) if there is one free, so no other step moves
  const taken = entriesOf(els);
  const keys = new Set(taken.map((e) => keyText(e.key)));
  for (let s = 1; s <= 99 && base.length + 1 <= MAX_DEPTH + 1; s++) {
    const k = [...base, s];
    if (!keys.has(keyText(k))) return k;
  }
  let n = base[0] + 1;
  while (taken.some((e) => e.key[0] === n)) n++;
  return [n];
}

/**
 * Set one leg of an arrow (the request `f`, or the response `b`) to a key, or clear it (null). Keeps the playlist
 * consistent: the old step closes its gap, the new step makes room, and the response stays after the request.
 * Numbers set on a hidden arrow (animation off) are kept without touching the playlist.
 */
export function setLeg(els: Els, id: string, leg: Leg, key: SeqKey | null): LegResult {
  const c = arrowsOf(els).find((x) => x.id === id);
  if (!c) return { elements: els, error: 'That arrow is not on this page.' };
  if (c.locked) return { elements: els, error: 'That arrow is locked.' };
  if (key && (!validKey(key) || key.length === 0)) return { elements: els, error: 'That step is not a valid number.' };
  const cur = c.seq;
  if (key && leg === 'b' && !cur?.f) return { elements: els, error: 'Set the request step first: the response comes after it.' };
  if (key && leg === 'f' && cur?.b && cmpKey(cur.b, key) <= 0) return { elements: els, error: `The response (step ${keyText(cur.b)}) must come after the request.` };
  if (key && leg === 'b' && cur?.f && cmpKey(key, cur.f) <= 0) return { elements: els, error: `The response must come after the request (step ${keyText(cur.f)}).` };
  const skip: Skip = { id, leg };
  const on = cur?.on ?? true;
  let out = els;
  if (on) {
    const old = leg === 'f' ? cur?.f : cur?.b;
    if (old) out = closeGap(out, old[0], skip);
    // clearing the request also clears the response, which needs it
    if (leg === 'f' && !key && cur?.b) out = closeGap(out, cur.b[0], { id, leg: 'b' });
  }
  if (on && key) out = makeRoom(out, key, skip);
  // read the arrow's other leg after every shift: it may have moved while the gap closed or the room was made
  const after = arrowsOf(out).find((x) => x.id === id)?.seq;
  const f = leg === 'f' ? (key ?? undefined) : after?.f;
  const b = leg === 'b' ? (key ?? undefined) : (leg === 'f' && !key ? undefined : after?.b);
  if (f && b && cmpKey(b, f) <= 0) return { elements: els, error: 'The response must come after the request.' }; // defensive: shifts keep the order
  out = replaceArrow(out, id, (x) => ({ ...x, seq: { on, ...(f ? { f } : {}), ...(b ? { b } : {}) } }));
  return { elements: out };
}

/**
 * Put an arrow into the playlist or take it out. Taking it out keeps its numbers (hidden) and closes their gaps.
 * Putting it back restores its numbers (making room where they now collide); an arrow that never had numbers gets
 * the default step.
 */
export function setActive(els: Els, id: string, on: boolean): LegResult {
  const c = arrowsOf(els).find((x) => x.id === id);
  if (!c) return { elements: els, error: 'That arrow is not on this page.' };
  if (c.locked) return { elements: els, error: 'That arrow is locked.' };
  const cur = c.seq;
  if (!on) {
    if (!cur?.on) return { elements: els };
    let out = replaceArrow(els, id, (x) => ({ ...x, seq: { ...x.seq!, on: false } }));
    // the highest step first, so each gap closes against the steps already moved
    for (const k of [cur.b, cur.f].filter((k): k is SeqKey => !!k).sort((a, b) => cmpKey(b, a))) out = closeGap(out, k[0]);
    return { elements: out };
  }
  if (cur?.on) return { elements: els };
  if (!cur?.f) {
    const withOn = replaceArrow(els, id, (x) => ({ ...x, seq: { on: true } }));
    return setLeg(withOn, id, 'f', defaultKey(withOn, id));
  }
  // restore: the request first, then the response, each making room where it now collides
  let out = replaceArrow(els, id, (x) => ({ ...x, seq: { ...x.seq!, on: true } }));
  out = makeRoom(out, cur.f, { id, leg: 'f' });
  if (cur.b) out = makeRoom(out, cur.b, { id, leg: 'b' });
  return { elements: out };
}

/**
 * Take arrows out of the document (deleted): their steps close up, as for hiding. Returns the elements without them.
 */
export function removeArrows(els: Els, ids: string[]): Els {
  const gone = new Set(ids);
  const steps = arrowsOf(els).filter((c) => gone.has(c.id) && c.seq?.on).flatMap((c) => [c.seq!.f, c.seq!.b]).filter((k): k is SeqKey => !!k);
  let out = els.filter((e) => !gone.has(e.id));
  for (const k of steps.sort((a, b) => cmpKey(b, a))) out = closeGap(out, k[0]);
  return out;
}

// ---- migration from files that stored the order as play windows and numbers in labels ------------------------

/** The step number at the start of a label, as the old labelStep read it: "8a.1. text" → [8, 1]. Null if none. */
export function labelKey(text: string): SeqKey | null {
  const m = /^\s*(\d{1,3})[a-z]?((?:\.\d{1,3}[a-z]?){0,5})(?=$|[\s.):\-])/i.exec(text);
  if (!m) return null;
  return [Number(m[1]), ...m[2].split('.').filter(Boolean).map((p) => Number(p.replace(/[a-z]/i, '')))];
}

/** The number, and the punctuation after it, at the start of a label (removed by the migration). */
export const PREFIX = /^\s*\d{1,3}[a-z]?(?:\.\d{1,3}[a-z]?){0,5}(?=$|[\s.):\-])\s*[.):\-]?\s*/i;

export interface PlaylistReport {
  /** Arrows whose label number was removed from the text, with the old and new text. */
  stripped: { id: string; from: string; to: string }[];
  /** Places where the saved order and the label numbers disagree (the saved order was kept). */
  conflicts: string[];
  /** Arrows placed after a step as sub-steps because they had no label number. */
  subSteps: { id: string; key: string }[];
  /** Arrows given a reference (A0001…). */
  refs: number;
}

/**
 * Convert one page's arrows from play windows (and label numbers) to playlist numbers. Windows define the order, as
 * they play today; label numbers are used when they agree with that order; otherwise the report says why. Windows are
 * removed. `nextRef` is the first arrow reference number to hand out. Pure.
 */
export function migrateElements(els: Els, nextRef: number, report: PlaylistReport): { elements: Els; nextRef: number } {
  const arrows = arrowsOf(els);
  // windowed arrows, grouped by where they start (the same grouping the old reader used), in play order
  const groups = new Map<number, ConnectorElement[]>();
  for (const c of arrows) if (c.anim?.window) groups.set(Math.round(c.anim.window[0] * 1e4), [...(groups.get(Math.round(c.anim.window[0] * 1e4)) ?? []), c]);
  const ordered = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, list]) => list);
  // the label number a group agrees on, if its labelled members all agree
  const groupLabel = ordered.map((list) => {
    const keys = list.map((c) => labelKey(c.text)).filter((k): k is SeqKey => !!k);
    if (!keys.length) return null;
    const first = keyText(keys[0]);
    if (keys.some((k) => keyText(k) !== first)) { report.conflicts.push(`arrows that play together have different numbers in their labels (${keys.map(keyText).join(', ')}); the saved order was kept`); return null; }
    return keys[0];
  });
  const anyLabel = groupLabel.some((k) => !!k);
  const keys: SeqKey[] = [];
  let prev: SeqKey | null = null;
  ordered.forEach((list, i) => {
    const lk = groupLabel[i];
    let key: SeqKey;
    if (!anyLabel) key = [i + 1];
    else if (lk && (!prev || cmpKey(lk, prev) > 0)) key = lk;
    else {
      if (lk && prev) report.conflicts.push(`label ${keyText(lk)} comes after step ${keyText(prev)} in the saved order; it was placed after ${keyText(prev)}`);
      const base = prev ? prev[0] : 0;
      const sub = prev && prev.length > 1 && prev[0] === base ? prev[1] + 1 : 1;
      key = [base, sub];
      for (const c of list) report.subSteps.push({ id: c.id, key: keyText(key) });
    }
    keys.push(key);
    prev = key;
  });
  const keyOf = new Map<string, SeqKey>();
  ordered.forEach((list, i) => list.forEach((c) => keyOf.set(c.id, keys[i])));

  let ref = nextRef;
  const out = els.map((e): DiagramElement => {
    if (e.type !== 'connector' || e.bar) return e;
    const text = e.text, cleaned = text.replace(PREFIX, '');
    if (cleaned !== text) report.stripped.push({ id: e.id, from: text, to: cleaned });
    const key = keyOf.get(e.id), lk = labelKey(text);
    if (key && lk && lk[0] !== key[0]) report.conflicts.push(`“${cleaned.split('\n')[0].slice(0, 40) || text.slice(0, 40)}” is labelled ${lk[0]} but plays at step ${keyText(key)}; the saved order was kept`);
    const { window: _w, ...anim } = e.anim ?? {};
    void _w;
    const next: ConnectorElement = { ...e, text: cleaned };
    if (Object.keys(anim).length) next.anim = anim; else delete next.anim;
    if (key) next.seq = { f: key, on: (e.anim?.mode ?? 'travel') !== 'none' };
    // every arrow that plays or can play gets a reference; static plumbing (lifelines) doesn't
    if (!e.ref && !(e.anim?.mode === 'none' && !key)) { next.ref = `A${String(ref++).padStart(4, '0')}`; report.refs++; }
    return next;
  });
  return { elements: out, nextRef: ref };
}

/** A whole file (v19 and older): every page's arrows migrated in tab order, with one reference counter. */
/**
 * A round trip (animated as one) gets a response step after its request, placed as the editor places one. Files saved
 * before the playlist had response steps never had one, so their round trips would play one way only. Pure.
 */
export function withRoundTripResponses(els: Els, anim: AnimationSettings): Els {
  const roundTrip = (c: ConnectorElement) => resolveConnectorAnim(anim, c).direction === 'roundTrip';
  const todo = arrowsOf(els).filter((c) => c.seq?.on && c.seq.f && !c.seq.b && roundTrip(c)).sort((a, b) => cmpKey(a.seq!.f!, b.seq!.f!));
  let cur = els;
  for (const c of todo) {
    const k = responseKey(cur, c.id);
    if (!k) continue;
    const r = setLeg(cur, c.id, 'b', k);
    if (!r.error) cur = r.elements;
  }
  return cur;
}

export function migrateDocument(doc: FlowDocument): { doc: FlowDocument; report: PlaylistReport } {
  const report: PlaylistReport = { stripped: [], conflicts: [], subSteps: [], refs: 0 };
  let ref = 1;
  let elements = doc.elements;
  const pages = doc.pages.map((pg) => {
    // the current page's elements are on the document itself (its own entry is kept empty)
    const els = pg.id === doc.activePage ? doc.elements : pg.elements;
    const r = migrateElements(els, ref, report);
    ref = r.nextRef;
    const withResponses = withRoundTripResponses(r.elements, doc.animation);
    if (pg.id === doc.activePage) { elements = withResponses; return pg; }
    return { ...pg, elements: withResponses };
  });
  return { doc: { ...doc, pages, elements, arrowCounter: ref }, report };
}

// ---- joining a step, closing every gap, references, and reading stored numbers ---------------------------------

/** Put an arrow on a step that others already use (Shift-click, or the same number in labels): nothing shifts. */
export function joinStep(els: Els, id: string, key: SeqKey): LegResult {
  const c = arrowsOf(els).find((x) => x.id === id);
  if (!c) return { elements: els, error: 'That arrow is not on this page.' };
  if (c.locked) return { elements: els, error: 'That arrow is locked.' };
  if (!validKey(key)) return { elements: els, error: 'That step is not a valid number.' };
  let out = els;
  // leaving its own step may close a gap (its old step), as for any removal
  if (c.seq?.on && c.seq.f && cmpKey(c.seq.f, key) !== 0) out = closeGap(out, c.seq.f[0], { id, leg: 'f' });
  const now = arrowsOf(out).find((x) => x.id === id)?.seq;
  const b = now?.b && cmpKey(now.b, key) > 0 ? now.b : undefined;
  out = replaceArrow(out, id, (x) => ({ ...x, seq: { on: true, f: key, ...(b ? { b } : {}) } }));
  return { elements: out };
}

/** Close every empty whole step below the last one used, so the numbers run 1, 2, 3… (step 0 never closes). */
export function closeAllGaps(els: Els): Els {
  let out = els;
  for (let n = maxStep(out); n >= 1; n--) {
    if (entriesOf(out).some((e) => e.key[0] === n)) continue;
    out = closeGap(out, n);
  }
  return out;
}

/** The label without its leading step number (and the punctuation after it). */
export const stripNumber = (text: string): string => text.replace(PREFIX, '');

/** Arrow references: A followed by at least four digits. */
export const REF_RE = /^A\d{4,9}$/;
export const refOf = (n: number): string => `A${String(n).padStart(4, '0')}`;

/** Does this arrow take part in the playlist's numbering (and so has a reference)? Bars and static lines don't. */
export const refable = (c: ConnectorElement): boolean => !c.bar && !(c.anim?.mode === 'none' && !c.seq?.f);

/**
 * Give every arrow of the document a reference that no other arrow has (new arrows, copies and duplicate or broken
 * references get the next free one; the counter never goes back). Returns the same document when nothing changes.
 * Pages are read in tab order, so a file's references come out the same each time.
 */
export function withRefs(doc: FlowDocument): FlowDocument {
  const lists = doc.pages.length ? doc.pages.map((pg) => (pg.id === doc.activePage ? doc.elements : pg.elements)) : [doc.elements];
  let max = 0;
  for (const els of lists) for (const e of els) if (e.type === 'connector' && e.ref && REF_RE.test(e.ref)) max = Math.max(max, Number(e.ref.slice(1)));
  let counter = Math.max(doc.arrowCounter ?? 1, max + 1);
  const start = counter;
  const seen = new Set<string>();
  let changed = false;
  const fixed = lists.map((els) => els.map((e) => {
    if (e.type !== 'connector' || !refable(e)) return e;
    if (e.ref && REF_RE.test(e.ref) && !seen.has(e.ref)) { seen.add(e.ref); return e; }
    changed = true;
    const ref = refOf(counter++);
    seen.add(ref);
    return { ...e, ref };
  }));
  if (!changed && counter === start && doc.arrowCounter === start) return doc;
  if (!doc.pages.length) return { ...doc, elements: fixed[0], arrowCounter: counter };
  const pages = doc.pages.map((pg, i) => (pg.id === doc.activePage ? pg : { ...pg, elements: fixed[i] }));
  const current = doc.pages.findIndex((pg) => pg.id === doc.activePage);
  return { ...doc, pages, elements: current >= 0 ? fixed[current] : doc.elements, arrowCounter: counter };
}

/**
 * A stored playlist entry, read from a file: the request step is required (an arrow with no request is unnumbered),
 * a response must come after it, and `on` defaults to in the playlist. Anything else is dropped.
 */
export function cleanSeq(v: unknown): ArrowSeq | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const f = validKey(o.f);
  if (!f) return undefined;
  const b0 = validKey(o.b);
  const b = b0 && cmpKey(b0, f) > 0 ? b0 : undefined;
  return { on: o.on !== false, f, ...(b ? { b } : {}) };
}
