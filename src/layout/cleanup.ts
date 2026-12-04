// Clean up layout (pure): one pass that tidies a page without re-laying it out. Overlapping shapes are moved apart
// (the Review panel's "Move apart" fix, repeated until nothing overlaps), arrows that run through a shape are routed
// around the shapes, and arrow labels are moved to clear spots. Boxes that don't overlap keep their places, and arrows
// that already clear every shape keep their routes.
import type { FlowDocument } from '../model/types';
import { lintPage } from '../lint/lint';
import { separateBoxes } from './separate';
import { routeArrowsAround } from './routeArrows';
import { placeLabels } from './labels';
import { updateMembership } from '../store/containers';

/** Most shapes moved apart in one clean-up (a safety net: each move can push a shape into another). */
export const MAX_SEPARATIONS = 200;

export interface CleanupResult {
  doc: FlowDocument;
  /** shapes moved apart */
  separated: number;
  /** arrows routed around shapes */
  routed: number;
  /** arrow labels moved */
  labelsMoved: number;
}

export function cleanUpLayout(doc: FlowDocument): CleanupResult {
  // 1. shapes on top of each other: move one apart, look again, until none is left (or none can move)
  let d = doc;
  let separated = 0;
  const stuck = new Set<string>(); // overlaps that have no free spot nearby, so they are not tried again
  for (let guard = 0; guard < MAX_SEPARATIONS; guard++) {
    const issue = lintPage(d).find((i) => i.rule === 'overlap' && i.fix && !stuck.has(i.key));
    if (!issue) break;
    const r = separateBoxes(d, issue.ids[0], issue.ids[1]);
    if (!r) { stuck.add(issue.key); continue; }
    d = updateMembership(r.doc, [r.moved]); // it joins or leaves containers, as when dragged
    separated++;
  }

  // 2. arrows that run through a shape (including ones the moves just pushed into a shape) are routed around them
  const arrowIds = new Set(d.elements.filter((e) => e.type === 'connector').map((e) => e.id));
  const arrows = [...new Set(lintPage(d).filter((i) => i.rule === 'through-shape').flatMap((i) => i.ids))].filter((id) => arrowIds.has(id));
  let routed = 0;
  if (arrows.length) {
    const r = routeArrowsAround(d, arrows, { keepAnchors: true });
    d = r.doc;
    routed = r.routed;
  }

  // 3. arrow labels beside their arrows, clear of shapes, other labels and lines (all arrows; only clearly better spots move)
  const tidied = placeLabels(d, []);
  d = tidied.doc;

  const changed = separated > 0 || routed > 0 || tidied.moved > 0;
  return { doc: changed ? d : doc, separated, routed, labelsMoved: tidied.moved };
}
