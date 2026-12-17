// The words and the bookkeeping of the two things the parameter dialog has: the queue of changes of "Automatische Berechnung" (off: a typed
// formula is kept and applied with "Berechnen" as one undo step) and the CSV import and export. Pure: the document in, plain data and words out; the dialog
// (ParametersDialog.tsx) and its windows (ParametersTableDialogs.tsx) draw them and run the commands (commands/builtin-parameter-table.ts).
import type { CommandError } from "../../commands/index.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { MAX_PARAMETER_NAME_LENGTH } from "../../document/parameters.ts";
import { problemFromBridge, problemText } from "../../files/problem.ts";
import type { FileError } from "../../files/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Language, MessageKey } from "../../i18n/types.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";
import { MAX_CSV_ROWS } from "../../parameters/csv-table.ts";
import type { ParameterCsvError } from "../../parameters/parameter-csv.ts";
import type { ImportChange, ImportOutcome, ImportPlan, ImportRow, ImportSkip } from "../../parameters/parameter-import.ts";
import { simulateChanges, type ChangeFailure, type ValueChange } from "../../parameters/value-changes.ts";
import { failureOf, failureText } from "./export-model.ts";
import { buildRows, describeProblem, type FieldProblem, type ParameterRow, type ParameterRows, type ProblemText, type RowOptions } from "./parameters-model.ts";

// ---------------------------------------------------------------------------------------------------------------------------------------
// The queue of "Automatische Berechnung" off

/** What is waiting: the texts typed for the expression of a row, by the key of the row. */
export type PendingTexts = Readonly<Record<string, string>>;

/** The value of a row before and after the queue is calculated. */
export interface ValuePreview {
  from: string;
  to: string;
}

export interface QueueState {
  /** The queued changes in the order of the table, the same text as before left out. */
  changes: ValueChange[];
  /** The key of the row of each change, by position in `changes`. */
  rowKeys: string[];
  /** Why a change fails when the whole queue is calculated together, by the key of its row. */
  problems: Record<string, FieldProblem>;
  /** The rows whose value changes when the queue is calculated (queued rows and the ones that follow them), by key. */
  previews: Record<string, ValuePreview>;
  /** The queue can be calculated: it has changes and none fails. */
  ready: boolean;
}

/** The quantity of a failure's field for the words of a parse problem. */
export function problemOfFailure(failure: ChangeFailure, quantity: ParameterRow["quantity"]): FieldProblem {
  if (failure.field === "id" || failure.field === "name") return { kind: "gone" };
  if (failure.error === "refused") return { kind: "refused", refusal: failure.refusal };
  return { kind: "parse", parse: { ok: false, error: failure.error, text: failure.text, ...(failure.unit !== undefined ? { unit: failure.unit } : {}), ...(failure.expression !== undefined ? { expression: failure.expression } : {}) }, quantity };
}

/**
 * The queue worked out against the document: only the texts that differ from what the row holds count (a text typed back to the old one is no change), rows that are
 * gone are left out, and the whole queue is run together on a scratch copy, so a change that fails with the others (two formulas that would use each other) is
 * marked, and the values the queue would give are known for the preview.
 */
export function queueState(doc: HalfCubeDocument, rows: ParameterRows, pending: PendingTexts, options: RowOptions): QueueState {
  const changes: ValueChange[] = [];
  const rowKeys: string[] = [];
  const quantities: ParameterRow["quantity"][] = [];
  for (const row of rows.all) {
    const text = pending[row.key];
    if (text === undefined || text.trim() === row.expression.trim()) continue;
    changes.push({ kind: row.kind === "user" ? "parameter" : "model", id: row.id, text });
    rowKeys.push(row.key);
    quantities.push(row.quantity);
  }
  if (changes.length === 0) return { changes, rowKeys, problems: {}, previews: {}, ready: false };
  const sim = simulateChanges(doc, changes);
  const problems: Record<string, FieldProblem> = {};
  sim.results.forEach((r, i) => {
    if (!r.ok) problems[rowKeys[i] as string] = problemOfFailure(r.failure, quantities[i] as ParameterRow["quantity"]);
  });
  const after = new Map(buildRows(sim.doc, options).all.map((r) => [r.key, r.value]));
  const previews: Record<string, ValuePreview> = {};
  for (const row of rows.all) {
    const to = after.get(row.key);
    if (to !== undefined && to !== row.value) previews[row.key] = { from: row.value, to };
  }
  return { changes, rowKeys, problems, previews, ready: Object.keys(problems).length === 0 };
}

/** The words of the first problem of a queue, with the name of the row it belongs to (the message line shows it when no field in use has an error). */
export function queueProblemText(t: Translate, rows: ParameterRows, state: QueueState, decimalComma: boolean, label: (row: ParameterRow) => string): ProblemText | null {
  for (const key of state.rowKeys) {
    const problem = state.problems[key];
    if (!problem) continue;
    const row = rows.all.find((r) => r.key === key);
    const words = describeProblem(t, problem, decimalComma);
    return { ...words, text: t("main.parameters.queueRow", { name: row ? label(row) : key, text: words.text }) };
  }
  return null;
}

/** "3 Änderungen noch nicht berechnet." */
export const pendingText = (t: Translate, n: number): string => (n === 1 ? t("main.parameters.pendingOne") : t("main.parameters.pendingMany", { n }));

// ---------------------------------------------------------------------------------------------------------------------------------------
// The import: words for a file and for the rows of its summary

/** The words for a file that cannot be read as a parameter table. */
export function csvErrorText(t: Translate, error: ParameterCsvError): ProblemText {
  const head = t("main.parameters.headImportFile");
  switch (error.code) {
    case "unclosedQuote":
      return { head, text: t("main.parameters.csvError.unclosedQuote", { line: error.line }) };
    case "tooManyRows":
      return { head, text: t("main.parameters.csvError.tooManyRows", { max: Math.min(error.max, MAX_CSV_ROWS) - 1 }) };
    case "empty":
      return { head, text: t("main.parameters.csvError.empty") };
    case "noColumn":
      return {
        head,
        text: t(error.missing === "name" ? "main.parameters.csvError.noColumnName" : "main.parameters.csvError.noColumnExpression", { found: error.found.length > 0 ? error.found.map((f) => `„${f}“`).join(", ") : t("main.parameters.csvError.nothing") }),
      };
  }
}

/** The words of the reason a row is skipped, as one full sentence. */
export function describeSkip(t: Translate, skip: ImportSkip, decimalComma: boolean): string {
  switch (skip.kind) {
    case "noName":
      return t("main.parameters.skip.noName");
    case "duplicate":
      return t("main.parameters.skip.duplicate", { name: skip.name, line: skip.firstLine });
    case "unit":
      return t("main.parameters.skip.unit", { unit: skip.unit });
    case "kind":
      return t(skip.has === "angle" ? "main.parameters.skip.kindAngle" : skip.has === "scalar" ? "main.parameters.skip.kindNumber" : "main.parameters.skip.kindLength");
    case "favorite":
      return t("main.parameters.skip.favorite", { text: skip.text });
    case "noExpression":
      return t("main.parameters.skip.noExpression");
    case "name":
      return t(`main.parameters.nameError.${skip.error}`, { name: skip.name, max: MAX_PARAMETER_NAME_LENGTH });
    case "comment":
      return t("main.parameters.commentTooLong", { chars: skip.chars, max: skip.max, over: skip.chars - skip.max });
    case "value":
      return describeProblem(t, problemOfFailure(skip.failure, skip.quantity), decimalComma).text;
  }
}

const CHANGE_KEY = {
  expression: "main.parameters.changeExpression",
  comment: "main.parameters.changeComment",
  favorite: "main.parameters.changeFavorite",
} as const satisfies Record<ImportChange, MessageKey>;

/** What a row of the summary says in its last column: the reason for a skipped row, the changed columns of an updated one. */
export function rowDetail(t: Translate, outcome: ImportOutcome, decimalComma: boolean): string {
  if (outcome.kind === "skip") return describeSkip(t, outcome.reason, decimalComma);
  if (outcome.kind === "update") return t("main.parameters.changes", { list: outcome.changes.map((c) => t(CHANGE_KEY[c])).join(", ") });
  return "";
}

const RESULT_KEY = {
  add: "main.parameters.resultAdd",
  update: "main.parameters.resultUpdate",
  same: "main.parameters.resultSame",
  skip: "main.parameters.resultSkip",
} as const satisfies Record<ImportOutcome["kind"], MessageKey>;

export const resultText = (t: Translate, outcome: ImportOutcome): string => t(RESULT_KEY[outcome.kind]);

/** The counts of the summary in one line: "5 neu · 3 geändert · 2 unverändert · 2 übersprungen". */
export function countsText(t: Translate, plan: ImportPlan): string {
  const c = plan.counts;
  return [t("main.parameters.countAdd", { n: c.add }), t("main.parameters.countUpdate", { n: c.update }), t("main.parameters.countSame", { n: c.same }), t("main.parameters.countSkip", { n: c.skip })].join(" · ");
}

/** The text "Hinweise kopieren" copies: the skipped rows with line, name and reason. */
export function skippedCopyText(t: Translate, plan: ImportPlan, fileName: string, decimalComma: boolean): string {
  const lines = plan.rows.filter((r: ImportRow) => r.outcome.kind === "skip").map((r) => `${t("main.parameters.skipLine", { line: r.line })}: ${r.name === "" ? "–" : r.name}: ${rowDetail(t, r.outcome, decimalComma)}`);
  return [t("main.parameters.importFile", { name: fileName }), countsText(t, plan), ...lines].join("\n");
}

/** Whether the import has anything to do: a row to add or to change. */
export const importable = (plan: ImportPlan): boolean => plan.counts.add + plan.counts.update > 0;

// ---------------------------------------------------------------------------------------------------------------------------------------
// Failures of the two files

const technical = (blocks: readonly ErrorBlock[]): string => blocks.filter((b) => b.kind === "code").map((b) => b.text).join("\n");
const sentences = (blocks: readonly ErrorBlock[]): string => blocks.filter((b) => b.kind === "text").map((b) => b.text).join(" ");

/** The words for a file that could not be read (HC-FILE-001 and 002): the headline with the file's name, what it means, the system's own text under the details. */
export function readErrorText(t: Translate, language: Language, error: FileError): ProblemText {
  const words = problemText(t, language, problemFromBridge(error, error.path));
  const details = technical(words.details);
  return { head: words.headline, text: words.text, ...(details !== "" ? { details } : {}) };
}

/** The words for an export that failed: a write the main process refused (code and system text), or the file was too large. */
export function writeErrorText(t: Translate, language: Language, error: CommandError): ProblemText {
  const words = failureText(t, language, failureOf(error));
  const details = technical(words.details);
  return { head: words.headline, text: sentences(words.details), ...(details !== "" ? { details } : {}) };
}
