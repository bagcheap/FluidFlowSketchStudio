import { beforeEach, describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { arrivingKey, responseKey, withRoundTripResponses } from '../src/model/playlist';
import type { ConnectorElement, FlowDocument, SeqKey } from '../src/model/types';
import { checkAnimation, fixAnimation } from '../src/lint/playAudit';
import { fitLoopToPlay } from '../src/store/sequence';
import { useDoc } from '../src/store/docStore';

/** Three shapes A, B, C in a row. */
function shapes() {
  const t = defaultToolStyle('shape:rectangle');
  return { A: makeShape('rectangle', 0, 0, 100, 60, t), B: makeShape('rectangle', 300, 0, 100, 60, t), C: makeShape('rectangle', 600, 0, 100, 60, t) };
}
type S = ReturnType<typeof shapes>;
const doc = (els: FlowDocument['elements']): FlowDocument => ({ ...newDocument(), elements: els });
/** An arrow from one shape to another with its playlist steps. */
function arrow(s: S, from: keyof S, to: keyof S, f: SeqKey | null, b?: SeqKey): ConnectorElement {
  const at = (k: keyof S) => ({ x: 0, y: 0, elementId: s[k].id });
  const c = makeConnector(at(from), at(to), defaultToolStyle('arrow'));
  return f ? { ...c, seq: { on: true, f, ...(b ? { b } : {}) } } : c;
}
const seqOf = (d: FlowDocument, id: string) => (d.elements.find((e) => e.id === id) as ConnectorElement).seq;

describe('a response step waits for the arrows that arrive at the shape it answers from', () => {
  it('with nothing arriving there, it goes right after the request', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1]);
    expect(responseKey(doc([s.A, s.B, s.C, r]).elements, r.id)).toEqual([1, 1]); // 1.1: right after the request, nothing moves
  });

  it('it waits for a later arrow that arrives at the responder', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1]);   // request: A to B
    const x = arrow(s, 'C', 'B', [3]);   // B does more work for C before it can answer
    const els = doc([s.A, s.B, s.C, r, x]).elements;
    expect(arrivingKey(els, r.id, 'end')).toEqual([3]);
    expect(responseKey(els, r.id)).toEqual([3, 1]); // right after the arrow that arrives at B
  });

  it('then takes the first free sub-step after that point', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1]);
    const x = arrow(s, 'C', 'B', [3]);
    const y = arrow(s, 'B', 'C', [3, 1]);   // 3.1 is taken
    expect(responseKey(doc([s.A, s.B, s.C, r, x, y]).elements, r.id)).toEqual([3, 2]);
  });

  it('sub-steps are tried in turn, so it is still before the next whole step', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1]);
    const subs = Array.from({ length: 5 }, (_, i) => arrow(s, 'B', 'C', [1, i + 1]));  // 1.1 … 1.5 are taken
    expect(responseKey(doc([s.A, s.B, s.C, r, ...subs]).elements, r.id)).toEqual([1, 6]);
  });

  it('an arrow leaving the responder does not hold the response back', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1]);
    const out = arrow(s, 'B', 'C', [5]); // later, and leaving B: it doesn't hold the answer back
    expect(responseKey(doc([s.A, s.B, s.C, r, out]).elements, r.id)).toEqual([1, 1]);
  });
});

describe('the audit flags a response that plays before the arrow that arrives at its responder', () => {
  it('reports it, and the fix moves the response after that arrow', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1], [2]); // response at 2, but C → B arrives at step 3
    const x = arrow(s, 'C', 'B', [3]);
    const d = doc([s.A, s.B, s.C, r, x]);
    const issue = checkAnimation(d).find((i) => i.rule === 'before-response');
    expect(issue).toMatchObject({ severity: 'info', ids: [r.id] });
    expect(issue!.fix).toBe('Move the response to step 3.1');
    const fixed = fixAnimation(d, 'before-response', issue!.ids);
    expect(seqOf(fixed, r.id)).toEqual({ on: true, f: [1], b: [3, 1] });
    expect(checkAnimation(fixed).find((i) => i.rule === 'before-response')).toBeUndefined();
  });

  it('a response after the arrows that arrive at its responder is not flagged', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1], [4]);
    const x = arrow(s, 'C', 'B', [3]);
    expect(checkAnimation(doc([s.A, s.B, s.C, r, x])).find((i) => i.rule === 'before-response')).toBeUndefined();
  });
});

describe('the loop follows the play order without being asked', () => {
  beforeEach(() => useDoc.getState().load(newDocument()));

  it('a file opened with a loop that does not fit its order is fitted on load', () => {
    const s = shapes();
    const d = doc([s.A, s.B, arrow(s, 'A', 'B', [1])]);
    useDoc.getState().load({ ...d, animation: { ...d.animation, duration: 1 } });
    expect(useDoc.getState().doc.animation.duration).toBe(fitLoopToPlay(d).animation.duration);
    expect(useDoc.getState().doc.animation.duration).toBeGreaterThan(1);
  });

  it('a commit that makes a play-order arrow longer refits the loop; the order is unchanged', () => {
    const s = shapes();
    const r = arrow(s, 'A', 'B', [1]);
    useDoc.getState().load(doc([s.A, s.B, r]));
    const before = useDoc.getState().doc.animation.duration;
    useDoc.getState().commit((d) => ({ ...d, elements: d.elements.map((e) => (e.id === s.B.id ? { ...e, x: 3000 } : e)) }));
    const now = useDoc.getState().doc;
    expect(now.animation.duration).toBe(fitLoopToPlay(now).animation.duration);
    expect(now.animation.duration).toBeGreaterThan(before);
    expect(seqOf(now, r.id)).toEqual({ on: true, f: [1] });
  });

  it('a page without a play order keeps its loop as it is', () => {
    const s = shapes();
    useDoc.getState().load({ ...doc([s.A, s.B, arrow(s, 'A', 'B', null)]), animation: { ...newDocument().animation, duration: 7 } });
    expect(useDoc.getState().doc.animation.duration).toBe(7);
  });
});

describe('files saved before response steps existed', () => {
  it('a round trip with a request step gets its response when the file is migrated', () => {
    const s = shapes();
    const rt = { ...arrow(s, 'A', 'B', [1]), anim: { mode: 'travel' as const, direction: 'roundTrip' as const } };
    const fwd = arrow(s, 'B', 'C', [2]);
    const els = withRoundTripResponses([s.A, s.B, s.C, rt, fwd], newDocument().animation);
    expect(seqOf(doc(els), rt.id)).toEqual({ on: true, f: [1], b: [1, 1] });
    expect(seqOf(doc(els), fwd.id)).toEqual({ on: true, f: [2] });
  });
});
