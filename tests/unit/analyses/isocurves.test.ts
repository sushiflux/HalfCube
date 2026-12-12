// The isocurves entry (analyses/isocurves): the request and its key, the answer's buffers and the split of the lines by direction, what is drawn per direction
// and body, an answer that counts only for the body as it is now, the setting's limits, the line kinds of the theme and the words in both languages.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import { askIsocurves, isocurveAnalysis, isocurveSegments, type IsocurveAnalysis } from "../../../app/src/analyses/isocurves/answer.ts";
import { ISOCURVES_CHANNEL, isocurveAsks, isocurveKey } from "../../../app/src/analyses/isocurves/content.ts";
import { analysisOf } from "../../../app/src/analyses/registry.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { IsocurvesResult } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, BuildMemo, buildAnalysisContent, planRequests } from "../../../app/src/screens/main/analysis-content.ts";

type Entry = AnalysisOf<"isocurves">;

const entryOf = (over: Partial<Entry> = {}): Entry => ({ id: "a1", kind: "isocurves", name: "Isokurven 1", visible: true, target: { kind: "allBodies" }, count: 10, ...over });

function docOf(bodies: string[], entries: Analysis[] = []): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ id: "root", name: "Part", bodies: bodies.map((id) => ({ id, name: id, createdBy: "f2", visible: true })) }], timeline: [], analyses: entries };
}
const body = (id: string, meshKey: string) => ({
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
});
const viewOf = (...bodies: ReturnType<typeof body>[]): ModelView => ({ revision: 2, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies }) as unknown as ModelView;

/**
 * Two faces. Face A has two lines along u (2 and 3 points) and one along v (2 points); face B has one line along u (2 points) and two along v (2 points each).
 * Points are numbered so that every one can be told by its x.
 */
function answer(meshKey = "k1", body = "b1"): IsocurveAnalysis {
  const lengths = [2, 3, 2, 2, 2, 2];
  const starts = [0];
  for (const n of lengths) starts.push(starts[starts.length - 1]! + n);
  const pointCount = starts[starts.length - 1]!;
  const points = new Float32Array(pointCount * 3);
  for (let p = 0; p < pointCount; p++) points.set([p, 0, 0], p * 3);
  return {
    body,
    meshKey,
    revision: 2,
    count: 10,
    faces: [
      { name: "f2:end", lineStart: 0, lineCount: 3, uLineCount: 2 },
      { name: "f2:side", lineStart: 3, lineCount: 3, uLineCount: 1 },
    ],
    missingFaces: [],
    points,
    starts: Uint32Array.from(starts),
  };
}

/** The same lines as the engine sends them: a message and its payload. */
function wire(): { message: IsocurvesResult; payload: ArrayBuffer } {
  const a = answer();
  const payload = new ArrayBuffer(a.points.byteLength + a.starts.byteLength);
  new Float32Array(payload, 0, a.points.length).set(a.points);
  new Uint32Array(payload, a.points.byteLength, a.starts.length).set(a.starts);
  const message = {
    type: "isocurvesResult",
    replyTo: 1,
    body: "b1",
    meshKey: "k1",
    revision: 2,
    count: 10,
    faces: a.faces,
    missingFaces: [],
    lines: { lineCount: 6, pointCount: a.points.length / 3, origin: { x: 0, y: 0, z: 0 }, points: { offset: 0, byteLength: a.points.byteLength }, starts: { offset: a.points.byteLength, byteLength: a.starts.byteLength } },
    timeMs: 1,
  } as unknown as IsocurvesResult;
  return { message, payload };
}

describe("the answer", () => {
  it("is read from the payload with its lines and their points", () => {
    const { message, payload } = wire();
    const read = isocurveAnalysis(message, payload);
    expect(read).toMatchObject({ body: "b1", meshKey: "k1", revision: 2, count: 10 });
    expect(Array.from(read.starts)).toEqual([0, 2, 5, 7, 9, 11, 13]);
    expect(read.points).toHaveLength(13 * 3);
  });

  it("is refused when its lines do not fit its points or its faces", () => {
    const { message, payload } = wire();
    const withLines = (lines: Partial<IsocurvesResult["lines"]>) => ({ ...message, lines: { ...message.lines, ...lines } });
    expect(() => isocurveAnalysis(withLines({ lineCount: 5 }), payload)).toThrow("do not match the line count");
    expect(() => isocurveAnalysis(withLines({ pointCount: 12 }), payload)).toThrow("do not match the point count");
    expect(() => isocurveAnalysis({ ...message, faces: [{ name: "x", lineStart: 4, lineCount: 3, uLineCount: 1 }] }, payload)).toThrow("points outside the lines");
    expect(() => isocurveAnalysis({ ...message, faces: [{ name: "x", lineStart: 0, lineCount: 3, uLineCount: 4 }] }, payload)).toThrow("points outside the lines");
  });

  it("is asked with the body, the faces and the count, and read from the reply", async () => {
    const { message, payload } = wire();
    const request = vi.fn<() => Promise<{ message: IsocurvesResult; payload: ArrayBuffer }>>(() => Promise.resolve({ message, payload }));
    const read = await askIsocurves({ request } as unknown as AnalysisService, { body: "b1", faces: ["f2:end"], count: 7 });
    expect(request).toHaveBeenCalledWith({ type: "analysis.isocurves", body: "b1", faces: ["f2:end"], count: 7 });
    expect(read.faces).toHaveLength(2);
    await askIsocurves({ request } as unknown as AnalysisService, { body: "b1", faces: null, count: 10 });
    expect(request).toHaveBeenLastCalledWith({ type: "analysis.isocurves", body: "b1", count: 10 });
  });
});

describe("the two directions", () => {
  it("take the first uLineCount lines of each face as the lines along u and the others as the lines along v", () => {
    const { u, v } = isocurveSegments(answer());
    // Face A along u: lines (0,1) and (2,3,4): segments 0-1, 2-3, 3-4. Face B along u: line (7,8): segment 7-8.
    const xs = (s: ArrayLike<number>) => Array.from({ length: s.length / 6 }, (_, i) => [s[i * 6]!, s[i * 6 + 3]!]);
    expect(xs(u)).toEqual([[0, 1], [2, 3], [3, 4], [7, 8]]);
    // Face A along v: line (5,6). Face B along v: lines (9,10) and (11,12).
    expect(xs(v)).toEqual([[5, 6], [9, 10], [11, 12]]);
  });

  it("have no segment for a line of one point, and give empty lists for no lines at all", () => {
    const a = answer();
    const single: IsocurveAnalysis = { ...a, faces: [{ name: "f", lineStart: 0, lineCount: 1, uLineCount: 1 }], starts: Uint32Array.from([0, 1]), points: Float32Array.from([1, 2, 3]) };
    expect(isocurveSegments(single).u).toHaveLength(0);
    const none: IsocurveAnalysis = { ...a, faces: [], starts: Uint32Array.from([0]), points: new Float32Array(0) };
    expect(isocurveSegments(none)).toEqual({ u: new Float32Array(0), v: new Float32Array(0) });
  });
});

describe("the plan", () => {
  const view = viewOf(body("b1", "k1"), body("b2", "k2"));

  it("asks for each body of the target once, with the count, and for nothing while the eye is off", () => {
    const plan = planRequests(docOf(["b1", "b2"], [entryOf({ count: 12 })]), view);
    expect(plan.others.map((w) => w.channel)).toEqual([ISOCURVES_CHANNEL, ISOCURVES_CHANNEL]);
    expect(plan.surfaces).toEqual([]);
    expect(isocurveAsks({ doc: docOf(["b1", "b2"], [entryOf({ count: 12 })]), view }, entryOf({ count: 12 })).map((a) => a.want.request)).toEqual([
      { body: "b1", faces: null, count: 12 },
      { body: "b2", faces: null, count: 12 },
    ]);
    expect(planRequests(docOf(["b1"], [entryOf({ visible: false })]), view)).toEqual({ surfaces: [], combs: [], others: [] });
  });

  it("names the count, the faces and the version of the body, and nothing else", () => {
    const keyOf = (entry: Entry, v: ModelView = view) => planRequests(docOf(["b1"], [entry]), v).others[0]!.key;
    const base = keyOf(entryOf());
    expect(keyOf(entryOf({ count: 11 }))).not.toBe(base);
    expect(keyOf(entryOf({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } }))).not.toBe(base);
    expect(keyOf(entryOf(), viewOf(body("b1", "k1-new")))).not.toBe(base);
    expect(keyOf(entryOf({ name: "Other" }))).toBe(base);
    expect(isocurveKey("b1", "k1", 10, null)).toBe("b1|k1|10|*");
  });

  it("is shared by two entries that ask the same thing", () => {
    expect(planRequests(docOf(["b1"], [entryOf(), entryOf({ id: "a2", name: "Isokurven 2" })]), view).others).toHaveLength(1);
  });
});

describe("what is drawn", () => {
  const view = viewOf(body("b1", "k1"));
  const withAnswer = (entry: Entry, meshKey = "k1") => {
    const doc = docOf(["b1"], [entry]);
    const store = new AnalysisStore();
    const want = planRequests(doc, view).others[0]!;
    store.set(ISOCURVES_CHANNEL, want.key, { state: "ready", value: answer(meshKey) });
    return { doc, store };
  };

  it("is nothing and 'loading' while the answer is not there", () => {
    const doc = docOf(["b1"], [entryOf()]);
    const built = buildAnalysisContent(doc, view, new AnalysisStore(), { shaded: true });
    expect(built.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(built.content.lines ?? []).toEqual([]);
  });

  it("is one list per body and direction, each with the colour of its direction", () => {
    const { doc, store } = withAnswer(entryOf());
    const built = buildAnalysisContent(doc, view, store, { shaded: true });
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready", missing: 0 });
    const lines = built.content.lines!;
    expect(lines.map((l) => [l.key, l.bodyId, l.look, l.segments.length / 6])).toEqual([
      ["a1:b1:u", "b1", "isocurveU", 4],
      ["a1:b1:v", "b1", "isocurveV", 3],
    ]);
  });

  it("is drawn in a wireframe too (lines need no shaded faces) and is not a colour: no colour bar", () => {
    const { doc, store } = withAnswer(entryOf());
    const built = buildAnalysisContent(doc, view, store, { shaded: false });
    expect(built.content.lines).toHaveLength(2);
    expect(built.ranges.size).toBe(0);
    expect(analysisOf("isocurves").needsFaces).toBe(false);
  });

  it("counts an answer only for the body as it is now: one made for an older version is out of date", () => {
    const { doc, store } = withAnswer(entryOf(), "k0");
    const built = buildAnalysisContent(doc, view, store, { shaded: true });
    expect(built.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(built.content.lines ?? []).toEqual([]);
  });

  it("keeps what it showed while a new answer for the same bodies is on its way, and says so when the engine refuses", () => {
    const memo = new BuildMemo();
    const first = withAnswer(entryOf());
    const shown = buildAnalysisContent(first.doc, view, first.store, { shaded: true }, memo);
    expect(shown.content.lines).toHaveLength(2);
    // Another count: the new key has no answer yet, so the entry loads, and keeps the old lines meanwhile.
    const moreDoc = docOf(["b1"], [entryOf({ count: 20 })]);
    const waiting = buildAnalysisContent(moreDoc, view, new AnalysisStore(), { shaded: true }, memo);
    expect(waiting.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(waiting.content.lines).toEqual(shown.content.lines);
    // The engine refuses: nothing is shown and the reason is the entry's status.
    const failedStore = new AnalysisStore();
    failedStore.set(ISOCURVES_CHANNEL, planRequests(moreDoc, view).others[0]!.key, { state: "failed", code: "unsuitable_body", message: "No." });
    const failed = buildAnalysisContent(moreDoc, view, failedStore, { shaded: true }, memo);
    expect(failed.statuses.get("a1")).toMatchObject({ state: "failed", code: "unsuitable_body", message: "No." });
    expect(failed.content.lines ?? []).toEqual([]);
  });

  it("hands out the very same lines again for an unchanged entry and answer, so nothing is uploaded again", () => {
    const { doc, store } = withAnswer(entryOf());
    const memo = new BuildMemo();
    const a = buildAnalysisContent(doc, view, store, { shaded: true }, memo);
    const b = buildAnalysisContent(doc, view, store, { shaded: true }, memo);
    expect(a.content.lines).toHaveLength(2);
    expect(b.content.lines![0]).toBe(a.content.lines![0]);
    expect(b.content.lines![1]).toBe(a.content.lines![1]);
    // Another name changes neither what is asked nor what is drawn.
    const renamed = buildAnalysisContent({ ...doc, analyses: [entryOf({ name: "Other" })] }, view, store, { shaded: true }, memo);
    expect(renamed.content.lines![0]).toBe(a.content.lines![0]);
  });

  it("says in a plain sentence how many lines the kernel could not compute, and nothing when all are there", () => {
    const doc = docOf(["b1"], [entryOf()]);
    const view = viewOf(body("b1", "k1"));
    const noteWith = (failed: readonly (number | undefined)[], language: "de" | "en") => {
      const store = new AnalysisStore();
      const a = answer();
      store.set(ISOCURVES_CHANNEL, planRequests(doc, view).others[0]!.key, { state: "ready", value: { ...a, faces: a.faces.map((f, i) => ({ ...f, ...(failed[i] === undefined ? {} : { failedLines: failed[i] }) })) } });
      const locale = { t: (key: Parameters<typeof lookup>[1], params?: Record<string, string | number>) => formatMessage(lookup(catalogues[language], key), params), decimalComma: language === "de" };
      const built = buildAnalysisContent(doc, view, store, { shaded: true, locale });
      expect(built.content.lines!.length).toBeGreaterThan(0);
      return built.statuses.get("a1")!.note;
    };
    expect(noteWith([undefined, undefined], "de")).toBeUndefined();
    expect(noteWith([1, undefined], "de")).toBe("Eine Linie fehlt ganz oder zum Teil, weil sie sich nicht berechnen ließ. Die übrigen stimmen.");
    expect(noteWith([3, 20], "de")).toContain("23 Linien fehlen");
    expect(noteWith([3, 20], "en")).toContain("23 lines are missing");
  });

  it("lists faces the engine does not have as missing", () => {
    const doc = docOf(["b1"], [entryOf()]);
    const store = new AnalysisStore();
    store.set(ISOCURVES_CHANNEL, planRequests(doc, view).others[0]!.key, { state: "ready", value: { ...answer(), missingFaces: ["gone"] } });
    expect(buildAnalysisContent(doc, view, store, { shaded: true }).statuses.get("a1")).toMatchObject({ state: "ready", missing: 1 });
  });
});

describe("the setting", () => {
  it("starts at ten lines per direction and holds the count to 1 .. 100", () => {
    expect(rulesOf("isocurves").defaults()).toEqual({ count: 10 });
    const { count } = analysisOf("isocurves").settings;
    const world = { settings: { lengthUnit: "mm" } } as never;
    expect(count!.parse(1, world, "count")).toEqual({ ok: true, value: 1 });
    expect(count!.parse(100, world, "count")).toEqual({ ok: true, value: 100 });
    expect(count!.parse(0, world, "count")).toMatchObject({ ok: false });
    expect(count!.parse(101, world, "count")).toMatchObject({ ok: false });
    expect(count!.parse(2.5, world, "count")).toMatchObject({ ok: false });
  });

  it("is switched on: the kind is in the document's list and in the menu", () => {
    expect(rulesOf("isocurves").ready).toBe(true);
    expect(rulesOf("isocurves").shows).toBe("own");
  });
});

// The properties are loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { default: ui } = await load<{ default: { Settings: ComponentType<Record<string, unknown>> } }>("../../../app/src/analyses/isocurves/ui.tsx");

describe("the properties and the words", () => {
  afterAll(() => i18n.setLanguage("de"));

  const props = (decimalComma: boolean) => ({ entry: entryOf(), status: { state: "ready", missing: 0 }, doc: docOf(["b1"]), view: viewOf(), sketches: [], decimalComma, onSettings: () => Promise.resolve("done"), onTarget: () => Promise.resolve("done"), onPreview: () => undefined, pickMode: null, onPickMode: () => undefined });

  it.each(["de", "en"] as const)("show the count and a colour key for each direction in %s", (language) => {
    i18n.setLanguage(language);
    const html = renderToStaticMarkup(createElement(ui.Settings, props(language === "de")));
    expect(html).toContain('data-testid="analysis-isocurve-count"');
    expect(html).toContain('value="10"');
    expect(html).toContain("bg-isocurve-u");
    expect(html).toContain("bg-isocurve-v");
    expect(html).toContain(language === "de" ? "Erste" : "First");
    expect(html).toContain(language === "de" ? "Zweite" : "Second");
  });

  it("have a sentence of what they are good for and words for every row, in both languages", () => {
    for (const language of ["de", "en"] as const) {
      for (const key of ["main.analysis.kindHint.isocurves", "main.analysis.hint.isocurves", "main.analysis.isocurve.count", "main.analysis.isocurve.colours", "main.analysis.isocurve.alongU", "main.analysis.isocurve.alongV"] as const) {
        expect([language, key, lookup(catalogues[language], key)]).not.toEqual([language, key, ""]);
      }
    }
    expect(lookup(catalogues.de, "main.analysis.kind.isocurves")).toBe("Isokurven");
    expect(lookup(catalogues.en, "main.analysis.kind.isocurves")).toBe("Isocurves");
  });
});
