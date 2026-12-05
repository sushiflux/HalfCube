// Runs "set constraints automatically" on an open sketch: the proposals of auto-constrain.ts go to SketchEditor.propose, which has the engine
// check them in one go and keeps what fits as ONE undo step. Shared by the command (sketch.autoConstrain), the toolbar tool and the sketch
// setting "when finishing", so all three do exactly the same.
import { proposeAutoConstraints } from "./auto-constrain.ts";
import type { ConstraintProposal, EditOutcome, SketchEditor } from "./editors.ts";

/** What a run did. */
export interface AutoConstrainReport {
  /** How many constraints the rules proposed. */
  found: number;
  /** The ids of the constraints that were made (the engine leaves out what would repeat or contradict what is there). */
  added: readonly string[];
  /** The proposals the engine left out, in the order of priority. */
  dropped: readonly ConstraintProposal[];
  /** The engine ran out of time (2 s) before it had checked every proposal; the unchecked ones are in `dropped`, a second run takes them up. */
  proposalsCut: boolean;
}

export type AutoConstrainOutcome =
  | ({ ok: true } & AutoConstrainReport)
  /** The editor cannot check proposals (SketchEditor.propose is optional: the stand-in editor of the unit tests has none). Nothing was done. */
  | { ok: false; reason: "unsupported" }
  | Exclude<EditOutcome, { ok: true }>;

/**
 * Sets the constraints the geometry of the open sketch says, as one undo step. Nothing is asked of the engine when no rule finds anything. A
 * refusal (the engine did not answer, a proposal the document does not take) leaves the sketch as it was.
 */
export async function autoConstrainSketch(editor: SketchEditor): Promise<AutoConstrainOutcome> {
  if (!editor.propose) return { ok: false, reason: "unsupported" };
  const proposals = proposeAutoConstraints(editor.getView());
  if (proposals.length === 0) return { ok: true, found: 0, added: [], dropped: [], proposalsCut: false };
  const outcome = await editor.propose(proposals);
  if (!outcome.ok) return outcome;
  return { ok: true, found: proposals.length, added: outcome.added, dropped: outcome.dropped, proposalsCut: outcome.proposalsCut };
}
