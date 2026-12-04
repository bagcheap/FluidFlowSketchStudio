import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { addToContainer, containerChoices, fitBox, parentOf, removeFromContainer, wrapInContainer } from '../src/store/containers';
import { elementBounds } from '../src/engine/render';
import type { ContainerElement, FlowDocument, ShapeElement } from '../src/model/types';

const tool = defaultToolStyle('container');
const box = (x: number, y: number, locked = false): ShapeElement => ({ ...makeShape('rectangle', x, y, 100, 60, defaultToolStyle('shape:rectangle')), locked });
const get = <T extends FlowDocument['elements'][number]>(d: FlowDocument, id: string) => d.elements.find((e) => e.id === id) as T;
const page = (...elements: FlowDocument['elements']): FlowDocument => ({ ...newDocument(), elements });

/** A container around `ids`, with its own title. */
function around(doc: FlowDocument, ids: string[], title: string) {
  const r = wrapInContainer(doc, ids, tool, title)!;
  return { doc: r.doc, id: r.id };
}

describe('containers: what the right-click menu offers', () => {
  it('offers a container the element partly overlaps from outside, and one it only touches', () => {
    const inner = box(100, 100);
    const r = around(page(inner), [inner.id], 'Payments');
    const c = get<ContainerElement>(r.doc, r.id);
    const partly = box(c.x + c.w - 10, c.y + 20);
    const touching = box(c.x + c.w, c.y + 200);
    const doc = { ...r.doc, elements: [...r.doc.elements, partly, touching] };
    expect(containerChoices(doc, partly.id).add.map((k) => k.id)).toEqual([r.id]);
    expect(containerChoices(doc, touching.id).add.map((k) => k.id)).toEqual([]);
  });

  it('offers nothing for an element well away from every container', () => {
    const a = box(100, 100);
    const r = around(page(a), [a.id], 'Payments');
    const far = box(1000, 1000);
    const doc = { ...r.doc, elements: [...r.doc.elements, far] };
    expect(containerChoices(doc, far.id)).toEqual({ add: [], remove: undefined });
  });

  it('nested containers: an element that touches both offers only the topmost one', () => {
    const a = box(100, 100), b = box(400, 100);
    const inner = around(page(a, b), [a.id], 'Inner');
    const outer = around(inner.doc, [inner.id, b.id], 'Outer');
    const ic = get<ContainerElement>(outer.doc, inner.id);
    const x = box(ic.x + ic.w - 10, ic.y + 30); // overlaps the inner container's right edge, and so the outer one
    const doc = { ...outer.doc, elements: [...outer.doc.elements, x] };
    expect(containerChoices(doc, x.id).add.map((k) => k.id)).toEqual([outer.id]);
  });

  it('an element already inside a container is not offered that container again, but can be removed from it', () => {
    const a = box(100, 100), b = box(400, 100);
    const inner = around(page(a, b), [a.id], 'Inner');
    const outer = around(inner.doc, [inner.id, b.id], 'Outer');
    const choices = containerChoices(outer.doc, a.id);
    expect(choices.add).toEqual([]);
    expect(choices.remove?.id).toBe(inner.id);
  });

  it('a locked container is not offered as a target', () => {
    const a = box(100, 100);
    const r = around(page(a), [a.id], 'Payments');
    const c = get<ContainerElement>(r.doc, r.id);
    const lockedFrame = { ...c, locked: true };
    const doc = { ...r.doc, elements: [...r.doc.elements.filter((e) => e.id !== r.id), lockedFrame, box(c.x + c.w - 10, c.y + 20)] };
    expect(containerChoices(doc, doc.elements[doc.elements.length - 1].id).add).toEqual([]);
  });

  it('a container is never offered inside its own member', () => {
    const a = box(100, 100), b = box(120, 110);
    const r = around(page(a, b), [a.id, b.id], 'Inner');
    const other = around(r.doc, [r.id], 'Outer');
    // Inner holds a and b; offering Inner for Outer's own members must not happen
    expect(containerChoices(other.doc, r.id).add.map((k) => k.id)).not.toContain(other.id);
  });
});

describe('containers: adding and removing', () => {
  it('adds an element to a container it touches, and the container grows to hold it', () => {
    const a = box(100, 100);
    const r = around(page(a), [a.id], 'Payments');
    const c0 = get<ContainerElement>(r.doc, r.id);
    const x = box(c0.x + c0.w - 10, c0.y + 20);
    const doc = { ...r.doc, elements: [...r.doc.elements, x] };
    const next = addToContainer(doc, x.id, r.id);
    const c = get<ContainerElement>(next, r.id);
    expect(c.members).toContain(x.id);
    expect(parentOf(next, x.id)?.id).toBe(r.id);
    const xb = elementBounds(next, get(next, x.id));
    expect(xb.x + xb.w).toBeLessThanOrEqual(c.x + c.w);
    expect(c.y).toBeLessThanOrEqual(xb.y);
    expect(fitBox(next, c)!.w).toBeLessThanOrEqual(c.w + 1);
    // the element keeps its place
    expect(get(next, x.id)).toMatchObject({ x: x.x, y: x.y });
  });

  it('moves an element from one container into another it touches', () => {
    const m = box(100, 100), a = box(100, 300);
    const far = box(100, 800);
    const one = around(page(m, a, far), [m.id, a.id], 'One'); // m is in One
    const two0 = around(one.doc, [far.id], 'Two');
    const c2 = get<ContainerElement>(two0.doc, two0.id);
    // Two is placed so that it overlaps m's right edge, from outside One's own members
    const shifted = { ...two0.doc, elements: two0.doc.elements.map((e) => (e.id === two0.id ? { ...c2, x: m.x + 90, y: m.y - 10 } : e)) };
    expect(parentOf(shifted, m.id)?.id).toBe(one.id);
    expect(containerChoices(shifted, m.id).add.map((k) => k.id)).toEqual([two0.id]);
    const moved = addToContainer(shifted, m.id, two0.id);
    expect(get<ContainerElement>(moved, one.id).members).not.toContain(m.id);
    expect(get<ContainerElement>(moved, two0.id).members).toContain(m.id);
    expect(parentOf(moved, m.id)?.id).toBe(two0.id);
  });

  it('removes an element from its container; it stays in the container around that one if still inside it', () => {
    const a = box(100, 100), b = box(400, 100);
    const inner = around(page(a, b), [a.id], 'Inner');
    const outer = around(inner.doc, [inner.id, b.id], 'Outer');
    const next = removeFromContainer(outer.doc, a.id);
    expect(get<ContainerElement>(next, inner.id).members).not.toContain(a.id);
    expect(parentOf(next, a.id)?.id).toBe(outer.id);
  });

  it('removing from a top-level container leaves the element free', () => {
    const a = box(100, 100), b = box(300, 100);
    const r = around(page(a, b), [a.id, b.id], 'Only');
    const next = removeFromContainer(r.doc, a.id);
    expect(parentOf(next, a.id)).toBeUndefined();
    expect(get<ContainerElement>(next, r.id).members).toEqual([b.id]);
    expect(get(next, a.id)).toMatchObject({ x: a.x, y: a.y });
  });

  it('nothing to remove from: the document is returned unchanged', () => {
    const a = box(100, 100);
    const doc = page(a);
    expect(removeFromContainer(doc, a.id)).toBe(doc);
  });

  it('connectors are never offered', () => {
    const a = box(100, 100), b = box(400, 100);
    const arrow = makeConnector({ x: 0, y: 0, elementId: a.id }, { x: 0, y: 0, elementId: b.id }, defaultToolStyle('arrow'));
    const doc = page(a, b, arrow);
    expect(containerChoices(doc, arrow.id)).toEqual({ add: [], remove: undefined });
  });
});
