// The animation audit (pure): what is wrong with the playlist and the arrows' animation on the current page, and a
// one-click fix for each problem. Animation ▸ Check animation, the AI's check_animation / fix_animation tools and the
// fixes all use this one module, so they always agree. Reads the playlist numbers (labels only where a number in a
// label disagrees with the playlist). Static: nothing here is animated.
import type { ConnectorElement, DiagramElement, FlowDocument } from '../model/types';
import { cmpKey, closeAllGaps, keyText, labelKey, leadingKey, setActive, setLeg, stripNumber } from '../model/playlist';
import { resolveConnectorAnim } from '../engine/animation';
import { playSchedule } from '../engine/render';
import { isLifeline } from '../editor/hitTest';
import { fitLoopToPlay, labelStep } from '../store/sequence';

export type AnimSeverity = 'warning' | 'info';
export type AnimRule = 'not-animated' | 'before-lead' | 'outside-playlist' | 'label-mismatch' | 'step-gap' | 'loop-short' | 'loop-long';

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

/** Every problem on this page, most serious first (warnings, then notes), in the order they were found. */
export function checkAnimation(doc: FlowDocument): AnimIssue[] {
  const arrows = doc.elements.filter((e): e is ConnectorElement => e.type === 'connector' && !e.bar);
  const listed = arrows.filter(inPlaylist);
  if (!listed.length) return [];
  const out: AnimIssue[] = [];
  const animated = (c: ConnectorElement) => resolveConnectorAnim(doc.animation, c).mode !== 'none';

  for (const c of listed) {
    const step = keyText(c.seq!.f!);
    if (!animated(c)) out.push({ rule: 'not-animated', severity: 'warning', ids: [c.id], message: `${nameOf(c)} is in the playlist at step ${step}, but its animation is off, so it won’t light up`, fix: 'Turn its animation on' });
    const lead = leadingKey(doc.elements, c.id);
    // information only: a flow that loops back to a shape (a reply, a retry) is normal, so this is for a closer look
    if (lead && cmpKey(c.seq!.f!, lead) <= 0) out.push({ rule: 'before-lead', severity: 'info', ids: [c.id], message: `${nameOf(c)} plays at step ${step}, before the arrow that leads into its start (step ${keyText(lead)}); fine if the flow loops back here`, fix: `Move it to step ${lead[0] + 1}` });
    const typed = labelKey(c.text);
    // the top-level number is what a label says: sub-steps that play together share one playlist number
    if (typed && typed[0] !== c.seq!.f![0]) out.push({ rule: 'label-mismatch', severity: 'warning', ids: [c.id], message: `${nameOf(c)} is numbered ${typed[0]} in its label but plays at step ${step}; the playlist wins`, fix: 'Remove the number from the label' });
  }

  const outside = arrows.filter((c) => { const lifeline: boolean = isLifeline(c); return !c.seq && animated(c) && !lifeline; });
  if (outside.length) out.push({ rule: 'outside-playlist', severity: 'info', ids: outside.map((c) => c.id), message: `${outside.length === 1 ? `${nameOf(outside[0])} isn’t` : `${outside.length} arrows aren’t`} in the playlist, so ${outside.length === 1 ? 'it loops' : 'they loop'} on ${outside.length === 1 ? 'its own' : 'their own'} while the playlist plays`, fix: 'Add to the playlist' });

  const used = new Set(listed.map((c) => c.seq!.f![0]));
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

/**
 * A fix moved some arrows to other steps: a label that showed the arrow's old step number shows the new one, so the
 * fix doesn't leave a label mismatch behind (labels that never matched the playlist are left alone).
 */
function followLabels(before: DiagramElement[], after: DiagramElement[]): DiagramElement[] {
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
      return { ...doc, elements: followLabels(doc.elements, els) };
    }
    case 'outside-playlist': {
      let els = doc.elements;
      for (const id of ids) {
        const r = setActive(els, id, true);
        if (!r.error) els = r.elements;
      }
      return { ...doc, elements: els };
    }
    case 'label-mismatch':
      return { ...doc, elements: doc.elements.map((e) => (e.type === 'connector' && want.has(e.id) && !e.locked ? { ...e, text: stripNumber(e.text) } : e)) };
    case 'step-gap':
      return { ...doc, elements: followLabels(doc.elements, closeAllGaps(doc.elements)) };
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
