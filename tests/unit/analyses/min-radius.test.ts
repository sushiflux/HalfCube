// The minimum radius entry (analyses/minRadius): the radius of every point on the side that counts, held to the limit; the smallest radius and its place from the
// engine; the plan and its key; an answer that counts only for the body as it is now; the ring at the smallest radius; the colours (lightness along the scale);
// and the words in both languages (what it is for: does a tool or a nozzle fit into the rounding).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { surfaceAsks } from "../../../app/src/analyses/common/surfaces.ts";
import { RADIUS_CHANNEL, radiusKey, radiusWant, type RadiusAnswer } from "../../../app/src/analyses/minRadius/request.ts";
import { factsOf, FLAT_CURVATURE, radiusFacts, radiusGradientCss, radiusRange, radiusTicks, placeOf, radiusValues, RADIUS_SCALE, smallestSpot } from "../../../app/src/analyses/minRadius/scale.ts";
import { lengthText, lengthWithUnit } from "../../../app/src/analyses/minRadius/text.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { MinRadiusFace, MinRadiusResult } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { AnalysisService, SurfaceAnalysis } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests, sameContent, surfaceKey } from "../../../app/src/screens/main/analysis-content.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { RADIUS_STOPS } from "../../../app/src/theme/analysis-scales.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { MinRadiusLegend } = await load<{ MinRadiusLegend: ComponentType<Record<string, unknown>> }>("../../../app/src/analyses/minRadius/Legend.tsx");
const ui = await load<{ default: { Settings: ComponentType<Record<string, unknown>> } }>("../../../app/src/analyses/minRadius/ui.tsx");

type Entry = AnalysisOf<"minRadius">;
const entryOf = (over: Partial<Entry> = {}): Entry => ({
  id: "a1",
  kind: "minRadius",
  name: "Mindestradius 1",
  visible: true,
  target: { kind: "allBodies" },
  limit: 10,
  side: "both",
  accuracy: "fine",
  showEdges: true,
  ...over,
});

function docOf(entries: Analysis[] = []): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ id: "root", name: "Part", bodies: [{ id: "b1", name: "b1", createdBy: "f2", visible: true }] }], timeline: [], analyses: entries };
}
const body = (meshKey: string) => ({
  id: "b1",
  featureId: "f2",
  meshKey,
  preview: false,
  volume: 1,
  area: 1,
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  faces: [{ name: "f2:end", surface: "plane", triangleStart: 0, triangleCount: 0 }],
  edges: [],
  mesh: { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0), triangleFace: new Uint32Array(0), edgePoints: new Float32Array(0) },
});
const viewOf = (meshKey = "k1"): ModelView => ({ revision: 2, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies: [body(meshKey)] }) as unknown as ModelView;

/** A mesh of three points with the given curvatures (1/mm; positive = convex). */
function surfaceAnswer(k1: number[], k2: number[], meshKey = "k1"): SurfaceAnalysis {
  return {
    body: "b1",
    meshKey,
    revision: 2,
    accuracy: "fine",
    faces: [],
    missingFaces: [],
    positions: Float32Array.from(k1.flatMap((_, i) => [i, 0, 0])),
    normals: Float32Array.from(k1.flatMap(() => [0, 0, 1])),
    indices: Uint32Array.from([0, 1, 2]),
    triangleFace: Uint32Array.from([0]),
    k1: Float32Array.from(k1),
    k2: Float32Array.from(k2),
  };
}
const face = (over: Partial<MinRadiusFace> = {}): MinRadiusFace => ({ name: "f2:wall", surface: "cylinder", exact: true, ...over });
const radiusAnswer = (faces: MinRadiusFace[], meshKey = "k1"): RadiusAnswer => ({ body: "b1", meshKey, revision: 2, faces, missingFaces: [] });

const FILLET = face({ name: "f2:fillet", convex: { radius: 2.5, point: { x: 1, y: 2, z: 3 } } });
const HOLE = face({ name: "f2:hole", concave: { radius: 1.5, point: { x: 4, y: 5, z: 6 } } });

function withAnswers(entry: Entry, faces: MinRadiusFace[] = [FILLET, HOLE], answerKey = "k1", curvatures: [number[], number[]] = [[0.4, 0, 0], [0, -0.2, 0]]) {
  const doc = docOf([entry]);
  const view = viewOf();
  const store = new AnalysisStore();
  store.setSurface(surfaceKey("b1", "k1", entry.accuracy, null), { state: "ready", value: surfaceAnswer(curvatures[0], curvatures[1]) });
  const want = planRequests(doc, view).others.find((w) => w.channel === RADIUS_CHANNEL)!;
  store.set(RADIUS_CHANNEL, want.key, { state: "ready", value: radiusAnswer(faces, answerKey) });
  return { doc, view, store, want };
}
const build = (w: ReturnType<typeof withAnswers>, memo = new BuildMemo()) => buildAnalysisContent(w.doc, w.view, w.store, { shaded: true }, memo);

describe("the radius of a point", () => {
  it("is one over the curvature on the side that counts, held to the limit", () => {
    // Convex 1/4 on k1, concave 1/2 on k2, flat, and a gentle convex one (radius 50, over the limit).
    const k1 = [0.25, 0, 0, 0.02], k2 = [0, -0.5, 0, 0];
    expect(Array.from(radiusValues(k1, k2, 10, "both"))).toEqual([4, 2, 10, 10]);
    expect(Array.from(radiusValues(k1, k2, 10, "convex"))).toEqual([4, 10, 10, 10]);
    expect(Array.from(radiusValues(k1, k2, 10, "concave"))).toEqual([10, 2, 10, 10]);
  });

  it("takes the tighter of the two principal curvatures of a saddle, and the right one for each side", () => {
    // A saddle: convex radius 5 one way, concave radius 3 the other.
    const k1 = [0.2], k2 = [-1 / 3];
    expect(radiusValues(k1, k2, 10, "both")[0]).toBeCloseTo(3, 5);
    expect(radiusValues(k1, k2, 10, "convex")[0]).toBeCloseTo(5, 5);
    expect(radiusValues(k1, k2, 10, "concave")[0]).toBeCloseTo(3, 5);
    // The larger curvature in value is k1: it still counts when k2 is the tighter one on the same side.
    expect(radiusValues([0.1], [0.4], 10, "both")[0]).toBeCloseTo(2.5, 5);
    expect(radiusValues([-0.4], [-0.1], 10, "both")[0]).toBeCloseTo(2.5, 5);
  });

  it("treats the rounding noise of a plane as flat and is the limit for it, whatever the limit is", () => {
    expect(radiusValues([FLAT_CURVATURE / 2], [-FLAT_CURVATURE / 2], 10, "both")[0]).toBe(10);
    expect(radiusValues([0], [0], 0.5, "both")[0]).toBe(0.5);
    expect(radiusValues([0.5], [0], 1000, "both")[0]).toBe(2);
  });

  it("runs on the scale from 0 to the limit; the scale is one object", () => {
    expect(radiusRange(7.5)).toEqual({ lo: 0, hi: 7.5 });
    expect(radiusTicks(10)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(RADIUS_SCALE).toEqual({ kind: "smooth", stops: RADIUS_STOPS });
    expect(radiusGradientCss()).toContain(`${RADIUS_STOPS[0]!.colour} 0.0%`);
    expect(radiusGradientCss()).toContain(`${RADIUS_STOPS[3]!.colour} 100.0%`);
  });
});

describe("the smallest radius", () => {
  it("is the smallest of the faces on each side, with its place and its face", () => {
    const facts = radiusFacts([{ body: "b1", faces: [FILLET, HOLE, face({ name: "f2:big", convex: { radius: 9, point: { x: 0, y: 0, z: 0 } } }), face({ name: "f2:plane", surface: "plane" })] }]);
    expect(facts.convex).toEqual({ radius: 2.5, point: { x: 1, y: 2, z: 3 }, face: "f2:fillet", body: "b1", exact: true });
    expect(facts.concave).toEqual({ radius: 1.5, point: { x: 4, y: 5, z: 6 }, face: "f2:hole", body: "b1", exact: true });
  });

  it("is over all bodies of the entry, and absent on a side with nothing curved that way", () => {
    const facts = radiusFacts([
      { body: "b1", faces: [FILLET] },
      { body: "b2", faces: [face({ name: "g:small", exact: false, convex: { radius: 0.75, point: { x: 7, y: 7, z: 7 } } })] },
    ]);
    expect(facts.convex).toMatchObject({ radius: 0.75, body: "b2", face: "g:small", exact: false });
    expect(facts.concave).toBeNull();
    expect(radiusFacts([{ body: "b1", faces: [face({ surface: "plane" })] }])).toEqual({ convex: null, concave: null });
  });

  it("is the one of the side that counts: the smaller of both, or only the raised, or only the hollow ones", () => {
    const facts = radiusFacts([{ body: "b1", faces: [FILLET, HOLE] }]);
    expect(smallestSpot(facts, "both")).toMatchObject({ side: "concave", spot: { radius: 1.5 } });
    expect(smallestSpot(facts, "convex")).toMatchObject({ side: "convex", spot: { radius: 2.5 } });
    expect(smallestSpot(facts, "concave")).toMatchObject({ side: "concave", spot: { radius: 1.5 } });
    const onlyHollow = radiusFacts([{ body: "b1", faces: [HOLE] }]);
    expect(smallestSpot(onlyHollow, "convex")).toBeNull();
    expect(smallestSpot(onlyHollow, "both")).toMatchObject({ side: "concave" });
    expect(smallestSpot({ convex: null, concave: null }, "both")).toBeNull();
  });

  it("has a place the camera can be brought to, on the side that counts", () => {
    const facts = radiusFacts([{ body: "b1", faces: [FILLET, HOLE] }]);
    expect(placeOf(facts, "both")).toEqual([4, 5, 6]);
    expect(placeOf(facts, "convex")).toEqual([1, 2, 3]);
    expect(placeOf(radiusFacts([{ body: "b1", faces: [HOLE] }]), "convex")).toBeNull();
    expect(placeOf(null, "both")).toBeNull();
  });

  it("reads the facts of a status and nothing else", () => {
    expect(factsOf({ convex: null, concave: null })).toEqual({ convex: null, concave: null });
    expect(factsOf(undefined)).toBeNull();
    expect(factsOf({ freeShare: 1 })).toBeNull();
  });
});

describe("the request", () => {
  it("names the body, its version and the faces, and not the accuracy: the engine reads the surfaces, not the mesh", () => {
    expect(radiusKey("b1", "k1", null)).toBe("b1|k1|*");
    expect(radiusKey("b1", "k1", ["a", "b"])).toBe("b1|k1|a,b");
    const keyOf = (entry: Entry, v = viewOf()) => planRequests(docOf([entry]), v).others[0]!.key;
    const base = keyOf(entryOf());
    expect(keyOf(entryOf({ accuracy: "veryFine", limit: 1, side: "concave", name: "x", showEdges: false }))).toBe(base);
    expect(keyOf(entryOf(), viewOf("k2"))).not.toBe(base);
    expect(keyOf(entryOf({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } }))).not.toBe(base);
  });

  it("asks for the analysis mesh and for the smallest radii of each body of the target, and for nothing while the eye is off", () => {
    const plan = planRequests(docOf([entryOf()]), viewOf());
    expect(plan.surfaces.map((w) => w.request.body)).toEqual(["b1"]);
    expect(plan.others.map((w) => w.channel)).toEqual([RADIUS_CHANNEL]);
    expect(planRequests(docOf([entryOf({ visible: false })]), viewOf())).toEqual({ surfaces: [], combs: [], others: [] });
  });

  it("sends the body and the faces, and reads the faces of the answer", async () => {
    const entry = entryOf({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } });
    const [ask] = surfaceAsks({ doc: docOf([entry]), view: viewOf() }, entry);
    const message = { type: "minRadiusResult", body: "b1", meshKey: "k1", revision: 5, faces: [FILLET], missingFaces: ["gone"], timeMs: 1 } as unknown as MinRadiusResult;
    const request = vi.fn<AnalysisService["request"]>(() => Promise.resolve({ message, payload: null }) as never);
    const answer = await radiusWant(ask!).ask({ request } as unknown as AnalysisService);
    expect(request).toHaveBeenCalledWith({ type: "inspect.minRadius", body: "b1", faces: ["f2:end"] });
    expect(answer).toEqual({ body: "b1", meshKey: "k1", revision: 5, faces: [FILLET], missingFaces: ["gone"] });
    const [all] = surfaceAsks({ doc: docOf([entryOf()]), view: viewOf() }, entryOf());
    await radiusWant(all!).ask({ request } as unknown as AnalysisService);
    expect(request).toHaveBeenLastCalledWith({ type: "inspect.minRadius", body: "b1" });
  });
});

describe("what is drawn", () => {
  it("is nothing while the answers are not there, marked as loading; the colours and the facts when both are", () => {
    const w = withAnswers(entryOf());
    expect(buildAnalysisContent(w.doc, w.view, new AnalysisStore(), { shaded: true }).statuses.get("a1")).toMatchObject({ state: "loading" });
    const built = build(w);
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready" });
    const look = built.content.surfaces[0]!.look as { kind: string; values: Float32Array; range: { lo: number; hi: number }; scale: unknown };
    expect(look.kind).toBe("scalar");
    expect(Array.from(look.values)).toEqual([2.5, 5, 10]);
    expect(look.range).toEqual({ lo: 0, hi: 10 });
    expect(look.scale).toBe(RADIUS_SCALE);
    expect(built.ranges.get("a1")).toEqual({ lo: 0, hi: 10 });
    expect(factsOf(built.statuses.get("a1")!.facts)).toMatchObject({ convex: { radius: 2.5 }, concave: { radius: 1.5 } });
  });

  it("follows the limit and the side without asking the engine again", () => {
    const w = withAnswers(entryOf());
    const values = (entry: Entry) => Array.from((build({ ...w, doc: docOf([entry]) }).content.surfaces[0]!.look as { values: Float32Array }).values);
    expect(values(entryOf({ limit: 3 }))).toEqual([2.5, 3, 3]);
    expect(values(entryOf({ side: "convex" }))).toEqual([2.5, 10, 10]);
    expect(values(entryOf({ side: "concave" }))).toEqual([10, 5, 10]);
  });

  it("counts an answer for another version of the body as not there, whichever of the two it is", () => {
    const staleRadius = withAnswers(entryOf(), [FILLET], "k0");
    const a = build(staleRadius);
    expect(a.content.surfaces).toEqual([]);
    expect(a.statuses.get("a1")).toMatchObject({ state: "loading" });
    const staleMesh = withAnswers(entryOf());
    staleMesh.store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "ready", value: surfaceAnswer([0], [0], "k0") });
    expect(build(staleMesh).statuses.get("a1")).toMatchObject({ state: "loading" });
    // A new version of the body asks for both again; nothing of the old one is drawn meanwhile except what the entry showed before.
    const asked = planRequests(staleRadius.doc, viewOf("k2"));
    expect(asked.others[0]!.key).not.toBe(staleRadius.want.key);
    expect(buildAnalysisContent(staleRadius.doc, viewOf("k2"), staleRadius.store, { shaded: true }).content.surfaces).toEqual([]);
  });

  it("says that the engine refused, with its code, whichever of the two it is", () => {
    const w = withAnswers(entryOf());
    w.store.set(RADIUS_CHANNEL, w.want.key, { state: "failed", code: "unsuitable_body", message: "mesh body" });
    expect(build(w).statuses.get("a1")).toMatchObject({ state: "failed", code: "unsuitable_body" });
    const v = withAnswers(entryOf());
    v.store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "failed", code: "unknown_body", message: "gone" });
    expect(build(v).statuses.get("a1")).toMatchObject({ state: "failed", code: "unknown_body" });
  });

  it("leaves the faces out of a wireframe but keeps the ring", () => {
    const w = withAnswers(entryOf());
    const built = buildAnalysisContent(w.doc, w.view, w.store, { shaded: false });
    expect(built.content.surfaces).toEqual([]);
    expect(built.content.guides).toHaveLength(1);
  });
});

describe("the ring", () => {
  it("lies at the smallest radius of the side that counts, and moves with the side", () => {
    const w = withAnswers(entryOf());
    expect(build(w).content.guides).toEqual([{ key: "a1:smallest", look: "ring", point: { x: 4, y: 5, z: 6 }, bodyId: "b1" }]);
    expect(build({ ...w, doc: docOf([entryOf({ side: "convex" })]) }).content.guides).toEqual([{ key: "a1:smallest", look: "ring", point: { x: 1, y: 2, z: 3 }, bodyId: "b1" }]);
  });

  it("is the same object while the place stays, and there is none on a target without a rounding", () => {
    const w = withAnswers(entryOf());
    const memo = new BuildMemo();
    const first = build(w, memo).content.guides![0];
    expect(build(w, memo).content.guides![0]).toBe(first);
    expect(build({ ...w, doc: docOf([entryOf({ limit: 3 })]) }, memo).content.guides![0]).toBe(first);
    const flat = withAnswers(entryOf(), [face({ surface: "plane" })]);
    expect(build(flat).content.guides).toBeUndefined();
    expect(build(flat).statuses.get("a1")).toMatchObject({ state: "ready" });
  });

  it("counts as content: another place is other content, the same place is the same", () => {
    const w = withAnswers(entryOf());
    const memo = new BuildMemo();
    const a = build(w, memo).content;
    expect(sameContent(a, build(w, memo).content)).toBe(true);
    expect(sameContent(a, build({ ...w, doc: docOf([entryOf({ side: "convex" })]) }, memo).content)).toBe(false);
  });
});

describe("the colours", () => {
  const lightness = (hex: string) => contrastRatio(hex, "#000000");

  it("rise in lightness from the tightest places to the limit, so they read in greyscale and for every kind of colour blindness", () => {
    for (let i = 1; i < RADIUS_STOPS.length; i++) expect(lightness(RADIUS_STOPS[i]!.colour)).toBeGreaterThan(lightness(RADIUS_STOPS[i - 1]!.colour));
    expect(RADIUS_STOPS.map((s) => s.at)).toEqual([...RADIUS_STOPS.map((s) => s.at)].sort((a, b) => a - b));
    expect(RADIUS_STOPS[0]!.at).toBe(0);
    expect(RADIUS_STOPS.at(-1)!.at).toBe(1);
  });

  it("are far apart at the two ends: at least 10:1, and at least 1.8:1 from step to step", () => {
    expect(contrastRatio(RADIUS_STOPS[0]!.colour, RADIUS_STOPS.at(-1)!.colour)).toBeGreaterThanOrEqual(10);
    for (let i = 1; i < RADIUS_STOPS.length; i++) expect(contrastRatio(RADIUS_STOPS[i]!.colour, RADIUS_STOPS[i - 1]!.colour)).toBeGreaterThanOrEqual(1.8);
  });
});

describe("the numbers", () => {
  const settings = createEmptyDocument({ rootName: "Part" }).settings;

  it("are written in the unit of the document with its decimals", () => {
    expect(lengthText(2.5, settings, false)).toBe("2.5");
    expect(lengthText(2.5, settings, true)).toBe("2,5");
    expect(lengthWithUnit(2.5, settings, true)).toBe("2,5 mm");
  });
});

describe("the words", () => {
  const text = (language: "de" | "en", key: string, params?: Record<string, string>) => formatMessage(lookup(catalogues[language], key as never), params);
  afterAll(() => i18n.setLanguage("de"));

  it("say in the sentence under the properties what it is for: whether a tool or a nozzle fits into the rounding", () => {
    const de = text("de", "main.analysis.hint.minRadius");
    for (const part of ["Fräser", "Düse", "enger gerundet", "Grenze"]) expect(de).toContain(part);
    expect(text("de", "main.analysis.kindHint.minRadius")).toContain("Werkzeug");
    const en = text("en", "main.analysis.hint.minRadius");
    for (const part of ["milling cutter", "nozzle", "more tightly", "limit"]) expect(en).toContain(part);
    expect(text("en", "main.analysis.kindHint.minRadius")).toContain("tool");
  });

  it("are there for every text of the entry in both languages, and differ between them", () => {
    const keys = ["side", "sideBoth", "sideConvex", "sideConcave", "convexWord", "concaveWord", "limit", "smallest", "smallestShort", "none", "below", "notBelow", "exact", "refined", "showPlace", "tight", "wide", "legendLabel", "note"];
    for (const key of keys) {
      const params = { radius: "1", side: "s", limit: "10", name: "n" };
      const de = text("de", `main.analysis.minRadius.${key}`, params);
      const en = text("en", `main.analysis.minRadius.${key}`, params);
      expect(de.length).toBeGreaterThan(0);
      expect(en.length).toBeGreaterThan(0);
      expect(de).not.toBe(en);
    }
  });

  const legend = (entry: Entry, status: object, decimalComma: boolean) => renderToStaticMarkup(createElement(MinRadiusLegend, { entry, range: { lo: 0, hi: entry.limit }, status, doc: docOf(), decimalComma }));
  const ready = (faces: MinRadiusFace[]) => ({ state: "ready", missing: 0, facts: radiusFacts([{ body: "b1", faces }]) });

  it("stand in the legend with the ticks up to the limit and the smallest radius, in both languages", () => {
    i18n.setLanguage("de");
    const de = legend(entryOf(), ready([FILLET, HOLE]), true);
    expect(de).toContain("0");
    expect(de).toContain("2,5");
    expect(de).toContain("≥ 10");
    expect(de).toContain("Kleinster Radius 1,5 mm (hohl)");
    expect(de).toContain(text("de", "main.analysis.minRadius.note"));
    expect(de).toContain('data-testid="analysis-legend"');
    expect(de).toContain("pointer-events-none");
    expect(de).toContain(RADIUS_STOPS[0]!.colour);
    i18n.setLanguage("en");
    const en = legend(entryOf({ side: "convex" }), ready([FILLET, HOLE]), false);
    expect(en).toContain("Smallest radius 2.5 mm (raised)");
    expect(en).toContain("≥ 10");
  });

  it("say that nothing is rounded on the side, and show nothing of the number while the engine has not answered", () => {
    i18n.setLanguage("en");
    expect(legend(entryOf(), ready([face({ surface: "plane" })]), false)).toContain(text("en", "main.analysis.minRadius.none"));
    const waiting = legend(entryOf(), { state: "loading", missing: 0 }, false);
    expect(waiting).not.toContain("Smallest radius");
    expect(waiting).not.toContain(text("en", "main.analysis.minRadius.none"));
  });

  const rows = (entry: Entry, status: object, language: "de" | "en") => {
    i18n.setLanguage(language);
    const props = { entry, status, doc: docOf(), view: viewOf(), sketches: [], decimalComma: language === "de", onSettings: () => Promise.resolve("done"), onTarget: () => Promise.resolve("done"), onPreview: () => undefined, pickMode: null, onPickMode: () => undefined };
    return renderToStaticMarkup(createElement(ui.default.Settings, props));
  };

  it("show in the properties the limit, the smallest radius with how it was found, and the button for its place", () => {
    const de = rows(entryOf(), ready([FILLET, HOLE]), "de");
    expect(de).toContain('data-testid="analysis-radius-limit"');
    expect(de).toContain('value="10"');
    expect(de).toContain("Kleinster Radius");
    expect(de).toContain("1,5 mm");
    expect(de).toContain("Das ist enger als die Grenze von 10 mm.");
    expect(de).toContain("Aus der Fläche berechnet.");
    expect(de).toContain('data-testid="analysis-show-place"');
    expect(de).toContain("Stelle zeigen");
    const en = rows(entryOf({ limit: 1 }), ready([face({ name: "f2:free", surface: "bspline", exact: false, convex: { radius: 3.25, point: { x: 0, y: 0, z: 0 } } })]), "en");
    expect(en).toContain("3.25 mm");
    expect(en).toContain("Nothing is tighter than the limit of 1 mm.");
    expect(en).toContain("Searched and refined on the free-form face");
    expect(en).toContain("Show place");
  });

  it("show no button where there is no rounding, and nothing before the answer", () => {
    expect(rows(entryOf(), ready([face({ surface: "plane" })]), "en")).not.toContain("analysis-show-place");
    expect(rows(entryOf(), { state: "loading", missing: 0 }, "en")).not.toContain("analysis-smallest");
  });
});
