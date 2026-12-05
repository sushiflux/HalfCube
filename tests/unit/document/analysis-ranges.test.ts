// The manual colour range of a curvature map per kind: the defaults (±0.1 1/mm for the mean and the maximum curvature, ±0.01 1/mm² for the
// Gaussian one), what choosing another kind does to a typed range, and the rule for the maximum curvature.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { analysisProblems } from "../../../app/src/document/analysis-rules.ts";
import { CURVATURE_MAP_DEFAULTS, DEFAULT_MANUAL_BOUND, createAnalysis, curvatureKindPatch, defaultRangeFor, updateAnalysisSettings } from "../../../app/src/document/analyses.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { CurvatureMapAnalysis } from "../../../app/src/document/types.ts";

const map = (over: Partial<CurvatureMapAnalysis> = {}): CurvatureMapAnalysis => ({
  id: "a1",
  kind: "curvatureMap",
  name: "Map",
  visible: true,
  target: { kind: "allBodies" },
  ...CURVATURE_MAP_DEFAULTS,
  range: { ...CURVATURE_MAP_DEFAULTS.range },
  ...over,
});

describe("the default range per kind", () => {
  it("is ±0.1 for the mean and the maximum curvature and ±0.01 for the Gaussian one, with the mode kept", () => {
    expect(DEFAULT_MANUAL_BOUND).toEqual({ gaussian: 0.01, mean: 0.1, max: 0.1 });
    expect(defaultRangeFor("mean")).toEqual({ mode: "auto", min: -0.1, max: 0.1 });
    expect(defaultRangeFor("max", "manual")).toEqual({ mode: "manual", min: -0.1, max: 0.1 });
    expect(defaultRangeFor("gaussian", "manual")).toEqual({ mode: "manual", min: -0.01, max: 0.01 });
    // A new map starts with the mean curvature and its range.
    expect(CURVATURE_MAP_DEFAULTS.curvature).toBe("mean");
    expect(CURVATURE_MAP_DEFAULTS.range).toEqual(defaultRangeFor("mean"));
  });
});

describe("choosing another kind", () => {
  it("puts the default range of the new kind on a range nobody changed, keeping the mode", () => {
    const untouched = map();
    expect(curvatureKindPatch(untouched, "gaussian")).toEqual({ curvature: "gaussian", range: { mode: "auto", min: -0.01, max: 0.01 } });
    expect(curvatureKindPatch(untouched, "max")).toEqual({ curvature: "max", range: { mode: "auto", min: -0.1, max: 0.1 } });
    const gauss = map({ curvature: "gaussian", range: { mode: "manual", min: -0.01, max: 0.01 } });
    expect(curvatureKindPatch(gauss, "mean")).toEqual({ curvature: "mean", range: { mode: "manual", min: -0.1, max: 0.1 } });
    expect(curvatureKindPatch(gauss, "max")).toEqual({ curvature: "max", range: { mode: "manual", min: -0.1, max: 0.1 } });
    // The default of the kind it comes from decides, not the default of the map: a maximum curvature at ±0.1 is untouched as well.
    expect(curvatureKindPatch(map({ curvature: "max" }), "gaussian")).toEqual({ curvature: "gaussian", range: { mode: "auto", min: -0.01, max: 0.01 } });
  });

  it("keeps a range the user changed, between every pair of kinds, and does nothing for the same kind", () => {
    const typed = map({ range: { mode: "manual", min: -0.4, max: 0.7 } });
    expect(curvatureKindPatch(typed, "max")).toEqual({ curvature: "max" });
    expect(curvatureKindPatch(typed, "gaussian")).toEqual({ curvature: "gaussian" });
    expect(curvatureKindPatch(typed, "mean")).toEqual({});
    // One end changed is a change: the Gaussian default ±0.01 with a typed high end of 0.03 is the user's.
    const gaussTyped = map({ curvature: "gaussian", range: { mode: "manual", min: -0.01, max: 0.03 } });
    expect(curvatureKindPatch(gaussTyped, "mean")).toEqual({ curvature: "mean" });
    // The mode alone is no change of the range: an untouched range in manual mode is replaced and stays manual.
    expect(curvatureKindPatch(map({ range: { mode: "manual", min: -0.1, max: 0.1 } }), "gaussian")).toEqual({ curvature: "gaussian", range: { mode: "manual", min: -0.01, max: 0.01 } });
  });

  it("is one undo step with the range, through the settings edit", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Part" }));
    const made = createAnalysis(store, { kind: "curvatureMap", name: "Map 1", target: { kind: "component", component: "root" }, settings: { range: { mode: "manual", min: -0.1, max: 0.1 } } });
    if (!made.ok || made.analysis.kind !== "curvatureMap") throw new Error("not made");
    const edited = updateAnalysisSettings(store, made.analysis.id, curvatureKindPatch(made.analysis, "gaussian"));
    expect(edited).toMatchObject({ ok: true, changed: true, analysis: { curvature: "gaussian", range: { mode: "manual", min: -0.01, max: 0.01 } } });
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().analyses![0]).toMatchObject({ curvature: "mean", range: { mode: "manual", min: -0.1, max: 0.1 } });
  });
});

describe("the maximum curvature", () => {
  it("is never negative, so its range needs a high end above 0", () => {
    const base = createEmptyDocument({ rootName: "Part" });
    const bad = { ...base, analyses: [map({ curvature: "max", range: { mode: "manual", min: -0.5, max: -0.1 } })] };
    expect(analysisProblems(bad).join("\n")).toMatch(/greater than 0 for the maximum curvature/);
    expect(analysisProblems({ ...base, analyses: [map({ curvature: "max", range: { mode: "manual", min: -0.5, max: 0.1 } })] })).toEqual([]);
    expect(analysisProblems({ ...base, analyses: [map({ curvature: "mean", range: { mode: "manual", min: -0.5, max: -0.1 } })] })).toEqual([]);
  });
});
