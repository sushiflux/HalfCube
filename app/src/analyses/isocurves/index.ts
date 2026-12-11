// The analysis kind "isocurves": lines on the faces along which one of the two surface parameters stays the same.
import { number, optional } from "../../commands/params.ts";
import { facePick } from "../common/picks.ts";
import { activeComponent } from "../common/start.ts";
import { defineAnalysis } from "../descriptor.ts";
import { buildIsocurves, isocurveWants } from "./content.ts";

export default defineAnalysis<"isocurves">({
  kind: "isocurves",
  glyph: "fnIsocurves",
  settings: {
    count: optional(number({ integer: true, min: 1, max: 100, description: "Isocurves: lines per direction and face." })),
  },
  startTarget: activeComponent,
  picks: { faces: facePick() },
  needsFaces: false,
  plan: isocurveWants,
  build: buildIsocurves,
});
