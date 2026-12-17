// The emboss step: its register entry, the depth form, the step as a document value, the document rules, the commands `emboss.create`
// and `emboss.edit` and the dialog command. Regions, faces and the direction are only references: nothing here works out geometry.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyFaceRef, EmbossFeature, HalfCubeDocument, ProfileRef } from "../../../app/src/document/types.ts";
import { EmbossCommand } from "../../../app/src/steps/emboss/command.ts";
import { embossFeature, withEmboss } from "../../../app/src/steps/emboss/feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/emboss/form.ts";
import { hostOf } from "../../../app/src/steps/emboss/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
const box: ProfileRef = { sketch: "f1", region: "l1,l2,l3,l4" };
const top: BodyFaceRef = { body: "b1", face: "f2:end" };
const side: BodyFaceRef = { body: "b1", face: "f2:side:l1" };

describe("the register", () => {
  it("is in the menu of the group Erstellen, without a button of its own, and has its commands", () => {
    const d = descriptorOf("emboss")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });

  it("changes the body of its faces and makes none", () => {
    const d = descriptorOf("emboss")!;
    const step = embossFeature({ id: "f9", name: "X", profiles: [box], faces: [top], depth: mmQ(1), mode: "emboss", direction: null }, { component: "root" });
    expect(d.makesBody(step)).toBe(false);
    expect(d.changesBodies?.(step)).toEqual(["b1"]);
  });
});

describe("the form", () => {
  it("starts at 10 mm", () => {
    expect(readForm(defaultForm(ctx), ctx)).toEqual({ ok: true, depth: mmQ(10) });
  });

  it("names why the depth does not read: not a number, 0, negative", () => {
    const form = defaultForm(ctx);
    expect(readForm({ ...form, text: "abc" }, ctx)).toMatchObject({ ok: false, error: { error: "notANumber" } });
    expect(readForm({ ...form, text: "0" }, ctx)).toMatchObject({ ok: false, error: { error: "notPositive" } });
    expect(readForm({ ...form, text: "-2" }, ctx)).toMatchObject({ ok: false, error: { error: "notPositive" } });
    expect(readForm({ ...form, text: "0.4" }, ctx)).toEqual({ ok: true, depth: mmQ(0.4) });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const step = embossFeature({ id: "f9", name: "X", profiles: [box], faces: [top], depth: mmQ(38.1), mode: "engrave", direction: null }, { component: "root" });
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(step, inch);
    expect(readForm(form, inch)).toEqual({ ok: true, depth: mmQ(38.1) });
    expect(readForm({ ...form, text: "1" }, inch)).toEqual({ ok: true, depth: mmQ(25.4) });
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Prägung1", profiles: [box], faces: [top], depth: mmQ(2), mode: "emboss" as const, direction: null };

  it("stores the regions, the faces, the depth, the mode and a direction only when one is chosen", () => {
    expect(embossFeature(base, { component: "root" })).toEqual({ component: "root", id: "f9", type: "emboss", name: "Prägung1", profiles: [box], faces: [top], depth: mmQ(2), mode: "emboss" });
    const along = embossFeature({ ...base, mode: "engrave", direction: { kind: "originAxis", axis: "z" } }, { component: "root" });
    expect(along).toMatchObject({ mode: "engrave", direction: { kind: "originAxis", axis: "z" } });
  });

  it("is appended once and replaced in place, and passes the document check", () => {
    const doc = faceJoinDocument();
    const added = withEmboss(doc, embossFeature(base, { component: "root" }));
    expect(last(added).id).toBe("f9");
    expect(stepProblems(added, "emboss")).toEqual([]);
    const changed = withEmboss(added, embossFeature({ ...base, depth: mmQ(3) }, { component: "root" }));
    expect(changed.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(last(changed)).toMatchObject({ depth: mmQ(3) });
    expect(bodyIds(changed)).toEqual(["b1"]);
  });

  it("is refused by the document check for faces of two bodies, a face named twice, regions of two sketches and nothing chosen", () => {
    const doc = faceJoinDocument();
    const problems = (patch: Partial<typeof base>) => stepProblems(withEmboss(doc, embossFeature({ ...base, ...patch }, { component: "root" })), "emboss").join(" ");
    expect(problems({ faces: [top, { body: "b2", face: "f2:end" }] })).toContain("faces of one body");
    expect(problems({ faces: [top, top] })).toContain("a second time");
    expect(problems({ profiles: [box, { sketch: "f2", region: "x" }] })).toContain("regions of one sketch");
    expect(problems({ faces: [] })).not.toBe("");
    expect(problems({ profiles: [] })).not.toBe("");
  });
});

describe("the commands", () => {
  it("create an emboss of 10 mm along the sketch normal as one undo step, and make no body", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("emboss.create", { profiles: [box], faces: [top] }));
    expect(last(store.getSnapshot())).toEqual({ id: r.feature, type: "emboss", name: "Prägung1", component: "root", profiles: [box], faces: [top], depth: mmQ(10), mode: "emboss" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the depth, the mode and the direction as given", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("emboss.create", { profiles: [box], faces: [top, side], depth: "0.5", mode: "engrave", direction: { kind: "originAxis", axis: "z" } }));
    expect(last(store.getSnapshot())).toMatchObject({ faces: [top, side], depth: mmQ(0.5), mode: "engrave", direction: { kind: "originAxis", axis: "z" } });
  });

  it("refuse values and references that cannot be an emboss, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("emboss.create", { profiles: [box], faces: [top], ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ depth: "0" }, "notPositive");
    await issue({ faces: [top, top] }, "duplicate");
    await issue({ faces: [top, { body: "b2", face: "f1:end" }] }, "oneBody");
    await issue({ profiles: [box, { sketch: "f3", region: "x" }] }, "oneSketch");
    expect(await commands.run("emboss.create", { profiles: [box], faces: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("emboss.create", { profiles: [], faces: [top] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("emboss.create", { profiles: [box], faces: [top], mode: "stamp" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("emboss.create", { profiles: [box], faces: [{ body: "b9", face: "f1:end" }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "emboss" ? { code: "emboss_outside_face", message: "refused (test)", refs: ["l1,l2,l3,l4"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("emboss.create", { profiles: [box], faces: [top] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "emboss_outside_face" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, takes the direction away with normal, and refuses a step that is not an emboss", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("emboss.create", { profiles: [box], faces: [top], direction: { kind: "originAxis", axis: "z" } }));
    const depth = undoDepth(store);
    okResult(await commands.run("emboss.edit", { feature: made.feature, depth: "4", mode: "engrave", faces: [side] }));
    const step = () => store.getSnapshot().timeline.find((f) => f.id === made.feature);
    expect(store.getSnapshot().timeline.filter((f) => f.type === "emboss")).toHaveLength(1);
    expect(step()).toMatchObject({ depth: mmQ(4), mode: "engrave", faces: [side], profiles: [box], direction: { kind: "originAxis", axis: "z" } });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("emboss.edit", { feature: made.feature, normal: true }));
    expect(step()).not.toHaveProperty("direction");
    expect(await commands.run("emboss.edit", { feature: made.feature, normal: true, direction: { kind: "originAxis", axis: "x" } })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ code: "notAllowed" }] } },
    });
    expect(await commands.run("emboss.edit", { feature: "f99", depth: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // A fixed seed: the same twenty inputs on every run.
    let seed = 4242;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = {
        profiles: pick([[box], [], [box, { sketch: "f3", region: "x" }], [{ sketch: "f1", region: "nope" }]]),
        faces: pick([[top], [side], [top, side], [], [top, top], [{ body: "b9", face: "x" }]]),
        depth: pick(["1", "0", "-3", "abc", "250", "0.5 mm", "1e9", ""]),
        mode: pick(["emboss", "engrave", "stamp"]),
      };
      if (next() < 0.4) params.direction = pick([{ kind: "originAxis", axis: "y" }, { kind: "originAxis", axis: "w" }, { kind: "bogus" }]);
      const answer = await commands.run("emboss.create", params);
      made += answer.ok ? 1 : 0;
      // A refusal always carries its code.
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    // Whatever came out of it is a valid document.
    expect(stepProblems(store.getSnapshot(), "emboss")).toEqual([]);
    expect(store.getSnapshot().timeline.filter((f) => f.type === "emboss")).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Prägung${n}` });
    const command = new EmbossCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is EmbossFeature => f.type === "emboss");

  it("opens empty, cannot confirm until regions and faces are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", profiles: [], faces: [], embossMode: "emboss", direction: null, invalid: { kind: "noProfile" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleProfile(box)).toBe("added");
    expect(command.getState().invalid).toEqual({ kind: "noFaces" });
    expect(command.toggleFace(top)).toBe("added");
    expect(command.getState().invalid).toBeNull();
    command.setMode("engrave");
    command.setText("1.5");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Prägung1", profiles: [box], faces: [top], mode: "engrave", depth: mmQ(1.5) }]);
  });

  it("takes regions of one sketch and faces of one body, and takes one out again with a second click", () => {
    const { command } = make();
    command.begin([box], [top]);
    expect(command.toggleProfile({ sketch: "f3", region: "x" })).toBe("otherSketch");
    expect(command.toggleFace({ body: "b2", face: "f1:end" })).toBe("otherBody");
    expect(command.toggleFace(side)).toBe("added");
    expect(command.toggleFace(top)).toBe("removed");
    expect(command.getState().faces).toEqual([side]);
    expect(command.toggleProfile(box)).toBe("removed");
    expect(command.getState()).toMatchObject({ profiles: [], invalid: { kind: "noProfile" } });
    command.cancel();
  });

  it("sets and clears the direction", async () => {
    const { command, store } = make();
    command.begin([box], [top]);
    command.setDirection({ kind: "originAxis", axis: "z" });
    expect(command.getState().direction).toEqual({ kind: "originAxis", axis: "z" });
    command.setDirection(null);
    await command.confirm();
    expect(steps(store)[0]).not.toHaveProperty("direction");
  });

  it("shows a depth that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin([box], [top]);
    command.setText("0");
    expect(command.getState().error).toMatchObject({ error: "notPositive" });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(steps(store)).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toHaveLength(0);
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    command.begin([box], [top]);
    command.setText("5");
    command.cancel();
    expect(steps(store)).toHaveLength(0);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place; repick clears its faces", async () => {
    const { command, store } = make();
    command.begin([box], [top]);
    command.setText("3");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, profiles: [box], faces: [top], embossMode: "emboss", form: { text: "3" } });
    command.setText("4");
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ depth: mmQ(4) });
    command.edit(id, { repick: true });
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    command.cancel();
  });
});
