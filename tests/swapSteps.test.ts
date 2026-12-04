import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import type { ConnectorElement, FlowDocument, SeqKey } from '../src/model/types';
import { setStep } from '../src/store/sequence';

/** Arrows in the order with these request steps (and optional response steps). */
function arrows(steps: Record<string, { f: SeqKey; b?: SeqKey }>): FlowDocument {
  const t = defaultToolStyle('shape:rectangle');
  const a = makeShape('rectangle', 0, 0, 100, 60, t), b = makeShape('rectangle', 400, 0, 100, 60, t);
  const at = { x: 0, y: 0, elementId: a.id }, to = { x: 0, y: 0, elementId: b.id };
  const els = Object.entries(steps).map(([name, s]) => ({
    ...makeConnector(at, to, defaultToolStyle('arrow')), text: name, seq: { on: true, ...s },
  }));
  return { ...newDocument(), elements: [a, b, ...els] };
}
const seqOf = (d: FlowDocument, name: string) => (d.elements.find((e) => e.type === 'connector' && (e as ConnectorElement).text === name) as ConnectorElement).seq;
const idOf = (d: FlowDocument, name: string) => d.elements.find((e) => e.type === 'connector' && (e as ConnectorElement).text === name)!.id;

describe('typing a step another arrow has swaps the two', () => {
  it('5 and 8 trade places, and nothing else moves', () => {
    const d = arrows({ x: { f: [8] }, y: { f: [5] }, z: { f: [6] } });
    const r = setStep(d, idOf(d, 'x'), 'f', '5');
    expect(r.error).toBeUndefined();
    expect(seqOf(r.doc, 'x')?.f).toEqual([5]);
    expect(seqOf(r.doc, 'y')?.f).toEqual([8]);
    expect(seqOf(r.doc, 'z')?.f).toEqual([6]);
  });

  it('an empty step still makes room, as before', () => {
    const d = arrows({ x: { f: [8] }, y: { f: [5] } });
    const r = setStep(d, idOf(d, 'x'), 'f', '12');
    expect(seqOf(r.doc, 'x')?.f).toEqual([12]);
    expect(seqOf(r.doc, 'y')?.f).toEqual([5]);
  });

  it('a step two arrows share is not a swap', () => {
    const d = arrows({ x: { f: [8] }, y: { f: [5] }, w: { f: [5] } });
    const r = setStep(d, idOf(d, 'x'), 'f', '5');
    expect(seqOf(r.doc, 'x')?.f).toEqual([5]);
    expect(seqOf(r.doc, 'y')?.f).not.toEqual([8]); // shifted or joined, not swapped
  });

  it('refused when the swap would put a response before its request', () => {
    const d = arrows({ x: { f: [8], b: [9] }, y: { f: [5], b: [6] } });
    const r = setStep(d, idOf(d, 'x'), 'f', '5');
    expect(r.error).toMatch(/Swapping would put the other arrow's response before its request/);
    expect(r.doc).toBe(d);
  });
});

describe('response steps swap the same way as request steps', () => {
  it('typing a response another arrow has swaps the two responses', () => {
    const d = arrows({ x: { f: [2], b: [4] }, y: { f: [1], b: [3] } });
    const r = setStep(d, idOf(d, 'x'), 'b', '3');
    expect(r.error).toBeUndefined();
    expect(seqOf(r.doc, 'x')).toMatchObject({ f: [2], b: [3] });
    expect(seqOf(r.doc, 'y')).toMatchObject({ f: [1], b: [4] });
  });

  it('refused when the other arrow would get a response before its request', () => {
    const d = arrows({ x: { f: [2], b: [4] }, y: { f: [5], b: [6] } });
    const r = setStep(d, idOf(d, 'x'), 'b', '6');
    expect(r.error).toMatch(/response before its request/);
    expect(r.doc).toBe(d);
  });
});
