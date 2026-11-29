// Extrude commands: a new extrusion and changing an existing one. They use the model layer's ExtrudeEditor, which previews
// the values through the engine and commits only after the preview of exactly these values succeeded, so the command
// commits what the dialog would commit, or nothing.
//
// The input is a sketch region (sketch, region) or a planar body face (face). Body ids are checked here against the document
// with the rules of document/extrude-input.ts (a face body and a join target must be made by an earlier step); whether the face
// exists and is planar only the engine knows, so that comes back as the refused preview (face_not_found, face_not_planar).
import { bodiesBefore, laterUsesOfBody } from "../document/extrude-input.ts";
import type { ExtrudeFeature, HalfCubeDocument, Quantity, SketchFeature } from "../document/types.ts";
import { bodyOf, extrudeFeature, sketchFeature } from "../model/doc-edit.ts";
import type { ExtrudeEditor, ExtrudeParams, ExtrudePatch } from "../model/editors.ts";
import { engineFailure, expectOk, sketchIsOpen } from "./common.ts";
import { object, oneOf, optional, quantity, string } from "./params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "./registry.ts";

const EXTENTS = ["oneSide", "symmetric"] as const satisfies readonly ExtrudeParams["extent"][];
const OPERATIONS = ["newBody", "join"] as const satisfies readonly ExtrudeFeature["operation"][];

const operation = oneOf(OPERATIONS, { description: "newBody makes a new body; join fuses the extruded part into target (default for a face input: its own body)." });
const target = string({ minLength: 1, description: "join: id of the body to fuse into, made by an earlier step. Default for a face input: the face's own body." });

const distance = quantity("length", {
  sign: "nonZero",
  description: "oneSide: the length, its sign is the direction along the sketch normal. symmetric: the total thickness (positive).",
});

function needsSketchStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  const doc = ctx.store.getSnapshot();
  return doc.timeline.some((f) => f.type === "sketch") || doc.components.some((c) => c.bodies.length > 0)
    ? true
    : { reason: "no_sketch", message: "The document has no sketch and no body to extrude." };
}

/** A join target for a step at this place (featureId null: a new step at the end): a body of the document made by an earlier step. */
function checkTarget(doc: HalfCubeDocument, featureId: string | null, body: string): void {
  if (!bodyOf(doc, body)) fail("not_found", `The document has no body "${body}" to join to.`, { id: body });
  if (!bodiesBefore(doc, featureId).includes(body)) {
    fail("refused", `The body "${body}" is not made by a step before this extrusion, so it cannot be joined to.`, { reason: "target_not_before", id: body });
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
  if (extent === "symmetric" && value.value <= 0) {
    failParams([{ path: "distance", message: "A symmetric extrusion needs a positive total thickness.", code: "notPositive" }]);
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
      operation: optional(operation),
      target: optional(target),
    }),
    available: needsSketchStep,
    run: async (ctx, p) => {
      if ((p.sketch === undefined) === (p.face === undefined)) {
        failParams([{ path: "", message: "Name exactly one input: sketch (with region) or face.", code: "oneInput" }]);
      }
      const doc = ctx.store.getSnapshot();
      const extent = p.extent ?? "oneSide";
      if (p.distance) checkThickness(extent, p.distance);
      if (p.face) {
        if (p.region !== undefined) failParams([{ path: "region", message: "A face input has no region.", code: "notAllowed" }]);
        if (!bodyOf(doc, p.face.body)) fail("not_found", `The document has no body "${p.face.body}".`, { id: p.face.body });
        if (p.operation === "newBody" && p.target !== undefined) failParams([{ path: "target", message: "A new body has no join target.", code: "notAllowed" }]);
        if (p.target !== undefined) checkTarget(doc, null, p.target);
        const editor = ctx.model.startFaceExtrude({
          face: { body: p.face.body, face: p.face.face },
          extent,
          ...(p.operation ? { operation: p.operation } : {}),
          ...(p.target !== undefined ? { target: p.target } : {}),
          ...(p.distance ? { distance: p.distance } : {}),
        });
        return commit(editor);
      }
      const sketchId = p.sketch!;
      const sketch = sketchFeature(doc, sketchId) ?? fail("not_found", `The document has no sketch "${sketchId}".`, { id: sketchId });
      if (p.operation === "join" && p.target === undefined) failParams([{ path: "target", message: "A join of a sketch region needs the body to join to.", code: "required" }]);
      if (p.operation !== "join" && p.target !== undefined) failParams([{ path: "target", message: "A new body has no join target.", code: "notAllowed" }]);
      if (p.target !== undefined) checkTarget(doc, null, p.target);
      const regions = await regionsOf(ctx, sketch);
      let region = p.region;
      if (region === undefined) {
        if (regions.length === 0) fail("refused", `The sketch "${sketch.id}" has no closed area to extrude.`, { regions });
        if (regions.length > 1) failParams([{ path: "region", message: `The sketch "${sketch.id}" has ${regions.length} closed areas; name one in "region".`, code: "ambiguous" }]);
        region = regions[0]!;
      } else if (!regions.includes(region)) {
        fail("not_found", `The sketch "${sketch.id}" has no closed area "${region}".`, { id: region, regions });
      }
      const editor = ctx.model.startExtrude({ sketch: sketch.id, region, extent, ...(p.distance ? { distance: p.distance } : {}) });
      if (p.operation === "join") editor.set({ operation: "join", target: p.target! });
      return commit(editor);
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
      operation: optional(operation),
      target: optional(target),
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
      };
      if (Object.keys(patch).length === 0) failParams([{ path: "", message: "Name at least one of region, face, extent, distance, operation and target." }]);
      if (p.face !== undefined) {
        // Another face is for a face extrusion; a sketch extrusion changes its area (region) instead. The body is checked here with the rules of
        // a new step; whether the face exists and is planar only the engine knows, so that comes back as the refused preview.
        if (!feature.face) fail("refused", `The extrusion "${feature.id}" starts from a sketch region, not from a body face; change its region instead.`, { reason: "sketch_input", id: feature.id });
        if (p.region !== undefined) failParams([{ path: "region", message: "A face input has no region.", code: "notAllowed" }]);
        if (!bodyOf(doc, p.face.body)) fail("not_found", `The document has no body "${p.face.body}".`, { id: p.face.body });
        if (!bodiesBefore(doc, feature.id).includes(p.face.body)) {
          fail("refused", `The body "${p.face.body}" is not made by a step before this extrusion, so its faces cannot be extruded here.`, { reason: "face_body_not_before", id: p.face.body });
        }
      }
      const nextOperation = p.operation ?? feature.operation;
      if (nextOperation === "newBody" && p.target !== undefined) failParams([{ path: "target", message: "A new body has no join target.", code: "notAllowed" }]);
      if (nextOperation === "join") {
        // A sketch input switched to join needs its target named; a face input takes its own body.
        if (feature.operation !== "join" && p.target === undefined && !feature.face) {
          failParams([{ path: "target", message: "A join of a sketch region needs the body to join to.", code: "required" }]);
        }
        // A join into the old face's own body follows the new face's body (the editor does the same); one aimed at another body stays.
        const faceBody = p.face?.body ?? feature.face?.body;
        const into = p.target ?? (feature.operation === "join" ? (feature.face && feature.body === feature.face.body ? faceBody : feature.body) : faceBody);
        if (into !== undefined) checkTarget(doc, feature.id, into);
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
