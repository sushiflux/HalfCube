// The pipe step: its register entry, the dialog form and how it becomes a step, the document rules, the commands `pipe.create` and
// `pipe.edit`, and the dialog command. The path is a chain of sketch curves and body edges; a pipe consumes no sketch areas, so it hides no sketch.
import { describe, expect, it } from "vitest";
import { pipeWallLimit } from "../../../app/src/document/kinds/pipe.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { GeomRef, HalfCubeDocument, PipeFeature } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { PipeCommand, type PipeModelApi } from "../../../app/src/steps/pipe/pipe-command.ts";
import { withPipe } from "../../../app/src/steps/pipe/pipe-editor.ts";
import { PIPE_START, featureFromForm, formFromFeature, readForm, startForm } from "../../../app/src/steps/pipe/pipe-form.ts";
import { editPipeEditor, pipeContextOf, startPipeEditor } from "../../../app/src/steps/pipe/pipe-start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const settings = faceJoinDocument().settings;
const ctx = { settings, decimalComma: false };
const PATH: GeomRef[] = [
  { kind: "sketchCurve", sketch: "f1", curve: "l1" },
  { kind: "sketchCurve", sketch: "f1", curve: "l2" },
];
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

/** The step a new pipe starts with, read back from the form (what OK would commit). */
function started(overrides: Partial<ReturnType<typeof startForm>> = {}) {
  const form = { ...startForm(settings, false, PATH), ...overrides };
  const reading = readForm(form, ctx);
  const base = {
    id: "f9",
    type: "pipe",
    name: "Leitung9",
    component: "root",
    path: PATH,
    section: "circular",
    sectionSize: mmQ(10),
    hollow: false,
    operation: "newBody",
    body: "b9",
  } as PipeFeature;
  // A form that does not read has no step (featureFromForm is only for a reading that is ok).
  return { form, reading, feature: reading.ok ? featureFromForm(base, form, reading) : base };
}

describe("the register", () => {
  it("has the pipe in the menu of the group Erstellen, with its commands", () => {
    const d = descriptorOf("pipe")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts with a round section of 10 mm, solid, as a new body", () => {
    const { reading, feature } = started();
    expect(PIPE_START).toEqual({ sizeMm: 10, wallMm: 1 });
    expect(reading).toMatchObject({ ok: true, problems: [] });
    expect(feature).toMatchObject({ section: "circular", sectionSize: mmQ(10), hollow: false, operation: "newBody", path: PATH });
    expect(feature.wall).toBeUndefined();
  });

  it("reads the wall only for a hollow pipe, and stores it only then", () => {
    // Text in the wall field of a solid pipe is no error and is not stored.
    const solid = started({ wall: "abc" });
    expect(solid.reading.errors).toEqual({});
    expect(solid.feature.wall).toBeUndefined();
    const hollow = started({ hollow: true, wall: "2" });
    expect(hollow.feature).toMatchObject({ hollow: true, wall: mmQ(2) });
    expect(started({ hollow: true, wall: "abc" }).reading.ok).toBe(false);
    // The text of the wall is kept while the check box is off: the form of a solid pipe holds the start wall.
    expect(startForm(settings, false).wall).toBe("1");
  });

  it("names every field that does not read, with the sign rule of its value", () => {
    const { reading } = started({ sectionSize: "0", hollow: true, wall: "-1" });
    expect(Object.fromEntries(Object.entries(reading.errors).map(([k, v]) => [k, v.error]))).toEqual({ sectionSize: "notPositive", wall: "notPositive" });
    expect(reading.ok).toBe(false);
  });

  it("holds the wall below the limit of each section: half the size, for a triangle the radius of its inscribed circle", () => {
    expect(pipeWallLimit("circular", 10)).toBe(5);
    expect(pipeWallLimit("square", 10)).toBe(5);
    expect(pipeWallLimit("triangular", 10)).toBeCloseTo(10 / (2 * Math.sqrt(3)), 12);
    expect(started({ hollow: true, wall: "4.9" }).reading.problems).toEqual([]);
    expect(started({ hollow: true, wall: "5" }).reading.problems).toEqual(["wallLimit"]);
    expect(started({ section: "triangular", hollow: true, wall: "2.9" }).reading.problems).toEqual(["wallLimit"]);
    expect(started({ section: "triangular", hollow: true, wall: "2.9" }).reading.ok).toBe(false);
    expect(started({ section: "triangular", hollow: true, wall: "2.8" }).reading.ok).toBe(true);
    // Solid: the wall text does not count.
    expect(started({ wall: "99" }).reading.problems).toEqual([]);
  });

  it("names a missing target as a problem of the form", () => {
    expect(started({ operation: "cut", targets: [] }).reading.problems).toEqual(["noTarget"]);
    expect(started({ operation: "cut", targets: ["b1"] }).reading.ok).toBe(true);
  });

  it("round-trips a step through the form, hollow and with targets", () => {
    const { feature } = started({ section: "square", sectionSize: "12", hollow: true, wall: "1.5" });
    const form = formFromFeature(feature, settings, false);
    expect(form).toMatchObject({ section: "square", sectionSize: "12", hollow: true, wall: "1.5", path: PATH });
    expect(featureFromForm(feature, form, readForm(form, ctx))).toEqual(feature);
    const cut = { ...feature, operation: "cut" as const, body: "b1", moreTargets: ["b2"] };
    expect(formFromFeature(cut, settings, false)).toMatchObject({ operation: "cut", targets: ["b1", "b2"] });
  });
});

describe("the step as a document value", () => {
  const made = { id: "b9", name: "Körper9", createdBy: "f9", visible: true };

  it("adds the body record with a new body and leaves none behind when an edit turns it into a join", () => {
    const doc = faceJoinDocument();
    const { feature } = started();
    const added = withPipe(doc, feature, made);
    expect(bodyIds(added)).toContain("b9");
    expect(last(added).id).toBe("f9");
    const joined = withPipe(added, { ...feature, operation: "join", body: "b1" }, null);
    expect(bodyIds(joined)).not.toContain("b9");
    expect(joined.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(() => withPipe(doc, feature, null)).toThrow("no body record");
  });

  it("hides no sketch: the pipe consumes no sketch areas", () => {
    const doc = faceJoinDocument();
    const { feature } = started();
    const after = withPipe(doc, feature, made);
    const eyes = (d: HalfCubeDocument) => d.timeline.flatMap((f) => (f.type === "sketch" ? [[f.id, f.visible]] : []));
    expect(eyes(doc).length).toBeGreaterThan(0);
    expect(eyes(after)).toEqual(eyes(doc));
  });

  it("holds the limits against the document: the wall must leave a hollow space, the wall belongs to a hollow pipe", () => {
    const { feature } = started();
    const problems = (f: PipeFeature) => stepProblems(withPipe(faceJoinDocument(), f, made), "pipe");
    expect(problems(feature)).toEqual([]);
    expect(problems({ ...feature, hollow: true, wall: mmQ(2) })).toEqual([]);
    expect(problems({ ...feature, hollow: true, wall: mmQ(5) }).join(" ")).toContain("must be less than 5 mm");
    expect(problems({ ...feature, section: "triangular", hollow: true, wall: mmQ(3) }).join(" ")).toContain("triangular");
    expect(problems({ ...feature, wall: mmQ(1) }).join(" ")).toContain("belongs to a hollow pipe");
    expect(problems({ ...feature, hollow: true }).join(" ")).toContain("belongs to a hollow pipe");
  });
});

describe("the commands", () => {
  it("create a pipe along a path as one undo step with its own body, from the start values", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("pipe.create", { path: PATH }));
    const doc = store.getSnapshot();
    expect(last(doc)).toMatchObject({ id: r.feature, type: "pipe", name: "Leitung1", path: PATH, section: "circular", sectionSize: mmQ(10), hollow: false, operation: "newBody", body: r.body });
    expect(bodyIds(doc)).toContain(r.body);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("make the other sections, a hollow pipe with its wall and a cut", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("pipe.create", { path: PATH, section: "square", sectionSize: "6", hollow: true, wall: "1" }));
    expect(last(store.getSnapshot())).toMatchObject({ section: "square", sectionSize: mmQ(6), hollow: true, wall: mmQ(1) });
    okResult(await commands.run("pipe.create", { path: PATH, hollow: true }));
    expect(last(store.getSnapshot())).toMatchObject({ hollow: true, wall: mmQ(1) });
    okResult(await commands.run("pipe.create", { path: PATH, operation: "cut", targets: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ type: "pipe", operation: "cut", body: "b1" });
  });

  it("refuse a missing path, a wall without a hollow pipe, a wall that leaves no space and bad targets, without changing the document", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("pipe.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "path", code: "required" }] } } });
    expect(await commands.run("pipe.create", { path: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("pipe.create", { path: PATH, wall: "1" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "wall", code: "notAllowed" }] } } });
    expect(await commands.run("pipe.create", { path: PATH, hollow: true, wall: "5" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "wall", code: "tooLarge" }] } } });
    expect(await commands.run("pipe.create", { path: PATH, sectionSize: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("pipe.create", { path: PATH, operation: "cut" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "targets", code: "required" }] } } });
    expect(await commands.run("pipe.create", { path: PATH, operation: "cut", targets: ["b9"] })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(await commands.run("pipe.create", { path: PATH, targets: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "pipe" ? { code: "sweep_self_intersects", message: "refused (test)" } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("pipe.create", { path: PATH })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "sweep_self_intersects" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and switching hollow off drops the wall", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string; body: string }>(await commands.run("pipe.create", { path: PATH, hollow: true, wall: "2" }));
    const depth = undoDepth(store);
    okResult(await commands.run("pipe.edit", { feature: made.feature, section: "triangular", sectionSize: "20" }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "pipe")).toHaveLength(1);
    expect(last(doc)).toMatchObject({ id: made.feature, section: "triangular", sectionSize: mmQ(20), hollow: true, wall: mmQ(2), body: made.body });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("pipe.edit", { feature: made.feature, hollow: false }));
    expect(last(store.getSnapshot())).toMatchObject({ hollow: false });
    expect((last(store.getSnapshot()) as PipeFeature).wall).toBeUndefined();
    expect(await commands.run("pipe.edit", { feature: "f99", sectionSize: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the editor host", () => {
  it("takes the store and the preview from the model's editor host, and is none for a model without an engine side", () => {
    const { model, store } = setup();
    const sync = { setPreview: async () => ({ kind: "done" }), clearPreview: async () => ({ kind: "done" }) };
    const host = { store, sync };
    const t = i18n.getState().t;
    const withHost = { document: store, editorHost: () => host } as unknown as Parameters<typeof pipeContextOf>[0];
    expect(pipeContextOf(withHost, t)).toMatchObject({ store, sync });
    expect(pipeContextOf({ document: store } as unknown as Parameters<typeof pipeContextOf>[0], t)).toBeNull();
    expect(pipeContextOf(model, t)).not.toBeNull();
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const made = pipeContextOf(model, i18n.getState().t);
    expect(made).not.toBeNull();
    const api: PipeModelApi = { startPipe: (path) => startPipeEditor(made!, path), editPipe: (id) => editPipeEditor(made!, id) };
    const command = new PipeCommand(api, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const chain = PATH as Extract<GeomRef, { kind: "sketchCurve" }>[];

  it("opens with the start values and no path, does not commit without a path, and commits once with one", async () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", form: { path: [], sectionSize: "10", section: "circular", hollow: false } });
    expect(command.getState().invalid).toEqual({ kind: "noPath" });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot()).toBe(before);
    command.setPath(chain);
    expect(command.getState().invalid).toBeNull();
    command.setText("sectionSize", "14");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(last(store.getSnapshot())).toMatchObject({ type: "pipe", name: "Leitung1", path: PATH, sectionSize: mmQ(14) });
  });

  it("takes a path chosen before the start, changes it, and shows a field that does not read only once it was used", async () => {
    const { command, store } = make();
    command.begin(chain);
    expect(command.getState().form?.path).toEqual(PATH);
    command.removePathAt(0);
    expect(command.getState().form?.path).toEqual([PATH[1]]);
    command.movePath(0, 0);
    command.setText("sectionSize", "x");
    expect(command.getState().touched).toContain("sectionSize");
    expect(Object.keys(command.getState().reading!.errors)).toEqual(["sectionSize"]);
    const before = store.getSnapshot();
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
  });

  it("ticks the hollow check box, keeps the wall text, and reports a wall that is too thick as a problem of the form", async () => {
    const { command, store } = make();
    command.begin(chain);
    command.setHollow(true);
    expect(command.getState().form).toMatchObject({ hollow: true, wall: "1" });
    command.setText("wall", "6");
    expect(command.getState().reading?.problems).toEqual(["wallLimit"]);
    await command.confirm();
    expect(store.getSnapshot().timeline.some((f) => f.type === "pipe")).toBe(false);
    command.setText("wall", "2");
    command.setSection("square");
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ section: "square", hollow: true, wall: mmQ(2) });
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin(chain);
    command.setHollow(true);
    command.setText("wall", "2");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, form: { hollow: true, wall: "2" } });
    command.setText("wall", "3");
    await command.confirm();
    expect(store.getSnapshot().timeline.filter((f) => f.type === "pipe")).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ wall: mmQ(3) });
  });

  it("needs a body for a cut and says so as a problem of the form", async () => {
    const { command, store } = make();
    command.begin(chain);
    command.setOperation("cut");
    expect(command.getState().reading?.problems).toEqual(["noTarget"]);
    await command.confirm();
    expect(store.getSnapshot().timeline.some((f) => f.type === "pipe")).toBe(false);
    command.cancel();
  });
});
