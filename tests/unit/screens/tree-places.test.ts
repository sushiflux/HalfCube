// The browser tree of parts that are there several times: one row with their number, a row for each when it is opened, what the rows say and do, and the band of
// the part that is worked on at one of its places.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { placeAgain } from "../../../app/src/model/occurrence-edit.ts";
import { rowStandings, treeAssembly } from "../../../app/src/screens/main/component-model.ts";
import { alsoReaches, alsoWhere, partEntries, partName, partOfRow, partOfTreeRow, partShown } from "../../../app/src/screens/main/part-rows.ts";
import { buildTree, chosenIn, equalRowId, expandedFor, partRowId, selectedRowGone, shownRow, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { loadOpenRows, saveOpenRows, treeMemoryKey } from "../../../app/src/screens/main/tree-memory.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const text: TreeText = { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper", construction: "Konstruktion" };
// Everything in it is shown (the shared document has one hidden place).
const given = occurrenceBase();
const base: HalfCubeDocument = { ...given, occurrences: given.occurrences!.map(({ hidden: _hidden, ...o }) => o) };
const tree = (doc: HalfCubeDocument, ...open: string[]) => buildTree({ doc, steps: [], expanded: new Set(["component:root", ...open]), text });
const parts = (doc: HalfCubeDocument, ...open: string[]) => tree(doc, ...open).filter((r) => r.kind === "component").map((r) => [r.id, r.label, r.depth]);
const rowOf = (doc: HalfCubeDocument, id: string, ...open: string[]) => tree(doc, ...open).find((r) => r.id === id)!;
const occurrence = (doc: HalfCubeDocument, id: string, change: object): HalfCubeDocument => ({ ...doc, occurrences: doc.occurrences!.map((o) => (o.id === id ? { ...o, ...change } : o)) });

describe("one row for equal parts", () => {
  it("stands for all of them in what they lie in, with their number, and opens to a row for each", () => {
    const group = equalRowId(base, "h3", "i3");
    expect(parts(base)).toEqual([["component:root", "Dokument", 0], ["component:h1@i1", "Halter:1", 1], [group, "Baugruppe", 1], ["component:h4", "Deckel", 1]]);
    expect(rowOf(base, group)).toMatchObject({ label: "Baugruppe", count: 2, expanded: false, hasChildren: true });
    expect(rowOf(base, group).places?.map((p) => [p.occurrence, p.number])).toEqual([["i3", 1], ["i4", 2]]);
    const open = tree(base, group).filter((r) => r.inGroup);
    expect(open.map((r) => [r.id, r.label, r.occurrence, r.byPlace])).toEqual([["component:h3@i3", "Baugruppe:1", "i3", true], ["component:h3@i4", "Baugruppe:2", "i4", true]]);
  });

  it("is an ordinary row with plain ids while the part is there once", () => {
    const once = { ...base, occurrences: base.occurrences!.filter((o) => o.id !== "i4") };
    const row = rowOf(once, "component:h3");
    expect(row).toMatchObject({ label: "Baugruppe", occurrence: "i3", place: "i3" });
    expect(row.places).toBeUndefined();
    expect(row.byPlace).toBeUndefined();
  });

  it("gives what lies in a part an id for each place, with no id twice", () => {
    let open = new Set(["component:root"]);
    // Opens everything there is.
    for (let n = 0; n < 8; n++) open = new Set([...open, ...buildTree({ doc: base, steps: [], expanded: open, text }).map((r) => r.id)]);
    const ids = buildTree({ doc: base, steps: [], expanded: open, text }).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id.startsWith("body:b1@")).length).toBeGreaterThan(1);
  });

  it("has a half eye while only some are shown, and a covered one below something hidden", () => {
    const group = equalRowId(base, "h3", "i3");
    expect(rowOf(base, group).eye).toEqual({ shown: true, covered: false });
    expect(rowOf(occurrence(base, "i4", { hidden: true }), group).eye).toEqual({ shown: true, covered: false, mixed: { shown: 1, total: 2 } });
    const none = occurrence(occurrence(base, "i4", { hidden: true }), "i3", { hidden: true });
    expect(rowOf(none, group).eye).toEqual({ shown: false, covered: false });
  });

  it("shows on the row of a place that it is held", () => {
    const group = equalRowId(base, "h3", "i3");
    expect(rowOf(occurrence(base, "i4", { fixed: true }), "component:h3@i4", group).held).toBe(true);
    expect(rowOf(base, "component:h3@i4", group).held).toBeUndefined();
  });

  it("costs one row while it is folded, however many there are, and stays quick when it is open", () => {
    const store = new DocumentStore(base);
    for (let n = 0; n < 300; n++) placeAgain(store, { component: "h4", in: "root", placement: { move: [n * 10, 0, 0], turn: [0, 0, 0, 1] } });
    const doc = store.getSnapshot();
    const group = equalRowId(doc, "h4", doc.occurrences!.at(-1)!.id);
    expect(rowOf(doc, group).count).toBe(301);
    const start = performance.now();
    expect(tree(doc, group).filter((r) => r.inGroup)).toHaveLength(301);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("the chosen one", () => {
  const group = equalRowId(base, "h3", "i3");
  it("is told by its number on the folded row, also for something in it, and not on an open one", () => {
    expect(chosenIn(rowOf(base, group), partRowId(base, "h3", "i4"))?.number).toBe(2);
    expect(chosenIn(rowOf(base, group), "folder:bodies:h3@i4")?.number).toBe(2);
    expect(chosenIn(rowOf(base, group, group), partRowId(base, "h3", "i4"))).toBeNull();
    expect(chosenIn(rowOf(base, group), "component:h4")).toBeNull();
  });
  it("is gone with its place, and the row of equal parts with the second last of them", () => {
    const less = { ...base, occurrences: base.occurrences!.filter((o) => o.id !== "i4") };
    expect(selectedRowGone("component:h3@i4", base)).toBe(false);
    expect(selectedRowGone("component:h3@i4", less)).toBe(true);
    expect(selectedRowGone(group, base)).toBe(false);
    expect(selectedRowGone(group, less)).toBe(true);
  });
  it("is found by a plain id at the place nearest to the one worked on", () => {
    const rows = tree(base, group, ...expandedFor(base, "h3", "i3"), ...expandedFor(base, "h3", "i4"));
    expect(shownRow(rows, "component:h3", "i4")?.id).toBe("component:h3@i4");
    expect(shownRow(rows, "component:h3@i3", "i4")?.id).toBe("component:h3@i3");
    expect(shownRow(rows, "component:h99")).toBeNull();
  });
  it("opens the way down to it with the row of the equal parts", () => {
    const open = expandedFor(base, "h3", "i4");
    expect(open).toEqual(expect.arrayContaining(["component:root", group, "component:h3@i4"]));
    expect(tree(base, ...open).some((r) => r.id === "component:h3@i4")).toBe(true);
    expect(tree(base, ...open).some((r) => r.id.endsWith("@i3") && r.depth > 2)).toBe(false);
  });
});

describe("the part worked on", () => {
  it("has its band at one place only; the other places are quiet and the row of all of them is not", () => {
    const group = equalRowId(base, "h3", "i3");
    const rows = tree(base, group, ...expandedFor(base, "h3", "i3"), ...expandedFor(base, "h3", "i4"));
    const standing = rowStandings(rows, treeAssembly(base, "h3", "praezision", "light", "own", "i4"));
    const of = (id: string) => standing[rows.findIndex((r) => r.id === id)];
    expect(of("component:h3@i4")).toEqual({ inBand: true, active: true, quiet: false });
    expect(of("component:h3@i3")).toEqual({ inBand: false, active: false, quiet: true });
    expect(of(group)).toEqual({ inBand: false, active: false, quiet: false });
    expect(of("component:root")).toMatchObject({ inBand: false, quiet: false });
    const there = rows.flatMap((row, i) => (row.place?.startsWith("i4") ? [{ id: row.id, inBand: standing[i]!.inBand }] : []));
    expect(there.length).toBeGreaterThan(1);
    expect(there.filter((r) => !r.inBand)).toEqual([]);
  });
});

describe("what a row is about", () => {
  const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
  const free = { canPaste: false, blocked: null, moveKey: "M" };
  it("is all equal parts, one place, or a component without places of its own", () => {
    const group = equalRowId(base, "h3", "i3");
    expect(partOfTreeRow(base, group, "")).toMatchObject({ occurrence: null, equal: [{ id: "i3" }, { id: "i4" }], count: 2 });
    expect(partOfTreeRow(base, "component:h3@i4", "")).toMatchObject({ path: "i4", occurrence: { id: "i4" }, equal: null });
    expect(partOfTreeRow(base, "component:h4", "")).toMatchObject({ path: "", occurrence: null, equal: null, count: 1 });
    expect(partOfTreeRow(base, "component:root", "")).toBeNull();
    expect(partOfTreeRow(base, "body:b1", "")).toBeNull();
    expect(partName(base, partOfTreeRow(base, "component:h3@i4", "")!)).toBe("Baugruppe:2");
    expect(partName(base, partOfTreeRow(base, group, "")!)).toBe("Baugruppe");
  });
  it("is hidden when all of them are", () => {
    const some = occurrence(base, "i3", { hidden: true });
    expect(partShown(some, partOfRow(some, "h3", undefined, "")!)).toBe(true);
    expect(partShown(some, partOfRow(some, "h3", "component:h3@i3", "")!)).toBe(false);
  });
  it("decides what its menu offers", () => {
    const actions = (doc: HalfCubeDocument, id: string | null) => partEntries(t, doc, partOfTreeRow(doc, id, ""), free).map((e) => e.action);
    expect(actions(base, equalRowId(base, "h3", "i3"))).toEqual(["selectEqual", "movePart", "copyPart", "pastePart", "copyIndependent"]);
    expect(actions(base, "component:h3@i4")).toEqual(["selectEqual", "movePart", "copyPart", "pastePart", "copyIndependent", "makeIndependent", "hold"]);
    expect(actions(occurrence(base, "i4", { fixed: true }), "component:h3@i4")).toContain("release");
    expect(actions(base, "component:h4")).toEqual(["movePart", "copyPart", "pastePart", "copyIndependent"]);
    const none = partEntries(t, base, null, free);
    expect(none.map((e) => [e.action, e.blocked])).toEqual([["movePart", "Wähle zuerst ein Teil im Browser."], ["copyPart", "Wähle zuerst ein Teil im Browser."], ["pastePart", "Kopiere zuerst ein Teil."], ["copyIndependent", "Wähle zuerst ein Teil im Browser."]]);
  });
  it("says over the view how many more a change reaches", () => {
    expect(alsoReaches(t, base, "h3")).toBe("Änderungen gelten auch für 1 weiteres");
    expect(alsoReaches(t, base, "h1")).toMatch(/^Änderungen gelten auch für \d+ weitere$/);
    expect(alsoReaches(t, base, "h4")).toBeUndefined();
    expect(alsoReaches(t, base, "root")).toBeUndefined();
  });
  it("counts every place of the part in the whole assembly, also those inside other parts, but never the active one itself", () => {
    // h1 at i1 and inside h3, which is there twice (i3, i4): three places, two more than the one being edited.
    expect(alsoReaches(t, base, "h1")).toBe("Änderungen gelten auch für 2 weitere");
    // Two places side by side: one more.
    const two: HalfCubeDocument = { ...base, occurrences: base.occurrences!.filter((o) => o.component !== "h3" && o.in !== "h3") };
    expect(alsoReaches(t, two, "h1")).toBe(undefined);
    const pair: HalfCubeDocument = { ...two, occurrences: [...two.occurrences!, { ...two.occurrences!.find((o) => o.component === "h1")!, id: "i9" }] };
    expect(alsoReaches(t, pair, "h1")).toBe("Änderungen gelten auch für 1 weiteres");
  });
  it("names the other places in the tooltip of the badge, each with what it lies in, and counts beyond eight", () => {
    expect(alsoWhere(t, base, "h1", "i1")).toBe("Die anderen Stellen: Links in Baugruppe:1, Links in Baugruppe:2");
    expect(alsoWhere(t, base, "h1", "i3/i2")).toBe("Die anderen Stellen: Halter:1, Links in Baugruppe:2");
    expect(alsoWhere(t, base, "h4", "")).toBeUndefined();
    const many: HalfCubeDocument = { ...base, occurrences: [...base.occurrences!, ...Array.from({ length: 9 }, (_, i) => ({ id: `i${20 + i}`, component: "h1", in: "root" }))] };
    expect(alsoWhere(t, many, "h1", "i1")).toMatch(/^Die anderen Stellen: (?:[^,]+, ){7}[^,]+ und 3 weitere$/);
  });
});

describe("the open rows after a reload", () => {
  const memory = () => {
    const kept = new Map<string, string>();
    return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  };
  it("are those of the same document; another one, or damaged text, starts with the usual rows", () => {
    const store = memory();
    expect(loadOpenRows("d1", store)).toBeNull();
    saveOpenRows("d1", new Set(["component:root", "component:h3@i4"]), store);
    expect(loadOpenRows("d1", store)).toEqual(["component:root", "component:h3@i4"]);
    expect(loadOpenRows("d2", store)).toBeNull();
    store.setItem(treeMemoryKey, "{");
    expect(loadOpenRows("d1", store)).toBeNull();
  });
});
