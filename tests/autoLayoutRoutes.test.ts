import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import type { ConnectorElement, FlowDocument } from '../src/model/types';
import { autoLayout } from '../src/layout/autoLayout';

/** Three boxes in a chain, with an elbow arrow from A to C that still has a waypoint from before the layout. */
function chain(locked = false): { doc: FlowDocument; arrow: ConnectorElement } {
  const t = defaultToolStyle('shape:rectangle');
  const a = makeShape('rectangle', 0, 0, 160, 80, t);
  const b = makeShape('rectangle', 500, 300, 160, 80, t);
  const c = makeShape('rectangle', 0, 600, 160, 80, t);
  const arrow: ConnectorElement = {
    ...makeConnector({ x: 0, y: 0, elementId: a.id }, { x: 0, y: 0, elementId: c.id }, { ...defaultToolStyle('arrow'), routing: 'elbow' } as never),
    routing: 'elbow', bends: [{ x: -5000, y: -5000 }], locked,
  };
  const ab = makeConnector({ x: 0, y: 0, elementId: a.id }, { x: 0, y: 0, elementId: b.id }, defaultToolStyle('arrow'));
  return { doc: { ...newDocument(), elements: [a, b, c, arrow, ab] }, arrow };
}

describe('auto-layout re-routes the arrows that touch what moved', () => {
  it('a stale waypoint does not survive the layout; the elbow arrow is routed around the boxes again', () => {
    const { doc, arrow } = chain();
    const out = autoLayout(doc, 'TB');
    const after = out.elements.find((e) => e.id === arrow.id) as ConnectorElement;
    expect(after.bends.some((p) => p.x < -1000 || p.y < -1000)).toBe(false);
    const boxes = out.elements.filter((e) => e.type === 'shape');
    const x0 = Math.min(...boxes.map((e) => e.x)) - 200, x1 = Math.max(...boxes.map((e) => e.x + e.w)) + 200;
    const y0 = Math.min(...boxes.map((e) => e.y)) - 200, y1 = Math.max(...boxes.map((e) => e.y + e.h)) + 200;
    for (const p of after.bends) {
      expect(p.x).toBeGreaterThanOrEqual(x0);
      expect(p.x).toBeLessThanOrEqual(x1);
      expect(p.y).toBeGreaterThanOrEqual(y0);
      expect(p.y).toBeLessThanOrEqual(y1);
    }
  });

  it('a locked arrow keeps its waypoints', () => {
    const { doc, arrow } = chain(true);
    const after = autoLayout(doc, 'TB').elements.find((e) => e.id === arrow.id) as ConnectorElement;
    expect(after.bends).toEqual([{ x: -5000, y: -5000 }]);
  });
});
