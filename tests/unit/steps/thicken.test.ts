// The thicken step: its register entry, the thickness form, the step as a document value, the document rules, the commands
// `thicken.create` and `thicken.edit` and the dialog command. The faces are only references: nothing here works out geometry.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyFaceRef, HalfCubeDocument, ThickenFeature } from "../../../app/src/document/types.ts";
import { ThickenCommand } from "../../../app/src/steps/thicken/command.ts";
import { thickenFeature, withThicken } from "../../../app/src/steps/thicken/feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/thicken/form.ts";
import { hostOf } from "../../../app/src/steps/thicken/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
const top: BodyFaceRef = { body: "b1", face: "f2:end" };
const bottom: BodyFaceRef = { body: "b1", face: "f2:start" };

describe("the register", () => {
  it("is in the menu of the group Erstellen and has its commands", () => {
    const d = descriptorOf("thicken")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts at 10 mm", () => {
    expect(readForm(defaultForm(ctx), ctx)).toEqual({ ok: true, thickness: mmQ(10) });
  });

  it("names why the thickness does not read: not a number, 0, below the thinnest wall", () => {
    const form = defaultForm(ctx);
    expect(readForm({ ...form, text: "abc" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notANumber" } } });
    expect(readForm({ ...form, text: "0" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notPositive" } } });
    expect(readForm({ ...form, text: "-2" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notPositive" } } });
    expect(readForm({ ...form, text: "0.0005" }, ctx)).toEqual({ ok: false, error: { kind: "tooThin" } });
    expect(readForm({ ...form, text: "0.001" }, ctx)).toEqual({ ok: true, thickness: mmQ(0.001) });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const step = thickenFeature({ id: "f9", name: "X", faces: [top], thickness: mmQ(38.1), side: "both", bodyId: "b9", choice: { operation: "newBody", targets: [] } }, { component: "root" });
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(step, inch);
    expect(readForm(form, inch)).toEqual({ ok: true, thickness: mmQ(38.1) });
    expect(readForm({ ...form, text: "1" }, inch)).toEqual({ ok: true, thickness: mmQ(25.4) });
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Verdicken1", faces: [top, bottom], thickness: mmQ(2), side: "inside" as const, bodyId: "b9" };

  it("stores a new body, and a cut with its targets", () => {
    expect(thickenFeature({ ...base, choice: { operation: "newBody", targets: [] } }, { component: "root" })).toMatchObject({ type: "thicken", faces: [top, bottom], side: "inside", operation: "newBody", body: "b9", component: "root" });
    expect(thickenFeature({ ...base, choice: { operation: "cut", targets: ["b1", "b2"] } }, { component: "root" })).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
  });

  it("adds the body record with a new body and leaves none behind when an edit turns it into a cut", () => {
    const doc = faceJoinDocument();
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    const added = withThicken(doc, thickenFeature({ ...base, choice: { operation: "newBody", targets: [] } }, { component: "root" }), made);
    expect(bodyIds(added)).toContain("b9");
    expect(last(added).id).toBe("f9");
    expect(stepProblems(added, "thicken")).toEqual([]);
    const cut = withThicken(added, thickenFeature({ ...base, choice: { operation: "cut", targets: ["b1"] } }, { component: "root" }), null);
    expect(bodyIds(cut)).not.toContain("b9");
    expect(cut.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(() => withThicken(doc, thickenFeature({ ...base, choice: { operation: "newBody", targets: [] } }, { component: "root" }), null)).toThrow("no body record");
  });

  it("is refused by the document check for faces of two bodies and a wall thinner than the engine builds", () => {
    const doc = faceJoinDocument();
    const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };
    const two = withThicken(doc, thickenFeature({ ...base, faces: [top, { body: "b2", face: "f2:end" }], choice: { operation: "newBody", targets: [] } }, { component: "root" }), made);
    expect(stepProblems(two, "thicken").join(" ")).toContain("faces of one body");
    const thin = withThicken(doc, thickenFeature({ ...base, thickness: mmQ(0.0001), choice: { operation: "newBody", targets: [] } }, { component: "root" }), made);
    expect(stepProblems(thin, "thicken").join(" ")).toContain("at least");
    const none = withThicken(doc, thickenFeature({ ...base, faces: [], choice: { operation: "newBody", targets: [] } }, { component: "root" }), made);
    expect(stepProblems(none, "thicken")).not.toEqual([]);
  });
});

describe("the commands", () => {
  it("create a thickening of 10 mm outward as one undo step with its own body", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("thicken.create", { faces: [top] }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "thicken", faces: [top], thickness: mmQ(10), side: "outside", operation: "newBody", body: r.body, name: "Verdicken1" });
    expect(bodyIds(store.getSnapshot())).toContain(r.body);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the thickness, the side and the operation as given", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("thicken.create", { faces: [top, bottom], thickness: "3", side: "both" }));
    expect(last(store.getSnapshot())).toMatchObject({ faces: [top, bottom], thickness: mmQ(3), side: "both" });
    okResult(await commands.run("thicken.create", { faces: [top], thickness: "1.5", side: "inside", operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ thickness: mmQ(1.5), side: "inside", operation: "cut", body: "b1" });
  });

  it("refuse values and references that cannot be a thickening, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("thicken.create", { faces: [top], ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ thickness: "0" }, "notPositive");
    await issue({ thickness: "0.0001" }, "tooThin");
    await issue({ operation: "join" }, "required");
    await issue({ operation: "join", targets: ["b1", "b1"] }, "tooMany");
    await issue({ targets: ["b1"] }, "notAllowed");
    expect(await commands.run("thicken.create", { faces: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("thicken.create", { faces: [top, top] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("thicken.create", { faces: [top, { body: "b2", face: "f1:end" }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } } });
    expect(await commands.run("thicken.create", { faces: [{ body: "b9", face: "f1:end" }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("thicken.create", { faces: [top], operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "thicken" ? { code: "thicken_failed", message: "refused (test)", refs: ["f2:end"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("thicken.create", { faces: [top] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "thicken_failed" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and refuse a step that is not a thickening", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; body: string }>(await commands.run("thicken.create", { faces: [top] }));
    const depth = undoDepth(store);
    okResult(await commands.run("thicken.edit", { feature: made.feature, thickness: "4", side: "both", faces: [bottom] }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "thicken")).toHaveLength(1);
    expect(doc.timeline.find((f) => f.id === made.feature)).toMatchObject({ thickness: mmQ(4), side: "both", faces: [bottom], body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("thicken.edit", { feature: "f99", thickness: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // A fixed seed: the same twenty inputs on every run.
    let seed = 12345;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const faces = pick([[top], [bottom], [top, bottom], [], [top, { body: "b2", face: "f1:end" }], [{ body: "b9", face: "x" }]]);
      const thickness = pick(["1", "0", "-3", "0.0001", "abc", "250", "0.5 mm", "1e9", ""]);
      const operation = pick([undefined, "newBody", "join", "cut", "intersect", "bogus"]);
      const params: Record<string, unknown> = { faces, thickness, side: pick(["outside", "inside", "both", "up"]) };
      if (operation !== undefined) params.operation = operation;
      if (next() < 0.5) params.targets = pick([["b1"], [], ["b9"], ["b1", "b1"]]);
      const answer = await commands.run("thicken.create", params);
      made += answer.ok ? 1 : 0;
      // A refusal always carries its code.
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    // Whatever came out of it is a valid document.
    expect(stepProblems(store.getSnapshot(), "thicken")).toEqual([]);
    expect(store.getSnapshot().timeline.filter((f) => f.type === "thicken")).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Verdicken${n}`, body: (n) => `Körper${n}` });
    const command = new ThickenCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is ThickenFeature => f.type === "thicken");

  it("opens empty, cannot confirm until faces are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", faces: [], side: "outside", invalid: { kind: "noFaces" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleFace(top)).toBe("added");
    expect(command.getState().invalid).toBeNull();
    command.setSide("both");
    command.setText("6");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Verdicken1", faces: [top], side: "both", thickness: mmQ(6) }]);
  });

  it("takes faces of one body only, and takes a face out again with a second click", () => {
    const { command } = make();
    command.begin([top]);
    expect(command.toggleFace({ body: "b2", face: "f1:end" })).toBe("otherBody");
    expect(command.toggleFace(bottom)).toBe("added");
    expect(command.getState().faces).toHaveLength(2);
    expect(command.toggleFace(top)).toBe("removed");
    expect(command.getState().faces).toEqual([bottom]);
    command.setFaces([]);
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    command.cancel();
  });

  it("shows a thickness that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin([top]);
    command.setText("0.0001");
    expect(command.getState().error).toEqual({ kind: "tooThin" });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(steps(store)).toHaveLength(0);
    command.setText("abc");
    expect(command.getState().error).toMatchObject({ kind: "parse" });
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toHaveLength(0);
  });

  it("cancels without a change: no step, no body, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    command.begin([top]);
    command.setText("5");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toHaveLength(0);
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place; repick clears its faces", async () => {
    const { command, store } = make();
    command.begin([top]);
    command.setText("3");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, faces: [top], side: "outside", form: { text: "3" } });
    command.setText("4");
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ thickness: mmQ(4) });
    command.edit(id, { repick: true });
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    command.cancel();
  });

  it("turns a new body into a cut with the target chosen", async () => {
    const { command, store } = make();
    command.begin([top]);
    command.setOperation("cut", ["b1"]);
    expect(command.getState().invalid).toMatchObject({ kind: "noTarget" });
    command.setTargets(["b1"]);
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ operation: "cut", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
  });
});
