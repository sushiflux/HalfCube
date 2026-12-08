// Whether a way of making a construction plane, axis or point is offered to the user yet. The basic ways always are; an extended way
// is offered once it is listed in its switch file (ready-planes.ts, ready-axes.ts, ready-points.ts: one file per family, so
// a change of one family leaves the others alone). Until then the engine answers unsupported_feature for it, and a half-finished tool must not
// reach the user: the toolbar leaves the tool out (screens/main/toolbar/construction.ts) and the command refuses to start it
// (use-datum-step.tsx, unavailableFor). Pure, run in Node.
import { READY_AXIS_METHODS } from "./ready-axes.ts";
import { READY_PLANE_METHODS } from "./ready-planes.ts";
import { READY_POINT_METHODS } from "./ready-points.ts";
import { isBlock6Method, type DatumMethod } from "./methods.ts";

const READY: ReadonlySet<string> = new Set<string>([...READY_PLANE_METHODS, ...READY_AXIS_METHODS, ...READY_POINT_METHODS]);

/** The method is one the user may start: a basic way, or an extended way that is switched on in its list. */
export const isMethodReady = (method: DatumMethod): boolean => !isBlock6Method(method) || READY.has(method);
