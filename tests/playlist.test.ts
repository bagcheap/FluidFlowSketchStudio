import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { cmpKey, defaultKey, entriesOf, keyText, labelKey, leadingKey, maxStep, migrateDocument, migrateElements, parseKey, removeArrows, responseKey, setActive, setLeg, stepsOf, validKey, type PlaylistReport } from '../src/model/playlist';
import type { ConnectorElement, DiagramElement, SeqKey } from '../src/model/types';

const box = (id: string): DiagramElement => ({ ...makeShape('rectangle', 0, 0, 100, 60, defaultToolStyle('shape:rectangle')), id });
/** An arrow from shape a to shape b. `on` numbers it (playlist), `f`/`b` set the steps. */
function arrow(id: string, a: string, b: string, o: { f?: SeqKey; b?: SeqKey; on?: boolean; text?: string; window?: [number, number]; mode?: 'travel' | 'none' } = {}): ConnectorElement {
  const c = makeConnector({ x: 0, y: 0, elementId: a }, { x: 0, y: 0, elementId: b }, defaultToolStyle('arrow'));
  return {
    ...c, id, text: o.text ?? '',
    ...(o.f ? { seq: { f: o.f, ...(o.b ? { b: o.b } : {}), on: o.on ?? true } } : {}),
    ...(o.window ? { anim: { ...c.anim, mode: o.mode ?? 'travel', window: o.window } } : {}),
    ...(o.mode === 'none' && !o.window ? { anim: { ...c.anim, mode: 'none' } } : {}),
  };
}
const els = (...xs: DiagramElement[]) => xs;
const get = (e: DiagramElement[], id: string) => e.find((x) => x.id === id) as ConnectorElement;
const f = (e: DiagramElement[], id: string) => get(e, id).seq?.f;
const b = (e: DiagramElement[], id: string) => get(e, id).seq?.b;
const keysOf = (e: DiagramElement[]) => Object.fromEntries(entriesOf(e).map((x) => [`${x.id}.${x.leg}`, keyText(x.key)]));

describe('keys', () => {
  it('compare lexicographically: 8 < 8.1 < 9', () => {
    expect(cmpKey([8], [8, 1])).toBeLessThan(0);
    expect(cmpKey([8, 1], [9])).toBeLessThan(0);
    expect(cmpKey([0], [0])).toBe(0);
  });
  it('parse only plain numbers and sub-levels', () => {
    expect(parseKey('8')).toEqual([8]);
    expect(parseKey('8.1')).toEqual([8, 1]);
    expect(parseKey('8a')).toBeNull();
    expect(parseKey('')).toBeNull();
    expect(validKey([8, 1])).toEqual([8, 1]);
    expect(validKey([-1])).toBeNull();
    expect(validKey([1.5])).toBeNull();
    expect(validKey([])).toBeNull();
  });
});

describe('placing new arrows', () => {
  it('a new arrow goes right after the arrow that leads into its start', () => {
    const e = els(box('s1'), box('s2'), box('s3'), arrow('a', 's1', 's2', { f: [5] }), arrow('x', 's2', 's3'));
    expect(leadingKey(e, 'x')).toEqual([5]);
    expect(defaultKey(e, 'x')).toEqual([6]);
    const r = setActive(e, 'x', true);
    expect(f(r.elements, 'x')).toEqual([6]);
  });
  it('inserting mid-flow moves the later steps up (make room)', () => {
    const e = els(box('s1'), box('s2'), box('s3'), arrow('a', 's1', 's2', { f: [5] }), arrow('y', 's7', 's8', { f: [6] }), arrow('x', 's2', 's3'));
    const r = setActive(e, 'x', true);
    expect(f(r.elements, 'x')).toEqual([6]);
    expect(f(r.elements, 'y')).toEqual([7]);
  });
  it('with nothing leading in, the next step is the highest on the page + 1', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [18] }), arrow('x', 's5', 's6'));
    expect(maxStep(e)).toBe(18);
    expect(f(setActive(e, 'x', true).elements, 'x')).toEqual([19]);
  });
  it('the first arrow on an empty page is step 1', () => {
    expect(f(setActive(els(box('s1'), box('s2'), arrow('x', 's1', 's2')), 'x', true).elements, 'x')).toEqual([1]);
  });
});

describe('making room and closing gaps', () => {
  it('taking a step that is in use moves it and everything above up by one', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [3] }), arrow('b', 's1', 's2', { f: [4] }), arrow('x', 's1', 's2'));
    const r = setLeg(e, 'x', 'f', [3]);
    expect(keysOf(r.elements)).toEqual({ 'a.f': '4', 'b.f': '5', 'x.f': '3' });
  });
  it('clearing a step closes the gap when nothing else plays there', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('b', 's1', 's2', { f: [2] }), arrow('c', 's1', 's2', { f: [3] }));
    const r = setLeg(e, 'b', 'f', null);
    expect(keysOf(r.elements)).toEqual({ 'a.f': '1', 'c.f': '2' });
  });
  it('a step still used by another arrow is not a gap', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [2] }), arrow('b', 's1', 's2', { f: [2] }), arrow('c', 's1', 's2', { f: [3] }));
    expect(keysOf(setLeg(e, 'a', 'f', null).elements)).toEqual({ 'b.f': '2', 'c.f': '3' });
  });
  it('sub-steps never shift anything, and inserting a whole step moves its sub-steps with it', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [8] }), arrow('d', 's1', 's2', { f: [8, 1] }), arrow('x', 's1', 's2'));
    expect(keysOf(setLeg(e, 'x', 'f', [8, 2]).elements)).toEqual({ 'a.f': '8', 'd.f': '8.1', 'x.f': '8.2' });
    expect(keysOf(setLeg(e, 'x', 'f', [8]).elements)).toEqual({ 'a.f': '9', 'd.f': '9.1', 'x.f': '8' });
  });
  it('step 0 is the start group: it never shifts others, and closes nothing', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('x', 's1', 's2'));
    expect(keysOf(setLeg(e, 'x', 'f', [0]).elements)).toEqual({ 'a.f': '1', 'x.f': '0' });
    const z = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [0] }), arrow('b', 's1', 's2', { f: [1] }));
    expect(keysOf(setLeg(z, 'a', 'f', null).elements)).toEqual({ 'b.f': '1' });
  });
});

describe('round trips (request and response)', () => {
  it('the response waits for the arrows that arrive at its responder, then takes the first free sub-step; nothing shifts', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [3] }), arrow('b', 's1', 's2', { f: [4] }), arrow('x', 's1', 's2', { f: [3] }));
    expect(responseKey(e, 'x')).toEqual([4, 1]); // b arrives at s2 at step 4
    const r = setLeg(e, 'x', 'b', [4, 1]);
    expect(keysOf(r.elements)).toEqual({ 'a.f': '3', 'b.f': '4', 'x.f': '3', 'x.b': '4.1' });
  });
  it('the response must come after the request, both ways round', () => {
    const e = els(box('s1'), box('s2'), arrow('x', 's1', 's2', { f: [3], b: [5] }));
    expect(setLeg(e, 'x', 'b', [2]).error).toMatch(/after the request/);
    expect(setLeg(e, 'x', 'b', [3]).error).toMatch(/after the request/);
    expect(setLeg(e, 'x', 'f', [5]).error).toMatch(/after the request/);
    expect(setLeg(e, 'x', 'f', [4]).error).toBeUndefined();
  });
  it('a response needs a request first', () => {
    expect(setLeg(els(box('s1'), box('s2'), arrow('x', 's1', 's2')), 'x', 'b', [4]).error).toMatch(/request step first/);
  });
  it('clearing the request also clears the response', () => {
    const e = els(box('s1'), box('s2'), arrow('x', 's1', 's2', { f: [3], b: [5] }), arrow('a', 's1', 's2', { f: [4] }));
    const r = setLeg(e, 'x', 'f', null);
    expect(f(r.elements, 'x')).toBeUndefined();
    expect(b(r.elements, 'x')).toBeUndefined();
    expect(keysOf(r.elements)).toEqual({ 'a.f': '3' });
  });
  it('moving the request keeps the response where it was, and everything stays in order', () => {
    // request 5, response 18, others on every step in between and after
    const others = Array.from({ length: 13 }, (_, i) => i + 6).filter((n) => n !== 18).map((n) => arrow(`o${n}`, 's1', 's2', { f: [n] }));
    const e = els(box('s1'), box('s2'), arrow('x', 's1', 's2', { f: [5], b: [18] }), ...others, arrow('o19', 's1', 's2', { f: [19] }));
    const r = setLeg(e, 'x', 'f', [9]);
    expect(f(r.elements, 'x')).toEqual([9]);
    expect(b(r.elements, 'x')).toEqual([18]);
    // the steps in between moved down and back up around the new request
    expect(keysOf(r.elements)['o10.f']).toBe('10');
    expect(keysOf(r.elements)['o19.f']).toBe('19');
    const order = stepsOf(r.elements).map((s) => keyText(s.key));
    expect(order).toEqual([...order].sort((p, q) => cmpKey(parseKey(p)!, parseKey(q)!)));
  });
});

describe('hiding and restoring (animation off and on)', () => {
  it('turning animation off hides the numbers, keeps them, and closes the gap', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('b', 's1', 's2', { f: [2] }), arrow('c', 's1', 's2', { f: [3] }));
    const r = setActive(e, 'b', false);
    expect(get(r.elements, 'b').seq).toEqual({ f: [2], on: false });
    expect(keysOf(r.elements)).toEqual({ 'a.f': '1', 'c.f': '2' });
  });
  it('turning it back on restores the same numbers, making room where they now collide', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('b', 's1', 's2', { f: [2], on: false }), arrow('c', 's1', 's2', { f: [2] }));
    const r = setActive(e, 'b', true);
    expect(keysOf(r.elements)).toEqual({ 'a.f': '1', 'b.f': '2', 'c.f': '3' });
  });
  it('an arrow that never had numbers gets the default step when it joins', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [4] }), arrow('x', 's1', 's2'));
    expect(keysOf(setActive(e, 'x', true).elements)).toEqual({ 'a.f': '4', 'x.f': '5' });
  });
  it('a hidden arrow can be renumbered without touching the playlist', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('h', 's1', 's2', { f: [2], on: false }), arrow('c', 's1', 's2', { f: [3] }));
    expect(keysOf(setLeg(e, 'h', 'f', [7]).elements)).toEqual({ 'a.f': '1', 'c.f': '3' });
  });
  it('turning off a round trip closes the gaps of both its steps', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('x', 's1', 's2', { f: [2], b: [4] }), arrow('c', 's1', 's2', { f: [3] }), arrow('d', 's1', 's2', { f: [4] }));
    expect(keysOf(setActive(e, 'x', false).elements)).toEqual({ 'a.f': '1', 'c.f': '2', 'd.f': '3' });
  });
});

describe('deleting arrows', () => {
  it('removing an arrow closes its steps', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { f: [1] }), arrow('x', 's1', 's2', { f: [2], b: [5] }), arrow('c', 's1', 's2', { f: [3] }), arrow('d', 's1', 's2', { f: [4] }), arrow('g', 's1', 's2', { f: [5] }));
    const kept = removeArrows(e, ['x']);
    expect(keysOf(kept)).toEqual({ 'a.f': '1', 'c.f': '2', 'd.f': '3', 'g.f': '4' });
  });
});

describe('labels', () => {
  it('reads the number at the start of a label, and not letters like 2FA', () => {
    expect(labelKey('8a.1. Query SPO')).toEqual([8, 1]);
    expect(labelKey('3) Ask')).toEqual([3]);
    expect(labelKey('2FA check')).toBeNull();
    expect(labelKey('v2 API')).toBeNull();
  });
});

describe('migrating files that stored the order in windows and labels', () => {
  /** Windowed arrows in play order, like the Entra file: labels, one unlabelled arrow, a round trip, a lifeline. */
  function v19(): DiagramElement[] {
    const w = (i: number) => [i / 100, (i + 0.5) / 100] as [number, number];
    return els(
      box('s1'), box('s2'), box('s3'),
      arrow('a1', 's1', 's2', { text: '1. sign in', window: w(1) }),
      arrow('a2', 's1', 's2', { text: '2. redirect to pool', window: w(2) }),
      arrow('a3', 's1', 's2', { text: '3. OIDC login → Entra token', window: w(3) }),
      arrow('a4', 's1', 's2', { text: '4. STS token exchange', window: w(4), mode: 'travel' }),
      arrow('a4x', 's1', 's2', { text: '', window: w(5) }),
      arrow('a5', 's2', 's3', { text: '5. Response', window: w(6) }),
      arrow('a9', 's2', 's3', { text: '9. Entra code redemption' }), // labelled, not in the order
      arrow('life', 's1', 's1', { mode: 'none' }),
    );
  }
  const report = (): PlaylistReport => ({ stripped: [], conflicts: [], subSteps: [], refs: 0 });

  it('takes the order from the windows and the numbers from the labels, and strips the labels', () => {
    const r = report();
    const out = migrateElements(v19(), 1, r);
    expect(keysOf(out.elements)).toEqual({ 'a1.f': '1', 'a2.f': '2', 'a3.f': '3', 'a4.f': '4', 'a4x.f': '4.1', 'a5.f': '5' });
    expect(get(out.elements, 'a1').text).toBe('sign in');
    expect(get(out.elements, 'a3').text).toBe('OIDC login → Entra token');
    expect(get(out.elements, 'a9').text).toBe('Entra code redemption');
    expect(get(out.elements, 'a9').seq).toBeUndefined(); // not in the order: unnumbered, keeps its animation
    expect(get(out.elements, 'a4x').seq).toEqual({ f: [4, 1], on: true });
    expect(r.subSteps.map((s) => s.id)).toEqual(['a4x']);
    expect(r.stripped.length).toBe(6);
    expect(r.conflicts).toEqual([]);
  });

  it('removes the windows and gives references in order, lifelines excepted', () => {
    const out = migrateElements(v19(), 1, report());
    expect(get(out.elements, 'a1').anim?.window).toBeUndefined();
    expect(get(out.elements, 'a1').ref).toBe('A0001');
    expect(get(out.elements, 'a5').ref).toBe('A0006');
    expect(get(out.elements, 'life').ref).toBeUndefined();
    expect(out.nextRef).toBe(8); // seven arrows; the lifeline has none
  });

  it('a label that disagrees with the saved order is reported, and the order is kept', () => {
    const e = els(box('s1'), box('s2'), arrow('a', 's1', 's2', { text: '2. first', window: [0.1, 0.2] }), arrow('b', 's1', 's2', { text: '1. second', window: [0.3, 0.4] }));
    const r = report();
    const out = migrateElements(e, 1, r);
    expect(keysOf(out.elements)).toEqual({ 'a.f': '2', 'b.f': '2.1' });
    expect(r.conflicts.some((m) => m.includes('after step'))).toBe(true);
  });

  it('a whole document: references continue across pages in tab order', () => {
    const doc = newDocument();
    const other = { id: 'p2', name: 'Two', elements: els(box('q1'), box('q2'), arrow('qa', 'q1', 'q2', { text: '1. x', window: [0.1, 0.2] })) };
    const d = { ...doc, elements: v19(), pages: [{ ...doc.pages[0], id: doc.activePage }, other] };
    const m = migrateDocument(d);
    expect(get(m.doc.elements, 'a1').ref).toBe('A0001');
    expect(m.doc.pages[1].elements.find((x) => x.id === 'qa')).toMatchObject({ ref: 'A0008' });
    expect(m.doc.arrowCounter).toBe(9);
  });
});
