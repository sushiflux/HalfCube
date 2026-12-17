// The offset face step: its register entry, the distance form, the step as a document value, the document rules, the commands
// `offsetFace.create` and `offsetFace.edit` and the dialog command. The faces are only references: nothing here works out geometry (the engine side
// is engine/tests/unit/features/offset_face_test.cpp; tests/unit/engine/offset-face-engine.test.ts holds the app's document to it).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyFaceRef, HalfCubeDocument, OffsetFaceFeature } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { OffsetFaceCommand } from "../../../app/src/steps/offsetFace/command.ts";
import { offsetFaceFeature, withOffsetFace } from "../../../app/src/steps/offsetFace/feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/offsetFace/form.ts";
import { failureReserve, failureText, invalidWords, messageReserve } from "../../../app/src/steps/offsetFace/messages.ts";
import { glyphOfTool } from "../../../app/src/steps/offsetFace/spec.ts";
import { hostOf } from "../../../app/src/steps/offsetFace/start.ts";
import { descriptorOf, glyphOfStep } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
const top: BodyFaceRef = { body: "b1", face: "f2:end" };
const side: BodyFaceRef = { body: "b1", face: "f2:side:l2" };

describe("the register", () => {
  it("is in the menu of the group Ändern, has its commands, and shows the icon of the command that made the step", () => {
    const d = descriptorOf("offsetFace")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
    const step = offsetFaceFeature({ id: "f9", name: "X", faces: [top], distance: mmQ(2), tool: "offsetFace" }, { component: "root" });
    expect(d.glyph).toBe("fnOffsetFace");
    expect(glyphOfStep(step)).toBe("fnOffsetFace");
    expect(glyphOfStep({ ...step, tool: "pressPull" })).toBe("fnPushPull");
    expect(glyphOfTool("pressPull")).toBe("fnPushPull");
    // The step changes its body in place: it makes none and works on b1.
    expect(d.makesBody(step)).toBe(false);
    expect(d.affectedBodies(step)).toEqual(["b1"]);
  });
});

describe("the form", () => {
  it("starts at 10 mm", () => {
    expect(readForm(defaultForm(ctx), ctx)).toEqual({ ok: true, distance: mmQ(10) });
  });

  it("takes either sign, and names why the distance does not read: not a number, 0", () => {
    const form = defaultForm(ctx);
    expect(readForm({ ...form, text: "-2.5" }, ctx)).toEqual({ ok: true, distance: mmQ(-2.5) });
    expect(readForm({ ...form, text: "abc" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notANumber" } } });
    expect(readForm({ ...form, text: "0" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "zero" } } });
    expect(readForm({ ...form, text: "" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse" } });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const step = offsetFaceFeature({ id: "f9", name: "X", faces: [top], distance: mmQ(-38.1), tool: "offsetFace" }, { component: "root" });
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(step, inch);
    expect(form.text).toBe("-1.5");
    expect(readForm(form, inch)).toEqual({ ok: true, distance: mmQ(-38.1) });
    expect(readForm({ ...form, text: "1" }, inch)).toEqual({ ok: true, distance: mmQ(25.4) });
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Fläche versetzen1", faces: [top, side], distance: mmQ(-3), tool: "offsetFace" as const };

  it("stores the faces, the distance and the tool, and makes no body", () => {
    expect(offsetFaceFeature(base, { component: "root" })).toEqual({ component: "root", id: "f9", type: "offsetFace", name: "Fläche versetzen1", faces: [top, side], distance: mmQ(-3), tool: "offsetFace" });
    const doc = faceJoinDocument();
    const added = withOffsetFace(doc, offsetFaceFeature(base, { component: "root" }));
    expect(last(added).id).toBe("f9");
    expect(bodyIds(added)).toEqual(bodyIds(doc));
    expect(stepProblems(added, "offsetFace")).toEqual([]);
    // Replaced in place, not added twice.
    const again = withOffsetFace(added, offsetFaceFeature({ ...base, distance: mmQ(4) }, { component: "root" }));
    expect(again.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(last(again)).toMatchObject({ distance: mmQ(4) });
  });

  it("is refused by the document check for faces of two bodies, no face, a face twice and a distance in degrees", () => {
    const doc = faceJoinDocument();
    expect(stepProblems(withOffsetFace(doc, offsetFaceFeature({ ...base, faces: [top, { body: "b2", face: "f2:end" }] }, { component: "root" })), "offsetFace")).not.toEqual([]);
    expect(stepProblems(withOffsetFace(doc, offsetFaceFeature({ ...base, faces: [] }, { component: "root" })), "offsetFace")).not.toEqual([]);
    expect(stepProblems(withOffsetFace(doc, offsetFaceFeature({ ...base, faces: [top, top] }, { component: "root" })), "offsetFace")).not.toEqual([]);
    expect(stepProblems(withOffsetFace(doc, offsetFaceFeature({ ...base, distance: { value: 3, unit: "deg" } as never }, { component: "root" })), "offsetFace")).not.toEqual([]);
  });
});

describe("the words", () => {
  const de = makeState("de").t;
  const en = makeState("en").t;

  it("name the largest distance of a refusal rounded down in the document unit, and never an id", () => {
    const problem: Problem = { code: "offset_face_through", message: "x", refs: ["b1", "f2:end"], values: { distance: -12, allowed: 9.99 } };
    expect(problemText(de, problem, () => "?", { settings: { lengthUnit: "mm" }, decimalComma: true })).toBe(
      "Bei diesem Abstand liefe eine Fläche bis an eine andere Stelle des Körpers oder durch sie hindurch. Möglich sind höchstens 9,99 mm.",
    );
    expect(problemText(en, problem, () => "?", { settings: { lengthUnit: "mm" } })).toBe("At this distance a face would reach another part of the body or pass through it. At most 9.99 mm is possible.");
    const tangent = problemText(de, { code: "offset_face_tangent", message: "x", refs: ["b1", "f2:side:l1"] }, () => "?");
    expect(tangent).not.toContain("f2:");
    expect(tangent).toContain("Wähle die Nachbarfläche mit");
    const failed = problemText(en, { code: "offset_face_failed", message: "x", refs: ["b1"], values: { distance: 0 } }, () => "?", { settings: { lengthUnit: "mm" } });
    expect(failed).toBe("The faces cannot be moved by 0 mm. Choose another distance.");
  });

  it("say a refused preview with the code of the kind, and reserve room for every message and failure", () => {
    const doc = faceJoinDocument();
    const notice = failureText(de, { kind: "preview", problem: { code: "offset_face_through", message: "x", refs: ["b1"], values: { distance: -12, allowed: 9.99 } } }, doc, true);
    expect(notice).toMatchObject({ headline: "Vorschau nicht möglich", code: "HC-OFFSET-FACE-OFFSET_FACE_THROUGH" });
    expect(notice.reason).toContain("höchstens 9,99 mm");
    expect(failureText(en, { kind: "engine", error: new Error("gone") }, doc, false)).toMatchObject({ code: "HC-OFFSET-FACE-ENGINE" });
    expect(failureReserve(de).map((r) => r.headline)).toContain(de("steps.offsetFace.engineTitle"));
    const reserve = messageReserve(de, true);
    for (const key of ["facesLost", "facesAmbiguous", "distanceTip", "errorZero", "facesUnsuitable", "invalidDocument"] as const) expect(reserve).toContain(de(`steps.offsetFace.${key}`));
    expect(invalidWords(de, { kind: "noFaces" })).toBe(de("steps.offsetFace.invalidNoFaces"));
    expect(invalidWords(de, null)).toBeNull();
  });
});

describe("the commands", () => {
  it("create an offset of 10 mm out of the material as one undo step, without a body of its own", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const bodies = bodyIds(store.getSnapshot());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("offsetFace.create", { faces: [top] }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "offsetFace", faces: [top], distance: mmQ(10), tool: "offsetFace", name: "Fläche versetzen1" });
    expect(r.body).toBe("b1");
    expect(bodyIds(store.getSnapshot())).toEqual(bodies);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the distance (either sign) and the tool as given", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("offsetFace.create", { faces: [top, side], distance: "-3" }));
    expect(last(store.getSnapshot())).toMatchObject({ faces: [top, side], distance: mmQ(-3), tool: "offsetFace" });
    okResult(await commands.run("offsetFace.create", { faces: [top], distance: "1.5", tool: "pressPull" }));
    expect(last(store.getSnapshot())).toMatchObject({ distance: mmQ(1.5), tool: "pressPull" });
  });

  it("refuse values and references that cannot be an offset, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("offsetFace.create", { faces: [top], distance: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "zero" }] } } });
    expect(await commands.run("offsetFace.create", { faces: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("offsetFace.create", { faces: [top, top] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("offsetFace.create", { faces: [top, { body: "b2", face: "f1:end" }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } } });
    expect(await commands.run("offsetFace.create", { faces: [{ body: "b9", face: "f1:end" }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("offsetFace.create", { faces: [top], tool: "hammer" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "offsetFace" ? { code: "offset_face_through", message: "refused (test)", refs: ["b1"], values: { distance: -50, allowed: 9.99 } } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("offsetFace.create", { faces: [top], distance: "-50" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "offset_face_through" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step and keeps the tool; refuse a step that is not an offset", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("offsetFace.create", { faces: [top], tool: "pressPull" }));
    const depth = undoDepth(store);
    okResult(await commands.run("offsetFace.edit", { feature: made.feature, distance: "-4", faces: [side] }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "offsetFace")).toHaveLength(1);
    expect(doc.timeline.find((f) => f.id === made.feature)).toMatchObject({ distance: mmQ(-4), faces: [side], tool: "pressPull" });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("offsetFace.edit", { feature: "f99", distance: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // A fixed seed: the same twenty inputs on every run.
    let seed = 4711;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const faces = pick([[top], [side], [top, side], [], [top, { body: "b2", face: "f1:end" }], [{ body: "b9", face: "x" }], [top, top]]);
      const distance = pick(["1", "0", "-3", "abc", "250", "0.5 mm", "1e9", "", "-0", "2 deg"]);
      const params: Record<string, unknown> = { faces, distance };
      if (next() < 0.3) params.tool = pick(["offsetFace", "pressPull", "other"]);
      const answer = await commands.run("offsetFace.create", params);
      made += answer.ok ? 1 : 0;
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    expect(stepProblems(store.getSnapshot(), "offsetFace")).toEqual([]);
    expect(store.getSnapshot().timeline.filter((f) => f.type === "offsetFace")).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Fläche versetzen${n}` });
    const command = new OffsetFaceCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is OffsetFaceFeature => f.type === "offsetFace");

  it("opens empty with 10 mm, cannot confirm until faces are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", faces: [], tool: "offsetFace", form: { text: "10" }, invalid: { kind: "noFaces" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleFace(top)).toBe("added");
    expect(command.getState().invalid).toBeNull();
    command.setText("-6");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Fläche versetzen1", faces: [top], distance: mmQ(-6), tool: "offsetFace" }]);
  });

  it("takes faces of one body only, and takes a face out again with a second click", () => {
    const { command } = make();
    command.begin([top]);
    expect(command.toggleFace({ body: "b2", face: "f1:end" })).toBe("otherBody");
    expect(command.toggleFace(side)).toBe("added");
    expect(command.getState().faces).toHaveLength(2);
    expect(command.toggleFace(top)).toBe("removed");
    expect(command.getState().faces).toEqual([side]);
    command.setFaces([]);
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    command.cancel();
  });

  it("a 0 typed by hand makes no step and the field says why; a text that is no number neither", async () => {
    const { command, store } = make();
    command.begin([top]);
    command.setText("0");
    expect(command.getState().error).toMatchObject({ kind: "parse", parse: { error: "zero" } });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(steps(store)).toHaveLength(0);
    command.setText("abc");
    expect(command.getState().error).toMatchObject({ kind: "parse", parse: { error: "notANumber" } });
    command.setText("2");
    expect(command.getState().error).toBeNull();
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toHaveLength(0);
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    const before = store.getSnapshot();
    command.begin([top]);
    command.setText("5");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and its tool and changes it in place; repick clears its faces", async () => {
    const { command, store } = make();
    command.begin([top]);
    command.setText("3");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, faces: [top], tool: "offsetFace", form: { text: "3" } });
    command.setText("-4");
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ distance: mmQ(-4) });
    command.edit(id, { repick: true });
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    command.cancel();
  });

  it("keeps the failure of a refused preview and clears it when the values change", async () => {
    const { model, store } = setup({ stepProblem: (s) => (s.type === "offsetFace" && (s as OffsetFaceFeature).distance.value < -9 ? { code: "offset_face_through", message: "x", refs: ["b1"], values: { distance: -12, allowed: 9.99 } } : null) });
    store.commit(faceJoinDocument());
    const command = new OffsetFaceCommand(hostOf(model, { step: (n) => `F${n}` }), { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.begin([top]);
    command.setText("-12");
    await new Promise((r) => setTimeout(r, 0));
    await command.confirm();
    expect(command.getState().failure).toMatchObject({ problem: { code: "offset_face_through" } });
    expect(steps(store)).toHaveLength(0);
    command.setText("-5");
    await command.confirm();
    expect(steps(store)).toMatchObject([{ distance: mmQ(-5) }]);
  });
});
