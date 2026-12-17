// Commands on the document as a whole: undo and redo, the document settings, the named parameters, and the file commands
// (declared now; they run once the desktop program provides its file service).
import { refusalMessage } from "../document/expression-bindings.ts";
import { addParameter, inferParameterKind, removeParameter, renameParameter, setParameterValue, type ParameterResult, type RemoveResult } from "../document/parameters.ts";
import { changeDocumentSettings } from "../document/settings.ts";
import { MAX_DECIMALS, LENGTH_UNITS } from "../document/units.ts";
import type { LengthUnit, Parameter } from "../document/types.ts";
import { refusedDetails } from "./common.ts";
import { fail, failParams, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { object, oneOf, optional, number, quantityInput, quantityText, string } from "./params.ts";
import type { FileService } from "./workspace.ts";

const needsParameters = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.store.getSnapshot().parameters.length > 0 ? true : { reason: "no_parameters", message: "The document has no parameters." };

const needsFiles = (ctx: AvailabilityContext): true | Unavailable =>
  ctx.workspace.files ? true : { reason: "needs_file_service", message: "Saving and opening files is not available in this window (no file service)." };

const files = (ctx: AvailabilityContext): FileService => ctx.workspace.files ?? fail("unavailable", "No file service is available.", { reason: "needs_file_service" });

/** A parameter result as the command's answer: input problems are invalid_params with the document's error code. */
function parameterAnswer(r: ParameterResult | RemoveResult): { parameter?: Parameter } {
  if (r.ok) return "parameter" in r ? { parameter: r.parameter } : {};
  switch (r.field) {
    case "id":
      if (r.error === "inUse") return fail("refused", `The parameter cannot be removed: ${refusalMessage(r.refusal)}`, { id: r.id, reason: "in_use" });
      return fail("not_found", `The document has no parameter "${r.id}".`, { id: r.id });
    case "name":
      return failParams([{ path: "name", message: `The name "${r.name}" cannot be used (${r.error}).`, code: r.error }]);
    case "value":
      if (r.error === "refused") return fail("refused", `The value "${r.text}" cannot be used: ${refusalMessage(r.refusal)}`, refusedDetails(r.refusal));
      return failParams([
        { path: "value", message: `The value "${r.text}" cannot be read (${r.error}${r.expression ? `: ${r.expression.code} at ${r.expression.position}` : ""}).`, code: r.error },
      ]);
  }
}

export function defineDocumentCommands(registry: CommandRegistry): void {
  registry.define({
    id: "edit.undo",
    title: "commands.edit.undo",
    params: object({}),
    undo: "none",
    available: (ctx) => {
      if (ctx.workspace.canUndo) return true;
      return ctx.workspace.sketch
        ? { reason: "sketch_start", message: "Undo inside a sketch reaches back only to when the sketch was opened." }
        : { reason: "nothing_to_undo", message: "There is nothing to undo." };
    },
    run: (ctx) => {
      if (!ctx.workspace.undo()) fail("unavailable", "There is nothing to undo.", { reason: "nothing_to_undo" });
      return {};
    },
  });

  registry.define({
    id: "edit.redo",
    title: "commands.edit.redo",
    params: object({}),
    undo: "none",
    available: (ctx) => (ctx.workspace.canRedo ? true : { reason: "nothing_to_redo", message: "There is nothing to redo." }),
    run: (ctx) => {
      if (!ctx.workspace.redo()) fail("unavailable", "There is nothing to redo.", { reason: "nothing_to_redo" });
      return {};
    },
  });

  registry.define({
    id: "document.setUnits",
    title: "commands.document.setUnits",
    params: object({
      lengthUnit: optional(oneOf(LENGTH_UNITS.map((u) => u.id) as readonly LengthUnit[], { description: "Unit lengths are shown and typed in; stored lengths stay in mm." })),
      lengthDecimals: optional(number({ integer: true, min: 0, max: MAX_DECIMALS, description: "Decimals shown for lengths (at most)." })),
      angleDecimals: optional(number({ integer: true, min: 0, max: MAX_DECIMALS, description: "Decimals shown for angles (at most)." })),
    }),
    run: (ctx, p) => {
      if (p.lengthUnit === undefined && p.lengthDecimals === undefined && p.angleDecimals === undefined) {
        failParams([{ path: "", message: "Name at least one of lengthUnit, lengthDecimals and angleDecimals." }]);
      }
      const r = changeDocumentSettings(ctx.store, p);
      if (!r.ok) failParams([{ path: r.field, message: `The value of "${r.field}" is not valid.`, code: r.error }]);
      return { settings: r.ok ? r.settings : ctx.store.getSnapshot().settings };
    },
  });

  // ---- parameters (document/parameters.ts does the work; every change is one commit)

  registry.define({
    id: "parameter.add",
    title: "commands.parameter.add",
    params: object({
      name: string({ description: "Letters, digits and underscores, starting with a letter or underscore." }),
      value: quantityInput({ description: "A length, an angle with kind \"angle\", or a plain number (a count) with kind \"number\". Text may be a formula over other parameters and dimensions (\"2 * d1\", \"Breite / 2\")." }),
      kind: optional(oneOf(["length", "angle", "number"] as const, { description: "Default: an angle when the value names an angle unit, a number when a formula can only give one, else a length. Name angle for a formula that gives an angle, and number for a count." })),
    }),
    run: (ctx, p) => {
      const text = quantityText(p.value);
      const kind = p.kind === undefined ? inferParameterKind(ctx.store.getSnapshot(), text) : p.kind === "number" ? "scalar" : p.kind;
      return parameterAnswer(addParameter(ctx.store, p.name, text, kind));
    },
  });

  registry.define({
    id: "parameter.rename",
    title: "commands.parameter.rename",
    params: object({ id: string({ minLength: 1 }), name: string() }),
    available: needsParameters,
    run: (ctx, p) => parameterAnswer(renameParameter(ctx.store, p.id, p.name)),
  });

  registry.define({
    id: "parameter.set",
    title: "commands.parameter.set",
    params: object({ id: string({ minLength: 1 }), value: quantityInput({ description: "The parameter keeps its kind (length, angle or number)." }) }),
    available: needsParameters,
    run: (ctx, p) => parameterAnswer(setParameterValue(ctx.store, p.id, quantityText(p.value))),
  });

  registry.define({
    id: "parameter.remove",
    title: "commands.parameter.remove",
    params: object({ id: string({ minLength: 1 }) }),
    available: needsParameters,
    run: (ctx, p) => parameterAnswer(removeParameter(ctx.store, p.id)),
  });

  // ---- files (the desktop program provides the service; the page never sees a path)

  const token = optional(string({ minLength: 1, description: "Opaque file token issued by the main process; absent: the main process shows its file dialog." }));

  registry.define({
    id: "document.new",
    title: "commands.document.new",
    params: object({}),
    undo: "none",
    // The file flow ends a running dialog itself before another document replaces this one (or saves the committed document).
    duringDialog: "run",
    available: needsFiles,
    run: (ctx) => files(ctx).newDocument(),
  });

  registry.define({
    id: "document.open",
    title: "commands.document.open",
    params: object({ token }),
    undo: "none",
    // The file flow ends a running dialog itself before another document replaces this one (or saves the committed document).
    duringDialog: "run",
    available: needsFiles,
    run: (ctx, p) => files(ctx).open(p),
  });

  registry.define({
    id: "document.save",
    title: "commands.document.save",
    params: object({}),
    undo: "none",
    // The file flow ends a running dialog itself before another document replaces this one (or saves the committed document).
    duringDialog: "run",
    // Saving writes the committed snapshot and changes nothing, so it also works while a value field holds an undo group open
    // (Ctrl+S in a dimension box saves the sketch as it is; the typed value then counts as a later change).
    duringGesture: "run",
    available: needsFiles,
    run: (ctx) => files(ctx).save(),
  });

  registry.define({
    id: "document.saveAs",
    title: "commands.document.saveAs",
    params: object({ token }),
    undo: "none",
    // The file flow ends a running dialog itself before another document replaces this one (or saves the committed document).
    duringDialog: "run",
    duringGesture: "run", // like document.save: the committed snapshot is written, the gesture goes on
    available: needsFiles,
    run: (ctx, p) => files(ctx).saveAs(p),
  });

  registry.define({
    id: "import.open",
    title: "commands.import.open",
    params: object({}),
    undo: "none",
    // Choosing the file changes nothing; the dialog that follows is the one place that changes the document, and it only opens when nothing else holds the preview.
    duringDialog: "run",
    duringGesture: "run",
    available: needsFiles,
    run: (ctx) => files(ctx).importFile(),
  });
}
