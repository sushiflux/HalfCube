import { describe, expect, it } from "vitest";
import { drawingProblems, emptySheet } from "../../../app/src/document/drawings.ts";
import type { DrawingSheet } from "../../../app/src/document/types.ts";
import { makeSheet } from "../../../app/src/drawing/auto.ts";
import { formatTemplate, parseTemplate, templateOfSheet, templateTitle } from "../../../app/src/drawing/template.ts";
import type { SheetTemplate } from "../../../app/src/drawing/types.ts";
import { DRAWING_TEMPLATE_KEY, isSettingValue, MAX_DRAWING_TEMPLATE_LENGTH } from "../../../app/src/prefs/setting-keys.ts";
import { preferences } from "../../../app/src/prefs/preferences.ts";
import { forgetTemplate, keepTemplate, newDrawingDefaults, readTemplate } from "../../../app/src/screens/main/drawing/output/drawing-prefs.ts";
import { MAX_DRAWING_NOTES, MAX_DRAWING_TEXT_CHARS } from "../../../app/src/engine/generated/protocol.ts";
import { board, partOf } from "./generated-parts.ts";
import { counter } from "./sheet-helpers.ts";

const sheet: DrawingSheet = {
  ...emptySheet("z1"),
  paper: "A4",
  landscape: false,
  zones: true,
  scale: { paper: 1, model: 2 },
  name: "Blatt von gestern",
  notes: ["Kanten entgraten", ""],
  title: { title: "Deckel", material: "Stahl", number: "0815", revision: "B", date: "1.1.2026", name: "Erika", mass: true, edges: "gefast", general: { kind: "iso2768_1989", grade: "m" } },
};
const template: SheetTemplate = { paper: "A4", landscape: false, zones: true, notes: ["Kanten entgraten", ""], way: "chain", title: { edges: "gefast", general: { kind: "iso2768_1989", grade: "m" }, mass: true } };

const part = partOf(board({ x: 2460, y: 600, z: 38 }, 3, 5));
const make = (own?: SheetTemplate) => makeSheet({ way: own?.way ?? "base", bodies: part.bodies, low: part.facts.min, high: part.facts.max, facts: part.facts, newId: counter(), ...(own ? { template: own } : {}) });

describe("the template of new sheets", () => {
  it("takes the values of a sheet and nothing of its part", () => {
    expect(templateOfSheet(sheet, "chain")).toEqual(template);
    expect(templateOfSheet({ ...sheet, list: true }, "chain")).toBeNull();
    expect(parseTemplate(formatTemplate(template))).toEqual(template);
    const custom: SheetTemplate = { ...template, paper: "custom", size: { width: 500, height: 300 }, landscape: true, title: { tolerance: "", general: undefined } };
    expect(parseTemplate(formatTemplate(custom))).toEqual({ ...custom, title: { tolerance: "" } });
  });

  const stored = (change: object) => JSON.stringify({ v: 1, ...template, ...change });

  it("drops unknown fields", () => {
    const text = stored({ views: [{}], scale: { paper: 1, model: 1 }, title: { ...template.title, number: "4711", logo: { checksum: "x" } }, extra: 1 });
    expect(parseTemplate(text)).toEqual(template);
  });

  it("refuses the whole for one bad value", () => {
    const bad = [
      "", "{", "null", "[]", '"A3"', stored({ v: 2 }), stored({ paper: "A9" }), stored({ paper: "toString" }), stored({ landscape: 1 }), stored({ zones: false }), stored({ way: "other" }),
      stored({ size: { width: 500, height: 300 } }), stored({ paper: "custom" }), stored({ paper: "custom", size: { width: 300, height: 500 }, landscape: true }),
      stored({ paper: "custom", size: { width: 99, height: 500 } }), stored({ paper: "custom", size: { width: "500", height: 500 } }),
      stored({ notes: "a" }), stored({ notes: [1] }), stored({ notes: ["a\nb"] }), stored({ notes: ["x".repeat(MAX_DRAWING_TEXT_CHARS + 1)] }), stored({ notes: Array(MAX_DRAWING_NOTES + 1).fill("a") }),
      stored({ title: null }), stored({ title: { edges: 3 } }), stored({ title: { tolerance: "\u0007" } }), stored({ title: { mass: false } }),
      stored({ title: { general: { kind: "value", value: 0 } } }), stored({ title: { general: { kind: "value", value: 1e9 } } }), stored({ title: { general: { kind: "iso2768_1989", grade: "x" } } }),
      stored({ title: { general: { kind: "value", value: 0.1 }, tolerance: "fein" } }),
    ];
    for (const text of bad) expect({ text, read: parseTemplate(text) }).toEqual({ text, read: null });
  });

  it("lays its title over that of the settings without saying the tolerance twice", () => {
    const own = { date: "d", name: "n", tolerance: "from settings" };
    expect(templateTitle(own, template)).toEqual({ date: "d", name: "n", ...template.title });
    expect(templateTitle(own, { ...template, title: {} })).toEqual(own);
    expect(templateTitle({ general: { kind: "value", value: 1 } }, { ...template, title: { tolerance: "t" } })).toEqual({ tolerance: "t" });
  });

  it("is what a new sheet begins with, and its paper stays even for a part that is large for it", () => {
    const made = make(template);
    expect(made).toMatchObject({ paper: "A4", landscape: false, zones: true, notes: template.notes, title: template.title });
    expect(made.dimensions.length).toBeGreaterThan(0);
    expect(make().paper).not.toBe("A4");
    const without = make({ ...template, zones: undefined, paper: "A1", landscape: true });
    expect(without.zones).toBeUndefined();
    const own = make({ ...template, paper: "custom", size: { width: 500, height: 300 }, landscape: true });
    expect(own.size).toEqual({ width: 500, height: 300 });
    const doc = { format: 11, settings: { lengthUnit: "mm" as const }, drawings: [{ id: "z900", name: "D", target: { kind: "component" as const, component: "root" }, way: "chain" as const, sheets: [own] }] };
    // Only the checks of the sheet itself: the document around it is a stub.
    expect(drawingProblems(doc as never).filter((p) => p.includes("sheets[0].paper") || p.includes(".title") || p.includes(".size") || p.includes(".notes"))).toEqual([]);
  });

  it("is kept in the settings, told when damaged, and forgotten", async () => {
    expect(readTemplate()).toEqual({ state: "none" });
    expect(await newDrawingDefaults()).not.toHaveProperty("template");
    expect(keepTemplate(sheet, "chain")).toBe(true);
    expect(readTemplate()).toEqual({ state: "kept", template });
    expect((await newDrawingDefaults()).template).toEqual(template);
    expect(keepTemplate({ ...sheet, list: true }, "base")).toBe(false);
    expect(readTemplate().state).toBe("kept");
    preferences.set(DRAWING_TEMPLATE_KEY, "{broken");
    expect(readTemplate()).toEqual({ state: "damaged" });
    expect(await newDrawingDefaults()).toMatchObject({ templateDamaged: true });
    forgetTemplate();
    expect(readTemplate()).toEqual({ state: "none" });
  });

  it("fits its stored length with all notes full", () => {
    const full = formatTemplate({ ...template, notes: Array(MAX_DRAWING_NOTES).fill("😀".repeat(MAX_DRAWING_TEXT_CHARS)) });
    expect(isSettingValue(full, DRAWING_TEMPLATE_KEY)).toBe(true);
    expect(isSettingValue("x".repeat(MAX_DRAWING_TEMPLATE_LENGTH + 1), DRAWING_TEMPLATE_KEY)).toBe(false);
  });
});
