// The tools of a split as the dialogs choose them with clicks in the 3D view, and what a tool is called in its field. A click becomes the tool the
// step stores AT ONCE (a face by its persistent name from the model the view shows now). Which kind of tool a click is depends on the field:
//
//   - a surface tool (split body, split face): an origin plane or a construction plane is a plane tool, a face of a body a face tool;
//   - a body tool (split body): a face or the body itself stands for its whole body, never the body that is split;
//   - curves (split face): curves of one finished sketch, projected onto the faces.
//
// Nothing here works out geometry: whether a tool reaches across the body is the engine's answer (split_misses). Pure functions, run in Node.
import { idNumber } from "../../document/id-number.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import type { BodyFaceRef, Feature, GeomRef, SplitTool } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import type { GeomWords } from "../../ui/feature-dialog/geom-pick.ts";
import { geomRefText } from "../../ui/feature-dialog/geom-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { coordinateSystemPartId } from "../../viewport/construction-pick.ts";
import { datumPick } from "../construction-common/pick.ts";
import { storedFaceName } from "../common/part-name.ts";

/** A tool of curves of a sketch (the document types name only the union). */
export type SplitCurvesTool = Extract<SplitTool, { kind: "curves" }>;

/** What the picks read: the bodies of the shown model and the steps of the document. */
export interface ToolWorld {
  bodies: readonly Pick<BodyView, "id" | "preview" | "faces" | "edges" | "mesh" | "vertices">[];
  timeline: readonly Feature[];
}

/** Why a click is no tool of the field. */
export type ToolRefusal =
  /** A kind of thing the field does not take (an edge for a surface, a face for curves). */
  | "wrongKind"
  /** Construction geometry that is no plane (an axis, a point). */
  | "notPlane"
  /** A face the step itself makes (its cut), or a thing the view cannot name. */
  | "unknown"
  /** The body that is split cannot split itself. */
  | "selfBody"
  /** A curve of another sketch than the chosen curves. */
  | "otherSketch";

export type ToolPick = { tool: SplitTool } | { refusal: ToolRefusal };

/** A face the step made itself: its name starts with the step's id (the cut faces <step>:cut). */
const madeBy = (name: string, featureId: string | null): boolean => featureId !== null && (name.startsWith(`${featureId}:`) || name.includes(`|${featureId}:`));

/** The face of the view as a step stores it, or null when the view cannot name it (or the step made it). */
function storedFace(ref: Extract<EntityRef, { kind: "face" }>, world: ToolWorld, featureId: string | null): BodyFaceRef | null {
  const face = world.bodies.find((b) => b.id === ref.bodyId)?.faces[ref.faceId];
  if (!face || madeBy(face.name, featureId)) return null;
  return { body: ref.bodyId, face: storedFaceName(face.refName ?? face.name, world.timeline) };
}

/** A click as a surface tool: an origin or construction plane is a plane tool, a face a face tool. */
export function surfaceToolOf(ref: EntityRef, world: ToolWorld, featureId: string | null): ToolPick {
  if (ref.kind === "face") {
    const face = storedFace(ref, world, featureId);
    return face ? { tool: { kind: "face", face } } : { refusal: "unknown" };
  }
  if (ref.kind === "plane" || ref.kind === "construction") {
    const pick = datumPick(ref, { bodies: world.bodies as readonly BodyView[], timeline: world.timeline });
    if ("refusal" in pick) return { refusal: pick.refusal === "unknown" ? "unknown" : "notPlane" };
    return pick.asPlane ? { tool: { kind: "plane", plane: pick.asPlane } } : { refusal: "notPlane" };
  }
  return { refusal: "wrongKind" };
}

/**
 * A click as a body tool: a face or a body stands for its body. `split` is the body that is split; `listed` the bodies the step itself makes (the
 * further pieces in the preview), which stand for it too.
 */
export function bodyToolOf(ref: EntityRef, split: string | null, listed: readonly string[] = []): ToolPick {
  if (ref.kind !== "face" && ref.kind !== "body") return { refusal: "wrongKind" };
  if (ref.bodyId === split || listed.includes(ref.bodyId)) return { refusal: "selfBody" };
  return { tool: { kind: "body", body: ref.bodyId } };
}

/** The curve id of a sketch element of the view, or null when it is no curve (the view numbers curves by the digits of their ids). */
export function sketchCurveOf(ref: Extract<EntityRef, { kind: "sketch" }>, timeline: readonly Feature[]): { sketch: string; curve: string } | null {
  const step = timeline.find((f) => f.id === ref.sketchId);
  if (step?.type !== "sketch") return null;
  const curve = curveElements(step.sketch).find((c) => c.kind !== "text" && idNumber(c.id) === ref.entityId);
  return curve ? { sketch: step.id, curve: curve.id } : null;
}

/**
 * A click on a sketch curve for a curves tool: the curve joins the tool, or leaves it when it is in it. The curves of one tool are of one sketch; a
 * curve of another sketch is refused while some are chosen. `base` keeps the projection and its direction.
 */
export function toggledCurves(tool: SplitCurvesTool | null, ref: EntityRef, timeline: readonly Feature[], base: Pick<SplitCurvesTool, "project" | "direction">): { tool: SplitCurvesTool | null } | { refusal: ToolRefusal } {
  if (ref.kind !== "sketch") return { refusal: "wrongKind" };
  const found = sketchCurveOf(ref, timeline);
  if (!found) return { refusal: "wrongKind" };
  const with_ = (sketch: string, curves: string[]): SplitCurvesTool => ({ kind: "curves", sketch, curves, project: base.project, ...(base.direction ? { direction: base.direction } : {}) });
  if (!tool || tool.curves.length === 0) return { tool: with_(found.sketch, [found.curve]) };
  if (tool.sketch !== found.sketch) return { refusal: "otherSketch" };
  if (tool.curves.includes(found.curve)) {
    const rest = tool.curves.filter((c) => c !== found.curve);
    return { tool: rest.length > 0 ? with_(tool.sketch, rest) : null };
  }
  return { tool: with_(tool.sketch, [...tool.curves, found.curve]) };
}

/** Whether two tools are the same reference. */
export const sameTool = (a: SplitTool, b: SplitTool): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * A click as a view direction (a silhouette split): a plane first (its normal), else an axis (datumPick). A flat face of a body the preview shows
 * changed counts too: a silhouette split never cuts a flat face (its outline is no line on it), so the face has the name it has before the step.
 */
export function viewDirectionOf(ref: EntityRef, world: { bodies: readonly BodyView[]; timeline: readonly Feature[] }): GeomRef | null {
  if (ref.kind === "face") {
    const body = world.bodies.find((b) => b.id === ref.bodyId);
    const face = body?.faces[ref.faceId];
    if (body?.preview && face?.plane) return { kind: "bodyFace", face: { body: ref.bodyId, face: storedFaceName(face.refName ?? face.name, world.timeline) } };
  }
  const picked = datumPick(ref, world);
  return "refusal" in picked ? null : (picked.asPlane ?? picked.asAxis ?? null);
}

/** A click on a tool: a chosen one leaves the list, another joins it. */
export function toggledTools(tools: readonly SplitTool[], tool: SplitTool): { tools: SplitTool[]; change: "added" | "removed" } {
  return tools.some((t) => sameTool(t, tool)) ? { tools: tools.filter((t) => !sameTool(t, tool)), change: "removed" } : { tools: [...tools, tool], change: "added" };
}

/** The references a tool stands on (for the lost marks of the dialog and the words of the field). */
export function toolRefs(tool: SplitTool): GeomRef[] {
  switch (tool.kind) {
    case "plane":
      return [tool.plane];
    case "face":
      return [{ kind: "bodyFace", face: tool.face }];
    case "body":
      return [];
    case "curves":
      return tool.curves.map((curve) => ({ kind: "sketchCurve", sketch: tool.sketch, curve }));
  }
}

/** The text of a tool in its field: the plane's name, "Fläche · Körper1", the body's name, or one entry per curve. */
export function toolTexts(tool: SplitTool, words: GeomWords): string[] {
  switch (tool.kind) {
    case "plane":
      return [geomRefText(tool.plane, words)];
    case "face":
      return [geomRefText({ kind: "bodyFace", face: tool.face }, words)];
    case "body":
      return [words.bodyName(tool.body)];
    case "curves":
      return tool.curves.map((curve) => words.sketchName(tool.sketch, curve));
  }
}

/** The entities of the view that show a tool, for the selection look (a face by its name in the shown model; planes and curves are not marked). */
export function shownToolEntities(tools: readonly SplitTool[], bodies: ToolWorld["bodies"]): EntityRef[] {
  const out: EntityRef[] = [];
  for (const tool of tools) {
    if (tool.kind === "body") out.push({ kind: "body", bodyId: tool.body });
    if (tool.kind === "plane" && tool.plane.kind === "originPlane") out.push({ kind: "plane", plane: tool.plane.plane });
    if (tool.kind === "plane" && tool.plane.kind === "construction") out.push({ kind: "construction", stepId: tool.plane.step });
    if (tool.kind === "plane" && tool.plane.kind === "coordinateSystem") out.push({ kind: "construction", stepId: coordinateSystemPartId(tool.plane.step, tool.plane.part) });
    if (tool.kind === "face") {
      const body = bodies.find((b) => b.id === tool.face.body);
      const faceId = body ? body.faces.findIndex((f) => (f.refName ?? f.name) === tool.face.face || f.name === tool.face.face) : -1;
      if (faceId >= 0) out.push({ kind: "face", bodyId: tool.face.body, faceId });
    }
  }
  return out;
}
