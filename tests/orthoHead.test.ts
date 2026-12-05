import { describe, expect, it } from 'vitest';
import { countCrossings, routeOrtho, segsOf, HEAD_ZONE } from '../src/layout/orthoRoute';

describe('routes and arrowheads', () => {
  it('marks the pieces within HEAD_ZONE of a route end', () => {
    const pts = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 800, y: 300 }];
    const segs = segsOf(pts);
    expect(segs[0].head).toBe(true);
    expect(segs[1].head).toBe(false);
    expect(segs[2].head).toBe(true);
    expect(HEAD_ZONE).toBeGreaterThan(0);
  });

  it('goes round a wall rather than crossing it at its arrowhead', () => {
    // a wall standing across the route 38 px before its end; the gap is far below it
    const wall = { a: { x: 262, y: -100 }, b: { x: 262, y: 100 } };
    const r = routeOrtho(
      { p: { x: 0, y: 0 }, dir: { x: 1, y: 0 } },
      { p: { x: 300, y: 0 }, dir: { x: -1, y: 0 } },
      [{ x0: 500, y0: 180, x1: 600, y1: 220 }], // a box far off, so the router has grid lines below the wall
      undefined,
      [],
      [wall],
    );
    expect(r).not.toBeNull();
    expect(countCrossings(segsOf(r!.pts), [wall])).toBe(0);
  });
});
