// Why an analysis entry shows nothing for a body that is not built (screens/main/analysis-unbuilt.ts), and how the entry's status carries it
// (analysis-content.ts): which bodies count, which case applies (suppressed, rolled back, failed, or several mixed), that a body whose answer
// is only still on its way never counts, and the sentence chosen for each case.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent } from "../../../app/src/screens/main/analysis-content.ts";
import { unbuiltBodies, unbuiltHint, unbuiltReasonOf } from "../../../app/src/screens/main/analysis-unbuilt.ts";

/** Body b1 is made by f2, b2 by f4, b3 by f6; the names are the ones the user knows. */
function docOf(entries: Analysis[]): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil" });
  return {
    ...base,
    components: [
      {
        id: "root",
        name: "Teil",
        bodies: [
          { id: "b1", name: "Körper1", createdBy: "f2", visible: true },
          { id: "b2", name: "Körper2", createdBy: "f4", visible: true },
          { id: "b3", name: "Körper3", createdBy: "f6", visible: true },
        ],
      },
    ],
    timeline: [],
    analyses: entries,
  };
}

const status = (featureId: string, state: StepStatus["state"]): StepStatus => ({ featureId, state, cached: false, ms: 0 });
const built = (id: string, preview = false) => ({
  id,
  featureId: "x",
  meshKey: `k-${id}`,
  preview,
  volume: 1,
  area: 1,
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
  faces: [{ name: "f:end", surface: "plane", triangleStart: 0, triangleCount: 0 }],
  edges: [],
  mesh: { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0), triangleFace: new Uint32Array(0), edgePoints: new Float32Array(0) },
});
const viewOf = (bodies: ReturnType<typeof built>[], steps: StepStatus[]): ModelView => ({ revision: 3, purpose: "commit", outcome: "ok", steps, timings: null, pending: false, bodies }) as unknown as ModelView;

const names = { body: (id: string) => `Körper-${id}`, step: (id: string) => `Schritt-${id}` };

describe("the reason a step builds nothing", () => {
  it("is named for suppressed, rolled back and failed steps, and for nothing else", () => {
    expect(unbuiltReasonOf("suppressed")).toBe("suppressed");
    expect(unbuiltReasonOf("rolledBack")).toBe("rolledBack");
    expect(unbuiltReasonOf("error")).toBe("failed");
    expect(unbuiltReasonOf("skipped")).toBe("failed");
    expect(unbuiltReasonOf("ok")).toBeNull();
    expect(unbuiltReasonOf("warning")).toBeNull();
    expect(unbuiltReasonOf(undefined)).toBeNull();
  });
});

describe("the bodies that are not built", () => {
  const doc = docOf([]);

  it("lists a body without a mesh whose step is suppressed, behind the marker or failed, with exactly that case", () => {
    for (const [state, reason] of [["suppressed", "suppressed"], ["rolledBack", "rolledBack"], ["error", "failed"]] as const) {
      const view = viewOf([], [status("f2", state)]);
      expect(unbuiltBodies(doc, view, ["b1"])).toEqual({ bodies: [{ body: "b1", step: "f2", reason }], reason });
    }
  });

  it("is nothing for a built body, a preview of a dialog is no built body", () => {
    expect(unbuiltBodies(doc, viewOf([built("b1")], [status("f2", "ok")]), ["b1"])).toBeNull();
    // Even when its step says it is switched off (an answer that is a moment old): the mesh is there, so it is analysed.
    expect(unbuiltBodies(doc, viewOf([built("b1")], [status("f2", "suppressed")]), ["b1"])).toBeNull();
    expect(unbuiltBodies(doc, viewOf([built("b1", true)], [status("f2", "suppressed")]), ["b1"])).toMatchObject({ reason: "suppressed" });
  });

  it("is nothing for a body that is only missing from an answer that is still on its way: its step is fine, or the engine does not name it", () => {
    expect(unbuiltBodies(doc, viewOf([], [status("f2", "ok")]), ["b1"])).toBeNull();
    expect(unbuiltBodies(doc, viewOf([], [status("f2", "warning")]), ["b1"])).toBeNull();
    expect(unbuiltBodies(doc, viewOf([], []), ["b1"])).toBeNull();
  });

  it("leaves out an id the document does not have (the entry's gaps say that) and counts a body once", () => {
    const view = viewOf([], [status("f2", "suppressed")]);
    expect(unbuiltBodies(doc, view, ["gone"])).toBeNull();
    expect(unbuiltBodies(doc, view, ["b1", "gone", "b1"])?.bodies).toHaveLength(1);
  });

  it("several bodies with the same case have that case, with different cases they are mixed; built ones are not in the list", () => {
    const same = unbuiltBodies(doc, viewOf([built("b3")], [status("f2", "suppressed"), status("f4", "suppressed"), status("f6", "ok")]), ["b1", "b2", "b3"]);
    expect(same).toMatchObject({ reason: "suppressed" });
    expect(same?.bodies.map((b) => b.body)).toEqual(["b1", "b2"]);
    const mixed = unbuiltBodies(doc, viewOf([], [status("f2", "suppressed"), status("f4", "error"), status("f6", "rolledBack")]), ["b1", "b2", "b3"]);
    expect(mixed?.reason).toBe("mixed");
    expect(mixed?.bodies.map((b) => b.reason)).toEqual(["suppressed", "failed", "rolledBack"]);
  });
});

describe("the sentence for a group of bodies", () => {
  const one = (reason: "suppressed" | "rolledBack" | "failed") => ({ bodies: [{ body: "b1", step: "f2", reason }], reason });

  it("one body names itself and its step, in exactly the case that applies", () => {
    expect(unbuiltHint(one("suppressed"), names)).toEqual({ key: "unbuiltSuppressed", params: { body: "Körper-b1", step: "Schritt-f2" } });
    expect(unbuiltHint(one("rolledBack"), names)).toEqual({ key: "unbuiltRolledBack", params: { body: "Körper-b1", step: "Schritt-f2" } });
    expect(unbuiltHint(one("failed"), names)).toEqual({ key: "unbuiltFailed", params: { body: "Körper-b1", step: "Schritt-f2" } });
  });

  it("several bodies with one case only count, and bodies of different cases get the general sentence", () => {
    const two = (reason: "suppressed" | "rolledBack" | "failed") => ({ bodies: [{ body: "b1", step: "f2", reason }, { body: "b2", step: "f4", reason }], reason });
    expect(unbuiltHint(two("suppressed"), names)).toEqual({ key: "unbuiltManySuppressed", params: { count: 2 } });
    expect(unbuiltHint(two("rolledBack"), names)).toEqual({ key: "unbuiltManyRolledBack", params: { count: 2 } });
    expect(unbuiltHint(two("failed"), names)).toEqual({ key: "unbuiltManyFailed", params: { count: 2 } });
    const mixed = { bodies: [{ body: "b1", step: "f2", reason: "suppressed" as const }, { body: "b2", step: "f4", reason: "failed" as const }], reason: "mixed" as const };
    expect(unbuiltHint(mixed, names)).toEqual({ key: "unbuiltMixed", params: { count: 2 } });
  });
});

describe("what the status of an entry carries", () => {
  const zebra = (over: Partial<Analysis> = {}): Analysis => ({ id: "a1", kind: "zebra", name: "Zebra 1", visible: true, target: { kind: "component", component: "root" }, direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine", showEdges: true, ...over }) as Analysis;
  const comb = (over: Partial<Analysis> = {}): Analysis => ({ id: "a3", kind: "curvatureComb", name: "Comb 1", visible: true, target: { kind: "edges", edges: [{ body: "b1", edge: "e1" }] }, teeth: 10, lengthScale: 20, envelope: true, side: "outside", ...over }) as Analysis;
  const run = (entry: Analysis, view: ModelView) => buildAnalysisContent(docOf([entry]), view, new AnalysisStore(), { shaded: true }).statuses.get(entry.id);

  it("an entry whose every body is suppressed is still empty and says which case it is", () => {
    const got = run(zebra({ target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } }), viewOf([], [status("f2", "suppressed")]));
    expect(got).toMatchObject({ state: "empty", missing: 0, unbuilt: { reason: "suppressed", bodies: [{ body: "b1", step: "f2" }] } });
  });

  it("names the case for a step behind the marker and for a failed step", () => {
    expect(run(zebra(), viewOf([], [status("f2", "rolledBack"), status("f4", "rolledBack"), status("f6", "rolledBack")]))).toMatchObject({ state: "empty", unbuilt: { reason: "rolledBack" } });
    expect(run(zebra(), viewOf([], [status("f2", "error"), status("f4", "error"), status("f6", "error")]))).toMatchObject({ state: "empty", unbuilt: { reason: "failed" } });
  });

  it("an entry that still draws other bodies keeps its state and names the bodies that are left out", () => {
    const got = run(zebra(), viewOf([built("b1"), built("b3")], [status("f2", "ok"), status("f4", "suppressed"), status("f6", "ok")]));
    // The answers of the engine are not there yet (nothing was asked), so the built bodies are loading, and b2 is named as not built.
    expect(got).toMatchObject({ state: "loading", unbuilt: { reason: "suppressed", bodies: [{ body: "b2", step: "f4" }] } });
  });

  it("says nothing while the answer is only on its way, and for an entry that is hidden", () => {
    expect(run(zebra(), viewOf([], [status("f2", "ok"), status("f4", "ok"), status("f6", "ok")]))).toEqual({ state: "empty", missing: 0 });
    expect(run(zebra({ visible: false }), viewOf([], [status("f2", "suppressed")]))).toEqual({ state: "hidden", missing: 0 });
    // A body that is hidden itself is not part of what the entry draws.
    const hiddenBody = { ...docOf([zebra()]), components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: false }] }] };
    expect(buildAnalysisContent(hiddenBody, viewOf([], [status("f2", "suppressed")]), new AnalysisStore(), { shaded: true }).statuses.get("a1")).toEqual({ state: "empty", missing: 0 });
  });

  it("a comb on the edges of a body that is not built says so; a comb on a sketch has nothing to do with bodies", () => {
    expect(run(comb(), viewOf([], [status("f2", "suppressed")]))).toMatchObject({ state: "empty", unbuilt: { reason: "suppressed", bodies: [{ body: "b1" }] } });
    expect(run(comb(), viewOf([], [status("f2", "ok")]))).toEqual({ state: "empty", missing: 0 });
    expect(run(comb({ target: { kind: "sketch", sketch: "f1" } }), viewOf([], [status("f2", "suppressed")]))).not.toHaveProperty("unbuilt");
  });
});
