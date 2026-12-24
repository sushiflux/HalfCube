// The centre-of-mass entry (analyses/centerOfMass): what it covers, the marks and the cards beside them in both languages and in the document's unit, the numbers
// and what the copy button puts on the clipboard, bodies without mass data that are named instead of left out, bodies that are not built, and what happens
// when the model changes under the entry (the same marks while nothing changed, new ones when a body did).
import { describe, expect, it } from "vitest";
import { BuildMemo } from "../../../app/src/analyses/content.ts";
import { massFacts, type MassFacts } from "../../../app/src/analyses/centerOfMass/content.ts";
import { unitsOf, type MassFormat } from "../../../app/src/analyses/centerOfMass/format.ts";
import { reportSections, reportText } from "../../../app/src/analyses/centerOfMass/report.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { combineMass } from "../../../app/src/model/mass-combine.ts";
import { AnalysisStore, buildAnalysisContent, planRequests, sameContent } from "../../../app/src/screens/main/analysis-content.ts";

const tIn = (language: "de" | "en"): Translate => (key, params) => formatMessage(lookup(catalogues[language], key), params);
const de = { t: tIn("de"), decimalComma: true };
const en = { t: tIn("en"), decimalComma: false };

type Entry = AnalysisOf<"centerOfMass">;
const entryOf = (over: Partial<Entry> = {}): Entry => ({ id: "a1", kind: "centerOfMass", name: "Schwerpunkt 1", visible: true, target: { kind: "allBodies" }, showValues: true, showInertia: false, ...over });

interface BodySpec {
  id: string;
  name?: string;
  visible?: boolean;
}

function docOf(bodies: BodySpec[], entries: Analysis[], unit: "mm" | "in" = "mm"): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil" });
  return {
    ...base,
    settings: { ...base.settings, lengthUnit: unit },
    components: [{ ...base.components[0]!, id: "root", name: "Teil", bodies: bodies.map((b, i) => ({ id: b.id, name: b.name ?? `Körper${i + 1}`, createdBy: `f${i + 2}`, visible: b.visible ?? true })) }],
    timeline: [],
    analyses: entries,
  };
}

/** A body of the model: a box with the mass data the engine would send (density 1, the tensor of a box about its centre). */
function box(id: string, min: [number, number, number], size: [number, number, number], over: Record<string, unknown> = {}) {
  const [a, b, c] = size;
  const volume = a * b * c;
  const centre = { x: min[0] + a / 2, y: min[1] + b / 2, z: min[2] + c / 2 };
  return {
    id,
    featureId: "x",
    meshKey: `k-${id}`,
    preview: false,
    volume,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [],
    edges: [],
    mesh: {},
    mass: { center: centre, inertia: { xx: (volume * (b * b + c * c)) / 12, yy: (volume * (a * a + c * c)) / 12, zz: (volume * (a * a + b * b)) / 12, xy: 0, xz: 0, yz: 0 } },
    ...over,
  };
}
const step = (featureId: string, state: StepStatus["state"]): StepStatus => ({ featureId, state, cached: false, ms: 0 });
const viewOf = (bodies: readonly object[], steps: StepStatus[] = [], over: Record<string, unknown> = {}): ModelView => ({ revision: 3, purpose: "commit", outcome: "ok", steps, timings: null, pending: false, bodies, ...over }) as unknown as ModelView;

const build = (doc: HalfCubeDocument, view: ModelView, locale = de, memo = new BuildMemo()) => buildAnalysisContent(doc, view, new AnalysisStore(), { shaded: true, locale }, memo);

describe("the kind", () => {
  it("is offered, asks the engine for nothing, and covers a component, every body or chosen bodies", () => {
    expect(rulesOf("centerOfMass").ready).toBe(true);
    expect(rulesOf("centerOfMass").targets.kinds).toEqual(["component", "allBodies", "bodies"]);
    const doc = docOf([{ id: "b1" }], [entryOf()]);
    expect(planRequests(doc, viewOf([box("b1", [0, 0, 0], [1, 1, 1])]))).toEqual({ surfaces: [], combs: [], others: [] });
  });
});

describe("one body", () => {
  const doc = docOf([{ id: "b1", name: "Halter" }], [entryOf()]);
  const view = viewOf([box("b1", [10, 2.5, -1], [5, 1.5, 2])]);

  it("gets one large mark with a card: title, centre and volume, in German with the decimal comma", () => {
    const { content, statuses } = build(doc, view);
    expect(content.markers).toEqual([{ key: "a1:b1", look: "centerOfMass", point: [12.5, 3.25, 0], prominent: true, text: ["Volumenschwerpunkt · Halter", "X 12,5 · Y 3,25 · Z 0 mm", "Volumen 15 mm³"] }]);
    expect(statuses.get("a1")).toMatchObject({ state: "ready", missing: 0 });
  });

  it("writes the same card in English with a decimal point", () => {
    const text = build(doc, view, en).content.markers![0]!.text;
    expect(text).toEqual(["Centre of volume · Halter", "X 12.5 · Y 3.25 · Z 0 mm", "Volume 15 mm³"]);
  });

  it("shows the numbers in the unit of the document: inches, with the cube of the unit for the volume", () => {
    const inch = docOf([{ id: "b1", name: "Halter" }], [entryOf()], "in");
    // 25.4 mm is 1 in; a box of 25.4 mm on every side has the volume of 1 in³.
    const text = build(inch, viewOf([box("b1", [25.4, 50.8, 0], [25.4, 25.4, 25.4])]), en).content.markers![0]!.text;
    expect(text).toEqual(["Centre of volume · Halter", "X 1.5 · Y 2.5 · Z 0.5 in", "Volume 1 in³"]);
  });

  it("has no card when the values are switched off in the view, and still the mark", () => {
    const quiet = docOf([{ id: "b1", name: "Halter" }], [entryOf({ showValues: false })]);
    expect(build(quiet, view).content.markers).toEqual([{ key: "a1:b1", look: "centerOfMass", point: [12.5, 3.25, 0], prominent: true, text: [] }]);
  });
});

describe("several bodies", () => {
  const doc = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Bolzen" }], [entryOf()]);
  // Halter 4x2x2 at the origin (16 mm³, centre x 2) and Bolzen 2x2x2 from x = 10 (8 mm³, centre x 11).
  const view = viewOf([box("b1", [0, 0, 0], [4, 2, 2]), box("b2", [10, 0, 0], [2, 2, 2])]);

  it("gets a small mark per body and a larger one with a ring for all together that carries the card", () => {
    const markers = build(doc, view).content.markers!;
    expect(markers.map((m) => [m.key, m.look, m.prominent ?? false, m.text.length])).toEqual([
      ["a1:b1", "centerOfMass", false, 0],
      ["a1:b2", "centerOfMass", false, 0],
      ["a1:total", "centerOfMassTotal", false, 3],
    ]);
    // The centre of two bodies of the same density: (16 * 2 + 8 * 11) / 24 on x, 1 on y and z.
    expect(markers[2]!.point[0]).toBeCloseTo(120 / 24, 12);
    expect(markers[2]!.point.slice(1)).toEqual([1, 1]);
    expect(markers[2]!.text).toEqual(["Volumenschwerpunkt gesamt · 2 Körper", "X 5 · Y 1 · Z 1 mm", "Volumen 24 mm³"]);
  });

  it("shows only the one of all together when the single ones are switched off, in the view and in the list; an older entry that does not say it shows them", () => {
    const two = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Bolzen" }], []);
    const view = viewOf([box("b1", [0, 0, 0], [2, 2, 2]), box("b2", [10, 0, 0], [2, 2, 2])]);
    const shown = (entry: Entry) => {
      const { content, statuses } = build({ ...two, analyses: [entry] }, view);
      const headings = reportSections({ ...de, settings: two.settings }, entry, statuses.get("a1")!.facts as MassFacts).map((s) => s.heading);
      return { marks: content.markers!.map((m) => m.key), headings: headings.length };
    };
    expect(shown(entryOf())).toEqual({ marks: ["a1:b1", "a1:b2", "a1:total"], headings: 3 });
    expect(shown(entryOf({ showEach: true })).marks).toHaveLength(3);
    expect(shown(entryOf({ showEach: false }))).toEqual({ marks: ["a1:total"], headings: 1 });
    // One body alone is always shown.
    expect(shown(entryOf({ showEach: false, target: { kind: "bodies", bodies: ["b1"] } }))).toEqual({ marks: ["a1:b1"], headings: 1 });
    expect(rulesOf("centerOfMass").defaults()).toMatchObject({ showEach: true });
  });

  it("covers a list of bodies in the order it names them, a component, or what is visible; hidden bodies do not count", () => {
    const list = docOf(doc.components[0]!.bodies.map((b) => ({ id: b.id, name: b.name })), [entryOf({ target: { kind: "bodies", bodies: ["b2"] } })]);
    expect(build(list, view).content.markers!.map((m) => m.key)).toEqual(["a1:b2"]);
    const component = docOf([{ id: "b1" }, { id: "b2" }], [entryOf({ target: { kind: "component", component: "root" } })]);
    expect(build(component, view).content.markers).toHaveLength(3);
    const hidden = docOf([{ id: "b1", visible: false }, { id: "b2" }], [entryOf()]);
    expect(build(hidden, view).content.markers!.map((m) => m.key)).toEqual(["a1:b2"]);
  });

  it("a list that names a body the document does not have counts the others", () => {
    const gone = docOf([{ id: "b1" }, { id: "b2" }], [entryOf({ target: { kind: "bodies", bodies: ["b1", "b9"] } })]);
    expect(build(gone, view).content.markers!.map((m) => m.key)).toEqual(["a1:b1"]);
  });
});

describe("bodies without mass data", () => {
  const doc = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Netz" }, { id: "b3", name: "Alt" }], [entryOf({ showInertia: true })]);
  const solid = box("b1", [0, 0, 0], [2, 2, 2]);
  const mesh = { ...box("b2", [5, 0, 0], [1, 1, 1]), kind: "mesh", volume: 0, mass: undefined };
  const old = { ...box("b3", [9, 0, 0], [1, 1, 1]), mass: undefined };
  const view = viewOf([solid, mesh, old]);

  it("are named with their reason, not counted, and the others still give the centre", () => {
    const { statuses, content } = build(doc, view);
    const facts = statuses.get("a1")!.facts as ReturnType<typeof massFacts>;
    expect(facts.skipped).toEqual([{ id: "b2", name: "Netz", reason: "mesh" }, { id: "b3", name: "Alt", reason: "noData" }]);
    expect(facts.bodies.map((b) => b.id)).toEqual(["b1"]);
    expect(content.markers).toHaveLength(1);
    const sections = reportSections({ ...de, settings: doc.settings }, doc.analyses![0] as Entry, facts);
    expect(sections.at(-1)).toMatchObject({ heading: "Ohne Massedaten, nicht mitgerechnet", rows: [{ label: "Netz", value: "Netzkörper ohne geschlossene Oberfläche" }, { label: "Alt", value: "Die Engine liefert für diesen Körper keine Massedaten" }] });
  });

  it("a mesh body with a closed surface has mass data and counts", () => {
    const closed = { ...box("b2", [5, 0, 0], [1, 1, 1]), kind: "mesh" };
    const facts = build(doc, viewOf([solid, closed, old])).statuses.get("a1")!.facts as ReturnType<typeof massFacts>;
    expect(facts.bodies.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(facts.skipped.map((s) => s.id)).toEqual(["b3"]);
  });

  it("when no body has data the entry is empty, names them all, and draws nothing", () => {
    const { statuses, content } = build(doc, viewOf([mesh, old]));
    expect(content.markers ?? []).toEqual([]);
    expect(statuses.get("a1")).toMatchObject({ state: "empty" });
    expect((statuses.get("a1")!.facts as ReturnType<typeof massFacts>).skipped.map((s) => s.id)).toEqual(["b2", "b3"]);
  });

  it("a solid whose volume is not positive counts as having no data", () => {
    const flat = box("b1", [0, 0, 0], [2, 2, 2], { volume: 0 });
    const facts = build(doc, viewOf([flat])).statuses.get("a1")!.facts as ReturnType<typeof massFacts>;
    expect(facts.skipped).toEqual([{ id: "b1", name: "Halter", reason: "noData" }]);
  });
});

describe("bodies that are not built", () => {
  const doc = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Bolzen" }], [entryOf()]);

  it("a body whose step failed is told by the status, the rest is drawn", () => {
    const { statuses, content } = build(doc, viewOf([box("b1", [0, 0, 0], [2, 2, 2])], [step("f3", "error")]));
    expect(statuses.get("a1")!.unbuilt).toEqual({ bodies: [{ body: "b2", step: "f3", reason: "failed" }], reason: "failed" });
    expect(content.markers).toHaveLength(1);
    expect(statuses.get("a1")).toMatchObject({ state: "ready" });
  });

  it("all failed: empty, with the reason; while the model is still being built: loading", () => {
    const failed = build(doc, viewOf([], [step("f2", "error"), step("f3", "error")]));
    expect(failed.statuses.get("a1")).toMatchObject({ state: "empty", unbuilt: { reason: "failed" } });
    expect(build(doc, viewOf([], [], { pending: true })).statuses.get("a1")).toMatchObject({ state: "loading" });
  });

  it("keeps showing the marks of the model it has while a new one is being built", () => {
    const view = viewOf([box("b1", [0, 0, 0], [2, 2, 2])], [], { pending: true });
    const { statuses, content } = build(doc, view);
    expect(content.markers).toHaveLength(1);
    expect(statuses.get("a1")).toMatchObject({ state: "ready" });
  });

  it("a preview of a dialog is no body of the document", () => {
    const { content } = build(doc, viewOf([box("b1", [0, 0, 0], [2, 2, 2], { preview: true })]));
    expect(content.markers ?? []).toEqual([]);
  });
});

describe("when the model changes under the entry", () => {
  const doc = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Bolzen" }], [entryOf()]);
  const first = box("b1", [0, 0, 0], [4, 2, 2]);
  const second = box("b2", [10, 0, 0], [2, 2, 2]);

  it("keeps the very same marks while nothing they come from changed, so nothing is drawn again", () => {
    const memo = new BuildMemo();
    const a = build(doc, viewOf([first, second]), de, memo).content;
    // A new view and new body objects with the same mass objects: a rebuild of something else.
    const b = build(doc, viewOf([{ ...first }, { ...second }], [], { revision: 4 }), de, memo).content;
    expect(sameContent(a, b)).toBe(true);
  });

  it("makes new marks when a body's mass, volume or kind changed, and for a changed target or name", () => {
    const memo = new BuildMemo();
    const a = build(doc, viewOf([first, second]), de, memo).content;
    const moved = box("b2", [20, 0, 0], [2, 2, 2]);
    const b = build(doc, viewOf([first, moved]), de, memo).content;
    expect(sameContent(a, b)).toBe(false);
    expect(b.markers!.at(-1)!.point[0]).toBeCloseTo((16 * 2 + 8 * 21) / 24, 12);
    const renamed = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Stift" }], [entryOf({ target: { kind: "bodies", bodies: ["b1"] } })]);
    expect(build(renamed, viewOf([first, second]), de, memo).content.markers!.map((m) => m.key)).toEqual(["a1:b1"]);
  });

  it("writes the cards again when the language changes, not before", () => {
    const memo = new BuildMemo();
    const german = build(doc, viewOf([first, second]), de, memo).content;
    const same = build(doc, viewOf([first, second]), de, memo).content;
    const english = build(doc, viewOf([first, second]), en, memo).content;
    expect(sameContent(german, same)).toBe(true);
    expect(sameContent(german, english)).toBe(false);
    expect(english.markers!.at(-1)!.text[0]).toBe("Centre of volume, all · 2 bodies");
  });

  it("loses a body that is removed: its mark goes and the total follows the rest", () => {
    const memo = new BuildMemo();
    build(doc, viewOf([first, second]), de, memo);
    const after = build(doc, viewOf([first]), de, memo).content;
    expect(after.markers!.map((m) => m.key)).toEqual(["a1:b1"]);
    expect(after.markers![0]!.point).toEqual([2, 1, 1]);
  });
});

describe("the numbers and the copy text", () => {
  const doc = docOf([{ id: "b1", name: "Halter" }, { id: "b2", name: "Netz" }], [entryOf({ showInertia: true })]);
  const view = viewOf([box("b1", [0, 0, 0], [2, 3, 5]), { ...box("b2", [5, 0, 0], [1, 1, 1]), kind: "mesh", mass: undefined }]);
  const entry = doc.analyses![0] as Entry;
  const format: MassFormat = { ...de, settings: doc.settings };
  const facts = build(doc, view).statuses.get("a1")!.facts as ReturnType<typeof massFacts>;

  it("lists the total, the inertia and the principal moments with their axes, and names what is not counted", () => {
    const sections = reportSections(format, entry, facts);
    expect(sections.map((s) => s.heading)).toEqual(["Halter", "Trägheit um den Volumenschwerpunkt, Dichte 1", "Hauptträgheitsmomente", "Ohne Massedaten, nicht mitgerechnet"]);
    expect(sections[0]!.rows.map((r) => [r.label, r.value, r.unit])).toEqual([["X", "1", "mm"], ["Y", "1,5", "mm"], ["Z", "2,5", "mm"], ["Volumen", "30", "mm³"], ["Masse", "–", ""]]);
    // A box 2 x 3 x 5: Ixx = 30 (9 + 25) / 12 = 85, Izz = 30 (4 + 9) / 12 = 32.5.
    expect(sections[1]!.rows.find((r) => r.label === "Ixx")).toMatchObject({ value: "85", unit: "mm⁵" });
    expect(sections[1]!.rows.find((r) => r.label === "Izz")).toMatchObject({ value: "32,5" });
    expect(sections[2]!.rows.map((r) => [r.label, r.value, r.note])).toEqual([
      ["I1", "32,5", "Achse 0 · 0 · 1"],
      ["I2", "72,5", "Achse 0 · 1 · 0"],
      ["I3", "85", "Achse −1 · 0 · 0"],
    ]);
  });

  it("is a tab-separated text with the document's decimal comma, one line per value", () => {
    const text = reportText(format, entry.name, reportSections(format, entry, facts));
    const lines = text.split("\n");
    expect(lines[0]).toBe("Volumenschwerpunkt (gleiche Dichte für alle Körper): Schwerpunkt 1");
    expect(lines).toContain("Y\t1,5\tmm");
    expect(lines).toContain("Volumen\t30\tmm³");
    expect(lines).toContain("I3\t85\tmm⁵\tAchse\t-1\t0\t0");
    expect(lines).toContain("Netz\tNetzkörper ohne geschlossene Oberfläche");
    expect(lines.every((l) => !l.endsWith("\t"))).toBe(true);
    // In English the same numbers have a point.
    const english = reportText({ ...en, settings: doc.settings }, entry.name, reportSections({ ...en, settings: doc.settings }, entry, facts));
    expect(english.split("\n")).toContain("Y\t1.5\tmm");
  });

  it("has the inertia only on request", () => {
    const quiet = { ...entry, showInertia: false };
    const f = massFacts({ doc, view }, quiet);
    expect(f.principal).toBeNull();
    expect(reportSections(format, quiet, f).map((s) => s.heading)).toEqual(["Halter", "Ohne Massedaten, nicht mitgerechnet"]);
  });

  it("says when moments are equal and the axes are not unique", () => {
    const cube = docOf([{ id: "b1", name: "Würfel" }], [entryOf({ showInertia: true })]);
    const f = build(cube, viewOf([box("b1", [0, 0, 0], [2, 2, 2])])).statuses.get("a1")!.facts as ReturnType<typeof massFacts>;
    expect(f.principal!.symmetry).toBe("all");
    const sections = reportSections({ ...de, settings: cube.settings }, cube.analyses![0] as Entry, f);
    expect(sections.at(-1)!.remark).toBe("Alle drei Momente sind gleich: Jede Achse ist eine Hauptachse.");
  });

  it("writes the numbers in the unit of the document: inches for lengths, their cube and fifth power for volume and moments", () => {
    const inch = docOf([{ id: "b1", name: "Würfel" }], [entryOf({ showInertia: true })], "in");
    const f = build(inch, viewOf([box("b1", [0, 0, 0], [25.4, 25.4, 25.4])]), en).statuses.get("a1")!.facts as ReturnType<typeof massFacts>;
    const sections = reportSections({ ...en, settings: inch.settings }, inch.analyses![0] as Entry, f);
    expect(sections[0]!.rows.map((r) => [r.value, r.unit])).toEqual([["0.5", "in"], ["0.5", "in"], ["0.5", "in"], ["1", "in³"], ["–", ""]]);
    // A cube of 1 in has the moment 1 * (1 + 1) / 12 in⁵.
    expect(sections[1]!.rows[0]).toMatchObject({ label: "Ixx", value: "0.1667", unit: "in⁵" });
    expect(unitsOf(inch.settings)).toEqual({ length: "in", volume: "in³", moment: "in⁵" });
  });
});

describe("the numbers at their limits", () => {
  // A box whose products of inertia are the rounding error of their sums, as the kernel gives them.
  const noisy = { xx: 1.6e7, yy: 1.7e7, zz: 2.1e7, xy: -1.59872e-12, xz: 2.2e-9, yz: 0 };
  const factsWith = (inertia: typeof noisy): MassFacts => {
    const part = { volume: 24000, centre: { x: 1.2e-15, y: -3e-16, z: 10 }, inertia, density: 1 };
    const total = combineMass([part])!;
    return { mode: "volume", total: { ...total, inertia }, physical: null, principal: null, bodies: [{ id: "b1", bodyId: "b1", name: "Box", part, grams: null }], mass: { grams: null, withoutMaterial: ["b1"], withoutVolume: [], weighed: 0 }, withoutMaterial: ["Box"], skipped: [] };
  };
  const settings = docOf([{ id: "b1", name: "Box" }], []).settings;
  const entry = entryOf({ showInertia: true });

  it("write the error of the computation as 0, on the screen and in the copy", () => {
    const f: MassFormat = { ...en, settings };
    const sections = reportSections(f, entry, factsWith(noisy));
    expect(sections[0]!.rows.map((r) => r.value)).toEqual(["0", "0", "10", "24000", "–"]);
    expect(sections[1]!.rows.map((r) => r.value)).toEqual(["16000000", "17000000", "21000000", "0", "0", "0"]);
    expect(reportText(f, "M", sections).split("\n")).toContain("Ixy\t0\tmm⁵");
  });

  it("keep a product of inertia that is small but real, with a true minus on the screen and a hyphen in the copy", () => {
    const f: MassFormat = { ...de, settings };
    const sections = reportSections(f, entry, factsWith({ ...noisy, xy: -0.5 }));
    expect(sections[1]!.rows[3]!.value).toBe("−0,5");
    expect(reportText(f, "M", sections).split("\n")).toContain("Ixy\t-0,5\tmm⁵");
  });

  it("copy more digits than they show", () => {
    const f: MassFormat = { ...en, settings };
    const facts = factsWith(noisy);
    const text = reportText(f, "M", reportSections(f, entry, { ...facts, total: { ...facts.total!, centre: { x: 100 / 3, y: 0, z: 0 } } }));
    expect(text.split("\n")).toContain("X\t33.33333333\tmm");
  });
});

describe("with materials: the centre of mass", () => {
  // Two cubes of 2 mm, one of steel (7.85 g/cm³) and one of PLA (1.24 g/cm³), 10 mm apart along X.
  const withMaterials = (materials: { b1?: string; b2?: string }, over: Partial<Entry> = {}, unit?: "kg" | "lb"): HalfCubeDocument => {
    const base = docOf([{ id: "b1", name: "Stahl" }, { id: "b2", name: "Stift" }], [entryOf({ showInertia: true, ...over })]);
    const comp = base.components[0]!;
    return {
      ...base,
      settings: { ...base.settings, ...(unit ? { massUnit: unit } : {}) },
      materials: [
        { id: "x1", name: "Stahl", density: 7.85, source: "custom" },
        { id: "x2", name: "PLA", density: 1.24, source: "custom" },
      ],
      components: [{ ...comp, bodies: comp.bodies.map((b) => ({ ...b, ...(materials[b.id as "b1" | "b2"] !== undefined ? { material: materials[b.id as "b1" | "b2"]! } : {}) })) }],
    };
  };
  const view = viewOf([box("b1", [0, 0, 0], [2, 2, 2]), box("b2", [10, 0, 0], [2, 2, 2])]);
  const factsOf = (doc: HalfCubeDocument) => build(doc, view).statuses.get("a1")!.facts as MassFacts;
  const sectionsOf = (doc: HalfCubeDocument, locale = de) => reportSections({ ...locale, settings: doc.settings }, doc.analyses![0] as Entry, factsOf(doc));

  // The masses in grams (8 mm³ each) and the centre along X, worked out by hand.
  const steel = 8 * 7.85e-3;
  const pla = 8 * 1.24e-3;
  const centreX = (steel * 1 + pla * 11) / (steel + pla);

  it("weighs every body with its own material: the centre of mass, the mass in grams, the inertia about the centre in g·mm²", () => {
    const doc = withMaterials({ b1: "x1", b2: "x2" });
    const f = factsOf(doc);
    expect(f.mode).toBe("mass");
    expect(f.withoutMaterial).toEqual([]);
    expect(f.physical!.grams).toBeCloseTo(steel + pla, 12);
    expect(f.physical!.centre.x).toBeCloseTo(centreX, 12);
    // About the common centre along Z (axis through the centre, the offset is along X): each cube 8 * (4 + 4) / 12 * density plus mass * offset².
    const izz = (8 * (4 + 4)) / 12 * (7.85e-3 + 1.24e-3) + steel * (1 - centreX) ** 2 + pla * (11 - centreX) ** 2;
    expect(f.physical!.inertia.zz).toBeCloseTo(izz, 10);
    const sections = sectionsOf(doc);
    expect(sections[0]!.rows.map((r) => [r.label, r.unit])).toEqual([["X", "mm"], ["Y", "mm"], ["Z", "mm"], ["Volumen", "mm³"], ["Masse", "g"]]);
    expect(sections[0]!.rows[0]!.value).toBe(centreX.toFixed(3).replace(/0+$/, "").replace(".", ","));
    expect(sections[0]!.remark).toBe("");
    const inertia = sections.find((s) => s.heading.startsWith("Trägheit"))!;
    expect(inertia.heading).toBe("Trägheit um den Massenschwerpunkt in g·mm²");
    expect(inertia.rows.find((r) => r.label === "Izz")).toMatchObject({ unit: "g·mm²" });
    expect(Number(inertia.rows.find((r) => r.label === "Izz")!.value.replace(",", "."))).toBeCloseTo(izz, 4);
  });

  it("marks the centre of mass and titles it so, and the card shows the mass", () => {
    const doc = withMaterials({ b1: "x1", b2: "x2" });
    const markers = build(doc, view).content.markers!;
    const total = markers.at(-1)!;
    expect(total.point[0]).toBeCloseTo(centreX, 12);
    expect(total.text[0]).toBe("Massenschwerpunkt gesamt · 2 Körper");
    expect(total.text.at(-1)).toBe("Masse 0,0727 g");
    expect(markers.slice(0, 2).map((m) => m.point[0])).toEqual([1, 11]);
    const single = build(withMaterials({ b1: "x1" }, { target: { kind: "bodies", bodies: ["b1"] } }), view).content.markers!;
    expect(single).toHaveLength(1);
    expect(single[0]!.text).toEqual(["Massenschwerpunkt · Stahl", "X 1 · Y 1 · Z 1 mm", "Volumen 8 mm³", "Masse 0,0628 g"]);
    expect(build(withMaterials({ b1: "x1", b2: "x2" }), view, en).content.markers!.at(-1)!.text[0]).toBe("Centre of mass, all · 2 bodies");
  });

  it("shows the inertia in the unit that belongs to the mass unit: kg·m² and lb·in²", () => {
    const g = factsOf(withMaterials({ b1: "x1", b2: "x2" })).physical!.inertia.zz;
    const kg = sectionsOf(withMaterials({ b1: "x1", b2: "x2" }, {}, "kg"), en);
    expect(kg[0]!.rows.at(-1)).toMatchObject({ label: "Mass", unit: "kg" });
    const inertiaKg = kg.find((s) => s.heading.startsWith("Inertia"))!;
    expect(inertiaKg.heading).toBe("Inertia about the centre of mass in kg·m²");
    const izzKg = inertiaKg.rows.find((r) => r.label === "Izz")!;
    expect(izzKg.unit).toBe("kg·m²");
    // 1 g·mm² = 1e-9 kg·m²
    expect(Number(izzKg.value.replace("−", "-"))).toBeCloseTo(g * 1e-9, 12);
    const lb = sectionsOf(withMaterials({ b1: "x1", b2: "x2" }, {}, "lb"), en);
    const izzLb = lb.find((s) => s.heading.startsWith("Inertia"))!.rows.find((r) => r.label === "Izz")!;
    expect(izzLb.unit).toBe("lb·in²");
    expect(Number(izzLb.value)).toBeCloseTo(g / 453.59237 / 25.4 ** 2, 7);
    // The principal moments are in the same unit, and the copy says so.
    const principal = lb.find((s) => s.heading === "Principal moments of inertia")!;
    expect(principal.rows.every((r) => r.unit === "lb·in²")).toBe(true);
    const copy = reportText({ ...en, settings: withMaterials({ b1: "x1" }, {}, "lb").settings }, "Entry", lb, "mass").split("\n");
    expect(copy[0]).toBe("Centre of mass (with the material of each body): Entry");
    expect(copy.some((l) => l.startsWith("Izz\t") && l.endsWith("\tlb·in²"))).toBe(true);
  });

  it("stays the centre of volume while any body has no material, says so, and names the bodies without one", () => {
    const doc = withMaterials({ b1: "x1" });
    const f = factsOf(doc);
    expect(f.mode).toBe("volume");
    expect(f.physical).toBeNull();
    expect(f.withoutMaterial).toEqual(["Stift"]);
    // The centre of the volume: the middle of the two equal cubes, whatever the steel weighs.
    expect(f.total!.centre.x).toBeCloseTo(6, 12);
    const markers = build(doc, view).content.markers!;
    expect(markers.at(-1)!.point[0]).toBeCloseTo(6, 12);
    expect(markers.at(-1)!.text).toEqual(["Volumenschwerpunkt gesamt · 2 Körper", "X 6 · Y 1 · Z 1 mm", "Volumen 16 mm³"]);
    const sections = sectionsOf(doc);
    expect(sections[0]!.remark).toBe("Volumenschwerpunkt, weil ohne Material: Stift");
    expect(sections[0]!.rows.at(-1)).toMatchObject({ label: "Masse", value: "–" });
    const inertia = sections.find((s) => s.heading.startsWith("Trägheit"))!;
    expect(inertia.heading).toBe("Trägheit um den Volumenschwerpunkt, Dichte 1");
    expect(inertia.rows[0]!.unit).toBe("mm⁵");
    expect(reportText({ ...de, settings: doc.settings }, "E", sections)).toContain("Volumenschwerpunkt (gleiche Dichte");
    // Without any material it says that, not a list of every body.
    expect(sectionsOf(withMaterials({}))[0]!.remark).toBe("Volumenschwerpunkt, weil kein Körper ein Material hat");
  });

  it("goes over to the centre of mass the moment the last body gets its material, and back when one loses it", () => {
    const memo = new BuildMemo();
    const partly = withMaterials({ b1: "x1" });
    expect(build(partly, view, de, memo).content.markers!.at(-1)!.text[0]).toBe("Volumenschwerpunkt gesamt · 2 Körper");
    const all = withMaterials({ b1: "x1", b2: "x2" });
    const a = build(all, view, de, memo).content;
    expect(a.markers!.at(-1)!.text[0]).toBe("Massenschwerpunkt gesamt · 2 Körper");
    expect(build(partly, view, de, memo).content.markers!.at(-1)!.text[0]).toBe("Volumenschwerpunkt gesamt · 2 Körper");
    // A new density moves the point.
    const heavier = { ...all, materials: all.materials!.map((m) => (m.id === "x2" ? { ...m, density: 7.85 } : m)) };
    expect(build(heavier, view, de, memo).content.markers!.at(-1)!.point[0]).toBeCloseTo(6, 12);
  });

  it("does not wait for a body that cannot be weighed anyway: it is named as without mass data, the others give the centre of mass", () => {
    const doc = withMaterials({ b1: "x1", b2: "x2" });
    const mesh = { ...box("b2", [10, 0, 0], [2, 2, 2]), kind: "mesh", mass: undefined };
    const f = build(doc, viewOf([box("b1", [0, 0, 0], [2, 2, 2]), mesh])).statuses.get("a1")!.facts as MassFacts;
    expect(f.mode).toBe("mass");
    expect(f.skipped.map((s) => s.id)).toEqual(["b2"]);
    expect(f.physical!.centre.x).toBe(1);
  });
});
