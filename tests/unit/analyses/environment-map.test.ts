// The environment map entry (analyses/environmentMap): the requests it shares with the other kinds that colour faces, the look it gives the surfaces, an
// answer that counts only for the body as it is now, that only one entry per body shows its colours at a time, the properties, and the words in both languages.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it } from "vitest";
import { surfaceKey } from "../../../app/src/analyses/common/surfaces.ts";
import { analysisOf } from "../../../app/src/analyses/registry.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { SurfaceAnalysis } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests } from "../../../app/src/screens/main/analysis-content.ts";

type Entry = AnalysisOf<"environmentMap">;

const entryOf = (over: Partial<Entry> = {}): Entry => ({ id: "a1", kind: "environmentMap", name: "Umgebungskarte 1", visible: true, target: { kind: "allBodies" }, environment: "room", accuracy: "fine", showEdges: true, ...over });

function docOf(entries: Analysis[]): HalfCubeDocument {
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
const viewOf = (meshKey: string): ModelView => ({ revision: 2, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies: [body(meshKey)] }) as unknown as ModelView;

const surfaceAnswer = (meshKey: string): SurfaceAnalysis => ({
  body: "b1",
  meshKey,
  revision: 2,
  accuracy: "fine",
  faces: [],
  missingFaces: [],
  positions: Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
  normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: Uint32Array.from([0, 1, 2, 0, 2, 3]),
  triangleFace: Uint32Array.from([0, 0]),
  k1: new Float32Array(4),
  k2: new Float32Array(4),
});

describe("what is asked and what is drawn", () => {
  const view = viewOf("k1");

  it("asks for the analysis mesh of each body at the accuracy of the entry, and for nothing else", () => {
    const plan = planRequests(docOf([entryOf()]), view);
    expect(plan.surfaces.map((w) => w.request)).toEqual([{ body: "b1", faces: null, accuracy: "fine" }]);
    expect(plan.combs).toEqual([]);
    expect(plan.others).toEqual([]);
    expect(planRequests(docOf([entryOf({ accuracy: "veryFine" })]), view).surfaces[0]!.request.accuracy).toBe("veryFine");
  });

  it("gives the surface the look of the mirrored room, with the entry's edges setting, and nothing of a light", () => {
    const store = new AnalysisStore();
    store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "ready", value: surfaceAnswer("k1") });
    const built = buildAnalysisContent(docOf([entryOf()]), view, store, { shaded: true });
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready" });
    expect(built.content.surfaces).toHaveLength(1);
    expect(built.content.surfaces[0]).toMatchObject({ bodyId: "b1", showEdges: true, look: { kind: "environment", environment: "room" } });
    expect(Object.keys(built.content.surfaces[0]!.look).sort()).toEqual(["environment", "kind"]);
    expect(built.ranges.size).toBe(0);
    const off = buildAnalysisContent(docOf([entryOf({ showEdges: false })]), view, store, { shaded: true });
    expect(off.content.surfaces[0]!.showEdges).toBe(false);
  });

  it("is paused in a wireframe (it colours faces) and waits for an answer made for the body as it is now", () => {
    const store = new AnalysisStore();
    store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "ready", value: surfaceAnswer("k0") });
    const stale = buildAnalysisContent(docOf([entryOf()]), view, store, { shaded: true });
    expect(stale.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(stale.content.surfaces).toEqual([]);
    store.setSurface(surfaceKey("b1", "k1", "fine", null), { state: "ready", value: surfaceAnswer("k1") });
    expect(buildAnalysisContent(docOf([entryOf()]), view, store, { shaded: false }).content.surfaces).toEqual([]);
    expect(analysisOf("environmentMap").needsFaces).toBe(true);
  });

  it("is a colour display: one entry per body shows at a time, and the kind is switched on", () => {
    expect(rulesOf("environmentMap").shows).toBe("colours");
    expect(rulesOf("environmentMap").ready).toBe(true);
    expect(rulesOf("environmentMap").defaults()).toEqual({ environment: "room", accuracy: "fine", showEdges: true });
  });
});

// The properties are loaded through a variable path: the node project of the tests has no JSX setting, Vitest compiles the file itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { default: ui } = await load<{ default: { Settings: ComponentType<Record<string, unknown>>; More: ComponentType<Record<string, unknown>> } }>("../../../app/src/analyses/environmentMap/ui.tsx");

describe("the properties and the words", () => {
  afterAll(() => i18n.setLanguage("de"));
  const props = { entry: entryOf(), status: { state: "ready", missing: 0 }, doc: docOf([]), view: viewOf("k1"), sketches: [], decimalComma: true, onSettings: () => Promise.resolve("done"), onTarget: () => Promise.resolve("done"), onPreview: () => undefined, pickMode: null, onPickMode: () => undefined };

  it.each(["de", "en"] as const)("name the room, and have the accuracy and the edges as the other colour displays in %s", (language) => {
    i18n.setLanguage(language);
    const settings = renderToStaticMarkup(createElement(ui.Settings, props));
    expect(settings).toContain('data-testid="analysis-environment"');
    expect(settings).toContain(language === "de" ? "Raum" : "Room");
    const more = renderToStaticMarkup(createElement(ui.More, props));
    expect(more).toContain('data-testid="analysis-accuracy-fine"');
    expect(more).toContain('data-testid="analysis-edges"');
  });

  it("say in one sentence what the kind is good for, and name every row, in both languages", () => {
    for (const language of ["de", "en"] as const) {
      for (const key of ["main.analysis.kindHint.environmentMap", "main.analysis.hint.environmentMap", "main.analysis.envMap.environment", "main.analysis.envMap.room", "main.analysis.envMap.roomNote"] as const) {
        expect([language, key, lookup(catalogues[language], key)]).not.toEqual([language, key, ""]);
      }
    }
    expect(lookup(catalogues.de, "main.analysis.kind.environmentMap")).toBe("Umgebungskarte");
    expect(lookup(catalogues.en, "main.analysis.kind.environmentMap")).toBe("Environment map");
  });
});
