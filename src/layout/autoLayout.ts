// Auto-layout for a diagram: shapes, icons and pictures are arranged with the layered layout, following the arrows
// between them. Containers are laid out inside-out: first each container's own contents (inside the container),
// then the container is fitted and placed as one block with everything else at its level. "Fit to page" folds the
// top level into bands for a landscape, portrait or square shape (fit.ts).
import type { DiagramElement, FlowDocument, Point } from '../model/types';
import { elementBounds } from '../engine/render';
import { containerHeader } from '../engine/render';
import { CONTAINER_PAD, fitToContents, moveElements, parentOf, withMembers } from '../store/containers';
import { DECLUTTER_GAPS, layered, type LayoutDir, type LayoutEdge, type LayoutOptions } from './layered';
import { fitLayout, isFitTarget, type FitTarget } from './fit';
import { routeArrowsAround } from './routeArrows';
import { placeLabels } from './labels';

/** Elements auto-layout moves: shapes, icons, pictures and containers (not text, pen strokes, arrows or locked items). */
/** Whether two segments cross (meeting at an end doesn't count). */
export function segmentsCross(p1: Point, p2: Point, p3: Point, p4: Point): boolean {
  const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
  if (Math.abs(d) < 1e-9) return false;
  const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
  const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
  return t > 0.001 && t < 0.999 && u > 0.001 && u < 0.999;
}

export const canLayout = (e: DiagramElement | undefined): boolean =>
  !!e && !e.locked && (e.type === 'shape' || e.type === 'icon' || e.type === 'image' || e.type === 'container');

/**
 * Lay out `ids` (or, without ids, the whole diagram) in direction `dir`. The laid-out group keeps its top-left
 * corner where it was. `dirOf` can give a container its own direction (Mermaid `direction` inside a subgraph).
 */
export function autoLayout(doc: FlowDocument, dir: LayoutDir | FitTarget, ids?: string[], dirOf?: (containerId: string) => LayoutDir | undefined, gaps?: LayoutOptions): FlowDocument {
  const scope = new Set((ids ?? doc.elements.map((e) => e.id)).filter((id) => canLayout(doc.elements.find((e) => e.id === id))));
  if (!scope.size) return doc;
  // the top of the scope: items whose container isn't itself being laid out
  const tops = [...scope].filter((id) => !scope.has(parentOf(doc, id)?.id ?? ''));
  let out = doc;
  const done = new Set<string>();

  /** The arrows between `members` (an arrow to something inside a container counts for that container). */
  const edgesAmong = (members: string[]): LayoutEdge[] => {
    const set = new Set(members);
    const levelOf = (id: string | null | undefined): string | null => {
      for (let cur = id, n = 0; cur && n < 100; cur = parentOf(out, cur)?.id ?? null, n++) if (set.has(cur)) return cur;
      return null;
    };
    const edges: LayoutEdge[] = [];
    for (const c of out.elements) {
      if (c.type !== 'connector') continue;
      const a = levelOf(c.start.elementId), b = levelOf(c.end.elementId);
      // the arrow's play-order step (e.g. 8.1 → 8.01) says where it falls in the flow
      const step = c.seq?.f ? c.seq.f[0] + (c.seq.f[1] ?? 0) / 100 : undefined;
      if (a && b && a !== b) edges.push([a, b, step]);
    }
    return edges;
  };
  /** Where `members` would go in direction `d`, from 0,0. Nothing is moved. */
  const planOf = (members: string[], d: LayoutDir | FitTarget): Map<string, { x: number; y: number }> => {
    const boxes = members.map((id) => { const b = elementBounds(out, out.elements.find((x) => x.id === id)!); return { id, w: b.w, h: b.h }; });
    const edges = edgesAmong(members);
    return isFitTarget(d) ? fitLayout(boxes, edges, d, gaps ?? DECLUTTER_GAPS) : layered(boxes, edges, d, gaps ?? DECLUTTER_GAPS);
  };
  /** How many of the arrows among `members` cross, drawn as straight lines between their boxes' centres at `pos`. */
  const crossingsIn = (members: string[], pos: Map<string, { x: number; y: number }>): number => {
    const size = new Map(members.map((id) => [id, elementBounds(out, out.elements.find((x) => x.id === id)!)] as const));
    const centre = (id: string): Point => {
      const p = pos.get(id)!, b = size.get(id)!;
      return { x: p.x + b.w / 2, y: p.y + b.h / 2 };
    };
    const arrows = edgesAmong(members);
    let n = 0;
    for (let i = 0; i < arrows.length; i++) {
      for (let j = i + 1; j < arrows.length; j++) {
        const [a1, b1] = arrows[i], [a2, b2] = arrows[j];
        if (a1 === a2 || a1 === b2 || b1 === a2 || b1 === b2) continue; // arrows sharing a box don't count
        if (segmentsCross(centre(a1), centre(b1), centre(a2), centre(b2))) n++;
      }
    }
    return n;
  };
  /** For a fit target, a container's contents are folded only when that gives fewer crossing arrows than top to bottom. */
  const foldWins = (members: string[], target: FitTarget): boolean =>
    crossingsIn(members, planOf(members, target)) < crossingsIn(members, planOf(members, 'TB'));

  const arrange = (members: string[], d: LayoutDir | FitTarget, origin: { x: number; y: number } | null) => {
    if (!members.length) return;
    // containers among them first, inside-out
    for (const id of members) {
      const e = out.elements.find((x) => x.id === id);
      if (e?.type === 'container' && !done.has(id)) {
        done.add(id);
        const inner = e.members.filter((m) => canLayout(out.elements.find((x) => x.id === m)));
        if (inner.length) {
          const head = containerHeader(e);
          // a fit target folds this container's contents too, where that means fewer crossing arrows
          const innerDir: LayoutDir | FitTarget = dirOf?.(id) ?? (isFitTarget(d) ? (foldWins(inner, d) ? d : 'TB') : d);
          arrange(inner, innerDir, { x: e.x + CONTAINER_PAD, y: e.y + CONTAINER_PAD + head });
          out = fitToContents(out, id);
        }
      }
    }
    const bounds = new Map(members.map((id) => [id, elementBounds(out, out.elements.find((x) => x.id === id)!)]));
    const pos = planOf(members, d);
    const o = origin ?? {
      x: Math.min(...members.map((id) => bounds.get(id)!.x)),
      y: Math.min(...members.map((id) => bounds.get(id)!.y)),
    };
    for (const id of members) {
      const b = bounds.get(id)!, p = pos.get(id)!;
      out = moveElements(out, new Set(withMembers(out, [id])), o.x + p.x - b.x, o.y + p.y - b.y);
    }
  };

  arrange(tops, dir, null);

  // the arrows that touch what moved were drawn for the old places: their saved waypoints would now pull them across
  // the diagram. Those waypoints are cleared, and the elbow arrows are routed again around the shapes (as on import).
  const touched = new Set(out.elements.filter((e) => e.type === 'connector' && !e.bar && !e.locked
    && (scope.has(e.start.elementId ?? '') || scope.has(e.end.elementId ?? ''))).map((e) => e.id));
  if (!touched.size) return out;
  const elbows = [...touched].filter((id) => out.elements.find((e) => e.id === id && e.type === 'connector' && e.routing === 'elbow'));
  out = { ...out, elements: out.elements.map((e) => (touched.has(e.id) && e.type === 'connector' ? { ...e, bends: [] } : e)) };
  if (elbows.length) out = routeArrowsAround(out, elbows).doc;
  return placeLabels(out, [...touched]).doc; // labels move to clear spots beside their new routes
}
