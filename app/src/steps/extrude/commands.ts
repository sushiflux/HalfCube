// Extrude commands: a new extrusion and changing an existing one. They use the model layer's ExtrudeEditor, which previews
// the values through the engine and commits only after the preview of exactly these values succeeded, so the command
// commits what the dialog would commit, or nothing.
//
// The input is a sketch region (sketch, region) or a planar body face (face). Body ids are checked here against the document
// with the rules of document/extrude-input.ts (a face body and a join target must be made by an earlier step); whether the face
// exists and is planar only the engine knows, so that comes back as the refused preview (reference_lost, reference_ambiguous, face_not_planar).
import { bodiesBefore, laterUsesOfBody, sketchFaceBody } from "../../document/extrude-input.ts";
import type { ExtrudeFeature, Quantity, SketchFeature } from "../../document/types.ts";
import { bodyOf, sketchFeature } from "../../model/doc-edit.ts";
import { newComponentFor, newComponentParam } from "../common/new-component-param.ts";
import { extrudeFeature } from "./doc-edit.ts";
import type { ExtrudeEditor, ExtrudeParams, ExtrudePatch } from "../../model/editors.ts";
import { engineFailure, expectOk, sketchIsOpen } from "../../commands/common.ts";
import { array, object, oneOf, optional, quantity, string } from "../../commands/params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "../../commands/registry.ts";
import { geomRef } from "../construction-common/params.ts";
import { EXTRUDE_START_LENGTH_MM } from "./defaults.ts";

const EXTENTS = ["oneSide", "symmetric", "twoSides", "toObject"] as const satisfies readonly ExtrudeParams["extent"][];
const OPERATIONS = ["newBody", "join", "cut", "intersect"] as const satisfies readonly ExtrudeFeature["operation"][];

const operation = oneOf(OPERATIONS, {
  description:
    "newBody makes a new body; join fuses the extruded part into target; cut removes it from target and moreTargets; intersect keeps of them only what lies in it. Default: join for a face input and for a region of a sketch on a body face, newBody otherwise.",
});
const target = string({
  minLength: 1,
  description: "join, cut, intersect: id of the (first) body to work on, made by an earlier step. Default for a face input: the face's own body; for a region of a sketch on a body face: that body.",
});
const moreTargets = array(string({ minLength: 1 }), { description: "cut and intersect only: further bodies of earlier steps to work on, besides target." });

const distance = quantity("length", {
  sign: "nonZero",
  description:
    "oneSide: the length, its sign is the direction along the sketch normal. symmetric: the total thickness (positive). twoSides: the length along the sketch normal (positive). toObject: only the sign counts, the direction.",
});

// The values beyond the distance, for a sketch input only (a face input has none of them).
const taper = quantity("angle", { description: "Degrees, between -90 and 90 (both excluded): the angle the side walls lean; positive narrows the profile along the extrusion. Default 0." });
const distance2 = quantity("length", { sign: "positive", description: "twoSides only: the length against the sketch normal. Default 10 mm." });
const taper2 = quantity("angle", { description: "twoSides only: the taper of the second side, like taper. Default 0." });
const startOffset = quantity("length", { description: "The extrusion starts on the sketch plane moved by this much along its normal (against it when negative). Default 0." });
const toObject = geomRef("plane", { description: "toObject only (and then required): the origin plane, construction plane or planar body face the extrusion runs up to." });
const regions = array(string({ minLength: 1 }), { description: "Keys of further closed areas of the same sketch, extruded together with region in one tool body." });

/** The values of the second group as the commands take them. */
interface ExtendedParams {
  taper?: Quantity | undefined;
  distance2?: Quantity | undefined;
  taper2?: Quantity | undefined;
  startOffset?: Quantity | undefined;
  toObject?: ExtrudeParams["toObject"] | undefined;
  regions?: string[] | undefined;
}

/**
 * The patch the values beyond the distance make, after the rules of the engine's checkExtended: a face input has none of them, the second
 * side belongs to twoSides, the object to toObject, a taper stays within 90 degrees. `before` is what the step has (an edit): the second
 * side starts at 10 mm like in the dialog when the extent becomes twoSides without one.
 */
function extendedPatch(p: ExtendedParams, extent: ExtrudeParams["extent"], faceInput: boolean, before: Partial<ExtrudeParams> = {}): ExtrudePatch {
  const given = (["taper", "distance2", "taper2", "startOffset", "toObject", "regions"] as const).filter((key) => p[key] !== undefined);
  if (faceInput) {
    if (given.length > 0) failParams([{ path: given[0]!, message: `${given[0]!} is for an extrusion of a sketch region; a face input has none of the extended values.`, code: "notAllowed" }]);
    if (extent === "twoSides" || extent === "toObject") failParams([{ path: "extent", message: `A face input is oneSide or symmetric, not ${extent}.`, code: "notAllowed" }]);
    return {};
  }
  for (const key of ["taper", "taper2"] as const) {
    const value = p[key];
    if (value !== undefined && !(Math.abs(value.value) < 90)) failParams([{ path: key, message: `${key} is between -90 and 90 degrees, both excluded.`, code: "outOfRange" }]);
  }
  if (extent !== "twoSides") {
    for (const key of ["distance2", "taper2"] as const) if (p[key] !== undefined) failParams([{ path: key, message: `${key} belongs to the extent twoSides only.`, code: "notAllowed" }]);
  }
  if (extent === "toObject") {
    if (p.toObject === undefined && !before.toObject) failParams([{ path: "toObject", message: "The extent toObject needs the plane or face to run up to in toObject.", code: "required" }]);
  } else if (p.toObject !== undefined) {
    failParams([{ path: "toObject", message: "toObject belongs to the extent toObject only.", code: "notAllowed" }]);
  }
  const out: ExtrudePatch = {};
  if (p.taper !== undefined) out.taper = p.taper;
  if (p.taper2 !== undefined) out.taper2 = p.taper2;
  if (p.startOffset !== undefined) out.startOffset = p.startOffset;
  if (p.toObject !== undefined) out.toObject = p.toObject;
  if (p.regions !== undefined) out.regions = p.regions;
  if (extent === "twoSides") out.distance2 = p.distance2 ?? before.distance2 ?? { value: EXTRUDE_START_LENGTH_MM, unit: "mm" };
  return out;
}

function needsSketchStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  const doc = ctx.store.getSnapshot();
  return doc.timeline.some((f) => f.type === "sketch") || doc.components.some((c) => c.bodies.length > 0)
    ? true
    : { reason: "no_sketch", message: "The document has no sketch and no body to extrude." };
}

/** A target body (join, cut, intersect) for a step at this place (featureId null: a new step at the end): a body of the document made by an earlier step. */
function checkTarget(ctx: CommandContext, featureId: string | null, body: string): void {
  const doc = ctx.store.getSnapshot();
  if (!bodyOf(doc, body)) fail("not_found", `The document has no body "${body}" to work on.`, { id: body });
  if (!bodiesBefore(doc, featureId, ctx.store.activeComponent).includes(body)) {
    fail("refused", `The body "${body}" is not made by a step before this extrusion, so the extrusion cannot work on it.`, { reason: "target_not_before", id: body });
  }
}

function needsExtrusion(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "extrude") ? true : { reason: "no_extrusion", message: "The document has no extrusion." };
}

/** The keys of the closed areas of a sketch, asked from the engine. */
async function regionsOf(ctx: CommandContext, sketch: SketchFeature): Promise<string[]> {
  try {
    return (await ctx.model.sketchProfiles(sketch)).profiles.map((p) => p.key);
  } catch (e) {
    return engineFailure(e, `The closed areas of the sketch "${sketch.id}" could not be computed`);
  }
}

function checkThickness(extent: ExtrudeParams["extent"], value: Quantity): void {
  if ((extent === "symmetric" || extent === "twoSides") && value.value <= 0) {
    failParams([{ path: "distance", message: `A ${extent === "symmetric" ? "symmetric" : "two-sided"} extrusion needs a positive length.`, code: "notPositive" }]);
  }
}

/** The rules of the targets of an operation: only a body-changing operation has them, and only cut and intersect have more than one. */
function checkTargets(ctx: CommandContext, featureId: string | null, op: ExtrudeFeature["operation"] | undefined, first: string | undefined, more: string[] | undefined): void {
  if (op === "newBody" && first !== undefined) failParams([{ path: "target", message: "A new body has no target body.", code: "notAllowed" }]);
  if (more !== undefined) {
    if (op !== "cut" && op !== "intersect") failParams([{ path: "moreTargets", message: "moreTargets belongs to cut and intersect only.", code: "notAllowed" }]);
    more.forEach((id, i) => {
      checkTarget(ctx, featureId, id);
      if (id === first || more.indexOf(id) < i) failParams([{ path: `moreTargets[${i}]`, message: `The body "${id}" is named twice as a target.`, code: "duplicate" }]);
    });
  }
}

/** Commits the editor's values; on a refusal the preview is cancelled and nothing is committed. */
async function commit(editor: ExtrudeEditor) {
  const outcome = await editor.commit();
  if (!outcome.ok) {
    editor.cancel();
    expectOk(outcome);
  }
  return { feature: editor.featureId, body: editor.getView().bodyId };
}

export function defineExtrudeCommands(registry: CommandRegistry): void {
  registry.define({
    id: "extrude.create",
    title: "commands.extrude.create",
    params: object({
      sketch: optional(string({ minLength: 1, description: "Id of the sketch step (a sketch input; give either sketch or face)." })),
      region: optional(string({ minLength: 1, description: "Key of the closed area; may be left out when the sketch has exactly one." })),
      face: optional(
        object(
          { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) },
          { description: "A planar body face to extrude (a face input; give either sketch or face)." },
        ),
      ),
      extent: optional(oneOf(EXTENTS)),
      distance: optional(distance),
      taper: optional(taper),
      distance2: optional(distance2),
      taper2: optional(taper2),
      startOffset: optional(startOffset),
      toObject: optional(toObject),
      regions: optional(regions),
      operation: optional(operation),
      target: optional(target),
      moreTargets: optional(moreTargets),
      newComponent: newComponentParam,
    }),
    available: needsSketchStep,
    run: async (ctx, p) => {
      if ((p.sketch === undefined) === (p.face === undefined)) {
        failParams([{ path: "", message: "Name exactly one input: sketch (with region) or face.", code: "oneInput" }]);
      }
      const doc = ctx.store.getSnapshot();
      const extent = p.extent ?? "oneSide";
      if (p.distance) checkThickness(extent, p.distance);
      const extended = extendedPatch(p, extent, p.face !== undefined);
      checkTargets(ctx, null, p.operation, p.target, p.moreTargets);
      if (p.face) {
        if (p.region !== undefined) failParams([{ path: "region", message: "A face input has no region.", code: "notAllowed" }]);
        if (!bodyOf(doc, p.face.body)) fail("not_found", `The document has no body "${p.face.body}".`, { id: p.face.body });
        if (p.target !== undefined) checkTarget(ctx, null, p.target);
        const inComponent = newComponentFor(ctx, p.newComponent, p.operation === "newBody");
        const editor = ctx.model.startFaceExtrude({
          face: { body: p.face.body, face: p.face.face },
          extent,
          ...(p.operation ? { operation: p.operation } : {}),
          ...(p.target !== undefined ? { target: p.target } : {}),
          ...(p.distance ? { distance: p.distance } : {}),
        });
        if (p.moreTargets !== undefined) editor.set({ moreTargets: p.moreTargets });
        return inComponent(editor, commit);
      }
      const sketchId = p.sketch!;
      const sketch = sketchFeature(doc, sketchId) ?? fail("not_found", `The document has no sketch "${sketchId}".`, { id: sketchId });
      // A region of a sketch on a body face is joined to that body unless the caller says otherwise.
      const faceBody = sketchFaceBody(doc, sketch.id);
      const op = p.operation ?? (faceBody !== null ? "join" : "newBody");
      const into = p.target ?? (op !== "newBody" ? (faceBody ?? undefined) : undefined);
      if (op === "newBody" && p.target !== undefined) failParams([{ path: "target", message: "A new body has no target body.", code: "notAllowed" }]);
      if (op !== "newBody" && into === undefined) failParams([{ path: "target", message: `A ${op} of a sketch region needs the body to work on in target.`, code: "required" }]);
      if (into !== undefined) checkTarget(ctx, null, into);
      const regions = await regionsOf(ctx, sketch);
      let region = p.region;
      if (region === undefined) {
        if (regions.length === 0) fail("refused", `The sketch "${sketch.id}" has no closed area to extrude.`, { regions });
        if (regions.length > 1) failParams([{ path: "region", message: `The sketch "${sketch.id}" has ${regions.length} closed areas; name one in "region".`, code: "ambiguous" }]);
        region = regions[0]!;
      } else if (!regions.includes(region)) {
        fail("not_found", `The sketch "${sketch.id}" has no closed area "${region}".`, { id: region, regions });
      }
      const inComponent = newComponentFor(ctx, p.newComponent, op === "newBody");
      const editor = ctx.model.startExtrude({
        sketch: sketch.id,
        region,
        extent,
        operation: op,
        ...(into !== undefined ? { target: into } : {}),
        ...(p.distance ? { distance: p.distance } : {}),
      });
      const more: ExtrudePatch = { ...extended, ...(p.moreTargets !== undefined ? { moreTargets: p.moreTargets } : {}) };
      if (Object.keys(more).length > 0) editor.set(more);
      return inComponent(editor, commit);
    },
  });

  registry.define({
    id: "extrude.edit",
    title: "commands.extrude.edit",
    params: object({
      feature: string({ minLength: 1, description: "Id of the extrusion step." }),
      region: optional(string({ minLength: 1 })),
      face: optional(
        object(
          { body: string({ minLength: 1, description: "Id of the body." }), face: string({ minLength: 1, description: "Persistent face name, e.g. f2:end." }) },
          { description: "A face extrusion only: the planar body face to start from instead (repairs a step whose face an earlier change took away). The body must be made by an earlier step." },
        ),
      ),
      extent: optional(oneOf(EXTENTS)),
      distance: optional(distance),
      taper: optional(taper),
      distance2: optional(distance2),
      taper2: optional(taper2),
      startOffset: optional(startOffset),
      toObject: optional(toObject),
      regions: optional(regions),
      operation: optional(operation),
      target: optional(target),
      moreTargets: optional(moreTargets),
    }),
    available: needsExtrusion,
    run: async (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      const feature: ExtrudeFeature = extrudeFeature(doc, p.feature) ?? fail("not_found", `The document has no extrusion "${p.feature}".`, { id: p.feature });
      const patch: ExtrudePatch = {
        ...(p.region !== undefined ? { region: p.region } : {}),
        ...(p.face !== undefined ? { face: { body: p.face.body, face: p.face.face } } : {}),
        ...(p.extent !== undefined ? { extent: p.extent } : {}),
        ...(p.distance !== undefined ? { distance: p.distance } : {}),
        ...(p.operation !== undefined ? { operation: p.operation } : {}),
        ...(p.target !== undefined ? { target: p.target } : {}),
        ...(p.moreTargets !== undefined ? { moreTargets: p.moreTargets } : {}),
      };
      const nextExtent = p.extent ?? feature.extent;
      const extended = extendedPatch(p, nextExtent, feature.face !== undefined, {
        ...(feature.distance2 ? { distance2: feature.distance2 } : {}),
        ...(feature.toObject ? { toObject: feature.toObject } : {}),
      });
      // Only what the command was given or what the new extent needs (the second side's length) is changed.
      Object.assign(patch, extended);
      if (Object.keys(patch).length === 0) failParams([{ path: "", message: "Name at least one of region, face, extent, distance, taper, distance2, taper2, startOffset, toObject, regions, operation, target and moreTargets." }]);
      if (p.face !== undefined) {
        // Another face is for a face extrusion; a sketch extrusion changes its area (region) instead. The body is checked here with the rules of
        // a new step; whether the face exists and is planar only the engine knows, so that comes back as the refused preview.
        if (!feature.face) fail("refused", `The extrusion "${feature.id}" starts from a sketch region, not from a body face; change its region instead.`, { reason: "sketch_input", id: feature.id });
        if (p.region !== undefined) failParams([{ path: "region", message: "A face input has no region.", code: "notAllowed" }]);
        if (!bodyOf(doc, p.face.body)) fail("not_found", `The document has no body "${p.face.body}".`, { id: p.face.body });
        if (!bodiesBefore(doc, feature.id, null).includes(p.face.body)) {
          fail("refused", `The body "${p.face.body}" is not made by a step before this extrusion, so its faces cannot be extruded here.`, { reason: "face_body_not_before", id: p.face.body });
        }
      }
      const nextOperation = p.operation ?? feature.operation;
      checkTargets(ctx, feature.id, nextOperation, p.target, p.moreTargets);
      if (nextOperation !== "newBody") {
        // A sketch input switched to join needs its target named, unless its sketch lies on a body face (that body); a face input
        // takes its own body.
        if (feature.operation === "newBody" && p.target === undefined && !feature.face && !(feature.profile && sketchFaceBody(doc, feature.profile.sketch) !== null)) {
          failParams([{ path: "target", message: `A ${nextOperation} of a sketch region needs the body to work on in target.`, code: "required" }]);
        }
        // A join into the old face's own body follows the new face's body (the editor does the same); one aimed at another body stays.
        const faceBody = p.face?.body ?? feature.face?.body ?? (feature.profile ? (sketchFaceBody(doc, feature.profile.sketch) ?? undefined) : undefined);
        const into = p.target ?? (feature.operation !== "newBody" ? (feature.face && feature.body === feature.face.body ? faceBody : feature.body) : faceBody);
        if (into !== undefined) checkTarget(ctx, feature.id, into);
        if (feature.operation === "newBody") {
          const users = laterUsesOfBody(doc, feature.id, feature.body);
          if (users.length > 0) {
            fail("refused", `The body "${feature.body}" of the extrusion "${feature.id}" is used by later steps (${users.join(", ")}); it cannot become a join.`, {
              reason: "body_in_use",
              id: feature.body,
              steps: users,
            });
          }
        }
      }
      if (p.region !== undefined) {
        // A face extrusion has no sketch region to change; its face is chosen again in the command instead.
        const profile = feature.profile ?? fail("refused", `The extrusion "${feature.id}" starts from a body face, not from a sketch region.`, { reason: "face_input", id: feature.id });
        const sketch = sketchFeature(doc, profile.sketch) ?? fail("not_found", `The sketch "${profile.sketch}" of the extrusion is gone.`, { id: profile.sketch });
        const regions = await regionsOf(ctx, sketch);
        if (!regions.includes(p.region)) fail("not_found", `The sketch "${sketch.id}" has no closed area "${p.region}".`, { id: p.region, regions });
      }
      checkThickness(patch.extent ?? feature.extent, patch.distance ?? feature.distance);
      const editor = ctx.model.editExtrude(feature.id);
      editor.set(patch);
      return commit(editor);
    },
  });
}
