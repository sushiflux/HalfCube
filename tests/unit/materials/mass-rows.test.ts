// The mass lines of the checking tools: the result of "Messen" for a whole body and the numbers of the centre-of-mass entry. A body with a material shows its
// mass in the unit of the document; a body without one shows a dash and says why; a tool that is not given a way to weigh shows no mass row at all.
import { describe, expect, it } from "vitest";
import { BuildMemo } from "../../../app/src/analyses/content.ts";
import { massFacts } from "../../../app/src/analyses/centerOfMass/content.ts";
import { reportSections, reportText } from "../../../app/src/analyses/centerOfMass/report.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, makeState, type Translate } from "../../../app/src/i18n/core.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { bodyMassGrams } from "../../../app/src/materials/physical.ts";
import { AnalysisStore, buildAnalysisContent } from "../../../app/src/screens/main/analysis-content.ts";
import { viewOf, type MeasureFormat } from "../../../app/src/steps/measure/format.ts";
import { resolvePick, type MeasureWorld } from "../../../app/src/steps/measure/pick.ts";
import type { MeasureState } from "../../../app/src/steps/measure/session.ts";

const material = (id: string, density: number): PhysicalMaterial => ({ id, name: `Stoff ${id}`, density, source: "custom" });

function documentWith(withMaterials: boolean, over: Partial<HalfCubeDocument["settings"]> = {}): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-rows" });
  return {
    ...base,
    settings: { ...base.settings, ...over },
    components: [
      {
        id: "root",
        name: "Teil",
        bodies: [
          { id: "b1", name: "Halter", createdBy: "f2", visible: true, ...(withMaterials ? { material: "x1" } : {}) },
          { id: "b2", name: "Bolzen", createdBy: "f3", visible: true, ...(withMaterials ? { material: "x2" } : {}) },
        ],
      },
    ],
    timeline: [],
    ...(withMaterials ? { materials: [material("x1", 7.85), material("x2", 1.24)] } : {}),
  };
}

describe("Messen: a whole body", () => {
  const world: MeasureWorld = { bodies: [{ id: "b1", meshKey: "k1", preview: false, faces: [], edges: [], vertices: [] }], steps: [], sketches: [] };
  const resolved = resolvePick({ ref: { kind: "body", bodyId: "b1" }, whole: true }, world);
  if (!resolved.ok) throw new Error(resolved.reason);
  const state: MeasureState = {
    active: true,
    phase: "second",
    subjects: [resolved.subject],
    result: { kind: "ready", answer: { type: "measureResult", replyTo: 1, revision: 1, timeMs: 1, a: { kind: "body", volume: 10000, area: 2200 } } },
    notice: null,
  };
  const format = (doc: HalfCubeDocument, language: "de" | "en"): MeasureFormat => ({
    t: makeState(language).t,
    decimalComma: language === "de",
    settings: doc.settings,
    names: { body: (id) => id, step: (id) => id },
    massOf: (id, volume) => bodyMassGrams(doc, id, volume),
  });

  it("shows the mass after the volume, in the unit of the document", () => {
    const doc = documentWith(true);
    const view = viewOf(format(doc, "de"), state);
    expect(view.rows.map((r) => [r.id, r.label, r.value])).toEqual([["volume", "Volumen", "10000 mm³"], ["mass", "Masse", "78,5 g"], ["area", "Oberfläche", "2200 mm²"]]);
    expect(view.rows[1]!.cells).toEqual([{ axis: "", value: "78,5", unit: "g" }]);
    const kg = viewOf(format(documentWith(true, { massUnit: "kg" }), "en"), state);
    expect(kg.rows.find((r) => r.id === "mass")).toMatchObject({ label: "Mass", value: "0.0785 kg" });
    const lb = viewOf(format(documentWith(true, { massUnit: "lb" }), "en"), state);
    expect(lb.rows.find((r) => r.id === "mass")!.value).toBe("0.173 lb");
  });

  it("shows a dash and the reason when the body has no material", () => {
    const doc = documentWith(false);
    const view = viewOf(format(doc, "de"), state);
    expect(view.rows.find((r) => r.id === "mass")).toMatchObject({ value: "–", cells: [{ axis: "", value: "–", unit: "" }] });
    expect(view.notes).toContain("Kein Material zugewiesen");
    expect(viewOf(format(doc, "en"), state).notes).toContain("No material assigned");
  });

  it("shows no mass row at all when the tool is not given a way to weigh", () => {
    const doc = documentWith(true);
    const { massOf: _unused, ...plain } = format(doc, "de");
    expect(viewOf(plain, state).rows.map((r) => r.id)).toEqual(["volume", "area"]);
  });
});

describe("Schwerpunkt: the mass rows", () => {
  const tIn = (language: "de" | "en"): Translate => (key, params) => formatMessage(lookup(catalogues[language], key), params);
  const de = { t: tIn("de"), decimalComma: true };
  type Entry = AnalysisOf<"centerOfMass">;
  const entry: Entry = { id: "a1", kind: "centerOfMass", name: "Schwerpunkt 1", visible: true, target: { kind: "allBodies" }, showValues: true, showInertia: false, showEach: true };
  const box = (id: string, x: number) => ({
    id,
    featureId: "x",
    meshKey: `k-${id}`,
    preview: false,
    volume: 1000,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [],
    edges: [],
    mesh: {},
    mass: { center: { x, y: 0, z: 0 }, inertia: { xx: 1, yy: 1, zz: 1, xy: 0, xz: 0, yz: 0 } },
  });
  const view = { revision: 3, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies: [box("b1", 0), box("b2", 20)] } as unknown as ModelView;
  const sectionsOf = (doc: HalfCubeDocument) => {
    const withEntry = { ...doc, analyses: [entry] };
    const facts = massFacts({ doc: withEntry, view }, entry);
    return { facts, sections: reportSections({ ...de, settings: withEntry.settings }, entry, facts) };
  };

  it("adds the mass of all together and of each body when every body has a material", () => {
    const { facts, sections } = sectionsOf(documentWith(true));
    expect(facts.mass.grams).toBeCloseTo(7.85 + 1.24, 12);
    expect(sections.map((s) => s.heading).slice(1)).toEqual(["Halter", "Bolzen"]);
    expect(sections[0]!.rows.at(-1)).toMatchObject({ label: "Masse", value: "9,09", unit: "g" });
    expect(sections[1]!.rows.at(-1)).toMatchObject({ label: "Masse", value: "7,85", unit: "g" });
    expect(sections[2]!.rows.at(-1)).toMatchObject({ label: "Masse", value: "1,24", unit: "g" });
    expect(sections[0]!.remark).toBe("");
    // Every body has a density, so the centre is the centre of mass: (7.85 * 0 + 1.24 * 20) / 9.09 = 2.728, not the middle of the two volumes (10).
    expect(sections[0]!.rows[0]).toMatchObject({ label: "X", value: "2,728" });
  });

  it("has no mass for the sum and says why when a body has none, but still the mass of the others", () => {
    const doc = documentWith(true);
    const half: HalfCubeDocument = { ...doc, components: [{ ...doc.components[0]!, bodies: [doc.components[0]!.bodies[0]!, { ...doc.components[0]!.bodies[1]!, material: undefined }] }] };
    const { facts, sections } = sectionsOf(half);
    expect(facts.mass.grams).toBeNull();
    expect(sections[0]!.rows.at(-1)).toMatchObject({ label: "Masse", value: "–", unit: "" });
    // A body without a material has no density to weigh the centre with: the entry falls back to the centre of volume and names that body.
    expect(sections[0]!.remark).toBe("Volumenschwerpunkt, weil ohne Material: Bolzen");
    expect(sections[1]!.rows.at(-1)).toMatchObject({ value: "7,85", unit: "g" });
    expect(sections[2]!.rows.at(-1)).toMatchObject({ value: "–" });
  });

  it("says that no material is assigned when none of the bodies has one, and copies the dash", () => {
    const { sections } = sectionsOf(documentWith(false));
    expect(sections[0]!.remark).toBe("Volumenschwerpunkt, weil kein Körper ein Material hat");
    const text = reportText({ ...de, settings: documentWith(false).settings }, "M", sections);
    expect(text.split("\n")).toContain("Masse\t–");
  });

  it("follows a change of material when the entry is built again", () => {
    const memo = new BuildMemo();
    const build = (doc: HalfCubeDocument) => buildAnalysisContent({ ...doc, analyses: [entry] }, view, new AnalysisStore(), { shaded: true, locale: de }, memo).statuses.get("a1")!.facts as ReturnType<typeof massFacts>;
    expect(build(documentWith(true)).mass.grams).toBeCloseTo(9.09, 12);
    expect(build(documentWith(false)).mass.grams).toBeNull();
    expect(build(documentWith(true)).mass.grams).toBeCloseTo(9.09, 12);
  });
});
