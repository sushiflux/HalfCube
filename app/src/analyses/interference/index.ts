// The analysis kind "interference": which bodies take up the same space, as a list of pairs with the overlap drawn in the view. Only a check: nothing is cut,
// moved or repaired.
import { boolean, optional } from "../../commands/params.ts";
import { bodyPick } from "../common/picks.ts";
import { defineAnalysis } from "../descriptor.ts";
import { buildInterference, interferenceWants } from "./content.ts";

export default defineAnalysis<"interference">({
  kind: "interference",
  glyph: "fnInterference",
  entryName: "main.analysis.interference.entry",
  settings: {
    showTouching: optional(boolean({ description: "Overlap check: also list the pairs that touch without overlapping." })),
  },
  // Two or more bodies that are selected in the view are checked against each other; otherwise every visible body.
  startTarget: ({ selection }) => {
    const bodies = [...new Set(selection.flatMap((r) => (r.kind === "body" ? [r.bodyId] : [])))];
    return bodies.length >= 2 ? { kind: "bodies", bodies } : { kind: "allBodies" };
  },
  // The check needs two bodies, so a click never takes the list below that.
  picks: { bodies: bodyPick(2) },
  needsFaces: false,
  // One request for all bodies of the entry together: the engine skips the pairs whose boxes do not meet before it cuts anything.
  plan: interferenceWants,
  build: buildInterference,
});
