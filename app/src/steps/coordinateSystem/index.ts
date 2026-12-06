// The step kind "coordinateSystem": an origin with three perpendicular axes and the three planes between them, which later steps use one
// by one and sketches lie on. No body; what it needs is answered by its rules (document/kinds/coordinateSystem.ts).
//
// The seam of Block 6 (P1-B6) registers the kind so a document with it loads and shows in the tree and the timeline; the engine does not
// build it yet (unsupported_feature). Block 6 package 6d adds its tool, its commands, its dialog (ui.tsx), its texts and its own symbol;
// until then it shows the symbol of the origin.
import type { CoordinateSystemFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";

export default defineStepFromRules<CoordinateSystemFeature>("coordinateSystem", "origin");
