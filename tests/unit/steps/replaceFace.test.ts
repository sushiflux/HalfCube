// The replace face step: its register entry, the step as a document value, the document rules, the words of its problems, the commands
// `replaceFace.create` and `replaceFace.edit` and the dialog command. The faces and the target are only references: nothing here works out geometry
// (the engine side is engine/tests/unit/features/replace_face_test.cpp; tests/unit/engine/replace-face-engine.test.ts holds the app's document to it).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyFaceRef, GeomRef, HalfCubeDocument, ReplaceFaceFeature } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { ReplaceFaceCommand } from "../../../app/src/steps/replaceFace/command.ts";
import { replaceFaceFeature, sameTarget, withReplaceFace } from "../../../app/src/steps/replaceFace/feature.ts";
import { failureReserve, failureText, invalidWords, messageReserve } from "../../../app/src/steps/replaceFace/messages.ts";
import { hostOf } from "../../../app/src/steps/replaceFace/start.ts";
import { descriptorOf, glyphOfStep } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));
const top: BodyFaceRef = { body: "b1", face: "f2:end" };
const side: BodyFaceRef = { body: "b1", face: "f2:side:l2" };
const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const yz: GeomRef = { kind: "originPlane", plane: "yz" };
const otherFace: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:side:l4" } };

describe("the register", () => {
  it("is in the menu of the group Ändern, has its commands and its icon, and changes its body in place", () => {
    const d = descriptorOf("replaceFace")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
    const step = replaceFaceFeature({ id: "f9", name: "X", faces: [top], target: xy }, { component: "root" });
    expect(d.glyph).toBe("fnReplaceFace");
    expect(glyphOfStep(step)).toBe("fnReplaceFace");
    expect(d.makesBody(step)).toBe(false);
    expect(d.affectedBodies(step)).toEqual(["b1"]);
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Fläche ersetzen1", faces: [top, side], target: otherFace };

  it("stores the faces and the target, and makes no body", () => {
    expect(replaceFaceFeature(base, { component: "root" })).toEqual({ component: "root", id: "f9", type: "replaceFace", name: "Fläche ersetzen1", faces: [top, side], target: otherFace });
    const doc = faceJoinDocument();
    const added = withReplaceFace(doc, replaceFaceFeature(base, { component: "root" }));
    expect(last(added).id).toBe("f9");
    expect(bodyIds(added)).toEqual(bodyIds(doc));
    expect(stepProblems(added, "replaceFace")).toEqual([]);
    // Replaced in place, not added twice.
    const again = withReplaceFace(added, replaceFaceFeature({ ...base, target: xy }, { component: "root" }));
    expect(again.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(last(again)).toMatchObject({ target: xy });
  });

  it("is refused by the document check for faces of two bodies, no face, a face twice, an axis as the target", () => {
    const doc = faceJoinDocument();
    expect(stepProblems(withReplaceFace(doc, replaceFaceFeature({ ...base, faces: [top, { body: "b2", face: "f2:end" }] }, { component: "root" })), "replaceFace")).not.toEqual([]);
    expect(stepProblems(withReplaceFace(doc, replaceFaceFeature({ ...base, faces: [] }, { component: "root" })), "replaceFace")).not.toEqual([]);
    expect(stepProblems(withReplaceFace(doc, replaceFaceFeature({ ...base, faces: [top, top] }, { component: "root" })), "replaceFace")).not.toEqual([]);
    expect(stepProblems(withReplaceFace(doc, replaceFaceFeature({ ...base, target: { kind: "originAxis", axis: "x" } }, { component: "root" })), "replaceFace")).not.toEqual([]);
  });

  it("tells two targets apart by what they name", () => {
    expect(sameTarget(xy, { kind: "originPlane", plane: "xy" })).toBe(true);
    expect(sameTarget(xy, yz)).toBe(false);
    expect(sameTarget(null, null)).toBe(true);
    expect(sameTarget(xy, null)).toBe(false);
  });
});

describe("the words", () => {
  const de = makeState("de").t;
  const en = makeState("en").t;

  it("say what is wrong without naming an id", () => {
    const misses: Problem = { code: "replace_face_misses", message: "x", refs: ["b1", "f2:end"] };
    for (const t of [de, en]) {
      const text = problemText(t, misses, () => "?");
      expect(text).not.toContain("?");
      expect(text).not.toContain("f2:");
    }
    expect(problemText(de, misses, () => "?")).toContain("ganz überdeckt");
    expect(problemText(en, { code: "replace_face_unsupported", message: "x", refs: ["b1", "f2:side:c1"] }, () => "?")).toBe("Only planar faces can be replaced. Choose planar faces.");
  });

  it("say a refused preview with the code of the kind, and reserve room for every message and failure", () => {
    const doc = faceJoinDocument();
    const notice = failureText(de, { kind: "preview", problem: { code: "replace_face_misses", message: "x", refs: ["b1", "f2:end"] } }, doc, true);
    expect(notice).toMatchObject({ headline: "Vorschau nicht möglich", code: "HC-REPLACE-FACE-REPLACE_FACE_MISSES" });
    expect(failureText(en, { kind: "engine", error: new Error("gone") }, doc, false)).toMatchObject({ code: "HC-REPLACE-FACE-ENGINE" });
    expect(failureReserve(de).map((r) => r.headline)).toContain(de("steps.replaceFace.engineTitle"));
    const reserve = messageReserve(de);
    for (const key of ["facesLost", "facesAmbiguous", "targetLost", "targetAmbiguous", "hint", "facesUnsuitable", "targetUnsuitable", "invalidDocument"] as const) {
      expect(reserve).toContain(de(`steps.replaceFace.${key}`));
    }
    expect(invalidWords(de, { kind: "noFaces" })).toBe(de("steps.replaceFace.invalidNoFaces"));
    expect(invalidWords(de, { kind: "noTarget" })).toBe(de("steps.replaceFace.invalidNoTarget"));
    expect(invalidWords(de, null)).toBeNull();
  });
});

describe("the commands", () => {
  it("create a replace as one undo step, without a body of its own", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const bodies = bodyIds(store.getSnapshot());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("replaceFace.create", { faces: [top], target: otherFace }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "replaceFace", faces: [top], target: otherFace, name: "Fläche ersetzen1" });
    expect(r.body).toBe("b1");
    expect(bodyIds(store.getSnapshot())).toEqual(bodies);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("refuse values and references that cannot be a replace, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("replaceFace.create", { faces: [top] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("replaceFace.create", { faces: [], target: xy })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("replaceFace.create", { faces: [top, top], target: xy })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("replaceFace.create", { faces: [top, { body: "b2", face: "f1:end" }], target: xy })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } },
    });
    expect(await commands.run("replaceFace.create", { faces: [{ body: "b9", face: "f1:end" }], target: xy })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("replaceFace.create", { faces: [top], target: { kind: "originAxis", axis: "x" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "replaceFace" ? { code: "replace_face_misses", message: "refused (test)", refs: ["b1", "f2:end"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("replaceFace.create", { faces: [top], target: yz })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "replace_face_misses" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step; refuse a step that is not a replace", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("replaceFace.create", { faces: [top], target: otherFace }));
    const depth = undoDepth(store);
    okResult(await commands.run("replaceFace.edit", { feature: made.feature, target: xy, faces: [side] }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "replaceFace")).toHaveLength(1);
    expect(doc.timeline.find((f) => f.id === made.feature)).toMatchObject({ target: xy, faces: [side] });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("replaceFace.edit", { feature: "f99", target: xy })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // A fixed seed: the same twenty inputs on every run.
    let seed = 815;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const faces = pick([[top], [side], [top, side], [], [top, { body: "b2", face: "f1:end" }], [{ body: "b9", face: "x" }], [top, top]]);
      const target = pick<unknown>([xy, yz, otherFace, { kind: "originAxis", axis: "x" }, { kind: "bodyFace" }, "xy", null, { kind: "construction", step: "f99" }]);
      const params: Record<string, unknown> = { faces };
      if (target !== null) params.target = target;
      const answer = await commands.run("replaceFace.create", params);
      made += answer.ok ? 1 : 0;
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    expect(store.getSnapshot().timeline.filter((f) => f.type === "replaceFace")).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Fläche ersetzen${n}` });
    const command = new ReplaceFaceCommand(host, {});
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is ReplaceFaceFeature => f.type === "replaceFace");

  it("opens empty aimed at the faces, then at the target, cannot confirm until both are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", faces: [], target: null, aim: "faces", invalid: { kind: "noFaces" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleFace(top)).toBe("added");
    expect(command.getState().invalid).toEqual({ kind: "noTarget" });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    command.setAim("target");
    command.setTarget(otherFace);
    expect(command.getState().invalid).toBeNull();
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Fläche ersetzen1", faces: [top], target: otherFace }]);
  });

  it("starts aimed at the target with faces chosen beforehand, and takes faces of one body only", () => {
    const { command } = make();
    command.begin([top]);
    expect(command.getState().aim).toBe("target");
    command.setAim("faces");
    expect(command.toggleFace({ body: "b2", face: "f1:end" })).toBe("otherBody");
    expect(command.toggleFace(side)).toBe("added");
    expect(command.toggleFace(top)).toBe("removed");
    expect(command.getState().faces).toEqual([side]);
    // A target chosen while no face is chosen sends the next click to the faces.
    command.setFaces([]);
    command.setAim("target");
    command.setTarget(xy);
    expect(command.getState()).toMatchObject({ aim: "faces", target: xy, invalid: { kind: "noFaces" } });
    command.setTarget(null);
    expect(command.getState()).toMatchObject({ aim: "target", target: null });
    command.cancel();
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    const before = store.getSnapshot();
    command.begin([top]);
    command.setTarget(xy);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place; repick clears its faces", async () => {
    const { command, store } = make();
    command.begin([top]);
    command.setTarget(otherFace);
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, faces: [top], target: otherFace, aim: "faces" });
    command.setTarget(xy);
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ target: xy });
    command.edit(id, { repick: true });
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    command.cancel();
  });

  it("keeps the failure of a refused preview and clears it when the choice changes", async () => {
    const { model, store } = setup({
      stepProblem: (s) => (s.type === "replaceFace" && (s as ReplaceFaceFeature).target.kind === "originPlane" ? { code: "replace_face_misses", message: "x", refs: ["b1", "f2:end"] } : null),
    });
    store.commit(faceJoinDocument());
    const command = new ReplaceFaceCommand(hostOf(model, { step: (n) => `F${n}` }), {});
    command.begin([top]);
    command.setTarget(yz);
    await new Promise((r) => setTimeout(r, 0));
    await command.confirm();
    expect(command.getState().failure).toMatchObject({ problem: { code: "replace_face_misses" } });
    expect(steps(store)).toHaveLength(0);
    // The failure stays until the preview of the new choice has answered.
    command.setTarget(otherFace);
    await new Promise((r) => setTimeout(r, 0));
    expect(command.getState().failure).toBeNull();
    await command.confirm();
    expect(steps(store)).toMatchObject([{ target: otherFace }]);
  });
});
