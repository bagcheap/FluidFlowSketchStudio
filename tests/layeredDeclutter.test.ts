import { describe, expect, it } from 'vitest';
import { DECLUTTER_GAPS, layered, type LayoutBox, type LayoutEdge } from '../src/layout/layered';

const box = (id: string): LayoutBox => ({ id, w: 100, h: 60 });

describe('auto-layout starts the flow at its first step', () => {
  // A → B → C → A (a cycle). The first step is A→B, so A must be the start even though it is listed last.
  const boxes = [box('B'), box('C'), box('A')];
  const edges: LayoutEdge[] = [['A', 'B', 1], ['B', 'C', 2], ['C', 'A', 3]];

  it('top to bottom: the start is the top rank', () => {
    const p = layered(boxes, edges, 'TB', DECLUTTER_GAPS);
    expect(p.get('A')!.y).toBeLessThan(p.get('B')!.y);
    expect(p.get('B')!.y).toBeLessThan(p.get('C')!.y);
  });

  it('left to right: the start is the leftmost rank', () => {
    const p = layered(boxes, edges, 'LR', DECLUTTER_GAPS);
    expect(p.get('A')!.x).toBeLessThan(p.get('B')!.x);
    expect(p.get('B')!.x).toBeLessThan(p.get('C')!.x);
  });

  it('without steps, the first element still starts the flow (unchanged behaviour)', () => {
    const p = layered([box('A'), box('B')], [['A', 'B']], 'TB');
    expect(p.get('A')!.y).toBeLessThan(p.get('B')!.y);
  });
});

describe('auto-layout leaves room for arrows and labels', () => {
  it('ranks are further apart than the default spacing, by the difference of the gaps', () => {
    const boxes = [box('A'), box('B')];
    const edges: LayoutEdge[] = [['A', 'B', 1]];
    const roomy = layered(boxes, edges, 'TB', DECLUTTER_GAPS);
    const tight = layered(boxes, edges, 'TB');
    const gap = (p: typeof roomy) => p.get('B')!.y - p.get('A')!.y;
    expect(gap(roomy) - gap(tight)).toBe((DECLUTTER_GAPS.rankGap ?? 0) - 80);
  });

  it('neighbours in a rank are further apart than the default spacing, by the difference of the gaps', () => {
    const boxes = [box('A'), box('B'), box('C')];
    const edges: LayoutEdge[] = [['A', 'B', 1], ['A', 'C', 2]];
    const spread = (p: ReturnType<typeof layered>) => Math.abs(p.get('B')!.x - p.get('C')!.x);
    const roomy = spread(layered(boxes, edges, 'TB', DECLUTTER_GAPS));
    const tight = spread(layered(boxes, edges, 'TB'));
    expect(roomy - tight).toBe((DECLUTTER_GAPS.nodeGap ?? 0) - 50);
  });
});
