// The animation audit (pure): what is wrong with the playlist and the arrows' animation on the current page, and a
// one-click fix for each problem. Animation ▸ Check animation, the AI's check_animation / fix_animation tools and the
// fixes all use this one module, so they always agree. Reads the playlist numbers (labels only where a number in a
// label disagrees with the playlist). Static: nothing here is animated.
import type { ConnectorElement, FlowDocument } from '../model/types';
import { arrivingKey, cmpKey, closeAllGaps, keyText, leadingKey, responseKey, setActive, setLeg } from '../model/playlist';
import { resolveConnectorAnim } from '../engine/animation';
import { playSchedule } from '../engine/render';
import { isLifeline } from '../editor/hitTest';
import { fitLoopToPlay } from '../store/sequence';

export type AnimSeverity = 'warning' | 'info';
export type AnimRule = 'not-animated' | 'before-lead' | 'before-response' | 'round-trip-heads' | 'outside-playlist' | 'step-gap' | 'loop-short' | 'loop-long';

export interface AnimIssue {
  rule: AnimRule;
  severity: AnimSeverity;
  message: string;
  ids: string[]; // the arrows concerned (none for the loop)
  fix?: string; // what the one-click fix does, when there is one
}

/** A loop can't be longer than this (seconds): fitLoopToPlay stops here. */
export const MAX_LOOP = 120;
/**
 * What Fix all does: only the changes that alter no meaning (close empty steps, fit the loop). The others change what
 * plays or what a label says, so each is applied by its own button.
 */
export const FIX_ALL: AnimRule[] = ['step-gap', 'loop-short'];
const ORDER: Record<AnimSeverity, number> = { warning: 0, info: 1 };

const inPlaylist = (c: ConnectorElement): boolean => !!c.seq?.on && !!c.seq.f;

/** How an arrow is named in a message: its first label line, or its reference. */
function nameOf(c: ConnectorElement): string {
  const first = c.text.split('\n')[0].trim();
  if (first) return `“${first.length > 40 ? `${first.slice(0, 40)}…` : first}”`;
  return `The unlabelled arrow ${c.ref ?? ''}`.trim();
}

/** A round trip (out and back) with an arrowhead at only one end: the way back has no visible arrowhead. Info only. */
function headsIssues(doc: FlowDocument, arrows: ConnectorElement[]): AnimIssue[] {
  const out: AnimIssue[] = [];
  for (const c of arrows) {
    const r = resolveConnectorAnim(doc.animation, c);
    if (r.mode !== 'travel' || r.direction !== 'roundTrip' || (c.startHead !== 'none' && c.endHead !== 'none')) continue;
    const what = c.startHead === 'none' && c.endHead === 'none' ? 'has no arrowhead' : c.startHead === 'none' ? 'has an arrowhead at its end only' : 'has an arrowhead at its start only';
    out.push({ rule: 'round-trip-heads', severity: 'info', ids: [c.id], message: `${nameOf(c)} goes out and back, but ${what}; the way back has no arrowhead. Leave it if that is what you want`, fix: 'Add the missing arrowhead' });
  }
  return out;
}

/** Every problem on this page, most serious first (warnings, then notes), in the order they were found. */
export function checkAnimation(doc: FlowDocument): AnimIssue[] {
  const arrows = doc.elements.filter((e): e is ConnectorElement => e.type === 'connector' && !e.bar);
  const listed = arrows.filter(inPlaylist);
  if (!listed.length) return headsIssues(doc, arrows);
  const out: AnimIssue[] = [];
  const animated = (c: ConnectorElement) => resolveConnectorAnim(doc.animation, c).mode !== 'none';

  for (const c of listed) {
    const step = keyText(c.seq!.f!);
    if (!animated(c)) out.push({ rule: 'not-animated', severity: 'warning', ids: [c.id], message: `${nameOf(c)} is in the playlist at step ${step}, but its animation is off, so it won’t light up`, fix: 'Turn its animation on' });
    const lead = leadingKey(doc.elements, c.id);
    // information only: a flow that loops back to a shape (a reply, a retry) is normal, so this is for a closer look
    if (lead && cmpKey(c.seq!.f!, lead) <= 0) out.push({ rule: 'before-lead', severity: 'info', ids: [c.id], message: `${nameOf(c)} plays at step ${step}, before the arrow that leads into its start (step ${keyText(lead)}); fine if the flow loops back here`, fix: `Move it to step ${lead[0] + 1}` });
    // a response is placed the same way: after the arrows that arrive at the shape it answers from
    const arrival = c.seq!.b ? arrivingKey(doc.elements, c.id, 'end') : null;
    if (arrival && cmpKey(c.seq!.b!, arrival) <= 0) {
      const to = responseKey(doc.elements, c.id);
      out.push({ rule: 'before-response', severity: 'info', ids: [c.id], message: `${nameOf(c)}’s response plays at step ${keyText(c.seq!.b!)}, before the arrow that arrives at the shape it answers from (step ${keyText(arrival)})`, fix: to ? `Move the response to step ${keyText(to)}` : undefined });
    }
  }

  const outside = arrows.filter((c) => { const lifeline: boolean = isLifeline(c); return !c.seq && animated(c) && !lifeline; });
  if (outside.length) out.push({ rule: 'outside-playlist', severity: 'info', ids: outside.map((c) => c.id), message: `${outside.length === 1 ? `${nameOf(outside[0])} isn’t` : `${outside.length} arrows aren’t`} in the playlist, so ${outside.length === 1 ? 'it loops' : 'they loop'} on ${outside.length === 1 ? 'its own' : 'their own'} while the playlist plays`, fix: 'Add to the playlist' });

  out.push(...headsIssues(doc, arrows));

  // steps used by any leg (a response step is a step too)
  const used = new Set(listed.flatMap((c) => [c.seq!.f![0], ...(c.seq!.b ? [c.seq!.b[0]] : [])]));
  const top = Math.max(...used);
  const gaps: number[] = [];
  for (let n = 1; n < top; n++) if (!used.has(n)) gaps.push(n);
  if (gaps.length) {
    const first = gaps[0];
    out.push({ rule: 'step-gap', severity: 'info', ids: listed.filter((c) => c.seq!.f![0] > first).map((c) => c.id), message: gaps.length === 1 ? `There is no step ${first}` : `Steps ${gaps.join(', ')} are empty`, fix: 'Close the gaps' });
  }

  const seconds = playSchedule(doc).seconds, ids = listed.map((c) => c.id);
  if (seconds > MAX_LOOP) out.push({ rule: 'loop-long', severity: 'warning', ids, message: `The playlist takes ${Math.round(seconds)} s, but a loop is at most ${MAX_LOOP} s, so the last steps would be cut off. Make the arrows faster (Arrow speed) or split the page` });
  else if (seconds > doc.animation.duration + 0.05) out.push({ rule: 'loop-short', severity: 'warning', ids: [], message: `The playlist takes ${seconds.toFixed(1)} s, but the loop is ${doc.animation.duration} s, so the last steps would be cut off`, fix: 'Fit the loop to the playlist' });

  return out.map((i, k) => ({ i, k })).sort((a, b) => ORDER[a.i.severity] - ORDER[b.i.severity] || a.k - b.k).map((x) => x.i);
}

/** Carry out one problem's fix on this page (the arrows it names). Returns the changed document. */
export function fixAnimation(doc: FlowDocument, rule: AnimRule, ids: string[]): FlowDocument {
  const want = new Set(ids);
  switch (rule) {
    case 'not-animated':
      return { ...doc, elements: doc.elements.map((e) => (e.type === 'connector' && want.has(e.id) && !e.locked ? { ...e, anim: { ...e.anim, mode: 'travel' as const } } : e)) };
    case 'before-lead': {
      let els = doc.elements;
      for (const id of ids) {
        const lead = leadingKey(els, id);
        if (!lead) continue;
        const r = setLeg(els, id, 'f', [lead[0] + 1]);
        if (!r.error) els = r.elements;
      }
      return { ...doc, elements: els };
    }
    case 'before-response': {
      let els = doc.elements;
      for (const id of ids) {
        const k = responseKey(els, id);
        if (!k) continue;
        const r = setLeg(els, id, 'b', k);
        if (!r.error) els = r.elements;
      }
      return { ...doc, elements: els };
    }
    case 'round-trip-heads':
      return { ...doc, elements: doc.elements.map((e) => (e.type === 'connector' && want.has(e.id) && !e.locked ? { ...e, startHead: e.startHead === 'none' ? 'arrow' : e.startHead, endHead: e.endHead === 'none' ? 'arrow' : e.endHead } : e)) };
    case 'outside-playlist': {
      let els = doc.elements;
      for (const id of ids) {
        const r = setActive(els, id, true);
        if (!r.error) els = r.elements;
      }
      return { ...doc, elements: els };
    }
    case 'step-gap':
      return { ...doc, elements: closeAllGaps(doc.elements) };
    case 'loop-short':
      return fitLoopToPlay(doc);
    case 'loop-long':
      return doc; // no one-click fix: the arrows or the page have to change
  }
}

/**
 * Fix all: every problem in FIX_ALL. A fix can make room for another, so the check runs again after each round (three
 * rounds at most). `left` counts what is still listed (those need a hand or a button of their own).
 */
export function fixAllAnimation(doc: FlowDocument): { doc: FlowDocument; fixed: number; left: number } {
  let d = doc, fixed = 0;
  for (let round = 0; round < 3; round++) {
    const todo = checkAnimation(d).filter((i) => i.fix && FIX_ALL.includes(i.rule));
    if (!todo.length) break;
    for (const i of todo) { d = fixAnimation(d, i.rule, i.ids); fixed++; }
  }
  return { doc: d, fixed, left: checkAnimation(d).length };
}
