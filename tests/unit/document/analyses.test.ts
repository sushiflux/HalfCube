// Analysis entries of the document (zebra, curvature map, curvature comb): the field and its rules, the defaults, every edit as one
// undo step, how targets resolve, the rule "per body one colouring entry at a time", the cleanup when something an entry points at
// goes, and the round trip through the file text. The engine side is covered by the engine tests.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import {
  COMB_DEFAULTS,
  CURVATURE_MAP_DEFAULTS,
  ZEBRA_DEFAULTS,
  createAnalysis,
  defaultSettings,
  deleteAnalysis,
  renameAnalysis,
  setAnalysisTarget,
  setAnalysisVisible,
  updateAnalysisSettings,
} from "../../../app/src/document/analyses.ts";
import type { NewAnalysis } from "../../../app/src/document/analyses.ts";
import { MAX_ANALYSES, MAX_ANALYSIS_NAME_LENGTH, analysesOf, analysisProblems, nextAnalysisName } from "../../../app/src/document/analysis-rules.ts";
import {
  drawnCurvesOf,
  entriesToHideWhenShowing,
  pruneAnalyses,
  resolveCombTarget,
  resolveSurfaceTarget,
  targetGaps,
} from "../../../app/src/document/analysis-targets.ts";
import { DOCUMENT_FORMAT_PLAIN } from "../../../app/src/document/types.ts";
import type { Analysis, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { assertValidDocument, canonicalDocument, documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";

/** Two components: root with b1 (visible) and b2 (hidden), c2 with b3; one sketch f1 with two lines, a circle and a construction line. */
function fixture(): HalfCubeDocument {
  const sketch: SketchFeature = {
    id: "f1",
    type: "sketch",
    name: "Sketch 1",
    component: "root",
    visible: true,
    plane: { kind: "originPlane", plane: "xy" },
    sketch: {
      points: [
        { id: "p1", x: 0, y: 0 },
        { id: "p2", x: 10, y: 0 },
        { id: "p3", x: 20, y: 5 },
      ],
      lines: [
        { id: "l1", p1: "p1", p2: "p2", construction: false },
        { id: "l2", p1: "p2", p2: "p3", construction: true },
        { id: "l3", p1: "p1", p2: "p3", construction: false },
      ],
      circles: [{ id: "c1", center: "p3", radius: 2, construction: false }],
      constraints: [],
    },
  };
  const base = createEmptyDocument({ rootName: "Root", documentId: "doc-analyses" });
  return {
    ...base,
    nextId: 10,
    components: [
      {
        id: "root",
        name: "Root",
        bodies: [
          { id: "b1", name: "Body 1", createdBy: "f2", visible: true },
          { id: "b2", name: "Body 2", createdBy: "f3", visible: false },
        ],
      },
      { id: "c2", name: "Part", bodies: [{ id: "b3", name: "Body 3", createdBy: "f4", visible: true }] },
    ],
    timeline: [sketch],
  };
}

const newStore = (doc: HalfCubeDocument = fixture()): DocumentStore => new DocumentStore(doc);
const zebra = (over: Partial<Extract<NewAnalysis, { kind: "zebra" }>> = {}): NewAnalysis => ({ kind: "zebra", name: "Zebra 1", target: { kind: "component", component: "root" }, ...over });
const map = (over: Partial<Extract<NewAnalysis, { kind: "curvatureMap" }>> = {}): NewAnalysis => ({ kind: "curvatureMap", name: "Map 1", target: { kind: "component", component: "root" }, ...over });
const comb = (over: Partial<Extract<NewAnalysis, { kind: "curvatureComb" }>> = {}): NewAnalysis => ({ kind: "curvatureComb", name: "Comb 1", target: { kind: "sketch", sketch: "f1" }, ...over });

function made(store: DocumentStore, input: NewAnalysis): Analysis {
  const r = createAnalysis(store, input);
  if (!r.ok) throw new Error(`create refused: ${JSON.stringify(r)}`);
  return r.analysis;
}
const stored = (store: DocumentStore, id: string): Analysis => {
  const a = analysesOf(store.getSnapshot()).find((x) => x.id === id);
  if (!a) throw new Error(`no entry ${id}`);
  return a;
};

describe("the analyses field", () => {
  it("is optional: a document without it is valid, has no entries and has the current format (analyses brought no new version)", () => {
    const doc = fixture();
    expect(documentProblems(doc)).toEqual([]);
    expect(analysesOf(doc)).toEqual([]);
    expect(doc.format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect(DOCUMENT_FORMAT_PLAIN).toBe(4);
  });

  it("round-trips through the file text with a fixed key order and no change of the format", () => {
    const store = newStore();
    made(store, zebra());
    made(store, map({ visible: false, target: { kind: "faces", faces: [{ body: "b1", face: "f2:side:l1" }] } }));
    made(store, comb({ target: { kind: "edges", edges: [{ body: "b3", edge: "f4:start:c1" }] } }));
    const doc = store.getSnapshot();
    const text = serializeDocument(doc);
    const back = JSON.parse(text) as HalfCubeDocument;
    expect(back.format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect(documentProblems(back)).toEqual([]);
    expect(serializeDocument(back)).toBe(text);
    expect(back.analyses).toEqual(canonicalDocument(doc).analyses);
    expect(Object.keys(back.analyses![0]!).slice(0, 4)).toEqual(["id", "kind", "name", "visible"]);
  });

  it("refuses an empty name, a duplicate id, a wrong id shape and too many entries", () => {
    const store = newStore();
    const a = made(store, zebra());
    const doc = store.getSnapshot();
    expect(analysisProblems({ ...doc, analyses: [{ ...a, name: "  " }] }).join(" ")).toContain("name must not be empty");
    expect(analysisProblems({ ...doc, analyses: [a, a] }).join(" ")).toContain("is also the id");
    expect(analysisProblems({ ...doc, analyses: [{ ...a, id: "x5" }] }).join(" ")).toContain("not an analysis id");
    const many = Array.from({ length: MAX_ANALYSES + 1 }, (_, i) => ({ ...a, id: `a${i + 20}` }));
    expect(analysisProblems({ ...doc, analyses: many }).join(" ")).toContain(`at most ${MAX_ANALYSES}`);
  });

  it("refuses a manual range that spans nothing, in either mode, and empty target lists", () => {
    const doc = fixture();
    const m = { id: "a1", kind: "curvatureMap", name: "M", visible: true, target: { kind: "allBodies" }, curvature: "mean", accuracy: "fine", showEdges: true } as const;
    const bad = (range: { mode: "auto" | "manual"; min: number; max: number }) => documentProblems({ ...doc, analyses: [{ ...m, range }] });
    expect(bad({ mode: "manual", min: 0.1, max: 0.1 }).join(" ")).toContain("range.min");
    expect(bad({ mode: "manual", min: 0.2, max: 0.1 }).join(" ")).toContain("range.min");
    expect(bad({ mode: "auto", min: 0.2, max: 0.1 }).join(" ")).toContain("range.min");
    expect(bad({ mode: "manual", min: -1, max: 1 })).toEqual([]);
    const withTarget = (target: unknown) => documentProblems({ ...doc, analyses: [{ ...m, target, range: { mode: "auto", min: -1, max: 1 } }] });
    expect(withTarget({ kind: "faces", faces: [] }).join(" ")).toContain("at least one face");
    const c = { id: "a2", kind: "curvatureComb", name: "C", visible: true, teeth: 10, lengthScale: 1, envelope: true, side: "outside" } as const;
    const combWith = (target: unknown) => documentProblems({ ...doc, analyses: [{ ...c, target }] });
    expect(combWith({ kind: "edges", edges: [] }).join(" ")).toContain("at least one edge");
    expect(combWith({ kind: "sketchCurves", sketch: "f1", curves: [] }).join(" ")).toContain("at least one curve");
  });

  it("refuses values outside the schema limits and a target of the wrong family", () => {
    const doc = fixture();
    const z = { id: "a1", kind: "zebra", name: "Z", visible: true, target: { kind: "allBodies" }, ...ZEBRA_DEFAULTS } as const;
    expect(documentProblems({ ...doc, analyses: [{ ...z, spacing: 5 }] }).join(" ")).toContain("spacing");
    expect(documentProblems({ ...doc, analyses: [{ ...z, spacing: 29 }] }).join(" ")).toContain("spacing");
    expect(documentProblems({ ...doc, analyses: [{ ...z, target: { kind: "sketch", sketch: "f1" } }] }).length).toBeGreaterThan(0);
    const c = { id: "a2", kind: "curvatureComb", name: "C", visible: true, target: { kind: "sketch", sketch: "f1" }, ...COMB_DEFAULTS } as const;
    expect(documentProblems({ ...doc, analyses: [{ ...c, teeth: 1 }] }).join(" ")).toContain("teeth");
    expect(documentProblems({ ...doc, analyses: [{ ...c, teeth: 10.5 }] }).join(" ")).toContain("teeth");
  });

  it("reports structural dangling references clearly and leaves face names and curve ids alone", () => {
    const doc = fixture();
    const z = { id: "a1", kind: "zebra", name: "Z", visible: true, ...ZEBRA_DEFAULTS } as const;
    const problems = (target: unknown) => documentProblems({ ...doc, analyses: [{ ...z, target }] });
    expect(problems({ kind: "component", component: "gone" })[0]).toContain('component "gone"');
    expect(problems({ kind: "faces", faces: [{ body: "b9", face: "f2:side:l1" }] })[0]).toContain('body "b9"');
    expect(problems({ kind: "faces", faces: [{ body: "b1", face: "f2:no-such-face" }] })).toEqual([]);
    const c = { id: "a2", kind: "curvatureComb", name: "C", visible: true, ...COMB_DEFAULTS } as const;
    const combProblems = (target: unknown) => documentProblems({ ...doc, analyses: [{ ...c, target }] });
    expect(combProblems({ kind: "sketch", sketch: "f9" })[0]).toContain('sketch step "f9"');
    expect(combProblems({ kind: "edges", edges: [{ body: "b9", edge: "e" }] })[0]).toContain('body "b9"');
    expect(combProblems({ kind: "sketchCurves", sketch: "f1", curves: ["l1", "l99"] })).toEqual([]);
  });
});

describe("defaults", () => {
  it("are the owner-facing start values of each kind", () => {
    expect(ZEBRA_DEFAULTS).toEqual({ direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine", showEdges: true });
    expect(CURVATURE_MAP_DEFAULTS).toEqual({ curvature: "mean", range: { mode: "auto", min: -0.1, max: 0.1 }, accuracy: "fine", showEdges: true });
    expect(COMB_DEFAULTS).toEqual({ teeth: 100, lengthScale: 20, envelope: true, side: "outside" });
  });

  it("are copied into an entry, so editing an entry never touches the constants", () => {
    const store = newStore();
    const m = made(store, map());
    expect(m).toMatchObject({ curvature: "mean", range: { mode: "auto", min: -0.1, max: 0.1 } });
    const copy = defaultSettings("curvatureMap");
    expect(copy.range).not.toBe(CURVATURE_MAP_DEFAULTS.range);
    updateAnalysisSettings(store, m.id, { range: { mode: "manual", min: -2, max: 2 } });
    expect(CURVATURE_MAP_DEFAULTS.range).toEqual({ mode: "auto", min: -0.1, max: 0.1 });
  });
});

describe("creating entries", () => {
  it("takes the next id from the document counter (letter a), appends in order and is one undo step", () => {
    const store = newStore();
    const first = made(store, zebra());
    const second = made(store, comb());
    expect(first.id).toBe("a10");
    expect(second.id).toBe("a11");
    expect(analysesOf(store.getSnapshot()).map((a) => a.id)).toEqual(["a10", "a11"]);
    expect(store.getSnapshot().nextId).toBe(12);
    expect(first).toMatchObject({ kind: "zebra", name: "Zebra 1", visible: true, ...ZEBRA_DEFAULTS });
    expect(second).toMatchObject({ kind: "curvatureComb", visible: true, ...COMB_DEFAULTS });
    store.undo();
    expect(analysesOf(store.getSnapshot()).map((a) => a.id)).toEqual(["a10"]);
    store.undo();
    expect(store.getSnapshot().analyses).toBeUndefined();
    // The counter never goes back: an id that was handed out is not handed out again.
    expect(made(store, zebra()).id).toBe("a12");
  });

  it("applies the given settings over the defaults and trims the name", () => {
    const store = newStore();
    const a = made(store, zebra({ name: "  Zebra 7  ", settings: { spacing: 20, direction: "diagonal" }, visible: false }));
    expect(a).toMatchObject({ name: "Zebra 7", spacing: 20, direction: "diagonal", fixedTo: "environment", visible: false });
  });

  it("refuses with a reason and commits nothing (and uses up no id)", () => {
    const store = newStore();
    const before = store.getSnapshot();
    const refused = (input: NewAnalysis) => {
      const r = createAnalysis(store, input);
      expect(store.getSnapshot()).toBe(before);
      expect(store.canUndo).toBe(false);
      return r;
    };
    expect(refused(zebra({ name: "   " }))).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(refused(zebra({ name: "x".repeat(MAX_ANALYSIS_NAME_LENGTH + 1) }))).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(refused(zebra({ target: { kind: "component", component: "nope" } }))).toMatchObject({ ok: false, reason: "invalid_target" });
    expect(refused(zebra({ target: { kind: "faces", faces: [] } }))).toMatchObject({ ok: false, reason: "invalid_target" });
    expect(refused(comb({ target: { kind: "sketch", sketch: "f9" } }))).toMatchObject({ ok: false, reason: "invalid_target" });
    expect(refused(zebra({ settings: { spacing: 3 } }))).toMatchObject({ ok: false, reason: "invalid_settings" });
    expect(refused(map({ settings: { range: { mode: "manual", min: 1, max: 1 } } }))).toMatchObject({ ok: false, reason: "invalid_settings" });
    expect(refused(comb({ settings: { teeth: 5000 } }))).toMatchObject({ ok: false, reason: "invalid_settings" });
    expect(refused({ ...zebra(), settings: { teeth: 5 } as never })).toMatchObject({ ok: false, reason: "invalid_settings" });
    expect(store.nextIdValue).toBe(10);
  });

  it("refuses when the list is full", () => {
    const store = newStore();
    for (let i = 0; i < MAX_ANALYSES; i += 1) made(store, comb({ name: `C ${i}` }));
    expect(createAnalysis(store, comb())).toEqual({ ok: false, reason: "too_many", limit: MAX_ANALYSES });
  });
});

describe("editing entries", () => {
  it("renames (trimmed); the same name is no undo step; bad names are refused", () => {
    const store = newStore();
    const a = made(store, zebra());
    expect(renameAnalysis(store, a.id, "  Stripes  ")).toMatchObject({ ok: true, changed: true });
    expect(stored(store, a.id).name).toBe("Stripes");
    const undoDepth = store.changeCount;
    expect(renameAnalysis(store, a.id, "Stripes")).toMatchObject({ ok: true, changed: false });
    expect(store.changeCount).toBe(undoDepth);
    expect(renameAnalysis(store, a.id, " ")).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(renameAnalysis(store, "a99", "x")).toEqual({ ok: false, reason: "not_found", id: "a99" });
    store.undo();
    expect(stored(store, a.id).name).toBe("Zebra 1");
  });

  it("changes settings as one undo step, ignores values already stored and refuses wrong ones", () => {
    const store = newStore();
    const a = made(store, zebra());
    expect(updateAnalysisSettings(store, a.id, { spacing: 20, accuracy: "veryFine" })).toMatchObject({ ok: true, changed: true });
    expect(stored(store, a.id)).toMatchObject({ spacing: 20, accuracy: "veryFine", direction: "horizontal" });
    const n = store.changeCount;
    expect(updateAnalysisSettings(store, a.id, { spacing: 20 })).toMatchObject({ ok: true, changed: false });
    expect(store.changeCount).toBe(n);
    expect(updateAnalysisSettings(store, a.id, { spacing: 1 })).toMatchObject({ ok: false, reason: "invalid_settings" });
    expect(updateAnalysisSettings(store, a.id, { teeth: 50 })).toMatchObject({ ok: false, reason: "invalid_settings" });
    expect(stored(store, a.id)).toMatchObject({ spacing: 20 });
    store.undo();
    expect(stored(store, a.id)).toMatchObject({ spacing: 14, accuracy: "fine" });
  });

  it("keeps the manual range while the mode is auto and switches back to it", () => {
    const store = newStore();
    const m = made(store, map());
    updateAnalysisSettings(store, m.id, { range: { mode: "manual", min: -0.5, max: 0.25 } });
    updateAnalysisSettings(store, m.id, { range: { mode: "auto", min: -0.5, max: 0.25 } });
    expect(stored(store, m.id)).toMatchObject({ range: { mode: "auto", min: -0.5, max: 0.25 } });
    expect(updateAnalysisSettings(store, m.id, { range: { mode: "manual", min: 1, max: -1 } })).toMatchObject({ ok: false, reason: "invalid_settings" });
  });

  it("points an entry at another target of its own family and refuses the other family or a missing thing", () => {
    const store = newStore();
    const z = made(store, zebra());
    const c = made(store, comb());
    expect(setAnalysisTarget(store, z.id, { kind: "allBodies" })).toMatchObject({ ok: true, changed: true });
    expect(setAnalysisTarget(store, z.id, { kind: "allBodies" })).toMatchObject({ ok: true, changed: false });
    expect(setAnalysisTarget(store, z.id, { kind: "sketch", sketch: "f1" })).toMatchObject({ ok: false, reason: "invalid_target" });
    expect(setAnalysisTarget(store, z.id, { kind: "component", component: "nope" })).toMatchObject({ ok: false, reason: "invalid_target" });
    expect(setAnalysisTarget(store, c.id, { kind: "allBodies" })).toMatchObject({ ok: false, reason: "invalid_target" });
    expect(setAnalysisTarget(store, c.id, { kind: "sketchCurves", sketch: "f1", curves: ["l1", "c1"] })).toMatchObject({ ok: true, changed: true });
    expect(stored(store, z.id).target).toEqual({ kind: "allBodies" });
  });

  it("deletes an entry as one undo step and drops the field when the last one goes", () => {
    const store = newStore();
    const a = made(store, zebra());
    const b = made(store, comb());
    expect(deleteAnalysis(store, a.id)).toMatchObject({ ok: true });
    expect(analysesOf(store.getSnapshot()).map((x) => x.id)).toEqual([b.id]);
    expect(deleteAnalysis(store, b.id)).toMatchObject({ ok: true });
    expect("analyses" in store.getSnapshot()).toBe(false);
    expect(deleteAnalysis(store, b.id)).toEqual({ ok: false, reason: "not_found", id: b.id });
    store.undo();
    expect(analysesOf(store.getSnapshot()).map((x) => x.id)).toEqual([b.id]);
    expect(() => assertValidDocument(store.getSnapshot())).not.toThrow();
  });

  it("numbers new names per kind and skips names that are taken", () => {
    expect(nextAnalysisName([], "zebra", "Zebra")).toBe("Zebra 1");
    const store = newStore();
    made(store, zebra({ name: "Zebra 1" }));
    made(store, zebra({ name: "Zebra 2" }));
    made(store, comb({ name: "Comb 1" }));
    const list = analysesOf(store.getSnapshot());
    expect(nextAnalysisName(list, "zebra", "Zebra")).toBe("Zebra 3");
    expect(nextAnalysisName(list, "curvatureComb", "Comb")).toBe("Comb 2");
    expect(nextAnalysisName(list, "curvatureMap", "Map")).toBe("Map 1");
    deleteAnalysis(store, list[0]!.id);
    // One zebra is left, so the count says 2, which is taken: 3.
    expect(nextAnalysisName(analysesOf(store.getSnapshot()), "zebra", "Zebra")).toBe("Zebra 3");
  });
});

describe("per body only one colouring entry shows its colours", () => {
  it("the entry shown last wins; it hides the others that colour a body of its own", () => {
    const store = newStore();
    const z = made(store, zebra({ target: { kind: "component", component: "root" } }));
    const m = made(store, map({ target: { kind: "component", component: "root" } }));
    // Creating the map hid the zebra in the same undo step.
    expect(stored(store, z.id).visible).toBe(false);
    expect(stored(store, m.id).visible).toBe(true);
    const shown = setAnalysisVisible(store, z.id, true);
    expect(shown).toMatchObject({ ok: true, changed: true, hidden: [m.id] });
    expect(stored(store, m.id).visible).toBe(false);
    // One undo step brings both eyes back.
    store.undo();
    expect(stored(store, z.id).visible).toBe(false);
    expect(stored(store, m.id).visible).toBe(true);
  });

  it("leaves entries on other bodies alone, and combs neither hide nor get hidden", () => {
    const store = newStore();
    const onRoot = made(store, zebra({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } }));
    const onPart = made(store, map({ target: { kind: "component", component: "c2" } }));
    const theComb = made(store, comb());
    const edgeComb = made(store, comb({ name: "Comb 2", target: { kind: "edges", edges: [{ body: "b1", edge: "f2:start:c1" }] } }));
    expect([onRoot, onPart, theComb, edgeComb].map((a) => stored(store, a.id).visible)).toEqual([true, true, true, true]);
    expect(setAnalysisVisible(store, theComb.id, false)).toMatchObject({ ok: true, hidden: [] });
    expect(setAnalysisVisible(store, theComb.id, true)).toMatchObject({ ok: true, hidden: [] });
    expect(stored(store, onRoot.id).visible).toBe(true);
  });

  it("allBodies overlaps with every visible body; faces overlap through their body", () => {
    const store = newStore();
    const faces = made(store, zebra({ target: { kind: "faces", faces: [{ body: "b3", face: "f4:side:l1" }] } }));
    const all = made(store, map({ target: { kind: "allBodies" } }));
    expect(stored(store, faces.id).visible).toBe(false);
    expect(stored(store, all.id).visible).toBe(true);
    const doc = store.getSnapshot();
    expect(entriesToHideWhenShowing(doc, faces.id)).toEqual([all.id]);
    // A hidden body is not part of allBodies; faces of it overlap only with an entry that names that body or its component.
    const hiddenOnly = made(store, zebra({ name: "Zebra 2", target: { kind: "faces", faces: [{ body: "b2", face: "f3:side:l1" }] } }));
    expect(stored(store, all.id).visible).toBe(true);
    expect(stored(store, hiddenOnly.id).visible).toBe(true);
  });

  it("a retargeted visible entry takes over bodies another one colours; settings changes do not touch the others", () => {
    const store = newStore();
    const a = made(store, zebra({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } }));
    const b = made(store, map({ target: { kind: "component", component: "c2" } }));
    expect(setAnalysisTarget(store, b.id, { kind: "allBodies" })).toMatchObject({ ok: true, hidden: [a.id] });
    expect(stored(store, a.id).visible).toBe(false);
    // The zebra, hidden, may be edited without waking anybody.
    expect(updateAnalysisSettings(store, a.id, { spacing: 10 })).toMatchObject({ ok: true, hidden: [] });
    expect(stored(store, b.id).visible).toBe(true);
  });

  it("is a pure function of the document: nothing is hidden for a comb, an unknown id or an entry that covers nothing", () => {
    const store = newStore();
    const z = made(store, zebra());
    const c = made(store, comb());
    const doc = store.getSnapshot();
    expect(entriesToHideWhenShowing(doc, c.id)).toEqual([]);
    expect(entriesToHideWhenShowing(doc, "a99")).toEqual([]);
    expect(entriesToHideWhenShowing(doc, z.id)).toEqual([]);
  });
});

describe("resolving targets", () => {
  const doc = fixture();

  it("component: every body of it and of the components below it (hidden ones too, unless visibleOnly); allBodies: the visible ones", () => {
    expect(resolveSurfaceTarget(doc, { kind: "component", component: "root" }).bodies).toEqual(["b1", "b2", "b3"]);
    expect(resolveSurfaceTarget(doc, { kind: "component", component: "root" }, { visibleOnly: true }).bodies).toEqual(["b1", "b3"]);
    expect(resolveSurfaceTarget(doc, { kind: "component", component: "c2" }).bodies).toEqual(["b3"]);
    expect(resolveSurfaceTarget(doc, { kind: "allBodies" }).bodies).toEqual(["b1", "b3"]);
    // The eye of a component covers the bodies in it.
    const covered = { ...doc, components: doc.components.map((c) => (c.id === "c2" ? { ...c, hidden: true as const } : c)) };
    expect(resolveSurfaceTarget(covered, { kind: "allBodies" }).bodies).toEqual(["b1"]);
    expect(resolveSurfaceTarget(covered, { kind: "component", component: "c2" }, { visibleOnly: true }).bodies).toEqual([]);
    expect(resolveSurfaceTarget(doc, { kind: "component", component: "zz" })).toEqual({ bodies: [], faces: null, gaps: [{ kind: "component", id: "zz" }] });
  });

  it("faces: the bodies of the faces, limited to them; unknown bodies are gaps; face names stay unchecked", () => {
    const r = resolveSurfaceTarget(doc, {
      kind: "faces",
      faces: [
        { body: "b3", face: "x" },
        { body: "b1", face: "a" },
        { body: "b3", face: "x" },
        { body: "b1", face: "b" },
        { body: "b9", face: "a" },
        { body: "b9", face: "b" },
      ],
    });
    expect(r.bodies).toEqual(["b3", "b1"]);
    expect([...r.faces!.entries()]).toEqual([["b3", ["x"]], ["b1", ["a", "b"]]]);
    expect(r.gaps).toEqual([{ kind: "body", id: "b9" }]);
  });

  it("comb on edges keeps the edges of known bodies; on a sketch it takes the drawn curves, lines first", () => {
    const edges = resolveCombTarget(doc, { kind: "edges", edges: [{ body: "b1", edge: "e1" }, { body: "b7", edge: "e2" }] });
    expect(edges).toEqual({ kind: "edges", edges: [{ body: "b1", edge: "e1" }], gaps: [{ kind: "body", id: "b7" }] });
    const whole = resolveCombTarget(doc, { kind: "sketch", sketch: "f1" });
    expect(whole).toMatchObject({ kind: "sketch", sketch: "f1", gaps: [] });
    // l2 is a construction line and belongs to no comb of the whole sketch.
    expect(whole.kind === "sketch" && whole.curves).toEqual([{ id: "l1", type: "line" }, { id: "l3", type: "line" }, { id: "c1", type: "circle" }]);
    const sketch = (doc.timeline[0] as SketchFeature).sketch;
    expect(drawnCurvesOf(sketch).map((c) => c.id)).toEqual(["l1", "l3", "c1"]);
  });

  it("comb on chosen curves: exactly those (construction too), in the order named; a curve the sketch lacks is a soft gap", () => {
    const r = resolveCombTarget(doc, { kind: "sketchCurves", sketch: "f1", curves: ["c1", "l2", "l77", "c1"] });
    expect(r.kind === "sketch" && r.curves).toEqual([{ id: "c1", type: "circle" }, { id: "l2", type: "line" }]);
    expect(r.gaps).toEqual([{ kind: "curve", sketch: "f1", id: "l77" }]);
    const gone = resolveCombTarget(doc, { kind: "sketch", sketch: "f9" });
    expect(gone).toMatchObject({ curves: [], gaps: [{ kind: "sketch", id: "f9" }] });
  });

  it("targetGaps lists what an entry points at that is not there", () => {
    const base = { id: "a1", name: "x", visible: true } as const;
    expect(targetGaps(doc, { ...base, kind: "zebra", target: { kind: "component", component: "q" }, ...ZEBRA_DEFAULTS })).toEqual([{ kind: "component", id: "q" }]);
    expect(targetGaps(doc, { ...base, kind: "curvatureComb", target: { kind: "sketchCurves", sketch: "f1", curves: ["l1", "zz"] }, ...COMB_DEFAULTS })).toEqual([
      { kind: "curve", sketch: "f1", id: "zz" },
    ]);
  });
});

describe("cleanup when something an entry points at is deleted", () => {
  /** The document after the delete of body b3 and of the sketch f1 (what the delete commands will do), before the cleanup. */
  function afterDeletes(store: DocumentStore): HalfCubeDocument {
    const d = store.getSnapshot();
    return {
      ...d,
      components: d.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.id !== "b3") })),
      timeline: d.timeline.filter((f) => f.id !== "f1"),
    };
  }

  it("without the cleanup the document check names the dangling references (so a delete that forgot it is caught)", () => {
    const store = newStore();
    made(store, comb());
    made(store, zebra({ target: { kind: "faces", faces: [{ body: "b3", face: "f" }] } }));
    const problems = documentProblems(afterDeletes(store));
    expect(problems.some((p) => p.includes('sketch step "f1"'))).toBe(true);
    expect(problems.some((p) => p.includes('body "b3"'))).toBe(true);
    expect(() => store.commit(afterDeletes(store))).toThrow(/refused an invalid document/);
  });

  it("drops the references of deleted bodies, removes entries with nothing left and keeps soft references", () => {
    const store = newStore();
    const onSketch = made(store, comb());
    const curves = made(store, comb({ name: "Comb 2", target: { kind: "sketchCurves", sketch: "f1", curves: ["l1"] } }));
    const mixed = made(store, zebra({ name: "Z", target: { kind: "faces", faces: [{ body: "b1", face: "a" }, { body: "b3", face: "b" }] } }));
    const onlyGone = made(store, map({ target: { kind: "faces", faces: [{ body: "b3", face: "c" }] } }));
    const onComponent = made(store, zebra({ name: "Z2", target: { kind: "component", component: "c2" } }));
    const edges = made(store, comb({ name: "Comb 3", target: { kind: "edges", edges: [{ body: "b1", edge: "e" }, { body: "b3", edge: "e" }] } }));
    const all = made(store, map({ name: "All", target: { kind: "allBodies" } }));

    const pruned = pruneAnalyses({ ...afterDeletes(store), components: afterDeletes(store).components.filter((c) => c.id !== "c2") });
    expect(pruned.removed.sort()).toEqual([curves.id, onComponent.id, onSketch.id, onlyGone.id].sort());
    expect(pruned.trimmed.sort()).toEqual([edges.id, mixed.id].sort());
    expect(documentProblems(pruned.doc)).toEqual([]);
    const left = analysesOf(pruned.doc);
    expect(left.map((a) => a.id)).toEqual([mixed.id, edges.id, all.id]);
    expect(left[0]!.target).toEqual({ kind: "faces", faces: [{ body: "b1", face: "a" }] });
    expect(left[1]!.target).toEqual({ kind: "edges", edges: [{ body: "b1", edge: "e" }] });
  });

  it("returns the same document when nothing dangles and drops the field when no entry is left", () => {
    const store = newStore();
    made(store, zebra());
    made(store, comb({ target: { kind: "sketchCurves", sketch: "f1", curves: ["l1", "l-deleted"] } }));
    const doc = store.getSnapshot();
    const same = pruneAnalyses(doc);
    expect(same.doc).toBe(doc);
    expect(same).toMatchObject({ removed: [], trimmed: [] });
    const gone = pruneAnalyses({ ...doc, timeline: [], components: [{ id: "root", name: "Root", bodies: [] }, { id: "c2", name: "P", bodies: [] }] });
    expect(gone.doc.analyses?.map((a) => a.kind)).toEqual(["zebra"]);
    const bare = pruneAnalyses({ ...doc, analyses: doc.analyses!.slice(1), timeline: [] });
    expect("analyses" in bare.doc).toBe(false);
    expect(pruneAnalyses(fixture()).doc).toBeTruthy();
  });

  it("a cleanup in the same commit as the delete is one undo step and keeps the store valid", () => {
    const store = newStore();
    const c = made(store, comb());
    const z = made(store, zebra());
    store.commit((d) => pruneAnalyses({ ...d, timeline: d.timeline.filter((f) => f.id !== "f1") }).doc);
    expect(analysesOf(store.getSnapshot()).map((a) => a.id)).toEqual([z.id]);
    store.undo();
    expect(analysesOf(store.getSnapshot()).map((a) => a.id)).toEqual([c.id, z.id]);
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1"]);
  });
});
