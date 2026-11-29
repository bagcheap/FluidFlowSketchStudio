import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import type { ConnectorElement, FlowDocument } from '../src/model/types';
import { checkAnimation, fixAnimation } from '../src/lint/playAudit';
import { setInOrder } from '../src/store/sequence';

function two() {
  const t = defaultToolStyle('shape:rectangle');
  const a = makeShape('rectangle', 0, 0, 100, 60, t);
  const b = makeShape('rectangle', 300, 0, 100, 60, t);
  const at = (s: { id: string }) => ({ x: 0, y: 0, elementId: s.id });
  return { a, b, at };
}
const doc = (els: FlowDocument['elements']): FlowDocument => ({ ...newDocument(), elements: els });
const arrowOf = (d: FlowDocument, id: string) => d.elements.find((e) => e.id === id) as ConnectorElement;

describe('arrowheads and the animation direction are separate settings', () => {
  it('putting an arrow in the order keeps its direction, even with two arrowheads', () => {
    const { a, b, at } = two();
    // an arrow that does not animate, with two arrowheads and a forward direction
    const c = { ...makeConnector(at(a), at(b), defaultToolStyle('arrow')), startHead: 'arrow' as const, endHead: 'arrow' as const, anim: { mode: 'none' as const, direction: 'forward' as const } };
    const d = setInOrder(doc([a, b, c]), [c.id], true);
    expect(arrowOf(d, c.id).anim).toMatchObject({ mode: 'travel', direction: 'forward' });
  });

  it('a round trip with one arrowhead is noted, and the fix adds the missing arrowhead', () => {
    const { a, b, at } = two();
    const c = { ...makeConnector(at(a), at(b), defaultToolStyle('arrow')), startHead: 'none' as const, endHead: 'arrow' as const, anim: { mode: 'travel' as const, direction: 'roundTrip' as const } };
    const d = doc([a, b, c]);
    const issue = checkAnimation(d).find((i) => i.rule === 'round-trip-heads');
    expect(issue).toMatchObject({ severity: 'info', ids: [c.id] });
    const fixed = fixAnimation(d, 'round-trip-heads', issue!.ids);
    expect(arrowOf(fixed, c.id)).toMatchObject({ startHead: 'arrow', endHead: 'arrow' });
    expect(checkAnimation(fixed).find((i) => i.rule === 'round-trip-heads')).toBeUndefined();
  });

  it('a forward arrow with two arrowheads is not a round trip, so nothing is noted', () => {
    const { a, b, at } = two();
    const c = { ...makeConnector(at(a), at(b), defaultToolStyle('arrow')), startHead: 'arrow' as const, endHead: 'arrow' as const, anim: { mode: 'travel' as const, direction: 'forward' as const } };
    expect(checkAnimation(doc([a, b, c])).find((i) => i.rule === 'round-trip-heads')).toBeUndefined();
  });
});
