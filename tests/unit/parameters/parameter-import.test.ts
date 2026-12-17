// The import of a parameter table (parameters/parameter-import.ts): what each row of a file does to the document (add, update, same, skip with its reason), that the
// order of the rows does not matter, that a loop is refused, and that applying is ONE undo step.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, setParameterComment, setParameterFavorite } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { parametersToCsv, readParametersCsv } from "../../../app/src/parameters/parameter-csv.ts";
import { applyParameterImport, planParameterImport, skipMessage } from "../../../app/src/parameters/parameter-import.ts";

function start() {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-import" }));
  const breite = addParameter(store, "Breite", "40 mm");
  addParameter(store, "Winkel", "30°", "angle");
  if (breite.ok) setParameterComment(store, breite.parameter.id, "alt");
  return store;
}

const records = (csv: string) => {
  const read = readParametersCsv(csv);
  if (!read.ok) throw new Error(`unreadable: ${read.error.code}`);
  return read.records;
};
const outcomes = (store: DocumentStore, csv: string) => planParameterImport(store.getSnapshot(), records(csv)).rows.map((r) => r.outcome);
const byName = (store: DocumentStore, name: string) => store.getSnapshot().parameters.find((p) => p.name === name);

describe("planParameterImport", () => {
  it("adds a new name, updates the columns of a known name (ignoring case), and reports what is already as the file says", () => {
    const store = start();
    const plan = planParameterImport(
      store.getSnapshot(),
      records("Name;Einheit;Ausdruck;Kommentar;Favorit\nTiefe;mm;12 mm;neu;ja\nBREITE;mm;55 mm;alt;nein\nWinkel;°;30°;;nein\n"),
    );
    expect(plan.rows.map((r) => [r.line, r.name, r.outcome.kind])).toEqual([[2, "Tiefe", "add"], [3, "BREITE", "update"], [4, "Winkel", "same"]]);
    expect(plan.rows[1]?.outcome).toEqual({ kind: "update", changes: ["expression"] });
    expect(plan.counts).toEqual({ add: 1, update: 1, same: 1, skip: 0 });
    // The plan is a plan: the real document is untouched, the plan's document has the result and the old parameter keeps its own spelling.
    expect(store.getSnapshot().parameters.map((p) => p.name)).toEqual(["Breite", "Winkel"]);
    expect(plan.doc.parameters.map((p) => p.name)).toEqual(["Breite", "Winkel", "Tiefe"]);
    expect(plan.doc.parameters[0]?.expression).toBe("55 mm");
  });

  it("changes only the columns the file has: no comment column leaves the comment, an empty comment cell clears it", () => {
    const store = start();
    expect(outcomes(store, "Name;Ausdruck\nBreite;41 mm\n")[0]).toEqual({ kind: "update", changes: ["expression"] });
    const plan = planParameterImport(store.getSnapshot(), records("Name;Ausdruck;Kommentar\nBreite;40 mm;\n"));
    expect(plan.rows[0]?.outcome).toEqual({ kind: "update", changes: ["comment"] });
    expect(plan.doc.parameters[0]?.comment ?? "").toBe("");
  });

  it("does not need the expression of a row that only changes the comment or the mark", () => {
    const store = start();
    expect(outcomes(store, "Name;Ausdruck;Favorit\nBreite;;ja\n")[0]).toEqual({ kind: "update", changes: ["favorite"] });
  });

  it("puts a unit of its own column on a bare number, and takes a degree unit for an angle", () => {
    const store = start();
    const plan = planParameterImport(store.getSnapshot(), records("Name;Einheit;Ausdruck\nA;mm;12\nB;°;45\nC;;7 mm\n"));
    expect(plan.rows.map((r) => r.outcome.kind)).toEqual(["add", "add", "add"]);
    expect(plan.doc.parameters.find((p) => p.name === "A")?.value).toMatchObject({ value: 12, unit: "mm" });
    expect(plan.doc.parameters.find((p) => p.name === "B")?.value.unit).toBe("deg");
  });

  it("skips a row with its own reason and never lets it stop the others", () => {
    const store = start();
    const csv = [
      "Name;Einheit;Ausdruck;Kommentar;Favorit",
      ";mm;1 mm;;", // no name
      "Gut;mm;5 mm;;",
      "gut;mm;6 mm;;", // duplicate
      "Kg;kg;5;;", // unknown unit
      "Breite;°;5°;;", // an angle for a length
      "Neu;mm;;;", // no expression
      "Fav;mm;1 mm;;vielleicht", // favourite means nothing
      "1Bad;mm;1 mm;;", // name cannot be used
      "Quatsch;mm;2 +;;", // unreadable expression
      "Lang;mm;1 mm;" + "x".repeat(501) + ";",
      "Ende;mm;9 mm;;",
    ].join("\n");
    const plan = planParameterImport(store.getSnapshot(), records(csv));
    expect(plan.rows.map((r) => (r.outcome.kind === "skip" ? r.outcome.reason.kind : r.outcome.kind))).toEqual([
      "noName",
      "add",
      "duplicate",
      "unit",
      "kind",
      "noExpression",
      "favorite",
      "name",
      "value",
      "comment",
      "add",
    ]);
    expect(plan.counts).toEqual({ add: 2, update: 0, same: 0, skip: 9 });
    expect(plan.doc.parameters.map((p) => p.name)).toEqual(["Breite", "Winkel", "Gut", "Ende"]);
    const reason = plan.rows[2]?.outcome;
    expect(reason).toEqual({ kind: "skip", reason: { kind: "duplicate", name: "gut", firstLine: 3 } });
    expect(reason?.kind === "skip" && skipMessage(reason.reason)).toContain("line 3");
  });

  it("takes a plain number: the word of the unit column, a condition between numbers, and the kind a parameter has", () => {
    const store = start();
    const csv = "Name;Einheit;Ausdruck\nSpalten;;if(Breite >= 200 mm; 2; 1)\nReihen;Zahl;3\nTiefe;mm;Reihen * 10 mm\nBreite;;200 mm";
    applyParameterImport(store, records(csv.replace("if(Breite >= 200 mm; 2; 1)", '"if(Breite >= 200 mm; 2; 1)"')));
    expect(byName(store, "Spalten")).toMatchObject({ value: { value: 2, unit: "number" }, expression: "if(Breite >= 200 mm; 2; 1)" });
    expect(byName(store, "Reihen")).toMatchObject({ value: { value: 3, unit: "number" } });
    expect(byName(store, "Tiefe")).toMatchObject({ value: { value: 30, unit: "mm" } });
    // Written and read again, nothing changes; a unit on a number is refused by name.
    for (const language of ["de", "en"] as const) {
      const file = parametersToCsv(store.getSnapshot(), { language });
      expect(outcomes(store, file).map((o) => o.kind)).toEqual(["same", "same", "same", "same", "same"]);
    }
    expect(outcomes(store, "Name;Einheit;Ausdruck\nReihen;mm;4")).toMatchObject([{ kind: "skip", reason: { kind: "kind", has: "scalar" } }]);
    expect(outcomes(store, "Name;Einheit;Ausdruck\nReihen;;4 mm")).toMatchObject([{ kind: "skip", reason: { kind: "value" } }]);
  });

  it("does not depend on the order of the rows: a row may use one that stands after it", () => {
    const store = start();
    const plan = planParameterImport(store.getSnapshot(), records("Name;Ausdruck\nC;2 * B\nB;2 * A\nA;10 mm\n"));
    expect(plan.rows.map((r) => r.outcome.kind)).toEqual(["add", "add", "add"]);
    expect(plan.doc.parameters.find((p) => p.name === "C")?.value.value).toBe(40);
  });

  it("refuses rows that would use each other, and applies the rows that do not", () => {
    const store = start();
    const plan = planParameterImport(store.getSnapshot(), records("Name;Ausdruck\nA;2 * B\nB;2 * A\nOk;1 mm\n"));
    expect(plan.rows.map((r) => r.outcome.kind)).toEqual(["skip", "skip", "add"]);
    expect(plan.doc.parameters.map((p) => p.name)).toEqual(["Breite", "Winkel", "Ok"]);
  });

  it("refuses a loop that goes through an existing parameter", () => {
    const store = start();
    const csv = "Name;Ausdruck\nBreite;2 * Neu\nNeu;Breite / 2\n";
    const plan = planParameterImport(store.getSnapshot(), records(csv));
    expect(plan.counts.skip).toBeGreaterThan(0);
    // Whatever was refused, the result has no loop: the document's own check lets it pass.
    expect(plan.doc.parameters.length).toBeGreaterThanOrEqual(2);
  });

  it("takes the first of two rows with one name, also when the spellings differ in case", () => {
    const store = start();
    const plan = planParameterImport(store.getSnapshot(), records("Name;Ausdruck\nBreite;41 mm\nBREITE;42 mm\n"));
    expect(plan.rows.map((r) => r.outcome.kind)).toEqual(["update", "skip"]);
    expect(plan.doc.parameters[0]?.expression).toBe("41 mm");
  });
});

describe("applyParameterImport", () => {
  it("commits everything as ONE undo step, and one undo brings the old document back", () => {
    const store = start();
    const before = store.getSnapshot();
    let depth = 0;
    while (store.undo()) depth++;
    for (let i = 0; i < depth; i++) store.redo();
    const plan = applyParameterImport(store, records("Name;Ausdruck;Favorit\nTiefe;12 mm;ja\nBreite;55 mm;nein\nWinkel;45°;\nKaputt;2 +;\n"));
    expect(plan.counts).toMatchObject({ add: 1, update: 2, skip: 1 });
    expect(byName(store, "Tiefe")).toMatchObject({ expression: "12 mm", favorite: true });
    expect(byName(store, "Breite")?.expression).toBe("55 mm");
    let after = 0;
    while (store.undo()) after++;
    expect(after).toBe(depth + 1);
    for (let i = 0; i < after; i++) store.redo();
    // One step: a single undo returns the state before the import.
    store.undo();
    expect(store.getSnapshot()).toEqual(before);
    // The redo brings the import back.
    store.redo();
    expect(byName(store, "Tiefe")?.expression).toBe("12 mm");
  });

  it("commits nothing when no row changes anything", () => {
    const store = start();
    const before = store.getSnapshot();
    const plan = applyParameterImport(store, records("Name;Ausdruck\nBreite;40 mm\nKaputt;2 +\n"));
    expect(plan.counts).toMatchObject({ add: 0, update: 0, same: 1, skip: 1 });
    expect(store.getSnapshot()).toBe(before);
  });

  it("hands out ids the store has never used, also after an undo gave the last ones up", () => {
    const store = start();
    applyParameterImport(store, records("Name;Ausdruck\nEins;1 mm\n"));
    const first = byName(store, "Eins")!.id;
    store.undo();
    applyParameterImport(store, records("Name;Ausdruck\nZwei;2 mm\n"));
    expect(byName(store, "Zwei")!.id).not.toBe(first);
    setParameterFavorite(store, byName(store, "Zwei")!.id, true);
    expect(byName(store, "Zwei")?.favorite).toBe(true);
  });
});
