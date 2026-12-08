// The step kind "coordinateSystem": an origin with three perpendicular axes and the three planes between them, which later steps use one by one
// and sketches lie on. No body; where it lies is what the engine reports in StepStatus.frame, and what it needs is answered by its rules
// (document/kinds/coordinateSystem.ts). Its tool is a tool of the register (screens/main/toolbar/coordinate-system.ts).
import type { CoordinateSystemFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineCoordinateSystemCommands } from "./commands.ts";
import { COORDINATE_SYSTEM_GLYPH } from "./glyph.ts";

export default defineStepFromRules<CoordinateSystemFeature>("coordinateSystem", COORDINATE_SYSTEM_GLYPH, { defineCommands: defineCoordinateSystemCommands });
