// The pattern step (packages 4k-1 and 4k-2): its register entry, the count, distance and progression form, the step as a document value with
// one body per copy, the commands `pattern.create` and `pattern.edit`, the dialog command and what a click in the view is for it. Objects and references are only
// names here: nothing works out geometry (the engine tests do: engine/tests/unit/features/pattern_test.cpp).
import { describe, expect, it } from "vitest";
import { patternCopies } from "../../../app/src/document/kinds/pattern.ts";
import { documentScope, fieldSlotId } from "../../../app/src/document/expression-bindings.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { Body, GeomRef, HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { PatternCommand } from "../../../app/src/steps/pattern/pattern-command.ts";
import { draftCopies } from "../../../app/src/steps/pattern/pattern-editor.ts";
import { bodiesNeeded, patternFeature, withPattern, type PatternValues } from "../../../app/src/steps/pattern/pattern-feature.ts";
import { formCopies, formOf, readForm, typed } from "../../../app/src/steps/pattern/pattern-form.ts";
import { directionSlot, pathCurveOf, stepOfFace } from "../../../app/src/steps/pattern/pattern-pick.ts";
import { defaultDraft, draftOf, hostOf } from "../../../app/src/steps/pattern/pattern-start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const degQ = (value: number) => ({ value, unit: "deg" as const });
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodies = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies);
const madeBy = (doc: HalfCubeDocument, id: string) => bodies(doc).filter((b) => b.createdBy === id);
const xAxis: GeomRef = { kind: "originAxis", axis: "x" };
const yAxis: GeomRef = { kind: "originAxis", axis: "y" };
const zAxis: GeomRef = { kind: "originAxis", axis: "z" };
const line: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
/** The form values of a pattern without a progression. */
const plain = { sizeStart: { value: 100 }, sizeEnd: { value: 100 }, spacingEnd: null, radiusStart: null, radiusEnd: null };

describe("the register", () => {
  it("sits in the menu of the group Erstellen (no button), with its commands", () => {
    const d = descriptorOf("pattern")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  const start = formOf({ count1: { value: 3 }, count2: { value: 2 }, spacing1: mmQ(10), spacing2: mmQ(10), ...plain }, ctx);

  it("starts with three places 10 mm apart and reads only what the layout uses", () => {
    expect(readForm(start, "rectangular", false, "spacing", ctx)).toEqual({ ok: true, count1: { value: 3 }, count2: { value: 2 }, spacing1: mmQ(10), spacing2: { value: 10, unit: "mm" }, ...plain });
    const broken = { ...start, texts: { ...start.texts, count2: "x", spacing2: "0" } };
    expect(readForm(broken, "rectangular", false, "spacing", ctx)).toMatchObject({ ok: true });
    expect(readForm(broken, "rectangular", true, "spacing", ctx)).toMatchObject({ ok: false, errors: [{ key: "count2" }, { key: "spacing2", parse: { error: "zero" } }] });
  });

  it("takes whole counts of at least 2 and a distance of any sign but 0", () => {
    const at = (texts: Partial<typeof start.texts>) => readForm({ ...start, texts: { ...start.texts, ...texts } }, "rectangular", false, "spacing", ctx);
    expect(at({ count1: "1" })).toMatchObject({ ok: false, errors: [{ key: "count1", count: { error: "tooFew" } }] });
    expect(at({ count1: "2.5" })).toMatchObject({ ok: false, errors: [{ key: "count1", count: { error: "notWhole" } }] });
    expect(at({ count1: "1001" })).toMatchObject({ ok: false, errors: [{ key: "count1", count: { error: "tooMany" } }] });
    expect(at({ spacing1: "-25" })).toMatchObject({ ok: true, spacing1: mmQ(-25) });
    expect(at({ spacing1: "0" })).toMatchObject({ ok: false, errors: [{ key: "spacing1", parse: { error: "zero" } }] });
  });

  it("keeps the copies around an axis within a full turn", () => {
    const circ = formOf({ count1: { value: 4 }, count2: { value: 2 }, spacing1: degQ(120), spacing2: mmQ(10), ...plain }, ctx);
    expect(readForm(circ, "circular", false, "spacing", ctx)).toMatchObject({ ok: false, errors: [{ key: "spacing1", turn: true }] });
    expect(readForm({ ...circ, texts: { ...circ.texts, spacing1: "90" } }, "circular", false, "spacing", ctx)).toMatchObject({ ok: true, spacing1: degQ(90) });
    expect(readForm({ ...circ, texts: { ...circ.texts, spacing1: "360" } }, "circular", false, "extent", ctx)).toMatchObject({ ok: true, spacing1: degQ(360) });
    expect(readForm({ ...circ, texts: { ...circ.texts, spacing1: "361" } }, "circular", false, "extent", ctx)).toMatchObject({ ok: false, errors: [{ key: "spacing1", turn: true }] });
  });

  it("keeps the exact value of a distance the program wrote, and counts the copies of the fields", () => {
    const exact = formOf({ count1: { value: 3 }, count2: { value: 2 }, spacing1: mmQ(33.3333333), spacing2: mmQ(10), ...plain }, ctx);
    expect(readForm(exact, "rectangular", false, "spacing", ctx)).toMatchObject({ ok: true, spacing1: mmQ(33.3333333) });
    expect(formCopies(start, false, 0)).toBe(2);
    expect(formCopies(start, true, 1)).toBe(4);
    expect(formCopies({ ...start, texts: { ...start.texts, count1: "" } }, false, 0)).toBeNull();
  });

  it("reads the progression: sizes of at least 1 %, the distance at the end following the first until it is typed into, empty radii", () => {
    const at = (texts: Partial<typeof start.texts>, layout: "rectangular" | "circular" = "rectangular", form = start) =>
      readForm({ ...form, texts: { ...form.texts, ...texts } }, layout, false, layout === "circular" ? "extent" : "spacing", ctx);
    expect(at({ sizeStart: "100", sizeEnd: "40" })).toMatchObject({ ok: true, sizeStart: { value: 100 }, sizeEnd: { value: 40 }, spacingEnd: null });
    expect(at({ sizeEnd: "0.5" })).toMatchObject({ ok: false, errors: [{ key: "sizeEnd", small: 0.5 }] });
    expect(at({ sizeEnd: "abc" })).toMatchObject({ ok: false, errors: [{ key: "sizeEnd", parse: {} }] });
    // While it follows, the end shows the first distance and the step stores none; typed into, it is its own and must go the same way.
    const followed = typed(start, "spacing1", "26");
    expect(followed.texts.spacingEnd).toBe("26");
    expect(readForm(followed, "rectangular", false, "spacing", ctx)).toMatchObject({ ok: true, spacing1: mmQ(26), spacingEnd: null });
    const own = typed(typed(start, "spacing1", "26"), "spacingEnd", "12");
    expect(own.endFollows).toBe(false);
    expect(typed(own, "spacing1", "30").texts.spacingEnd).toBe("12");
    expect(readForm(own, "rectangular", false, "spacing", ctx)).toMatchObject({ ok: true, spacing1: mmQ(26), spacingEnd: mmQ(12) });
    expect(readForm(typed(own, "spacingEnd", "-12"), "rectangular", false, "spacing", ctx)).toMatchObject({ ok: false, errors: [{ key: "spacingEnd", against: true }] });
    // Spread over a total, the distance at the end is not read.
    expect(readForm(typed(own, "spacingEnd", "-12"), "rectangular", false, "extent", ctx)).toMatchObject({ ok: true, spacingEnd: null });
    // Around an axis: empty radii are the original's distance; a radius may be 0, never negative; the sizes are read, the end distance not.
    const circ = formOf({ count1: { value: 6 }, count2: { value: 2 }, spacing1: degQ(360), spacing2: mmQ(10), ...plain }, ctx);
    expect(at({}, "circular", circ)).toMatchObject({ ok: true, radiusStart: null, radiusEnd: null });
    expect(at({ radiusStart: "0", radiusEnd: "30" }, "circular", circ)).toMatchObject({ ok: true, radiusStart: mmQ(0), radiusEnd: mmQ(30) });
    expect(at({ radiusEnd: "-3" }, "circular", circ)).toMatchObject({ ok: false, errors: [{ key: "radiusEnd", negative: true }] });
    expect(at({ sizeStart: "0" }, "circular", circ)).toMatchObject({ ok: false, errors: [{ key: "sizeStart" }] });
    // Along a path there is no progression: its fields are not read.
    expect(readForm({ ...start, texts: { ...start.texts, sizeEnd: "x" } }, "path", false, "spacing", ctx)).toMatchObject({ ok: true, sizeEnd: { value: 100 } });
    // A step's own values come back as they were (a size with its formula, the end distance not following).
    const back = formOf({ count1: { value: 3 }, count2: { value: 2 }, spacing1: mmQ(26), spacing2: mmQ(10), ...plain, sizeEnd: { value: 40, expression: "Ende" }, spacingEnd: mmQ(12) }, ctx);
    expect(back.texts.sizeEnd).toBe("Ende");
    expect(back.endFollows).toBe(false);
    expect(readForm(back, "rectangular", false, "spacing", ctx)).toMatchObject({ ok: true, sizeEnd: { value: 40, expression: "Ende" }, spacingEnd: mmQ(12) });
  });
});

describe("the step as a document value", () => {
  const values = (over: Partial<PatternValues> = {}): PatternValues => ({
    id: "f9",
    name: "Muster1",
    source: "bodies",
    objects: ["b1"],
    layout: "rectangular",
    direction1: xAxis,
    direction2: null,
    axis: zAxis,
    path: [line],
    orientation: "path",
    distribution: "spacing",
    count1: { value: 3 },
    count2: { value: 2 },
    spacing1: mmQ(10),
    spacing2: mmQ(10),
    ...plain,
    skipped: [],
    bodyIds: ["b5", "b6", "b7", "b8", "b9"],
    choice: { operation: "newBody", targets: [] },
    ...over,
  });

  it("stores only the references and values of its layout", () => {
    const rect = patternFeature(values(), { component: "root" });
    expect(rect).toMatchObject({ type: "pattern", layout: "rectangular", direction1: xAxis, count1: { value: 3 }, operation: "newBody", body: "b5", component: "root" });
    for (const key of ["axis", "path", "orientation", "direction2", "count2", "spacing2", "skipped"]) expect(rect).not.toHaveProperty(key);
    const circ = patternFeature(values({ layout: "circular", spacing1: degQ(360), distribution: "extent" }), { component: "root" });
    expect(circ).toMatchObject({ axis: zAxis, spacing1: degQ(360) });
    expect(circ).not.toHaveProperty("direction1");
    const path = patternFeature(values({ layout: "path" }), { component: "root" });
    expect(path).toMatchObject({ path: [line], orientation: "path" });
    expect(patternFeature(values({ layout: "path", orientation: "identical" }), { component: "root" })).not.toHaveProperty("orientation");
    expect(patternFeature(values({ choice: { operation: "cut", targets: ["b1", "b2"] } }), { component: "root" })).toMatchObject({ operation: "cut", body: "b1", moreTargets: ["b2"] });
  });

  it("drops left-out places the layout no longer has, and the source's place", () => {
    const f = patternFeature(values({ direction2: yAxis, skipped: [{ index1: 2 }, { index1: 1, index2: 1 }, { index1: 5 }, { index1: 0 }] }), { component: "root" });
    expect(f.skipped).toEqual([{ index1: 2 }, { index1: 1, index2: 1 }]);
    expect(patternFeature(values({ skipped: [{ index1: 1, index2: 1 }] }), { component: "root" })).not.toHaveProperty("skipped");
  });

  it("puts one body record per copy into the document and takes the ones it no longer makes out again", () => {
    const doc = faceJoinDocument();
    const record = (id: string): Body => ({ id, name: `Körper ${id}`, createdBy: "f9", visible: true });
    const three = patternFeature(values({ count1: { value: 4 } }), { component: "root" });
    expect(bodiesNeeded(three)).toBe(3);
    const added = withPattern(doc, three, ["b5", "b6", "b7"].map(record));
    expect(madeBy(added, "f9").map((b) => b.id)).toEqual(["b5", "b6", "b7"]);
    expect(last(added).id).toBe("f9");
    expect(stepProblems(added, "pattern")).toEqual([]);
    const fewer = withPattern(added, patternFeature(values(), { component: "root" }), ["b5", "b6"].map(record));
    expect(madeBy(fewer, "f9").map((b) => b.id)).toEqual(["b5", "b6"]);
    expect(fewer.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    const cut = withPattern(fewer, patternFeature(values({ choice: { operation: "cut", targets: ["b1"] } }), { component: "root" }), []);
    expect(madeBy(cut, "f9")).toEqual([]);
    expect(() => withPattern(doc, three, ["b5"].map(record))).toThrow("makes 3 bodies");
  });

  it("is refused by the document check with a body count that does not fit", () => {
    const doc = faceJoinDocument();
    const step = patternFeature(values(), { component: "root" });
    const broken = { ...doc, timeline: [...doc.timeline, step] };
    expect(stepProblems(broken, "pattern").join(" ")).toContain("makes 2 new bodies");
  });
});

describe("the commands", () => {
  it("create a row of copies as new bodies in one undo step", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis }));
    const doc = store.getSnapshot();
    expect(last(doc)).toMatchObject({ id: r.feature, type: "pattern", name: "Muster1", source: "bodies", objects: ["b1"], layout: "rectangular", direction1: xAxis, count1: { value: 3 }, distribution: "spacing", spacing1: mmQ(10), operation: "newBody", body: r.bodies[0] });
    expect(r.bodies).toHaveLength(2);
    expect(madeBy(doc, r.feature).map((b) => b.id)).toEqual(r.bodies);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take every layout with its own values", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, direction2: yAxis, count1: 3, count2: 2, spacing2: "-15", skipped: [{ index1: 2, index2: 1 }], operation: "join", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ direction2: yAxis, count2: { value: 2 }, spacing2: mmQ(-15), skipped: [{ index1: 2, index2: 1 }], operation: "join", body: "b1" });
    okResult(await commands.run("pattern.create", { objects: ["b1"], layout: "circular", axis: zAxis, count1: 6 }));
    expect(last(store.getSnapshot())).toMatchObject({ layout: "circular", axis: zAxis, distribution: "extent", spacing1: degQ(360), count1: { value: 6 } });
    expect(madeBy(store.getSnapshot(), last(store.getSnapshot()).id)).toHaveLength(5);
    okResult(await commands.run("pattern.create", { source: "steps", objects: ["f3"], layout: "path", path: [line], orientation: "path", spacing1: "12", operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ source: "steps", objects: ["f3"], layout: "path", path: [line], orientation: "path", spacing1: mmQ(12), operation: "cut" });
  });

  it("take a progression in rows and around an axis, and refuse it where it does not belong", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 4, spacing1: "26", spacingEnd: "12", sizeEnd: 40 }));
    const rows = last(store.getSnapshot());
    expect(rows).toMatchObject({ layout: "rectangular", spacing1: mmQ(26), spacingEnd: mmQ(12), sizeEnd: { value: 40 } });
    expect(rows).not.toHaveProperty("sizeStart");
    okResult(await commands.run("pattern.create", { objects: ["b1"], layout: "circular", axis: zAxis, count1: 6, radiusEnd: "30", sizeStart: 80 }));
    const spiral = last(store.getSnapshot());
    expect(spiral).toMatchObject({ layout: "circular", radiusEnd: mmQ(30), sizeStart: { value: 80 } });
    expect(spiral).not.toHaveProperty("radiusStart");
    // Edit: null takes the distance at the end out again; a value not given stays.
    okResult(await commands.run("pattern.edit", { feature: rows.id, spacingEnd: null }));
    const edited = store.getSnapshot().timeline.find((f) => f.id === rows.id)!;
    expect(edited).not.toHaveProperty("spacingEnd");
    expect(edited).toMatchObject({ sizeEnd: { value: 40 } });
    const before = store.getSnapshot();
    for (const params of [
      { objects: ["b1"], layout: "path", path: [line], sizeEnd: 50 },
      { objects: ["b1"], layout: "circular", axis: zAxis, spacingEnd: "5" },
      { objects: ["b1"], direction1: xAxis, radiusEnd: "5" },
      { objects: ["b1"], direction1: xAxis, spacingEnd: "-5" },
      { objects: ["b1"], direction1: xAxis, distribution: "extent", spacing1: "50", spacingEnd: "5" },
      { objects: ["b1"], layout: "circular", axis: zAxis, radiusStart: "-1" },
      { objects: ["b1"], direction1: xAxis, sizeEnd: 0.5 },
    ]) {
      const failed = await commands.run("pattern.create", params);
      expect({ params, ok: failed.ok }).toEqual({ params, ok: false });
    }
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse values that cannot be a pattern, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ axis: zAxis }, "notAllowed");
    await issue({ spacing1: "0" }, "zero");
    await issue({ count2: 3 }, "required");
    await issue({ layout: "circular", direction1: undefined, axis: zAxis, distribution: "spacing", spacing1: "90", count1: 5 }, "turnTooLarge");
    await issue({ operation: "join" }, "required");
    await issue({ targets: ["b1"] }, "notAllowed");
    expect(await commands.run("pattern.create", { objects: [], direction1: xAxis })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, count1: 1 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    // Without a direction nothing can be previewed: the editor refuses.
    expect(await commands.run("pattern.create", { objects: ["b1"] })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "pattern" ? { code: "pattern_overlap_none", message: "refused (test)", refs: ["1"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis, operation: "join", targets: ["b1"] })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { problem: { code: "pattern_overlap_none" } } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the step in place: more copies keep the bodies there are, fewer take the rest out", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; bodies: string[] }>(await commands.run("pattern.create", { objects: ["b1"], direction1: xAxis }));
    const depth = undoDepth(store);
    const more = okResult<{ bodies: string[] }>(await commands.run("pattern.edit", { feature: made.feature, count1: 5 }));
    expect(more.bodies.slice(0, 2)).toEqual(made.bodies);
    expect(madeBy(store.getSnapshot(), made.feature)).toHaveLength(4);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("pattern.edit", { feature: made.feature, count1: 2 }));
    expect(madeBy(store.getSnapshot(), made.feature).map((b) => b.id)).toEqual([made.bodies[0]]);
    // Another layout starts its own values: around an axis a full turn.
    okResult(await commands.run("pattern.edit", { feature: made.feature, layout: "circular", axis: zAxis }));
    const step = store.getSnapshot().timeline.find((f) => f.id === made.feature) as PatternFeature;
    expect(step).toMatchObject({ layout: "circular", axis: zAxis, spacing1: degQ(360), distribution: "extent" });
    expect(step).not.toHaveProperty("direction1");
    expect(await commands.run("pattern.edit", { feature: "f99", count1: 3 })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is PatternFeature => f.type === "pattern");

  it("opens with the defaults, cannot confirm until objects and a direction are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", objects: [], layout: "rectangular", form: { texts: { count1: "3", spacing1: "10" } }, invalid: { kind: "noObject" } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.toggleObject("b1")).toBe("added");
    expect(command.getState().invalid).toMatchObject({ kind: "noDirection" });
    command.setReference("direction1", xAxis);
    command.setText("count1", "4");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Muster1", objects: ["b1"], direction1: xAxis, count1: { value: 4 } }]);
    expect(madeBy(store.getSnapshot(), steps(store)[0]!.id).map((b) => b.name)).toEqual(["Körper2", "Körper3", "Körper4"]);
  });

  it("shows the progression: the distance at the end follows the first until typed into, a size below 1 % is a field error", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    expect(command.getState().form.texts).toMatchObject({ sizeStart: "100", sizeEnd: "100", spacingEnd: "10", radiusStart: "", radiusEnd: "" });
    command.setText("spacing1", "26");
    expect(command.getState().form.texts.spacingEnd).toBe("26");
    command.setText("sizeEnd", "0,5");
    expect(command.getState().errors).toMatchObject([{ key: "sizeEnd" }]);
    command.setText("sizeEnd", "40");
    command.setText("spacingEnd", "12");
    command.setText("spacing1", "25");
    expect(command.getState().form.texts.spacingEnd).toBe("12");
    await command.confirm();
    expect(steps(store)).toMatchObject([{ spacing1: mmQ(25), spacingEnd: mmQ(12), sizeEnd: { value: 40 } }]);
    expect(steps(store)[0]).not.toHaveProperty("sizeStart");

    // Reopened, the step shows its own values; around an axis the radii are empty until typed.
    command.edit(steps(store)[0]!.id);
    expect(command.getState().form).toMatchObject({ texts: { spacing1: "25", spacingEnd: "12", sizeEnd: "40" }, endFollows: false });
    command.setLayout("circular");
    command.setReference("axis", zAxis);
    command.setText("radiusEnd", "30");
    await command.confirm();
    expect(steps(store)[0]).toMatchObject({ layout: "circular", radiusEnd: mmQ(30), sizeEnd: { value: 40 } });
    expect(steps(store)[0]).not.toHaveProperty("spacingEnd");
    expect(steps(store)[0]).not.toHaveProperty("radiusStart");
  });

  it("starts a layout with its own distance and drops the objects of the other source", () => {
    const { command } = make();
    command.begin({ objects: ["b1"] });
    command.setLayout("circular");
    expect(command.getState()).toMatchObject({ layout: "circular", distribution: "extent", form: { texts: { spacing1: "360" } }, invalid: { kind: "noAxis" } });
    command.setDistribution("spacing");
    expect(command.getState().form.texts.spacing1).toBe("120");
    command.setLayout("path");
    expect(command.getState()).toMatchObject({ distribution: "spacing", form: { texts: { spacing1: "10" } }, invalid: { kind: "noPath" } });
    expect(command.togglePathCurve(line)).toBe("added");
    expect(command.togglePathCurve(line)).toBe("removed");
    command.setSource("steps");
    expect(command.getState()).toMatchObject({ source: "steps", objects: [] });
    command.cancel();
  });

  it("shows a field that does not read once it was used, and refuses too many copies before the engine", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    command.setText("spacing1", "abc");
    expect(command.getState().errors.map((e) => e.key)).toEqual(["spacing1"]);
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    command.setText("spacing1", "5");
    command.setReference("direction2", yAxis);
    command.setText("count1", "100");
    command.setText("count2", "20");
    expect(command.getState().invalid).toMatchObject({ kind: "tooMany", copies: 1999, allowed: 1000 });
    command.cancel();
    expect(command.getState().phase).toBe("idle");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    command.setText("spacing1", "-12.5");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, objects: ["b1"], direction1: xAxis, form: { texts: { count1: "3", spacing1: "-12.5" } } });
    command.setOperation("join", ["b1"]);
    command.setTargets(["b1"]);
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]).toMatchObject({ spacing1: mmQ(-12.5), operation: "join", body: "b1" });
    expect(madeBy(store.getSnapshot(), id)).toEqual([]);
  });
});

describe("the radius at the start the engine measured", () => {
  /** The engine's answer for a circular pattern: `measured` is the distance of the source from the axis (absent: it could not say). */
  function make(measured: number | null) {
    const { model, store } = setup({ stepExtra: (step) => (step.type === "pattern" && measured !== null ? { sourceRadius: measured } : null) });
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.begin({ objects: ["b1"], layout: "circular" });
    command.setReference("axis", zAxis);
    return { command, store };
  }
  /** The preview answers on the next turn of the event loop. */
  const answered = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const circular = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is PatternFeature => f.type === "pattern");

  it("comes into the dialog with the engine's answer, and fills the field without storing a radius or taking an undo step", async () => {
    const { command, store } = make(52);
    expect(command.getState().sourceRadius).toBeNull();
    await answered();
    expect(command.getState().sourceRadius).toBe(52);
    // The text of the form stays empty: the field shows the measure, the step stores none.
    expect(command.getState().form).toMatchObject({ texts: { radiusStart: "" }, radiusFollows: true });
    const before = undoDepth(store);
    await command.confirm();
    expect(circular(store)).toHaveLength(1);
    expect(circular(store)[0]).not.toHaveProperty("radiusStart");
    // One undo step for the whole step, none for the filling.
    expect(undoDepth(store)).toBe(before + 1);
  });

  it("never overwrites what the user typed, also when the engine answers again", async () => {
    const { command, store } = make(52);
    await answered();
    command.setText("radiusStart", "40");
    await answered();
    expect(command.getState()).toMatchObject({ sourceRadius: 52, form: { texts: { radiusStart: "40" }, radiusFollows: false } });
    command.setText("count1", "5");
    await answered();
    expect(command.getState().form.texts.radiusStart).toBe("40");
    // Emptied by the user: the original's own distance again, and the measure does not come back into the text.
    command.setText("radiusStart", "");
    await answered();
    expect(command.getState().form).toMatchObject({ texts: { radiusStart: "" }, radiusFollows: false });
    command.setText("radiusStart", "40");
    await command.confirm();
    expect(circular(store)[0]).toMatchObject({ radiusStart: mmQ(40) });
  });

  it("leaves a step's own radius alone when it is edited", async () => {
    const { command, store } = make(52);
    command.setText("radiusStart", "35");
    await command.confirm();
    command.edit(circular(store)[0]!.id);
    await answered();
    expect(command.getState()).toMatchObject({ sourceRadius: 52, form: { texts: { radiusStart: "35" }, radiusFollows: false } });
    command.cancel();
  });

  it("changes nothing when the engine does not say: the field stays empty", async () => {
    const { command } = make(null);
    await answered();
    expect(command.getState()).toMatchObject({ sourceRadius: null, form: { texts: { radiusStart: "" }, radiusFollows: true } });
    command.cancel();
  });
});

describe("a count bound to a parameter", () => {
  /** A document with the box b1 and the parameter Teilung = 40 mm; the dialog reads formulas with the document's names. */
  async function make() {
    const { model, store, commands } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("parameter.add", { name: "Teilung", value: "40" }));
    const host = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const scope = (featureId: string | null, field: string) => documentScope(store.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field]));
    const command = new PatternCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings, scope });
    return { command, store, commands };
  }
  const step = (store: Awaited<ReturnType<typeof make>>["store"]) => store.getSnapshot().timeline.find((f): f is PatternFeature => f.type === "pattern")!;

  it("is created with its formula, stays bound when another field is edited in the dialog, and follows the parameter", async () => {
    const { command, store, commands } = await make();
    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    command.setText("count1", "Teilung / 10 mm");
    await command.confirm();
    expect(step(store).count1).toEqual({ value: 4, expression: "Teilung / 10 mm" });
    expect(madeBy(store.getSnapshot(), step(store).id)).toHaveLength(3);

    // The dialog opens with the formula in the field; only the spacing changes.
    command.edit(step(store).id);
    expect(command.getState().form.texts.count1).toBe("Teilung / 10 mm");
    command.setText("spacing1", "25");
    await command.confirm();
    expect(step(store)).toMatchObject({ count1: { value: 4, expression: "Teilung / 10 mm" }, spacing1: mmQ(25) });

    // An edit through the command that does not name the count keeps it bound as well.
    okResult(await commands.run("pattern.edit", { feature: step(store).id, spacing1: "30" }));
    expect(step(store).count1).toEqual({ value: 4, expression: "Teilung / 10 mm" });

    // The parameter changes: the count follows. (As a join here; with new bodies the body records follow the count too, see the next test.)
    okResult(await commands.run("pattern.edit", { feature: step(store).id, operation: "join", targets: ["b1"] }));
    expect(step(store).count1).toEqual({ value: 4, expression: "Teilung / 10 mm" });
    const id = store.getSnapshot().parameters.find((p) => p.name === "Teilung")!.id;
    okResult(await commands.run("parameter.set", { id, value: "50" }));
    expect(step(store).count1).toEqual({ value: 5, expression: "Teilung / 10 mm" });
  });

  it("with new bodies, a parameter change that changes the count makes the body records follow it, in the same undo step (KindRules.reconcileBodies)", async () => {
    const { command, store, commands } = await make();
    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    command.setText("count1", "Teilung / 10 mm");
    await command.confirm();
    const before = store.getSnapshot();
    const id = before.parameters.find((p) => p.name === "Teilung")!.id;
    expect(madeBy(before, step(store).id)).toHaveLength(3);
    expect(await commands.run("parameter.set", { id, value: "50" })).toMatchObject({ ok: true });
    expect(step(store).count1.value).toBe(5);
    expect(madeBy(store.getSnapshot(), step(store).id)).toHaveLength(4);
    expect(await commands.run("parameter.set", { id, value: "30" })).toMatchObject({ ok: true });
    expect(madeBy(store.getSnapshot(), step(store).id)).toHaveLength(2);
    // One undo step each: undoing the last brings back four bodies, the one before three.
    expect(store.undo()).toBe(true);
    expect(madeBy(store.getSnapshot(), step(store).id)).toHaveLength(4);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuses a formula that is no whole count, and a name the document does not have", async () => {
    const { command } = await make();
    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    command.setText("count1", "Teilung / 15 mm");
    expect(command.getState().errors).toMatchObject([{ key: "count1", parse: { expression: { code: "countNotWhole" } } }]);
    command.setText("count1", "Teilung / 40 mm - 1");
    expect(command.getState().errors).toMatchObject([{ key: "count1", parse: { expression: { code: "countTooSmall", args: { value: 0, min: 1 } } } }]);
    command.setText("count1", "Fehlt * 2");
    expect(command.getState().errors).toMatchObject([{ key: "count1", parse: { error: "expression" } }]);
    command.cancel();
  });
});

describe("what a click is for the dialog", () => {
  const body = (faces: string[], edges: string[] = []): BodyView =>
    ({ id: "b1", preview: false, faces: faces.map((name) => ({ name, refName: name })), edges: edges.map((name) => ({ name, refName: name })) }) as unknown as BodyView;
  const doc = faceJoinDocument();

  it("a face names the step its name starts with, a copied face the step that was copied", () => {
    const shown = [body(["f2:end", "f3:side:l4@f5.2", "s9:x"])];
    expect(stepOfFace({ kind: "face", bodyId: "b1", faceId: 0 }, shown, doc.timeline)).toBe("f2");
    expect(stepOfFace({ kind: "face", bodyId: "b1", faceId: 1 }, shown, doc.timeline)).toBe("f3");
    expect(stepOfFace({ kind: "face", bodyId: "b1", faceId: 2 }, shown, doc.timeline)).toBeNull();
    expect(stepOfFace({ kind: "face", bodyId: "b9", faceId: 0 }, shown, doc.timeline)).toBeNull();
  });

  it("a path takes curves of sketches of every kind and edges by their names", () => {
    const shown = [body([], ["f2:edge:x"])];
    expect(pathCurveOf({ kind: "edge", bodyId: "b1", edgeId: 0 }, shown, doc.timeline)).toEqual({ kind: "bodyEdge", edge: { body: "b1", edge: "f2:edge:x" } });
    expect(pathCurveOf({ kind: "sketch", sketchId: "f1", entityId: 1 }, shown, doc.timeline)).toEqual(line);
    expect(pathCurveOf({ kind: "sketch", sketchId: "f2", entityId: 1 }, shown, doc.timeline)).toBeNull();
    expect(pathCurveOf({ kind: "construction", stepId: "f1" }, shown, doc.timeline)).toBeNull();
  });

  it("a direction fills the first empty field, then the second, and a chosen one is taken out again", () => {
    expect(directionSlot({ direction1: null, direction2: null }, xAxis)).toEqual({ slot: "direction1", ref: xAxis });
    expect(directionSlot({ direction1: xAxis, direction2: null }, yAxis)).toEqual({ slot: "direction2", ref: yAxis });
    expect(directionSlot({ direction1: xAxis, direction2: yAxis }, zAxis)).toEqual({ slot: "direction2", ref: zAxis });
    expect(directionSlot({ direction1: xAxis, direction2: yAxis }, xAxis)).toEqual({ slot: "direction1", ref: null });
  });
});

describe("the defaults", () => {
  it("a new step is three places 10 mm apart as new bodies; a circular one a full turn", () => {
    expect(defaultDraft()).toMatchObject({ count1: { value: 3 }, spacing1: mmQ(10), distribution: "spacing", choice: { operation: "newBody" } });
    expect(defaultDraft({ layout: "circular" })).toMatchObject({ distribution: "extent", spacing1: degQ(360) });
    expect(draftCopies({ ...defaultDraft({ objects: ["b1", "b2"] }), skipped: [{ index1: 1 }] })).toBe(2);
    expect(patternCopies({ count1: { value: 3 }, objects: ["b1"] })).toBe(2);
  });

  it("opens a step with a progression with its values, and a step without one with the plain ones", () => {
    const base = { id: "f9", name: "M", source: "bodies" as const, objects: ["b1"], direction2: null, path: [], orientation: "identical" as const, count1: { value: 4 }, count2: null, spacing2: null, skipped: [], bodyIds: ["b5", "b6", "b7"], choice: { operation: "newBody" as const, targets: [] } };
    const rows = patternFeature({ ...base, layout: "rectangular", direction1: xAxis, axis: null, distribution: "spacing", spacing1: mmQ(26), ...plain, sizeEnd: { value: 40 }, spacingEnd: mmQ(12) }, { component: "root" });
    expect(draftOf(rows)).toMatchObject({ sizeStart: { value: 100 }, sizeEnd: { value: 40 }, spacingEnd: mmQ(12), radiusStart: null, radiusEnd: null });
    const spiral = patternFeature({ ...base, layout: "circular", direction1: null, axis: zAxis, distribution: "extent", spacing1: degQ(360), ...plain, radiusEnd: mmQ(30) }, { component: "root" });
    expect(draftOf(spiral)).toMatchObject({ sizeEnd: { value: 100 }, spacingEnd: null, radiusStart: null, radiusEnd: mmQ(30) });
    expect(draftOf(patternFeature({ ...base, layout: "rectangular", direction1: xAxis, axis: null, distribution: "spacing", spacing1: mmQ(10), ...plain }, { component: "root" }))).toMatchObject(plain);
  });
});
