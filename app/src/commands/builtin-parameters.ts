// Commands of the parameter dialog ("Parameter ändern"): the note and the favourite mark of a parameter, a value of the model set from
// outside its step, and the opening of the dialog itself (for the S-key search; the toolbar opens it the same way). The work is in
// document/parameters.ts and document/model-values.ts; every command that changes the document is one undo step.
import { refusalMessage } from "../document/expression-bindings.ts";
import { setModelValue, type ModelValueResult } from "../document/model-values.ts";
import { setParameterComment, setParameterFavorite, type ParameterNoteResult } from "../document/parameters.ts";
import { branding } from "../branding.ts";
import { refusedDetails } from "./common.ts";
import { fail, failParams, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { boolean, object, quantityInput, quantityText, string } from "./params.ts";

/** The main window listens for this and opens the parameter dialog (the toolbar entries and the command parameters.open send it). */
export const OPEN_PARAMETERS_EVENT = `${branding.slug}:open-parameters`;

/** What travels with the event: the window sets handled when it opened the dialog, or refused when it cannot (and says why). */
export interface OpenParametersRequest {
  handled: boolean;
  refused?: string;
}

/** Asks the main window to open the parameter dialog. ok: false says why none opened (no window listens, or a function holds the preview). */
export function requestParametersDialog(): { ok: true } | { ok: false; reason: string } {
  if (typeof window === "undefined") return { ok: false, reason: "No main window is listening." };
  const detail: OpenParametersRequest = { handled: false };
  window.dispatchEvent(new CustomEvent<OpenParametersRequest>(OPEN_PARAMETERS_EVENT, { detail }));
  return detail.handled ? { ok: true } : { ok: false, reason: detail.refused ?? "No main window is listening." };
}

const needsParameters = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.store.getSnapshot().parameters.length > 0 ? true : { reason: "no_parameters", message: "The document has no parameters." };

const needsModelValues = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.workspace.sketch === null ? true : { reason: "sketch_open", message: "A sketch is open: change its values in the sketch, or finish it first." };

function noteAnswer(r: ParameterNoteResult): Record<string, never> {
  if (r.ok) return {};
  if (r.field === "comment") return failParams([{ path: "comment", message: `The comment has ${r.chars} characters; at most ${r.max} are allowed.`, code: r.error }]);
  return fail("not_found", `The document has no parameter "${r.id}".`, { id: r.id });
}

function modelAnswer(r: ModelValueResult): Record<string, never> {
  if (r.ok) return {};
  if (r.field === "id") return fail("not_found", `The document has no model value "${r.id}".`, { id: r.id });
  if (r.error === "refused") return fail("refused", `The value "${r.text}" cannot be used: ${refusalMessage(r.refusal)}`, refusedDetails(r.refusal));
  return failParams([{ path: "value", message: `The value "${r.text}" cannot be read (${r.error}${r.expression ? `: ${r.expression.code} at ${r.expression.position}` : ""}).`, code: r.error }]);
}

export function defineParameterCommands(registry: CommandRegistry): void {
  registry.define({
    id: "parameter.comment",
    title: "commands.parameter.comment",
    params: object({ id: string({ minLength: 1 }), comment: string({ description: "The note, at most 500 characters (Unicode code points). Empty text removes it." }) }),
    available: needsParameters,
    run: (ctx, p) => noteAnswer(setParameterComment(ctx.store, p.id, p.comment)),
  });

  registry.define({
    id: "parameter.favorite",
    title: "commands.parameter.favorite",
    params: object({ id: string({ minLength: 1 }), favorite: boolean({ description: "true marks the parameter as a favourite, false takes the mark away." }) }),
    available: needsParameters,
    run: (ctx, p) => noteAnswer(setParameterFavorite(ctx.store, p.id, p.favorite)),
  });

  registry.define({
    id: "parameter.setModelValue",
    title: "commands.parameter.setModelValue",
    params: object({
      slot: string({ minLength: 1, description: "The id of the value: \"dimension:<sketch>/<dimension>\" or \"field:<step>/<field>\", as the parameter dialog lists them." }),
      value: quantityInput({ description: "A number with a unit or a formula over the parameters and dimensions (\"2 * d1\", \"Breite / 2\"). The value keeps its kind." }),
    }),
    // A sketch that is open owns its own values until it is finished.
    available: needsModelValues,
    run: (ctx, p) => modelAnswer(setModelValue(ctx.store, p.slot, quantityText(p.value))),
  });

  registry.define({
    id: "parameters.open",
    title: "commands.parameters.open",
    params: object({}),
    undo: "none",
    // Opening a dialog changes nothing in the document, so it works while a gesture or another dialog holds the preview.
    duringDialog: "run",
    duringGesture: "run",
    run: () => {
      const r = requestParametersDialog();
      if (!r.ok) fail("unavailable", `The parameter dialog cannot be opened: ${r.reason}`, { reason: "no_window" });
      return {};
    },
  });
}
