// The commands of the physical material: which material bodies are made of (from the document's list or copied from the library, one undo step) and the
// unit masses are shown in. The material dialog runs the first one when it is confirmed; the later AI interface calls the same ones. The work is in
// materials/assign.ts and document/settings.ts.
import { changeDocumentSettings, MASS_UNITS } from "../document/settings.ts";
import { branding } from "../branding.ts";
import { applyMaterial, type MaterialChoice } from "../materials/assign.ts";
import { shippedLibrary } from "../materials/shipped.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "./dialog-request.ts";
import { fail, failParams, type CommandRegistry } from "./registry.ts";
import { array, object, oneOf, optional, string } from "./params.ts";

/** The main window listens for this and opens the material dialog (the toolbar entry and the command material.open send it). */
export const OPEN_MATERIAL_EVENT = `${branding.slug}:open-material`;

/** What travels with the event: the window sets handled when it opened the dialog, or refused when it cannot (and says why). */
export type OpenMaterialRequest = DialogRequest;

/** Asks the main window to open the material dialog. ok: false says why none opened (no window listens, or a dialog, a function or a sketch holds the window). */
export function requestMaterialDialog(): DialogAnswer {
  return askForDialog<OpenMaterialRequest>(OPEN_MATERIAL_EVENT, { handled: false });
}

export function defineMaterialCommands(registry: CommandRegistry): void {
  registry.define({
    id: "body.setMaterial",
    title: "commands.body.setMaterial",
    params: object({
      bodies: optional(array(string(), { description: "Ids of the bodies to change." })),
      components: optional(array(string(), { description: "Ids of components: every body of each is changed, so every occurrence of it." })),
      material: optional(string({ minLength: 1, description: "The id of a material of the document. Name this or library, or neither to take the material off." })),
      library: optional(string({ minLength: 1, description: "The key of an entry of the material library (\"pla\", \"al6061\"): it is copied into the document, once, and the bodies are made of the copy." })),
      language: optional(oneOf(["de", "en"] as const, { description: "The language of the name the copy of a library entry gets in the document. Default en." })),
    }),
    run: (ctx, p) => {
      if ((p.bodies?.length ?? 0) === 0 && (p.components?.length ?? 0) === 0) fail("invalid_params", "Name at least one body or one component.");
      if (p.material !== undefined && p.library !== undefined) failParams([{ path: "library", message: "Name a material of the document or a library entry, not both." }]);
      const choice: MaterialChoice = p.material !== undefined ? { from: "document", id: p.material } : p.library !== undefined ? { from: "library", key: p.library } : { from: "none" };
      const result = applyMaterial(ctx.store, { bodies: p.bodies, components: p.components }, choice, shippedLibrary(), p.language ?? "en");
      if (result.ok) return { material: result.materialId, bodies: result.bodies, changed: result.changed };
      if (result.reason === "unknown_target") return fail("not_found", `The ${result.kind} "${result.id}" is not in the document.`, { id: result.id });
      if (result.reason === "unknown_material") return fail("not_found", `The document has no material "${result.id}".`, { id: result.id });
      return fail("not_found", `The material library has no entry "${result.id}".`, { id: result.id });
    },
  });

  registry.define({
    id: "document.setMassUnit",
    title: "commands.document.setMassUnit",
    params: object({ unit: oneOf(MASS_UNITS, { description: "The unit masses are shown in: g, kg or lb. Stored masses are not changed; they are computed from volume and density." }) }),
    run: (ctx, p) => {
      const r = changeDocumentSettings(ctx.store, { massUnit: p.unit });
      if (!r.ok) failParams([{ path: r.field, message: `The value of "${r.field}" is not valid.`, code: r.error }]);
      return { settings: r.ok ? r.settings : ctx.store.getSnapshot().settings };
    },
  });

  registry.define({
    id: "material.open",
    title: "commands.material.open",
    params: object({}),
    undo: "none",
    // Opening a dialog changes nothing in the document, so it works while a gesture or another dialog holds the preview.
    duringDialog: "run",
    duringGesture: "run",
    run: () => {
      const r = requestMaterialDialog();
      if (!r.ok) fail("unavailable", `The material dialog cannot be opened: ${r.reason}`, { reason: "no_window" });
      return {};
    },
  });
}
