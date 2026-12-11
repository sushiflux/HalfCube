// The building blocks the analysis kinds share: where a stored plane or direction lies, what a click chooses, the typed numbers, and the colour scales.
import { describe, expect, it } from "vitest";
import { directionOfRef, planeOfRef, unitVector } from "../../../app/src/analyses/common/geometry.ts";
import { numberText, numberUnit, readNumber, type NumberRule } from "../../../app/src/analyses/common/number-field.ts";
import { analysisOf } from "../../../app/src/analyses/registry.ts";
import { bodyPick, directionPick, facePick, planePick } from "../../../app/src/analyses/common/picks.ts";
import { bodiesTargets, interferenceTargets, meshTargets } from "../../../app/src/analyses/common/target-families.ts";
import { firstBodies } from "../../../app/src/analyses/common/targets.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { analysisScaleCss, scaleCoordinate, scaleTexels } from "../../../app/src/viewport/analysis-scalar.ts";
import type { AnalysisScale } from "../../../app/src/viewport/types.ts";

const t: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

const sketch: SketchFeature = {
  id: "f1",
  type: "sketch",
  name: "Sketch1",
  component: "root",
  visible: true,
  plane: { kind: "originPlane", plane: "xy" },
  sketch: { points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 3, y: 4 }], lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }], circles: [], constraints: [] },
};
const doc: HalfCubeDocument = (() => {
  const base = createEmptyDocument({ rootName: "Part" });
  return { ...base, components: [{ ...base.components[0]!, bodies: ["b1", "b2", "b3"].map((id) => ({ id, name: id, createdBy: "f2", visible: true })) }], timeline: [sketch] };
})();

const body = (id: string) => ({
  id,
  preview: false,
  faces: [
    { name: "top", surface: "plane", plane: { point: { x: 0, y: 0, z: 5 }, normal: { x: 0, y: 0, z: 1 } } },
    { name: "round", surface: "cylinder" },
    { name: "cut#1", surface: "plane", plane: { point: { x: 1, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 } } },
    { name: "two#1", surface: "plane", plane: { point: { x: 1, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 } } },
    { name: "two#2", surface: "plane", plane: { point: { x: 2, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 } } },
  ],
  edges: [
    { name: "straight", curve: "line", pointStart: 0, pointCount: 2 },
    { name: "arc", curve: "circle", pointStart: 0, pointCount: 2 },
  ],
  mesh: { edgePoints: Float32Array.from([0, 0, 0, 0, 2, 0]) },
});
const step = (featureId: string, over: object) => ({ featureId, state: "ok", ...over });
const view = {
  bodies: ["b1", "b2", "b3"].map(body),
  steps: [
    step("f5", { datum: { kind: "plane", origin: { x: 0, y: 7, z: 0 }, direction: { x: 0, y: 2, z: 0 } } }),
    step("f6", { datum: { kind: "axis", origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -3 } } }),
    step("f7", { frame: { origin: { x: 1, y: 1, z: 1 }, u: { x: 0, y: 1, z: 0 }, v: { x: 0, y: 0, z: 1 }, normal: { x: 1, y: 0, z: 0 } } }),
    step("f8", { state: "failed", datum: { kind: "plane", origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } } }),
  ],
} as unknown as ModelView;
const ctx = { doc, view };
const onFace = (face: string) => ({ kind: "bodyFace", face: { body: "b1", face } }) as const;

describe("where a reference lies", () => {
  it("a plane: origin, construction, part of a coordinate system, flat face and free", () => {
    expect(planeOfRef(ctx, { kind: "originPlane", plane: "xy" })?.normal).toEqual({ x: 0, y: 0, z: 1 });
    expect(planeOfRef(ctx, { kind: "construction", step: "f5" })).toEqual({ point: { x: 0, y: 7, z: 0 }, normal: { x: 0, y: 1, z: 0 } });
    expect(planeOfRef(ctx, { kind: "coordinateSystem", step: "f7", part: "yz" })).toEqual({ point: { x: 1, y: 1, z: 1 }, normal: { x: 0, y: 1, z: 0 } });
    expect(planeOfRef(ctx, onFace("top"))).toEqual({ point: { x: 0, y: 0, z: 5 }, normal: { x: 0, y: 0, z: 1 } });
    expect(planeOfRef(ctx, { kind: "free", point: { x: 1, y: 2, z: 3 }, normal: { x: 0, y: 0, z: 4 } })).toEqual({ point: { x: 1, y: 2, z: 3 }, normal: { x: 0, y: 0, z: 1 } });
  });

  it("a face that was cut is found while one piece is left, not when there are several", () => {
    expect(planeOfRef(ctx, onFace("cut"))?.normal).toEqual({ x: 1, y: 0, z: 0 });
    expect(planeOfRef(ctx, onFace("two"))).toBeNull();
  });

  it("nothing stands in for a reference that gives no plane: a round face, a missing face, a failed step, an axis, a normal without a direction", () => {
    expect(planeOfRef(ctx, onFace("round"))).toBeNull();
    expect(planeOfRef(ctx, onFace("gone"))).toBeNull();
    expect(planeOfRef(ctx, { kind: "construction", step: "f8" })).toBeNull();
    expect(planeOfRef(ctx, { kind: "construction", step: "f6" })).toBeNull();
    expect(planeOfRef(ctx, { kind: "free", point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 } })).toBeNull();
    expect(unitVector({ x: Number.NaN, y: 0, z: 1 })).toBeNull();
  });

  it("a direction: the normal of a plane, an axis, a straight edge, a sketch line", () => {
    expect(directionOfRef(ctx, onFace("top"))).toEqual({ x: 0, y: 0, z: 1 });
    expect(directionOfRef(ctx, { kind: "originAxis", axis: "x" })).toEqual({ x: 1, y: 0, z: 0 });
    expect(directionOfRef(ctx, { kind: "construction", step: "f6" })).toEqual({ x: 0, y: 0, z: -1 });
    expect(directionOfRef(ctx, { kind: "coordinateSystem", step: "f7", part: "y" })).toEqual({ x: 0, y: 0, z: 1 });
    expect(directionOfRef(ctx, { kind: "bodyEdge", edge: { body: "b1", edge: "straight" } })).toEqual({ x: 0, y: 1, z: 0 });
    expect(directionOfRef(ctx, { kind: "bodyEdge", edge: { body: "b1", edge: "arc" } })).toBeNull();
    const line = directionOfRef(ctx, { kind: "sketchCurve", sketch: "f1", curve: "l1" })!;
    expect(line.x).toBeCloseTo(0.6, 12);
    expect(line.y).toBeCloseTo(0.8, 12);
    expect(line.z).toBeCloseTo(0, 12);
  });
});

describe("what a click chooses", () => {
  const section = { id: "a1", kind: "section", target: { kind: "allBodies" }, plane: { kind: "originPlane", plane: "xz" } } as AnalysisOf<"section">;
  const draft = { id: "a2", kind: "draft", target: { kind: "allBodies" }, direction: { kind: "originAxis", axis: "z" } } as AnalysisOf<"draft">;

  it("a plane or a direction for a setting, with one click; what is none is refused with a sentence", () => {
    const plane = planePick<"section">("plane");
    expect(plane.once).toBe(true);
    expect(plane.choose(ctx, section, { kind: "face", bodyId: "b1", faceId: 0 })).toEqual({ settings: { plane: onFace("top") } });
    expect(plane.choose(ctx, section, { kind: "face", bodyId: "b1", faceId: 1 })).toEqual({ refused: "main.analysis.pick.noPlane" });
    const direction = directionPick<"draft">("direction");
    expect(direction.choose(ctx, draft, { kind: "face", bodyId: "b1", faceId: 0 })).toEqual({ settings: { direction: onFace("top") } });
    expect(direction.choose(ctx, draft, { kind: "face", bodyId: "b1", faceId: 1 })).toEqual({ refused: "main.analysis.pick.noDirection" });
  });

  it("faces: added, and taken out again but never the last one; the chosen ones are marked", () => {
    const pick = facePick<"draft">();
    const target = { kind: "faces", faces: [{ body: "b1", face: "top" }] } as const;
    expect(pick.choose(ctx, draft, { kind: "face", bodyId: "b1", faceId: 0 })).toEqual({ target });
    const entry = { ...draft, target } as unknown as AnalysisOf<"draft">;
    expect(pick.marked(ctx, entry)).toEqual([{ kind: "face", bodyId: "b1", faceId: 0 }]);
    expect(pick.choose(ctx, entry, { kind: "face", bodyId: "b1", faceId: 0 })).toEqual({ refused: "main.analysis.pick.last" });
  });

  it("faces: a mesh body is refused with the reason, for every kind that colours faces or draws lines on them; one a script has put in can be taken out", () => {
    const withMesh = { doc, view: { ...ctx.view, bodies: [...ctx.view.bodies, { id: "m1", kind: "mesh", preview: false, faces: [{ name: "mesh" }], edges: [] }] } as unknown as ModelView };
    const click = { kind: "face", bodyId: "m1", faceId: 0 } as const;
    for (const kind of ["zebra", "curvatureMap", "draft", "minRadius", "environmentMap", "isocurves", "accessibility"] as const) {
      const entry = { ...draft, kind } as unknown as AnalysisOf<"draft">;
      const pick = analysisOf(kind).picks!.faces!;
      expect({ kind, ...pick.choose(withMesh, entry, click) }).toEqual({ kind, refused: "main.analysis.pick.noMeshFace" });
    }
    const target = { kind: "faces", faces: [{ body: "b1", face: "top" }, { body: "m1", face: "mesh" }] } as const;
    expect(facePick<"draft">().choose(withMesh, { ...draft, target } as unknown as AnalysisOf<"draft">, click)).toEqual({ target: { kind: "faces", faces: [target.faces[0]] } });
  });

  it("bodies: the list never goes below what the kind needs", () => {
    const pick = bodyPick<"interference">(2);
    const entry = (bodies: string[]) => ({ id: "a3", kind: "interference", target: { kind: "bodies", bodies } }) as AnalysisOf<"interference">;
    expect(pick.choose(ctx, entry(["b1", "b2"]), { kind: "body", bodyId: "b3" })).toEqual({ target: { kind: "bodies", bodies: ["b1", "b2", "b3"] } });
    expect(pick.choose(ctx, entry(["b1", "b2"]), { kind: "body", bodyId: "b2" })).toEqual({ refused: "main.analysis.pick.leastTwo" });
    expect(pick.choose(ctx, entry(["b1", "b2"]), { kind: "body", bodyId: "gone" })).toBeNull();
  });
});

describe("the bodies a list starts with", () => {
  const bodies = [{ id: "p", preview: true }, { id: "hidden" }, { id: "m", kind: "mesh" }, { id: "b1" }, { id: "b2" }];
  const world = { ...doc, components: [{ ...doc.components[0]!, bodies: bodies.map((b) => ({ id: b.id, name: b.id, createdBy: "f1", visible: b.id !== "hidden" })) }] };
  const view = { bodies } as unknown as ModelView;

  it("are the first that are shown and that the kind can use, never a hidden one or a preview", () => {
    expect(firstBodies(world, view, 1)).toEqual(["m"]);
    expect(firstBodies(world, view, 2, (b) => b.kind !== "mesh")).toEqual(["b1", "b2"]);
    expect(firstBodies(world, view, 1, (b) => b.kind === "mesh")).toEqual(["m"]);
    expect(firstBodies(world, { bodies: [] } as unknown as ModelView, 2)).toEqual([]);
  });
});

describe("targets about whole bodies", () => {
  const list = (...bodies: string[]) => ({ kind: "bodies" as const, bodies });

  it("lose the bodies that are deleted, and the entry goes when too few are left", () => {
    const left = new Set(["b1", "b2"]);
    expect(bodiesTargets.prune(doc, left, list("b1", "x"))).toEqual(list("b1"));
    expect(bodiesTargets.prune(doc, left, list("x"))).toBeNull();
    expect(interferenceTargets.prune(doc, left, list("b1", "b2", "x"))).toEqual(list("b1", "b2"));
    expect(interferenceTargets.prune(doc, left, list("b1", "x"))).toBeNull();
    const same = list("b1", "b2");
    expect(interferenceTargets.prune(doc, left, same)).toBe(same);
  });

  it("count the same body twice as one", () => {
    expect(interferenceTargets.listIssues(list("b1", "b1"), "target")).toEqual(["target.bodies must name at least 2 bodies."]);
  });

  it("the groups of a mesh cover only bodies that are meshes", () => {
    expect(bodiesTargets.bodies(doc, { kind: "allBodies" })).toEqual(["b1", "b2", "b3"]);
    expect(meshTargets.bodies(doc, { kind: "allBodies" })).toEqual([]);
  });
});

describe("a typed number", () => {
  const settings = { ...doc.settings, lengthUnit: "cm" as const };
  const world = { settings, decimalComma: false };
  const length: NumberRule = { kind: "length", min: 0, max: 1000 };
  const count: NumberRule = { kind: "count", min: 1, max: 100 };

  it("a length is read and shown in the unit of the document and stored in mm", () => {
    expect(readNumber(t, length, "1.5", world)).toEqual({ ok: true, value: 15 });
    expect(readNumber(t, length, "3 mm", world)).toEqual({ ok: true, value: 3 });
    expect(numberText(length, 15, world)).toMatch(/^1\.50*$/);
    expect(numberUnit(length, settings)).toBe("cm");
    expect(numberUnit(count, settings)).toBe("");
  });

  it("says what is wrong: nothing typed, no whole number, outside the limits", () => {
    const messageOf = (rule: NumberRule, text: string): string => {
      const read = readNumber(t, rule, text, world);
      return read.ok ? "" : read.message;
    };
    for (const text of ["", "2.5", "0", "x"]) expect([text, messageOf(count, text)]).not.toEqual([text, ""]);
    expect(messageOf(count, "101")).toContain("100");
    expect(messageOf(length, "101 cm")).not.toBe("");
    expect(readNumber(t, count, " 12 ", world)).toEqual({ ok: true, value: 12 });
  });
});

describe("a colour scale", () => {
  const smooth: AnalysisScale = { kind: "smooth", stops: [{ at: 0, colour: "#000000" }, { at: 1, colour: "#ffffff" }] };
  const bands: AnalysisScale = { kind: "bands", colours: ["#ff0000", "#00ff00", "#0000ff"] };
  const colourAt = (scale: AnalysisScale, value: number, range: { lo: number; hi: number }): number[] => {
    const { width, data } = scaleTexels(scale);
    const i = Math.min(width - 1, Math.floor(scaleCoordinate(scale, value, range) * width));
    return [...data.slice(i * 4, i * 4 + 3)];
  };

  it("smooth: the ends show their exact colour, values beyond them too", () => {
    const range = { lo: -1, hi: 1 };
    for (const low of [-1, -9]) expect(colourAt(smooth, low, range)).toEqual([0, 0, 0]);
    for (const high of [1, 9]) expect(colourAt(smooth, high, range)).toEqual([255, 255, 255]);
  });

  it("bands: whole numbers each have their own colour over the range -0.5 to n - 0.5", () => {
    expect([0, 1, 2].map((v) => colourAt(bands, v, { lo: -0.5, hi: 2.5 }))).toEqual([[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
  });

  it("a range without a width never divides by zero", () => {
    expect(Number.isFinite(scaleCoordinate(smooth, 5, { lo: 5, hi: 5 }))).toBe(true);
  });

  it("the legend names every colour", () => {
    for (const colour of bands.colours) expect(analysisScaleCss(bands)).toContain(colour);
  });
});
