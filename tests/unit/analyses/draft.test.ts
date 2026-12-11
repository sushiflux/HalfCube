// The draft angle entry (analyses/draft): the angle of a point to the pull direction, the bands round the wanted draft (three, or two for none), the direction (with
// flip, from a plane, missing), the plan, an answer that counts only for the body as it is now, the arrow, the colours (lightness, colour vision, the themes) and
// the words in both languages. No face is sorted into a kind and no parting line is made: the colours follow the angle alone.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { pullDirection } from "../../../app/src/analyses/draft/index.ts";
import { DRAFT_NOISE_DEG, DRAFT_SCALE_2, DRAFT_SCALE_3, draftAngles, draftBand, draftScaleFor, pullOf } from "../../../app/src/analyses/draft/scale.ts";
import { directionArrowStart } from "../../../app/src/analyses/common/guides.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { SurfaceAnalysis } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests, surfaceKey } from "../../../app/src/screens/main/analysis-content.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { DRAFT_COLOURS } from "../../../app/src/theme/analysis-scales.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { DraftLegend } = await load<{ DraftLegend: ComponentType<Record<string, unknown>> }>("../../../app/src/analyses/draft/Legend.tsx");

type Entry = AnalysisOf<"draft">;
const entryOf = (over: Partial<Entry> = {}): Entry => ({
  id: "a1",
  kind: "draft",
  name: "Formschräge 1",
  visible: true,
  target: { kind: "allBodies" },
  direction: { kind: "originAxis", axis: "z" },
  flip: false,
  minAngle: 1,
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

const rad = (deg: number) => (deg * Math.PI) / 180;
/** A unit normal that leans `deg` degrees out of the horizontal plane towards +Z: a wall with that draft when the part is pulled along +Z. */
const leaning = (deg: number): [number, number, number] => [Math.cos(rad(deg)), 0, Math.sin(rad(deg))];

function surfaceAnswer(meshKey: string, angles: number[]): SurfaceAnalysis {
  const normals = angles.flatMap(leaning);
  return {
    body: "b1",
    meshKey,
    revision: 2,
    accuracy: "fine",
    faces: [],
    missingFaces: [],
    positions: Float32Array.from(angles.flatMap((_, i) => [i, 0, 0])),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from([0, 1, 2]),
    triangleFace: Uint32Array.from([0]),
    k1: new Float32Array(angles.length),
    k2: new Float32Array(angles.length),
  };
}
function withAnswer(entry: Entry, angles: number[], answerKey = "k1") {
  const doc = docOf([entry]);
  const store = new AnalysisStore();
  store.setSurface(surfaceKey("b1", "k1", entry.accuracy, null), { state: "ready", value: surfaceAnswer(answerKey, angles) });
  return { doc, view: viewOf(), store };
}
const build = (w: ReturnType<typeof withAnswer>, shaded = true) => buildAnalysisContent(w.doc, w.view, w.store, { shaded });

describe("the angle of a point", () => {
  it("is 90 degrees minus the angle between its normal and the pull direction: a top face 90, a wall 0, a bottom face -90", () => {
    const values = draftAngles([0, 0, 1, 1, 0, 0, 0, 0, -1, 0, 1, 0], { x: 0, y: 0, z: 1 });
    expect(Array.from(values)).toEqual([90, 0, -90, 0]);
  });

  it("follows a leaning wall exactly and is the other way round for the other pull direction", () => {
    for (const deg of [-30, -5, -0.5, 0, 0.5, 3, 45]) {
      const n = leaning(deg);
      expect(draftAngles(n, { x: 0, y: 0, z: 1 })[0]).toBeCloseTo(deg, 4);
      expect(draftAngles(n, { x: 0, y: 0, z: -1 })[0]).toBeCloseTo(-deg, 4);
    }
  });

  it("works for any pull direction, normalised, and for normals that are not of unit length", () => {
    const d = { x: 3, y: 4, z: 0 };
    expect(draftAngles([3, 4, 0], d)[0]).toBeCloseTo(90, 4);
    expect(draftAngles([-4, 3, 0], d)[0]).toBeCloseTo(0, 4);
    expect(draftAngles([0, 0, 7], { x: 0, y: 0, z: 1 })[0]).toBeCloseTo(90, 4);
  });

  it("is 0 for a normal without a direction and for a pull direction without one, and never leaves the range of the arc sine by rounding", () => {
    expect(Array.from(draftAngles([0, 0, 0], { x: 0, y: 0, z: 1 }))).toEqual([0]);
    expect(Array.from(draftAngles([0, 0, 1], { x: 0, y: 0, z: 0 }))).toEqual([0]);
    expect(draftAngles([1e-9, 0, 1 + 1e-12], { x: 0, y: 0, z: 1 })[0]).toBeCloseTo(90, 4);
  });
});

describe("the bands", () => {
  it("are three, with their edges at minus the wanted draft and the wanted draft, in equal bands from three times each way", () => {
    const s = draftScaleFor(1);
    expect(s.scale).toBe(DRAFT_SCALE_3);
    expect(s.edges).toEqual([-1, 1]);
    expect(s.range).toEqual({ lo: -3, hi: 3 });
    // Equal bands: the edge between band 0 and 1 is at lo + width, between 1 and 2 at lo + 2 width.
    const width = (s.range.hi - s.range.lo) / 3;
    expect([s.range.lo + width, s.range.lo + 2 * width]).toEqual(s.edges);
    expect(draftScaleFor(2.5).range).toEqual({ lo: -7.5, hi: 7.5 });
    expect(draftScaleFor(89).edges).toEqual([-89, 89]);
  });

  it("are two for a wanted draft of 0, with the edge a little below 0 so a wall along the pull direction is not an undercut", () => {
    for (const none of [0, 0.001, DRAFT_NOISE_DEG / 2]) {
      const s = draftScaleFor(none);
      expect(s.scale).toBe(DRAFT_SCALE_2);
      expect(s.edges).toEqual([-DRAFT_NOISE_DEG]);
      expect((s.range.lo + s.range.hi) / 2).toBe(s.edges[0]);
    }
    expect(draftScaleFor(DRAFT_NOISE_DEG).scale).toBe(DRAFT_SCALE_3);
    expect(draftBand(-1e-6, 0)).toBe("enough");
    expect(draftBand(0, 0)).toBe("enough");
    expect(draftBand(-0.5, 0)).toBe("against");
  });

  it("put an angle on the band of the limit: below minus the draft against, between too little, from the draft on enough; the edge belongs to the band above", () => {
    expect(draftBand(-1.0001, 1)).toBe("against");
    expect(draftBand(-1, 1)).toBe("short");
    expect(draftBand(0, 1)).toBe("short");
    expect(draftBand(0.9999, 1)).toBe("short");
    expect(draftBand(1, 1)).toBe("enough");
    expect(draftBand(90, 1)).toBe("enough");
    expect(draftBand(-90, 1)).toBe("against");
  });

  it("colour a point where its value says: the value on the scale of the look falls into the band draftBand names", () => {
    for (const minAngle of [0, 1, 5]) {
      const s = draftScaleFor(minAngle);
      const bands = s.scale.kind === "bands" ? s.scale.colours.length : 0;
      for (const angle of [-90, -10, -1.5, -0.3, 0, 0.3, 1.5, 10, 90]) {
        const t = (Math.min(s.range.hi, Math.max(s.range.lo, angle)) - s.range.lo) / (s.range.hi - s.range.lo);
        const index = Math.min(bands - 1, Math.floor(t * bands));
        const names = bands === 3 ? ["against", "short", "enough"] : ["against", "enough"];
        expect(names[index]).toBe(draftBand(angle, minAngle));
      }
    }
  });

  it("are the colours of the theme module, darkest first", () => {
    expect(DRAFT_SCALE_3).toEqual({ kind: "bands", colours: [DRAFT_COLOURS.against, DRAFT_COLOURS.short, DRAFT_COLOURS.enough] });
    expect(DRAFT_SCALE_2).toEqual({ kind: "bands", colours: [DRAFT_COLOURS.against, DRAFT_COLOURS.enough] });
  });
});

describe("the pull direction", () => {
  const ctx = { doc: docOf(), view: viewOf() };

  it("starts upwards, +Z, with 1 degree wanted", () => {
    expect(rulesOf("draft").defaults()).toMatchObject({ direction: { kind: "originAxis", axis: "z" }, flip: false, minAngle: 1 });
    expect(pullDirection(ctx, entryOf())).toEqual({ x: 0, y: 0, z: 1 });
  });

  it("turns round with flip, and is the unit normal of a plane", () => {
    expect(pullDirection(ctx, entryOf({ flip: true }))).toEqual({ x: -0, y: -0, z: -1 });
    expect(pullDirection(ctx, entryOf({ direction: { kind: "originAxis", axis: "x" } }))).toEqual({ x: 1, y: 0, z: 0 });
    const plane = pullDirection(ctx, entryOf({ direction: { kind: "originPlane", plane: "xz" } }));
    expect(plane && Math.hypot(plane.x, plane.y, plane.z)).toBeCloseTo(1, 12);
  });

  it("is not there for what the model does not have, and for a vector without a length", () => {
    expect(pullDirection(ctx, entryOf({ direction: { kind: "bodyEdge", edge: { body: "gone", edge: "e" } } }))).toBeNull();
    expect(pullOf({ x: 0, y: 0, z: 0 }, false)).toBeNull();
    expect(pullOf({ x: 0, y: 0, z: Number.NaN }, false)).toBeNull();
    expect(pullOf({ x: 0, y: 0, z: 5 }, true)).toEqual({ x: -0, y: -0, z: -1 });
  });
});

describe("the plan", () => {
  it("asks for the analysis mesh of each body of the target and for nothing else; the engine reads no direction", () => {
    const plan = planRequests(docOf([entryOf()]), viewOf());
    expect(plan.surfaces.map((w) => w.request.body)).toEqual(["b1"]);
    expect(plan.others).toEqual([]);
  });

  it("asks for nothing while the direction is missing or the eye is off", () => {
    const none = { surfaces: [], combs: [], others: [] };
    expect(planRequests(docOf([entryOf({ direction: { kind: "bodyEdge", edge: { body: "gone", edge: "e" } } })]), viewOf())).toEqual(none);
    expect(planRequests(docOf([entryOf({ visible: false })]), viewOf())).toEqual(none);
  });

  it("asks again for another accuracy or another version of the body, but not for another direction, wanted draft or name: those only change the colours", () => {
    const keyOf = (entry: Entry, v = viewOf()) => planRequests(docOf([entry]), v).surfaces[0]!.key;
    const base = keyOf(entryOf());
    expect(keyOf(entryOf({ accuracy: "veryFine" }))).not.toBe(base);
    expect(keyOf(entryOf(), viewOf("k2"))).not.toBe(base);
    expect(keyOf(entryOf({ flip: true, minAngle: 5, name: "x", showEdges: false, direction: { kind: "originAxis", axis: "y" } }))).toBe(base);
  });
});

describe("what is drawn", () => {
  it("is nothing while the answer is not there, marked as loading; the colours of the angles when it is", () => {
    const w = withAnswer(entryOf(), [0, 5, -5]);
    expect(buildAnalysisContent(w.doc, w.view, new AnalysisStore(), { shaded: true }).statuses.get("a1")).toMatchObject({ state: "loading" });
    const built = build(w);
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready" });
    const look = built.content.surfaces[0]!.look as { kind: string; values: Float32Array; range: { lo: number; hi: number }; scale: unknown };
    expect(look.kind).toBe("scalar");
    expect(Array.from(look.values).map((v) => Math.round(v * 1e4) / 1e4)).toEqual([0, 5, -5]);
    expect(look.range).toEqual({ lo: -3, hi: 3 });
    expect(look.scale).toBe(DRAFT_SCALE_3);
    expect(built.ranges.get("a1")).toEqual({ lo: -3, hi: 3 });
  });

  it("follows flip and the wanted draft without asking the engine again: the same answer gives other colours", () => {
    const w = withAnswer(entryOf(), [10]);
    const values = (entry: Entry) => {
      const w2 = { ...w, doc: docOf([entry]) };
      return Array.from((build(w2).content.surfaces[0]!.look as { values: Float32Array }).values);
    };
    expect(values(entryOf())[0]).toBeCloseTo(10, 3);
    expect(values(entryOf({ flip: true }))[0]).toBeCloseTo(-10, 3);
    const none = build({ ...w, doc: docOf([entryOf({ minAngle: 0 })]) }).content.surfaces[0]!.look as { scale: unknown };
    expect(none.scale).toBe(DRAFT_SCALE_2);
  });

  it("counts an answer for another version of the body as not there", () => {
    const stale = withAnswer(entryOf(), [0, 5, -5], "k0");
    const built = build(stale);
    expect(built.content.surfaces).toEqual([]);
    expect(built.statuses.get("a1")).toMatchObject({ state: "loading" });
  });

  it("says that the engine refused, with its code", () => {
    const w = withAnswer(entryOf(), [0]);
    w.store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "failed", code: "unknown_body", message: "gone" });
    expect(build(w).statuses.get("a1")).toMatchObject({ state: "failed", code: "unknown_body" });
  });

  it("draws nothing and says so while the direction is missing: no arrow either", () => {
    const gone = entryOf({ direction: { kind: "bodyEdge", edge: { body: "gone", edge: "e" } } });
    const built = buildAnalysisContent(docOf([gone]), viewOf(), new AnalysisStore(), { shaded: true });
    expect(built.statuses.get("a1")).toMatchObject({ state: "empty" });
    expect(built.content.surfaces).toEqual([]);
    expect(built.content.guides ?? []).toEqual([]);
  });

  it("makes the same colours again only when something they depend on changed", () => {
    const w = withAnswer(entryOf(), [0, 5, -5]);
    const memo = new BuildMemo();
    const surface = (doc: HalfCubeDocument) => buildAnalysisContent(doc, w.view, w.store, { shaded: true }, memo).content.surfaces[0];
    const first = surface(w.doc);
    expect(surface(w.doc)).toBe(first);
    // Another wanted draft or the other way round: the colours are made again from the same answer.
    expect(surface(docOf([entryOf({ minAngle: 2 })]))).not.toBe(first);
    expect(surface(docOf([entryOf({ minAngle: 2, flip: true })]))).not.toBe(first);
  });
});

describe("the arrow", () => {
  it("lies along the pull direction at the side of the part the part leaves on, and turns with flip", () => {
    const up = build(withAnswer(entryOf(), [0])).content.guides!;
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ key: "a1:pull", look: "arrow", point: { x: 0.5, y: 0.5, z: 1 }, direction: { x: 0, y: 0, z: 1 } });
    const down = build(withAnswer(entryOf({ flip: true }), [0])).content.guides!;
    expect(down[0]).toMatchObject({ point: { x: 0.5, y: 0.5, z: 0 }, direction: { x: -0, y: -0, z: -1 } });
  });

  it("is the same object while nothing it depends on changes, another one when the direction does", () => {
    const w = withAnswer(entryOf(), [0]);
    const memo = new BuildMemo();
    const arrow = (doc: HalfCubeDocument) => buildAnalysisContent(doc, w.view, w.store, { shaded: true }, memo).content.guides![0];
    const first = arrow(w.doc);
    expect(arrow(w.doc)).toBe(first);
    expect(arrow(docOf([entryOf({ flip: true })]))).not.toBe(first);
  });

  it("starts where a ray from the middle leaves the box", () => {
    const box = [{ bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 4, y: 2, z: 10 } } }];
    expect(directionArrowStart(box, { x: 0, y: 0, z: 1 })).toEqual({ x: 2, y: 1, z: 10 });
    expect(directionArrowStart(box, { x: 0, y: 0, z: -1 })).toEqual({ x: 2, y: 1, z: 0 });
  });
});

describe("the colours", () => {
  const { against, short, enough } = DRAFT_COLOURS;

  it("rise in lightness from the undercut to enough draft, each step at least 3:1, so they are told apart in greyscale", () => {
    expect(contrastRatio(against, short)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(short, enough)).toBeGreaterThanOrEqual(3);
  });

  // Colour-vision simulations on linear RGB (the matrices of Machado, Oliveira and Fernandes, full severity).
  const MATRICES = {
    protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
    deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
    tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
  } as const;
  const toLinear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  const toByte = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  };
  const simulate = (hex: string, m: readonly (readonly number[])[]) => {
    const n = parseInt(hex.slice(1), 16);
    const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(toLinear);
    return `#${m.map((row) => toByte(row.reduce((sum, k, i) => sum + k * lin[i]!, 0)).toString(16).padStart(2, "0")).join("")}`;
  };
  for (const [kind, matrix] of Object.entries(MATRICES)) {
    it(`stay at least 2.5:1 apart step by step for ${kind}`, () => {
      expect(contrastRatio(simulate(against, matrix), simulate(short, matrix))).toBeGreaterThanOrEqual(2.5);
      expect(contrastRatio(simulate(short, matrix), simulate(enough, matrix))).toBeGreaterThanOrEqual(2.5);
    });
  }

  for (const theme of themes) {
    for (const mode of modes) {
      it(`keep at least two of the three bands clear (1.3:1) of the 3D view and the surface: ${theme.key}, ${mode}`, () => {
        // The lightest and the darkest band cannot both be clear of both a white and a black view (no colour is): the middle one and one end always are.
        const t = theme.tokens[mode];
        for (const background of [t.surface, t.viewport, t.viewport2]) {
          const clear = [against, short, enough].filter((c) => contrastRatio(c, background) >= 1.3);
          expect(clear.length).toBeGreaterThanOrEqual(2);
        }
      });
    }
  }
});

describe("the words", () => {
  const text = (language: "de" | "en", key: string, params?: Record<string, string>) => formatMessage(lookup(catalogues[language], key as never), params);
  afterAll(() => i18n.setLanguage("de"));

  it("say in the sentence under the properties what it is for: whether the part comes out of its mould", () => {
    const de = text("de", "main.analysis.hint.draft");
    for (const part of ["aus seiner Form ziehen", "Zugrichtung"]) expect(de).toContain(part);
    expect(text("de", "main.analysis.kindHint.draft")).toContain("aus seiner Form ziehen");
    expect(text("en", "main.analysis.hint.draft")).toContain("pulled out of its mould");
    expect(text("en", "main.analysis.kindHint.draft")).toContain("pulled out of its mould");
  });

  it("are there for every text of the entry in both languages, and differ between them", () => {
    for (const key of ["direction", "minAngle", "enough", "short", "against", "between", "legendLabel", "note"]) {
      const de = text("de", `main.analysis.draft.${key}`, { from: "a", to: "b", name: "n", angle: "1°" });
      const en = text("en", `main.analysis.draft.${key}`, { from: "a", to: "b", name: "n", angle: "1°" });
      expect(de.length).toBeGreaterThan(0);
      expect(en.length).toBeGreaterThan(0);
      expect(de).not.toBe(en);
    }
  });

  it("stand in the legend next to the colours, in both languages: three rows with the angles, two for no draft", () => {
    for (const language of ["de", "en"] as const) {
      i18n.setLanguage(language);
      const three = renderToStaticMarkup(createElement(DraftLegend, { entry: entryOf(), range: { lo: -3, hi: 3 }, status: { state: "ready", missing: 0 }, doc: docOf(), decimalComma: language === "de" }));
      for (const key of ["enough", "short", "against", "note"]) expect(three).toContain(text(language, `main.analysis.draft.${key}`));
      expect(three).toContain("≥ 1°");
      expect(three).toContain("&lt; −1°");
      expect(three).toContain('data-testid="analysis-legend"');
      expect(three).toContain("pointer-events-none");
      for (const colour of Object.values(DRAFT_COLOURS)) expect(three.toLowerCase()).toContain(colour);
      const two = renderToStaticMarkup(createElement(DraftLegend, { entry: entryOf({ minAngle: 0 }), range: { lo: -0.02, hi: 0 }, status: { state: "ready", missing: 0 }, doc: docOf(), decimalComma: language === "de" }));
      expect(two).not.toContain(text(language, "main.analysis.draft.short"));
      expect(two).toContain("≥ 0°");
    }
  });

  it("write the decimal comma in German and the point in English", () => {
    i18n.setLanguage("de");
    const de = renderToStaticMarkup(createElement(DraftLegend, { entry: entryOf({ minAngle: 2.5 }), range: { lo: -7.5, hi: 7.5 }, status: { state: "ready", missing: 0 }, doc: docOf(), decimalComma: true }));
    expect(de).toContain("2,5°");
    i18n.setLanguage("en");
    const en = renderToStaticMarkup(createElement(DraftLegend, { entry: entryOf({ minAngle: 2.5 }), range: { lo: -7.5, hi: 7.5 }, status: { state: "ready", missing: 0 }, doc: docOf(), decimalComma: false }));
    expect(en).toContain("2.5°");
  });
});
