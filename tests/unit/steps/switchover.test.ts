// The per-kind switch-over integration I-B2: the origin axes and the origin point picked in the view become references before any step
// is looked up (reserved ids "origin:x|y|z", "origin:point"), a face of a modelled thread's groove is stored by its set name, the shared model
// problem texts for the thread step, and the hand-over of the editor host to the kinds.
import { describe, expect, it } from "vitest";
import type { Feature } from "../../../app/src/document/types.ts";
import { entityGeomRef } from "../../../app/src/model/body-vertices.ts";
import { editorHostOf, tryEditorHost } from "../../../app/src/model/preview-host.ts";
import type { HalfCubeModel } from "../../../app/src/model/index.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { storedFaceName, modelledThreadSteps } from "../../../app/src/steps/common/part-name.ts";
import { datumPick } from "../../../app/src/steps/construction-common/pick.ts";
import { acceptedPickKinds, entityKindsOf, geomPickField, pickGeomRef, type GeomPickHost } from "../../../app/src/ui/feature-dialog/geom-pick.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

const host = (steps: Record<string, string> = {}): GeomPickHost => ({ bodies: [], stepType: (id) => steps[id] });

describe("the origin axes and the origin point picked in the view", () => {
  it("become origin references before the step lookup, by the reserved ids", () => {
    expect(entityGeomRef({ kind: "construction", stepId: "origin:x" }, [])).toEqual({ kind: "originAxis", axis: "x" });
    expect(entityGeomRef({ kind: "construction", stepId: "origin:z" }, [])).toEqual({ kind: "originAxis", axis: "z" });
    expect(entityGeomRef({ kind: "construction", stepId: "origin:point" }, [])).toEqual({ kind: "originPoint" });
    // An id that only looks like one is a step.
    expect(entityGeomRef({ kind: "construction", stepId: "origin:w" }, [])).toEqual({ kind: "construction", step: "origin:w" });
  });

  it("serve an axis field, the origin point a point field, and nothing else (no step is looked up for them)", () => {
    const x = { kind: "construction", stepId: "origin:x" } as const;
    expect(pickGeomRef(x, "axis", host())).toEqual({ ok: true, geom: { kind: "originAxis", axis: "x" } });
    expect(pickGeomRef(x, "plane", host())).toEqual({ ok: false, refusal: "wrongKind" });
    expect(pickGeomRef(x, "point", host())).toEqual({ ok: false, refusal: "wrongKind" });
    expect(pickGeomRef(x, "curve", host())).toEqual({ ok: false, refusal: "wrongKind" });
    const o = { kind: "construction", stepId: "origin:point" } as const;
    expect(pickGeomRef(o, "point", host())).toEqual({ ok: true, geom: { kind: "originPoint" } });
    expect(pickGeomRef(o, "axis", host())).toEqual({ ok: false, refusal: "wrongKind" });
    // A step of the same kind of id as before is still looked up.
    expect(pickGeomRef({ kind: "construction", stepId: "f7" }, "axis", host({ f7: "constructionAxis" }))).toEqual({ ok: true, geom: { kind: "construction", step: "f7" } });
    expect(pickGeomRef({ kind: "construction", stepId: "f7" }, "axis", host())).toEqual({ ok: false, refusal: "unknown" });
  });

  it("a point of a finished sketch is a point and nothing else", () => {
    const p = { kind: "sketchPoint", sketchId: "f1", pointId: "p3" } as const;
    expect(pickGeomRef(p, "point", host())).toEqual({ ok: true, geom: { kind: "sketchPoint", sketch: "f1", point: "p3" } });
    expect(pickGeomRef(p, "axis", host())).toEqual({ ok: false, refusal: "wrongKind" });
  });

  it("are an axis (or point) of a construction dialog pick, with no row of their own", () => {
    const world = { bodies: [], timeline: [] };
    expect(datumPick({ kind: "construction", stepId: "origin:y" }, world)).toEqual({ asAxis: { kind: "originAxis", axis: "y" } });
    expect(datumPick({ kind: "construction", stepId: "origin:point" }, world)).toEqual({ asPoint: { kind: "originPoint" } });
    expect(datumPick({ kind: "sketchPoint", sketchId: "f1", pointId: "p2" }, world)).toEqual({ asPoint: { kind: "sketchPoint", sketch: "f1", point: "p2" } });
  });
});

const thread = (id: string, modelled: boolean): Feature => ({ id, type: "thread", modelled }) as unknown as Feature;

describe("a face of a modelled thread's groove is stored by its set name", () => {
  const timeline = [thread("f5", true), thread("f6", false)];

  it("takes the piece numbers off the faces of the groove of a modelled thread only", () => {
    expect([...modelledThreadSteps(timeline)]).toEqual(["f5"]);
    expect(storedFaceName("f5:flank+#3", timeline)).toBe("f5:flank+");
    expect(storedFaceName("f5:flank+#3#1", timeline)).toBe("f5:flank+");
    expect(storedFaceName("f5:root#12", timeline)).toBe("f5:root");
    // Not a groove face, a cosmetic thread, another step: as it is.
    expect(storedFaceName("f5:side:l1#2", timeline)).toBe("f5:side:l1#2");
    expect(storedFaceName("f6:flank+#3", timeline)).toBe("f6:flank+#3");
    expect(storedFaceName("f2:end", timeline)).toBe("f2:end");
  });

  it("is what a pick of a construction dialog stores for such a face", () => {
    const body = {
      id: "b1",
      preview: false,
      faces: [{ name: "f5:flank+#3", surface: "plane", triangleStart: 0, triangleCount: 0, plane: { origin: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } } }],
      edges: [],
      mesh: { positions: new Float32Array(), normals: new Float32Array(), indices: new Uint32Array(), triangleFace: new Uint32Array(), edgePoints: new Float32Array() },
    };
    const found = datumPick({ kind: "face", bodyId: "b1", faceId: 0 }, { bodies: [body] as never, timeline });
    expect(found).toEqual({ asPlane: { kind: "bodyFace", face: { body: "b1", face: "f5:flank+" } } });
  });
});

describe("the thread step says its problems with the shared model texts", () => {
  it("names the three diameters of a size that does not fit, in both languages", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const text = problemText(t, { code: "thread_size_mismatch", message: "(test)", values: { faceDiameter: 9.5, minorDiameter: 10.106, majorDiameter: 12 } }, undefined, { decimalComma: language === "de" });
      expect(text).toContain(language === "de" ? "9,5" : "9.5");
      expect(text).toContain("10");
      expect(text).toContain("12");
    }
  });

  it("writes the turns of a too long thread as a whole number", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      expect(problemText(t, { code: "thread_too_long", message: "(test)", values: { turns: 106.7 } })).toContain("107");
    }
  });
});

describe("the editor host of a model", () => {
  const sync = { setPreview: async () => ({ kind: "done" }), clearPreview: async () => ({ kind: "done" }) };
  it("is the model's own, else the store and the sync it has, else none (a clear error where one is needed)", () => {
    const store = {} as never;
    const own = { store, sync } as never;
    expect(tryEditorHost({ document: store, editorHost: () => own } as unknown as HalfCubeModel)).toBe(own);
    expect(tryEditorHost({ document: store, sync } as unknown as HalfCubeModel)).toMatchObject({ store, sync });
    expect(tryEditorHost({ document: store } as unknown as HalfCubeModel)).toBeNull();
    expect(() => editorHostOf({ document: store } as unknown as HalfCubeModel, "a thread step")).toThrow("a thread step");
  });
});

describe("the selection field of a face, an edge or a limited point", () => {
  const base = { id: "f", label: "F", chosen: [], emptyText: "none" };
  it("takes a face field for faces only, an edge field for edges only, and a given list of kinds over the usual ones", () => {
    expect(geomPickField({ ...base, want: "face" })).toMatchObject({ type: "pick", kind: "face", accepts: ["face"] });
    expect(geomPickField({ ...base, want: "edge" })).toMatchObject({ kind: "edge", accepts: ["edge"] });
    expect(geomPickField({ ...base, want: "curve", accepts: ["curve"] }).accepts).toEqual(["curve"]);
    expect(geomPickField({ ...base, want: "curve" }).accepts).toEqual(acceptedPickKinds("curve", false));
  });

  it("offers the points of finished sketches wherever a point is wanted", () => {
    expect(entityKindsOf(["point"])).toEqual(["construction", "sketchPoint"]);
  });
});
