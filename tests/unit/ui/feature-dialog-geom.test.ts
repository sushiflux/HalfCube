// The building blocks of the dialog frame that adds: the selection field for a plane, axis, point, curve or corner (a GeomRef), the
// pick that turns into the stored reference at once (a corner by its persistent name), and the target bodies of a join, cut or intersect.
// The rules are pure functions tested here; the target field is drawn through the frame, like the other fields.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { GeomRef } from "../../../app/src/document/types.ts";
import type { BodyVertex } from "../../../app/src/engine/generated/protocol.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";
import { isCollapsed } from "../../../app/src/ui/feature-dialog/validate.ts";
import { acceptedPickKinds, chosenTexts, entityKindsOf, geomPickField, geomRefText, pickGeomRef, type GeomPickHost, type GeomWords } from "../../../app/src/ui/feature-dialog/geom-pick.ts";
import { hasEnoughTargets, takesSeveralTargets, targetFieldsOf, targetsForOperation, toggledTargets } from "../../../app/src/ui/feature-dialog/targets.ts";
import { PICK_KINDS, type FieldSpec, type TargetsFieldSpec } from "../../../app/src/ui/feature-dialog/types.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { FeatureDialog } = await load<{ FeatureDialog: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/feature-dialog/FeatureDialog.tsx");

const noop = () => undefined;

const vertices: BodyVertex[] = [
  { name: "f2:start:p1", point: { x: 0, y: 0, z: 0 } },
  { name: "f2:start:p2", refName: "f2:start:p2~q1", point: { x: 60, y: 0, z: 0 } },
];

const host = (steps: Record<string, string> = {}): GeomPickHost => ({
  bodies: [{ id: "b1", vertices }],
  stepType: (id) => steps[id],
  lookup: (ref) => (ref.kind === "face" ? { kind: "bodyFace", face: { body: ref.bodyId, face: `f2:face${ref.faceId}` } } : ref.kind === "edge" ? { kind: "bodyEdge", edge: { body: ref.bodyId, edge: `f2:edge${ref.edgeId}` } } : null),
});

describe("what the view offers for a field", () => {
  it("names the kinds of thing a field of each want takes, its own first", () => {
    expect(acceptedPickKinds("plane")).toEqual(["plane", "face"]);
    expect(acceptedPickKinds("axis")).toEqual(["axis", "edge", "curve"]);
    expect(acceptedPickKinds("point")).toEqual(["point", "vertex", "edge"]);
    expect(acceptedPickKinds("curve")).toEqual(["curve", "edge"]);
    expect(acceptedPickKinds("point", true)).toEqual(["vertex"]);
  });

  it("offers the sketch lines to an axis field and the view's filters follow (construction axes, body edges, sketch elements)", () => {
    expect(entityKindsOf(acceptedPickKinds("axis"))).toEqual(["construction", "edge", "sketch"]);
    // The other wants are unchanged: only an axis can be a sketch line.
    for (const want of ["plane", "point"] as const) expect(entityKindsOf(acceptedPickKinds(want))).not.toContain("sketch");
  });

  it("turns the kinds of the field into the kinds of entity the view has to offer, each once", () => {
    expect(entityKindsOf(["plane", "face"])).toEqual(["plane", "construction", "face"]);
    expect(entityKindsOf(["point", "vertex", "edge"])).toEqual(["construction", "sketchPoint", "vertex", "edge"]);
    expect(entityKindsOf(["vertex"])).toEqual(["vertex"]);
    expect(entityKindsOf([])).toEqual([]);
  });

  it("knows every kind of the frame (a kind without entities would never be pickable)", () => {
    expect(PICK_KINDS.filter((kind) => entityKindsOf([kind]).length === 0)).toEqual([]);
  });
});

describe("a pick becomes the reference a step stores, at once", () => {
  it("a corner by its persistent name, the shorter reference name where the engine gives one", () => {
    expect(pickGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 0 }, "point", host())).toEqual({ ok: true, geom: { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:start:p1" } } });
    expect(pickGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 1 }, "point", host())).toEqual({ ok: true, geom: { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:start:p2~q1" } } });
  });

  it("the name does not change when the model is rebuilt and the corners come in another order", () => {
    const picked = pickGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 1 }, "point", host());
    const rebuilt: GeomPickHost = { ...host(), bodies: [{ id: "b1", vertices: [...vertices].reverse() }] };
    // The id of the view is an index of the moment; the stored reference is not.
    expect(pickGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 1 }, "point", rebuilt)).not.toEqual(picked);
    expect(picked).toEqual({ ok: true, geom: { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:start:p2~q1" } } });
  });

  it("a corner that is not in the shown model any more is refused as unknown", () => {
    expect(pickGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 9 }, "point", host())).toEqual({ ok: false, refusal: "unknown" });
    expect(pickGeomRef({ kind: "vertex", bodyId: "b9", vertexId: 0 }, "point", host())).toEqual({ ok: false, refusal: "unknown" });
  });

  it("a corner is a point and nothing else", () => {
    for (const want of ["plane", "axis", "curve"] as const) expect(pickGeomRef({ kind: "vertex", bodyId: "b1", vertexId: 0 }, want, host())).toEqual({ ok: false, refusal: "wrongKind" });
  });

  it("an origin plane is a plane and nothing else", () => {
    expect(pickGeomRef({ kind: "plane", plane: "xz" }, "plane", host())).toEqual({ ok: true, geom: { kind: "originPlane", plane: "xz" } });
    expect(pickGeomRef({ kind: "plane", plane: "xz" }, "axis", host())).toEqual({ ok: false, refusal: "wrongKind" });
  });

  it("construction geometry by the id of its step, when the step is of the type the field takes", () => {
    const steps = { f5: "constructionPlane", f6: "constructionAxis", f7: "constructionPoint", f1: "sketch" };
    expect(pickGeomRef({ kind: "construction", stepId: "f5" }, "plane", host(steps))).toEqual({ ok: true, geom: { kind: "construction", step: "f5" } });
    expect(pickGeomRef({ kind: "construction", stepId: "f6" }, "axis", host(steps))).toEqual({ ok: true, geom: { kind: "construction", step: "f6" } });
    expect(pickGeomRef({ kind: "construction", stepId: "f7" }, "point", host(steps))).toEqual({ ok: true, geom: { kind: "construction", step: "f7" } });
    expect(pickGeomRef({ kind: "construction", stepId: "f5" }, "axis", host(steps))).toEqual({ ok: false, refusal: "wrongConstruction" });
    expect(pickGeomRef({ kind: "construction", stepId: "f1" }, "plane", host(steps))).toEqual({ ok: false, refusal: "wrongConstruction" });
    expect(pickGeomRef({ kind: "construction", stepId: "f99" }, "plane", host(steps))).toEqual({ ok: false, refusal: "unknown" });
    expect(pickGeomRef({ kind: "construction", stepId: "f5" }, "curve", host(steps))).toEqual({ ok: false, refusal: "wrongKind" });
  });

  it("a face, an edge or a sketch element through the host's lookup, when it fits the field", () => {
    expect(pickGeomRef({ kind: "face", bodyId: "b1", faceId: 3 }, "plane", host())).toEqual({ ok: true, geom: { kind: "bodyFace", face: { body: "b1", face: "f2:face3" } } });
    // A face can be a point (the centre of a sphere or torus; the engine refuses any other face for the step), never a curve.
    expect(pickGeomRef({ kind: "face", bodyId: "b1", faceId: 3 }, "point", host())).toEqual({ ok: true, geom: { kind: "bodyFace", face: { body: "b1", face: "f2:face3" } } });
    expect(pickGeomRef({ kind: "face", bodyId: "b1", faceId: 3 }, "curve", host())).toEqual({ ok: false, refusal: "wrongKind" });
    expect(pickGeomRef({ kind: "edge", bodyId: "b1", edgeId: 2 }, "axis", host())).toEqual({ ok: true, geom: { kind: "bodyEdge", edge: { body: "b1", edge: "f2:edge2" } } });
    expect(pickGeomRef({ kind: "edge", bodyId: "b1", edgeId: 2 }, "plane", host())).toEqual({ ok: false, refusal: "wrongKind" });
    expect(pickGeomRef({ kind: "sketch", sketchId: "f1", entityId: 1 }, "curve", host())).toEqual({ ok: false, refusal: "unknown" });
  });

  it("a sketch element becomes the axis a step stores when the host names it as a sketch curve; a sketch point is no axis", () => {
    const sketches: GeomPickHost = {
      ...host(),
      lookup: (ref) => (ref.kind === "sketch" ? (ref.entityId === 1 ? { kind: "sketchCurve", sketch: ref.sketchId, curve: "l3" } : { kind: "sketchPoint", sketch: ref.sketchId, point: "p2" }) : null),
    };
    expect(pickGeomRef({ kind: "sketch", sketchId: "f1", entityId: 1 }, "axis", sketches)).toEqual({ ok: true, geom: { kind: "sketchCurve", sketch: "f1", curve: "l3" } });
    expect(pickGeomRef({ kind: "sketch", sketchId: "f1", entityId: 2 }, "axis", sketches)).toEqual({ ok: false, refusal: "wrongKind" });
    expect(pickGeomRef({ kind: "sketch", sketchId: "f1", entityId: 1 }, "plane", sketches)).toEqual({ ok: false, refusal: "wrongKind" });
  });

  it("without a lookup the host offers no faces, edges or sketch elements", () => {
    const bare: GeomPickHost = { bodies: [], stepType: () => undefined };
    expect(pickGeomRef({ kind: "face", bodyId: "b1", faceId: 0 }, "plane", bare)).toEqual({ ok: false, refusal: "wrongKind" });
  });

  it("a body, a component and a profile are no reference of a plane, an axis, a point or a curve", () => {
    const refs: EntityRef[] = [{ kind: "body", bodyId: "b1" }, { kind: "component", componentId: "root" }, { kind: "profile", sketchId: "f1", regionId: "r" }];
    for (const ref of refs) for (const want of ["plane", "axis", "point", "curve"] as const) expect(pickGeomRef(ref, want, host()).ok).toBe(false);
  });
});

const words: GeomWords = {
  bodyName: (id) => `Körper ${id}`,
  stepName: (id) => `Schritt ${id}`,
  kindWord: (kind) => ({ vertex: "Ecke", edge: "Kante", face: "Fläche" })[kind],
  originName: (ref) => (ref.kind === "originPlane" ? ref.plane.toUpperCase() : ref.kind === "originAxis" ? `${ref.axis.toUpperCase()}-Achse` : "Ursprung"),
  sketchName: (sketch, element) => `${sketch} · ${element}`,
  systemPartName: (step, part) => `Schritt ${step}, ${part}`,
};

describe("what a stored reference is called in its field", () => {
  it("names a corner by its kind and its body, an origin element by its own name, construction by its step", () => {
    const refs: GeomRef[] = [
      { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:start:p1" } },
      { kind: "bodyEdge", edge: { body: "b1", edge: "e" } },
      { kind: "bodyFace", face: { body: "b1", face: "f" } },
      { kind: "originPlane", plane: "xy" },
      { kind: "originAxis", axis: "x" },
      { kind: "originPoint" },
      { kind: "construction", step: "f5" },
      { kind: "sketchCurve", sketch: "f1", curve: "l3" },
      { kind: "sketchPoint", sketch: "f1", point: "p2" },
    ];
    expect(refs.map((r) => geomRefText(r, words))).toEqual(["Ecke · Körper b1", "Kante · Körper b1", "Fläche · Körper b1", "XY", "X-Achse", "Ursprung", "Schritt f5", "f1 · l3", "f1 · p2"]);
  });

  it("lists the texts of the fields a step has set, in order", () => {
    expect(chosenTexts([{ kind: "originPoint" }, undefined, { kind: "originPlane", plane: "yz" }], words)).toEqual(["Ursprung", "YZ"]);
    expect(chosenTexts([], words)).toEqual([]);
  });
});

describe("the selection field of a reference", () => {
  it("takes its kind from the want and offers the things that serve it", () => {
    const field = geomPickField({ id: "axis", label: "Achse", want: "axis", chosen: [], emptyText: "Keine Achse gewählt", testId: "t-axis" });
    expect(field).toMatchObject({ type: "pick", kind: "axis", accepts: ["axis", "edge", "curve"], chosen: [], testId: "t-axis" });
    expect("multiple" in field).toBe(false);
  });

  it("is a face field or an edge field: only faces, only edges, the kind and the filter of the plain thing", () => {
    const face = geomPickField({ id: "face", label: "Fläche", want: "face", chosen: [], emptyText: "Keine Fläche gewählt", testId: "t-face" });
    expect(face).toMatchObject({ type: "pick", kind: "face", accepts: ["face"], chosen: [], testId: "t-face" });
    const edges = geomPickField({ id: "edges", label: "Kanten", want: "edge", multiple: true, chosen: ["a"], emptyText: "Keine Kante gewählt", onClear: noop, tip: "Kanten wählen" });
    expect(edges).toMatchObject({ kind: "edge", accepts: ["edge"], multiple: true, chosen: ["a"], tip: "Kanten wählen" });
    expect(edges.onClear).toBe(noop);
    expect(entityKindsOf(face.accepts!)).toEqual(["face"]);
    expect(entityKindsOf(edges.accepts!)).toEqual(["edge"]);
    // The field of a face or an edge has the same optional parts as the others: lost, and nothing it was not given.
    const lost = geomPickField({ id: "face", label: "Fläche", want: "face", chosen: [], emptyText: "x", lost: { onRepick: noop, kind: "ambiguous" } });
    expect(lost.lost).toMatchObject({ kind: "ambiguous" });
    expect("multiple" in face || "tip" in face || "lost" in face || "hidden" in face).toBe(false);
  });

  it("keeps the room of a row that comes and goes (hidden), for every want, and says nothing when it is not given", () => {
    for (const want of ["face", "edge", "plane", "axis", "point", "curve"] as const) {
      expect(geomPickField({ id: "x", label: "X", want, chosen: [], emptyText: "x", hidden: true }).hidden).toBe(true);
      expect(geomPickField({ id: "x", label: "X", want, chosen: [], emptyText: "x", hidden: false }).hidden).toBe(false);
      expect("hidden" in geomPickField({ id: "x", label: "X", want, chosen: [], emptyText: "x" })).toBe(false);
    }
  });

  it("passes on that a hidden row takes no room (collapse), for every want, and says nothing when it is not given", () => {
    for (const want of ["face", "edge", "plane", "axis", "point", "curve"] as const) {
      const collapsed = geomPickField({ id: "x", label: "X", want, chosen: [], emptyText: "x", hidden: true, collapse: true });
      expect(collapsed).toMatchObject({ hidden: true, collapse: true });
      expect(isCollapsed(collapsed)).toBe(true);
      expect("collapse" in geomPickField({ id: "x", label: "X", want, chosen: [], emptyText: "x", hidden: true })).toBe(false);
    }
  });

  it("is a corner field with the want point: corners only, the kind vertex", () => {
    const field = geomPickField({ id: "corner", label: "Ecke", want: "point", corner: true, chosen: ["Ecke · Körper1"], emptyText: "Keine Ecke gewählt" });
    expect(field).toMatchObject({ kind: "vertex", accepts: ["vertex"], chosen: ["Ecke · Körper1"] });
  });

  it("can take several (the path of a sweep) and can be cleared", () => {
    const field = geomPickField({ id: "path", label: "Pfad", want: "curve", multiple: true, chosen: ["a", "b"], emptyText: "Kein Pfad gewählt", onClear: noop });
    expect(field).toMatchObject({ kind: "curve", multiple: true });
    expect(field.onClear).toBe(noop);
  });
});

describe("the target bodies of a join, cut or intersect", () => {
  it("a join takes the body clicked alone; a cut and an intersect add it or take it out again, in the order of the choice", () => {
    expect(takesSeveralTargets("join")).toBe(false);
    expect(takesSeveralTargets("cut")).toBe(true);
    expect(takesSeveralTargets("intersect")).toBe(true);
    expect(toggledTargets("join", ["b1"], "b2")).toEqual(["b2"]);
    expect(toggledTargets("join", ["b1"], "b1")).toEqual(["b1"]);
    expect(toggledTargets("cut", ["b1"], "b2")).toEqual(["b1", "b2"]);
    expect(toggledTargets("cut", ["b1", "b2", "b3"], "b2")).toEqual(["b1", "b3"]);
    expect(toggledTargets("intersect", [], "b3")).toEqual(["b3"]);
  });

  it("becomes what the new operation allows when the operation changes", () => {
    const offered = ["b1", "b2", "b3"];
    expect(targetsForOperation("newBody", ["b1", "b2"], offered)).toEqual([]);
    expect(targetsForOperation("join", ["b2", "b3"], offered)).toEqual(["b2"]);
    expect(targetsForOperation("cut", ["b2", "b3"], offered)).toEqual(["b2", "b3"]);
    expect(targetsForOperation("intersect", ["b2", "b9"], offered)).toEqual(["b2"]);
    expect(targetsForOperation("join", ["b9"], offered)).toEqual([]);
  });

  it("needs a target for every operation but newBody", () => {
    expect(hasEnoughTargets("newBody", [])).toBe(true);
    for (const operation of ["join", "cut", "intersect"] as const) {
      expect(hasEnoughTargets(operation, [])).toBe(false);
      expect(hasEnoughTargets(operation, ["b1"])).toBe(true);
    }
  });

  it("hands the choice to the step as its fields: the first body, the others as moreTargets", () => {
    expect(targetFieldsOf(["b1", "b2", "b3"])).toEqual({ body: "b1", moreTargets: ["b2", "b3"] });
    expect(targetFieldsOf(["b1"])).toEqual({ body: "b1" });
    expect(targetFieldsOf([])).toEqual({ body: "" });
  });
});

function render(fields: readonly FieldSpec[]): string {
  return renderToStaticMarkup(
    createElement(FeatureDialog, {
      id: "t",
      title: "Testfunktion",
      glyph: "fnExtrude",
      ariaLabel: "Testfunktion",
      closeLabel: "Fenster schließen",
      fields,
      message: { text: "", problem: false },
      focusKey: "",
      canConfirm: true,
      confirming: false,
      onConfirm: noop,
      onCancel: noop,
    }),
  );
}

describe("the targets field in the frame", () => {
  beforeAll(() => i18n.setLanguage("de"));
  const spec = (over: Partial<TargetsFieldSpec>): TargetsFieldSpec => ({
    type: "targets",
    id: "targets",
    label: "Zielkörper",
    operation: "cut",
    ariaLabel: "Zielkörper",
    options: [
      { id: "b1", name: "Körper1" },
      { id: "b2", name: "Körper2" },
    ],
    chosen: ["b2"],
    onChange: noop,
    empty: { text: "Es gibt noch keinen Körper.", testId: "t-targets-empty" },
    testIdPrefix: "t-target",
    ...over,
  });

  it("draws a check box per body for a cut and an intersect, the chosen ones checked", () => {
    const html = render([spec({})]);
    expect(html).toContain('data-testid="t-target-list"');
    expect(html).toContain('data-testid="t-target-b1"');
    expect(html).toContain('data-testid="t-target-b2"');
    expect(html).toContain("Körper1");
    const input = (id: string) => new RegExp(`<input[^>]*data-testid="t-target-${id}"[^>]*>`).exec(html)?.[0] ?? "";
    expect(input("b2")).toContain("checked");
    expect(input("b1")).not.toContain("checked");
  });

  it("draws one bar for a join: one body, no check boxes", () => {
    const html = render([spec({ operation: "join", chosen: ["b1"] })]);
    expect(html).not.toContain('data-testid="t-target-list"');
    expect(html).toContain('data-testid="t-target-b1"');
    expect(html).toContain('data-testid="t-target-b2"');
  });

  it("says why there is nothing to choose while no body is on offer", () => {
    const html = render([spec({ options: [], chosen: [] })]);
    expect(html).toContain('data-testid="t-targets-empty"');
    expect(html).toContain("Es gibt noch keinen Körper.");
    expect(html).not.toContain('data-testid="t-target-list"');
  });

  it("is a row like the others, with its label", () => {
    expect(render([spec({})])).toContain("Zielkörper");
  });

  it("stands under its question, for a cut and a join alike (the question is longer than the column of the names)", () => {
    for (const operation of ["cut", "join"] as const) {
      const html = render([spec({ operation, chosen: ["b1"] })]);
      expect(html).toContain('<span class="mb-1 block text-[12px] font-medium text-muted">Zielkörper</span>');
      expect(html).not.toContain("grid-cols-[var(--hc-label-w,78px)_1fr]");
    }
    // Where there is nothing to choose, the sentence that says so stands under the question too.
    expect(render([spec({ options: [], chosen: [] })])).toContain('<span class="mb-1 block text-[12px] font-medium text-muted">Zielkörper</span>');
  });

  it("takes no room while the result is a new body, and keeps no wrapper either", () => {
    const hidden = render([spec({ hidden: true })]);
    expect(hidden).not.toContain("Zielkörper");
    expect(hidden).not.toContain("invisible");
    expect(render([spec({ hidden: false })])).toContain("Zielkörper");
  });
});
