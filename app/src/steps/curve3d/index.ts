// The step kind "curve3d": a fixed curve in space made from two surfaces that cut each other, sketch curves projected onto faces, a
// chain of edges or points, which later steps take whole as a path or a rail (sweep, pipe, loft). No body; what it is is what the engine reports
// in StepStatus.curve, and what it needs is answered by its rules (document/kinds/curve3d.ts). Its tool is a tool of the register
// (screens/main/toolbar/curve3d.ts).
import type { Curve3dFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineCurve3dCommands } from "./commands.ts";
import { CURVE3D_GLYPH } from "./glyph.ts";

export default defineStepFromRules<Curve3dFeature>("curve3d", CURVE3D_GLYPH, { defineCommands: defineCurve3dCommands });
