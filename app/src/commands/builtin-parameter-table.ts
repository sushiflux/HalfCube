// Commands of the parameter table: "parameters.exportCsv" writes the user parameters to a CSV file the user chooses in the system's save dialog, "parameters.importCsv"
// reads the text of such a file into the document (as ONE undo step; with dryRun it only says what it would do), and "parameters.apply" sets several values together
// as ONE undo step (what the parameter dialog queues while "Automatische Berechnung" is off). The work is in parameters/. The page never names a path: the dialog is
// the only way to a file, and the file name given here is only the dialog's first suggestion.
import { CSV_SEPARATORS } from "../export/csv-text.ts";
import { suggestedFileName } from "../export/export-file.ts";
import { MAX_TABLE_BYTES, TABLE_FILE_EXTENSION, type TableFileBridge } from "../files/table-file-types.ts";
import type { DialogLabels } from "../files/types.ts";
import { i18n } from "../i18n/runtime.ts";
import type { Language } from "../i18n/types.ts";
import { applyParameterImport, planParameterImport, counterAdjusted, skipMessage, type ImportPlan } from "../parameters/parameter-import.ts";
import { parametersCsvBytes, readParametersCsv, type ParameterCsvError } from "../parameters/parameter-csv.ts";
import { applyValueChanges, changeFailureMessage } from "../parameters/value-changes.ts";
import { getDesktopBridge } from "../platform.ts";
import { fail, failParams, type AvailabilityContext, type CommandRegistry, type Unavailable } from "./registry.ts";
import { array, boolean, object, oneOf, optional, quantityInput, quantityText, string } from "./params.ts";

/** What the commands need from outside; the defaults are the desktop bridge and the running interface. Tests hand in their own. */
export interface ParameterTableDeps {
  bridge(): TableFileBridge | undefined;
  language(): Language;
  /** The words of the interface that go into the save dialog and the suggested file name. */
  words(): { fileKind: string; labels: DialogLabels };
}

export const defaultParameterTableDeps: ParameterTableDeps = {
  bridge: () => getDesktopBridge()?.tables,
  language: () => i18n.getState().language,
  words: () => {
    const { t } = i18n.getState();
    return { fileKind: t("main.parameters.fileKind"), labels: { title: t("main.parameters.exportDialogTitle"), filterName: t("main.parameters.fileFilterName") } };
  },
};

const noDesktop: Unavailable = { reason: "needs_desktop", message: "Saving a parameter table is available only in the desktop program." };

/** The head line problem of a file in English, for the answers of commands. */
function fileErrorMessage(error: ParameterCsvError): string {
  switch (error.code) {
    case "unclosedQuote":
      return `A quote that opens in line ${error.line} is never closed.`;
    case "tooManyRows":
      return `The file has more than ${error.max} rows.`;
    case "empty":
      return "The file has no rows.";
    case "noColumn":
      return `The head line has no column for the ${error.missing === "name" ? "name" : "expression"} (found: ${error.found.join(", ") || "none"}).`;
  }
}

/** The answer of an import: the counts and one entry per row, with the reason for a skipped one. */
function planAnswer(plan: ImportPlan, applied: boolean) {
  return {
    applied,
    added: plan.counts.add,
    updated: plan.counts.update,
    unchanged: plan.counts.same,
    skipped: plan.counts.skip,
    rows: plan.rows.map((row) => ({
      line: row.line,
      name: row.name,
      result: row.outcome.kind === "skip" ? ("skipped" as const) : row.outcome.kind === "add" ? ("added" as const) : row.outcome.kind === "update" ? ("updated" as const) : ("unchanged" as const),
      ...(row.outcome.kind === "skip" ? { reason: skipMessage(row.outcome.reason) } : {}),
    })),
  };
}

export function defineParameterTableCommands(registry: CommandRegistry, deps: ParameterTableDeps = defaultParameterTableDeps): void {
  const needsDesktop = (): true | Unavailable => (deps.bridge() ? true : noDesktop);

  registry.define({
    id: "parameters.exportCsv",
    title: "commands.parameters.exportCsv",
    params: object({
      separator: optional(oneOf(CSV_SEPARATORS, { description: "The separator of the columns. Absent: the one of the interface language (semicolon for German, comma for English)." })),
      fileName: optional(string({ minLength: 1, maxLength: 200, description: "The file name the save dialog starts with, without a folder. The dialog stays: there is no way to name a path." })),
    }),
    undo: "none",
    // Reads the committed document only, so it may run while a gesture holds an undo group.
    duringGesture: "run",
    available: (ctx: AvailabilityContext) => {
      const desktop = needsDesktop();
      if (desktop !== true) return desktop;
      return ctx.store.getSnapshot().parameters.length > 0 ? true : { reason: "no_parameters", message: "The document has no parameters to export." };
    },
    run: async (ctx, p) => {
      const bridge = deps.bridge() ?? fail("unavailable", noDesktop.message, { reason: noDesktop.reason });
      const doc = ctx.store.getSnapshot();
      const bytes = parametersCsvBytes(doc, { language: deps.language(), separator: p.separator });
      if (bytes.byteLength > MAX_TABLE_BYTES) return fail("refused", `The file would have ${bytes.byteLength} bytes; at most ${MAX_TABLE_BYTES} bytes can be written.`, { reason: "too_large", size: bytes.byteLength, maxSize: MAX_TABLE_BYTES });
      const words = deps.words();
      const suggestedName = p.fileName ?? suggestedFileName(doc, words.fileKind, TABLE_FILE_EXTENSION);
      let result;
      try {
        result = await bridge.save({ bytes, suggestedName, labels: words.labels });
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error);
        return fail("unavailable", `The desktop program did not take the file: ${text}`, { reason: "bridge_refused", error: text });
      }
      switch (result.kind) {
        case "cancelled":
          return { saved: false as const };
        case "saved":
          return { saved: true as const, name: result.displayName, path: result.displayPath, count: doc.parameters.length };
        case "error": {
          const e = result.error;
          return fail("refused", `The file could not be written (${e.code}${e.systemCode ? `, ${e.systemCode}` : ""}): ${e.systemText || "no system message"}`, { reason: "write_failed", exportError: e });
        }
      }
    },
  });

  registry.define({
    id: "parameters.importCsv",
    title: "commands.parameters.importCsv",
    params: object({
      csv: string({ minLength: 1, maxLength: MAX_TABLE_BYTES, description: "The text of the file: a head line (Name, Unit, Expression, Comment, Favorite; German names work too) and one row per parameter. The separator ; , or tab is found by itself." }),
      dryRun: optional(boolean({ description: "true only reports what would happen and changes nothing." })),
    }),
    run: (ctx, p) => {
      const read = readParametersCsv(p.csv);
      if (!read.ok) return failParams([{ path: "csv", message: fileErrorMessage(read.error), code: read.error.code }]);
      if (p.dryRun === true) return planAnswer(planParameterImport(counterAdjusted(ctx.store), read.records), false);
      const plan = applyParameterImport(ctx.store, read.records);
      return planAnswer(plan, plan.counts.add + plan.counts.update > 0);
    },
  });

  registry.define({
    id: "parameters.apply",
    title: "commands.parameters.apply",
    params: object({
      changes: array(
        object({
          target: oneOf(["parameter", "model"] as const, { description: "\"parameter\": a user parameter (its id, \"q3\"); \"model\": a value of the model (its id as the parameter dialog lists it: \"dimension:<sketch>/<dimension>\" or \"field:<step>/<field>\")." }),
          id: string({ minLength: 1 }),
          value: quantityInput({ description: "A number with a unit or a formula over the parameters and dimensions. The value keeps its kind." }),
        }),
        { minItems: 1, maxItems: 1000, description: "The values to set. They are set together as one undo step; when one of them is refused, none is set." },
      ),
    }),
    run: (ctx, p) => {
      // A sketch that is open owns its own values until it is finished; the user parameters stay open to change.
      if (ctx.workspace.sketch !== null && p.changes.some((c) => c.target === "model")) {
        return fail("unavailable", "A sketch is open: change its values in the sketch, or finish it first.", { reason: "sketch_open" });
      }
      const changes = p.changes.map((c) => ({ kind: c.target, id: c.id, text: quantityText(c.value) }));
      const r = applyValueChanges(ctx.store, changes);
      if (r.ok) return { changed: r.changed };
      return fail("refused", r.failures.map((f) => `Change ${f.index + 1}: ${changeFailureMessage(changes[f.index] as (typeof changes)[number], f.failure)}`).join(" "), {
        reason: "changes_refused",
        failures: r.failures.map((f) => ({ index: f.index, id: (changes[f.index] as (typeof changes)[number]).id })),
      });
    },
  });
}
