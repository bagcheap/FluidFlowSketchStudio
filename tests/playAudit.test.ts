import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { parseDocument, serializeDocument } from '../src/model/schema';
import { checkAnimation, fixAllAnimation, fixAnimation } from '../src/lint/playAudit';
import { readPlaySteps, writeKeys } from '../src/store/sequence';
import type { ConnectorElement, FlowDocument, ShapeElement } from '../src/model/types';

const box = (x: number, text: string): ShapeElement => ({ ...makeShape('rectangle', x, 0, 100, 60, defaultToolStyle('shape:rectangle')), text });
/** n arrows in a row: S0 → S1 → … → Sn (arrow i goes from S i to S i+1). */
function chain(n: number) {
  const s = Array.from({ length: n + 1 }, (_, i) => box(i * 200, `S${i}`));
  const a = Array.from({ length: n }, (_, i) => makeConnector({ x: 0, y: 0, elementId: s[i].id }, { x: 0, y: 0, elementId: s[i + 1].id }, defaultToolStyle('arrow')) as ConnectorElement);
  const doc: FlowDocument = { ...newDocument(), elements: [...s, ...a] };
  return { doc, a };
}
/** The playlist: each arrow at its step, the others out of it. */
const play = (doc: FlowDocument, steps: [ConnectorElement, number[]][]) => writeKeys(doc, new Map(steps.map(([c, k]) => [c.id, k])), { reset: true, travel: true });
const rules = (doc: FlowDocument) => checkAnimation(doc).map((i) => i.rule);

describe('animation check', () => {
  it('a clean playlist has nothing to fix; a page with no playlist has nothing to check', () => {
    const { doc, a } = chain(3);
    expect(checkAnimation(doc)).toEqual([]);
    expect(checkAnimation(play(doc, [[a[0], [1]], [a[1], [2]], [a[2], [3]]]))).toEqual([]);
  });

  it('an arrow in the playlist whose animation is off is flagged; the fix turns it on', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0], [1]], [a[1], [2]]]);
    const off = { ...d, elements: d.elements.map((e) => (e.id === a[1].id ? { ...e, anim: { mode: 'none' as const } } : e)) } as FlowDocument;
    const issue = checkAnimation(off).find((i) => i.rule === 'not-animated');
    expect(issue).toMatchObject({ severity: 'warning', ids: [a[1].id], fix: 'Turn its animation on' });
    expect(rules(fixAnimation(off, 'not-animated', issue!.ids))).not.toContain('not-animated');
  });

  it('an arrow that plays before the arrow leading into its start is moved after it', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0], [2]], [a[1], [1]]]);
    const issue = checkAnimation(d).find((i) => i.rule === 'before-lead')!;
    expect(issue.ids).toEqual([a[1].id]);
    const fixed = fixAnimation(d, 'before-lead', issue.ids);
    expect(readPlaySteps(fixed)).toEqual([[a[0].id], [a[1].id]]);
    expect(rules(fixed)).not.toContain('before-lead');
  });

  it('an animated arrow outside the playlist is listed (it loops on its own); the fix adds it', () => {
    const { doc, a } = chain(3);
    const d = play(doc, [[a[0], [1]], [a[1], [2]]]);
    const issue = checkAnimation(d).find((i) => i.rule === 'outside-playlist')!;
    expect(issue).toMatchObject({ severity: 'info', ids: [a[2].id], fix: 'Add to the playlist' });
    expect(readPlaySteps(fixAnimation(d, 'outside-playlist', issue.ids))).toEqual([[a[0].id], [a[1].id], [a[2].id]]);
  });

  it('an arrow taken out of the playlist on purpose (its number kept) is not listed as outside it', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0], [1]], [a[1], [2]]]);
    const hidden = { ...d, elements: d.elements.map((e) => (e.id === a[1].id ? { ...e, seq: { on: false, f: [2] } } : e)) } as FlowDocument;
    expect(rules(hidden)).not.toContain('outside-playlist');
    expect(rules(hidden)).not.toContain('not-animated');
  });

  it('a label whose number disagrees with the playlist is flagged; the playlist wins and the fix takes the number out', () => {
    const { doc, a } = chain(2);
    const labelled = { ...doc, elements: doc.elements.map((e) => (e.id === a[0].id ? { ...e, text: '5. Ask' } : e)) } as FlowDocument;
    const d = play(labelled, [[a[0], [1]], [a[1], [2]]]);
    const issue = checkAnimation(d).find((i) => i.rule === 'label-mismatch')!;
    expect(issue.message).toContain('numbered 5');
    const fixed = fixAnimation(d, 'label-mismatch', issue.ids);
    expect((fixed.elements.find((e) => e.id === a[0].id) as ConnectorElement).text).toBe('Ask');
  });

  it('a label with the same top-level number as its sub-step is not a mismatch (8a.2 plays with 8a.1)', () => {
    const { doc, a } = chain(2);
    const labelled = { ...doc, elements: doc.elements.map((e) => (e.id === a[0].id ? { ...e, text: '8a.2. Two' } : e)) } as FlowDocument;
    expect(rules(play(labelled, [[a[0], [8, 1]], [a[1], [9]]]))).not.toContain('label-mismatch');
  });

  it('an empty step is reported and closed up', () => {
    const { doc, a } = chain(3);
    const d = play(doc, [[a[0], [1]], [a[1], [2]], [a[2], [4]]]);
    const issue = checkAnimation(d).find((i) => i.rule === 'step-gap')!;
    expect(issue.message).toBe('There is no step 3');
    expect(readPlaySteps(fixAnimation(d, 'step-gap', issue.ids))).toEqual([[a[0].id], [a[1].id], [a[2].id]]);
  });

  it('closing a gap or moving an arrow also renumbers the labels that showed its old step, so no mismatch is left', () => {
    const { doc, a } = chain(3);
    const labelled = { ...doc, elements: doc.elements.map((e) => (e.id === a[2].id ? { ...e, text: '4b. query' } : e)) } as FlowDocument;
    const d = play(labelled, [[a[0], [1]], [a[1], [2]], [a[2], [4]]]);
    const gap = fixAnimation(d, 'step-gap', checkAnimation(d).find((i) => i.rule === 'step-gap')!.ids);
    expect((gap.elements.find((e) => e.id === a[2].id) as ConnectorElement).text).toBe('3b. query'); // was 4b: the label follows the playlist down to 3
    expect(rules(gap)).toEqual([]);
    expect(readPlaySteps(gap)).toEqual([[a[0].id], [a[1].id], [a[2].id]]);
  });

  it('a loop shorter than its playlist is fitted; one too long for a loop has no fix', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0], [1]], [a[1], [2]]]);
    const short = { ...d, animation: { ...d.animation, duration: 0.5 } };
    const issue = checkAnimation(short).find((i) => i.rule === 'loop-short')!;
    expect(issue.fix).toBe('Fit the loop to the playlist');
    expect(rules(fixAnimation(short, 'loop-short', []))).not.toContain('loop-short');
    const { doc: long, a: many } = chain(14); // about 150 s at the slowest speed
    const slow = { ...play(long, many.map((c, i) => [c, [i + 1]] as [ConnectorElement, number[]])), animation: { ...long.animation, arrowSpeedScale: 0.05 } };
    const big = checkAnimation(slow).find((i) => i.rule === 'loop-long');
    expect(big).toBeDefined();
    expect(big!.fix).toBeUndefined();
  });

  it('fix all closes empty steps and fits the loop, and leaves the other fixes to their own buttons', () => {
    const { doc, a } = chain(4);
    const d = { ...play(doc, [[a[0], [1]], [a[1], [3]], [a[2], [4]]]), animation: { ...doc.animation, duration: 0.1 } };
    const r = fixAllAnimation(d);
    expect(rules(r.doc)).toEqual(['outside-playlist']); // the arrow nothing numbers keeps its own animation until its own button
    expect(r.left).toBe(1);
    expect(r.fixed).toBe(2);
    expect(readPlaySteps(r.doc)).toEqual([[a[0].id], [a[1].id], [a[2].id]]); // the gap closed
    expect(checkAnimation(d).find((i) => i.rule === 'before-lead')).toBeUndefined();
  });

  it('a loop back to a shape is information, not a warning (the reply that returns to the start is normal)', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0], [2]], [a[1], [1]]]);
    expect(checkAnimation(d).find((i) => i.rule === 'before-lead')).toMatchObject({ severity: 'info' });
  });
});

describe('opening a file saved before the playlist moved to arrows', () => {
  it('play windows become playlist numbers, label numbers are removed and reported, and the next save is in the new form', () => {
    const { doc, a } = chain(2);
    const raw = JSON.parse(serializeDocument(doc)) as { schemaVersion: number; pages: { elements: Record<string, unknown>[] }[] };
    raw.schemaVersion = 19;
    const texts = ['1. ask', '2. answer'], windows: [number, number][] = [[0, 0.4], [0.4, 0.85]];
    raw.pages[0].elements = raw.pages[0].elements.map((e) => {
      const i = a.findIndex((c) => c.id === e.id);
      return i < 0 ? e : { ...e, text: texts[i], anim: { mode: 'travel', window: windows[i] } };
    });
    const r = parseDocument(JSON.stringify(raw));
    expect(r.playlist?.refs).toBe(2);
    expect(r.playlist?.stripped.map((x) => x.to)).toEqual(['ask', 'answer']);
    expect(readPlaySteps(r.doc)).toEqual([[a[0].id], [a[1].id]]);
    const kept = r.doc.elements.find((e) => e.id === a[0].id) as ConnectorElement;
    expect(kept.anim?.window).toBeUndefined();
    expect(kept.ref).toBe('A0001');
    const again = parseDocument(serializeDocument(r.doc));
    expect(again.playlist).toBeUndefined(); // nothing to convert the second time
    expect(readPlaySteps(again.doc)).toEqual([[a[0].id], [a[1].id]]);
    expect(again.doc.arrowCounter).toBe(3);
  });
});
