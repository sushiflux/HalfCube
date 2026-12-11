// What the engine is asked for and what the 3D view draws for the analysis entries: the plan of requests, an answer that counts only for the
// body as it is now, the colour range common to the bodies of an entry, the faces a face target replaces, and the comb samples.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import type { CombAnalysis, SurfaceAnalysis } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests, sameContent, surfaceKey, vertexWeights } from "../../../app/src/screens/main/analysis-content.ts";

const zebra = (over: Partial<Analysis> = {}): Analysis => ({ id: "a1", kind: "zebra", name: "Zebra 1", visible: true, target: { kind: "component", component: "root" }, direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine", showEdges: true, ...over }) as Analysis;
const map = (over: Partial<Analysis> = {}): Analysis => ({ id: "a2", kind: "curvatureMap", name: "Map 1", visible: true, target: { kind: "component", component: "root" }, curvature: "mean", range: { mode: "auto", min: -0.1, max: 0.1 }, accuracy: "fine", showEdges: true, ...over }) as Analysis;
const comb = (target: Analysis["target"], over: Partial<Analysis> = {}): Analysis => ({ id: "a3", kind: "curvatureComb", name: "Comb 1", visible: true, target, teeth: 10, lengthScale: 20, envelope: true, side: "outside", ...over }) as Analysis;

const sketchStep: SketchFeature = {
  id: "f1",
  type: "sketch",
  name: "Sketch1",
  component: "root",
  visible: true,
  plane: { kind: "originPlane", plane: "xy" },
  sketch: { points: [{ id: "p1", x: 0, y: 0 }], lines: [], circles: [{ id: "c1", center: "p1", radius: 10, construction: false }], constraints: [] },
};

function docOf(entries: Analysis[], bodies = ["b1", "b2"]): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Part" });
  return {
    ...base,
    components: [{ id: "root", name: "Part", bodies: bodies.map((id) => ({ id, name: id, createdBy: "f2", visible: true })) }],
    timeline: [sketchStep],
    analyses: entries,
  };
}

const body = (id: string, meshKey: string, faces = ["f2:start", "f2:end", "f2:side:c1"], preview = false) => ({
  id,
  featureId: "f2",
  meshKey,
  preview,
  volume: 1,
  area: 1,
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  faces: faces.map((name) => ({ name, surface: "plane", triangleStart: 0, triangleCount: 0 })),
  edges: [],
  mesh: { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0), triangleFace: new Uint32Array(0), edgePoints: new Float32Array(0) },
});
const viewOf = (...bodies: ReturnType<typeof body>[]): ModelView => ({ revision: 2, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies }) as unknown as ModelView;

/** The analysis mesh of a unit square (two triangles, four vertices) with the principal curvatures given per vertex. */
function answer(bodyId: string, meshKey: string, k1: number[], k2: number[], over: Partial<SurfaceAnalysis> = {}): SurfaceAnalysis {
  return {
    body: bodyId,
    meshKey,
    revision: 2,
    accuracy: "fine",
    faces: [],
    missingFaces: [],
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
    normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    triangleFace: Uint32Array.from([0, 0]),
    k1: Float32Array.from(k1),
    k2: Float32Array.from(k2),
    ...over,
  };
}

const ready = (store: AnalysisStore, key: string, value: SurfaceAnalysis) => store.setSurface(key, { state: "ready", value });

describe("the plan of requests", () => {
  it("asks once per body of the target for an entry that is shown, at the accuracy of the entry, and not for one that is hidden", () => {
    const doc = docOf([zebra(), map({ visible: false })]);
    const plan = planRequests(doc, viewOf(body("b1", "k1"), body("b2", "k2")));
    expect(plan.surfaces.map((w) => w.request)).toEqual([
      { body: "b1", faces: null, accuracy: "fine" },
      { body: "b2", faces: null, accuracy: "fine" },
    ]);
    expect(plan.surfaces[0]!.key).toBe(surfaceKey("b1", "k1", "fine", null));
    expect(plan.combs).toEqual([]);
  });

  it("shares a request between entries that ask the same thing and separates other accuracies", () => {
    const doc = docOf([zebra(), map({ visible: true }), zebra({ id: "a4", accuracy: "veryFine", visible: true })]);
    const plan = planRequests(doc, viewOf(body("b1", "k1")));
    // The map and the zebra both ask for b1 at "fine": one request; the very fine zebra asks for its own.
    expect(plan.surfaces.map((w) => [w.request.body, w.request.accuracy])).toEqual([["b1", "fine"], ["b1", "veryFine"]]);
  });

  it("asks only for the faces of a face target and skips preview bodies and bodies the model does not have", () => {
    const doc = docOf([zebra({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }, { body: "gone", face: "x" }] } })]);
    const plan = planRequests(doc, viewOf(body("b1", "k1"), body("b2", "k2", undefined, true)));
    expect(plan.surfaces.map((w) => w.request)).toEqual([{ body: "b1", faces: ["f2:end"], accuracy: "fine" }]);
    expect(planRequests(docOf([zebra()], ["b2"]), viewOf(body("b2", "k2", undefined, true))).surfaces).toEqual([]);
  });

  it("asks the engine for the comb of body edges, once for all of them, and never for a comb on sketch curves", () => {
    const edges = [{ body: "b1", edge: "e1" }, { body: "b1", edge: "e2" }];
    const plan = planRequests(docOf([comb({ kind: "edges", edges }), comb({ kind: "sketch", sketch: "f1" }, { id: "a9" })]), viewOf(body("b1", "k1")));
    expect(plan.surfaces).toEqual([]);
    expect(plan.combs).toHaveLength(1);
    expect(plan.combs[0]).toMatchObject({ edges, teeth: 10 });
  });
});

describe("what is drawn", () => {
  it("is nothing while the answer is not there, with the entry marked as loading, and the surface when it is", () => {
    const doc = docOf([zebra()], ["b1"]);
    const store = new AnalysisStore();
    const view = viewOf(body("b1", "k1"));
    const key = surfaceKey("b1", "k1", "fine", null);
    expect(buildAnalysisContent(doc, view, store, { shaded: true }).statuses.get("a1")).toMatchObject({ state: "loading" });
    store.setSurface(key, { state: "loading" });
    expect(buildAnalysisContent(doc, view, store, { shaded: true }).content.surfaces).toEqual([]);
    ready(store, key, answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]));
    const built = buildAnalysisContent(doc, view, store, { shaded: true });
    expect(built.statuses.get("a1")).toEqual({ state: "ready", missing: 0 });
    expect(built.content.surfaces).toHaveLength(1);
    expect(built.content.surfaces[0]).toMatchObject({ key: "a1:b1", bodyId: "b1", replacesFaces: null, showEdges: true, look: { kind: "zebra", direction: "horizontal", spacingDeg: 14, fixedTo: "environment" } });
  });

  it("ignores an answer that was computed on another version of the body, and an engine failure marks the entry", () => {
    const doc = docOf([zebra()], ["b1"]);
    const store = new AnalysisStore();
    ready(store, surfaceKey("b1", "k1", "fine", null), answer("b1", "OLD", [0, 0, 0, 0], [0, 0, 0, 0]));
    expect(buildAnalysisContent(doc, viewOf(body("b1", "k1")), store, { shaded: true })).toMatchObject({ content: { surfaces: [] }, statuses: new Map([["a1", { state: "loading", missing: 0 }]]) });
    store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "failed", code: "unknown_body", message: "The engine does not know the body b1." });
    expect(buildAnalysisContent(doc, viewOf(body("b1", "k1")), store, { shaded: true }).statuses.get("a1")).toEqual({ state: "failed", code: "unknown_body", message: "The engine does not know the body b1.", missing: 0 });
  });

  it("leaves the surfaces out where no faces are shown (a wireframe) and keeps the combs", () => {
    const doc = docOf([zebra(), comb({ kind: "sketch", sketch: "f1" })], ["b1"]);
    const store = new AnalysisStore();
    ready(store, surfaceKey("b1", "k1", "fine", null), answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]));
    const built = buildAnalysisContent(doc, viewOf(body("b1", "k1")), store, { shaded: false });
    expect(built.content.surfaces).toEqual([]);
    expect(built.content.combs).toHaveLength(1);
  });

  it("marks a hidden entry as hidden and draws nothing for it", () => {
    const built = buildAnalysisContent(docOf([zebra({ visible: false })]), viewOf(body("b1", "k1")), new AnalysisStore(), { shaded: true });
    expect(built.statuses.get("a1")).toEqual({ state: "hidden", missing: 0 });
    expect(built.content).toEqual({ surfaces: [], combs: [] });
  });

  it("replaces the faces a face target names, by their ids in the display mesh, and counts the ones the engine does not have", () => {
    const doc = docOf([zebra({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }, { body: "b1", face: "f2:start" }] } })], ["b1"]);
    const store = new AnalysisStore();
    ready(store, surfaceKey("b1", "k1", "fine", ["f2:end", "f2:start"]), answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0], { missingFaces: ["f9"] }));
    const built = buildAnalysisContent(doc, viewOf(body("b1", "k1")), store, { shaded: true });
    expect(built.content.surfaces[0]!.replacesFaces).toEqual([0, 1]);
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready", missing: 1 });
  });
});

describe("the curvature map", () => {
  const doc = docOf([map()], ["b1", "b2"]);
  const view = viewOf(body("b1", "k1"), body("b2", "k2"));

  it("takes its values from the principal curvatures: the mean here, and a range common to every body of the entry", () => {
    const store = new AnalysisStore();
    // b1 is a plane (0), b2 is strongly curved (mean 0.2): the automatic range must cover both bodies together.
    ready(store, surfaceKey("b1", "k1", "fine", null), answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]));
    ready(store, surfaceKey("b2", "k2", "fine", null), answer("b2", "k2", [0.4, 0.4, 0.4, 0.4], [0, 0, 0, 0]));
    const built = buildAnalysisContent(doc, view, store, { shaded: true });
    const [first, second] = built.content.surfaces;
    expect(first!.look).toMatchObject({ kind: "curvature", sequential: false, range: { lo: -0.2, hi: 0.2 } });
    expect(second!.look).toMatchObject({ range: { lo: -0.2, hi: 0.2 } });
    expect([...(second!.look as { values: Float32Array }).values].map((v) => +v.toFixed(6))).toEqual([0.2, 0.2, 0.2, 0.2]);
    expect(built.ranges.get("a2")).toEqual({ lo: -0.2, hi: 0.2 });
  });

  it("uses the typed range when it is fixed, the sequential scale from 0 for the maximum curvature and the kind's own default where all is flat", () => {
    const store = new AnalysisStore();
    const flat = answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]);
    ready(store, surfaceKey("b1", "k1", "fine", null), flat);
    const manual = buildAnalysisContent(docOf([map({ range: { mode: "manual", min: -0.3, max: 0.5 } })], ["b1"]), viewOf(body("b1", "k1")), store, { shaded: true });
    expect(manual.ranges.get("a2")).toEqual({ lo: -0.3, hi: 0.5 });
    const max = buildAnalysisContent(docOf([map({ curvature: "max", range: { mode: "manual", min: -0.1, max: 0.1 } })], ["b1"]), viewOf(body("b1", "k1")), store, { shaded: true });
    expect(max.ranges.get("a2")).toEqual({ lo: 0, hi: 0.1 });
    expect(max.content.surfaces[0]!.look).toMatchObject({ sequential: true });
    const gaussFlat = buildAnalysisContent(docOf([map({ curvature: "gaussian" })], ["b1"]), viewOf(body("b1", "k1")), store, { shaded: true });
    expect(gaussFlat.ranges.get("a2")).toEqual({ lo: -0.01, hi: 0.01 });
    const meanFlat = buildAnalysisContent(docOf([map()], ["b1"]), viewOf(body("b1", "k1")), store, { shaded: true });
    expect(meanFlat.ranges.get("a2")).toEqual({ lo: -0.1, hi: 0.1 });
  });

  it("weights the automatic range by area: a tiny strongly curved strip does not stretch it", () => {
    const w = vertexWeights([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], [0, 1, 2, 0, 2, 3]);
    expect([...w].map((v) => +v.toFixed(6))).toEqual([0.333333, 0.166667, 0.333333, 0.166667]);
    expect([...w].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});

describe("the comb", () => {
  it("on a sketch curve needs no engine: the teeth are made at once, evenly by arc length", () => {
    const built = buildAnalysisContent(docOf([comb({ kind: "sketch", sketch: "f1" }, { teeth: 20 })], []), viewOf(), new AnalysisStore(), { shaded: true });
    expect(built.statuses.get("a3")).toEqual({ state: "ready", missing: 0 });
    const c = built.content.combs[0]!;
    expect(c.key).toBe("a3");
    expect(c.bodyId).toBeUndefined();
    expect(c.teeth.length / 6).toBeGreaterThanOrEqual(20);
    expect(c.envelope!.length).toBeGreaterThan(0);
    // Every tooth of a circle of radius 10 is 20 * 0.1 = 2 mm long, on the outside (radius 12), in the plane z = 0.
    expect(Math.hypot(c.teeth[3]!, c.teeth[4]!)).toBeCloseTo(12, 5);
    expect(c.teeth[5]).toBeCloseTo(0, 9);
  });

  it("on a sketch is hidden with the sketch: it belongs to it", () => {
    const hiddenSketch = { ...docOf([comb({ kind: "sketch", sketch: "f1" })], []), timeline: [{ ...sketchStep, visible: false }] };
    const built = buildAnalysisContent(hiddenSketch, viewOf(), new AnalysisStore(), { shaded: true });
    expect(built.content.combs).toEqual([]);
    expect(built.statuses.get("a3")).toMatchObject({ state: "ready" });
  });

  it("on body edges comes from the engine's samples and counts only for the version of the body it was computed on", () => {
    const edges = [{ body: "b1", edge: "e1" }];
    const doc = docOf([comb({ kind: "edges", edges })], ["b1"]);
    const want = planRequests(doc, viewOf(body("b1", "k1"))).combs[0]!;
    const sample: CombAnalysis = {
      revision: 2,
      spacing: 1,
      totalLength: 2,
      curves: [{ body: "b1", edge: "e1", meshKey: "k1", length: 2, closed: false, start: { x: 0, y: 0, z: 0 }, end: { x: 2, y: 0, z: 0 }, sampleStart: 0, sampleCount: 3, estimatedSamples: 0 }],
      missing: [{ body: "b1", edge: "gone" }],
      points: Float32Array.from([0, 0, 0, 1, 0, 0, 2, 0, 0]),
      directions: Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]),
      curvature: Float32Array.from([0.1, 0.1, 0.1]),
    };
    const store = new AnalysisStore();
    store.setComb(want.key, { state: "ready", value: sample });
    const built = buildAnalysisContent(doc, viewOf(body("b1", "k1")), store, { shaded: true });
    expect(built.statuses.get("a3")).toEqual({ state: "ready", missing: 1 });
    // Three teeth of 2 mm pointing away from the centre (-y), and an envelope through the tips.
    expect([...built.content.combs[0]!.teeth.slice(0, 6)]).toEqual([0, 0, 0, 0, -2, 0]);
    expect(built.content.combs[0]!.envelope!.length / 6).toBe(2);
    expect(built.content.combs.map((c) => [c.key, c.bodyId])).toEqual([["a3:b1", "b1"]]);
    // The same answer for another version of the body is out of date.
    store.setComb(want.key, { state: "ready", value: { ...sample, curves: [{ ...sample.curves[0]!, meshKey: "OLD" }] } });
    expect(buildAnalysisContent(doc, viewOf(body("b1", "k1")), store, { shaded: true }).statuses.get("a3")).toMatchObject({ state: "loading" });
  });
});

describe("the store of answers", () => {
  it("forgets failures so they are asked again, and lets go of what nothing asks for", () => {
    const store = new AnalysisStore();
    store.setSurface("a", { state: "failed", code: "unknown_body", message: "m" });
    store.setSurface("b", { state: "loading" });
    store.setSurface("c", { state: "loading" });
    store.setComb("d", { state: "loading" });
    store.forgetFailures();
    expect(store.surface("a")).toBeUndefined();
    expect(store.surface("b")).toEqual({ state: "loading" });
    store.keepOnly(new Set(["b"]), new Set());
    expect(store.surface("c")).toBeUndefined();
    expect(store.comb("d")).toBeUndefined();
    expect(store.surface("b")).toBeDefined();
  });
});

describe("what is kept between two builds", () => {
  it("makes the same surfaces and lines again while nothing they depend on changed, so the view uploads nothing", () => {
    const entryA = zebra();
    const entryB = comb({ kind: "sketch", sketch: "f1" });
    const store = new AnalysisStore();
    ready(store, surfaceKey("b1", "k1", "fine", null), answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]));
    const memo = new BuildMemo();
    const view = viewOf(body("b1", "k1"));
    const first = buildAnalysisContent(docOf([entryA, entryB], ["b1"]), view, store, { shaded: true }, memo);
    // A commit that changes something else: another document object with the same entries and the same sketch step.
    const second = buildAnalysisContent({ ...docOf([entryA, entryB], ["b1"]), timeline: [sketchStep] }, viewOf(body("b1", "k1")), store, { shaded: true }, memo);
    expect(sameContent(first.content, second.content)).toBe(true);
    expect(second.content.surfaces[0]).toBe(first.content.surfaces[0]);
    expect(second.content.combs[0]).toBe(first.content.combs[0]);
    // An edit of the zebra makes its surface again and leaves the comb alone.
    const third = buildAnalysisContent(docOf([{ ...entryA, spacing: 20 } as Analysis, entryB], ["b1"]), view, store, { shaded: true }, memo);
    expect(sameContent(first.content, third.content)).toBe(false);
    expect(third.content.surfaces[0]).not.toBe(first.content.surfaces[0]);
    expect(third.content.combs[0]).toBe(first.content.combs[0]);
    // A new answer for the body makes it again; an entry that is gone is forgotten.
    ready(store, surfaceKey("b1", "k1", "fine", null), answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]));
    expect(buildAnalysisContent(docOf([entryA, entryB], ["b1"]), view, store, { shaded: true }, memo).content.surfaces[0]).not.toBe(first.content.surfaces[0]);
    expect(sameContent(null, first.content)).toBe(false);
  });

  it("keeps showing the old surface while a new answer is on its way for the same bodies, and drops it when the body changed or the request failed", () => {
    const store = new AnalysisStore();
    const memo = new BuildMemo();
    const view = viewOf(body("b1", "k1"));
    ready(store, surfaceKey("b1", "k1", "fine", null), answer("b1", "k1", [0, 0, 0, 0], [0, 0, 0, 0]));
    const first = buildAnalysisContent(docOf([zebra()], ["b1"]), view, store, { shaded: true }, memo);
    expect(first.content.surfaces).toHaveLength(1);
    // Another accuracy: its answer is not there yet, the zebra stays as it was and the entry says it is loading.
    const loading = buildAnalysisContent(docOf([zebra({ accuracy: "veryFine" })], ["b1"]), view, store, { shaded: true }, memo);
    expect(loading.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(loading.content.surfaces[0]).toBe(first.content.surfaces[0]);
    // The body changed meanwhile: what was drawn is for the old shape and goes.
    const changed = buildAnalysisContent(docOf([zebra({ accuracy: "veryFine" })], ["b1"]), viewOf(body("b1", "k2")), store, { shaded: true }, memo);
    expect(changed.content.surfaces).toEqual([]);
    // A failed request shows nothing and says why.
    store.setSurface(surfaceKey("b1", "k1", "veryFine", null), { state: "failed", code: "unknown_body", message: "m" });
    const failed = buildAnalysisContent(docOf([zebra({ accuracy: "veryFine" })], ["b1"]), view, store, { shaded: true }, memo);
    expect(failed.statuses.get("a1")).toMatchObject({ state: "failed" });
    expect(failed.content.surfaces).toEqual([]);
  });

  it("the memo returns what it made while every dependency is the same, and forgets keys that are not kept", () => {
    const memo = new BuildMemo();
    let made = 0;
    const get = (dep: unknown) => memo.get("k", [dep, 1], () => ({ n: ++made }));
    const a = get("x");
    expect(get("x")).toBe(a);
    expect(get("y")).not.toBe(a);
    expect(made).toBe(2);
    memo.keepOnly(new Set());
    expect(get("y").n).toBe(3);
  });
});
