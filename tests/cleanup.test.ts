import { describe, expect, it } from 'vitest';
import { defaultToolStyle, makeConnector, makeShape, newDocument } from '../src/model/defaults';
import { lintPage } from '../src/lint/lint';
import { cleanUpLayout } from '../src/layout/cleanup';
import type { ConnectorElement, FlowDocument, ShapeElement } from '../src/model/types';

const box = (x: number, y: number, text = 'Box', w = 100, h = 60): ShapeElement => ({ ...makeShape('rectangle', x, y, w, h, defaultToolStyle('shape:rectangle')), text });
const arrow = (a: ShapeElement, b: ShapeElement, text = ''): ConnectorElement => ({
  ...makeConnector({ x: a.x + a.w, y: a.y + 30, elementId: a.id }, { x: b.x, y: b.y + 30, elementId: b.id }, { ...defaultToolStyle('arrow'), routing: 'straight' }),
  text,
});
const page = (...elements: FlowDocument['elements']): FlowDocument => ({ ...newDocument(), elements });
const rules = (d: FlowDocument) => lintPage(d).map((i) => i.rule);

describe('clean up layout', () => {
  it('moves an overlapping shape apart, leaving the bigger one where it is', () => {
    const big = box(0, 0, 'Big', 200, 120), small = box(150, 60, 'Small', 100, 60);
    const r = cleanUpLayout(page(big, small));
    expect(r.separated).toBe(1);
    const moved = r.doc.elements.find((e) => e.id === small.id)!;
    expect(r.doc.elements.find((e) => e.id === big.id)).toMatchObject({ x: 0, y: 0 });
    expect(rules(r.doc)).not.toContain('overlap');
    expect(moved.x !== small.x || moved.y !== small.y).toBe(true);
  });

  it('routes an arrow that runs through a shape around it', () => {
    const a = box(0, 0, 'A'), mid = box(200, 0, 'Middle'), b = box(400, 0, 'B');
    const c = arrow(a, b);
    const before = page(a, mid, b, c, arrow(a, mid), arrow(mid, b));
    expect(rules(before)).toContain('through-shape');
    const r = cleanUpLayout(before);
    expect(r.routed).toBeGreaterThanOrEqual(1);
    expect(rules(r.doc)).not.toContain('through-shape');
    // the shapes themselves stay put
    expect(r.doc.elements.find((e) => e.id === mid.id)).toMatchObject({ x: 200, y: 0 });
  });

  it('leaves a clean page exactly as it is', () => {
    const a = box(0, 0, 'A'), b = box(300, 0, 'B');
    const d = page(a, b, arrow(a, b));
    const r = cleanUpLayout(d);
    expect(r.doc).toBe(d);
    expect(r).toMatchObject({ separated: 0, routed: 0, labelsMoved: 0 });
  });

  it('does not move locked shapes that overlap', () => {
    const a = { ...box(0, 0, 'A', 200, 120), locked: true }, b = { ...box(150, 60, 'B', 100, 60), locked: true };
    const d = page(a, b);
    const r = cleanUpLayout(d);
    expect(r.separated).toBe(0);
    expect(r.doc).toBe(d);
  });

  it('a second run changes nothing more', () => {
    const big = box(0, 0, 'Big', 200, 120), small = box(150, 60, 'Small', 100, 60);
    const a = box(0, 300, 'A'), mid = box(200, 300, 'Middle'), b = box(400, 300, 'B');
    const first = cleanUpLayout(page(big, small, a, mid, b, arrow(a, b, 'go'), arrow(a, mid), arrow(mid, b)));
    const second = cleanUpLayout(first.doc);
    expect(second).toMatchObject({ separated: 0, routed: 0, labelsMoved: 0 });
    expect(second.doc).toBe(first.doc);
  });
});
