// When a primitive command can run: not while a sketch is open (it is finished first, like every step that changes the model).
import { sketchIsOpen } from "../../commands/common.ts";
import type { AvailabilityContext, Unavailable } from "../../commands/registry.ts";

export const needsNoOpenSketchFor = (ctx: AvailabilityContext): true | Unavailable => (ctx.workspace.sketch ? sketchIsOpen : true);
