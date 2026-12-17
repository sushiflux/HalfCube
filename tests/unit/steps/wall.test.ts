// The two wall step kinds, rib and web, on the app side: their register entries, the dialog form, what a pick of the view is as a curve,
// the step as a document value, the document rules, the commands `<kind>.create` and `<kind>.edit`, and the dialog command as a state machine.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { GeomRef, HalfCubeDocument, RibFeature, WebFeature } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { WallCommand } from "../../../app/src/steps/wall-common/command.ts";
import { curvePick, entityOfCurve } from "../../../app/src/steps/wall-common/curves.ts";
import { wallFeature, withWall } from "../../../app/src/steps/wall-common/feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/wall-common/form.ts";
import { WALLS } from "../../../app/src/steps/wall-common/spec.ts";
import { hostOf } from "../../../app/src/steps/wall-common/start.ts";
import { allSteps, descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const KINDS = ["rib", "web"] as const;
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
// The sketch f1 of the box has the lines l1 to l4 (the fake engine does not look at the geometry).
const line = (curve: string): GeomRef => ({ kind: "sketchCurve", sketch: "f1", curve });
const sketchEntity = (n: number, sketchId = "f1") => ({ kind: "sketch", sketchId, entityId: n }) as const;
const edgeEntity = (edgeId: number, bodyId = "b1") => ({ kind: "edge", bodyId, edgeId }) as const;
const edge = (name: string, body = "b1"): GeomRef => ({ kind: "bodyEdge", edge: { body, edge: name } });

// Body b1 with an open edge (a straight run), a closed edge (a loop) and an edge named by the persistent name of a later step.
function bodyView(preview = false): BodyView {
  return {
    id: "b1",
    featureId: "f2",
    meshKey: "k",
    preview,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [],
    edges: [
      { name: "f2:lateral:p1", pointStart: 0, pointCount: 3 },
      { name: "f4:end:c1", pointStart: 3, pointCount: 5 },
      { name: "f2:start:l1", refName: "f2:start:l1#1", pointStart: 8, pointCount: 2 },
    ],
    mesh: {
      positions: new Float32Array(),
      normals: new Float32Array(),
      indices: new Uint32Array(),
      triangleFace: new Uint32Array(),
      edgePoints: new Float32Array([0, 0, 0, 0, 0, 5, 0, 0, 10, 1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0, 1, 0, 0, 5, 5, 0, 6, 5, 0]),
    },
  };
}

describe("the register", () => {
  it("has both kinds in the menu of the group Erstellen, each with its commands and its own icon rank", () => {
    for (const kind of KINDS) {
      const d = descriptorOf(kind)!;
      expect(d.toolbar).toMatchObject({ group: "create", button: false, rank: WALLS[kind].rank });
      expect(typeof d.defineCommands).toBe("function");
    }
    expect(WALLS.rib.rank).not.toBe(WALLS.web.rank);
    expect(allSteps().filter((s) => KINDS.includes(s.type as (typeof KINDS)[number]))).toHaveLength(2);
  });

  it("answers the body questions from the rules: the wall changes the body it joins and makes none", () => {
    const rib = wallFeature("rib", { id: "f9", name: "Rippe1", curves: [line("l1")], thickness: mmQ(3), side: "symmetric", direction: "inPlane", body: "b1" }, { component: "root" });
    const d = descriptorOf("rib")!;
    expect(d.makesBody(rib)).toBe(false);
    expect(d.changesBodies(rib)).toEqual(["b1"]);
    expect(d.needs(rib, faceJoinDocument())).toEqual(expect.arrayContaining(["f1"]));
  });
});

describe("the form", () => {
  it("starts the thickness at 10 mm with the depth off", () => {
    const form = defaultForm(ctx);
    expect(form.depthOn).toBe(false);
    expect(readForm(form, ctx)).toEqual({ ok: true, thickness: mmQ(10) });
  });

  it("reads the depth only while it is on, and names every field that does not read", () => {
    const form = defaultForm(ctx);
    form.texts.depth = "abc";
    expect(readForm(form, ctx)).toMatchObject({ ok: true });
    form.depthOn = true;
    form.texts.thickness = "0";
    const read = readForm(form, ctx);
    expect(read.ok ? [] : read.errors.map((e) => [e.key, e.parse.error])).toEqual([["thickness", "notPositive"], ["depth", "notANumber"]]);
    form.texts.thickness = "-2";
    form.texts.depth = "5";
    expect(readForm(form, ctx)).toMatchObject({ ok: false, errors: [{ key: "thickness", parse: { error: "notPositive" } }] });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const feature = wallFeature("web", { id: "f9", name: "X", curves: [line("l1")], thickness: mmQ(38.1), side: "one", direction: "normal", depth: mmQ(12.7), body: "b1" }, { component: "root" }) as WebFeature;
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(feature, inch);
    expect(form.depthOn).toBe(true);
    expect(readForm(form, inch)).toEqual({ ok: true, thickness: mmQ(38.1), depth: mmQ(12.7) });
    form.texts.thickness = "1";
    expect(readForm(form, inch)).toMatchObject({ ok: true, thickness: mmQ(25.4) });
  });
});

describe("a pick of the view", () => {
  // faceJoinDocument's sketch f1 has the lines l1 to l4 and no circle: add one and a second sketch to look at every case.
  const doc = faceJoinDocument();
  const sketch = doc.timeline.find((f) => f.id === "f1")!;
  if (sketch.type !== "sketch") throw new Error("the fixture has no sketch f1");
  const withCircle: typeof doc.timeline = [
    { ...sketch, sketch: { ...sketch.sketch, circles: [{ id: "c9", center: sketch.sketch.points[0]!.id, radius: 3, construction: false }] } },
    { ...sketch, id: "f8", name: "Skizze8" },
    ...doc.timeline.slice(1),
  ];

  const world = { bodies: [bodyView()], timeline: withCircle };

  it("is a curve reference for a line, the view numbering its curves by the digits of their ids", () => {
    expect(curvePick(sketchEntity(2), world, [])).toEqual({ geom: line("l2") });
    expect(entityOfCurve(line("l2"), world.bodies)).toEqual(sketchEntity(2));
    expect(entityOfCurve({ kind: "originPlane", plane: "xy" }, world.bodies)).toBeNull();
  });

  it("is a body edge reference for an edge of a body, named by its persistent name, and finds the edge of the view again", () => {
    expect(curvePick(edgeEntity(0), world, [])).toEqual({ geom: edge("f2:lateral:p1") });
    expect(curvePick(edgeEntity(2), world, [])).toEqual({ geom: edge("f2:start:l1#1") });
    expect(entityOfCurve(edge("f2:lateral:p1"), world.bodies)).toEqual(edgeEntity(0));
    expect(entityOfCurve(edge("f2:start:l1#1"), world.bodies)).toEqual(edgeEntity(2));
    // An edge the shown model does not have (a body that is a preview, a name from an earlier model) is not marked.
    expect(entityOfCurve(edge("f9:end:x"), world.bodies)).toBeNull();
    expect(entityOfCurve(edge("f2:lateral:p1"), [bodyView(true)])).toBeNull();
  });

  it("takes sketch curves and edges together, in any order, and an edge never counts as another sketch", () => {
    expect(curvePick(edgeEntity(0), world, [line("l1"), line("l2")])).toEqual({ geom: edge("f2:lateral:p1") });
    expect(curvePick(sketchEntity(3), world, [edge("f2:lateral:p1")])).toEqual({ geom: line("l3") });
    expect(curvePick(sketchEntity(3), world, [edge("f2:lateral:p1"), line("l1")])).toEqual({ geom: line("l3") });
    expect(curvePick(sketchEntity(1, "f8"), world, [edge("f2:lateral:p1")])).toEqual({ geom: { kind: "sketchCurve", sketch: "f8", curve: "l1" } });
  });

  it("refuses a closed curve or edge, something that is no curve or edge and a curve of another sketch than the chosen ones", () => {
    expect(curvePick(sketchEntity(9), world, [])).toEqual({ refusal: "closed" });
    expect(curvePick(edgeEntity(1), world, [])).toEqual({ refusal: "closed" });
    expect(curvePick(sketchEntity(77), world, [])).toEqual({ refusal: "notUsable" });
    expect(curvePick(edgeEntity(7), world, [])).toEqual({ refusal: "notUsable" });
    expect(curvePick(edgeEntity(0, "b9"), world, [])).toEqual({ refusal: "notUsable" });
    expect(curvePick({ kind: "body", bodyId: "b1" }, world, [])).toEqual({ refusal: "notUsable" });
    expect(curvePick(sketchEntity(1, "f8"), world, [line("l2")])).toEqual({ refusal: "otherSketch" });
    expect(curvePick(sketchEntity(1, "f8"), world, [])).toEqual({ geom: { kind: "sketchCurve", sketch: "f8", curve: "l1" } });
  });
});

describe("the step as a document value", () => {
  const values = { id: "f9", name: "Rippe9", curves: [line("l1")], thickness: mmQ(4), side: "other", direction: "normal", body: "b1" } as const;

  it("stores the depth only while it is set, and keeps what an existing step has besides the values", () => {
    expect(wallFeature("rib", values, { component: "root" })).not.toHaveProperty("depth");
    expect(wallFeature("rib", { ...values, depth: mmQ(7) }, { component: "root" })).toMatchObject({ type: "rib", depth: mmQ(7), side: "other", direction: "normal", body: "b1", component: "root" });
    expect(wallFeature("web", values, { component: "c2", suppressed: true })).toMatchObject({ type: "web", component: "c2", suppressed: true });
  });

  it("appends a new step and replaces an existing one in place", () => {
    const doc = faceJoinDocument();
    const added = withWall(doc, wallFeature("rib", values, { component: "root" }));
    expect(last(added).id).toBe("f9");
    const again = withWall(added, wallFeature("rib", { ...values, thickness: mmQ(6) }, { component: "root" }));
    expect(again.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect((last(again) as RibFeature).thickness).toEqual(mmQ(6));
  });

  it("holds a missing body or sketch curve against the document", () => {
    const doc = faceJoinDocument();
    expect(stepProblems(withWall(doc, wallFeature("rib", values, { component: "root" })), "rib")).toEqual([]);
    expect(stepProblems(withWall(doc, wallFeature("rib", { ...values, body: "b9" }, { component: "root" })), "rib").join(" ")).toContain("b9");
    expect(stepProblems(withWall(doc, wallFeature("rib", { ...values, curves: [] }, { component: "root" })), "rib").join(" ")).toContain("curves");
    expect(stepProblems(withWall(doc, wallFeature("rib", { ...values, curves: [{ kind: "sketchCurve", sketch: "f77", curve: "l1" }] }, { component: "root" })), "rib").join(" ")).toContain("f77");
    // An edge of a body is a curve too (of an earlier body); an edge of a body that does not exist is held against the document.
    expect(stepProblems(withWall(doc, wallFeature("rib", { ...values, curves: [line("l1"), edge("f2:lateral:p1")] }, { component: "root" })), "rib")).toEqual([]);
    expect(stepProblems(withWall(doc, wallFeature("rib", { ...values, curves: [edge("f2:lateral:p1", "b9")] }, { component: "root" })), "rib").join(" ")).toContain("b9");
  });
});

describe("the commands", () => {
  const base = { sketch: "f1", curves: ["l1"] };

  it("create each kind as one undo step that joins into the body, with 10 mm and the engine's defaults", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    for (const kind of KINDS) {
      const depth = undoDepth(store);
      const r = okResult<{ feature: string }>(await commands.run(`${kind}.create`, base));
      expect(last(store.getSnapshot())).toMatchObject({
        id: r.feature,
        type: kind,
        curves: [line("l1")],
        thickness: mmQ(10),
        side: "symmetric",
        direction: "inPlane",
        body: "b1",
      });
      expect(last(store.getSnapshot())).not.toHaveProperty("depth");
      expect(undoDepth(store)).toBe(depth + 1);
    }
    expect(store.getSnapshot().timeline.map((f) => f.name).slice(-2)).toEqual(["Rippe1", "Steg1"]);
  });

  it("take every value of the call", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("web.create", { sketch: "f1", curves: ["l1", "l3"], thickness: "2.5", side: "one", direction: "normal", depth: "8", body: "b1" }));
    expect(last(store.getSnapshot())).toMatchObject({ type: "web", curves: [line("l1"), line("l3")], thickness: mmQ(2.5), side: "one", direction: "normal", depth: mmQ(8) });
  });

  it("take edges of bodies as curves, alone or mixed with curves of a sketch, as the dialog stores them", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("rib.create", { edges: [{ body: "b1", edge: "f2:lateral:p1" }, { body: "b1", edge: "f2:start:l1#1" }] }));
    expect(last(store.getSnapshot())).toMatchObject({ type: "rib", curves: [edge("f2:lateral:p1"), edge("f2:start:l1#1")], body: "b1" });
    okResult(await commands.run("web.create", { ...base, edges: [{ body: "b1", edge: "f2:lateral:p1" }] }));
    expect(last(store.getSnapshot())).toMatchObject({ type: "web", curves: [line("l1"), edge("f2:lateral:p1")] });
  });

  it("keep the sketch curves while an edit names edges, keep the edges while it names sketch curves, and remove the edges with an empty list", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("rib.create", { ...base, edges: [{ body: "b1", edge: "f2:lateral:p1" }] }));
    const depth = undoDepth(store);
    okResult(await commands.run("rib.edit", { feature: made.feature, edges: [{ body: "b1", edge: "f2:start:l1#1" }] }));
    expect(last(store.getSnapshot())).toMatchObject({ curves: [line("l1"), edge("f2:start:l1#1")] });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("rib.edit", { feature: made.feature, sketch: "f1", curves: ["l2"] }));
    expect(last(store.getSnapshot())).toMatchObject({ curves: [line("l2"), edge("f2:start:l1#1")] });
    okResult(await commands.run("rib.edit", { feature: made.feature, thickness: "3" }));
    expect(last(store.getSnapshot())).toMatchObject({ curves: [line("l2"), edge("f2:start:l1#1")], thickness: mmQ(3) });
    okResult(await commands.run("rib.edit", { feature: made.feature, edges: [] }));
    expect(last(store.getSnapshot())).toMatchObject({ curves: [line("l2")] });
  });

  it("refuse an edge of a body that is not made before the step, an edge named twice, and an edit that would leave no curve", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("rib.create", { edges: [{ body: "b9", edge: "f2:lateral:p1" }] })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "edges[0].body", code: "target_not_before" }] } },
    });
    expect(await commands.run("rib.create", { edges: [{ body: "b1", edge: "e1" }, { body: "b1", edge: "e1" }] })).toMatchObject({
      ok: false,
      error: { details: { issues: [{ path: "edges[1]", code: "duplicate" }] } },
    });
    expect(await commands.run("rib.create", { edges: [] })).toMatchObject({ ok: false, error: { details: { issues: [{ path: "curves", code: "required" }] } } });
    expect(await commands.run("rib.create", { edges: [{ body: "b1" }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
    const made = okResult<{ feature: string }>(await commands.run("web.create", { edges: [{ body: "b1", edge: "e1" }] }));
    const afterCreate = store.getSnapshot();
    expect(await commands.run("web.edit", { feature: made.feature, edges: [] })).toMatchObject({ ok: false, error: { details: { issues: [{ path: "edges", code: "required" }] } } });
    expect(store.getSnapshot()).toBe(afterCreate);
  });

  it("refuse missing curves, a body that is not there and values below 0 without changing the document", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("rib.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "curves", code: "required" }] } } });
    expect(await commands.run("rib.create", { sketch: "f1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("rib.create", { ...base, body: "b9" })).toMatchObject({ ok: false, error: { code: "refused", details: { id: "b9" } } });
    expect(await commands.run("rib.create", { ...base, thickness: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("rib.create", { ...base, depth: "-1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("rib.create", { sketch: "f77", curves: ["l1"] })).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse a document without a body", async () => {
    const { commands, store } = setup();
    expect(await commands.run("rib.create", base)).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "no_body" } } });
    expect(store.getSnapshot().timeline).toHaveLength(0);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "rib" ? { code: "rib_no_contact", message: "does not meet the body (test)", refs: ["l1"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("rib.create", base)).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "rib_no_contact" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and takes the depth away", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("rib.create", { ...base, depth: "5" }));
    const depth = undoDepth(store);
    okResult(await commands.run("rib.edit", { feature: made.feature, thickness: "3", side: "other" }));
    expect(last(store.getSnapshot())).toMatchObject({ id: made.feature, thickness: mmQ(3), side: "other", depth: mmQ(5), curves: [line("l1")] });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("rib.edit", { feature: made.feature, unlimitedDepth: true, sketch: "f1", curves: ["l2", "l3"] }));
    expect(last(store.getSnapshot())).toMatchObject({ curves: [line("l2"), line("l3")] });
    expect(last(store.getSnapshot())).not.toHaveProperty("depth");
    expect(await commands.run("rib.edit", { feature: made.feature, depth: "2", unlimitedDepth: true })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("rib.edit", { feature: "f99", thickness: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("web.edit", { feature: made.feature, thickness: "1" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("the dialog command", () => {
  function make(kind: "rib" | "web" = "rib") {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (k, n) => `${k}${n}` });
    const command = new WallCommand(kind, host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }

  it("opens without curves, cannot confirm until some are chosen, and commits once", async () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.begin([], "b1");
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", curves: [], body: "b1", invalid: { kind: "noCurves" } });
    await command.confirm();
    expect(store.getSnapshot()).toBe(before);
    command.toggleCurve(line("l1"));
    command.toggleCurve(line("l2"));
    command.toggleCurve(line("l1"));
    expect(command.getState().curves).toEqual([line("l2")]);
    // An edge of a body joins the choice in the order of the click and leaves it with a second click, as a curve does.
    command.toggleCurve(edge("f2:lateral:p1"));
    expect(command.getState().curves).toEqual([line("l2"), edge("f2:lateral:p1")]);
    command.toggleCurve(edge("f2:lateral:p1"));
    command.toggleCurve(edge("f2:start:l1#1"));
    command.toggleCurve(edge("f2:start:l1#1"));
    expect(command.getState().curves).toEqual([line("l2")]);
    command.setText("thickness", "4");
    command.setSide("one");
    command.setDirection("normal");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(last(store.getSnapshot())).toMatchObject({ type: "rib", name: "rib1", curves: [line("l2")], thickness: mmQ(4), side: "one", direction: "normal", body: "b1" });
  });

  it("cannot confirm without a body, and says so", async () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.begin([line("l1")], null);
    expect(command.getState().invalid).toEqual({ kind: "noBody" });
    await command.confirm();
    expect(store.getSnapshot()).toBe(before);
    command.setBody("b1");
    expect(command.getState().invalid).toBeNull();
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
  });

  it("shows a field that does not read once it was used, switches the depth on and off, and does not commit a wrong value", async () => {
    const { command, store } = make("web");
    command.begin([line("l1")], "b1");
    command.setDepthOn(true);
    command.setText("depth", "x");
    expect(command.getState().errors.map((e) => e.key)).toEqual(["depth"]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot().timeline).toHaveLength(3);
    command.setDepthOn(false);
    expect(command.getState().errors).toEqual([]);
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ type: "web" });
    expect(last(store.getSnapshot())).not.toHaveProperty("depth");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin([line("l1")], "b1");
    command.setText("thickness", "6");
    command.setDepthOn(true);
    command.setText("depth", "9");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, curves: [line("l1")], form: { depthOn: true, texts: { thickness: "6", depth: "9" } } });
    command.setText("thickness", "7");
    await command.confirm();
    expect(store.getSnapshot().timeline.filter((f) => f.type === "rib")).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ thickness: mmQ(7), depth: mmQ(9) });
    expect(() => command.edit("f1")).toThrow("no rib step");
    expect(command.getState().phase).toBe("idle");
  });
});
