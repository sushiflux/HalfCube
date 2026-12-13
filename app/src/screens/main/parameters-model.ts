// The model of the parameter dialog ("Parameter ändern"): which rows it shows in which group and order, what each field of a row says, and what a
// typed text would do, checked live on every keystroke without touching the document. Pure: the document in, plain data and codes out; the
// dialog (ParametersDialog.tsx) turns the codes into words with describeProblem and runs the commands (builtin-parameters.ts) that change
// anything.
//
// One flat list (rows.all: the user parameters in document order, then the model values in timeline order); the groups are views of it:
// "Favoriten" (the user parameters marked as favourites), "Benutzer" (all user parameters), "Modell" (the values of the model: dimensions
// of the sketches, formula fields of the steps), "Alle" (everything), chosen with the filter bar of the dialog and narrowed by a search text.
// A check of a typed text runs the document's own function (setParameterValue, setModelValue, addParameter) on a scratch copy of the
// document, so the words and the rules are exactly those of the real change and the dialog can never be stricter or looser than it.
import { removalRefusal, parameterSlotId, PATTERN_FIELDS, patternFieldName, type BindingRefusal } from "../../document/expression-bindings.ts";
import { angleNumberText, lengthNumberText, unitLabelOf } from "../../document/display.ts";
import { modelValues, setModelValue, type ModelValueKind } from "../../document/model-values.ts";
import { addParameter, commentLength, MAX_PARAMETER_NAME_LENGTH, parameterNameError, setParameterValue, type ParameterNameError } from "../../document/parameters.ts";
import { parseQuantity, type QuantityParse } from "../../document/quantity.ts";
import { DocumentStore } from "../../document/store.ts";
import type { HalfCubeDocument, Parameter } from "../../document/types.ts";
import { MAX_PARAMETER_COMMENT_CHARS } from "../../engine/generated/protocol.ts";
import type { Translate } from "../../i18n/core.ts";
import { quantityErrorText } from "../../model/texts.ts";
import { bindingRefusalText } from "../../model/expression-texts.ts";

export type RowGroup = "favorite" | "user" | "model";
export const ROW_GROUPS: readonly RowGroup[] = ["favorite", "user", "model"];

export interface ParameterRow {
  /** Unique among all rows: "user:q3" or "model:<slot>". */
  key: string;
  group: RowGroup;
  kind: "user" | "model";
  /** The id of the parameter (q3), or the id of the model value (the slot of the graph). */
  id: string;
  /** User parameters: the name. Model values: "". */
  name: string;
  /** Model values: the step the value belongs to ("Skizze1", "Extrusion1"). */
  owner: string;
  /** Model values: what the value is called in its step. A dimension has its automatic name (d3), any other value its field key. */
  field: { kind: "dimension"; name: string } | { kind: "field"; field: string } | null;
  /** The text of the expression field: the formula, or the plain value with its unit ("40 mm"). */
  expression: string;
  /** The value as a number of the document unit (or degrees), with the document's decimals. */
  value: string;
  /** "mm", "in" ..., "°", or "" for a plain number. */
  unit: string;
  quantity: ModelValueKind;
  comment: string;
  favorite: boolean;
  /** The row cannot be edited now: a sketch is open and owns the values of its sketch (model values only). */
  locked: boolean;
}

export interface ParameterRows {
  /** The user parameters marked as favourites. */
  favorite: ParameterRow[];
  /** The user parameters that are no favourites. */
  user: ParameterRow[];
  model: ParameterRow[];
  /** Every row of the table in its order: the user parameters (favourites among them) in document order, then the model values. */
  all: ParameterRow[];
}

export interface RowOptions {
  /** German decimal comma in the shown numbers. */
  decimalComma: boolean;
  /** A sketch is open: no model value can be changed here (the sketch owns its values until it is finished). */
  sketchOpen: boolean;
}

const quantityOf = (p: Pick<Parameter, "value">): ModelValueKind => (p.value.unit === "deg" ? "angle" : "length");

function numberText(value: number, quantity: ModelValueKind, doc: HalfCubeDocument, decimalComma: boolean): string {
  if (quantity === "length") return lengthNumberText(value, doc.settings, decimalComma);
  if (quantity === "angle") return angleNumberText(value, doc.settings, decimalComma);
  const text = String(Number(value.toPrecision(12)));
  return decimalComma ? text.replace(".", ",") : text;
}

const unitText = (quantity: ModelValueKind, doc: HalfCubeDocument): string => (quantity === "length" ? unitLabelOf(doc.settings) : quantity === "angle" ? "°" : "");

/** The text a field starts with for a value without a formula of its own: the number with its unit, in the document unit. */
export function plainText(value: number, quantity: ModelValueKind, doc: HalfCubeDocument, decimalComma: boolean): string {
  const unit = unitText(quantity, doc);
  const number = numberText(value, quantity, doc, decimalComma);
  return unit === "" ? number : quantity === "angle" ? `${number}${unit}` : `${number} ${unit}`;
}

/** The user parameters (favourites first, each group in document order) and the model values (timeline order) as rows. */
export function buildRows(doc: HalfCubeDocument, options: RowOptions): ParameterRows {
  const rows: ParameterRows = { favorite: [], user: [], model: [], all: [] };
  for (const p of doc.parameters) {
    const quantity = quantityOf(p);
    const row: ParameterRow = {
      key: `user:${p.id}`,
      group: p.favorite === true ? "favorite" : "user",
      kind: "user",
      id: p.id,
      name: p.name,
      owner: "",
      field: null,
      expression: p.expression ?? plainText(p.value.value, quantity, doc, options.decimalComma),
      value: numberText(p.value.value, quantity, doc, options.decimalComma),
      unit: unitText(quantity, doc),
      quantity,
      comment: p.comment ?? "",
      favorite: p.favorite === true,
      locked: false,
    };
    rows[row.group].push(row);
    rows.all.push(row);
  }
  for (const v of modelValues(doc)) {
    const row: ParameterRow = {
      key: `model:${v.slot}`,
      group: "model",
      kind: "model",
      id: v.slot,
      name: "",
      owner: v.featureName,
      field: v.where.kind === "dimension" ? { kind: "dimension", name: v.where.name } : v.where.kind === "field" ? { kind: "field", field: v.where.field } : null,
      expression: v.expression ?? plainText(v.value, v.kind, doc, options.decimalComma),
      value: numberText(v.value, v.kind, doc, options.decimalComma),
      unit: unitText(v.kind, doc),
      quantity: v.kind,
      comment: "",
      favorite: false,
      locked: options.sketchOpen,
    };
    rows.model.push(row);
    rows.all.push(row);
  }
  return rows;
}

/** Every row in the order the dialog shows them (the flat table). */
export const allRows = (rows: ParameterRows): ParameterRow[] => rows.all;

/** The views of the table: everything, the favourites, the user parameters, the values of the model. */
export type ParameterFilter = "all" | "favorite" | "user" | "model";
export const PARAMETER_FILTERS: readonly ParameterFilter[] = ["all", "favorite", "user", "model"];

/** How many rows each view holds (before a search text narrows them). */
export function filterCounts(rows: ParameterRows): Record<ParameterFilter, number> {
  return { all: rows.all.length, favorite: rows.favorite.length, user: rows.favorite.length + rows.user.length, model: rows.model.length };
}

const inFilter = (row: ParameterRow, filter: ParameterFilter): boolean =>
  filter === "all" || (filter === "favorite" ? row.favorite : filter === "user" ? row.kind === "user" : row.kind === "model");

/** The text a search looks in: name, expression, comment, and for a model value the step and the name of the value in it. */
const searchText = (t: Translate, row: ParameterRow): string =>
  [row.name, row.expression, row.comment, row.owner, row.kind === "model" ? modelFieldLabel(t, row) : ""].join("\n").toLowerCase();

/** The rows the table shows: those of the chosen view that contain the search text (ignoring case and spaces at the ends). */
export function visibleRows(rows: ParameterRows, filter: ParameterFilter, query: string, t: Translate): ParameterRow[] {
  const q = query.trim().toLowerCase();
  return rows.all.filter((row) => inFilter(row, filter) && (q === "" || searchText(t, row).includes(q)));
}

/** What the "Source" column says of a row: "Benutzer" for a user parameter, the name of the step for a model value. */
export const rowSource = (t: Translate, row: Pick<ParameterRow, "kind" | "owner">): string => (row.kind === "user" ? t("main.parameters.sourceUser") : row.owner);

/** The name of a copy: the name with "_2", "_3" ... added until no parameter has it (cut at the end so the longest name still fits). */
export function freeCopyName(doc: HalfCubeDocument, name: string): string {
  for (let n = 2; n < 10_000; n++) {
    const suffix = `_${n}`;
    const candidate = `${Array.from(name).slice(0, MAX_PARAMETER_NAME_LENGTH - suffix.length).join("")}${suffix}`;
    if (parameterNameError(doc, candidate) === null) return candidate;
  }
  return name;
}

/** The fields of the steps the catalogue names (expression.binding.fieldName.*); any other field is shown by its own key. */
const KNOWN_FIELDS: ReadonlySet<string> = new Set(["distance", ...PATTERN_FIELDS.map(patternFieldName)]);

/** What a model value is called inside its step: "d3" for a dimension, "Abstand" for a field of the step. */
export function modelFieldLabel(t: Translate, row: Pick<ParameterRow, "field">): string {
  const field = row.field;
  return field === null ? "" : field.kind === "dimension" ? field.name : KNOWN_FIELDS.has(field.field) ? t(`expression.binding.fieldName.${field.field as "distance"}`) : field.field;
}

/** What a model row is called as a whole, "Extrusion1 › Abstand" or "Skizze1 › d3": the step, an arrow and the name of the value in it. */
export function modelRowLabel(t: Translate, row: Pick<ParameterRow, "owner" | "field">): string {
  const own = modelFieldLabel(t, row);
  return own === "" ? row.owner : `${row.owner} › ${own}`;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// What a typed text would do

/** Why a typed text is not accepted. The dialog words it with describeProblem. */
export type FieldProblem =
  | { kind: "parse"; parse: Extract<QuantityParse, { ok: false }>; quantity: ModelValueKind }
  | { kind: "refused"; refusal: BindingRefusal }
  | { kind: "name"; error: ParameterNameError; name: string }
  | { kind: "comment"; chars: number; max: number }
  | { kind: "gone" };

/** The scratch copy a check runs on: nothing of it ever reaches the real document. */
const scratch = (doc: HalfCubeDocument): DocumentStore => new DocumentStore(doc, { validate: false });

export interface ExpressionCheck {
  problem: FieldProblem | null;
  /** The value the text gives ("34,8 mm"), when it is accepted and is a formula (a plain number needs no echo). */
  result: string | null;
}

/** Checks a text for the expression field of a row: what the change would do to the document. Never changes it. */
export function checkExpression(doc: HalfCubeDocument, row: ParameterRow, text: string, decimalComma: boolean): ExpressionCheck {
  const store = scratch(doc);
  const r = row.kind === "user" ? setParameterValue(store, row.id, text) : setModelValue(store, row.id, text);
  if (r.ok) {
    const value = "parameter" in r ? r.parameter.value.value : r.value.value;
    const isFormula = !(parseQuantity(text, row.quantity === "angle" ? "angle" : "length").ok);
    return { problem: null, result: isFormula ? plainText(value, row.quantity, doc, decimalComma) : null };
  }
  if (r.field === "id") return { problem: { kind: "gone" }, result: null };
  if (r.field === "value") {
    if (r.error === "refused") return { problem: { kind: "refused", refusal: r.refusal }, result: null };
    return { problem: { kind: "parse", parse: { ok: false, error: r.error, text: r.text, ...(r.unit !== undefined ? { unit: r.unit } : {}), ...(r.expression !== undefined ? { expression: r.expression } : {}) }, quantity: row.quantity }, result: null };
  }
  return { problem: { kind: "gone" }, result: null };
}

/** The problem of a typed name for an existing parameter (null: fine; the same name is fine too). */
export function checkName(doc: HalfCubeDocument, id: string, text: string): FieldProblem | null {
  const name = text.trim();
  const error = parameterNameError(doc, name, id);
  return error ? { kind: "name", error, name } : null;
}

/** The problem of a typed comment: more than 500 characters (Unicode code points). null: fine. */
export function checkComment(text: string): FieldProblem | null {
  const chars = commentLength(text);
  return chars > MAX_PARAMETER_COMMENT_CHARS ? { kind: "comment", chars, max: MAX_PARAMETER_COMMENT_CHARS } : null;
}

/** The kind a new parameter gets when the user does not say: an angle when the text names an angle unit, else a length (as parameter.add does). */
export function inferKind(text: string): "length" | "angle" {
  return !parseQuantity(text, "length").ok && parseQuantity(text, "angle").ok ? "angle" : "length";
}

export interface NewParameterCheck {
  name: FieldProblem | null;
  expression: FieldProblem | null;
  /** Both fields are fine and not empty: the parameter can be made. */
  ready: boolean;
}

/** Checks the fields of the new parameter. An empty field is no problem yet (it only keeps "ready" false). */
export function checkNew(doc: HalfCubeDocument, nameText: string, expressionText: string, kind: "length" | "angle"): NewParameterCheck {
  const name = nameText.trim();
  const nameProblem: FieldProblem | null = name === "" ? null : (() => {
    const error = parameterNameError(doc, name);
    return error ? { kind: "name" as const, error, name } : null;
  })();
  let expression: FieldProblem | null = null;
  if (expressionText.trim() !== "") {
    // The value is checked with a name nobody has, so a bad name does not hide a bad value.
    let probe = "probe";
    while (doc.parameters.some((p) => p.name === probe)) probe += "_";
    const r = addParameter(scratch(doc), probe, expressionText, kind);
    if (!r.ok && r.field === "value") {
      expression = r.error === "refused" ? { kind: "refused", refusal: r.refusal } : { kind: "parse", parse: { ok: false, error: r.error, text: r.text, ...(r.unit !== undefined ? { unit: r.unit } : {}), ...(r.expression !== undefined ? { expression: r.expression } : {}) }, quantity: kind };
    }
  }
  return { name: nameProblem, expression, ready: name !== "" && expressionText.trim() !== "" && nameProblem === null && expression === null };
}

/** Whether removing the parameter is refused because formulas use it: the refusal, or null. */
export function removeRefusal(doc: HalfCubeDocument, id: string): BindingRefusal | null {
  return removalRefusal(doc, [parameterSlotId(id)]);
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Words

export interface ProblemText {
  /** A short headline: what failed. */
  head: string;
  /** The full sentence: what is wrong and where to look. */
  text: string;
  /** Technical lines for the copy button only (the document check's own sentences), never shown in the line. */
  details?: string;
}

/** The words for a problem, in the UI language (the catalogue keys are main.parameters.*). */
export function describeProblem(t: Translate, problem: FieldProblem, decimalComma: boolean): ProblemText {
  switch (problem.kind) {
    case "parse":
      return { head: t("main.parameters.headExpression"), text: quantityErrorText(t, problem.parse, problem.quantity === "angle" ? "angle" : "length", decimalComma) };
    case "refused": {
      const text = bindingRefusalText(t, problem.refusal);
      return { head: t("main.parameters.headRefused"), text, ...(problem.refusal.kind === "document" ? { details: problem.refusal.details.join("\n") } : {}) };
    }
    case "name":
      return { head: t("main.parameters.headName"), text: t(`main.parameters.nameError.${problem.error}`, { name: problem.name, max: 64 }) };
    case "comment":
      return { head: t("main.parameters.headComment"), text: t("main.parameters.commentTooLong", { chars: problem.chars, max: problem.max, over: problem.chars - problem.max }) };
    case "gone":
      return { head: t("main.parameters.headGone"), text: t("main.parameters.gone") };
  }
}

/** The text of "Kopieren": the headline and the sentence, as one block, and the technical lines after an empty line when there are any. */
export const problemCopyText = (text: ProblemText): string => `${text.head}\n${text.text}${text.details ? `\n\n${text.details}` : ""}`;

/** The quiet counter under the comment field: "12 von 500 Zeichen" (the number of characters as the document counts them). */
export function commentCounter(t: Translate, text: string): string {
  return t("main.parameters.commentCount", { chars: commentLength(text), max: MAX_PARAMETER_COMMENT_CHARS });
}

/**
 * The quiet line for the field in use, with its full text: a cell may cut a long text with an ellipsis, the line under the table never does.
 * A name and a comment come with their counters, a formula with the value it gives; a plain number needs no line (null).
 */
export function fieldInfo(t: Translate, field: "name" | "expression" | "comment", text: string, result: string | null): string | null {
  if (field === "name") return t("main.parameters.infoName", { chars: Array.from(text).length, max: MAX_PARAMETER_NAME_LENGTH, name: text });
  if (field === "comment") return text === "" ? commentCounter(t, text) : t("main.parameters.infoComment", { chars: commentLength(text), max: MAX_PARAMETER_COMMENT_CHARS, comment: text });
  return result === null ? null : t("main.parameters.infoExpression", { expression: text, result });
}

/** Whether a parameter row of the dialog can be deleted. Model values cannot (they belong to their step). */
export const canRemove = (row: Pick<ParameterRow, "kind">): boolean => row.kind === "user";


// ---------------------------------------------------------------------------------------------------------------------------------------
// The one message line of the dialog

/** What the reserved message line of the dialog shows: an error (red), something quiet about the field in use, or the standing note. */
export interface StripMessage {
  kind: "error" | "info" | "note";
  /** The headline of an error. */
  head?: string;
  text: string;
  /** Technical lines of an error, for the copy button only. */
  details?: string;
}

export interface StripInput {
  /** The problem of the field that has the keyboard. */
  focusedProblem: ProblemText | null;
  /** The result of the last action that failed (a refused removal, a refused change); stays until the next edit. */
  notice: ProblemText | null;
  /** The first problem of any other field with a draft: an error does not vanish when the field loses the focus. */
  otherProblem: ProblemText | null;
  /** Something quiet about the focused field: the value a formula gives, how many characters a comment has. */
  info: string | null;
  /** What a finished action says in a quiet line ("3 Parameter exportiert"); it stays until the next edit and wins over `info` and the note. */
  status?: string | null;
  /** The standing line when nothing else is to say. */
  note: string;
}

/** The message line: the focused field's problem first, then the failed action, then another field's problem, then the status of a finished action, then the quiet info, then the note. */
export function stripMessage(input: StripInput): StripMessage {
  const error = input.focusedProblem ?? input.notice ?? input.otherProblem;
  if (error) return { kind: "error", head: error.head, text: error.text, ...(error.details ? { details: error.details } : {}) };
  if (input.status) return { kind: "info", text: input.status };
  if (input.info !== null) return { kind: "info", text: input.info };
  return { kind: "note", text: input.note };
}
