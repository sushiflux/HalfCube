// The revolve step: its register entry, the angle form, the step as a document value, the document rules, the commands
// `revolve.create` and `revolve.edit` and the dialog command. The areas and the axis are only references: nothing here works out geometry.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { GeomRef, HalfCubeDocument, ProfileRef, RevolveFeature } from "../../../app/src/document/types.ts";
import { RevolveCommand } from "../../../app/src/steps/revolve/revolve-command.ts";
import { revolveFeature, withRevolve } from "../../../app/src/steps/revolve/revolve-feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/revolve/revolve-form.ts";
import { hostOf } from "../../../app/src/steps/revolve/revolve-start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const degQ = (value: number) => ({ value, unit: "deg" as const });
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
const region = { sketch: "f1", region: "l1,l2,l3,l4" } satisfies ProfileRef;
const yAxis: GeomRef = { kind: "originAxis", axis: "y" };

describe("the register", () => {
  it("is one of the buttons of the group Erstellen and has its commands", () => {
    const d = descriptorOf("revolve")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts a full turn", () => {
    expect(readForm(defaultForm(ctx), ctx)).toEqual({ ok: true, angle: degQ(360), angle2: null });
  });

  it("reads nothing for a full turn and an angle with its sign for the others", () => {
    const form = defaultForm(ctx);
    form.texts.angle = "x";
    expect(readForm({ ...form, extent: "full" }, ctx)).toMatchObject({ ok: true, angle: degQ(360) });
    form.texts.angle = "-90";
    expect(readForm(form, ctx)).toMatchObject({ ok: true, angle: degQ(-90) });
  });

  it("names every field that does not read: zero, over a full turn, a symmetric total below 0, two angles over 360 together", () => {
    const form = defaultForm(ctx);
    form.texts.angle = "0";
    expect(readForm(form, ctx)).toMatchObject({ ok: false, errors: [{ key: "angle", parse: { error: "zero" } }] });
    form.texts.angle = "361";
    expect(readForm(form, ctx)).toMatchObject({ ok: false, errors: [{ key: "angle", parse: { error: "angleTooLarge" } }] });
    form.texts.angle = "-30";
    expect(readForm({ ...form, extent: "symmetric" }, ctx)).toMatchObject({ ok: false, errors: [{ key: "angle" }] });
    form.texts.angle = "300";
    form.texts.angle2 = "90";
    expect(readForm({ ...form, extent: "twoSides" }, ctx)).toMatchObject({ ok: false, errors: [{ key: "angle2", sum: true }] });
    form.texts.angle2 = "60";
    expect(readForm({ ...form, extent: "twoSides" }, ctx)).toMatchObject({ ok: true, angle: degQ(300), angle2: degQ(60) });
  });

  it("keeps the exact value of a text the program wrote, and shows a symmetric total unsigned", () => {
    const step = revolveFeature({ id: "f9", name: "X", profiles: [region], axis: yAxis, extent: "twoSides", angle: degQ(33.3333333), angle2: degQ(12.5), bodyId: "b9", choice: { operation: "newBody", targets: [] } }, { component: "root" });
    const form = formOfFeature(step, ctx);
    expect(readForm(form, ctx)).toMatchObject({ ok: true, angle: degQ(33.3333333), angle2: degQ(12.5) });
    form.texts.angle = "20";
    expect(readForm(form, ctx)).toMatchObject({ ok: true, angle: degQ(20) });
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Drehung1", profiles: [region], axis: yAxis, angle: degQ(90), angle2: degQ(30), bodyId: "b9", choice: { operation: "newBody" as const, targets: [] } };

  it("stores the second angle only for two sides, and a cut with its targets", () => {
    expect(revolveFeature({ ...base, extent: "angle" }, { component: "root" })).not.toHaveProperty("angle2");
    expect(revolveFeature({ ...base, extent: "twoSides" }, { component: "root" })).toMatchObject({ type: "revolve", extent: "twoSides", angle2: degQ(30), operation: "newBody", body: "b9", component: "root" });
    expect(revolveFeature({ ...base, extent: "full", choice: { operation: "cut", targets: ["b1", "b2"] } }, { component: "root" })).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
  });

  it("adds the body record with a new body and leaves none behind when an edit turns it into a cut", () => {
    const doc = faceJoinDocument();
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    const added = withRevolve(doc, revolveFeature({ ...base, extent: "angle" }, { component: "root" }), made);
    expect(bodyIds(added)).toContain("b9");
    expect(last(added).id).toBe("f9");
    expect(stepProblems(added, "revolve")).toEqual([]);
    const cut = withRevolve(added, revolveFeature({ ...base, extent: "angle", choice: { operation: "cut", targets: ["b1"] } }, { component: "root" }), null);
    expect(bodyIds(cut)).not.toContain("b9");
    expect(cut.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(() => withRevolve(doc, revolveFeature({ ...base, extent: "angle" }, { component: "root" }), null)).toThrow("no body record");
  });
});

describe("the commands", () => {
  it("create a full turn about an origin axis as one undo step with its own body", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("revolve.create", { profiles: [region], axis: yAxis }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "revolve", profiles: [region], axis: yAxis, extent: "angle", angle: degQ(360), operation: "newBody", body: r.body, name: "Drehung1" });
    expect(bodyIds(store.getSnapshot())).toContain(r.body);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the extent, the angles and the operation as given", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("revolve.create", { profiles: [region], axis: yAxis, extent: "twoSides", angle: "-60", angle2: "30" }));
    expect(last(store.getSnapshot())).toMatchObject({ extent: "twoSides", angle: degQ(-60), angle2: degQ(30) });
    okResult(await commands.run("revolve.create", { profiles: [region], axis: yAxis, extent: "symmetric", angle: "90", operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ extent: "symmetric", angle: degQ(90), operation: "cut", body: "b1" });
    expect(last(store.getSnapshot())).not.toHaveProperty("angle2");
    okResult(await commands.run("revolve.create", { profiles: [region], axis: { kind: "sketchCurve", sketch: "f1", curve: "l1" }, extent: "full" }));
    expect(last(store.getSnapshot())).toMatchObject({ extent: "full", angle: degQ(360), axis: { kind: "sketchCurve", curve: "l1" } });
  });

  it("refuse values and references that cannot be a revolution, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("revolve.create", { profiles: [region], axis: yAxis, ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ angle: "361" }, "angleTooLarge");
    await issue({ extent: "symmetric", angle: "-5" }, "notPositive");
    await issue({ angle2: "10" }, "notAllowed");
    await issue({ extent: "twoSides", angle: "300", angle2: "100" }, "sumTooLarge");
    await issue({ extent: "full", angle: "90" }, "notAllowed");
    await issue({ operation: "join" }, "required");
    await issue({ targets: ["b1"] }, "notAllowed");
    expect(await commands.run("revolve.create", { profiles: [region, { sketch: "f9", region: "x" }], axis: yAxis })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("revolve.create", { profiles: [region], axis: { kind: "originPlane", plane: "xy" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("revolve.create", { profiles: [], axis: yAxis })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("revolve.create", { profiles: [region], axis: yAxis, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "revolve" ? { code: "revolve_axis_crosses", message: "refused (test)", refs: ["l1,l2,l3,l4"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("revolve.create", { profiles: [region], axis: yAxis })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "revolve_axis_crosses" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and refuse a step that is not a revolution", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; body: string }>(await commands.run("revolve.create", { profiles: [region], axis: yAxis }));
    const depth = undoDepth(store);
    okResult(await commands.run("revolve.edit", { feature: made.feature, extent: "twoSides", angle: "45", angle2: "15", axis: { kind: "originAxis", axis: "x" } }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "revolve")).toHaveLength(1);
    expect(doc.timeline.find((f) => f.id === made.feature)).toMatchObject({ extent: "twoSides", angle: degQ(45), angle2: degQ(15), axis: { kind: "originAxis", axis: "x" }, profiles: [region], body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    // Back to an angle: the second angle goes.
    okResult(await commands.run("revolve.edit", { feature: made.feature, extent: "angle" }));
    expect(store.getSnapshot().timeline.find((f) => f.id === made.feature)).not.toHaveProperty("angle2");
    expect(await commands.run("revolve.edit", { feature: "f99", angle: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Drehung${n}`, body: (n) => `Körper${n}` });
    const command = new RevolveCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is RevolveFeature => f.type === "revolve");

  it("opens empty, cannot confirm until areas and axis are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", profiles: [], axis: null, invalid: { kind: "noProfile" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleProfile(region)).toBe("added");
    expect(command.getState().invalid).toMatchObject({ kind: "noAxis" });
    command.setAxis(yAxis);
    command.setExtent("symmetric");
    command.setText("angle", "120");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Drehung1", extent: "symmetric", angle: degQ(120), axis: yAxis, profiles: [region] }]);
  });

  it("takes areas of one sketch only, and takes an area out again with a second click", () => {
    const { command } = make();
    command.begin({ profiles: [region], axis: yAxis });
    expect(command.toggleProfile({ sketch: "f7", region: "c1" })).toBe("otherSketch");
    expect(command.toggleProfile({ sketch: "f1", region: "c2" })).toBe("added");
    expect(command.getState().profiles).toHaveLength(2);
    expect(command.toggleProfile(region)).toBe("removed");
    expect(command.getState().profiles).toEqual([{ sketch: "f1", region: "c2" }]);
    command.clearProfiles();
    expect(command.getState()).toMatchObject({ profiles: [], invalid: { kind: "noProfile" } });
    command.cancel();
  });

  it("shows a field that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], axis: yAxis });
    command.setText("angle", "abc");
    expect(command.getState().errors.map((e) => e.key)).toEqual(["angle"]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(steps(store)).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], axis: yAxis });
    command.setExtent("twoSides");
    command.setText("angle", "70");
    command.setText("angle2", "20");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, profiles: [region], axis: yAxis, form: { extent: "twoSides", texts: { angle: "70", angle2: "20" } } });
    command.setText("angle2", "40");
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ angle: degQ(70), angle2: degQ(40) });
  });

  it("turns a new body into a cut with the target chosen", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], axis: yAxis });
    command.setOperation("cut", ["b1"]);
    expect(command.getState().invalid).toMatchObject({ kind: "noTarget" });
    command.setTargets(["b1"]);
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ operation: "cut", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    expect(mmQ(1)).toBeTruthy();
  });
});

describe("the visibility of the sketch the areas come from", () => {
  const eye = (doc: HalfCubeDocument) => (doc.timeline.find((f) => f.id === "f1") as { visible?: boolean }).visible;

  it("a new step hides it in the same undo step, undo shows it again, and an edit leaves the eye alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    expect(eye(store.getSnapshot())).not.toBe(false);
    const made = okResult<{ feature: string }>(await commands.run("revolve.create", { profiles: [region], axis: yAxis }));
    expect(eye(store.getSnapshot())).toBe(false);
    expect(store.undo()).toBe(true);
    expect(eye(store.getSnapshot())).not.toBe(false);
    expect(store.getSnapshot().timeline.some((f) => f.id === made.feature)).toBe(false);
    store.redo();
    // The user shows the sketch again; editing the step keeps what the user chose.
    okResult(await commands.run("sketch.setVisible", { sketch: "f1", visible: true }));
    await commands.run("revolve.edit", { feature: made.feature, angle: "45" });
    expect(eye(store.getSnapshot())).not.toBe(false);
  });
});
