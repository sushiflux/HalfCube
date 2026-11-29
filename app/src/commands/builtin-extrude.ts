// Extrude commands: a new extrusion and changing an existing one. They use the model layer's ExtrudeEditor, which previews
// the values through the engine and commits only after the preview of exactly these values succeeded, so the command
// commits what the dialog would commit, or nothing.
import type { ExtrudeFeature, Quantity, SketchFeature } from "../document/types.ts";
import { extrudeFeature, sketchFeature } from "../model/doc-edit.ts";
import type { ExtrudeEditor, ExtrudeParams } from "../model/editors.ts";
import { engineFailure, expectOk, sketchIsOpen } from "./common.ts";
import { object, oneOf, optional, quantity, string } from "./params.ts";
import { fail, failParams, type AvailabilityContext, type CommandContext, type CommandRegistry, type Unavailable } from "./registry.ts";

const EXTENTS = ["oneSide", "symmetric"] as const satisfies readonly ExtrudeParams["extent"][];

const distance = quantity("length", {
  sign: "nonZero",
  description: "oneSide: the length, its sign is the direction along the sketch normal. symmetric: the total thickness (positive).",
});

function needsSketchStep(ctx: AvailabilityContext): true | Unavailable {
  if (ctx.workspace.sketch) return sketchIsOpen;
  return ctx.store.getSnapshot().timeline.some((f) => f.type === "sketch") ? true : { reason: "no_sketch", message: "The document has no sketch to extrude." };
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
      sketch: string({ minLength: 1, description: "Id of the sketch step." }),
      region: optional(string({ minLength: 1, description: "Key of the closed area; may be left out when the sketch has exactly one." })),
      extent: optional(oneOf(EXTENTS)),
      distance: optional(distance),
    }),
    available: needsSketchStep,
    run: async (ctx, p) => {
      const sketch = sketchFeature(ctx.store.getSnapshot(), p.sketch) ?? fail("not_found", `The document has no sketch "${p.sketch}".`, { id: p.sketch });
      const regions = await regionsOf(ctx, sketch);
      let region = p.region;
      if (region === undefined) {
        if (regions.length === 0) fail("refused", `The sketch "${sketch.id}" has no closed area to extrude.`, { regions });
        if (regions.length > 1) failParams([{ path: "region", message: `The sketch "${sketch.id}" has ${regions.length} closed areas; name one in "region".`, code: "ambiguous" }]);
        region = regions[0]!;
      } else if (!regions.includes(region)) {
        fail("not_found", `The sketch "${sketch.id}" has no closed area "${region}".`, { id: region, regions });
      }
      const extent = p.extent ?? "oneSide";
      if (p.distance) checkThickness(extent, p.distance);
      const editor = ctx.model.startExtrude({ sketch: sketch.id, region, extent, ...(p.distance ? { distance: p.distance } : {}) });
      return commit(editor);
    },
  });

  registry.define({
    id: "extrude.edit",
    title: "commands.extrude.edit",
    params: object({
      feature: string({ minLength: 1, description: "Id of the extrusion step." }),
      region: optional(string({ minLength: 1 })),
      extent: optional(oneOf(EXTENTS)),
      distance: optional(distance),
    }),
    available: needsExtrusion,
    run: async (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      const feature: ExtrudeFeature = extrudeFeature(doc, p.feature) ?? fail("not_found", `The document has no extrusion "${p.feature}".`, { id: p.feature });
      const patch: Partial<ExtrudeParams> = {
        ...(p.region !== undefined ? { region: p.region } : {}),
        ...(p.extent !== undefined ? { extent: p.extent } : {}),
        ...(p.distance !== undefined ? { distance: p.distance } : {}),
      };
      if (Object.keys(patch).length === 0) failParams([{ path: "", message: "Name at least one of region, extent and distance." }]);
      if (p.region !== undefined) {
        const sketch = sketchFeature(doc, feature.profile.sketch) ?? fail("not_found", `The sketch "${feature.profile.sketch}" of the extrusion is gone.`, { id: feature.profile.sketch });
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
