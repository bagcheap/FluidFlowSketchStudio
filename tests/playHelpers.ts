// Test helpers for the play order (not a test file). A play order is the arrows' playlist numbers now
// (ConnectorElement.seq); the writer below is what the editor's own "play in order" writers use.
import type { FlowDocument } from '../src/model/types';
import { writeKeys } from '../src/store/sequence';

/** Give the arrows of each group the playlist step of its position (1, 2, 3…); other arrows leave the playlist. */
export function applyPlaySteps(doc: FlowDocument, steps: string[][]): FlowDocument {
  return writeKeys(doc, new Map(steps.flatMap((g, k) => g.map((id) => [id, [k + 1]] as [string, number[]]))), { reset: true, travel: true });
}
