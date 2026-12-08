// The construction planes, axes and points of basic ways on the app side: the methods (slots, values, definitions both ways, where a
// pick goes), what a pick of the view is as a plane, an axis or a point, the command as a state machine (one undo step at OK, nothing at Cancel,
// the dialog claim) and the rules of its dialog (when OK works, which message shows).
import { describe, expect, it } from "vitest";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import {
  axisDefinition,
  entitiesOf,
  formOfAxis,
  formOfPlane,
  formOfPoint,
  hasOriginPoint,
  needsBody,
  planeDefinition,
  pointDefinition,
  slotForPick,
  slotsOf,
  START_ANGLE,
  toggleOriginPoint,
  typeOfMethod,
  valueOf,
} from "../../../app/src/steps/construction-common/methods.ts";
import { datumPick, polylineIsStraight } from "../../../app/src/steps/construction-common/pick.ts";
import { entityOfGeom } from "../../../app/src/steps/construction-common/use-datum-step.tsx";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const xy = { kind: "originPlane", plane: "xy" } as const;
const top = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } as const;
const xAxis = { kind: "originAxis", axis: "x" } as const;

describe("the methods", () => {
  it("say what they need and start lengths at 10 mm and angles at 90°", () => {
    expect(valueOf("offset")?.start).toEqual({ value: 10, unit: "mm" });
    expect(valueOf("angle")?.start).toEqual(START_ANGLE);
    expect(valueOf("midplane")).toBeNull();
    expect(entitiesOf("angle")).toEqual(["construction", "edge", "sketch", "plane", "face"]);
    expect(entitiesOf("faceAxis")).toEqual(["face"]);
  });

  it("build a definition only when it is complete, and give the form back", () => {
    expect(planeDefinition("offset", {}, { value: 3, unit: "mm" })).toBeNull();
    const angle = planeDefinition("angle", { axis: xAxis, plane: xy }, { value: 30, unit: "deg" })!;
    expect(formOfPlane(angle)).toEqual({
      method: "angle",
      refs: { axis: xAxis, plane: xy },
      value: { value: 30, unit: "deg" },
    });
    expect(formOfPlane({ kind: "threePoints", points: [] })).toBeNull();
    expect(axisDefinition("faceAxis", { face: xy })).toBeNull();
    const edge = axisDefinition("edge", {
      edge: { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } },
    })!;
    expect(formOfAxis(edge)?.method).toBe("edge");
  });

  it("send a pick to the slot that takes it", () => {
    expect(slotForPick("offset", {}, { asPlane: top })).toEqual({
      key: "plane",
      geom: top,
    });
    expect(slotForPick("offset", {}, { asAxis: xAxis })).toBeNull();
    expect(slotForPick("angle", {}, { asAxis: xAxis })?.key).toBe("axis");
    expect(slotForPick("angle", { axis: xAxis }, { asPlane: xy })?.key).toBe("plane");
    expect(slotForPick("midplane", {}, { asPlane: xy })?.key).toBe("plane1");
    expect(slotForPick("midplane", { plane1: xy }, { asPlane: top })?.key).toBe("plane2");
    expect(slotForPick("midplane", { plane1: xy, plane2: top }, { asPlane: xy })?.key).toBe("plane2");
    expect(slotForPick("faceAxis", {}, { asAxis: { kind: "bodyEdge", edge: { body: "b1", edge: "e" } } })).toBeNull();
  });
});

describe("what a pick of the view is", () => {
  const body = (): BodyView => ({
    id: "b1",
    featureId: "f2",
    meshKey: "k",
    preview: false,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [
      {
        name: "f2:end",
        surface: "plane",
        triangleStart: 0,
        triangleCount: 0,
        plane: { point: { x: 0, y: 0, z: 10 }, normal: { x: 0, y: 0, z: 1 } },
      },
      {
        name: "f4:side:c1",
        surface: "cylinder",
        triangleStart: 0,
        triangleCount: 0,
      },
      {
        name: "f5:side:s1",
        surface: "sphere",
        triangleStart: 0,
        triangleCount: 0,
      },
    ],
    edges: [
      { name: "f2:lateral:p1", pointStart: 0, pointCount: 3 },
      { name: "f4:end:c1", pointStart: 3, pointCount: 3 },
    ],
    mesh: {
      positions: new Float32Array(),
      normals: new Float32Array(),
      indices: new Uint32Array(),
      triangleFace: new Uint32Array(),
      edgePoints: new Float32Array([0, 0, 0, 0, 0, 5, 0, 0, 10, 1, 0, 0, 0, 1, 0, -1, 0, 0]),
    },
  });
  const world = { bodies: [body()], timeline: faceJoinDocument().timeline };

  it("turns faces, edges, origin planes and construction steps into references", () => {
    expect(datumPick({ kind: "plane", plane: "xz" }, world)).toEqual({
      asPlane: { kind: "originPlane", plane: "xz" },
    });
    expect(datumPick({ kind: "face", bodyId: "b1", faceId: 0 }, world)).toEqual({ asPlane: top });
    expect(datumPick({ kind: "face", bodyId: "b1", faceId: 1 }, world)).toEqual({
      asAxis: { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } },
    });
    expect(datumPick({ kind: "face", bodyId: "b1", faceId: 2 }, world)).toEqual({ refusal: "faceUnsuitable" });
    expect(datumPick({ kind: "edge", bodyId: "b1", edgeId: 0 }, world)).toEqual({
      asAxis: {
        kind: "bodyEdge",
        edge: { body: "b1", edge: "f2:lateral:p1" },
      },
    });
    expect(datumPick({ kind: "edge", bodyId: "b1", edgeId: 1 }, world)).toEqual({ refusal: "edgeNotStraight" });
    expect(datumPick({ kind: "face", bodyId: "b9", faceId: 0 }, world)).toEqual({ refusal: "unknown" });
    expect(datumPick({ kind: "body", bodyId: "b1" }, world)).toEqual({
      refusal: "wrongKind",
    });
  });

  it("reads a polyline as straight only when every point lies on its line", () => {
    expect(polylineIsStraight(new Float32Array([0, 0, 0, 1, 1, 1, 2, 2, 2]), 0, 3)).toBe(true);
    expect(polylineIsStraight(new Float32Array([0, 0, 0, 1, 1.1, 1, 2, 2, 2]), 0, 3)).toBe(false);
    expect(polylineIsStraight(new Float32Array([0, 0, 0]), 0, 1)).toBe(false);
  });
});

function commandSetup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), {
    names: {
      sketch: (i) => `Skizze${i}`,
      extrude: (i) => `Extrusion${i}`,
      body: (i) => `Körper${i}`,
    },
  });
  let claimed = 0;
  const dialogs = {
    claimDialog: () => {
      claimed += 1;
      return () => {
        claimed -= 1;
      };
    },
  };
  const command = new DatumCommand(
    model,
    {
      type: "constructionPlane",
      defaultName: (n) => `Ebene${n}`,
      settings: () => model.document.getSnapshot().settings,
      decimalComma: true,
    },
    dialogs,
  );
  return { model, command, store: model.document, claimed: () => claimed };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const { t } = makeState("de");

describe("the construction command and its dialog", () => {
  it("starts an offset plane at 10 mm, previews once the plane is chosen, and commits one undo step", async () => {
    const { command, store, claimed } = commandSetup();
    const depth = undoDepth(store);
    command.begin("offset");
    expect(claimed()).toBe(1);
    let s = command.getState();
    expect(s).toMatchObject({
      phase: "dialog",
      mode: "create",
      name: "Ebene1",
      text: "10",
    });
    expect(canConfirm(s)).toBe(false);
    expect(datumMessage(t, s, true).text).toBe(t("steps.constructionPlane.hintOffset"));
    command.setRef("plane", top);
    await settle();
    s = command.getState();
    expect(canConfirm(s)).toBe(true);
    expect(datumMessage(t, s, true).text).toBe(t("steps.constructionPlane.ready"));
    command.setText("2,5");
    expect(await command.confirm()).toBe(true);
    expect(claimed()).toBe(0);
    expect(command.getState().phase).toBe("idle");
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({
      kind: "offset",
      plane: top,
      distance: { value: 2.5, unit: "mm" },
    });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("says why a typed value does not read, and Cancel changes nothing", () => {
    const { command, store, claimed } = commandSetup();
    const before = store.getSnapshot();
    command.begin("angle");
    command.setRef("axis", xAxis);
    command.setRef("plane", xy);
    command.setText("abc");
    const s = command.getState();
    expect(canConfirm(s)).toBe(false);
    expect(datumMessage(t, s, true).problem).toBe(true);
    command.cancel();
    expect(store.getSnapshot()).toBe(before);
    expect(claimed()).toBe(0);
  });

  it("shows the engine's refusal of the preview under the dialog and keeps the document", async () => {
    const { command, store, model } = commandSetup({
      stepProblem: (st) => (st.type === "constructionPlane" ? { code: "datum_degenerate", message: "test", refs: [] } : null),
    });
    const before = store.getSnapshot();
    command.begin("midplane");
    command.setRef("plane1", xy);
    command.setRef("plane2", xy);
    await settle();
    const doc: HalfCubeDocument = model.document.getSnapshot();
    const failure = failureText(t, command.getState(), doc, true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(await command.confirm()).toBe(false);
    expect(command.getState().failure?.kind).toBe("rejected");
    expect(store.getSnapshot()).toBe(before);
  });

  it("opens an existing plane with its values and a reference to a later step is refused at once", async () => {
    const { command, store } = commandSetup();
    command.begin("offset");
    command.setRef("plane", xy);
    await command.confirm();
    const first = store.getSnapshot().timeline.at(-1)!.id;
    command.begin("offset");
    command.setRef("plane", { kind: "construction", step: first });
    await command.confirm();
    const second = store.getSnapshot().timeline.at(-1)!.id;
    command.edit(first);
    expect(command.getState()).toMatchObject({
      mode: "edit",
      method: "offset",
      refs: { plane: xy },
      text: "10",
    });
    command.setRef("plane", { kind: "construction", step: second });
    const s = command.getState();
    expect(s.view.invalid).not.toBeNull();
    expect(canConfirm(s)).toBe(false);
    expect(datumMessage(t, s, true).text).toBe(t("steps.constructionPlane.notBefore"));
    command.cancel();
  });

  it("lists a selection field per reference (the origin axes are clicked in the view, no row of their own) and the number last", () => {
    const { command, store } = commandSetup();
    command.begin("angle");
    command.setRef("axis", xAxis);
    const fields = datumFields(t, command.getState(), datumWords(t, store.getSnapshot()), {
      clear: () => undefined,
      originPoint: () => undefined,
      clearPath: () => undefined,
      setPosition: () => undefined,
      setFlip: () => undefined,
      setWhichText: () => undefined,
      number: {
        unit: "mm",
        unitName: "Millimeter",
        decimalComma: true,
        onText: () => undefined,
        names: null,
      },
    });
    expect(fields.map((f) => f.id)).toEqual(["axis", "plane", "angle"]);
    expect(fields[0]).toMatchObject({
      type: "pick",
      chosen: [t("main.tree.axisX")],
    });
    expect(fields[2]).toMatchObject({
      type: "angle",
      value: "90",
      primary: true,
    });
    command.cancel();
  });
});

// -------------- points

const corner = (name: string, body = "b1"): GeomRef => ({ kind: "bodyVertex", vertex: { body, vertex: name } });
const c1 = corner("f2:end:p1");
const c2 = corner("f2:end:p2");
const c3 = corner("f2:end:p3");
const origin = { kind: "originPoint" } as const;
const pointStepRef = (step: string): GeomRef => ({ kind: "construction", step });

describe("the point methods", () => {
  it("name their slots, the things of the view they offer, and have no number", () => {
    expect(slotsOf("threePoints").map((s) => s.key)).toEqual(["point1", "point2", "point3"]);
    expect(slotsOf("twoPoints").map((s) => s.key)).toEqual(["point1", "point2"]);
    expect(slotsOf("vertex")).toEqual([{ key: "vertex", want: "point", entities: ["vertex"], corner: true }]);
    expect(entitiesOf("threePoints")).toEqual(["vertex", "construction"]);
    expect(entitiesOf("vertex")).toEqual(["vertex"]);
    for (const m of ["threePoints", "twoPoints", "vertex"] as const) expect(valueOf(m)).toBeNull();
    expect(["offset", "threePoints", "faceAxis", "twoPoints", "vertex"].map((m) => typeOfMethod(m as never))).toEqual([
      "constructionPlane",
      "constructionPlane",
      "constructionAxis",
      "constructionAxis",
      "constructionPoint",
    ]);
  });

  it("need a body, except the planes that build on planes", () => {
    expect(["offset", "angle", "midplane"].map((m) => needsBody(m as never))).toEqual([false, false, false]);
    expect(["threePoints", "twoPoints", "vertex", "faceAxis", "edge"].map((m) => needsBody(m as never))).toEqual([true, true, true, true, true]);
  });

  it("build a definition only when every point is chosen, and give the form back", () => {
    expect(planeDefinition("threePoints", { point1: c1, point2: c2 }, null)).toBeNull();
    const plane = planeDefinition("threePoints", { point1: c1, point2: origin, point3: pointStepRef("f7") }, null)!;
    expect(plane).toEqual({ kind: "threePoints", points: [c1, origin, pointStepRef("f7")] });
    expect(formOfPlane(plane)).toEqual({ method: "threePoints", refs: { point1: c1, point2: origin, point3: pointStepRef("f7") }, value: null });
    // A list that is not three long cannot be opened.
    expect(formOfPlane({ kind: "threePoints", points: [c1, c2] })).toBeNull();
    expect(axisDefinition("twoPoints", { point1: c1 })).toBeNull();
    const axis = axisDefinition("twoPoints", { point1: c1, point2: c3 })!;
    expect(axis).toEqual({ kind: "twoPoints", point1: c1, point2: c3 });
    expect(formOfAxis(axis)).toEqual({ method: "twoPoints", refs: { point1: c1, point2: c3 }, value: null });
    expect(pointDefinition("vertex", {})).toBeNull();
    // Only a corner makes a point at a corner.
    expect(pointDefinition("vertex", { vertex: pointStepRef("f7") })).toBeNull();
    const point = pointDefinition("vertex", { vertex: c3 })!;
    expect(point).toEqual({ kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p3" } });
    expect(formOfPoint(point)).toEqual({ method: "vertex", refs: { vertex: c3 }, value: null });
  });

  it("send a pick of a point to the first free slot, the next one to the last when all are taken", () => {
    expect(slotForPick("threePoints", {}, { asPoint: c1 })).toEqual({ key: "point1", geom: c1 });
    expect(slotForPick("threePoints", { point1: c1 }, { asPoint: c2 })?.key).toBe("point2");
    expect(slotForPick("threePoints", { point1: c1, point3: c3 }, { asPoint: c2 })?.key).toBe("point2");
    expect(slotForPick("threePoints", { point1: c1, point2: c2, point3: c3 }, { asPoint: origin })?.key).toBe("point3");
    expect(slotForPick("twoPoints", { point1: c1, point2: c2 }, { asPoint: c3 })?.key).toBe("point2");
    // A plane or an axis is no point; a construction point is none for a corner input.
    expect(slotForPick("twoPoints", {}, { asPlane: top, asAxis: xAxis })).toBeNull();
    expect(slotForPick("vertex", {}, { asPoint: c1 })).toEqual({ key: "vertex", geom: c1 });
    expect(slotForPick("vertex", {}, { asPoint: pointStepRef("f7") })).toBeNull();
    expect(slotForPick("vertex", {}, { asPlane: top })).toBeNull();
  });

  it("switch the origin point on and off in the points of a method", () => {
    expect(toggleOriginPoint("threePoints", {})).toEqual({ point1: origin });
    expect(toggleOriginPoint("threePoints", { point1: c1 })).toEqual({ point1: c1, point2: origin });
    expect(toggleOriginPoint("twoPoints", { point1: c1, point2: c2 })).toEqual({ point1: c1, point2: origin });
    expect(toggleOriginPoint("twoPoints", { point1: origin, point2: c2 })).toEqual({ point2: c2 });
    expect(hasOriginPoint("twoPoints", { point1: origin })).toBe(true);
    expect(hasOriginPoint("twoPoints", { point1: c1 })).toBe(false);
    // A method without a list of points has no origin point.
    const refs = { plane: top };
    expect(toggleOriginPoint("offset", refs)).toBe(refs);
  });
});

describe("what a pick of a corner or a construction point is", () => {
  const vertices = [
    { name: "f2:end:p1", point: { x: 0, y: 0, z: 10 } },
    { name: "f2:end:p2", refName: "p2", point: { x: 60, y: 0, z: 10 } },
  ];
  const body = (preview = false): BodyView =>
    ({ id: "b1", featureId: "f2", meshKey: "k", preview, volume: 1, area: 1, faces: [], edges: [], vertices, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } } }) as unknown as BodyView;
  const doc = faceJoinDocument();
  const timeline = [
    ...doc.timeline,
    { id: "f8", type: "constructionPoint", name: "Punkt1", component: "root", visible: true, definition: { kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p1" } } } satisfies ConstructionPointFeature,
  ];

  it("turns a corner into the reference with its short name, and a construction point into a step reference", () => {
    expect(datumPick({ kind: "vertex", bodyId: "b1", vertexId: 0 }, { bodies: [body()], timeline })).toEqual({ asPoint: corner("f2:end:p1") });
    expect(datumPick({ kind: "vertex", bodyId: "b1", vertexId: 1 }, { bodies: [body()], timeline })).toEqual({ asPoint: corner("p2") });
    expect(datumPick({ kind: "construction", stepId: "f8" }, { bodies: [], timeline })).toEqual({ asPoint: pointStepRef("f8") });
  });

  it("refuses a corner that is not in the shown model, one of a preview body, and a construction step that is no point", () => {
    expect(datumPick({ kind: "vertex", bodyId: "b1", vertexId: 5 }, { bodies: [body()], timeline })).toEqual({ refusal: "unknown" });
    expect(datumPick({ kind: "vertex", bodyId: "b1", vertexId: 0 }, { bodies: [body(true)], timeline })).toEqual({ refusal: "unknown" });
    expect(datumPick({ kind: "vertex", bodyId: "b9", vertexId: 0 }, { bodies: [body()], timeline })).toEqual({ refusal: "unknown" });
    expect(datumPick({ kind: "construction", stepId: "f1" }, { bodies: [], timeline })).toEqual({ refusal: "wrongKind" });
  });
});

function typedSetup(type: "constructionAxis" | "constructionPoint", options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type, defaultName: (n) => (type === "constructionAxis" ? `Achse${n}` : `Punkt${n}`), settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

describe("the commands of the point methods", () => {
  it("makes a plane through three points: the points are chosen one by one, the origin through its choice, and OK is one undo step", async () => {
    const { command, store } = commandSetup();
    const depth = undoDepth(store);
    command.begin("threePoints");
    let s = command.getState();
    expect(s).toMatchObject({ method: "threePoints", text: "", value: null, name: "Ebene1" });
    expect(canConfirm(s)).toBe(false);
    expect(datumMessage(t, s, true).text).toBe(t("steps.constructionPlane.hintThreePoints"));
    command.setRef("point1", c1);
    command.setRef("point2", c2);
    expect(canConfirm(command.getState())).toBe(false);
    command.toggleOriginPoint();
    expect(command.getState().refs).toEqual({ point1: c1, point2: c2, point3: origin });
    await settle();
    s = command.getState();
    expect(canConfirm(s)).toBe(true);
    expect(datumMessage(t, s, true).text).toBe(t("steps.constructionPlane.ready"));
    expect(await command.confirm()).toBe(true);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({ kind: "threePoints", points: [c1, c2, origin] });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("opens a plane through three points for editing, with its points; the origin choice replaces the last point and takes itself away again", async () => {
    const { command, store } = commandSetup();
    command.begin("threePoints");
    command.setRef("point1", c1);
    command.setRef("point2", c2);
    command.setRef("point3", c3);
    await settle();
    await command.confirm();
    const id = store.getSnapshot().timeline.at(-1)!.id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "threePoints", refs: { point1: c1, point2: c2, point3: c3 } });
    command.toggleOriginPoint();
    // All three are chosen: the origin replaces the last one, and chosen again it goes.
    expect(command.getState().refs).toEqual({ point1: c1, point2: c2, point3: origin });
    command.toggleOriginPoint();
    expect(command.getState().refs).toEqual({ point1: c1, point2: c2 });
    command.cancel();
  });

  it("makes an axis through two points, and a point at a corner", async () => {
    const axis = typedSetup("constructionAxis");
    axis.command.begin("twoPoints");
    expect(canConfirm(axis.command.getState())).toBe(false);
    axis.command.setRef("point1", origin);
    axis.command.setRef("point2", c3);
    await settle();
    expect(await axis.command.confirm()).toBe(true);
    expect((axis.store.getSnapshot().timeline.at(-1) as ConstructionAxisFeature).definition).toEqual({ kind: "twoPoints", point1: origin, point2: c3 });

    const point = typedSetup("constructionPoint");
    point.command.begin("vertex");
    expect(point.command.getState()).toMatchObject({ method: "vertex", name: "Punkt1" });
    expect(datumMessage(t, point.command.getState(), true).text).toBe(t("steps.constructionPoint.hintVertex"));
    point.command.setRef("vertex", c3);
    await settle();
    expect(datumMessage(t, point.command.getState(), true).text).toBe(t("steps.constructionPoint.ready"));
    expect(await point.command.confirm()).toBe(true);
    const made = point.store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made).toMatchObject({ type: "constructionPoint", visible: true, component: "root", definition: { kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p3" } } });
  });

  it("shows the engine's refusal of two points in one place under the dialog and keeps the document", async () => {
    const { command, store, model } = typedSetup("constructionAxis", { stepProblem: (st) => (st.type === "constructionAxis" ? { code: "datum_degenerate", message: "test", refs: [] } : null) });
    const before = store.getSnapshot();
    command.begin("twoPoints");
    command.setRef("point1", c1);
    command.setRef("point2", c1);
    await settle();
    expect(failureText(t, command.getState(), model.document.getSnapshot(), true)?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(await command.confirm()).toBe(false);
    expect(command.getState().failure?.kind).toBe("rejected");
    expect(store.getSnapshot()).toBe(before);
  });

  it("lists a pick field per point, then the origin point as a choice; a corner input offers only corners", () => {
    const { command, store } = commandSetup();
    command.begin("threePoints");
    command.setRef("point1", origin);
    const words = datumWords(t, store.getSnapshot());
    const actions = { clear: () => undefined, clearPath: () => undefined, setPosition: () => undefined, setFlip: () => undefined, setWhichText: () => undefined, originPoint: () => undefined, number: { unit: "mm", unitName: "Millimeter", decimalComma: true, onText: () => undefined, names: null } };
    const fields = datumFields(t, command.getState(), words, actions);
    expect(fields.map((f) => f.id)).toEqual(["point1", "point2", "point3", "originPoint"]);
    expect(fields[0]).toMatchObject({ type: "pick", chosen: [t("main.tree.origin")], label: t("steps.constructionPlane.point1") });
    expect(fields[3]).toMatchObject({ type: "choice", value: "origin" });
    command.cancel();

    const vertex = typedSetup("constructionPoint");
    vertex.command.begin("vertex");
    const vertexFields = datumFields(t, vertex.command.getState(), datumWords(t, vertex.store.getSnapshot()), actions);
    expect(vertexFields.map((f) => f.id)).toEqual(["vertex"]);
    expect(vertexFields[0]).toMatchObject({ type: "pick", kind: "vertex", label: t("steps.constructionPoint.vertex"), emptyText: t("steps.constructionPoint.noVertex") });
    vertex.command.cancel();
  });
});

describe("what is chosen is marked in the view", () => {
  const vertices = [
    { name: "f2:end:p1", point: { x: 0, y: 0, z: 10 } },
    { name: "f2:end:p2", refName: "p2", point: { x: 60, y: 0, z: 10 } },
  ];
  const bodies = [{ id: "b1", vertices }] as unknown as BodyView[];

  it("finds a corner by its name or its short name, and a construction point by its step; the origin axes and the origin point are construction picks with reserved ids", () => {
    expect(entityOfGeom(corner("f2:end:p1"), bodies)).toEqual({ kind: "vertex", bodyId: "b1", vertexId: 0 });
    expect(entityOfGeom(corner("p2"), bodies)).toEqual({ kind: "vertex", bodyId: "b1", vertexId: 1 });
    expect(entityOfGeom(corner("f2:end:p2"), bodies)).toEqual({ kind: "vertex", bodyId: "b1", vertexId: 1 });
    expect(entityOfGeom(corner("f2:end:p9"), bodies)).toBeNull();
    expect(entityOfGeom({ kind: "construction", step: "f8" }, bodies)).toEqual({ kind: "construction", stepId: "f8" });
    expect(entityOfGeom({ kind: "originPoint" }, bodies)).toEqual({ kind: "construction", stepId: "origin:point" });
    expect(entityOfGeom({ kind: "originAxis", axis: "y" }, bodies)).toEqual({ kind: "construction", stepId: "origin:y" });
  });
});
