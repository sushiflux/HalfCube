// The analysis kind "curvatureComb": teeth on edges and sketch curves whose length follows the curvature, so jumps of the curvature show.
import { boolean, number, oneOf, optional } from "../../commands/params.ts";
import { curvePick, edgePick } from "../common/picks.ts";
import { combSketches, firstEdgeTarget } from "../common/targets.ts";
import { defineAnalysis } from "../descriptor.ts";
import { buildComb, combWant } from "./content.ts";

export default defineAnalysis<"curvatureComb">({
  kind: "curvatureComb",
  glyph: "fnComb",
  settings: {
    teeth: optional(number({ integer: true, min: 2, max: 1000 })),
    lengthScale: optional(number({ min: 0.001, max: 100000 })),
    envelope: optional(boolean()),
    side: optional(oneOf(["outside", "inside"] as const)),
  },
  // The sketch that is selected, otherwise the newest sketch with curves, otherwise the first edge of the first body.
  startTarget({ doc, view, selectedSketchId }) {
    const sketches = combSketches(doc);
    const chosen = sketches.find((s) => s.id === selectedSketchId) ?? sketches[sketches.length - 1];
    return chosen ? { kind: "sketch", sketch: chosen.id } : firstEdgeTarget(view);
  },
  noTarget: "main.analysis.noCombTarget",
  picks: { edges: edgePick(), curves: curvePick() },
  needsFaces: false,
  plan(ctx, entry) {
    const want = combWant(ctx, entry);
    return want ? [want] : [];
  },
  build: buildComb,
});
