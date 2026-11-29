import { describe, expect, it } from "vitest";
import featuresFile from "../../../docs/funktionen/funktionen.json" with { type: "json" };
import {
  areaById,
  entryCount,
  featureAreaIds,
  features,
  isKeyCombo,
  keyCaps,
  keyCombos,
  keyLabel,
  parseFeatures,
  pick,
  totalEntries,
  type FeatureItem,
} from "../../../app/src/features/data.ts";

/** A minimal valid catalogue to break one thing at a time. */
function sample(): { version: number; areas: Record<string, unknown>[] } {
  return {
    version: 1,
    areas: featureAreaIds.map((id) => ({
      id,
      title: { de: `T ${id}`, en: `T ${id}` },
      summary: { de: `S ${id}`, en: `S ${id}` },
      items: [{ title: { de: "Eintrag", en: "Entry" } }],
    })),
  };
}

function setItems(catalogue: { areas: Record<string, unknown>[] }, index: number, items: unknown[]): void {
  (catalogue.areas[index] as { items: unknown[] }).items = items;
}

function walk(items: readonly FeatureItem[], visit: (item: FeatureItem, depth: number) => void, depth = 0): void {
  for (const item of items) {
    visit(item, depth);
    if (item.items) walk(item.items, visit, depth + 1);
  }
}

describe("docs/funktionen/funktionen.json", () => {
  it("passes the shape check (the program reads the same file)", () => {
    expect(() => parseFeatures(featuresFile)).not.toThrow();
    expect(features.areas.map((a) => a.id)).toEqual([...featureAreaIds]);
  });

  it("gives every area a summary in both languages that fits a card", () => {
    for (const area of features.areas) {
      for (const language of ["de", "en"] as const) {
        const text = pick(area.summary, language);
        expect(text.length, `${area.id} ${language}`).toBeGreaterThan(8);
        expect(text.length, `${area.id} ${language}`).toBeLessThanOrEqual(80);
      }
    }
  });

  it("keeps every key language-neutral and renderable in German and English", () => {
    let keys = 0;
    for (const area of features.areas) {
      walk(area.items, (item) => {
        if (!item.key) return;
        keys++;
        expect(item.key).not.toMatch(/Strg|Umschalt|Entf/);
        for (const language of ["de", "en"] as const) expect(keyCaps(item.key, language).every((c) => c.length > 0)).toBe(true);
      });
    }
    expect(keys).toBeGreaterThan(5);
  });

  it("uses the program's own word Abhängigkeiten, never Bedingungen", () => {
    expect(JSON.stringify(features.areas)).not.toMatch(/Bedingung/);
  });

  it("counts the top-level entries per area and in total", () => {
    for (const area of features.areas) expect(entryCount(area)).toBe(area.items.length);
    expect(totalEntries(features)).toBe(features.areas.reduce((n, a) => n + a.items.length, 0));
    expect(areaById(features, "view")?.id).toBe("view");
    expect(areaById(features, "nope")).toBeUndefined();
  });
});

describe("keys", () => {
  it("accepts modifiers plus one key, ranges, function keys and comma-separated combinations", () => {
    for (const ok of ["L", "Del", "F2", "1–0", "Ctrl+Z", "Ctrl+Shift+S", "Shift+F", "Esc", "+"]) expect([ok, isKeyCombo(ok)]).toEqual([ok, true]);
    expect(keyCombos("Ctrl+Z, Ctrl+Y")).toEqual(["Ctrl+Z", "Ctrl+Y"]);
  });

  it("rejects German names, a modifier alone, doubled modifiers and unknown tokens", () => {
    for (const bad of ["Strg+Z", "Entf", "Ctrl", "Ctrl+Ctrl+Z", "Ctrl+", "ctrl+z", "F13", "Foo", ""]) expect([bad, isKeyCombo(bad)]).toEqual([bad, false]);
    expect(() => keyCombos("Ctrl+Z,Ctrl+Y")).toThrow(/Invalid key/);
  });

  it("renders the key names in the language: Strg, Umschalt, Entf in German; Ctrl, Shift, Del in English", () => {
    expect(keyLabel("Ctrl+Shift+S", "de")).toBe("Strg+Umschalt+S");
    expect(keyLabel("Ctrl+Shift+S", "en")).toBe("Ctrl+Shift+S");
    expect(keyLabel("Del", "de")).toBe("Entf");
    expect(keyLabel("Del", "en")).toBe("Del");
    expect(keyLabel("1–0", "de")).toBe("1–0");
    expect(keyCaps("Ctrl+Z, Ctrl+Y", "de")).toEqual(["Strg+Z", "Strg+Y"]);
    expect(keyCaps("Ctrl+Z, Ctrl+Y", "en")).toEqual(["Ctrl+Z", "Ctrl+Y"]);
  });
});

describe("parseFeatures rejects a broken file with the path of the problem", () => {
  it("accepts the minimal catalogue", () => {
    expect(() => parseFeatures(sample())).not.toThrow();
  });

  it("needs the six areas in the fixed order", () => {
    const missing = sample();
    missing.areas.pop();
    expect(() => parseFeatures(missing)).toThrow(/exactly the 6 areas/);
    const swapped = sample();
    [swapped.areas[0], swapped.areas[1]] = [swapped.areas[1] as Record<string, unknown>, swapped.areas[0] as Record<string, unknown>];
    expect(() => parseFeatures(swapped)).toThrow(/areas\[0\]\.id/);
  });

  it("needs a summary in both languages for every area", () => {
    const noSummary = sample();
    delete (noSummary.areas[2] as Record<string, unknown>).summary;
    expect(() => parseFeatures(noSummary)).toThrow(/areas\[2\]\.summary/);
    const noEnglish = sample();
    (noEnglish.areas[3] as Record<string, unknown>).summary = { de: "nur deutsch" };
    expect(() => parseFeatures(noEnglish)).toThrow(/areas\[3\]\.summary\.en/);
  });

  it("needs both languages in titles and notes, without surrounding spaces", () => {
    const a = sample();
    setItems(a, 0, [{ title: { de: "Nur deutsch" } }]);
    expect(() => parseFeatures(a)).toThrow(/items\[0\]\.title\.en/);
    const b = sample();
    setItems(b, 0, [{ title: { de: "A", en: "B" }, note: { de: " x", en: "y" } }]);
    expect(() => parseFeatures(b)).toThrow(/note\.de/);
  });

  it("rejects an unknown field (a typo such as notes) and an invalid key", () => {
    const a = sample();
    setItems(a, 0, [{ title: { de: "A", en: "B" }, notes: {} }]);
    expect(() => parseFeatures(a)).toThrow(/unknown field "notes"/);
    const b = sample();
    setItems(b, 1, [{ title: { de: "A", en: "B" }, key: "Strg+Z" }]);
    expect(() => parseFeatures(b)).toThrow(/items\[0\]\.key/);
  });

  it("allows entries one level deep and no deeper, and no empty list", () => {
    const deep = sample();
    setItems(deep, 0, [{ title: { de: "A", en: "A" }, items: [{ title: { de: "B", en: "B" }, items: [{ title: { de: "C", en: "C" } }] }] }]);
    expect(() => parseFeatures(deep)).toThrow(/one level deep/);
    const empty = sample();
    setItems(empty, 0, [{ title: { de: "A", en: "A" }, items: [] }]);
    expect(() => parseFeatures(empty)).toThrow(/non-empty list/);
  });

  it("rejects a non-object root and an area without entries", () => {
    expect(() => parseFeatures(null)).toThrow(/must be an object/);
    const empty = sample();
    setItems(empty, 0, []);
    expect(() => parseFeatures(empty)).toThrow(/areas\[0\]\.items/);
  });
});
