// Shapes and references for the tests of what is drawn by hand. The front view looks along +y: u is x and v is z.
import type { DrawingAnchor } from "../../../../app/src/document/types.ts";
import type { Ref } from "../../../../app/src/drawing/features.ts";
import type { PaperView } from "../../../../app/src/drawing/dimension.ts";
import { paperView } from "../../../../app/src/drawing/dimension.ts";
import type { DrawingShape } from "../../../../app/src/engine/generated/protocol.ts";

export const at = { body: "b1" };
export const edge = (name: string): DrawingAnchor => ({ kind: "edge", at, edge: name });
export const face = (name: string, side?: "low" | "high"): DrawingAnchor => ({ kind: "face", at, face: name, ...(side ? { side } : {}) });

export const lineShape = (x1: number, z1: number, x2: number, z2: number): DrawingShape => ({ kind: "line", start: { x: x1, y: 0, z: z1 }, end: { x: x2, y: 0, z: z2 } });
/** A round edge; `axis` is that of the circle. */
export const circleShape = (x: number, z: number, radius: number, axis = { x: 0, y: 1, z: 0 }): DrawingShape => ({ kind: "circle", center: { x, y: 0, z }, axis, radius });
export const cylinderShape = (x: number, z: number, radius: number, axis = { x: 0, y: 1, z: 0 }): DrawingShape => ({ kind: "cylinder", at: { x, y: 0, z }, axis, radius });

/** An upright edge at x. */
export const upright = (name: string, x: number, low = 0, high = 50): Ref => ({ anchor: edge(name), shape: lineShape(x, low, x, high) });
/** A level edge at z. */
export const level = (name: string, z: number, left = 0, right = 80): Ref => ({ anchor: edge(name), shape: lineShape(left, z, right, z) });

/** A view of 200 x 100 mm of the model at 1:1, its upper left corner at (50, 40). */
export const view = (factor = 1): PaperView => paperView({ minU: 0, maxU: 200, minV: 0, maxV: 100 }, 50, 40, factor);
