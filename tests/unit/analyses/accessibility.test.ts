// The accessibility entry (analyses/accessibility): the direction it looks along (with flip), the bodies that can cover the target (what is shown, nothing
// else), the request and its key, an answer that counts only for the body as it is now and is drawn on the triangles it brings, the two colours and the share
// of the area, the arrow, and the words in both languages (what it is for, and that it looks at straight lines only).
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ACCESS_CHANNEL, accessAnswer, accessKey, accessWant, obstaclesOf, viewDirection, type AccessAnswer } from "../../../app/src/analyses/accessibility/request.ts";
import { ACCESSIBILITY_RANGE, ACCESSIBILITY_SCALE, accessibilityValues, factsOf, freeShareOf, percentText } from "../../../app/src/analyses/accessibility/scale.ts";
import { directionArrowStart } from "../../../app/src/analyses/common/guides.ts";
import { surfaceAsks } from "../../../app/src/analyses/common/surfaces.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AccessibilityResult } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests, surfaceKey } from "../../../app/src/screens/main/analysis-content.ts";
import { ACCESSIBILITY_COLOURS } from "../../../app/src/theme/analysis-colours.ts";

// The legend is loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { AccessibilityLegend } = await load<{ AccessibilityLegend: ComponentType<Record<string, unknown>> }>("../../../app/src/analyses/accessibility/Legend.tsx");

type Entry = AnalysisOf<"accessibility">;

const entryOf = (over: Partial<Entry> = {}): Entry => ({
  id: "a1",
  kind: "accessibility",
  name: "Zugänglichkeit 1",
  visible: true,
  target: { kind: "allBodies" },
  direction: { kind: "originAxis", axis: "z" },
  flip: false,
  accuracy: "fine",
  showEdges: true,
  ...over,
});

interface BodySpec {
  id: string;
  visible?: boolean;
}
function docOf(bodies: BodySpec[], entries: Analysis[] = []): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ id: "root", name: "Part", bodies: bodies.map((b) => ({ id: b.id, name: b.id, createdBy: "f2", visible: b.visible ?? true })) }], timeline: [], analyses: entries };
}

const body = (id: string, meshKey: string, over: Record<string, unknown> = {}) => ({
  id,
  featureId: "f2",
  meshKey,
  preview: false,
  volume: 1,
  area: 1,
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  faces: [{ name: "f2:end", surface: "plane", triangleStart: 0, triangleCount: 0 }],
  edges: [],
  mesh: { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0), triangleFace: new Uint32Array(0), edgePoints: new Float32Array(0) },
  ...over,
});
const viewOf = (...bodies: ReturnType<typeof body>[]): ModelView => ({ revision: 2, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies }) as unknown as ModelView;

/**
 * The answer for a square of 4 x 1 mm seen from above, the first millimetre free: two triangles on each side of the border, whose two points are there twice. It is cut where
 * the mesh of the body has no edge, which is why it has to be drawn on its own triangles.
 */
const accessAnswerOf = (bodyId: string, meshKey: string, over: Partial<AccessAnswer> = {}): AccessAnswer => ({
  body: bodyId,
  meshKey,
  revision: 2,
  missingFaces: [],
  positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 4, 0, 0, 4, 1, 0, 1, 1, 0]),
  normals: Float32Array.from(Array.from({ length: 8 }, () => [0, 0, 1]).flat()),
  indices: Uint32Array.from([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
  free: Uint8Array.from([1, 1, 1, 1, 0, 0, 0, 0]),
  freeArea: 1,
  coveredArea: 3,
  ...over,
});

/** One body b1 with its entry and the accessibility answer in the store; `answerKey` is the version of the body the answer was made for. */
function withAnswers(entry: Entry, over: Partial<AccessAnswer> = {}, answerKey = "k1") {
  const doc = docOf([{ id: "b1" }], [entry]);
  const view = viewOf(body("b1", "k1"));
  const plan = planRequests(doc, view);
  const store = new AnalysisStore();
  const want = plan.others.find((w) => w.channel === ACCESS_CHANNEL)!;
  store.set(ACCESS_CHANNEL, want.key, { state: "ready", value: accessAnswerOf("b1", answerKey, over) });
  return { doc, view, store, plan, want };
}
const build = (w: ReturnType<typeof withAnswers>, shaded = true) => buildAnalysisContent(w.doc, w.view, w.store, { shaded });

describe("the direction", () => {
  const ctx = { doc: docOf([{ id: "b1" }]), view: viewOf(body("b1", "k1")) };

  it("is the stored axis, from above at the start, and the other way round with flip", () => {
    expect(rulesOf("accessibility").defaults()).toMatchObject({ direction: { kind: "originAxis", axis: "z" }, flip: false });
    expect(viewDirection(ctx, entryOf())).toEqual({ x: 0, y: 0, z: 1 });
    expect(viewDirection(ctx, entryOf({ flip: true }))).toEqual({ x: 0, y: 0, z: -1 });
    expect(viewDirection(ctx, entryOf({ direction: { kind: "originAxis", axis: "x" }, flip: true }))).toEqual({ x: -1, y: 0, z: 0 });
  });

  it("is the normal of a plane, and is not there for what the model does not have", () => {
    const plane = viewDirection(ctx, entryOf({ direction: { kind: "originPlane", plane: "xz" } }));
    expect(plane && Math.hypot(plane.x, plane.y, plane.z)).toBeCloseTo(1, 12);
    expect(viewDirection(ctx, entryOf({ direction: { kind: "bodyEdge", edge: { body: "gone", edge: "e" } } }))).toBeNull();
  });
});

describe("the bodies that can cover", () => {
  const doc = docOf([{ id: "b1" }, { id: "b2", visible: false }, { id: "b3" }, { id: "b4" }]);
  const view = viewOf(body("b1", "k1"), body("b2", "k2"), body("b3", "k3"), body("b4", "k4", { preview: true }));

  it("are the other bodies that are shown and built: not the target itself, not one with its eye off, not a preview", () => {
    expect(obstaclesOf({ doc, view }, "b1").map((b) => b.id)).toEqual(["b3"]);
    expect(obstaclesOf({ doc, view }, "b3").map((b) => b.id)).toEqual(["b1"]);
  });

  it("follow the eye: showing a hidden body changes what is asked, hiding it again changes it back", () => {
    const keyWith = (bodies: BodySpec[]) => planRequests(docOf(bodies, [entryOf()]), view).others.find((w) => w.key.startsWith("b1|"))!.key;
    const hidden = keyWith([{ id: "b1" }, { id: "b2", visible: false }, { id: "b3" }]);
    const shown = keyWith([{ id: "b1" }, { id: "b2" }, { id: "b3" }]);
    expect(shown).not.toBe(hidden);
    expect(shown).toContain("b2@k2");
    expect(hidden).not.toContain("b2@");
    expect(keyWith([{ id: "b1" }, { id: "b2", visible: false }, { id: "b3" }])).toBe(hidden);
  });
});

describe("the plan", () => {
  it("asks for the accessibility of each body of the target and for no analysis mesh, and for nothing while the direction is missing or the eye is off", () => {
    const plan = planRequests(docOf([{ id: "b1" }, { id: "b2" }], [entryOf()]), viewOf(body("b1", "k1"), body("b2", "k2")));
    // The answer brings the triangles it is drawn on; meshing the body a second time would only cost time.
    expect(plan.surfaces).toEqual([]);
    expect(plan.others.map((w) => w.key.split("|")[0])).toEqual(["b1", "b2"]);
    expect(plan.others.map((w) => w.channel)).toEqual([ACCESS_CHANNEL, ACCESS_CHANNEL]);
    const gone = entryOf({ direction: { kind: "bodyEdge", edge: { body: "gone", edge: "e" } } });
    const none = { surfaces: [], combs: [], others: [] };
    expect(planRequests(docOf([{ id: "b1" }], [gone]), viewOf(body("b1", "k1")))).toEqual(none);
    expect(planRequests(docOf([{ id: "b1" }], [entryOf({ visible: false })]), viewOf(body("b1", "k1")))).toEqual(none);
  });

  it("names direction, flip, accuracy, faces, the version of the body and the version of every body that covers it", () => {
    const view = viewOf(body("b1", "k1"), body("b2", "k2"));
    const keyOf = (entry: Entry, v: ModelView = view) => planRequests(docOf([{ id: "b1" }, { id: "b2" }], [entry]), v).others[0]!.key;
    const base = keyOf(entryOf());
    expect(keyOf(entryOf({ flip: true }))).not.toBe(base);
    expect(keyOf(entryOf({ direction: { kind: "originAxis", axis: "x" } }))).not.toBe(base);
    expect(keyOf(entryOf({ accuracy: "veryFine" }))).not.toBe(base);
    expect(keyOf(entryOf({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } }))).not.toBe(base);
    expect(keyOf(entryOf(), viewOf(body("b1", "k1"), body("b2", "k2-new")))).not.toBe(base);
    expect(keyOf(entryOf(), viewOf(body("b1", "k1-new"), body("b2", "k2")))).not.toBe(base);
    // How the entry is named or whether it draws its edges changes nothing about what is asked.
    expect(keyOf(entryOf({ name: "Other", showEdges: false }))).toBe(base);
    // A direction that is written as -0 asks the same.
    const [ask] = surfaceAsks({ doc: docOf([{ id: "b1" }]), view: viewOf(body("b1", "k1")) }, entryOf());
    expect(accessKey(ask!, "fine", { x: -0, y: 0, z: 1 }, [])).toBe(accessKey(ask!, "fine", { x: 0, y: 0, z: 1 }, []));
  });

  it("sends the faces, the covering bodies, the direction and the accuracy, and reads the bytes of the answer", async () => {
    const doc = docOf([{ id: "b1" }, { id: "b2" }]);
    const view = viewOf(body("b1", "k1"), body("b2", "k2"));
    const entry = entryOf({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] }, accuracy: "veryFine" });
    const [ask] = surfaceAsks({ doc: { ...doc, analyses: [entry] }, view }, entry);
    const want = accessWant(ask!, entry, { x: 0, y: 0, z: -1 }, obstaclesOf({ doc, view }, "b1"));
    const { message, payload } = encoded();
    const request = vi.fn<AnalysisService["request"]>(() => Promise.resolve({ message, payload }) as never);
    const signal = new AbortController().signal;
    const answer = await want.ask({ request } as unknown as AnalysisService, signal);
    // With the notice "the engine is computing", which can cancel it, and stopped when no entry needs it any more.
    expect(request).toHaveBeenCalledWith(
      { type: "analysis.accessibility", body: "b1", faces: ["f2:end"], obstacles: ["b2"], direction: { x: 0, y: 0, z: -1 }, accuracy: "veryFine" },
      { busy: { kind: "other" }, signal },
    );
    expect(Array.from(answer.free)).toEqual([1, 1, 0]);
    expect(Array.from(answer.positions)).toEqual([0, 0, 0, 5, 0, 0, 0, 5, 0]);
    expect(Array.from(answer.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(Array.from(answer.indices)).toEqual([0, 1, 2]);
    expect(answer).toMatchObject({ body: "b1", meshKey: "k1", revision: 5, freeArea: 2.5, coveredArea: 10 });
  });

  it("refuses an answer whose bytes do not fit its points or its payload", () => {
    const { message, payload } = encoded();
    const withMesh = (over: object) => ({ ...message, mesh: { ...message.mesh, ...over } });
    expect(() => accessAnswer(withMesh({ free: { offset: 84, byteLength: 2 } }), payload)).toThrow("2 accessibility values for 3 points");
    expect(() => accessAnswer(withMesh({ free: { offset: 86, byteLength: 3 } }), payload)).toThrow("payload has 88 bytes");
    expect(() => accessAnswer(withMesh({ indices: { offset: 80, byteLength: 12 } }), payload)).toThrow("indices of the accessibility of body b1");
    expect(accessAnswer(message, payload).free).toHaveLength(3);
  });
});

/** An accessibilityResult with one triangle as the engine sends it: the buffers one after the other in the payload. */
function encoded(): { message: AccessibilityResult; payload: ArrayBuffer } {
  const payload = new ArrayBuffer(88);
  new Float32Array(payload, 0, 18).set([0, 0, 0, 5, 0, 0, 0, 5, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  new Uint32Array(payload, 72, 3).set([0, 1, 2]);
  new Uint8Array(payload, 84, 3).set([1, 1, 0]);
  const mesh = {
    vertexCount: 3,
    triangleCount: 1,
    origin: { x: 0, y: 0, z: 0 },
    positions: { offset: 0, byteLength: 36 },
    normals: { offset: 36, byteLength: 36 },
    indices: { offset: 72, byteLength: 12 },
    free: { offset: 84, byteLength: 3 },
  };
  const message: AccessibilityResult = {
    type: "accessibilityResult", replyTo: 1, body: "b1", meshKey: "k1", revision: 5, accuracy: "veryFine", obstacles: [], missingFaces: [], mesh, freeArea: 2.5, coveredArea: 10, borderTolerance: 0.001, timeMs: 1,
  };
  return { message, payload };
}

describe("what is drawn", () => {
  it("is nothing while the answer is not there, with the entry marked as loading; then the triangles of the answer in their colours", () => {
    const w = withAnswers(entryOf());
    const empty = buildAnalysisContent(w.doc, w.view, new AnalysisStore(), { shaded: true });
    expect(empty.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(empty.content.surfaces).toEqual([]);

    const built = build(w);
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready" });
    expect(built.content.surfaces).toHaveLength(1);
    expect(built.content.surfaces[0]).toMatchObject({ bodyId: "b1", look: { kind: "scalar", range: ACCESSIBILITY_RANGE, scale: ACCESSIBILITY_SCALE } });
    const answer = (w.store.get(ACCESS_CHANNEL, w.want.key) as { value: AccessAnswer }).value;
    const surface = built.content.surfaces[0]!;
    expect(surface.positions).toBe(answer.positions);
    expect(surface.normals).toBe(answer.normals);
    expect(surface.indices).toBe(answer.indices);
    expect(Array.from((surface.look as { values: Float32Array }).values)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(built.ranges.get("a1")).toEqual(ACCESSIBILITY_RANGE);
  });

  it("gives the share of the area that can be reached, as the engine measured it", () => {
    const share = (freeArea: number, coveredArea: number) => factsOf(build(withAnswers(entryOf(), { freeArea, coveredArea })).statuses.get("a1")!.facts)!.freeShare;
    expect(share(1, 3)).toBe(0.25);
    expect(share(0, 4)).toBe(0);
    expect(share(4, 0)).toBe(1);
  });

  it("leaves the analysis mesh of the other kinds alone: one that is in the store is not drawn on", () => {
    const w = withAnswers(entryOf());
    const other = { state: "ready", value: { ...accessAnswerOf("b1", "k1"), positions: new Float32Array(9), indices: new Uint32Array(3) } } as never;
    w.store.setSurface(surfaceKey("b1", "k1", "fine", null), other);
    expect(build(w).content.surfaces[0]!.positions).toHaveLength(24);
  });

  it("counts an answer for another version of the body as not there: it is asked again, nothing wrong is drawn", () => {
    const stale = withAnswers(entryOf(), {}, "k0");
    // The answer sits under the key of the version k1, but says it was made for k0: the content must not use it.
    const built = build(stale);
    expect(built.content.surfaces.length === 0 || built.statuses.get("a1")!.state !== "ready").toBe(true);
    const asked = planRequests(stale.doc, viewOf(body("b1", "k2")));
    expect(asked.others[0]!.key).not.toBe(stale.want.key);
    // Under the key of the new version nothing is there yet.
    const fresh = buildAnalysisContent(stale.doc, viewOf(body("b1", "k2")), stale.store, { shaded: true });
    expect(fresh.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(fresh.content.surfaces).toEqual([]);
  });

  it("says that the engine refused, with its code", () => {
    const w = withAnswers(entryOf());
    w.store.set(ACCESS_CHANNEL, w.want.key, { state: "failed", code: "unknown_body", message: "gone" });
    expect(build(w).statuses.get("a1")).toMatchObject({ state: "failed", code: "unknown_body" });
  });

  it("leaves the faces out of a wireframe but keeps the arrow", () => {
    const built = build(withAnswers(entryOf()), false);
    expect(built.content.surfaces).toEqual([]);
    expect(built.content.guides).toHaveLength(1);
  });

  it("draws nothing and says so while the direction is missing: no arrow either", () => {
    const gone = entryOf({ direction: { kind: "bodyEdge", edge: { body: "gone", edge: "e" } } });
    const built = buildAnalysisContent(docOf([{ id: "b1" }], [gone]), viewOf(body("b1", "k1")), new AnalysisStore(), { shaded: true });
    expect(built.statuses.get("a1")).toMatchObject({ state: "empty" });
    expect(built.content.surfaces).toEqual([]);
    expect(built.content.guides ?? []).toEqual([]);
  });
});

describe("the arrow", () => {
  const bodies = [{ bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2, z: 10 } } }];

  it("starts where a ray from the middle along the direction leaves the box, so it shows the side that is looked at from", () => {
    expect(directionArrowStart(bodies, { x: 0, y: 0, z: 1 })).toEqual({ x: 2, y: 1, z: 10 });
    expect(directionArrowStart(bodies, { x: 0, y: 0, z: -1 })).toEqual({ x: 2, y: 1, z: 0 });
    expect(directionArrowStart(bodies, { x: 1, y: 0, z: 0 })).toEqual({ x: 4, y: 1, z: 5 });
    const tilted = directionArrowStart(bodies, { x: 0.6, y: 0, z: 0.8 });
    // The box is left through the side face at x = 4 first: 2 along x at 0.6 per unit.
    expect(tilted.x).toBeCloseTo(4, 9);
    expect(tilted.z).toBeCloseTo(5 + 0.8 * (2 / 0.6), 9);
  });

  it("covers all bodies of the target together", () => {
    const two = [...bodies, { bbox: { min: { x: 10, y: 0, z: 0 }, max: { x: 20, y: 2, z: 30 } } }];
    expect(directionArrowStart(two, { x: 0, y: 0, z: 1 })).toEqual({ x: 10, y: 1, z: 30 });
  });

  it("points along the direction of the entry, from the side that is looked at from, and turns with flip", () => {
    expect(build(withAnswers(entryOf())).content.guides).toEqual([{ key: "a1:direction", look: "arrow", point: [0.5, 0.5, 1], direction: [0, 0, 1], bodyId: "b1" }]);
    expect(build(withAnswers(entryOf({ flip: true }))).content.guides).toEqual([{ key: "a1:direction", look: "arrow", point: [0.5, 0.5, 0], direction: [0, 0, -1], bodyId: "b1" }]);
  });
});

describe("the colours and the numbers", () => {
  it("two bands: the value 0 is covered, 1 is free, read without blending", () => {
    expect(ACCESSIBILITY_SCALE).toEqual({ kind: "bands", colours: [ACCESSIBILITY_COLOURS.covered, ACCESSIBILITY_COLOURS.free] });
    expect(ACCESSIBILITY_RANGE).toEqual({ lo: -0.5, hi: 1.5 });
    expect(Array.from(accessibilityValues(Uint8Array.from([0, 1, 1, 0])))).toEqual([0, 1, 1, 0]);
    expect(Array.from(accessibilityValues(Uint8Array.from([2, 255])))).toEqual([1, 1]);
  });

  it("the share of the free area and its text: whole percentages, never 0 % or 100 % for a part", () => {
    // Over all bodies together: a large body counts for more than a small one.
    expect(freeShareOf([{ freeArea: 3, coveredArea: 1 }])).toBe(0.75);
    expect(freeShareOf([{ freeArea: 1, coveredArea: 0 }, { freeArea: 0, coveredArea: 9 }])).toBe(0.1);
    expect(freeShareOf([])).toBe(0);
    expect(percentText(0)).toBe("0 %");
    expect(percentText(1)).toBe("100 %");
    expect(percentText(0.004)).toBe("< 1 %");
    expect(percentText(0.996)).toBe("> 99 %");
    expect(percentText(0.784)).toBe("78 %");
    expect(factsOf({ freeShare: Number.NaN })).toBeNull();
    expect(factsOf(undefined)).toBeNull();
  });
});

describe("the words", () => {
  const text = (language: "de" | "en", key: string, params?: Record<string, string>) => formatMessage(lookup(catalogues[language], key as never), params);
  afterAll(() => i18n.setLanguage("de"));

  it("say in the sentence under the properties what it is for, and that only straight lines are looked at, not the thickness of the tool", () => {
    const de = text("de", "main.analysis.hint.accessibility");
    for (const part of ["gerades Werkzeug", "Fräser", "Schraubendreher", "nur gerade Linien", "nicht die Dicke des Werkzeugs"]) expect(de).toContain(part);
    const en = text("en", "main.analysis.hint.accessibility");
    for (const part of ["straight tool", "milling cutter", "screwdriver", "Only straight lines", "not the thickness of the tool"]) expect(en).toContain(part);
  });

  it("are there for every text of the entry in both languages, and differ between them", () => {
    for (const key of ["direction", "free", "covered", "share", "note", "legendLabel", "legendLabelPlain"]) {
      const de = text("de", `main.analysis.access.${key}`);
      const en = text("en", `main.analysis.access.${key}`);
      expect(de.length).toBeGreaterThan(0);
      expect(en.length).toBeGreaterThan(0);
      expect(de).not.toBe(en);
    }
  });

  it("stand in the legend next to the two colours, in both languages: the words first, the share beside them", () => {
    const status = { state: "ready", missing: 0, facts: { freeShare: 0.784 } };
    for (const language of ["de", "en"] as const) {
      i18n.setLanguage(language);
      const html = renderToStaticMarkup(createElement(AccessibilityLegend, { entry: entryOf(), range: ACCESSIBILITY_RANGE, status, doc: docOf([]), decimalComma: language === "de" }));
      for (const key of ["free", "covered", "note"]) expect(html).toContain(text(language, `main.analysis.access.${key}`));
      expect(html).toContain("78 %");
      expect(html).toContain("22 %");
      expect(html).toContain('data-testid="analysis-legend"');
      expect(html).toContain("pointer-events-none");
      // The colours are swatches only: the words and the numbers carry the meaning.
      expect(html.toLowerCase()).toContain(ACCESSIBILITY_COLOURS.free);
      expect(html.toLowerCase()).toContain(ACCESSIBILITY_COLOURS.covered);
    }
  });

  it("show no share while there is none, and still the words", () => {
    i18n.setLanguage("en");
    const html = renderToStaticMarkup(createElement(AccessibilityLegend, { entry: entryOf(), range: ACCESSIBILITY_RANGE, status: { state: "loading", missing: 0 }, doc: docOf([]), decimalComma: false }));
    expect(html).toContain("Reachable");
    expect(html).toContain("Hidden");
    expect(html).not.toContain("%");
  });
});
