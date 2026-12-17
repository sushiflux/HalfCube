// The scale step: its register entry, the factor form, the step as a document value, the document rules, the commands `scale.create`
// and `scale.edit` and the dialog command. The bodies and the reference point are only references: nothing here works out geometry (the engine's
// side is engine/tests/unit/features/scale_test.cpp; the contract rows against the real engine are in tests/unit/engine/kind-rules-contract.test.ts).
import { describe, expect, it } from "vitest";
import { MIN_SCALE_FACTOR } from "../../../app/src/document/kinds/scale.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { GeomRef, HalfCubeDocument, ScaleFeature } from "../../../app/src/document/types.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { ScaleCommand, type CommittedStep } from "../../../app/src/steps/scale/command.ts";
import { scaleFeature, withScale } from "../../../app/src/steps/scale/feature.ts";
import { defaultForm, formForAxes, formOfFeature, modeOfFeature, readForm } from "../../../app/src/steps/scale/form.ts";
import { DEFAULT_SCALE_FACTOR } from "../../../app/src/steps/scale/spec.ts";
import { hostOf } from "../../../app/src/steps/scale/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { decimalComma: false };
const origin: GeomRef = { kind: "originPoint" };
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p3" } };

/** The box of the samples: b1 (extrusion f2) and b2 (box f10). */
const twoBodies = (): HalfCubeDocument => KIND_SAMPLES.box();
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const scales = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is ScaleFeature => f.type === "scale");
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("scale")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts at the start factor, for the one factor and for every axis", () => {
    expect(readForm(defaultForm(ctx), "uniform", ctx)).toEqual({ ok: true, factors: { mode: "uniform", factor: { value: DEFAULT_SCALE_FACTOR } } });
    expect(readForm(defaultForm(ctx), "axes", ctx)).toEqual({
      ok: true,
      factors: { mode: "axes", x: { value: DEFAULT_SCALE_FACTOR }, y: { value: DEFAULT_SCALE_FACTOR }, z: { value: DEFAULT_SCALE_FACTOR } },
    });
  });

  it("names why a factor does not read: not a number, 0, negative, below the smallest the engine takes", () => {
    const form = defaultForm(ctx);
    const read = (text: string) => readForm({ ...form, texts: { ...form.texts, factor: text } }, "uniform", ctx);
    expect(read("abc")).toMatchObject({ ok: false, errors: [{ key: "factor", kind: "parse" }] });
    expect(read("")).toMatchObject({ ok: false, errors: [{ key: "factor", kind: "parse", parse: { error: "empty" } }] });
    expect(read("0")).toMatchObject({ ok: false, errors: [{ kind: "parse", parse: { error: expect.stringMatching(/zero|notPositive/) } }] });
    expect(read("-2")).toMatchObject({ ok: false, errors: [{ kind: "parse", parse: { error: "notPositive" } }] });
    expect(read("0.0000001")).toEqual({ ok: false, errors: [{ key: "factor", kind: "tooSmall" }] });
    expect(read("0.000001")).toEqual({ ok: true, factors: { mode: "uniform", factor: { value: MIN_SCALE_FACTOR } } });
    // A unit is no part of a factor.
    expect(read("2 mm")).toMatchObject({ ok: false });
  });

  it("reads a formula and keeps its text", () => {
    const form = defaultForm(ctx);
    expect(readForm({ ...form, texts: { ...form.texts, factor: "2 * 3" } }, "uniform", ctx)).toEqual({ ok: true, factors: { mode: "uniform", factor: { value: 6, expression: "2 * 3" } } });
  });

  it("reads only the fields of the mode in use, and names every axis that does not read", () => {
    const form = defaultForm(ctx);
    const bad = { ...form, texts: { ...form.texts, factor: "abc", x: "0", z: "-1" } };
    expect(readForm(bad, "uniform", ctx)).toMatchObject({ ok: false, errors: [{ key: "factor" }] });
    const axes = readForm(bad, "axes", ctx);
    expect(axes).toMatchObject({ ok: false });
    expect(axes.ok ? [] : axes.errors.map((e) => e.key)).toEqual(["x", "z"]);
  });

  it("uses a decimal comma where the language does", () => {
    const comma = { decimalComma: true };
    const form = defaultForm(comma);
    expect(readForm({ ...form, texts: { ...form.texts, factor: "1,5" } }, "uniform", comma)).toEqual({ ok: true, factors: { mode: "uniform", factor: { value: 1.5 } } });
    const step = scaleFeature({ id: "f9", name: "S", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 2.5 } } }, { component: "root" });
    expect(formOfFeature(step, comma).texts.factor).toBe("2,5");
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const step = scaleFeature({ id: "f9", name: "S", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 1 / 3 } } }, { component: "root" });
    const form = formOfFeature(step, ctx);
    // The field shows six decimals; the step keeps the exact value as long as the text is the program's own.
    expect(form.texts.factor).toBe("0.333333");
    expect(readForm(form, "uniform", ctx)).toEqual({ ok: true, factors: { mode: "uniform", factor: { value: 1 / 3 } } });
    expect(readForm({ ...form, texts: { ...form.texts, factor: "0.333333" + "0" } }, "uniform", ctx)).toEqual({ ok: true, factors: { mode: "uniform", factor: { value: 0.333333 } } });
  });

  it("starts the other mode's fields at the same factor, and a switch to per-axis lets the untouched axes follow the one factor", () => {
    const uniform = scaleFeature({ id: "f9", name: "S", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 4 } } }, { component: "root" });
    expect(modeOfFeature(uniform)).toBe("uniform");
    expect(formOfFeature(uniform, ctx).texts).toEqual({ factor: "4", x: "4", y: "4", z: "4" });
    const axes = scaleFeature({ id: "f9", name: "S", bodies: ["b1"], point: origin, factors: { mode: "axes", x: { value: 2 }, y: { value: 3 }, z: { value: 4 } } }, { component: "root" });
    expect(modeOfFeature(axes)).toBe("axes");
    expect(formOfFeature(axes, ctx).texts).toEqual({ factor: String(DEFAULT_SCALE_FACTOR), x: "2", y: "3", z: "4" });
    const same = scaleFeature({ id: "f9", name: "S", bodies: ["b1"], point: origin, factors: { mode: "axes", x: { value: 5 }, y: { value: 5 }, z: { value: 5 } } }, { component: "root" });
    expect(formOfFeature(same, ctx).texts.factor).toBe("5");

    const typed = { ...defaultForm(ctx), texts: { ...defaultForm(ctx).texts, factor: "7", y: "9" } };
    // y was typed (it no longer shows what the program wrote): it stays; x and z follow the factor.
    expect(formForAxes(typed).texts).toMatchObject({ factor: "7", x: "7", y: "9", z: "7" });
  });
});

describe("the step as a document value", () => {
  it("stores one factor or one per axis, never both, and a formula with its text", () => {
    const one = scaleFeature({ id: "f9", name: "Skalieren1", bodies: ["b1", "b2"], point: corner, factors: { mode: "uniform", factor: { value: 2, expression: "1 + 1" } } }, { component: "root" });
    expect(one).toMatchObject({ type: "scale", bodies: ["b1", "b2"], point: corner, factor: { value: 2, expression: "1 + 1" }, component: "root" });
    expect(one.factors).toBeUndefined();
    const axes = scaleFeature({ id: "f9", name: "Skalieren1", bodies: ["b1"], point: origin, factors: { mode: "axes", x: { value: 2 }, y: { value: 1 }, z: { value: 0.5 } } }, { component: "root" });
    expect(axes.factors).toEqual({ x: { value: 2 }, y: { value: 1 }, z: { value: 0.5 } });
    expect(axes.factor).toBeUndefined();
  });

  it("is added at the end of the timeline and replaced in place, and makes no body", () => {
    const doc = twoBodies();
    const step = scaleFeature({ id: "f11", name: "Skalieren1", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 2 } } }, { component: "root" });
    const added = withScale(doc, step);
    expect(last(added).id).toBe("f11");
    expect(bodyIds(added)).toEqual(bodyIds(doc));
    expect(stepProblems(added, "scale")).toEqual([]);
    const edited = withScale(added, { ...step, factor: { value: 3 } });
    expect(scales(edited)).toHaveLength(1);
    expect(scales(edited)[0]!.factor).toEqual({ value: 3 });
  });

  it("keeps what the dialog does not carry when it is an edit", () => {
    const step = scaleFeature({ id: "f11", name: "S", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 2 } } }, { component: "c7", suppressed: true });
    expect(step).toMatchObject({ component: "c7", suppressed: true });
  });

  it("is refused by the document check for no body, a factor below the smallest, a missing or a doubled factor", () => {
    const doc = twoBodies();
    const base = scaleFeature({ id: "f11", name: "S", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 2 } } }, { component: "root" });
    const check = (change: Partial<ScaleFeature>) => stepProblems(withScale(doc, { ...base, ...change }), "scale").join(" ");
    expect(check({ bodies: [] })).not.toBe("");
    expect(check({ bodies: ["b1", "b1"] })).toContain("a second time");
    expect(check({ factor: { value: 0 } })).toContain("greater than 0");
    expect(check({ factor: { value: -1 } })).toContain("greater than 0");
    expect(check({ factor: { value: MIN_SCALE_FACTOR / 10 } })).toContain("at least");
    expect(check({ factor: { value: Number.NaN } })).toContain("greater than 0");
    expect(check({ factors: { x: { value: 1 }, y: { value: 1 }, z: { value: 1 } } })).toContain("both factor and factors");
    expect(check({ factor: undefined })).toContain("neither factor nor factors");
    expect(check({ factor: undefined, factors: { x: { value: 1 }, y: { value: 0 }, z: { value: 1 } } })).toContain("factors.y.value");
    expect(check({ point: { kind: "originPlane", plane: "xy" } })).not.toBe("");
    expect(check({})).toBe("");
  });
});

describe("the commands", () => {
  it("create a scaling of 2 about the origin as one undo step, which makes no body", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("scale.create", { bodies: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "scale", bodies: ["b1"], point: origin, factor: { value: 2 }, name: "Skalieren1", component: "root" });
    expect(r.bodies).toEqual(["b1"]);
    expect(bodyIds(store.getSnapshot())).toEqual(["b1", "b2"]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the bodies, the point and the factors as given", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    okResult(await commands.run("scale.create", { bodies: ["b1", "b2"], factor: 0.5, point: corner }));
    expect(last(store.getSnapshot())).toMatchObject({ bodies: ["b1", "b2"], factor: { value: 0.5 }, point: corner });
    okResult(await commands.run("scale.create", { bodies: ["b2"], factors: { x: 2, y: 1, z: 0.5 } }));
    const second = last(store.getSnapshot()) as ScaleFeature;
    expect(second).toMatchObject({ bodies: ["b2"], factors: { x: { value: 2 }, y: { value: 1 }, z: { value: 0.5 } }, name: "Skalieren2" });
    expect(second.factor).toBeUndefined();
  });

  it("refuse values and references that cannot be a scaling, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("scale.create", { bodies: ["b1"], ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ factor: 0 }, "notPositive");
    await issue({ factor: -2 }, "notPositive");
    await issue({ factor: 0.0000001 }, "tooSmall");
    await issue({ factors: { x: 1, y: 0.0000001, z: 1 } }, "tooSmall");
    await issue({ factors: { x: 1, y: 1, z: -1 } }, "notPositive");
    await issue({ factor: 2, factors: { x: 1, y: 1, z: 1 } }, "bothFactors");
    expect(await commands.run("scale.create", { bodies: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("scale.create", { bodies: ["b1", "b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("scale.create", { bodies: ["b9"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("scale.create", { bodies: ["b1"], factor: "2" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("scale.create", { bodies: ["b1"], point: { kind: "originPlane", plane: "xy" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("are not available without a body", async () => {
    const { commands } = setup();
    expect(await commands.run("scale.create", { bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "scale" ? { code: "extent_exceeded", message: "refused (test)", refs: ["b1"] } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("scale.create", { bodies: ["b1"], factor: 1e9 })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "extent_exceeded" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and say what is wrong with a step that is none", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const made = okResult<{ feature: string }>(await commands.run("scale.create", { bodies: ["b1"], point: corner }));
    const depth = undoDepth(store);
    okResult(await commands.run("scale.edit", { feature: made.feature, factors: { x: 3, y: 2, z: 1 } }));
    let doc = store.getSnapshot();
    expect(scales(doc)).toHaveLength(1);
    // What was not named stays: the bodies and the point.
    expect(scales(doc)[0]).toMatchObject({ id: made.feature, bodies: ["b1"], point: corner, factors: { x: { value: 3 }, y: { value: 2 }, z: { value: 1 } } });
    expect(scales(doc)[0]!.factor).toBeUndefined();
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("scale.edit", { feature: made.feature, factor: 4, bodies: ["b2", "b1"] }));
    doc = store.getSnapshot();
    expect(scales(doc)[0]).toMatchObject({ bodies: ["b2", "b1"], factor: { value: 4 } });
    expect(scales(doc)[0]!.factors).toBeUndefined();
    expect(await commands.run("scale.edit", { feature: "f99", factor: 2 })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("scale.edit", { feature: made.feature, factor: 0 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(scales(store.getSnapshot())[0]).toMatchObject({ factor: { value: 4 } });
  });

  it("edit keeps a formula that the command does not change", async () => {
    const { commands, store } = setup();
    const doc = twoBodies();
    store.commit(withScale(doc, scaleFeature({ id: "f11", name: "Skalieren1", bodies: ["b1"], point: origin, factors: { mode: "uniform", factor: { value: 4, expression: "2 * 2" } } }, { component: "root" })));
    okResult(await commands.run("scale.edit", { feature: "f11", point: corner }));
    expect(scales(store.getSnapshot())[0]).toMatchObject({ point: corner, factor: { value: 4, expression: "2 * 2" } });
    okResult(await commands.run("scale.edit", { feature: "f11", factor: 4 }));
    // A factor named by the command is a plain number: the formula is gone.
    expect(scales(store.getSnapshot())[0]!.factor).toEqual({ value: 4 });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    // A fixed seed: the same twenty inputs on every run.
    let seed = 24680;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = { bodies: pick([["b1"], ["b2"], ["b1", "b2"], [], ["b9"], ["b1", "b1"]]) };
      const style = pick(["factor", "factors", "both", "none"]);
      if (style === "factor" || style === "both") params.factor = pick([2, 0.5, 0, -3, 1e-9, 1000, "x"]);
      if (style === "factors" || style === "both") params.factors = pick([{ x: 1, y: 2, z: 3 }, { x: 0, y: 1, z: 1 }, { x: 1, y: 1 }, { x: 1e-9, y: 1, z: 1 }]);
      if (next() < 0.3) params.point = pick([origin, corner, { kind: "originAxis", axis: "x" }, { kind: "bogus" }]);
      const answer = await commands.run("scale.create", params);
      made += answer.ok ? 1 : 0;
      // A refusal always carries its code.
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    // Whatever came out of it is a valid document.
    expect(stepProblems(store.getSnapshot(), "scale")).toEqual([]);
    expect(scales(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make(onCommitted?: (step: CommittedStep) => void) {
    const { model, store, engine } = setup();
    store.commit(twoBodies());
    const host = hostOf(model, { step: (n) => `Skalieren${n}` });
    const command = new ScaleCommand(host, { decimalComma: false, ...(onCommitted ? { onCommitted } : {}) });
    return { command, store, engine };
  }

  it("opens empty, cannot confirm until bodies are chosen, and commits once", async () => {
    const done: CommittedStep[] = [];
    const { command, store } = make((s) => done.push(s));
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", bodies: [], point: origin, scaleMode: "uniform", invalid: { kind: "noBody" } });
    await command.confirm();
    expect(scales(store.getSnapshot())).toHaveLength(0);
    expect(command.toggleBody("b1")).toBe("added");
    expect(command.getState().invalid).toBeNull();
    command.setText("factor", "3");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(scales(store.getSnapshot())).toMatchObject([{ name: "Skalieren1", bodies: ["b1"], point: origin, factor: { value: 3 } }]);
    expect(done).toMatchObject([{ bodyId: "b1", mode: "create" }]);
  });

  it("starts with the bodies that were selected, takes a body out again with a second click, and sends a preview", async () => {
    const { command, engine } = make();
    command.begin(["b1"]);
    expect(command.getState().bodies).toEqual(["b1"]);
    expect(command.toggleBody("b2")).toBe("added");
    expect(command.getState().bodies).toEqual(["b1", "b2"]);
    expect(command.toggleBody("b1")).toBe("removed");
    expect(command.getState().bodies).toEqual(["b2"]);
    command.setBodies([]);
    expect(command.getState()).toMatchObject({ bodies: [], invalid: { kind: "noBody" } });
    expect(engine.sent).toContain("model.sync");
    command.cancel();
  });

  it("scales per axis: the axes start at the one factor, and only the changed axis differs", async () => {
    const { command, store } = make();
    command.begin(["b1"]);
    command.setText("factor", "3");
    command.setScaleMode("axes");
    expect(command.getState()).toMatchObject({ scaleMode: "axes", form: { texts: { x: "3", y: "3", z: "3" } } });
    command.setText("y", "0.5");
    await command.confirm();
    expect(scales(store.getSnapshot())[0]).toMatchObject({ factors: { x: { value: 3 }, y: { value: 0.5 }, z: { value: 3 } } });
    expect(scales(store.getSnapshot())[0]!.factor).toBeUndefined();
  });

  it("takes a formula and keeps its text", async () => {
    const { command, store } = make();
    command.begin(["b1"]);
    command.setText("factor", "1 + 1.5");
    expect(command.getState().errors).toEqual([]);
    await command.confirm();
    expect(scales(store.getSnapshot())[0]!.factor).toEqual({ value: 2.5, expression: "1 + 1.5" });
  });

  it("chooses the reference point and puts it back to the origin with null", async () => {
    const { command, store } = make();
    command.begin(["b1"]);
    command.setPoint(corner);
    expect(command.getState().point).toEqual(corner);
    command.setPoint(null);
    expect(command.getState().point).toEqual(origin);
    command.setPoint(corner);
    await command.confirm();
    expect(scales(store.getSnapshot())[0]!.point).toEqual(corner);
  });

  it("shows a factor that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin(["b1"]);
    command.setText("factor", "0.0000001");
    expect(command.getState().errors).toEqual([{ key: "factor", kind: "tooSmall" }]);
    expect(command.getState().touched).toBe(true);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(scales(store.getSnapshot())).toHaveLength(0);
    command.setText("factor", "abc");
    expect(command.getState().errors).toMatchObject([{ key: "factor", kind: "parse" }]);
    command.setText("factor", "-1");
    expect(command.getState().errors).toMatchObject([{ key: "factor", kind: "parse", parse: { error: "notPositive" } }]);
    command.setText("factor", "2");
    expect(command.getState().errors).toEqual([]);
    // The fields of the mode not in use are not read.
    command.setText("x", "abc");
    expect(command.getState().errors).toEqual([]);
    command.setScaleMode("axes");
    expect(command.getState().errors).toMatchObject([{ key: "x" }]);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(scales(store.getSnapshot())).toHaveLength(0);
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    command.begin(["b1"]);
    command.setText("factor", "5");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(scales(store.getSnapshot())).toHaveLength(0);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place; repick clears its bodies", async () => {
    const { command, store } = make();
    command.begin(["b1"]);
    command.setScaleMode("axes");
    command.setText("z", "4");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, bodies: ["b1"], scaleMode: "axes", form: { texts: { x: "2", y: "2", z: "4" } } });
    command.setText("x", "1.5");
    await command.confirm();
    expect(scales(store.getSnapshot())).toHaveLength(1);
    expect(scales(store.getSnapshot())[0]).toMatchObject({ factors: { x: { value: 1.5 }, y: { value: 2 }, z: { value: 4 } } });
    command.edit(id, { repick: true });
    expect(command.getState()).toMatchObject({ bodies: [], invalid: { kind: "noBody" } });
    command.cancel();
  });

  it("refuses a step that is none, and never opens twice", () => {
    const { command } = make();
    expect(() => command.edit("f99")).toThrow("no scale step");
    command.begin(["b1"]);
    const id = command.getState().featureId;
    command.begin(["b2"]);
    expect(command.getState().featureId).toBe(id);
    expect(command.getState().bodies).toEqual(["b1"]);
    command.cancel();
  });
});
