// Phase 4: an arrow with a response step plays both ways in the playlist. The request lights up in its step (out, in the
// highlight colour); the response in its own step (back, in the return colour). The arrowhead stays at the target.
import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, newDocument } from '../src/model/defaults';
import { playSchedule, renderDocumentAtTime } from '../src/engine/render';
import { resolveConnectorAnim } from '../src/engine/animation';
import { fitLoopToPlay } from '../src/store/sequence';
import type { ConnectorElement, FlowDocument } from '../src/model/types';

function arrow(y: number, seq: ConnectorElement['seq'], startHead: ConnectorElement['startHead'] = 'none') {
  const c = makeConnector({ x: 0, y, elementId: null, anchor: null }, { x: 400, y, elementId: null, anchor: null }, { ...defaultToolStyle('arrow'), routing: 'straight', startHead, endHead: 'arrow' });
  c.seq = seq;
  c.seed = 7; // the hand-drawn wobble comes from the seed: the same seed makes two arrows comparable
  return c;
}
/** A page with the arrow (and another arrow after it), its loop fitted to its playlist. */
function page(c: ConnectorElement): FlowDocument {
  const other = arrow(100, { on: true, f: [3] });
  return fitLoopToPlay({ ...newDocument(), elements: [c, other] });
}
const mid = ([a, b]: [number, number], L: number) => ((a + b) / 2) * L;
const lines = (d: FlowDocument, id: string, t: number, colour: string) =>
  renderDocumentAtTime(d, t).items.find((i) => i.id === id)!.parts.filter((p): p is { k: 'line'; pts: number[]; color: string } & typeof p => p.k === 'line' && (p as { color: string }).color === colour);

describe('a response step', () => {
  it('the response is a second step, of the same length as the request, after it', () => {
    const c = arrow(0, { on: true, f: [1], b: [2] });
    const d = page(c);
    const s = playSchedule(d);
    const f = s.win.get(c.id)!, b = s.winB.get(c.id)!;
    expect(b).toBeDefined();
    expect(f[1]).toBeLessThanOrEqual(b[0]); // the response starts after the request has finished
    expect(b[1] - b[0]).toBeCloseTo(f[1] - f[0], 9); // each leg is one way at the play speed
    const plain = arrow(0, { on: true, f: [1] });
    expect(playSchedule(page(plain)).winB.get(plain.id)).toBeUndefined();
  });

  it('the request lights up in the highlight colour and the response in the return colour, each in its own step', () => {
    const c = arrow(0, { on: true, f: [1], b: [2] });
    const d = page(c);
    const s = playSchedule(d);
    const L = d.animation.duration;
    const { highlightColor, returnColor } = resolveConnectorAnim(d.animation, c);
    const tf = mid(s.win.get(c.id)!, L), tb = mid(s.winB.get(c.id)!, L);
    expect(lines(d, c.id, tf, highlightColor).length).toBeGreaterThan(0);
    expect(lines(d, c.id, tf, returnColor)).toHaveLength(0);
    expect(lines(d, c.id, tb, returnColor).length).toBeGreaterThan(0);
    expect(lines(d, c.id, tb, highlightColor)).toHaveLength(0);
  });

  it('the response travels back: from the target towards the start', () => {
    const c = arrow(0, { on: true, f: [1], b: [2] }); // from x 0 to x 400
    const d = page(c);
    const s = playSchedule(d);
    const L = d.animation.duration;
    const { returnColor } = resolveConnectorAnim(d.animation, c);
    const [a, b] = s.winB.get(c.id)!;
    const minX = (t: number) => Math.min(...lines(d, c.id, t, returnColor).flatMap((p) => p.pts.filter((_, i) => i % 2 === 0)));
    const early = minX(L * (a + (b - a) * 0.2)), late = minX(L * (a + (b - a) * 0.8));
    expect(early).toBeGreaterThan(late); // the highlight has moved left, towards the start
    expect(late).toBeLessThan(200);
  });

  it('the arrowhead stays at the target: an arrow with a response step draws no head at its start', () => {
    const withHead = arrow(0, { on: true, f: [1], b: [2] }, 'arrow');
    const noHead = arrow(0, { on: true, f: [1], b: [2] }, 'none');
    const a = renderDocumentAtTime(page(withHead), 0.1).items.find((i) => i.id === withHead.id)!;
    const b = renderDocumentAtTime(page(noHead), 0.1).items.find((i) => i.id === noHead.id)!;
    expect(JSON.stringify(a.parts)).toBe(JSON.stringify(b.parts));
    // without a response step the start head is drawn (so the comparison above means something)
    const plainHead = arrow(0, undefined, 'arrow'), plainNone = arrow(0, undefined, 'none');
    const c = renderDocumentAtTime(fitLoopToPlay({ ...newDocument(), elements: [plainHead] }), 0.1).items.find((i) => i.id === plainHead.id)!;
    const e = renderDocumentAtTime(fitLoopToPlay({ ...newDocument(), elements: [plainNone] }), 0.1).items.find((i) => i.id === plainNone.id)!;
    expect(JSON.stringify(c.parts)).not.toBe(JSON.stringify(e.parts));
  });
});
