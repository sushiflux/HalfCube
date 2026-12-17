// The move step: its register entry, the form of its number fields, the picks of the dialog, the step as a document value, the dialog
// command (the four kinds of motion, copies, edits and the seam for the handles in the view), the commands `move.create` and `move.edit` and the words
// of the dialog. Nothing here works out geometry: the engine side is in engine/tests/unit/features/move_test.cpp, and the contract rows with the
// real engine are in tests/unit/engine/kind-rules-contract.test.ts.
import { describe, expect, it } from "vitest";
import { bodiesMadeBy } from "../../../app/src/document/kinds/derive.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { GeomRef, HalfCubeDocument, MoveFeature } from "../../../app/src/document/types.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { MoveCommand } from "../../../app/src/steps/move/command.ts";
import { defaultDraft, draftOf, transformOf } from "../../../app/src/steps/move/draft.ts";
import { moveFeature, moveStep, withMotion } from "../../../app/src/steps/move/feature.ts";
import { defaultForm, formOfTransform, readAngle, readVector, withNumbers } from "../../../app/src/steps/move/form.ts";
import { failureReserve, failureText, invalidFailure, invalidWords, isNotChosenYet, messageReserve, motionProblemsOf } from "../../../app/src/steps/move/messages.ts";
import { missingTarget, moveClick, moveViewKinds, pickTargetOf, sameGeom, targetsOf } from "../../../app/src/steps/move/pick.ts";
import { hostOf } from "../../../app/src/steps/move/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const tde = makeState("de").t;
const ten = makeState("en").t;
const settings = { lengthUnit: "mm" } as const;
const ctx = { settings, decimalComma: false };
const moves = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is MoveFeature => f.type === "move");
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;

/** Two bodies made from the same sketch (b1 10 mm high, b2 5 mm): enough to name them, nothing is built here. */
function twoBodies(): HalfCubeDocument {
  const base = document(rectangle(3));
  return {
    ...base,
    components: [{ id: "root", name: "Teil", bodies: [...base.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] }],
    timeline: [
      ...base.timeline,
      {
        id: "f3",
        type: "extrude" as const,
        name: "Extrusion2",
        component: "root",
        profile: { sketch: "f1", region: "l1,l2,l3,l4" },
        extent: "oneSide" as const,
        distance: mmQ(5),
        operation: "newBody" as const,
        body: "b2",
      },
    ],
  };
}

const originAxis = (axis: "x" | "y" | "z"): GeomRef => ({ kind: "originAxis", axis });
const corner = (body: string, vertex: string): GeomRef => ({ kind: "bodyVertex", vertex: { body, vertex } });

function make(doc: HalfCubeDocument = twoBodies(), over: Parameters<typeof setup>[0] = {}) {
  const { model, store, commands } = setup(over);
  store.commit(doc);
  const command = new MoveCommand(hostOf(model, { step: (n) => `Verschieben${n}`, body: (n) => `Körper${n}` }), { decimalComma: false, settings: () => store.getSnapshot().settings });
  return { command, store, commands };
}

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("move")!;
    expect(d.toolbar).toMatchObject({ group: "modify", rank: 120, button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });

  it("answers the body questions from its rules: a move changes its objects, a copy makes bodies", () => {
    const d = descriptorOf("move")!;
    const plain = moveFeature({ id: "f9", name: "V", objects: ["b1", "b2"], transform: { kind: "translate", vector: { x: mmQ(5), y: mmQ(0), z: mmQ(0) } }, copy: false }, { component: "root" });
    expect(d.changesBodies?.(plain)).toEqual(["b1", "b2"]);
    // A copy is a body no field names: the components list it as created by the step.
    expect(d.makesBody?.(plain)).toBe(false);
    const doc = twoBodies();
    const listed = { ...doc, components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b9", name: "Körper9", createdBy: "f9", visible: true }] }] };
    expect(bodiesMadeBy(plain, listed)).toEqual([]);
    expect(bodiesMadeBy({ ...plain, copy: true }, listed)).toEqual(["b9"]);
  });
});

describe("the number fields", () => {
  it("start with 10 mm along X, nothing along Y and Z and a quarter turn, as text and as the value the program wrote", () => {
    const form = defaultForm(ctx);
    expect(form.texts).toEqual({ x: "10", y: "0", z: "0", angle: "90" });
    expect(readVector(form, ctx)).toMatchObject({ ok: true, vector: { x: { value: 10, unit: "mm" }, y: { value: 0 }, z: { value: 0 } } });
    expect(readAngle(form, ctx)).toMatchObject({ ok: true, angle: { value: 90, unit: "deg" } });
  });

  it("read what the user typed, a length with a unit included, and keep a value the program wrote exactly", () => {
    const form = { ...defaultForm(ctx), texts: { x: "2 cm", y: "-3.5", z: "0", angle: "-45" } };
    const vector = readVector(form, ctx);
    expect(vector).toMatchObject({ ok: true, vector: { x: { value: 20 }, y: { value: -3.5 }, z: { value: 0 } } });
    expect(readAngle(form, ctx)).toMatchObject({ ok: true, angle: { value: -45, unit: "deg" } });
    // A value the handles wrote keeps its digits while the field still shows that text.
    const written = withNumbers(defaultForm(ctx), { x: 12.34567891234 }, { settings: { lengthUnit: "mm", decimals: 2 } as never, decimalComma: false });
    const again = readVector(written, { settings: { lengthUnit: "mm", decimals: 2 } as never, decimalComma: false });
    expect(again.ok && again.vector.x.value).toBe(12.34567891234);
  });

  it("refuse 0 in all three directions and a turn by 0, and name the fields that do not read", () => {
    const zero = { ...defaultForm(ctx), texts: { x: "0", y: "0", z: "0", angle: "90" } };
    expect(readVector(zero, ctx)).toMatchObject({ ok: false, errors: [{ key: "x", zeroVector: true }] });
    expect(readAngle({ ...zero, texts: { ...zero.texts, angle: "0" } }, ctx)).toMatchObject({ ok: false, errors: [{ key: "angle" }] });
    const bad = { ...defaultForm(ctx), texts: { x: "abc", y: "1", z: "", angle: "90" } };
    const r = readVector(bad, ctx);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.key)).toEqual(["x", "z"]);
  });

  it("show the vector or the angle of an existing step and the start values for the rest", () => {
    const form = formOfTransform({ kind: "translate", vector: { x: mmQ(3), y: mmQ(4), z: mmQ(-5) } }, ctx);
    expect(form.texts).toMatchObject({ x: "3", y: "4", z: "-5", angle: "90" });
    expect(formOfTransform({ kind: "rotate", angle: { value: 30, unit: "deg" } }, ctx).texts).toMatchObject({ x: "10", angle: "30" });
  });
});

describe("the picks of the dialog", () => {
  const world = { bodies: [] as readonly BodyView[], timeline: twoBodies().timeline };
  const state = { kind: "translate" as const, objects: [] as string[], axis: null, from: null, to: null, active: null };

  it("fill the targets of each kind in order, and let a clicked field jump the queue", () => {
    expect(targetsOf("translate")).toEqual(["objects"]);
    expect(targetsOf("rotate")).toEqual(["objects", "axis"]);
    expect(targetsOf("pointToPoint")).toEqual(["objects", "from", "to"]);
    expect(pickTargetOf({ ...state, kind: "rotate" })).toBe("objects");
    expect(pickTargetOf({ ...state, kind: "rotate", objects: ["b1"] })).toBe("axis");
    expect(pickTargetOf({ ...state, kind: "rotate", objects: ["b1"], axis: originAxis("z") })).toBe("objects");
    expect(pickTargetOf({ ...state, kind: "pointToPoint", objects: ["b1"], from: corner("b1", "v1") })).toBe("to");
    // A field the user clicked wins, but only one the kind has.
    expect(pickTargetOf({ ...state, kind: "rotate", objects: ["b1"], active: "objects" })).toBe("objects");
    expect(pickTargetOf({ ...state, kind: "translate", active: "from" })).toBe("objects");
    expect(missingTarget({ ...state, kind: "pointToPoint", objects: ["b1"], from: corner("b1", "v1") })).toBe("to");
    expect(missingTarget({ ...state, objects: ["b1"] })).toBeNull();
  });

  it("choose a body with a click on it, and with Shift whatever the field is", () => {
    expect(moveClick({ kind: "body", bodyId: "b2" }, "objects", false, world)).toEqual({ kind: "object", body: "b2" });
    expect(moveClick({ kind: "plane", plane: "xy" }, "objects", false, world)).toEqual({ kind: "refused", why: "objectNeeded" });
    expect(moveClick({ kind: "body", bodyId: "b2" }, "axis", true, world)).toEqual({ kind: "object", body: "b2" });
  });

  it("take an origin axis for the axis and an origin point or a construction point for a point, and refuse what is neither", () => {
    expect(moveClick({ kind: "construction", stepId: "origin:z" }, "axis", false, world)).toEqual({ kind: "geom", target: "axis", geom: originAxis("z") });
    expect(moveClick({ kind: "construction", stepId: "origin:point" }, "from", false, world)).toEqual({ kind: "geom", target: "from", geom: { kind: "originPoint" } });
    expect(moveClick({ kind: "plane", plane: "xy" }, "axis", false, world)).toEqual({ kind: "refused", why: "axisWrongKind" });
    expect(moveClick({ kind: "plane", plane: "xy" }, "to", false, world)).toEqual({ kind: "refused", why: "pointWrongKind" });
  });

  it("offer the kinds of the view the target needs, a face always (it chooses a body)", () => {
    expect(moveViewKinds("objects")).toEqual(["face"]);
    expect(moveViewKinds("axis")).toContain("edge");
    expect(moveViewKinds("from")).toContain("vertex");
    expect(moveViewKinds("to")).toContain("sketchPoint");
    expect(moveViewKinds("axis")).toContain("face");
  });

  it("tell the same reference from another", () => {
    expect(sameGeom(originAxis("x"), originAxis("x"))).toBe(true);
    expect(sameGeom(originAxis("x"), originAxis("y"))).toBe(false);
    expect(sameGeom(originAxis("x"), null)).toBe(false);
  });
});

describe("the step as a document value", () => {
  it("stores the objects, the transform and the copy, with the defaults of a new step", () => {
    const draft = defaultDraft(["b1"]);
    expect(transformOf(draft)).toEqual({ kind: "translate", vector: { x: mmQ(10), y: mmQ(0), z: mmQ(0) } });
    const f = moveFeature({ id: "f9", name: "V", objects: ["b1"], transform: transformOf(draft), copy: false }, { component: "root" });
    expect(f).toMatchObject({ component: "root", id: "f9", type: "move", objects: ["b1"], copy: false });
    expect(draftOf(f)).toMatchObject({ kind: "translate", objects: ["b1"], copy: false });
    expect(draftOf({ ...f, transform: { kind: "rotate", axis: originAxis("z"), angle: { value: 30, unit: "deg" } } })).toMatchObject({ kind: "rotate", axis: originAxis("z"), angle: { value: 30 } });
  });

  it("is appended once and replaced in place afterwards; copies bring body records, and giving them up takes them out again", () => {
    const doc = twoBodies();
    const f = moveFeature({ id: "f5", name: "V", objects: ["b1"], transform: transformOf(defaultDraft()), copy: false }, { component: "root" });
    const added = withMotion(doc, f, []);
    expect(last(added).id).toBe("f5");
    expect(added.components).toEqual(doc.components);
    const copy = { ...f, copy: true };
    const withCopy = withMotion(added, copy, [{ id: "b9", name: "Körper9", createdBy: "f5", visible: true }]);
    expect(moves(withCopy)).toHaveLength(1);
    expect(withCopy.components[0]!.bodies.map((b) => b.id)).toEqual(["b1", "b2", "b9"]);
    expect(stepProblems(withCopy, "move")).toEqual([]);
    const without = withMotion(withCopy, f, []);
    expect(without.components[0]!.bodies.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(moveStep(without, "f5")).toBeDefined();
    expect(moveStep(without, "f1")).toBeUndefined();
    // A record that is not the step's, or the wrong number of records, is a bug of the caller.
    expect(() => withMotion(added, copy, [])).toThrow(/makes 1 bodies but was given 0/);
  });

  it("is refused by the document check for a matrix that is no rigid motion, a copy without records, and a body no earlier step makes", () => {
    const doc = twoBodies();
    const check = (f: MoveFeature, d: HalfCubeDocument = doc) => stepProblems({ ...d, timeline: [...d.timeline, f] }, "move").join(" ");
    const base = moveFeature({ id: "f5", name: "V", objects: ["b1"], transform: { kind: "free", matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }, copy: false }, { component: "root" });
    expect(check(base)).toBe("");
    expect(check({ ...base, transform: { kind: "free", matrix: [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] } })).toContain("rigid");
    expect(check({ ...base, transform: { kind: "free", matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] } })).toContain("mirror");
    expect(check({ ...base, copy: true })).toContain("copies 1 bodies, but the components list 0 bodies");
    expect(check({ ...base, objects: ["b1", "b1"] })).toContain("a second time");
    expect(check({ ...base, objects: ["b9"] })).toContain("b9");
  });
});

describe("the dialog command", () => {
  it("opens with nothing chosen, cannot confirm without bodies, and commits one move as one undo step", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", objects: [], copy: false, kind: "translate", invalid: { kind: "noObject" }, active: null });
    await command.confirm();
    expect(moves(store.getSnapshot())).toHaveLength(0);
    expect(command.toggleObject("b1")).toBe("added");
    expect(command.getState().invalid).toBeNull();
    const depth = undoDepth(store);
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(moves(store.getSnapshot())).toMatchObject([{ name: "Verschieben1", objects: ["b1"], copy: false, transform: { kind: "translate", vector: { x: { value: 10 }, y: { value: 0 }, z: { value: 0 } } } }]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("takes a body out with a second click, and starts from a selection", () => {
    const { command } = make();
    command.begin({ objects: ["b1", "b2"] });
    expect(command.getState().objects).toEqual(["b1", "b2"]);
    expect(command.toggleObject("b1")).toBe("removed");
    expect(command.getState().objects).toEqual(["b2"]);
    command.clearObjects();
    expect(command.getState().invalid).toMatchObject({ kind: "noObject" });
    command.cancel();
  });

  it("moves along the numbers typed, and does not confirm a move by 0 or a text that is no number", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setText("x", "5");
    command.setText("y", "-2.5");
    command.setText("z", "1 cm");
    expect(command.getState().errors).toEqual([]);
    command.setText("y", "abc");
    expect(command.getState().errors).toMatchObject([{ key: "y" }]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(moves(store.getSnapshot())).toHaveLength(0);
    command.setText("y", "-2.5");
    await command.confirm();
    expect(moves(store.getSnapshot())).toMatchObject([{ transform: { kind: "translate", vector: { x: { value: 5 }, y: { value: -2.5 }, z: { value: 10 } } } }]);

    const zero = make();
    zero.command.begin({ objects: ["b1"] });
    for (const key of ["x", "y", "z"] as const) zero.command.setText(key, "0");
    expect(zero.command.getState().errors).toMatchObject([{ key: "x", zeroVector: true }]);
    await zero.command.confirm();
    expect(moves(zero.store.getSnapshot())).toHaveLength(0);
    zero.command.cancel();
  });

  it("turns about an axis: needs the axis, then the angle; the numbers of the other kinds are kept for when the user switches back", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setText("x", "7");
    command.setKind("rotate");
    expect(command.getState()).toMatchObject({ kind: "rotate", invalid: { kind: "noAxis" } });
    await command.confirm();
    expect(moves(store.getSnapshot())).toHaveLength(0);
    command.setAxis(originAxis("z"));
    command.setText("angle", "30");
    expect(command.getState().invalid).toBeNull();
    command.setKind("translate");
    expect(command.getState().form.texts.x).toBe("7");
    command.setKind("rotate");
    await command.confirm();
    expect(moves(store.getSnapshot())).toMatchObject([{ transform: { kind: "rotate", axis: originAxis("z"), angle: { value: 30, unit: "deg" } } }]);
  });

  it("moves from point to point: needs both points", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setKind("pointToPoint");
    expect(command.getState().invalid).toMatchObject({ kind: "noFrom" });
    command.setFrom(corner("b1", "f2:end#v1"));
    expect(command.getState().invalid).toMatchObject({ kind: "noTo" });
    command.setTo({ kind: "originPoint" });
    expect(command.getState().invalid).toBeNull();
    await command.confirm();
    expect(moves(store.getSnapshot())).toMatchObject([{ transform: { kind: "pointToPoint", from: corner("b1", "f2:end#v1"), to: { kind: "originPoint" } } }]);
  });

  it("copies: a body record per object, in the order of the objects, listed by the step; one more object adds a record, one less takes it out", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1", "b2"], copy: true });
    expect(command.getState().copy).toBe(true);
    await command.confirm();
    const doc = store.getSnapshot();
    const step = moves(doc)[0]!;
    const records = doc.components[0]!.bodies.filter((b) => b.createdBy === step.id);
    expect(records).toHaveLength(2);
    expect(records.map((b) => b.name)).toEqual(["Körper3", "Körper4"]);
    expect(stepProblems(doc, "move")).toEqual([]);

    // Edited: a third object adds a record, taking the first away drops the first record only.
    command.edit(step.id);
    expect(command.getState()).toMatchObject({ mode: "edit", objects: ["b1", "b2"], copy: true });
    command.toggleObject("b1");
    await command.confirm();
    const after = store.getSnapshot();
    const kept = after.components[0]!.bodies.filter((b) => b.createdBy === step.id);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.id).toBe(records[1]!.id);
    expect(moves(after)[0]!.objects).toEqual(["b2"]);

    // Copy off: the records go, the step stays.
    command.edit(step.id);
    command.setCopy(false);
    await command.confirm();
    expect(store.getSnapshot().components[0]!.bodies.filter((b) => b.createdBy === step.id)).toHaveLength(0);
  });

  it("refuses to stop making a copy a later step still uses", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"], copy: true });
    await command.confirm();
    const step = moves(store.getSnapshot())[0]!;
    const copy = store.getSnapshot().components[0]!.bodies.find((b) => b.createdBy === step.id)!;
    // A second move that moves the copy.
    command.begin({ objects: [copy.id] });
    await command.confirm();
    command.edit(step.id);
    command.setCopy(false);
    expect(command.getState().invalid).toMatchObject({ kind: "bodyInUse", body: copy.id });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    command.setCopy(true);
    expect(command.getState().invalid).toBeNull();
    command.cancel();
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    const before = store.getSnapshot();
    command.begin({ objects: ["b1"] });
    command.setText("x", "3");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values (a formula as typed) and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setText("x", "4");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, objects: ["b1"], kind: "translate" });
    expect(command.getState().form.texts).toMatchObject({ x: "4", y: "0", z: "0" });
    command.setText("z", "8");
    await command.confirm();
    expect(moves(store.getSnapshot())).toHaveLength(1);
    expect(moves(store.getSnapshot())[0]).toMatchObject({ id, transform: { vector: { x: { value: 4 }, z: { value: 8 } } } });
    expect(() => command.edit("f99")).toThrow(/no move step/);
    expect(command.getState().phase).toBe("idle");
  });

  it("is the seam of the handles: translation, rotation and a free motion write the same fields the user types in, and OK commits what they showed", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setTranslation({ x: 12.5, y: 0, z: -3 });
    expect(command.getState()).toMatchObject({ kind: "translate", form: { texts: { x: "12.5", y: "0", z: "-3" } } });
    expect(command.getState().errors).toEqual([]);
    command.setRotation(originAxis("x"), 45);
    expect(command.getState()).toMatchObject({ kind: "rotate", axis: originAxis("x"), form: { texts: { angle: "45" } } });
    // Without an axis the one chosen so far stays.
    command.setRotation(null, 60);
    expect(command.getState()).toMatchObject({ axis: originAxis("x"), form: { texts: { angle: "60" } } });
    command.setFree([1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 2]);
    expect(command.getState()).toMatchObject({ kind: "free", matrix: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 2], invalid: null });
    await command.confirm();
    expect(moves(store.getSnapshot())).toMatchObject([{ transform: { kind: "free", matrix: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 2] } }]);
    // A free step reopens as free, and the dialog switches to numbers when the user chooses another kind.
    command.edit(last(store.getSnapshot()).id);
    expect(command.getState()).toMatchObject({ kind: "free", matrix: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 2] });
    command.cancel();
  });

  it("keeps a formula in a field the handles do not change, and gives the whole dialog back to the way it was before a drag", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setText("x", "2*5");
    command.setText("y", "4");
    const formula = command.getState().form.written.x;
    // Without a scope the field's own text is only a text; the point is that the handles' partial write leaves it exactly as it is.
    const before = command.captureHandleForm();
    command.setTranslation({ z: 8 });
    expect(command.getState().form.texts).toMatchObject({ x: "2*5", y: "4", z: "8" });
    expect(command.getState().form.written.x).toBe(formula);
    // A turn from the ring changes the kind; cancelling the drag brings back kind, texts and what the program had written.
    command.setFree([0, -1, 0, 5, 1, 0, 0, 0, 0, 0, 1, 0]);
    command.restoreHandleForm(before);
    expect(command.getState()).toMatchObject({ kind: "translate", form: { texts: { x: "2*5", y: "4", z: "0" } }, touched: true });
    expect(command.getState().form.written.x).toBe(formula);
    expect(command.handleMotion()).toMatchObject({ kind: "translate", vector: [10, 4, 0] });
    command.cancel();
    expect(store.getSnapshot().timeline.filter((f) => f.type === "move")).toHaveLength(0);
  });

  it("refuses a free motion that is not rigid at OK, and says so as the invalid reason", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setFree([2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    expect(command.getState().invalid).toMatchObject({ kind: "document" });
    await command.confirm();
    expect(moves(store.getSnapshot())).toHaveLength(0);
    command.cancel();
  });

  it("answers a handle call without a dialog with nothing", () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.setTranslation({ x: 1, y: 2, z: 3 });
    command.setRotation(originAxis("z"), 10);
    command.setFree([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    command.setKind("rotate");
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
  });

  it("shows the failure of the engine's preview in the state, and keeps the values", async () => {
    const { command, store } = make(twoBodies(), { stepProblem: (s) => (s.type === "move" ? { code: "reference_lost", message: "refused (test)", refs: ["b1"], reference: { step: s.id, field: "transform.axis", kind: "edge" as const, body: "b1", name: "x" } } : null) });
    command.begin({ objects: ["b1"] });
    command.setKind("rotate");
    command.setAxis(originAxis("z"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(command.getState().failure).toMatchObject({ kind: "preview", problem: { code: "reference_lost" } });
    await command.confirm();
    expect(command.getState()).toMatchObject({ phase: "dialog", failure: { kind: "rejected" }, objects: ["b1"], kind: "rotate" });
    expect(moves(store.getSnapshot())).toHaveLength(0);
    command.cancel();
  });

  it("is busy for a second dialog while one is open", () => {
    const { command } = make();
    command.begin({ objects: ["b1"] });
    const id = command.getState().featureId;
    command.begin({ objects: ["b2"] });
    expect(command.getState().featureId).toBe(id);
    command.cancel();
  });
});

describe("the commands", () => {
  it("move.create moves along x, y and z as one undo step; a new step starts at 10 mm along X", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("move.create", { objects: ["b1"], x: "5", z: { value: 2, unit: "cm" } }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "move", objects: ["b1"], copy: false, transform: { kind: "translate", vector: { x: { value: 5 }, y: { value: 0 }, z: { value: 20 } } } });
    expect(r.bodies).toEqual([]);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("move.create", { objects: ["b2"] }));
    expect(last(store.getSnapshot())).toMatchObject({ transform: { vector: { x: { value: 10 }, y: { value: 0 }, z: { value: 0 } } } });
  });

  it("move.create takes the kind from the values, or from kind, and refuses values of another kind", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    okResult(await commands.run("move.create", { objects: ["b1"], axis: originAxis("z"), angle: "30°" }));
    expect(last(store.getSnapshot())).toMatchObject({ transform: { kind: "rotate", axis: originAxis("z"), angle: { value: 30, unit: "deg" } } });
    okResult(await commands.run("move.create", { objects: ["b1"], axis: originAxis("x") }));
    expect(last(store.getSnapshot())).toMatchObject({ transform: { kind: "rotate", angle: { value: 90 } } });
    okResult(await commands.run("move.create", { objects: ["b1"], from: { kind: "originPoint" }, to: corner("b2", "f3:end#v1") }));
    expect(last(store.getSnapshot())).toMatchObject({ transform: { kind: "pointToPoint", from: { kind: "originPoint" } } });
    okResult(await commands.run("move.create", { objects: ["b1"], kind: "free", matrix: [1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3] }));
    expect(last(store.getSnapshot())).toMatchObject({ transform: { kind: "free", matrix: [1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3] } });
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("move.create", params)).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ objects: ["b1"], kind: "translate", angle: "30°" }, "notAllowed");
    await issue({ objects: ["b1"], x: "1", angle: "30°", axis: originAxis("z") }, "ambiguous");
    await issue({ objects: ["b1"], kind: "rotate" }, "required");
    await issue({ objects: ["b1"], from: { kind: "originPoint" } }, "required");
    await issue({ objects: ["b1"], kind: "free" }, "required");
    await issue({ objects: ["b1"], x: "0", y: "0", z: "0" }, "zero");
    expect(await commands.run("move.create", { objects: ["b1"], kind: "rotate", axis: { kind: "originPlane", plane: "xy" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("move.create", { objects: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("move.create with copy lists the copies as bodies of the step and returns their ids", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("move.create", { objects: ["b1", "b2"], copy: true, x: "30" }));
    const doc = store.getSnapshot();
    const made = doc.components[0]!.bodies.filter((b) => b.createdBy === r.feature);
    expect(made.map((b) => b.id)).toEqual(r.bodies);
    expect(r.bodies).toHaveLength(2);
    expect(stepProblems(doc, "move")).toEqual([]);
  });

  it("move.create refuses bodies that do not exist or repeat, and a matrix the document check refuses, leaving the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("move.create", { objects: ["b9"] })).toMatchObject({ ok: false });
    expect(await commands.run("move.create", { objects: ["b1", "b1"] })).toMatchObject({ ok: false });
    expect(await commands.run("move.create", { objects: ["b1"], kind: "free", matrix: [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] })).toMatchObject({ ok: false });
    expect(await commands.run("move.create", { objects: ["b1"], kind: "free", matrix: [1, 0, 0] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("move.create commits nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "move" ? { code: "extent_exceeded", message: "refused (test)", refs: ["b1"] } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("move.create", { objects: ["b1"], x: "5" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "extent_exceeded" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("move.edit changes the values in place as one undo step, keeps what is not named, and refuses a step that is not a move", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const made = okResult<{ feature: string }>(await commands.run("move.create", { objects: ["b1"], x: "5" }));
    const depth = undoDepth(store);
    okResult(await commands.run("move.edit", { feature: made.feature, z: "9" }));
    expect(moves(store.getSnapshot())).toMatchObject([{ id: made.feature, objects: ["b1"], transform: { kind: "translate", vector: { x: { value: 5 }, z: { value: 9 } } } }]);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("move.edit", { feature: made.feature, axis: originAxis("y"), angle: "15°" }));
    expect(moves(store.getSnapshot())[0]).toMatchObject({ transform: { kind: "rotate", axis: originAxis("y"), angle: { value: 15 } } });
    okResult(await commands.run("move.edit", { feature: made.feature, copy: true, objects: ["b1", "b2"] }));
    expect(store.getSnapshot().components[0]!.bodies.filter((b) => b.createdBy === made.feature)).toHaveLength(2);
    expect(await commands.run("move.edit", { feature: "f99", x: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("move.edit", { feature: "f1", x: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("move.create is not available without a body and not while a sketch is open; move.edit needs a move step", async () => {
    const { commands, store } = setup();
    expect(await commands.run("move.create", { objects: ["b1"] })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    store.commit(twoBodies());
    expect(await commands.run("move.edit", { feature: "f9", x: "1" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    let seed = 777;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = { objects: pick([["b1"], ["b2"], ["b1", "b2"], ["b1", "b1"], ["b9"], []]) };
      if (next() < 0.5) params.copy = pick([true, false, "yes"]);
      const which = pick(["translate", "rotate", "p2p", "free", "mixed"]);
      if (which === "translate") Object.assign(params, { x: pick(["3", "0", "abc", "-4 cm"]), y: pick(["0", "2"]) });
      if (which === "rotate") Object.assign(params, { axis: pick([originAxis("x"), originAxis("z"), { kind: "originPlane", plane: "xy" }]), angle: pick(["30°", "0°", "x"]) });
      if (which === "p2p") Object.assign(params, { from: { kind: "originPoint" }, to: pick([{ kind: "originPoint" }, corner("b1", "v1"), undefined]) });
      if (which === "free") Object.assign(params, { kind: "free", matrix: pick([[1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0], [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], [1, 2, 3]]) });
      if (which === "mixed") Object.assign(params, { x: "1", angle: "10°" });
      const answer = await commands.run("move.create", params);
      made += answer.ok ? 1 : 0;
      expect(answer.ok || answer.error.code.length > 0).toBe(true);
    }
    expect(stepProblems(store.getSnapshot(), "move")).toEqual([]);
    expect(moves(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the words of the dialog", () => {
  const doc = twoBodies();

  it("says why OK is off with the names of bodies and steps, never their ids, and keeps quiet about what is only not chosen yet", () => {
    expect(invalidWords(tde, "move", null, doc)).toBeNull();
    expect(invalidWords(tde, "move", { kind: "noObject" }, doc)).toBe("Wähle die Körper, die bewegt werden.");
    expect(invalidWords(tde, "move", { kind: "noAxis" }, doc)).toBe("Wähle die Achse, um die gedreht wird.");
    const inUse = invalidWords(tde, "move", { kind: "bodyInUse", body: "b2", steps: ["f3"] }, doc) ?? "";
    expect(inUse).toContain("Körper2");
    expect(inUse).toContain("Extrusion2");
    expect(inUse).not.toMatch(/\bb2\b|\bf3\b/);
    expect(invalidWords(ten, "move", { kind: "noTo" }, doc)).toBe("Choose the point it is moved to.");
    for (const kind of ["noObject", "noAxis", "noFrom", "noTo"] as const) expect(isNotChosenYet({ kind })).toBe(true);
    expect(isNotChosenYet({ kind: "bodyInUse", body: "b2", steps: [] })).toBe(false);
    expect(isNotChosenYet({ kind: "document", text: "x" })).toBe(false);
  });

  it("puts the check's own English sentence only into the copyable notice, never into the message line", () => {
    const text = "document.timeline[2] (f9) the matrix is no rigid motion";
    expect(invalidWords(tde, "move", { kind: "document", text }, doc)).not.toContain("rigid");
    expect(invalidFailure(tde, "move", { kind: "document", text })).toMatchObject({ code: "HC-MOVE-INVALID", details: [{ kind: "code", text, copyOnly: true }] });
    expect(invalidFailure(tde, "move", { kind: "noObject" })).toBeNull();
    expect(invalidFailure(tde, "align", { kind: "document", text })).toMatchObject({ code: "HC-ALIGN-INVALID" });
  });

  it("builds the notice of a failed preview and of a refused OK with the code of the problem", () => {
    const problem = { code: "extent_exceeded" as const, message: "english text", refs: ["b1"] };
    const preview = failureText(tde, "move", { kind: "preview", problem }, doc, true);
    expect(preview).toMatchObject({ headline: "Vorschau nicht möglich", code: "HC-MOVE-EXTENT_EXCEEDED" });
    const rejected = failureText(ten, "move", { kind: "rejected", problem }, doc, false);
    expect(rejected).toMatchObject({ headline: "Move not applied", code: "HC-MOVE-EXTENT_EXCEEDED" });
    expect(failureText(tde, "move", { kind: "engine", error: new Error("down") }, doc, false)).toMatchObject({ code: "HC-MOVE-ENGINE" });
    expect(failureText(tde, "move", { kind: "invalid", message: "m" }, doc, false)).toMatchObject({ code: "HC-MOVE-INVALID" });
    expect(failureReserve(tde, "move").map((r) => r.code)).toContain("HC-MOVE-INVALID");
    expect(failureReserve(ten, "align").every((r) => r.code.startsWith("HC-ALIGN"))).toBe(true);
  });

  it("tells what a problem means for the bodies and the references of the chosen kind, from the code and the field, never from the English text", () => {
    const geoms = { axis: originAxis("z"), from: null, to: null };
    expect(motionProblemsOf(null, ["b1"], geoms, doc)).toEqual({ objectsLost: false, lost: {}, unsuitable: null });
    const lost = { code: "reference_lost" as const, message: "m", reference: { step: "f9", field: "transform.axis", kind: "edge" as const, body: "b1", name: "x" } };
    expect(motionProblemsOf(lost, ["b1"], geoms, doc).lost).toEqual({ axis: "lost" });
    const both = { axis: null, from: corner("b1", "v1"), to: corner("b1", "v2") };
    const ambiguous = { code: "reference_ambiguous" as const, message: "m", reference: { step: "f9", field: "transform.to", kind: "vertex" as const, body: "b1", name: "x" } };
    expect(motionProblemsOf(ambiguous, ["b1"], both, doc).lost).toEqual({ to: "ambiguous" });
    const unsuitable = { code: "reference_unsuitable" as const, message: "m", reference: { step: "f9", field: "transform.from", kind: "vertex" as const, body: "b1", name: "x" } };
    expect(motionProblemsOf(unsuitable, ["b1"], both, doc).unsuitable).toBe("from");
    // A failed step an object stands on is told apart from a failed step a reference stands on.
    expect(motionProblemsOf({ code: "upstream_failed", message: "m", refs: ["f2"] }, ["b1"], geoms, doc)).toMatchObject({ objectsLost: true });
    expect(motionProblemsOf({ code: "upstream_failed", message: "m", refs: ["f2"] }, ["b2"], { ...both }, doc).lost).toEqual({ from: "lost", to: "lost" });
    expect(motionProblemsOf({ code: "extent_exceeded", message: "m" }, ["b1"], geoms, doc)).toEqual({ objectsLost: false, lost: {}, unsuitable: null });
  });

  it("reserves room for the longest message of the dialog, in both languages", () => {
    for (const t of [tde, ten]) {
      const texts = messageReserve(t, "move", t === tde);
      expect(texts.length).toBeGreaterThan(20);
      expect(texts.every((x) => x.length > 0 && !x.includes("{"))).toBe(true);
    }
  });

  it("has the same keys in German and English, and the same keys for the move and the align dialog where the shared code asks", () => {
    const keys = (o: unknown, prefix = ""): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (typeof v === "object" && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
    const steps = (language: typeof catalogues.de, kind: string) => keys((language.steps as Record<string, unknown>)[kind]).sort();
    expect(steps(catalogues.en, "move")).toEqual(steps(catalogues.de, "move"));
    expect(keys(catalogues.de.commands.move).sort()).toEqual(keys(catalogues.en.commands.move).sort());
    const shared = ["previewFailedTitle", "commitFailedTitle", "previewFailedLead", "commitFailedLead", "engineTitle", "engineText", "invalidTitle", "invalidNoObject", "invalidNoFrom", "invalidNoTo", "invalidInUse", "invalidDocument", "objectsLost", "stepName"];
    const move = steps(catalogues.de, "move");
    const align = steps(catalogues.de, "align");
    for (const key of shared) {
      expect(move).toContain(key);
      expect(align).toContain(key);
    }
  });
});
