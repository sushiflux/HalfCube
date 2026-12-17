// The mirror step: its register entry, the step as a document value with one body per object, the commands `mirror.create` and
// `mirror.edit`, the dialog command and what a click in the view is for it. Objects and planes are only names here: nothing works out geometry
// (the engine tests do: engine/tests/unit/features/mirror_test.cpp).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { Body, GeomRef, HalfCubeDocument, MirrorFeature } from "../../../app/src/document/types.ts";
import { MirrorCommand } from "../../../app/src/steps/mirror/mirror-command.ts";
import { bodiesNeeded, mirrorFeature, withMirror, type MirrorValues } from "../../../app/src/steps/mirror/mirror-feature.ts";
import { faceClickIsPlane, samePlane } from "../../../app/src/steps/mirror/mirror-pick.ts";
import { defaultDraft, draftOf, hostOf } from "../../../app/src/steps/mirror/mirror-start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodies = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies);
const madeBy = (doc: HalfCubeDocument, id: string) => bodies(doc).filter((b) => b.createdBy === id);
const yz: GeomRef = { kind: "originPlane", plane: "yz" };
const xz: GeomRef = { kind: "originPlane", plane: "xz" };
const face: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };

describe("the register", () => {
  it("sits in the menu of the group Erstellen (no button), with its commands", () => {
    const d = descriptorOf("mirror")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the step as a document value", () => {
  const values = (over: Partial<MirrorValues> = {}): MirrorValues => ({
    id: "f9",
    name: "Spiegeln1",
    source: "bodies",
    objects: ["b1"],
    plane: yz,
    bodyIds: ["b5", "b6", "b7"],
    choice: { operation: "newBody", targets: [] },
    ...over,
  });
  const record = (id: string, createdBy = "f9"): Body => ({ id, name: `Körper ${id}`, createdBy, visible: true });

  it("stores the objects, the plane and the operation", () => {
    expect(mirrorFeature(values(), { component: "root" })).toMatchObject({ type: "mirror", source: "bodies", objects: ["b1"], plane: yz, operation: "newBody", body: "b5", component: "root" });
    expect(mirrorFeature(values({ choice: { operation: "cut", targets: ["b1", "b2"] } }), { component: "root" })).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
    expect(mirrorFeature(values({ choice: { operation: "join", targets: ["b1"] } }), { component: "root" })).not.toHaveProperty("moreTargets");
  });

  it("puts one body record per object into the document and takes the ones it no longer makes out again", () => {
    // An earlier mirror (f8) makes b5, so the second object exists.
    const doc = withMirror(faceJoinDocument(), mirrorFeature(values({ id: "f8", name: "Spiegeln0", bodyIds: ["b5"] }), { component: "root" }), [record("b5", "f8")]);
    const two = mirrorFeature(values({ objects: ["b1", "b5"], bodyIds: ["b6", "b7"] }), { component: "root" });
    expect(bodiesNeeded(two)).toBe(2);
    const added = withMirror(doc, two, ["b6", "b7"].map((id) => record(id)));
    expect(madeBy(added, "f9").map((b) => b.id)).toEqual(["b6", "b7"]);
    expect(last(added).id).toBe("f9");
    expect(stepProblems(added, "mirror")).toEqual([]);
    const fewer = withMirror(added, mirrorFeature(values({ bodyIds: ["b6"] }), { component: "root" }), [record("b6")]);
    expect(madeBy(fewer, "f9").map((b) => b.id)).toEqual(["b6"]);
    expect(fewer.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    const cut = withMirror(fewer, mirrorFeature(values({ choice: { operation: "cut", targets: ["b1"] } }), { component: "root" }), []);
    expect(madeBy(cut, "f9")).toEqual([]);
    expect(() => withMirror(doc, two, [record("b6")])).toThrow("makes 2 bodies");
  });

  it("is refused by the document check with a body count that does not fit", () => {
    const doc = faceJoinDocument();
    const broken = { ...doc, timeline: [...doc.timeline, mirrorFeature(values(), { component: "root" })] };
    expect(stepProblems(broken, "mirror").join(" ")).toContain("makes 1 new bodies");
  });
});

describe("the commands", () => {
  it("create a mirror image as a new body in one undo step", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("mirror.create", { objects: ["b1"], plane: yz }));
    const doc = store.getSnapshot();
    expect(last(doc)).toMatchObject({ id: r.feature, type: "mirror", name: "Spiegeln1", source: "bodies", objects: ["b1"], plane: yz, operation: "newBody", body: r.bodies[0] });
    expect(r.bodies).toHaveLength(1);
    expect(madeBy(doc, r.feature).map((b) => b.id)).toEqual(r.bodies);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take every operation and every kind of plane", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("mirror.create", { objects: ["b1"], plane: face, operation: "join", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ plane: face, operation: "join", body: "b1" });
    okResult(await commands.run("mirror.create", { source: "steps", objects: ["f3"], plane: xz, operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ source: "steps", objects: ["f3"], plane: xz, operation: "cut" });
  });

  it("refuse values that cannot be a mirror, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("mirror.create", { objects: ["b1"], plane: yz, ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ operation: "join" }, "required");
    await issue({ targets: ["b1"] }, "notAllowed");
    await issue({ operation: "join", targets: ["b1", "b2"] }, "tooMany");
    expect(await commands.run("mirror.create", { objects: [], plane: yz })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    // An origin axis is never a plane: refused where the parameter is read.
    expect(await commands.run("mirror.create", { objects: ["b1"], plane: { kind: "originAxis", axis: "x" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("mirror.create", { objects: ["b1"], plane: yz, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    // Without a plane nothing can be previewed.
    expect(await commands.run("mirror.create", { objects: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "mirror" ? { code: "mirror_overlap_none", message: "refused (test)", refs: ["b1"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("mirror.create", { objects: ["b1"], plane: yz, operation: "join", targets: ["b1"] })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { problem: { code: "mirror_overlap_none" } } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the step in place: more objects keep the bodies there are, fewer take the rest out", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // The first mirror makes a body, which the second one can mirror next to b1.
    const first = okResult<{ bodies: string[] }>(await commands.run("mirror.create", { objects: ["b1"], plane: yz }));
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("mirror.create", { objects: ["b1"], plane: xz }));
    const depth = undoDepth(store);
    const more = okResult<{ bodies: string[] }>(await commands.run("mirror.edit", { feature: made.feature, objects: ["b1", first.bodies[0]!], plane: xz }));
    expect(more.bodies[0]).toBe(made.bodies[0]);
    expect(more.bodies).toHaveLength(2);
    expect(madeBy(store.getSnapshot(), made.feature)).toHaveLength(2);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("mirror.edit", { feature: made.feature, objects: ["b1"], operation: "join", targets: ["b1"] }));
    const step = store.getSnapshot().timeline.find((f) => f.id === made.feature) as MirrorFeature;
    expect(step).toMatchObject({ plane: xz, operation: "join", body: "b1" });
    expect(madeBy(store.getSnapshot(), made.feature)).toEqual([]);
    expect(await commands.run("mirror.edit", { feature: "f99", plane: yz })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Spiegeln${n}`, body: (n) => `Körper${n}` });
    const command = new MirrorCommand(host, {});
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is MirrorFeature => f.type === "mirror");

  it("opens empty, cannot confirm until an object and a plane are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", objects: [], plane: null, invalid: { kind: "noObject" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleObject("b1")).toBe("added");
    expect(command.getState().invalid).toMatchObject({ kind: "noPlane" });
    command.setPlane(yz);
    expect(command.getState().invalid).toBeNull();
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Spiegeln1", objects: ["b1"], plane: yz, operation: "newBody" }]);
    expect(madeBy(store.getSnapshot(), steps(store)[0]!.id).map((b) => b.name)).toEqual(["Körper2"]);
  });

  it("drops the objects of the other source, and asks for a target with join, cut and intersect", () => {
    const { command } = make();
    command.begin({ objects: ["b1"], plane: yz });
    command.setSource("steps");
    expect(command.getState()).toMatchObject({ source: "steps", objects: [] });
    command.toggleObject("f2");
    command.setOperation("cut", ["b1"]);
    expect(command.getState()).toMatchObject({ operation: "cut", invalid: { kind: "noTarget" } });
    command.setTargets(["b1"]);
    expect(command.getState().invalid).toBeNull();
    command.setOperation("newBody", ["b1"]);
    expect(command.getState()).toMatchObject({ operation: "newBody", targets: [] });
    command.cancel();
    expect(command.getState().phase).toBe("idle");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"], plane: yz });
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, objects: ["b1"], plane: yz });
    command.setPlane(xz);
    command.setOperation("join", ["b1"]);
    command.setTargets(["b1"]);
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ plane: xz, operation: "join", body: "b1" });
    expect(madeBy(store.getSnapshot(), id)).toEqual([]);
    expect(() => command.edit("f99")).toThrow("no mirror step");
    expect(command.getState().phase).toBe("idle");
  });
});

describe("what a click is for the dialog", () => {
  it("a click on a face chooses an object first, then the plane; Shift always chooses an object", () => {
    expect(faceClickIsPlane({ objects: [], plane: null }, false)).toBe(false);
    expect(faceClickIsPlane({ objects: ["b1"], plane: null }, false)).toBe(true);
    expect(faceClickIsPlane({ objects: ["b1"], plane: null }, true)).toBe(false);
    expect(faceClickIsPlane({ objects: ["b1"], plane: yz }, false)).toBe(false);
  });

  it("a plane chosen twice is the same plane (a second click takes it out again)", () => {
    expect(samePlane(yz, yz)).toBe(true);
    expect(samePlane({ kind: "originPlane", plane: "yz" }, { kind: "originPlane", plane: "yz" })).toBe(true);
    expect(samePlane(yz, xz)).toBe(false);
    expect(samePlane(yz, null)).toBe(false);
  });
});

describe("the defaults", () => {
  it("a new step has nothing chosen and makes new bodies", () => {
    expect(defaultDraft()).toMatchObject({ source: "bodies", objects: [], plane: null, choice: { operation: "newBody", targets: [] } });
    expect(defaultDraft({ objects: ["b1"], plane: yz })).toMatchObject({ objects: ["b1"], plane: yz });
  });

  it("an existing step gives back its values", () => {
    const f = mirrorFeature({ id: "f9", name: "S", source: "steps", objects: ["f3"], plane: face, bodyIds: [], choice: { operation: "cut", targets: ["b1", "b2"] } }, { component: "root" });
    expect(draftOf(f)).toEqual({ source: "steps", objects: ["f3"], plane: face, choice: { operation: "cut", targets: ["b1", "b2"] } });
  });
});
