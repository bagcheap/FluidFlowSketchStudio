import { beforeEach, describe, expect, it } from 'vitest';
import { applyPlaySteps } from './playHelpers';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { cloneElements } from '../src/store/commands';
import { useDoc } from '../src/store/docStore';
import { addResponse, finishPlaylist, orderNote, readPlaySteps, setInOrder, setStep } from '../src/store/sequence';
import { playSchedule } from '../src/engine/render';
import type { ConnectorElement, FlowDocument } from '../src/model/types';

/** Shapes in a row with arrows between neighbours: arrow i goes from shape i to shape i+1. */
function chain(n: number) {
  const t = defaultToolStyle('shape:rectangle');
  const s = Array.from({ length: n + 1 }, (_, i) => makeShape('rectangle', i * 200, 0, 100, 60, t));
  const a = Array.from({ length: n }, (_, i) => makeConnector({ x: 0, y: 0, elementId: s[i].id }, { x: 0, y: 0, elementId: s[i + 1].id }, defaultToolStyle('arrow')));
  return { doc: { ...newDocument(), elements: [...s, ...a] } as FlowDocument, a, s };
}
/** The playlist for these arrows, in these groups (the helper takes ids). */
const play = (d: FlowDocument, groups: ConnectorElement[][]) => applyPlaySteps(d, groups.map((g) => g.map((c) => c.id)));
const el = (d: FlowDocument, id: string) => d.elements.find((e) => e.id === id) as ConnectorElement;
const D = () => useDoc.getState();

describe('the playlist as the editor changes it', () => {
  beforeEach(() => D().load(newDocument()));

  it('a new animated arrow joins the playlist after the arrow leading into it, when the page has a playlist', () => {
    const { doc, a } = chain(3);
    const d = play(doc, [[a[0]], [a[1]]]);
    const fresh = makeConnector({ x: 0, y: 0, elementId: doc.elements[2].id }, { x: 0, y: 0, elementId: doc.elements[3].id }, defaultToolStyle('arrow'));
    const next = finishPlaylist(d, { ...d, elements: [...d.elements, fresh] });
    expect(el(next, fresh.id).seq).toMatchObject({ on: true, f: [3] }); // it starts at shape 2, which the second arrow leads into: step 2, so 3 nothing is numbered after
    expect(readPlaySteps(next)).toEqual([[a[0].id], [a[1].id], [fresh.id]]);
  });

  it('a new arrow stays out of the playlist on a page that has none (arrows animate together, as they did)', () => {
    const { doc } = chain(2);
    const fresh = makeConnector({ x: 0, y: 0, elementId: doc.elements[0].id }, { x: 0, y: 0, elementId: doc.elements[1].id }, defaultToolStyle('arrow'));
    const next = finishPlaylist(doc, { ...doc, elements: [...doc.elements, fresh] });
    expect(el(next, fresh.id).seq).toBeUndefined();
    expect(readPlaySteps(next)).toEqual([]);
  });

  it('turning an arrow\'s animation off takes it out of the order (its step kept); back on, it returns to its step', () => {
    const { doc, a } = chain(3);
    const d = play(doc, [[a[0]], [a[1]], [a[2]]]);
    const off = finishPlaylist(d, { ...d, elements: d.elements.map((e) => (e.id === a[1].id ? { ...(e as ConnectorElement), anim: { mode: 'none' as const } } : e)) });
    expect(el(off, a[1].id).seq).toMatchObject({ on: false, f: [2] });
    expect(readPlaySteps(off)).toEqual([[a[0].id], [a[2].id]]); // the step after it moved up
    expect(el(off, a[2].id).seq).toMatchObject({ f: [2] });
    const on = finishPlaylist(off, { ...off, elements: off.elements.map((e) => (e.id === a[1].id ? { ...(e as ConnectorElement), anim: { mode: 'travel' as const } } : e)) });
    expect(el(on, a[1].id).seq).toMatchObject({ on: true, f: [2] }); // its old step is back, the one after moved out of the way
    expect(readPlaySteps(on)).toEqual([[a[0].id], [a[1].id], [a[2].id]]);
  });

  it('a change to the playlist refits the loop to it', () => {
    const { doc, a } = chain(2);
    const d = { ...play(doc, [[a[0]]]), animation: { ...doc.animation, duration: 60 } };
    const more = finishPlaylist(d, { ...d, elements: d.elements.map((e) => (e.id === a[1].id ? { ...e, seq: { on: true, f: [2] } } : e)) });
    expect(more.animation.duration).toBeCloseTo(Math.ceil(playSchedule(more).seconds * 10) / 10, 5);
    expect(more.animation.duration).toBeLessThan(60);
  });

  it('a copy of an arrow in the order joins it (a copy never carries its numbers)', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0]]]);
    const [copy] = cloneElements(d, [el(d, a[0].id)], 0, 80) as ConnectorElement[];
    expect(copy.seq).toBeUndefined();
    D().load(d);
    D().commit((x) => ({ ...x, elements: [...x.elements, copy] }));
    const c = D().doc.elements.find((e) => e.id === copy.id) as ConnectorElement;
    expect(c.seq).toMatchObject({ on: true, f: [2] });
    expect(c.ref).toBeDefined(); // every arrow has its own reference
  });

  it('typing a step moves the others to make room; typing nothing takes the arrow out; a bad step is refused', () => {
    const { doc, a } = chain(3);
    const d = play(doc, [[a[0]], [a[1]], [a[2]]]);
    const moved = setStep(d, a[0].id, 'f', '2');
    expect(moved.error).toBeUndefined();
    // leaving step 1 closes its gap (the others move down), then step 2 makes room: 1 (was 2), 2 (the one moved), 3 (was 3)
    expect(readPlaySteps(moved.doc)).toEqual([[a[1].id], [a[0].id], [a[2].id]]);
    expect(setStep(d, a[1].id, 'f', '').doc.elements.find((e) => e.id === a[1].id)).toMatchObject({ seq: { on: false, f: [2] } });
    expect(setStep(d, a[1].id, 'f', 'four').error).toMatch(/number/);
    expect(setStep(play(doc, [[a[0]], [a[1]]]), a[2].id, 'b', '5').error).toMatch(/request/); // an arrow with no request step can't have a response
  });

  it('a response step for a round trip: added as the first free sub-step after the request; removed again', () => {
    const { doc, a } = chain(3);
    const d = play(doc, [[a[0]], [a[1]]]);
    const r = addResponse(d, a[0].id);
    expect(el(r.doc, a[0].id).seq).toMatchObject({ f: [1], b: [1, 1] }); // 1.1: right after the request, before step 2
    expect(readPlaySteps(r.doc)).toEqual([[a[0].id], [a[1].id]]); // nothing shifted
    const removed = setStep(r.doc, a[0].id, 'b', '');
    expect(el(removed.doc, a[0].id).seq?.b).toBeUndefined();
    expect(setStep(r.doc, a[0].id, 'b', '1').error).toMatch(/after the request/);
  });

  it('setInOrder puts an arrow that wouldn\'t animate into the order as a travelling highlight', () => {
    const { doc, a } = chain(2);
    const still = { ...doc, elements: doc.elements.map((e) => (e.id === a[0].id ? { ...e, anim: { mode: 'none' as const } } : e)) } as FlowDocument;
    const r = setInOrder(still, [a[0].id], true);
    expect(el(r, a[0].id)).toMatchObject({ seq: { on: true, f: [1] }, anim: { mode: 'travel' } });
    expect(setInOrder(r, [a[0].id], false).elements.find((e) => e.id === a[0].id)).toMatchObject({ seq: { on: false, f: [1] } });
  });

  it('the hover note says where an arrow is in the order', () => {
    const { doc, a } = chain(2);
    const d = play(doc, [[a[0]]]);
    expect(orderNote(el(d, a[0].id))).toBe('F: 1');
    expect(orderNote(el(d, a[1].id))).toBe('Not in the play order');
    const withResponse = addResponse({ ...d, elements: d.elements.map((e) => (e.id === a[0].id ? { ...e, startHead: 'arrow' as const } : e)) }, a[0].id);
    expect(orderNote(el(withResponse.doc, a[0].id))).toBe('F: 1; B: 1.1');
    expect(orderNote(el(setInOrder(d, [a[0].id], false), a[0].id))).toBe('Out of the play order (F: 1)');
  });
});
