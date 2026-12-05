// The three selection buttons as data (tools, filters, brush, keys), the path of a drag and the region it makes, and the words for a selection.
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { entryOf } from "../../../app/src/screens/main/nav-menu-model.ts";
import {
  BRUSH_DEFAULT, BRUSH_MAX, BRUSH_MIN, clampBrush, filterEntries, nextSelectTool, selectKeyAction, selectToolEntries, stepBrush, type SelectKeyEvent,
} from "../../../app/src/screens/main/select-bar-model.ts";
import { describeRef, selectNamesOf, summarizeSelection } from "../../../app/src/screens/main/select-labels.ts";
import { brushRadiusFor, extendPath, frameLook, polylineD, regionOf, startPath, tagKey } from "../../../app/src/screens/main/select-region-model.ts";
import { glyphData } from "../../../app/src/ui/glyph-data.ts";
import { selectFilterKeys } from "../../../app/src/viewport/select-model.ts";
import type { EntityRef, Vec2 } from "../../../app/src/viewport/types.ts";

const text = (lang: "de" | "en", key: MessageKey, params?: Record<string, string | number>): string => formatMessage(lookup(catalogues[lang], key), params);

describe("the selection mode menu", () => {
  it("offers window, freehand and paint in this order, each with a drawn icon, a name and a hint in both languages", () => {
    expect(selectToolEntries.map((e) => e.value)).toEqual(["window", "freehand", "paint"]);
    for (const e of selectToolEntries) {
      expect(glyphData[e.glyph]).toBeDefined();
      for (const lang of ["de", "en"] as const) {
        expect(text(lang, e.label).length, `${e.value} ${lang}`).toBeGreaterThan(2);
        expect(text(lang, e.hint!).length, `${e.value} hint ${lang}`).toBeGreaterThan(10);
      }
    }
    expect(text("de", entryOf(selectToolEntries, "window").label)).toBe("Fenster");
    expect(text("en", entryOf(selectToolEntries, "paint").label)).toBe("Paint");
  });

  it("the next mode goes round: window, freehand, paint, window", () => {
    expect(nextSelectTool("window")).toBe("freehand");
    expect(nextSelectTool("freehand")).toBe("paint");
    expect(nextSelectTool("paint")).toBe("window");
  });
});

describe("the filter menu", () => {
  it("lists the six filters of the viewport, each with an icon and a name in both languages", () => {
    expect(filterEntries.map((e) => e.key)).toEqual([...selectFilterKeys]);
    for (const e of filterEntries) {
      expect(glyphData[e.glyph]).toBeDefined();
      expect(text("de", e.label).length).toBeGreaterThan(2);
      expect(text("en", e.label).length).toBeGreaterThan(2);
    }
    expect(text("de", filterEntries[5]!.label)).toBe("Skizze, Konstruktion");
  });
});

describe("the brush", () => {
  it("is kept between its smallest and biggest size and moves in steps", () => {
    expect(clampBrush(1)).toBe(BRUSH_MIN);
    expect(clampBrush(500)).toBe(BRUSH_MAX);
    expect(stepBrush(BRUSH_DEFAULT, 1)).toBeGreaterThan(BRUSH_DEFAULT);
    expect(stepBrush(BRUSH_DEFAULT, -1)).toBeLessThan(BRUSH_DEFAULT);
    expect(stepBrush(BRUSH_MAX, 1)).toBe(BRUSH_MAX);
    expect(stepBrush(BRUSH_MIN, -1)).toBe(BRUSH_MIN);
  });

  it("a finger paints with a bigger brush than a mouse", () => {
    expect(brushRadiusFor(10, "mouse")).toBe(10);
    expect(brushRadiusFor(10, "touch")).toBeGreaterThan(10);
  });
});

const key = (over: Partial<SelectKeyEvent>): SelectKeyEvent => ({ key: "", code: "", shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, repeat: false, defaultPrevented: false, ...over });
const free = { keysBelongToTarget: false, inert: false };

describe("the selection keys", () => {
  it("W switches the mode, Shift + F opens the filters, Shift + X switches Durch auswählen", () => {
    expect(selectKeyAction(key({ key: "w", code: "KeyW" }), free)).toBe("nextTool");
    expect(selectKeyAction(key({ key: "F", code: "KeyF", shiftKey: true }), free)).toBe("openFilters");
    expect(selectKeyAction(key({ key: "X", code: "KeyX", shiftKey: true }), free)).toBe("toggleThrough");
  });

  it("[ and ] size the brush, also where AltGr types them (Ctrl and Alt together)", () => {
    expect(selectKeyAction(key({ key: "[", code: "BracketLeft" }), free)).toBe("brushSmaller");
    expect(selectKeyAction(key({ key: "]", code: "BracketRight" }), free)).toBe("brushBigger");
    expect(selectKeyAction(key({ key: "[", code: "Digit8", ctrlKey: true, altKey: true }), free)).toBe("brushSmaller");
    expect(selectKeyAction(key({ key: "]", code: "Digit9", ctrlKey: true, altKey: true }), free)).toBe("brushBigger");
  });

  it("another shortcut is not ours: Ctrl + W, Alt + W, Shift + W, plain F or X", () => {
    expect(selectKeyAction(key({ key: "w", code: "KeyW", ctrlKey: true }), free)).toBeNull();
    expect(selectKeyAction(key({ key: "w", code: "KeyW", altKey: true }), free)).toBeNull();
    expect(selectKeyAction(key({ key: "W", code: "KeyW", shiftKey: true }), free)).toBeNull();
    expect(selectKeyAction(key({ key: "f", code: "KeyF" }), free)).toBeNull();
    expect(selectKeyAction(key({ key: "x", code: "KeyX" }), free)).toBeNull();
  });

  it("typing in a field, a dialog on top, a held key and a key someone took are left alone", () => {
    const w = key({ key: "w", code: "KeyW" });
    expect(selectKeyAction(w, { keysBelongToTarget: true, inert: false })).toBeNull();
    expect(selectKeyAction(w, { keysBelongToTarget: false, inert: true })).toBeNull();
    expect(selectKeyAction({ ...w, repeat: true }, free)).toBeNull();
    expect(selectKeyAction({ ...w, defaultPrevented: true }, free)).toBeNull();
  });
});

describe("the path of a drag and its region", () => {
  const p = (x: number, y: number): Vec2 => [x, y];

  it("a frame keeps only its two ends and is a frame from the first to the last point", () => {
    let path = startPath("window", p(10, 10));
    path = extendPath(path, p(50, 20));
    path = extendPath(path, p(120, 90));
    expect(path.points).toEqual([p(10, 10), p(120, 90)]);
    const region = regionOf(path, 10)!;
    expect(region.kind).toBe("rect");
    expect(frameLook(region)).toBe("enclose");
    expect(frameLook(regionOf(extendPath(path, p(2, 90)), 10))).toBe("touch");
  });

  it("a frame without area is no region", () => {
    expect(regionOf(extendPath(startPath("window", p(10, 10)), p(10, 80)), 10)).toBeNull();
    expect(frameLook(null)).toBe("enclose");
  });

  it("a freehand path keeps every point that moved far enough, and its direction decides the look", () => {
    let path = startPath("freehand", p(0, 0));
    path = extendPath(path, p(0.5, 0.5));
    expect(path.points).toHaveLength(1);
    for (const q of [p(100, 0), p(100, 100), p(0, 100)]) path = extendPath(path, q);
    expect(path.points).toHaveLength(4);
    // Clockwise on the screen (y down): right, down, left.
    expect(frameLook(regionOf(path, 10))).toBe("enclose");
    let back = startPath("freehand", p(0, 0));
    for (const q of [p(0, 100), p(100, 100), p(100, 0)]) back = extendPath(back, q);
    expect(frameLook(regionOf(back, 10))).toBe("touch");
  });

  it("a brush stroke always touches and has the radius it was given", () => {
    const path = extendPath(startPath("paint", p(10, 10)), p(80, 40));
    const region = regionOf(path, 12)!;
    expect(region.kind).toBe("paint");
    expect(region.kind === "paint" && region.radius).toBe(12);
    expect(frameLook(region)).toBe("touch");
    expect(regionOf(startPath("paint", p(5, 5)), 6)).not.toBeNull();
  });

  it("the tag names the mode and the direction, in both languages", () => {
    expect(text("de", tagKey("window", "enclose"))).toContain("links nach rechts");
    expect(text("de", tagKey("window", "touch"))).toContain("rechts nach links");
    expect(text("en", tagKey("freehand", "enclose"))).toContain("clockwise");
    expect(text("en", tagKey("freehand", "touch"))).toContain("counter-clockwise");
    expect(text("de", tagKey("paint", "touch"))).toContain("Malen");
  });

  it("polylineD writes path data with one decimal and closes on request", () => {
    expect(polylineD([p(1, 2), p(3.04, 4)])).toBe("M1.0,2.0 L3.0,4.0");
    expect(polylineD([p(1, 2), p(3, 4)], true)).toBe("M1.0,2.0 L3.0,4.0 Z");
    expect(polylineD([])).toBe("");
  });
});

describe("the words for a selection", () => {
  const doc = {
    components: [{ id: "c1", name: "Halter", bodies: [{ id: "b1", name: "Körper 1", createdBy: "f1" }] }],
    timeline: [{ id: "s1", type: "sketch", name: "Skizze 1" }],
  } as unknown as Parameters<typeof selectNamesOf>[0];
  const names = selectNamesOf(doc);
  const de = (key: MessageKey, params?: Record<string, string | number>) => text("de", key, params);
  const face = (id: number): EntityRef => ({ kind: "face", bodyId: "b1", faceId: id });

  it("name one thing by its kind and its body", () => {
    expect(describeRef(face(1), names, de)).toBe("Fläche · Körper 1");
    expect(describeRef({ kind: "body", bodyId: "b1" }, names, de)).toBe("Körper · Körper 1");
    expect(describeRef({ kind: "component", componentId: "c1" }, names, de)).toBe("Komponente · Halter");
    expect(describeRef({ kind: "edge", bodyId: "b1", edgeId: 3 }, names, de)).toBe("Kante · Körper 1");
    expect(describeRef({ kind: "sketch", sketchId: "s1", entityId: 2 }, names, de)).toBe("Skizzenlinie · Skizze 1");
  });

  it("summarise a selection by number and kind, one thing by name, nothing as null", () => {
    expect(summarizeSelection([], names, de)).toBeNull();
    expect(summarizeSelection([face(1)], names, de)).toBe("Fläche · Körper 1");
    expect(summarizeSelection([face(1), face(2), { kind: "edge", bodyId: "b1", edgeId: 1 }], names, de)).toBe("2 Flächen, 1 Kante");
    expect(summarizeSelection([{ kind: "component", componentId: "c1" }, { kind: "body", bodyId: "b1" }], names, text.bind(null, "en"))).toBe("1 component, 1 body");
    // A plane belongs to another command and is not counted.
    expect(summarizeSelection([{ kind: "plane", plane: "xy" }], names, de)).toBeNull();
  });

  it("names a selected closed area of a sketch by its number in the sketch, like the extrude dialog, and counts several", () => {
    const numbered = selectNamesOf(doc, (sketchId, regionId) => (sketchId === "s1" ? ({ c1: 1, ring: 2 } as Record<string, number>)[regionId] ?? null : null));
    const area = (regionId: string): EntityRef => ({ kind: "profile", sketchId: "s1", regionId });
    expect(describeRef(area("c1"), numbered, de)).toBe("Fläche 1 · Skizze 1");
    expect(describeRef(area("ring"), numbered, text.bind(null, "en"))).toBe("Area 2 · Skizze 1");
    expect(summarizeSelection([area("c1")], numbered, de)).toBe("Fläche 1 · Skizze 1");
    expect(summarizeSelection([area("c1"), area("ring")], numbered, de)).toBe("2 Skizzenflächen");
    expect(summarizeSelection([face(1), area("c1")], numbered, text.bind(null, "en"))).toBe("1 face, 1 sketch area");
    // An area whose number is not known (yet) still says what it is.
    expect(describeRef(area("gone"), numbered, de)).toBe("");
    expect(summarizeSelection([area("gone")], numbered, de)).toBe("1 Skizzenfläche");
    expect(summarizeSelection([area("c1")], names, de)).toBe("1 Skizzenfläche");
  });
});
