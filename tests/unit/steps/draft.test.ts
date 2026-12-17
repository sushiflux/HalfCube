// The draft step: its register entry, the angle form, the step as a document value, the document rules, the commands `draft.create`
// and `draft.edit` and the dialog command. The faces, the neutral plane and the pull direction are only references: nothing here works out
// geometry (the engine's side is engine/tests/unit/features/draft_test.cpp; the contract rows against the real engine are in
// tests/unit/engine/kind-rules-contract.test.ts).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyFaceRef, DraftFeature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { DraftCommand, type CommittedStep } from "../../../app/src/steps/draft/command.ts";
import { draftFeature, withDraft } from "../../../app/src/steps/draft/feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/draft/form.ts";
import { DEFAULT_DRAFT_ANGLE, DRAFT_ANGLE_LIMIT_DEG } from "../../../app/src/steps/draft/spec.ts";
import { defaultDraft, draftOf, hostOf } from "../../../app/src/steps/draft/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const deg = (value: number) => ({ value, unit: "deg" as const });
const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const xz: GeomRef = { kind: "originPlane", plane: "xz" };
const zAxis: GeomRef = { kind: "originAxis", axis: "z" };
const side: BodyFaceRef = { body: "b1", face: "f2:side:l1" };
const side2: BodyFaceRef = { body: "b1", face: "f2:side:l2" };

/** The box of the samples: b1 (extrusion f2) and b2 (box f10). */
const twoBodies = (): HalfCubeDocument => KIND_SAMPLES.box();
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const drafts = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is DraftFeature => f.type === "draft");
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

const step = (patch: Partial<Parameters<typeof draftFeature>[0]> = {}, rest: Partial<DraftFeature> = {}) =>
  draftFeature({ id: "f11", name: "Formschräge1", faces: [side], neutral: xy, pull: null, angle: deg(3), angle2: null, flip: false, ...patch }, { component: "root", ...rest });

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("draft")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts at the start angle on both fields, and reads the second one only with both sides", () => {
    expect(readForm(defaultForm(ctx), false, ctx)).toEqual({ ok: true, angle: deg(DEFAULT_DRAFT_ANGLE), angle2: null });
    expect(readForm(defaultForm(ctx), true, ctx)).toEqual({ ok: true, angle: deg(DEFAULT_DRAFT_ANGLE), angle2: deg(DEFAULT_DRAFT_ANGLE) });
  });

  it("names why the first angle does not read: not a number, 0, outside the open range from -90 to 90 degrees", () => {
    const form = defaultForm(ctx);
    const read = (text: string, two = false) => readForm({ ...form, texts: { ...form.texts, angle: text } }, two, ctx);
    expect(read("abc")).toMatchObject({ ok: false, errors: [{ key: "angle", parse: { error: "notANumber" } }] });
    expect(read("")).toMatchObject({ ok: false, errors: [{ key: "angle", parse: { error: "empty" } }] });
    expect(read("0")).toMatchObject({ ok: false, errors: [{ key: "angle", parse: { error: "zero" } }] });
    expect(read("90")).toEqual({ ok: false, errors: [{ key: "angle", parse: null, range: true }] });
    expect(read("-90")).toEqual({ ok: false, errors: [{ key: "angle", parse: null, range: true }] });
    expect(read("120")).toEqual({ ok: false, errors: [{ key: "angle", parse: null, range: true }] });
    expect(read("89.99")).toEqual({ ok: true, angle: deg(89.99), angle2: null });
    // A draft may lean either way: a negative angle is fine.
    expect(read("-5")).toEqual({ ok: true, angle: deg(-5), angle2: null });
  });

  it("lets the second angle be 0 (that side stays as it is) but holds it to the same range, and only while both sides are on", () => {
    const form = defaultForm(ctx);
    const read = (text: string, two: boolean) => readForm({ ...form, texts: { ...form.texts, angle2: text } }, two, ctx);
    expect(read("0", true)).toEqual({ ok: true, angle: deg(DEFAULT_DRAFT_ANGLE), angle2: deg(0) });
    expect(read("90", true)).toEqual({ ok: false, errors: [{ key: "angle2", parse: null, range: true }] });
    expect(read("abc", true)).toMatchObject({ ok: false, errors: [{ key: "angle2" }] });
    // One-sided: the second field is not read at all.
    expect(read("abc", false)).toEqual({ ok: true, angle: deg(DEFAULT_DRAFT_ANGLE), angle2: null });
  });

  it("names every field that does not read", () => {
    const form = defaultForm(ctx);
    const bad = readForm({ ...form, texts: { angle: "0", angle2: "100" } }, true, ctx);
    expect(bad.ok ? [] : bad.errors.map((e) => e.key)).toEqual(["angle", "angle2"]);
  });

  it("reads a formula and keeps its text", () => {
    const form = defaultForm(ctx);
    expect(readForm({ ...form, texts: { ...form.texts, angle: "2 + 1.5" } }, false, ctx)).toEqual({ ok: true, angle: { value: 3.5, unit: "deg", expression: "2 + 1.5" }, angle2: null });
  });

  it("uses a decimal comma where the language does", () => {
    const comma = { settings: ctx.settings, decimalComma: true };
    const form = defaultForm(comma);
    expect(readForm({ ...form, texts: { ...form.texts, angle: "1,5" } }, false, comma)).toEqual({ ok: true, angle: deg(1.5), angle2: null });
    expect(formOfFeature(step({ angle: deg(2.5) }), comma).texts.angle).toBe("2,5");
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const form = formOfFeature(step({ angle: deg(1 / 3) }), ctx);
    // The field shows the document's decimals; the step keeps the exact value as long as the text is the program's own.
    expect(form.texts.angle).not.toBe(String(1 / 3));
    expect(readForm(form, false, ctx)).toEqual({ ok: true, angle: deg(1 / 3), angle2: null });
    expect(readForm({ ...form, texts: { ...form.texts, angle: form.texts.angle + "0" } }, false, ctx)).toMatchObject({ ok: true, angle: { value: expect.not.closeTo(1 / 3, 12) } });
  });

  it("shows a one-sided step's second field at its angle, and a two-sided step's own", () => {
    expect(formOfFeature(step({ angle: deg(4) }), ctx).texts).toEqual({ angle: "4", angle2: "4" });
    expect(formOfFeature(step({ angle: deg(4), angle2: deg(0) }), ctx).texts).toEqual({ angle: "4", angle2: "0" });
  });
});

describe("the step as a document value", () => {
  it("stores the faces, the neutral plane, the angle; a pull direction that follows the neutral plane is stored as the plane itself", () => {
    expect(step()).toMatchObject({ type: "draft", faces: [side], neutral: xy, pull: xy, angle: deg(3), component: "root" });
    expect(step().twoSided).toBeUndefined();
    expect(step().flip).toBeUndefined();
    expect(step({ pull: zAxis })).toMatchObject({ pull: zAxis, neutral: xy });
  });

  it("stores both sides with the second angle, a flip only when set, and a formula with its text", () => {
    expect(step({ angle2: deg(0), flip: true })).toMatchObject({ twoSided: { angle2: deg(0) }, flip: true });
    expect(step({ angle: { value: 3.5, unit: "deg", expression: "2 + 1.5" } }).angle).toEqual({ value: 3.5, unit: "deg", expression: "2 + 1.5" });
  });

  it("is added at the end of the timeline and replaced in place, and makes no body", () => {
    const doc = twoBodies();
    const added = withDraft(doc, step());
    expect(last(added).id).toBe("f11");
    expect(bodyIds(added)).toEqual(bodyIds(doc));
    expect(stepProblems(added, "draft")).toEqual([]);
    const edited = withDraft(added, step({ angle: deg(5) }));
    expect(drafts(edited)).toHaveLength(1);
    expect(drafts(edited)[0]!.angle).toEqual(deg(5));
  });

  it("keeps what the dialog does not carry when it is an edit", () => {
    expect(step({}, { component: "c7", suppressed: true })).toMatchObject({ component: "c7", suppressed: true });
  });

  it("is turned back into the dialog's values: a pull direction equal to the neutral plane is none", () => {
    expect(draftOf(step())).toEqual({ faces: [side], neutral: xy, pull: null, angle: deg(3), angle2: null, flip: false });
    expect(draftOf(step({ pull: zAxis, angle2: deg(2), flip: true }))).toEqual({ faces: [side], neutral: xy, pull: zAxis, angle: deg(3), angle2: deg(2), flip: true });
  });

  it("is refused by the document check for no face, an angle of 0 or beyond the range, a second angle beyond the range, a wrong reference kind", () => {
    const doc = twoBodies();
    const check = (change: Partial<DraftFeature>) => stepProblems(withDraft(doc, { ...step(), ...change }), "draft").join(" ");
    expect(check({ faces: [] })).not.toBe("");
    expect(check({ angle: deg(0) })).toContain("tilts nothing");
    expect(check({ angle: deg(DRAFT_ANGLE_LIMIT_DEG) })).toContain("less than 90");
    expect(check({ angle: deg(-95) })).toContain("less than 90");
    expect(check({ twoSided: { angle2: deg(100) } })).toContain("twoSided.angle2");
    // The second angle may be 0.
    expect(check({ twoSided: { angle2: deg(0) } })).toBe("");
    expect(check({ neutral: zAxis })).not.toBe("");
    expect(check({ pull: { kind: "originPoint" } })).not.toBe("");
    expect(check({})).toBe("");
  });
});

describe("the commands", () => {
  it("create a draft of the start angle against the neutral plane's normal as one undo step, which makes no body", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("draft.create", { faces: [side, side2], neutral: xy }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "draft", faces: [side, side2], neutral: xy, pull: xy, angle: deg(DEFAULT_DRAFT_ANGLE), name: "Formschräge1", component: "root" });
    expect(r.body).toBe("b1");
    expect(bodyIds(store.getSnapshot())).toEqual(["b1", "b2"]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the pull direction, the angles and the flip as given", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    okResult(await commands.run("draft.create", { faces: [side], neutral: xy, pull: zAxis, angle: "5 deg", angle2: { value: 0, unit: "deg" }, flip: true }));
    expect(last(store.getSnapshot())).toMatchObject({ pull: zAxis, angle: deg(5), twoSided: { angle2: deg(0) }, flip: true });
    // A plane as the pull direction, another from the neutral plane.
    okResult(await commands.run("draft.create", { faces: [side], neutral: xy, pull: xz, angle: "-2 deg" }));
    expect(last(store.getSnapshot())).toMatchObject({ pull: xz, neutral: xy, angle: deg(-2), name: "Formschräge2" });
  });

  it("refuse values and references that cannot be a draft, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("draft.create", { faces: [side], neutral: xy, ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ angle: "0 deg" }, "zero");
    await issue({ angle: "90 deg" }, "angleRange");
    await issue({ angle: "-120 deg" }, "angleRange");
    await issue({ angle2: "90 deg" }, "angleRange");
    await issue({ pull: zAxis, followNeutral: true }, "notAllowed");
    await issue({ angle2: "3 deg", oneSided: true }, "notAllowed");
    expect(await commands.run("draft.create", { faces: [], neutral: xy })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("draft.create", { faces: [side, side] , neutral: xy })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("draft.create", { faces: [side, { body: "b2", face: "f10:end" }], neutral: xy })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } } });
    expect(await commands.run("draft.create", { faces: [{ body: "b9", face: "f2:end" }], neutral: xy })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("draft.create", { faces: [side] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("draft.create", { faces: [side], neutral: zAxis })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("draft.create", { faces: [side], neutral: xy, pull: { kind: "originPoint" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("are not available without a body", async () => {
    const { commands } = setup();
    expect(await commands.run("draft.create", { faces: [side], neutral: xy })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "draft" ? { code: "draft_failed", message: "refused (test)", refs: ["f2:side:l1"] } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("draft.create", { faces: [side], neutral: xy, angle: "80 deg" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "draft_failed" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and say what is wrong with a step that is none", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const made = okResult<{ feature: string }>(await commands.run("draft.create", { faces: [side], neutral: xy, pull: zAxis }));
    const depth = undoDepth(store);
    okResult(await commands.run("draft.edit", { feature: made.feature, angle: "7 deg", angle2: "4 deg" }));
    let doc = store.getSnapshot();
    expect(drafts(doc)).toHaveLength(1);
    // What was not named stays: the faces, the neutral plane and the pull direction.
    expect(drafts(doc)[0]).toMatchObject({ id: made.feature, faces: [side], neutral: xy, pull: zAxis, angle: deg(7), twoSided: { angle2: deg(4) } });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("draft.edit", { feature: made.feature, oneSided: true, followNeutral: true, faces: [side2], neutral: xz }));
    doc = store.getSnapshot();
    expect(drafts(doc)[0]).toMatchObject({ faces: [side2], neutral: xz, pull: xz, angle: deg(7) });
    expect(drafts(doc)[0]!.twoSided).toBeUndefined();
    expect(await commands.run("draft.edit", { feature: "f99", angle: "2 deg" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("draft.edit", { feature: made.feature, angle: "0 deg" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(drafts(store.getSnapshot())[0]).toMatchObject({ angle: deg(7) });
  });

  it("edit keeps a formula that the command does not change", async () => {
    const { commands, store } = setup();
    store.commit(withDraft(twoBodies(), step({ angle: { value: 4, unit: "deg", expression: "2 * 2" } })));
    okResult(await commands.run("draft.edit", { feature: "f11", flip: true }));
    expect(drafts(store.getSnapshot())[0]).toMatchObject({ flip: true, angle: { value: 4, expression: "2 * 2" } });
    okResult(await commands.run("draft.edit", { feature: "f11", angle: "4 deg" }));
    // An angle named by the command is a plain number: the formula is gone.
    expect(drafts(store.getSnapshot())[0]!.angle).toEqual(deg(4));
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    // A fixed seed: the same twenty inputs on every run.
    let seed = 13579;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = {
        faces: pick([[side], [side, side2], [], [{ body: "b9", face: "x" }], [side, side]]),
        neutral: pick([xy, xz, zAxis, { kind: "bogus" }]),
      };
      if (next() < 0.7) params.angle = pick(["3 deg", "-3 deg", "0 deg", "90 deg", "-90 deg", "89 deg", "120 deg", "x", 5]);
      if (next() < 0.4) params.angle2 = pick(["0 deg", "3 deg", "95 deg", "y"]);
      if (next() < 0.3) params.pull = pick([zAxis, xy, { kind: "originPoint" }, { kind: "bogus" }]);
      if (next() < 0.2) params.flip = pick([true, false, "yes"]);
      const answer = await commands.run("draft.create", params);
      made += answer.ok ? 1 : 0;
      // A refusal always carries its code.
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    // Whatever came out of it is a valid document.
    expect(stepProblems(store.getSnapshot(), "draft")).toEqual([]);
    expect(drafts(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make(onCommitted?: (step: CommittedStep) => void) {
    const { model, store, engine } = setup();
    store.commit(twoBodies());
    const host = hostOf(model, { step: (n) => `Formschräge${n}` });
    const command = new DraftCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings, ...(onCommitted ? { onCommitted } : {}) });
    return { command, store, engine };
  }

  it("opens empty aimed at the faces, cannot confirm until faces and a neutral plane are chosen, and commits once", async () => {
    const done: CommittedStep[] = [];
    const { command, store } = make((s) => done.push(s));
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", faces: [], neutral: null, pull: null, twoSided: false, flip: false, target: "faces", invalid: { kind: "noFaces" } });
    await command.confirm();
    expect(drafts(store.getSnapshot())).toHaveLength(0);
    expect(command.toggleFace(side)).toBe("added");
    expect(command.getState().invalid).toMatchObject({ kind: "noNeutral" });
    await command.confirm();
    expect(drafts(store.getSnapshot())).toHaveLength(0);
    command.setNeutral(xy);
    expect(command.getState().invalid).toBeNull();
    command.setText("angle", "5");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(drafts(store.getSnapshot())).toMatchObject([{ name: "Formschräge1", faces: [side], neutral: xy, pull: xy, angle: deg(5) }]);
    expect(done).toMatchObject([{ bodyId: "b1", mode: "create" }]);
  });

  it("starts with the faces that were selected and aims the next click at the neutral plane, which then keeps the aim on the faces", () => {
    const { command } = make();
    command.begin([side]);
    expect(command.getState()).toMatchObject({ faces: [side], target: "neutral", invalid: { kind: "noNeutral" } });
    command.setNeutral(xy);
    expect(command.getState().target).toBe("neutral");
    command.cancel();
    // With nothing chosen the neutral plane picked first sends the next click to the faces.
    command.begin();
    command.setTarget("neutral");
    command.setNeutral(xz);
    expect(command.getState()).toMatchObject({ neutral: xz, target: "faces" });
    command.cancel();
  });

  it("takes a face out again with a second click, refuses a face of another body, and sends a preview", () => {
    const { command, engine } = make();
    command.begin([side]);
    command.setNeutral(xy);
    expect(command.toggleFace(side2)).toBe("added");
    expect(command.getState().faces).toEqual([side, side2]);
    expect(command.toggleFace({ body: "b2", face: "f10:end" })).toBe("otherBody");
    expect(command.getState().faces).toEqual([side, side2]);
    expect(command.toggleFace(side)).toBe("removed");
    expect(command.getState().faces).toEqual([side2]);
    command.setFaces([]);
    expect(command.getState()).toMatchObject({ faces: [], invalid: { kind: "noFaces" } });
    expect(engine.sent).toContain("model.sync");
    command.cancel();
  });

  it("puts the pull direction back to the neutral plane's normal with null or with the plane itself", () => {
    const { command } = make();
    command.begin([side], xy);
    command.setPull(zAxis);
    expect(command.getState().pull).toEqual(zAxis);
    command.setPull(null);
    expect(command.getState().pull).toBeNull();
    command.setPull(xy);
    expect(command.getState().pull).toBeNull();
    command.cancel();
  });

  it("goes to both sides: the second field starts at the first angle unless it was typed, and the step stores both", async () => {
    const { command, store } = make();
    command.begin([side], xy);
    command.setText("angle", "4");
    command.setTwoSided(true);
    expect(command.getState()).toMatchObject({ twoSided: true, form: { texts: { angle: "4", angle2: "4" } } });
    command.setText("angle2", "2");
    command.setTwoSided(false);
    command.setTwoSided(true);
    // The second field was typed: it keeps its text.
    expect(command.getState().form.texts.angle2).toBe("2");
    await command.confirm();
    expect(drafts(store.getSnapshot())[0]).toMatchObject({ angle: deg(4), twoSided: { angle2: deg(2) } });
  });

  it("takes the flip and a formula", async () => {
    const { command, store } = make();
    command.begin([side], xy);
    command.setFlip(true);
    command.setText("angle", "1 + 1.5");
    expect(command.getState().errors).toEqual([]);
    await command.confirm();
    expect(drafts(store.getSnapshot())[0]).toMatchObject({ flip: true, angle: { value: 2.5, unit: "deg", expression: "1 + 1.5" } });
  });

  it("shows an angle that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin([side], xy);
    command.setText("angle", "0");
    expect(command.getState().errors).toMatchObject([{ key: "angle", parse: { error: "zero" } }]);
    expect(command.getState().touched).toBe(true);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(drafts(store.getSnapshot())).toHaveLength(0);
    command.setText("angle", "91");
    expect(command.getState().errors).toEqual([{ key: "angle", parse: null, range: true }]);
    command.setText("angle", "abc");
    expect(command.getState().errors).toMatchObject([{ key: "angle", parse: { error: "notANumber" } }]);
    command.setText("angle", "2");
    expect(command.getState().errors).toEqual([]);
    // The second field is not read while the draft is one-sided.
    command.setText("angle2", "abc");
    expect(command.getState().errors).toEqual([]);
    command.setTwoSided(true);
    expect(command.getState().errors).toMatchObject([{ key: "angle2" }]);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(drafts(store.getSnapshot())).toHaveLength(0);
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    command.begin([side], xy);
    command.setText("angle", "6");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(drafts(store.getSnapshot())).toHaveLength(0);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin([side], xy);
    command.setPull(zAxis);
    command.setTwoSided(true);
    command.setText("angle2", "0");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, faces: [side], neutral: xy, pull: zAxis, twoSided: true, form: { texts: { angle: "3", angle2: "0" } } });
    command.setText("angle", "1.5");
    await command.confirm();
    expect(drafts(store.getSnapshot())).toHaveLength(1);
    expect(drafts(store.getSnapshot())[0]).toMatchObject({ angle: deg(1.5), twoSided: { angle2: deg(0) }, pull: zAxis });
  });

  it("refuses a step that is none, and never opens twice", () => {
    const { command } = make();
    expect(() => command.edit("f99")).toThrow("no draft step");
    command.begin([side], xy);
    const id = command.getState().featureId;
    command.begin([side2]);
    expect(command.getState().featureId).toBe(id);
    expect(command.getState().faces).toEqual([side]);
    command.cancel();
  });

  it("has the start values of the module", () => {
    expect(defaultDraft()).toEqual({ faces: [], neutral: null, pull: null, angle: deg(DEFAULT_DRAFT_ANGLE), angle2: null, flip: false });
  });
});
