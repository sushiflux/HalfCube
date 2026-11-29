import { describe, expect, it } from "vitest";
import { features, type FeatureCatalogue, type FeatureItem } from "../../../app/src/features/data.ts";
import { areaHits, buildDialogView, catalogueSize, filterItems, highlight, queryWords } from "../../../app/src/features/search.ts";

const item = (de: string, en: string, extra: Partial<FeatureItem> = {}): FeatureItem => ({ title: { de, en }, ...extra });
const area = (id: FeatureCatalogue["areas"][number]["id"], de: string, en: string, items: FeatureItem[]) => ({ id, title: { de, en }, summary: { de: "x", en: "x" }, items });

const small: FeatureCatalogue = {
  version: 1,
  areas: [
    area("sketch", "Skizze", "Sketch", [
      item("Linie", "Line", { key: "L" }),
      item("Bemaßen", "Dimension", { note: { de: "Maß tippen", en: "Type a value" }, items: [item("Länge", "Length")] }),
    ]),
    area("body", "Körper", "Body", [item("Extrudieren", "Extrude")]),
    area("view", "Ansicht", "View", [item("Zebra", "Zebra")]),
    area("ui", "Oberfläche", "Interface", [item("Browser", "Browser", { items: [item("Maßeinheit", "Unit")] })]),
    area("install", "Installation", "Installation", [item("Updates", "Updates")]),
    area("general", "Allgemein", "General", [item("Dateien", "Files", { key: "Ctrl+S" })]),
  ],
};

const sketchItems = small.areas[0]?.items ?? [];

describe("queryWords", () => {
  it("lower-cases, trims and splits on blanks; blank gives none", () => {
    expect(queryWords("  Maß  Tippen ")).toEqual(["maß", "tippen"]);
    expect(queryWords("   ")).toEqual([]);
    expect(queryWords("")).toEqual([]);
  });
});

describe("filterItems", () => {
  it("keeps everything for a blank query", () => {
    expect(filterItems(sketchItems, "  ", "de")).toHaveLength(2);
  });

  it("matches title, note and the key caps as the language shows them", () => {
    expect(filterItems(sketchItems, "linie", "de").map((i) => i.title.de)).toEqual(["Linie"]);
    expect(filterItems(sketchItems, "tippen", "de").map((i) => i.title.de)).toEqual(["Bemaßen"]);
    expect(filterItems(sketchItems, "tippen", "en")).toEqual([]);
    expect(filterItems(sketchItems, "value", "en").map((i) => i.title.en)).toEqual(["Dimension"]);
    const general = small.areas[5]?.items ?? [];
    expect(filterItems(general, "strg", "de")).toHaveLength(1);
    expect(filterItems(general, "strg", "en")).toHaveLength(0);
    expect(filterItems(general, "ctrl", "en")).toHaveLength(1);
  });

  it("needs every word, in any order and in any of the texts", () => {
    expect(filterItems(sketchItems, "tippen bemaßen", "de")).toHaveLength(1);
    expect(filterItems(sketchItems, "tippen linie", "de")).toHaveLength(0);
  });

  it("keeps a parent whose sub-entry matches, reduced to the matching sub-entries", () => {
    const [dimension] = filterItems(sketchItems, "länge", "de");
    expect(dimension?.title.de).toBe("Bemaßen");
    expect(dimension?.items?.map((i) => i.title.de)).toEqual(["Länge"]);
  });

  it("does not change the catalogue", () => {
    filterItems(sketchItems, "länge", "de");
    expect(small.areas[0]?.items[1]?.items).toHaveLength(1);
  });
});

describe("highlight", () => {
  it("cuts the text at the query words, ignoring case", () => {
    expect(highlight("Maße tippen", "maß")).toEqual([
      { text: "Maß", hit: true },
      { text: "e tippen", hit: false },
    ]);
    expect(highlight("ab", "A B")).toEqual([
      { text: "a", hit: true },
      { text: "b", hit: true },
    ]);
  });

  it("returns the text whole without a query or a hit, and survives regex characters", () => {
    expect(highlight("Linie", "")).toEqual([{ text: "Linie", hit: false }]);
    expect(highlight("Linie", "xyz")).toEqual([{ text: "Linie", hit: false }]);
    expect(highlight("a(b)", "(")).toEqual([
      { text: "a", hit: false },
      { text: "(", hit: true },
      { text: "b)", hit: false },
    ]);
    expect(highlight("", "x")).toEqual([{ text: "", hit: false }]);
  });
});

describe("buildDialogView", () => {
  it("shows the entry counts and the chosen area without a query", () => {
    const view = buildDialogView(small, "body", "", "de");
    expect(view.selected).toBe("body");
    expect(view.searching).toBe(false);
    expect(view.totalHits).toBeNull();
    expect(view.rows.map((r) => r.count)).toEqual([2, 1, 1, 1, 1, 1]);
    expect(view.rows.every((r) => !r.disabled)).toBe(true);
    expect(view.items).toHaveLength(1);
  });

  it("counts hits per area while typing and greys out the areas without a hit", () => {
    const view = buildDialogView(small, "sketch", "maß", "de");
    expect(view.rows.map((r) => [r.id, r.count, r.disabled])).toEqual([
      ["sketch", 1, false],
      ["body", 0, true],
      ["view", 0, true],
      ["ui", 1, false],
      ["install", 0, true],
      ["general", 0, true],
    ]);
    expect(view.totalHits).toBe(2);
    expect(view.selected).toBe("sketch");
  });

  it("moves to the first area with hits when the chosen one has none, and returns when the query is cleared", () => {
    expect(buildDialogView(small, "body", "maß", "de").selected).toBe("sketch");
    expect(buildDialogView(small, "body", "", "de").selected).toBe("body");
  });

  it("keeps the chosen area when nothing matches anywhere and reports zero hits", () => {
    const view = buildDialogView(small, "view", "qqq", "de");
    expect(view.selected).toBe("view");
    expect(view.totalHits).toBe(0);
    expect(view.items).toEqual([]);
    expect(view.rows.every((r) => r.disabled)).toBe(true);
  });

  it("treats an unknown or missing area as the first", () => {
    expect(buildDialogView(small, "nope", "", "de").selected).toBe("sketch");
    expect(buildDialogView(small, null, "", "en").selected).toBe("sketch");
    expect(buildDialogView(small, undefined, "", "en").rows[0]?.title).toBe("Sketch");
  });

  it("searches in the language that is shown", () => {
    expect(buildDialogView(small, "sketch", "length", "en").totalHits).toBe(1);
    expect(buildDialogView(small, "sketch", "länge", "en").totalHits).toBe(0);
  });
});

describe("the real catalogue", () => {
  it("finds the same entries as the hit count says", () => {
    const view = buildDialogView(features, "sketch", "maß", "de");
    for (const row of view.rows) {
      const found = features.areas.find((a) => a.id === row.id);
      expect(found && areaHits(found, "maß", "de").length).toBe(row.count);
    }
    expect(view.totalHits).toBe(view.rows.reduce((n, r) => n + r.count, 0));
    expect(view.totalHits).toBeGreaterThan(0);
  });

  it("sums up the size", () => {
    const size = catalogueSize(features);
    expect(size.areas).toBe(6);
    expect(size.entries).toBe(features.areas.reduce((n, a) => n + a.items.length, 0));
  });
});
