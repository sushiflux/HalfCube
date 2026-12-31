// The words and numbers of a measurement (steps/measure/format.ts, draw.ts) and the three looks of its panel: units and decimals of the document, the
// decimal comma of German and the point of English, the rows of every kind of thing, the plain words for parallel, touching, identical and right-angled
// picks, what is said while waiting and on failure, the text "Kopieren" copies, and that both languages say the same things.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import type { MeasuredItem, MeasureResult } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import germanFile from "../../../translations/de/steps/measure.json" with { type: "json" };
import englishFile from "../../../translations/en/steps/measure.json" with { type: "json" };
import { drawingOf } from "../../../app/src/steps/measure/draw.ts";
import { angleText, copyText, itemRows, lengthText, viewOf, type MeasureFormat } from "../../../app/src/steps/measure/format.ts";
import { resolvePick, type MeasureWorld, type Subject } from "../../../app/src/steps/measure/pick.ts";
import type { MeasureState } from "../../../app/src/steps/measure/session.ts";
import type { EntityRef, SketchData } from "../../../app/src/viewport/types.ts";

const measureDe = germanFile.steps.measure;
const measureEn = englishFile.steps.measure;

afterAll(() => i18n.setLanguage("de"));

const base: DocumentSettings = createEmptyDocument({ rootName: "Part" }).settings;
const format = (language: "de" | "en", settings: Partial<DocumentSettings> = {}): MeasureFormat => ({
  t: makeState(language).t,
  decimalComma: language === "de",
  settings: { ...base, ...settings },
  names: { body: (id) => (id === "b1" ? "Halter" : id), step: (id) => (id === "s1" ? "Skizze1" : id) },
});
const de = format("de");
const en = format("en");

const world: MeasureWorld = {
  bodies: [
    {
      id: "b1",
      meshKey: "k1",
      preview: false,
      faces: [{ name: "b1:top", surface: "plane", triangleStart: 0, triangleCount: 0 }, { name: "b1:side", surface: "cylinder", triangleStart: 0, triangleCount: 0 }],
      edges: [{ name: "b1:e0", pointStart: 0, pointCount: 2 }],
      vertices: [{ name: "b1:p0", point: { x: 1, y: 2, z: 3 } }],
    },
  ],
  steps: [],
  sketches: [
    {
      id: "s1",
      plane: { origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0] },
      entities: [
        { id: 1, kind: "bodyEdge", geometry: { type: "line", a: [0, 0], b: [3, 4] } },
        { id: 2, kind: "bodyEdge", geometry: { type: "circle", center: [5, 5], radius: 3 } },
        { id: 3, kind: "bodyEdge", geometry: { type: "arc", center: [0, 0], radius: 10, start: 0, end: Math.PI / 2 } },
      ],
    } satisfies SketchData,
  ],
};
const subject = (ref: EntityRef, whole = false): Subject => {
  const r = resolvePick({ ref, whole }, world);
  if (!r.ok) throw new Error(r.reason);
  return r.subject;
};
const face0 = subject({ kind: "face", bodyId: "b1", faceId: 0 });
const face1 = subject({ kind: "face", bodyId: "b1", faceId: 1 });
const body1 = subject({ kind: "body", bodyId: "b1" });
const edge0 = subject({ kind: "edge", bodyId: "b1", edgeId: 0 });
const vertex0 = subject({ kind: "vertex", bodyId: "b1", vertexId: 0 });
const circle = subject({ kind: "sketch", sketchId: "s1", entityId: 2 });
const arc = subject({ kind: "sketch", sketchId: "s1", entityId: 3 });
const line = subject({ kind: "sketch", sketchId: "s1", entityId: 1 });

const ready = (subjects: Subject[], answer: Partial<MeasureResult> & Pick<MeasureResult, "a">): MeasureState => ({
  active: true,
  phase: subjects.length === 2 ? "done" : "second",
  subjects,
  result: { kind: "ready", answer: { type: "measureResult", replyTo: 1, revision: 1, timeMs: 1, ...answer } },
  notice: null,
});
const rowsOf = (f: MeasureFormat, state: MeasureState) => Object.fromEntries(viewOf(f, state).rows.map((r) => [r.id, r.value]));
const item = (over: Partial<MeasuredItem>): MeasuredItem => ({ kind: "face", ...over });
/** The volume and the surface of a body as its rows write them. */
const volumeText = (f: MeasureFormat, volume: number) => rowsOf(f, ready([body1], { a: item({ kind: "body", volume }) })).volume;
const areaText = (f: MeasureFormat, area: number) => rowsOf(f, ready([body1], { a: item({ kind: "body", area }) })).area;

describe("numbers in the units of the document and the language", () => {
  it("writes lengths with the document's decimals, in the decimal comma of German and the point of English", () => {
    expect(lengthText(de, 12.5)).toBe("12,5 mm");
    expect(lengthText(en, 12.5)).toBe("12.5 mm");
    expect(lengthText(format("en", { lengthDecimals: 1 }), 12.3456)).toBe("12.3 mm");
    expect(lengthText(format("en", { lengthDecimals: 3 }), 12.3456)).toBe("12.346 mm");
  });

  it("follows the unit of the document: areas and volumes in its square and cube", () => {
    const inch = format("en", { lengthUnit: "in" });
    expect(lengthText(inch, 25.4)).toBe("1 in");
    expect(areaText(inch, 645.16)).toBe("1 in²");
    expect(volumeText(inch, 25.4 ** 3 * 2)).toBe("2 in³");
    const cm = format("de", { lengthUnit: "cm" });
    expect(lengthText(cm, 25)).toBe("2,5 cm");
    expect(areaText(cm, 250)).toBe("2,5 cm²");
    expect(areaText(de, 1234.5)).toBe("1234,5 mm²");
    expect(volumeText(en, 1000)).toBe("1000 mm³");
  });

  it("never writes 0 for something real: a cube of 2 mm in inches and metres", () => {
    expect(volumeText(format("en", { lengthUnit: "in" }), 8)).toBe("0.0004882 in³");
    expect(areaText(format("de", { lengthUnit: "m" }), 24)).toBe("0,000024 m²");
    expect(lengthText(en, 4e-13)).toBe("0 mm");
  });

  it("writes angles with the angle decimals of the document", () => {
    expect(angleText(de, 45)).toBe("45°");
    expect(angleText(en, 33.3333333)).toBe("33.333°");
    expect(angleText(format("en", { angleDecimals: 1 }), 33.3333333)).toBe("33.3°");
  });
});

describe("the values of one thing", () => {
  it("gives a body its volume and surface, and a flat face its area, boundary and normal", () => {
    expect(rowsOf(de, ready([body1], { a: item({ kind: "body", volume: 1000, area: 600 }) }))).toEqual({ volume: "1000 mm³", area: "600 mm²" });
    const rows = rowsOf(en, ready([face0], { a: item({ surface: "plane", area: 120.5, length: 44, direction: { x: 0, y: 0, z: 1 } }) }));
    expect(rows).toEqual({ area: "120.5 mm²", boundary: "44 mm", direction: "0 · 0 · 1" });
  });

  it("gives a cylinder face its radius, diameter and the point on its axis, and a sphere or torus its radii", () => {
    const rows = rowsOf(de, ready([face1], { a: item({ surface: "cylinder", area: 50, length: 30, radius: 5, center: { x: 1, y: 2, z: 3 } }) }));
    expect(rows).toMatchObject({ radius: "5 mm", diameter: "10 mm", centre: "X 1 · Y 2 · Z 3 mm" });
    const view = viewOf(de, ready([face1], { a: item({ surface: "cylinder", radius: 5, center: { x: 1, y: 2, z: 3 } }) }));
    expect(view.rows.find((r) => r.id === "centre")?.label).toBe("Punkt auf der Achse");
    const torus = rowsOf(en, ready([face1], { a: item({ surface: "torus", radius: 30, minorRadius: 8, center: { x: 0, y: 0, z: 0 } }) }));
    expect(torus).toMatchObject({ radius: "30 mm", tube: "8 mm", centre: "X 0 · Y 0 · Z 0 mm" });
    expect(torus.diameter).toBeUndefined();
  });

  it("gives a circular edge its length, radius, diameter and centre, an elliptical one its two semi-axes, a straight one its direction", () => {
    expect(rowsOf(de, ready([edge0], { a: item({ kind: "edge", curve: "circle", length: 31.4159, radius: 5, center: { x: 1, y: 1, z: 1 } }) }))).toEqual({
      length: "31,416 mm",
      radius: "5 mm",
      diameter: "10 mm",
      centre: "X 1 · Y 1 · Z 1 mm",
    });
    expect(rowsOf(en, ready([edge0], { a: item({ kind: "edge", curve: "ellipse", length: 96.884, radius: 20, minorRadius: 10 }) }))).toEqual({ length: "96.884 mm", major: "20 mm", minor: "10 mm" });
    expect(rowsOf(en, ready([edge0], { a: item({ kind: "edge", curve: "line", length: 30, direction: { x: 1, y: 0, z: 0 } }) }))).toEqual({ length: "30 mm", direction: "1 · 0 · 0" });
  });

  it("gives a corner and a point their place", () => {
    expect(rowsOf(de, ready([vertex0], { a: item({ kind: "vertex", point: { x: 1.5, y: 2, z: -3 } }) }))).toEqual({ position: "X 1,5 · Y 2 · Z −3 mm" });
    expect(rowsOf(en, ready([vertex0], { a: item({ kind: "vertex", point: { x: 1.5, y: 2, z: -3 } }) }))).toEqual({ position: "X 1.5 · Y 2 · Z −3 mm" });
  });

  it("gives a sketch circle its radius, diameter and circumference from the sketch, and an arc its arc length", () => {
    const centre = { x: 5, y: 5, z: 0 };
    const circleRows = rowsOf(de, ready([circle], { a: item({ kind: "point", point: centre }) }));
    expect(circleRows).toEqual({ radius: "3 mm", diameter: "6 mm", length: "18,85 mm", centre: "X 5 · Y 5 · Z 0 mm" });
    expect(viewOf(de, ready([circle], { a: item({ kind: "point", point: centre }) })).rows.find((r) => r.id === "length")?.label).toBe("Umfang");
    const arcView = viewOf(en, ready([arc], { a: item({ kind: "point", point: { x: 0, y: 0, z: 0 } }) }));
    expect(arcView.rows.find((r) => r.id === "length")).toMatchObject({ label: "Arc length", value: "15.708 mm" });
  });

  it("gives a sketch line its length and direction, from the engine", () => {
    expect(rowsOf(en, ready([line], { a: item({ kind: "segment", length: 5, direction: { x: 0.6, y: 0.8, z: 0 } }) }))).toEqual({ length: "5 mm", direction: "0.6 · 0.8 · 0" });
  });

  it("marks the first row as the main one", () => {
    expect(itemRows(de, item({ kind: "body", volume: 1, area: 2 }), body1)[0]?.primary).toBe(true);
    expect(itemRows(de, item({ kind: "body", volume: 1, area: 2 }), body1)[1]?.primary).toBeUndefined();
  });
});

describe("the values of two things", () => {
  const from = { x: 0, y: 0, z: 0 };
  const to = { x: 3, y: 4, z: 12 };

  it("gives the distance first, then the three differences between the foot points", () => {
    const state = ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 13, from, to } });
    const view = viewOf(de, state);
    expect(view.rows.map((r) => [r.label, r.value])).toEqual([
      ["Abstand", "13 mm"],
      ["ΔX", "3 mm"],
      ["ΔY", "4 mm"],
      ["ΔZ", "12 mm"],
    ]);
    expect(view.rows[0]?.primary).toBe(true);
    expect(view.subtitle).toBe("Kürzester Abstand");
    expect(view.picked.map((p) => p.tag)).toEqual(["A", "B"]);
    expect(view.picked[0]?.text).toBe("Fläche von Halter");
  });

  it("gives the angle with its supplement, the shared edge and the distance of the centres", () => {
    const state = ready([face0, face1], {
      a: item({}),
      b: item({}),
      pair: { distance: 0, from, to: from, angleDeg: 60, angleAt: { apex: from, a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 1, z: 0 } }, sharedEdgeLength: 40, centerDistance: 25 },
    });
    const rows = rowsOf(en, state);
    expect(rows).toMatchObject({ angle: "60°", supplement: "120°", sharedEdge: "40 mm", centreDistance: "25 mm" });
  });

  it("leaves out the supplement of a right angle and of parallel things", () => {
    expect(rowsOf(en, ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 5, from, to, angleDeg: 90, angleAt: { apex: from, a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 1, z: 0 } } } })).supplement).toBeUndefined();
    expect(rowsOf(en, ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 5, from, to, angleDeg: 0 } })).supplement).toBeUndefined();
  });

  it("calls the distance of a sketch circle the distance of the centres, and says so", () => {
    const state = ready([circle, face0], { a: item({ kind: "point" }), b: item({}), pair: { distance: 8, from, to } });
    const view = viewOf(de, state);
    expect(view.rows[0]?.label).toBe("Abstand der Mittelpunkte");
    expect(view.notes).toContain(measureDe.note.centreOnly);
  });
});

describe("plain words for how two things lie to each other", () => {
  const from = { x: 0, y: 0, z: 0 };
  const pairOf = (subjects: Subject[], pair: NonNullable<MeasureResult["pair"]>, f = de) => viewOf(f, ready(subjects, { a: item({}), b: item({}), pair })).notes;

  it("says that two identical picks are the same thing", () => {
    const notes = pairOf([face0, face0], { distance: 0, from, to: from, angleDeg: 0 });
    expect(notes).toEqual([measureDe.note.identical]);
    expect(viewOf(de, ready([face0, face0], { a: item({}), b: item({}), pair: { distance: 0, from, to: from } })).rows.map((r) => r.id)).toEqual(["distance"]);
  });

  it("says touching, never overlapping, for a distance of 0, and points to the overlap tool", () => {
    const notes = pairOf([face0, face1], { distance: 0, from, to: from });
    expect(notes).toEqual([measureDe.note.touching]);
    expect(notes[0]).toContain("Überlappung finden");
    expect(notes[0]).not.toContain("überlappen sich");
    expect(pairOf([face0, face1], { distance: 0, from, to: from }, en)[0]).toContain("Find overlap");
  });

  it("says that faces meeting in an edge share it", () => {
    expect(pairOf([face0, face1], { distance: 0, from, to: from, sharedEdgeLength: 30, angleDeg: 90, angleAt: { apex: from, a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 1, z: 0 } } })).toEqual([
      measureDe.note.touchingEdge,
      measureDe.note.rightAngle,
    ]);
  });

  it("says parallel, with no angle to draw", () => {
    expect(pairOf([face0, face1], { distance: 30, from, to: { x: 0, y: 0, z: 30 }, angleDeg: 0 })).toEqual([measureDe.note.parallel]);
  });

  it("says what could not be measured: a lost name, a split name, a mesh body, the kernel", () => {
    const lost = viewOf(de, ready([face0, face1], { a: item({ problem: { code: "reference_lost", message: "x" } }), b: item({}) })).notes;
    expect(lost[0]).toBe(measureDe.note.lost.replace("{what}", "Fläche von Halter"));
    const split = viewOf(en, ready([face0, face1], { a: item({}), b: item({ problem: { code: "reference_ambiguous", message: "x" } }) })).notes;
    expect(split[0]).toContain("no longer unique");
    expect(pairOf([face0, face1], { problem: { code: "reference_unsuitable", message: "x" } })).toEqual([measureDe.note.meshPair]);
    expect(pairOf([face0, face1], { distance: 3, from, to: { x: 3, y: 0, z: 0 }, problem: { code: "kernel_failed", message: "x" } })).toEqual([measureDe.note.kernelFailed]);
  });
});

describe("what is said while there is nothing to show", () => {
  const none: MeasureState = { active: true, phase: "first", subjects: [], result: { kind: "none" }, notice: null };

  it("shows no rows while nothing is picked, while it measures and when it failed", () => {
    expect(viewOf(de, none)).toMatchObject({ status: "none", rows: [], picked: [], subtitle: "Nichts gewählt" });
    expect(viewOf(de, { ...none, phase: "second", subjects: [face0], result: { kind: "waiting" } })).toMatchObject({ status: "waiting", rows: [], subtitle: "Ein Objekt" });
    const failed = viewOf(en, { ...none, phase: "second", subjects: [face0], result: { kind: "failed", code: "kernel_failed", message: "no luck" } });
    expect(failed).toMatchObject({ status: "failed", rows: [], failure: "This could not be measured: no luck" });
  });

  it("tells why a click did nothing", () => {
    expect(viewOf(de, { ...none, notice: { kind: "notMeasurable" } }).notes).toEqual([measureDe.note.notMeasurable]);
    expect(viewOf(en, { ...none, notice: { kind: "dropped" } }).notes).toEqual([measureEn.note.dropped]);
  });
});

describe("what the view draws", () => {
  const from = { x: 0, y: 0, z: 0 };
  const to = { x: 3, y: 4, z: 0 };

  it("draws the foot points of a distance with the distance in the document's unit, and the angle where there is one", () => {
    const state = ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 5, from, to, angleDeg: 30, angleAt: { apex: from, a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 1, z: 0 } } } });
    const drawn = drawingOf(de, state);
    expect(drawn.pair).toMatchObject({ from, to, text: "5 mm", angle: { text: "30°" } });
    expect(drawingOf(format("en", { lengthUnit: "in" }), ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 25.4, from, to } })).pair?.text).toBe("1 in");
  });

  it("draws no angle for parallel things, the place of one thing, and nothing while a number is not shown", () => {
    expect(drawingOf(de, ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 5, from, to, angleDeg: 0 } })).pair?.angle).toBeUndefined();
    expect(drawingOf(de, ready([vertex0], { a: item({ kind: "vertex", point: { x: 1, y: 2, z: 3 } }) })).places).toEqual([{ x: 1, y: 2, z: 3 }]);
    expect(drawingOf(de, ready([circle], { a: item({ kind: "point", point: { x: 5, y: 5, z: 0 } }) })).places).toEqual([{ x: 5, y: 5, z: 0 }]);
    expect(drawingOf(de, { active: true, phase: "second", subjects: [face0], result: { kind: "waiting" }, notice: null })).toEqual({ places: [] });
    expect(drawingOf(de, { active: true, phase: "first", subjects: [], result: { kind: "none" }, notice: null })).toEqual({ places: [] });
  });
});

describe("the text that is copied", () => {
  it("holds what is picked, every value and the notes, in the language of the window", () => {
    const from = { x: 0, y: 0, z: 0 };
    const state = ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 0, from, to: from, angleDeg: 90, sharedEdgeLength: 12.5, angleAt: { apex: from, a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 1, z: 0 } } } });
    const text = copyText(de, viewOf(de, state));
    expect(text.split("\n")).toEqual([
      "Messen",
      "A\tFläche von Halter",
      "B\tFläche von Halter",
      "Abstand\t0\tmm",
      "ΔX\t0\tmm",
      "ΔY\t0\tmm",
      "ΔZ\t0\tmm",
      "Winkel\t90\t°",
      "Gemeinsame Kante\t12,5\tmm",
      measureDe.note.touchingEdge,
      measureDe.note.rightAngle,
    ]);
    expect(copyText(en, viewOf(en, state))).toContain("Shared edge\t12.5\tmm");
  });

  it("gives a place and a direction one line per axis, every number complete and with an ordinary minus", () => {
    const state = ready([face1], { a: item({ surface: "plane", area: 1884.95559215, center: { x: -100 / 3, y: 0, z: 2 }, direction: { x: 0, y: 1.2e-17, z: -1 } }) });
    const { row } = measureDe;
    expect(copyText(de, viewOf(de, state)).split("\n").slice(2)).toEqual([
      `${row.area}\t1884,955592\tmm²`,
      `${row.centre} X\t-33,33333333\tmm`,
      `${row.centre} Y\t0\tmm`,
      `${row.centre} Z\t2\tmm`,
      `${row.normal} X\t0`,
      `${row.normal} Y\t0`,
      `${row.normal} Z\t-1`,
    ]);
  });
});

describe("both languages", () => {
  const flat = (node: unknown, path = ""): Map<string, string> => {
    const out = new Map<string, string>();
    if (typeof node === "string") out.set(path, node);
    else if (typeof node === "object" && node !== null) for (const [k, v] of Object.entries(node)) for (const [p, s] of flat(v, path ? `${path}.${k}` : k)) out.set(p, s);
    return out;
  };
  const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort((a, b) => a.localeCompare(b));

  it("have the same texts with the same placeholders, none of them empty", () => {
    const d = flat(measureDe);
    const e = flat(measureEn);
    expect([...e.keys()].sort()).toEqual([...d.keys()].sort());
    for (const [key, text] of d) {
      expect({ key, empty: text.trim() === "" }).toEqual({ key, empty: false });
      expect({ key, empty: (e.get(key) ?? "").trim() === "" }).toEqual({ key, empty: false });
      expect({ key, names: placeholders(e.get(key) ?? "") }).toEqual({ key, names: placeholders(text) });
    }
  });

  it("say what the picked thing is, in each language", () => {
    expect(viewOf(de, ready([body1], { a: item({ kind: "body" }) })).picked[0]?.text).toBe("Körper Halter");
    expect(viewOf(en, ready([body1], { a: item({ kind: "body" }) })).picked[0]?.text).toBe("Body Halter");
    expect(viewOf(en, ready([circle], { a: item({ kind: "point" }) })).picked[0]?.text).toBe("Circle in Skizze1");
  });
});

// The panel in its three looks, rendered. The component is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { MeasurePalette, MeasureStrip, MeasureCard } = await load<{
  MeasurePalette: ComponentType<Record<string, unknown>>;
  MeasureStrip: ComponentType<Record<string, unknown>>;
  MeasureCard: ComponentType<Record<string, unknown>>;
}>("../../../app/src/steps/measure/Panel.tsx");

describe("the three looks of the panel", () => {
  const from = { x: 0, y: 0, z: 0 };
  const state = ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 13, from, to: { x: 3, y: 4, z: 12 }, angleDeg: 30, angleAt: { apex: from, a: { x: 1, y: 0, z: 0 }, b: { x: 0, y: 1, z: 0 } } } });
  const html = (component: ComponentType<Record<string, unknown>>, language: "de" | "en", extra: Record<string, unknown> = {}) => {
    i18n.setLanguage(language);
    const f = format(language);
    return renderToStaticMarkup(createElement(component, { view: viewOf(f, state), look: "ruler", getCopy: () => "", onReset: () => undefined, ...extra }));
  };

  it("show the same values in the palette, the strip and the card, in both languages", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      for (const [component, id, extra] of [
        [MeasurePalette, "measure-palette", {}],
        [MeasureStrip, "measure-strip", {}],
        [MeasureCard, "measure-card", { style: { left: 10, top: 10 } }],
      ] as const) {
        const out = html(component, language, extra);
        expect(out).toContain(`data-testid="${id}"`);
        expect(out).toContain("13 mm");
        expect(out).toContain(t("steps.measure.row.angle"));
        expect(out).toContain("30°");
        expect(out).toContain("ΔZ");
        expect(out).toContain(language === "de" ? "Fläche von Halter" : "Face of Halter");
        expect(out).toContain(language === "de" ? "Kopieren" : "Copy");
        expect(out).toContain(t("steps.measure.again"));
      }
    }
  });

  it("show the hint-free states: nothing picked shows no strip, waiting shows the wait", () => {
    i18n.setLanguage("de");
    const f = format("de");
    const none: MeasureState = { active: true, phase: "first", subjects: [], result: { kind: "none" }, notice: null };
    const strip = renderToStaticMarkup(createElement(MeasureStrip, { view: viewOf(f, none), look: "dimension", getCopy: () => "", onReset: () => undefined }));
    expect(strip).toBe("");
    const waiting = renderToStaticMarkup(createElement(MeasurePalette, { view: viewOf(f, { ...none, phase: "second", subjects: [face0], result: { kind: "waiting" } }), look: "ruler", getCopy: () => "", onReset: () => undefined }));
    expect(waiting).toContain('data-testid="measure-waiting"');
    expect(waiting).toContain("Wird gemessen");
    expect(waiting).not.toContain("measure-rows");
  });

  it("write the decimal comma in German and the point in English", () => {
    expect(html(MeasurePalette, "de")).toContain("13 mm");
    const decimals: MeasureState = ready([face0, face1], { a: item({}), b: item({}), pair: { distance: 1.5, from, to: { x: 1.5, y: 0, z: 0 } } });
    for (const language of ["de", "en"] as const) {
      i18n.setLanguage(language);
      const out = renderToStaticMarkup(createElement(MeasurePalette, { view: viewOf(format(language), decimals), look: "ruler", getCopy: () => "", onReset: () => undefined }));
      expect(out).toContain(language === "de" ? "1,5 mm" : "1.5 mm");
    }
  });
});
