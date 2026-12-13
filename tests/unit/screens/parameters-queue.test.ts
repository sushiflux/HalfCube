// The queue of "Automatische Berechnung" off (screens/main/parameters-table-model.ts): which typed texts count as changes, how the values of the rows would look after
// "Berechnen", which change fails together with the others, and the words of the queue and of the import summary in both languages.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { readParametersCsv } from "../../../app/src/parameters/parameter-csv.ts";
import { planParameterImport } from "../../../app/src/parameters/parameter-import.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { buildRows } from "../../../app/src/screens/main/parameters-model.ts";
import { countsText, csvErrorText, describeSkip, importable, pendingText, queueProblemText, queueState, rowDetail, skippedCopyText } from "../../../app/src/screens/main/parameters-table-model.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const options = { decimalComma: true, sketchOpen: false };

function start() {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-queue" }));
  addParameter(store, "A", "10 mm");
  addParameter(store, "B", "2 * A");
  addParameter(store, "C", "5 mm");
  const doc = store.getSnapshot();
  const rows = buildRows(doc, options);
  const key = (name: string) => rows.all.find((r) => r.name === name)!.key;
  return { doc, rows, key };
}

describe("queueState", () => {
  it("counts only the texts that differ from what the row holds, and keeps the order of the table", () => {
    const { doc, rows, key } = start();
    const state = queueState(doc, rows, { [key("C")]: "6 mm", [key("A")]: "20 mm", [key("B")]: "2 * A" }, options);
    expect(state.changes.map((c) => [c.kind, c.text])).toEqual([["parameter", "20 mm"], ["parameter", "6 mm"]]);
    expect(state.rowKeys).toEqual([key("A"), key("C")]);
    expect(state.ready).toBe(true);
    expect(queueState(doc, rows, {}, options)).toMatchObject({ changes: [], ready: false });
    expect(queueState(doc, rows, { [key("A")]: " 10 mm " }, options).changes).toEqual([]);
    expect(queueState(doc, rows, { "user:gone": "1 mm" }, options).changes).toEqual([]);
  });

  it("previews the value of a queued row and of the rows that follow it, and of no other", () => {
    const { doc, rows, key } = start();
    const state = queueState(doc, rows, { [key("A")]: "20 mm" }, options);
    expect(Object.keys(state.previews).sort()).toEqual([key("A"), key("B")].sort());
    expect(state.previews[key("A")]).toEqual({ from: "10", to: "20" });
    expect(state.previews[key("B")]).toEqual({ from: "20", to: "40" });
  });

  it("marks a change that fails together with the others, and is not ready", () => {
    const { doc, rows, key } = start();
    const state = queueState(doc, rows, { [key("A")]: "B / 2", [key("C")]: "7 mm" }, options);
    expect(state.ready).toBe(false);
    expect(Object.keys(state.problems)).toEqual([key("A")]);
    const text = queueProblemText(de, rows, state, true, (row) => row.name);
    expect(text?.text).toContain("A");
  });
});

describe("the words", () => {
  it("count the queue in both languages", () => {
    expect(pendingText(de, 1)).toBe("1 Änderung noch nicht berechnet.");
    expect(pendingText(de, 3)).toBe("3 Änderungen noch nicht berechnet.");
    expect(pendingText(en, 1)).toContain("1");
    expect(pendingText(en, 3)).toContain("3");
  });

  it("tell a file that cannot be read, in both languages, with what was found", () => {
    const read = readParametersCsv("Foo;Bar\n1;2");
    if (read.ok) throw new Error("expected a refusal");
    expect(csvErrorText(de, read.error).text).toContain("„Foo“");
    expect(csvErrorText(en, read.error).text).toContain("Foo");
    expect(csvErrorText(de, { code: "unclosedQuote", line: 4 }).text).toContain("4");
  });

  it("describe the rows of the summary: the counts, the reason of each skipped row, the text to copy", () => {
    const { doc } = start();
    const read = readParametersCsv("Name;Einheit;Ausdruck\nNeu;mm;1 mm\nA;mm;11 mm\nKg;kg;1\nB;mm;2 +\n");
    if (!read.ok) throw new Error("unreadable");
    const plan = planParameterImport(doc, read.records);
    expect(plan.counts).toEqual({ add: 1, update: 1, same: 0, skip: 2 });
    expect(importable(plan)).toBe(true);
    expect(countsText(de, plan)).toContain("1");
    const reasons = plan.rows.flatMap((row) => (row.outcome.kind === "skip" ? [describeSkip(de, row.outcome.reason, true)] : []));
    expect(reasons).toHaveLength(2);
    expect(reasons.every((r) => r.length > 5)).toBe(true);
    expect(plan.rows.map((row) => typeof rowDetail(en, row.outcome, false))).toEqual(["string", "string", "string", "string"]);
    const copy = skippedCopyText(de, plan, "Teile.csv", true);
    expect(copy).toContain("Teile.csv");
    expect(copy).toContain("Kg");
    expect(copy).not.toContain("Neu");
  });

  it("find nothing to import in a file that only has skipped or equal rows", () => {
    const { doc } = start();
    const read = readParametersCsv("Name;Ausdruck\nA;10 mm\nB;2 +\n");
    if (!read.ok) throw new Error("unreadable");
    expect(importable(planParameterImport(doc, read.records))).toBe(false);
  });
});
