import { describe, expect, it } from 'vitest';
import { DECLUTTER_GAPS, layered, layeredWithRanks, type LayoutBox, type LayoutEdge } from '../src/layout/layered';
import { bandLayout, fitLayout, type FitTarget } from '../src/layout/fit';
import { segmentsCross } from '../src/layout/autoLayout';

const box = (id: string, w = 120, h = 60): LayoutBox => ({ id, w, h });
const chain = (n: number): { boxes: LayoutBox[]; edges: LayoutEdge[] } => ({
  boxes: Array.from({ length: n }, (_, i) => box(`n${i}`)),
  edges: Array.from({ length: n - 1 }, (_, i): LayoutEdge => [`n${i}`, `n${i + 1}`, i + 1]),
});
/** A binary tree of 20 boxes with boxes of different sizes. */
function tree(): { boxes: LayoutBox[]; edges: LayoutEdge[] } {
  const boxes = Array.from({ length: 20 }, (_, i) => box(`t${i}`, 100 + ((i * 37) % 60), 50 + ((i * 17) % 30)));
  const edges: LayoutEdge[] = [];
  for (let i = 0; i < 20; i++) for (const c of [2 * i + 1, 2 * i + 2]) if (c < 20) edges.push([`t${i}`, `t${c}`, c]);
  return { boxes, edges };
}
const extent = (p: Map<string, { x: number; y: number }>, boxes: LayoutBox[]) => {
  let w = 0, h = 0;
  for (const b of boxes) { const q = p.get(b.id)!; w = Math.max(w, q.x + b.w); h = Math.max(h, q.y + b.h); }
  return { w, h };
};
const overlaps = (p: Map<string, { x: number; y: number }>, boxes: LayoutBox[]) => {
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = { ...p.get(boxes[i].id)!, w: boxes[i].w, h: boxes[i].h }, b = { ...p.get(boxes[j].id)!, w: boxes[j].w, h: boxes[j].h };
    if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return true;
  }
  return false;
};
const TARGET: Record<FitTarget, number> = { landscape: 16 / 9, portrait: 9 / 16, square: 1 };

describe('fit to page', () => {
  for (const target of ['landscape', 'portrait', 'square'] as FitTarget[]) {
    it(`a long chain folds to a ${target} shape`, () => {
      const { boxes, edges } = chain(12);
      const p = fitLayout(boxes, edges, target, DECLUTTER_GAPS);
      const { w, h } = extent(p, boxes);
      // within about 1.6× of the target shape
      expect(Math.abs(Math.log(w / h / TARGET[target]))).toBeLessThan(0.45);
    });

    it(`a branching diagram folds to a ${target} shape with no boxes on each other`, () => {
      const { boxes, edges } = tree();
      const p = fitLayout(boxes, edges, target, DECLUTTER_GAPS);
      expect(overlaps(p, boxes)).toBe(false);
      for (const b of boxes) expect(p.get(b.id)!.x).toBeGreaterThanOrEqual(-0.001);
      for (const b of boxes) expect(p.get(b.id)!.y).toBeGreaterThanOrEqual(-0.001);
    });

    it(`the start of the flow is on the top (TB) or left (LR) edge of a ${target} fold`, () => {
      const { boxes, edges } = tree();
      const p = fitLayout(boxes, edges, target, DECLUTTER_GAPS);
      const start = p.get('t0')!;
      expect(Math.min(start.x, start.y)).toBeLessThan(0.5);
    });
  }

  it('one band is the layered layout itself, in either direction', () => {
    const { boxes, edges } = tree();
    for (const base of ['TB', 'LR'] as const) {
      const lay = layeredWithRanks(boxes, edges, base);
      const one = bandLayout(lay, boxes, base, 1).pos;
      const plain = layered(boxes, edges, base);
      for (const b of boxes) {
        expect(one.get(b.id)!.x).toBeCloseTo(plain.get(b.id)!.x, 6);
        expect(one.get(b.id)!.y).toBeCloseTo(plain.get(b.id)!.y, 6);
      }
    }
  });

  it('a turn lines up: the last box of one band and the first box of the next (run back) share a line', () => {
    // 12 boxes in a chain, folded into 3 bands side by side (LR: bands stacked). Band 0 holds ranks 0–3, band 1 4–7.
    const { boxes, edges } = chain(12);
    const lay = layeredWithRanks(boxes, edges, 'LR');
    const p = bandLayout(lay, boxes, 'LR', 3).pos;
    // band 0 runs left to right, so its last box ends where band 1 (which runs right to left) begins
    expect(p.get('n3')!.x + 120).toBeCloseTo(p.get('n4')!.x + 120, 6);
  });

  it('the first band stays at the top when a band that runs back is taller than it', () => {
    // ranks 0–2 are short boxes and ranks 3–4 tall ones: cut into two bands, the second (run back) is the taller one
    const heights = [10, 10, 10, 100, 100];
    const boxes = heights.map((h, i) => box(`n${i}`, 100, h));
    const edges: LayoutEdge[] = heights.slice(1).map((_, i): LayoutEdge => [`n${i}`, `n${i + 1}`, i + 1]);
    const lay = layeredWithRanks(boxes, edges, 'TB');
    const p = bandLayout(lay, boxes, 'TB', 2).pos;
    expect(p.get('n0')!.y).toBeCloseTo(0, 6);
    for (const b of boxes) expect(p.get(b.id)!.y).toBeGreaterThanOrEqual(-0.001);
  });

  it('a turn in a portrait fold lines up too (TB base: bands side by side, the next band runs up)', () => {
    const { boxes, edges } = chain(12);
    const lay = layeredWithRanks(boxes, edges, 'TB');
    const p = bandLayout(lay, boxes, 'TB', 3).pos;
    expect(p.get('n3')!.y + 60).toBeCloseTo(p.get('n4')!.y + 60, 6);
  });
});

describe('the crossing check for containers', () => {
  const P = (x: number, y: number) => ({ x, y });
  it('two segments that cross do', () => {
    expect(segmentsCross(P(0, 0), P(10, 10), P(0, 10), P(10, 0))).toBe(true);
  });
  it('segments that meet at an end, or run apart, do not', () => {
    expect(segmentsCross(P(0, 0), P(10, 0), P(10, 0), P(10, 10))).toBe(false); // share an end
    expect(segmentsCross(P(0, 0), P(10, 0), P(0, 5), P(10, 5))).toBe(false); // parallel
    expect(segmentsCross(P(0, 0), P(4, 4), P(6, 0), P(10, 4))).toBe(false); // would cross if extended
  });
});
