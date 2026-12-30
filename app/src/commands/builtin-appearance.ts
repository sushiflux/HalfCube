// The commands of the appearance: which colour, metalness and roughness bodies, components or single faces are drawn with (from the document's list or
// copied from the library, one undo step), and the opening of the dialog "Erscheinungsbild". The dialog runs the first one when it is confirmed; the later AI
// interface calls the same ones. The work is in materials/assign-appearance.ts and document/materials.ts.
import { languages } from "../i18n/registry.ts";
import { branding } from "../branding.ts";
import { applyAppearance, type AppearanceChoice, type AppearanceTarget } from "../materials/assign-appearance.ts";
import { shippedLibrary } from "../materials/shipped.ts";
import { askForDialog, type DialogAnswer, type DialogRequest } from "./dialog-request.ts";
import { fail, failParams, type CommandRegistry } from "./registry.ts";
import { array, object, oneOf, optional, string } from "./params.ts";

/** The main window listens for this and opens the dialog "Erscheinungsbild" (the toolbar entry, the context menu of a body and the command appearance.open send it). */
export const OPEN_APPEARANCE_EVENT = `${branding.slug}:open-appearance`;

/** What travels with the event: the window sets handled when it opened the dialog, or refused when it cannot (and says why). */
export type OpenAppearanceRequest = DialogRequest;

/** Asks the main window to open the dialog "Erscheinungsbild". ok: false says why none opened (no window listens, or a dialog, a function or a sketch holds the window). */
export function requestAppearanceDialog(): DialogAnswer {
  return askForDialog<OpenAppearanceRequest>(OPEN_APPEARANCE_EVENT, { handled: false });
}

export function defineAppearanceCommands(registry: CommandRegistry): void {
  registry.define({
    id: "body.setAppearance",
    title: "commands.body.setAppearance",
    inOtherDocument: "refuse",
    params: object({
      bodies: optional(array(string(), { description: "Ids of the bodies to draw. With faces: exactly one body." })),
      components: optional(array(string(), { description: "Ids of components: every body in each and below it is drawn. Not together with faces." })),
      faces: optional(array(string({ minLength: 1 }), { description: "Names of faces of the one body in bodies (as the engine names them): only these faces are drawn with the appearance; the others keep the body's." })),
      appearance: optional(string({ minLength: 1, description: "The id of an appearance of the document. Name this or library, or neither to take the own appearance away (the body is drawn with its material's, else the theme's colour)." })),
      library: optional(string({ minLength: 1, description: "The key of an entry of the material library (\"brass\"): it is copied into the document, once, and the target is drawn with the copy." })),
      language: optional(oneOf(languages, { description: "The language of the name the copy of a library entry gets in the document. Default en." })),
    }),
    run: (ctx, p) => {
      const bodies = p.bodies ?? [];
      const components = p.components ?? [];
      if (p.faces !== undefined) {
        if (bodies.length !== 1 || components.length > 0) failParams([{ path: "bodies", message: "Faces belong to exactly one body: name that body in bodies and no component." }]);
        if (p.faces.length === 0) failParams([{ path: "faces", message: "Name at least one face." }]);
      } else if (bodies.length === 0 && components.length === 0) {
        fail("invalid_params", "Name at least one body or one component.");
      }
      if (p.appearance !== undefined && p.library !== undefined) failParams([{ path: "library", message: "Name an appearance of the document or a library entry, not both." }]);
      const choice: AppearanceChoice = p.appearance !== undefined ? { from: "document", id: p.appearance } : p.library !== undefined ? { from: "library", key: p.library } : { from: "none" };
      const target: AppearanceTarget = p.faces !== undefined ? { kind: "faces", body: bodies[0]!, faces: p.faces } : { kind: "bodies", targets: { bodies, components } };
      const result = applyAppearance(ctx.store, target, choice, shippedLibrary(), p.language ?? "en");
      if (result.ok) return { appearance: result.appearanceId, bodies: result.bodies, changed: result.changed };
      if (result.reason === "unknown_target") return fail("not_found", `The ${result.kind} "${result.id}" is not in the document.`, { id: result.id });
      if (result.reason === "unknown_appearance") return fail("not_found", `The document has no appearance "${result.id}".`, { id: result.id });
      return fail("not_found", `The material library has no entry "${result.id}".`, { id: result.id });
    },
  });

  registry.define({
    id: "appearance.open",
    title: "commands.appearance.open",
    params: object({}),
    undo: "none",
    // Opening a dialog changes nothing in the document, so it works while a gesture or another dialog holds the preview.
    duringDialog: "run",
    duringGesture: "run",
    run: () => {
      const r = requestAppearanceDialog();
      if (!r.ok) fail("unavailable", `The appearance dialog cannot be opened: ${r.reason}`, { reason: "no_window" });
      return {};
    },
  });
}
