// The sweep step on the app side: its register entry, the twist and scale form, the step as a document value, the document rules,
// the commands `sweep.create` and `sweep.edit` and the dialog command. The areas and the path are only references: nothing here works out
// geometry (the engine tests do that); the path chain is picked with the shared chain selection (chain-pick.test.ts).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { HalfCubeDocument, ProfileRef, SweepFeature } from "../../../app/src/document/types.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import type { ChainRef } from "../../../app/src/steps/common/chain-pick.ts";
import { SweepCommand } from "../../../app/src/steps/sweep/sweep-command.ts";
import { sweepFeature, withSweep } from "../../../app/src/steps/sweep/sweep-feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/sweep/sweep-form.ts";
import { hostOf } from "../../../app/src/steps/sweep/sweep-start.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const degQ = (value: number) => ({ value, unit: "deg" as const });
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
// The box's sketch f1 has the areas l1,l2,l3,l4 and the curves l1 to l4; the fake engine does not look at the geometry.
const region = { sketch: "f1", region: "l1,l2,l3,l4" } satisfies ProfileRef;
const line = (curve: string): ChainRef => ({ kind: "sketchCurve", sketch: "f1", curve });
const edge = (name: string): ChainRef => ({ kind: "bodyEdge", edge: { body: "b1", edge: name } });
const path: ChainRef[] = [line("l1"), line("l2")];

describe("the register", () => {
  it("is in the menu of the group Erstellen, no button of its own, and has its commands", () => {
    const d = descriptorOf("sweep")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts without a twist and with the size kept, which are stored as nothing", () => {
    expect(readForm(defaultForm(ctx), ctx)).toEqual({ ok: true, twist: null, scale: null });
  });

  it("reads a twist with its sign and a scale as a plain number", () => {
    const form = defaultForm(ctx);
    form.texts.twist = "-90";
    form.texts.scale = "0.5";
    expect(readForm(form, ctx)).toEqual({ ok: true, twist: degQ(-90), scale: { value: 0.5 } });
    form.texts.scale = "0,5";
    expect(readForm(form, { ...ctx, decimalComma: true })).toMatchObject({ ok: true, scale: { value: 0.5 } });
  });

  it("names every field that does not read: a twist over ten turns, a scale of 0 or below, a text that is no number", () => {
    const form = defaultForm(ctx);
    form.texts.twist = "3601";
    form.texts.scale = "0";
    expect(readForm(form, ctx)).toMatchObject({ ok: false, errors: [{ key: "twist", parse: { error: "tooLarge" } }, { key: "scale", parse: { error: "notPositive" } }] });
    form.texts.twist = "abc";
    form.texts.scale = "-2";
    expect(readForm(form, ctx)).toMatchObject({ ok: false, errors: [{ key: "twist" }, { key: "scale" }] });
  });

  it("does not read the twist of a profile that keeps its direction", () => {
    const form = defaultForm(ctx);
    form.texts.twist = "abc";
    expect(readForm(form, ctx, false)).toEqual({ ok: true, twist: null, scale: null });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const step = sweepFeature({ id: "f9", name: "X", profiles: [region], path, orientation: "frenet", twist: degQ(33.3333333), scale: { value: 0.333333333 }, bodyId: "b9", choice: { operation: "newBody", targets: [] } }, { component: "root" });
    const form = formOfFeature(step, ctx);
    expect(readForm(form, ctx)).toMatchObject({ ok: true, twist: degQ(33.3333333), scale: { value: 0.333333333 } });
    form.texts.twist = "20";
    expect(readForm(form, ctx)).toMatchObject({ ok: true, twist: degQ(20) });
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Sweep1", profiles: [region], path, orientation: "frenet" as const, twist: null, scale: null, bodyId: "b9", choice: { operation: "newBody" as const, targets: [] } };

  it("stores a twist and a scale only while they are set, and a cut with its targets", () => {
    const plain = sweepFeature(base, { component: "root" });
    expect(plain).not.toHaveProperty("twist");
    expect(plain).not.toHaveProperty("scale");
    expect(plain).toMatchObject({ type: "sweep", orientation: "frenet", path, operation: "newBody", body: "b9", component: "root" });
    expect(sweepFeature({ ...base, twist: degQ(30), scale: { value: 2 } }, { component: "root" })).toMatchObject({ twist: degQ(30), scale: { value: 2 } });
    expect(sweepFeature({ ...base, choice: { operation: "cut", targets: ["b1", "b2"] } }, { component: "root" })).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
  });

  it("adds the body record with a new body and leaves none behind when an edit turns it into a cut", () => {
    const doc = faceJoinDocument();
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    const added = withSweep(doc, sweepFeature(base, { component: "root" }), made);
    expect(bodyIds(added)).toContain("b9");
    expect(last(added).id).toBe("f9");
    expect(stepProblems(added, "sweep")).toEqual([]);
    const cut = withSweep(added, sweepFeature({ ...base, choice: { operation: "cut", targets: ["b1"] } }, { component: "root" }), null);
    expect(bodyIds(cut)).not.toContain("b9");
    expect(cut.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(() => withSweep(doc, sweepFeature(base, { component: "root" }), null)).toThrow("no body record");
  });

  it("is a document problem when the path names a curve or an edge that no step before makes", () => {
    const doc = faceJoinDocument();
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    const bad = withSweep(doc, sweepFeature({ ...base, path: [line("l1"), { kind: "sketchCurve", sketch: "f77", curve: "l1" }] }, { component: "root" }), made);
    expect(stepProblems(bad, "sweep")).not.toEqual([]);
  });
});

describe("the commands", () => {
  it("create a sweep along a chain as one undo step with its own body", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("sweep.create", { profiles: [region], path }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "sweep", profiles: [region], path, orientation: "frenet", operation: "newBody", body: r.body, name: "Pfadkörper1" });
    expect(last(store.getSnapshot())).not.toHaveProperty("twist");
    expect(last(store.getSnapshot())).not.toHaveProperty("scale");
    expect(bodyIds(store.getSnapshot())).toContain(r.body);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the orientation, twist, scale, edges as links and the operation as given", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("sweep.create", { profiles: [region], path: [line("l1"), edge("f2:lateral:p1")], twist: "-45", scale: 0.5 }));
    expect(last(store.getSnapshot())).toMatchObject({ orientation: "frenet", twist: degQ(-45), scale: { value: 0.5 }, path: [line("l1"), edge("f2:lateral:p1")] });
    okResult(await commands.run("sweep.create", { profiles: [region], path, orientation: "fixed", operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ orientation: "fixed", operation: "cut", body: "b1" });
    expect(last(store.getSnapshot())).not.toHaveProperty("twist");
    // A twist of 0 and a scale of 1 mean none.
    okResult(await commands.run("sweep.create", { profiles: [region], path, twist: "0", scale: 1 }));
    expect(last(store.getSnapshot())).not.toHaveProperty("twist");
    expect(last(store.getSnapshot())).not.toHaveProperty("scale");
  });

  it("refuse values and references that cannot be a sweep, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("sweep.create", { profiles: [region], path, ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ twist: "3601" }, "tooLarge");
    await issue({ orientation: "fixed", twist: "10" }, "notAllowed");
    await issue({ scale: 0 }, "notPositive");
    await issue({ scale: -1 }, "notPositive");
    await issue({ operation: "join" }, "required");
    await issue({ targets: ["b1"] }, "notAllowed");
    // Only a sketch curve or a body edge is a link of the path (the parameter says so).
    expect(await commands.run("sweep.create", { profiles: [region], path: [{ kind: "originAxis", axis: "x" }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "path.0" }] } } });
    expect(await commands.run("sweep.create", { profiles: [region, { sketch: "f9", region: "x" }], path })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sweep.create", { profiles: [region], path: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sweep.create", { profiles: [], path })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sweep.create", { profiles: [region], path, orientation: "sideways" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sweep.create", { profiles: [region], path, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "sweep" ? { code: "sweep_self_intersects", message: "refused (test)", refs: ["l1", "l2"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("sweep.create", { profiles: [region], path })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "sweep_self_intersects" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and refuse a step that is not a sweep", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; body: string }>(await commands.run("sweep.create", { profiles: [region], path }));
    const depth = undoDepth(store);
    okResult(await commands.run("sweep.edit", { feature: made.feature, twist: "30", scale: 2, path: [line("l3")] }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "sweep")).toHaveLength(1);
    expect(doc.timeline.find((f) => f.id === made.feature)).toMatchObject({ twist: degQ(30), scale: { value: 2 }, path: [line("l3")], profiles: [region], body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    // Back to the size kept: the scale goes.
    okResult(await commands.run("sweep.edit", { feature: made.feature, scale: 1 }));
    expect(store.getSnapshot().timeline.find((f) => f.id === made.feature)).not.toHaveProperty("scale");
    expect(await commands.run("sweep.edit", { feature: "f99", scale: 2 })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Sweep${n}`, body: (n) => `Körper${n}` });
    const command = new SweepCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is SweepFeature => f.type === "sweep");
  const world = () => ({ bodies: [], timeline: faceJoinDocument().timeline });
  // The view numbers the curves of a sketch by the digits of their ids ("l2" is 2).
  const click = (n: number) => ({ kind: "sketch", sketchId: "f1", entityId: n }) as const;

  it("opens empty, cannot confirm until areas and path are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", profiles: [], path: [], invalid: { kind: "noProfile" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleProfile(region)).toBe("added");
    expect(command.getState().invalid).toMatchObject({ kind: "noPath" });
    expect(command.clickPath(click(1), world())).toBe("added");
    expect(command.clickPath(click(2), world())).toBe("added");
    command.setText("twist", "120");
    command.setText("scale", "0.5");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Sweep1", orientation: "frenet", twist: degQ(120), scale: { value: 0.5 }, path: [line("l1"), line("l2")], profiles: [region] }]);
  });

  it("builds the path in the order of the clicks, takes a link out with a second click and refuses what is no link", () => {
    const { command } = make();
    command.begin({ profiles: [region] });
    expect(command.clickPath(click(3), world())).toBe("added");
    expect(command.clickPath(click(1), world())).toBe("added");
    expect(command.getState().path).toEqual([line("l3"), line("l1")]);
    expect(command.clickPath({ kind: "face", bodyId: "b1", faceId: 0 }, world())).toBe("notUsable");
    expect(command.getState().path).toEqual([line("l3"), line("l1")]);
    expect(command.clickPath(click(3), world())).toBe("removed");
    expect(command.getState().path).toEqual([line("l1")]);
    command.setPath([line("l1"), line("l2"), line("l3")]);
    command.movePath(0, 2);
    expect(command.getState().path).toEqual([line("l2"), line("l3"), line("l1")]);
    command.removePathAt(1);
    expect(command.getState().path).toEqual([line("l2"), line("l1")]);
    command.clearPath();
    expect(command.getState()).toMatchObject({ path: [], invalid: { kind: "noPath" } });
    command.cancel();
  });

  it("takes areas of one sketch only, and takes an area out again with a second click", () => {
    const { command } = make();
    command.begin({ profiles: [region], path });
    expect(command.toggleProfile({ sketch: "f7", region: "c1" })).toBe("otherSketch");
    expect(command.toggleProfile({ sketch: "f1", region: "c2" })).toBe("added");
    expect(command.toggleProfile(region)).toBe("removed");
    expect(command.getState().profiles).toEqual([{ sketch: "f1", region: "c2" }]);
    command.clearProfiles();
    expect(command.getState()).toMatchObject({ profiles: [], invalid: { kind: "noProfile" } });
    command.cancel();
  });

  it("shows a field that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], path });
    command.setText("scale", "abc");
    expect(command.getState().errors.map((e) => e.key)).toEqual(["scale"]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(steps(store)).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
  });

  it("does not read the twist while the profile keeps its direction, and drops it from the step", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], path });
    command.setText("twist", "45");
    command.setOrientation("fixed");
    command.setText("twist", "abc");
    expect(command.getState().errors).toEqual([]);
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ orientation: "fixed" });
    expect(steps(store)[0]).not.toHaveProperty("twist");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], path });
    command.setText("twist", "70");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, profiles: [region], path, orientation: "frenet", form: { texts: { twist: "70", scale: "1" } } });
    command.setText("twist", "40");
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ twist: degQ(40) });
  });

  it("turns a new body into a cut with the target chosen", async () => {
    const { command, store } = make();
    command.begin({ profiles: [region], path });
    command.setOperation("cut", ["b1"]);
    expect(command.getState().invalid).toMatchObject({ kind: "noTarget" });
    command.setTargets(["b1"]);
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ operation: "cut", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
  });
});

describe("the visibility of the sketch the areas come from", () => {
  const eye = (doc: HalfCubeDocument) => (doc.timeline.find((f) => f.id === "f1") as { visible?: boolean }).visible;

  it("a new step hides it in the same undo step, undo shows it again, and an edit leaves the eye alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    expect(eye(store.getSnapshot())).not.toBe(false);
    const made = okResult<{ feature: string }>(await commands.run("sweep.create", { profiles: [region], path }));
    expect(eye(store.getSnapshot())).toBe(false);
    expect(store.undo()).toBe(true);
    expect(eye(store.getSnapshot())).not.toBe(false);
    store.redo();
    okResult(await commands.run("sketch.setVisible", { sketch: "f1", visible: true }));
    await commands.run("sweep.edit", { feature: made.feature, scale: 2 });
    expect(eye(store.getSnapshot())).not.toBe(false);
  });
});
