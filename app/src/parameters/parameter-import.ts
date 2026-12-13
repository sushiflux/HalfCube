// The import of a parameter table: what reading the records of a CSV file would do to the document, row by row, worked out on a scratch copy so nothing real is
// touched (planParameterImport), and the same plan made against a real store and committed as ONE undo step (applyParameterImport, used by the command).
//
// A row names a parameter. One that exists already (the name is compared like the document compares names: ignoring case) is updated in the columns the file has:
// the expression, the comment and the favourite mark; it keeps its own name and its kind. One that does not exist is added. A row that cannot be used is skipped, with
// the reason, and never stops the others: a bad name, a bad or unknown unit, an expression the document refuses (also one that would close a loop), a comment that is
// too long, a name that appears twice in the file (the first row counts), a unit that would turn a length into an angle.
//
// Rows may use each other in any order ("B = 2 * A" before "A = 10 mm"): a row that fails is tried again after the others as long as any row was applied in the
// round, so the order of the file does not matter. What is still failing at the end is skipped with its last reason. The rules are those of the dialog's own
// commands (document/parameters.ts), so the import is never stricter or looser than typing the same values.
import { refusalMessage } from "../document/expression-bindings.ts";
import { documentRefusal } from "../document/value-refusal.ts";
import { addParameter, commentLength, setParameterComment, setParameterFavorite, setParameterValue, type ParameterNameError, type ParameterResult } from "../document/parameters.ts";
import { parseQuantity } from "../document/quantity.ts";
import { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument, Parameter } from "../document/types.ts";
import { MAX_PARAMETER_COMMENT_CHARS } from "../engine/generated/protocol.ts";
import { favoriteOf, unitKindOf, type ParameterRecord } from "./parameter-csv.ts";

export type ValueFailure = Extract<ParameterResult, { field: "value" }>;

export type ImportSkip =
  /** The name cell is empty. */
  | { kind: "noName" }
  /** The name stands in the file more than once; the first row counts. */
  | { kind: "duplicate"; name: string; firstLine: number }
  /** The unit cell names no unit of length and no angle. */
  | { kind: "unit"; unit: string }
  /** The unit says length where the parameter is an angle, or the other way round; a parameter keeps its kind. */
  | { kind: "kind"; wanted: "length" | "angle"; has: "length" | "angle" }
  /** The favourite cell means neither yes nor no. */
  | { kind: "favorite"; text: string }
  /** The name cannot be used (a new parameter). */
  | { kind: "name"; error: ParameterNameError; name: string }
  | { kind: "comment"; chars: number; max: number }
  /** A new parameter without an expression. */
  | { kind: "noExpression" }
  /** The expression is not accepted (unreadable, wrong unit, unknown name, a loop, refused by the document). */
  | { kind: "value"; failure: ValueFailure; quantity: "length" | "angle" };

export type ImportChange = "expression" | "comment" | "favorite";

export type ImportOutcome =
  | { kind: "add" }
  | { kind: "update"; changes: ImportChange[] }
  /** The parameter exists and the file says what it already has. */
  | { kind: "same" }
  | { kind: "skip"; reason: ImportSkip };

export interface ImportRow {
  line: number;
  name: string;
  outcome: ImportOutcome;
}

export interface ImportCounts {
  add: number;
  update: number;
  same: number;
  skip: number;
}

export interface ImportPlan {
  /** One entry per record of the file, in the file's order. */
  rows: ImportRow[];
  counts: ImportCounts;
  /** The document after the import (the document itself when nothing changes). */
  doc: HalfCubeDocument;
}

/** Names are compared like the document compares them: ignoring case and Unicode composition. */
export const nameKey = (name: string): string => name.normalize("NFC").toLowerCase();

const BARE_NUMBER = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

const kindOf = (p: Pick<Parameter, "value">): "length" | "angle" => (p.value.unit === "deg" ? "angle" : "length");

/** The kind a text means when nothing else says: an angle when it names an angle unit, else a length (as the command parameter.add decides). */
const inferKind = (text: string): "length" | "angle" => (!parseQuantity(text, "length").ok && parseQuantity(text, "angle").ok ? "angle" : "length");

interface Todo {
  index: number;
  line: number;
  name: string;
  /** The id of the parameter that has the name already; null: a new one. */
  existing: string | null;
  kind: "length" | "angle";
  /** The text of the value, with the unit of the unit column written in where the cell has only a number; null: nothing to set. */
  expression: string | null;
  comment: string | null;
  favorite: boolean | null;
  last: ImportSkip;
}

function failureOf(r: Exclude<ParameterResult, { ok: true }>, kind: "length" | "angle"): ImportSkip {
  if (r.field === "name") return { kind: "name", error: r.error, name: r.name };
  if (r.field === "value") return { kind: "value", failure: r, quantity: kind };
  // The parameter vanished between the checks and the change: nothing in the plan can do that, so the row is simply not usable.
  return { kind: "noName" };
}

function applyRow(store: DocumentStore, todo: Todo): { ok: true; outcome: ImportOutcome } | { ok: false; reason: ImportSkip } {
  const changes: ImportChange[] = [];
  let id = todo.existing;
  if (id === null) {
    const r = addParameter(store, todo.name, todo.expression ?? "", todo.kind);
    if (!r.ok) return { ok: false, reason: failureOf(r, todo.kind) };
    id = r.parameter.id;
  } else if (todo.expression !== null) {
    // A change is told by the snapshot: a command that changes nothing commits nothing.
    const before = store.getSnapshot();
    const r = setParameterValue(store, id, todo.expression);
    if (!r.ok) return { ok: false, reason: failureOf(r, todo.kind) };
    if (store.getSnapshot() !== before) changes.push("expression");
  }
  // The comment was checked before; setParameterComment cannot refuse it here.
  if (todo.comment !== null) {
    const before = store.getSnapshot();
    setParameterComment(store, id, todo.comment);
    if (store.getSnapshot() !== before) changes.push("comment");
  }
  if (todo.favorite !== null) {
    const before = store.getSnapshot();
    setParameterFavorite(store, id, todo.favorite);
    if (store.getSnapshot() !== before) changes.push("favorite");
  }
  return { ok: true, outcome: todo.existing === null ? { kind: "add" } : changes.length > 0 ? { kind: "update", changes } : { kind: "same" } };
}

/** What the records would do to the document. The counters of ids are those of `doc`; a caller that commits uses counterAdjusted() first. */
export function planParameterImport(doc: HalfCubeDocument, records: readonly ParameterRecord[]): ImportPlan {
  const outcomes: (ImportOutcome | null)[] = records.map(() => null);
  const todos: Todo[] = [];
  const seen = new Map<string, number>();
  records.forEach((record, index) => {
    const skip = (reason: ImportSkip): void => {
      outcomes[index] = { kind: "skip", reason };
    };
    const name = record.name.trim();
    if (name === "") return skip({ kind: "noName" });
    const key = nameKey(name);
    const first = seen.get(key);
    if (first !== undefined) return skip({ kind: "duplicate", name, firstLine: first });
    seen.set(key, record.line);
    const unit = unitKindOf(record.unit ?? "");
    if (unit === null) return skip({ kind: "unit", unit: (record.unit ?? "").trim() });
    let favorite: boolean | null = null;
    if (record.favorite !== null) {
      favorite = favoriteOf(record.favorite);
      if (favorite === null) return skip({ kind: "favorite", text: record.favorite.trim() });
    }
    if (record.comment !== null && commentLength(record.comment) > MAX_PARAMETER_COMMENT_CHARS) {
      return skip({ kind: "comment", chars: commentLength(record.comment), max: MAX_PARAMETER_COMMENT_CHARS });
    }
    const existing = doc.parameters.find((p) => nameKey(p.name) === key) ?? null;
    let expression = record.expression === null || record.expression.trim() === "" ? null : record.expression.trim();
    if (existing === null && expression === null) return skip({ kind: "noExpression" });
    const wanted = unit === "none" ? undefined : unit.kind;
    const has = existing ? kindOf(existing) : undefined;
    if (wanted !== undefined && has !== undefined && wanted !== has) return skip({ kind: "kind", wanted, has });
    const kind = has ?? wanted ?? (expression !== null ? inferKind(expression) : "length");
    // A bare number with a unit of its own column means that unit ("40" and "mm").
    if (expression !== null && unit !== "none" && unit.kind === "length" && BARE_NUMBER.test(expression)) expression = `${expression} ${unit.label}`;
    todos.push({ index, line: record.line, name, existing: existing?.id ?? null, kind, expression, comment: record.comment, favorite, last: { kind: "noName" } });
  });

  const store = new DocumentStore(doc, { validate: false });
  let pending = todos;
  for (let progress = true; progress && pending.length > 0; ) {
    progress = false;
    const stillFailing: Todo[] = [];
    for (const todo of pending) {
      const r = applyRow(store, todo);
      if (r.ok) {
        outcomes[todo.index] = r.outcome;
        progress = true;
      } else {
        todo.last = r.reason;
        stillFailing.push(todo);
      }
    }
    pending = stillFailing;
  }
  for (const todo of pending) outcomes[todo.index] = { kind: "skip", reason: todo.last };

  const rows: ImportRow[] = records.map((record, index) => ({ line: record.line, name: record.name.trim(), outcome: outcomes[index] ?? { kind: "skip", reason: { kind: "noName" } } }));
  const counts: ImportCounts = { add: 0, update: 0, same: 0, skip: 0 };
  for (const row of rows) counts[row.outcome.kind]++;
  return { rows, counts, doc: store.getSnapshot() };
}

/** The document with the id counters raised to those of the store, so a plan made from it hands out ids the store has never used (undo does not give an id back). */
export function counterAdjusted(store: DocumentStore): HalfCubeDocument {
  const doc = store.getSnapshot();
  const nextId = Math.max(doc.nextId, store.nextIdValue);
  const nextParameter = Math.max(doc.nextParameter ?? 0, store.nextParameterValue);
  if (nextId === doc.nextId && nextParameter === (doc.nextParameter ?? 0)) return doc;
  return { ...doc, nextId, ...(nextParameter > 0 ? { nextParameter } : {}) };
}

/**
 * Plans the import against a real store and commits what it can as one commit (one undo step inside the command's group). Nothing is committed when no row changes
 * anything. The plan is returned either way.
 */
export function applyParameterImport(store: DocumentStore, records: readonly ParameterRecord[]): ImportPlan {
  const plan = planParameterImport(counterAdjusted(store), records);
  if (plan.counts.add + plan.counts.update > 0) {
    // The plan's last document is the result of commits that each passed the document's own refusal checks; a refusal here would be a bug of the plan.
    const refusal = documentRefusal(store.getSnapshot(), plan.doc);
    if (refusal) throw new Error("The import would leave the document invalid, which the plan should have refused.");
    store.commit(plan.doc);
  }
  return plan;
}

/** What is wrong with a value that is not accepted, in English, for the answers of commands (the interface words it itself). */
export function valueFailureMessage(failure: ValueFailure): string {
  if (failure.error === "refused") return `it cannot be used: ${refusalMessage(failure.refusal)}`;
  return `it cannot be read (${failure.error}${failure.expression ? `: ${failure.expression.code} at ${failure.expression.position}` : ""})`;
}

/** Why a row is skipped, in English, for the answers of commands. */
export function skipMessage(reason: ImportSkip): string {
  switch (reason.kind) {
    case "noName":
      return "The name is empty.";
    case "duplicate":
      return `The name "${reason.name}" is already used by the row in line ${reason.firstLine}.`;
    case "unit":
      return `"${reason.unit}" is no unit of length and no angle.`;
    case "kind":
      return `The unit says ${reason.wanted}, but the parameter is an ${reason.has === "angle" ? "angle" : "length"}; a parameter keeps its kind.`;
    case "favorite":
      return `"${reason.text}" means neither yes nor no.`;
    case "name":
      return `The name "${reason.name}" cannot be used (${reason.error}).`;
    case "comment":
      return `The comment has ${reason.chars} characters; at most ${reason.max} are allowed.`;
    case "noExpression":
      return "A new parameter needs an expression.";
    case "value":
      return `The value ${valueFailureMessage(reason.failure)}.`;
  }
}
