// The hole step: its register entry, the dialog form and how it becomes a step, the tables of the standards, the commands
// `hole.create` and `hole.edit`, and the dialog command. The places of the holes are only references: the step makes no sketch.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { HalfCubeDocument, HoleFeature } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { HoleCommand, type HoleModelApi } from "../../../app/src/steps/hole/hole-command.ts";
import { withHole } from "../../../app/src/steps/hole/hole-editor.ts";
import { featureFromForm, fieldsOf, formFromFeature, HOLE_START, readForm, startForm, withSize, withSizeText, type HoleForm } from "../../../app/src/steps/hole/hole-form.ts";
import { editHoleEditor, holeContextOf, startHoleEditor } from "../../../app/src/steps/hole/hole-start.ts";
import {
  CLEARANCE_FITS,
  CLEARANCE_HOLES,
  clearanceDiameter,
  COUNTERBORES,
  counterboreFor,
  coarsePitch,
  COUNTERSINKS,
  countersinkFor,
  DRILL_POINT_ANGLE_DEG,
  knownSizes,
  METRIC_SIZES,
  normalSize,
  threadHoleDiameter,
} from "../../../app/src/steps/hole/standards.ts";
import { faceDisc, faceSketchDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const settings = faceSketchDocument(faceDisc()).settings;
const ctx = { settings, decimalComma: false };
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const deg = (value: number) => ({ value, unit: "deg" as const });
const CIRCLE = { kind: "sketchCurve", sketch: "f5", curve: "c5" } as const;
const FACE = { body: "b1", face: "f2:end" };
const EDGE1 = { body: "b1", edge: "f2:end:l1" };
const EDGE2 = { body: "b1", edge: "f2:end:l2" };

/** The step a new hole starts with, with the choice that makes it complete; what OK would commit. */
function started(overrides: Partial<HoleForm> = {}) {
  const form: HoleForm = { ...startForm({ mode: "points", points: [CIRCLE], body: "b1" }, settings, false), ...overrides };
  const reading = readForm(form, ctx);
  const base: HoleFeature = {
    id: "f9",
    type: "hole",
    name: "Bohrung9",
    component: "root",
    placement: { kind: "points", points: [] },
    holeType: "simple",
    diameter: mmQ(10),
    depth: mmQ(10),
    body: "",
  };
  return { form, reading, feature: reading.numbersOk && reading.missing === null ? featureFromForm(base, form, reading) : base };
}

/** The box with the sketch f5 holding one circle (c5), the base of the command tests. */
const withCircle = () => faceSketchDocument(faceDisc());

describe("the register", () => {
  it("has the hole as one of the buttons of the group Erstellen, with its commands", () => {
    const d = descriptorOf("hole")!;
    expect(d.toolbar).toMatchObject({ group: "create", rank: 40, button: true, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the tables of the standards", () => {
  it("have one row per size in each table, in the order of the sizes, and know their sizes", () => {
    const sizes = METRIC_SIZES.map((s) => s.size);
    expect(sizes[0]).toBe("M1.6");
    expect(sizes.at(-1)).toBe("M36");
    expect(knownSizes()).toEqual(sizes);
    expect(CLEARANCE_HOLES.map((r) => r.size)).toEqual(sizes);
    for (const table of [COUNTERBORES, COUNTERSINKS]) for (const row of table) expect(sizes).toContain(row.size);
    expect(new Set(sizes).size).toBe(sizes.length);
  });

  it("order the fits fine < medium < coarse and the diameters upwards with the size", () => {
    for (const row of CLEARANCE_HOLES) {
      expect(row.fine).toBeLessThan(row.medium);
      expect(row.medium).toBeLessThanOrEqual(row.coarse);
    }
    const nominals = METRIC_SIZES.map((s) => s.nominal);
    expect([...nominals].sort((a, b) => a - b)).toEqual(nominals);
    // Every clearance hole is wider than its screw.
    for (const row of CLEARANCE_HOLES) for (const fit of CLEARANCE_FITS) expect(row[fit]).toBeGreaterThan(METRIC_SIZES.find((s) => s.size === row.size)!.nominal);
  });

  it("make every counterbore and countersink wider than the clearance hole of the same size", () => {
    for (const row of COUNTERBORES) expect(row.diameter).toBeGreaterThan(clearanceDiameter(row.size, "coarse")!);
    for (const row of COUNTERSINKS) expect(row.diameter).toBeGreaterThan(clearanceDiameter(row.size, "coarse")!);
  });

  it("answer the lookups for sizes as the standards write them and as a user types them", () => {
    expect(normalSize("m6")).toBe("M6");
    expect(normalSize(" M 2,5 ")).toBe("M2.5");
    expect(normalSize("6")).toBeNull();
    expect(normalSize("M")).toBeNull();
    expect(clearanceDiameter("M6")).toBe(6.6);
    expect(clearanceDiameter("m6", "fine")).toBe(6.4);
    expect(clearanceDiameter("M6", "coarse")).toBe(7);
    expect(clearanceDiameter("M7")).toBeUndefined();
    expect(counterboreFor("M6")).toEqual({ diameter: 11, depth: 6.4 });
    expect(countersinkFor("M6")).toEqual({ diameter: 13.4, angle: 90 });
    expect(coarsePitch("M10")).toBe(1.5);
    expect(DRILL_POINT_ANGLE_DEG).toBe(118);
  });

  it("make the tap drill the nominal diameter less the pitch of the coarse thread", () => {
    expect(threadHoleDiameter("M6")).toBe(5);
    expect(threadHoleDiameter("M8")).toBe(6.75);
    expect(threadHoleDiameter("M10")).toBe(8.5);
    expect(threadHoleDiameter("M2.5")).toBe(2.05);
    for (const s of METRIC_SIZES) expect(threadHoleDiameter(s.size)).toBeCloseTo(s.nominal - s.pitch, 9);
    expect(threadHoleDiameter("M99")).toBeUndefined();
  });
});

describe("the form", () => {
  it("starts the lengths at 10 mm, blind, flat bottom, and reads as a plain hole", () => {
    const { reading, feature } = started();
    expect(reading).toMatchObject({ numbersOk: true, missing: null, problems: [] });
    expect(HOLE_START).toMatchObject({ diameterMm: 10, depthMm: 10 });
    expect(feature).toMatchObject({ holeType: "simple", diameter: mmQ(10), depth: mmQ(10), body: "b1", placement: { kind: "points", points: [CIRCLE] } });
    expect(feature.throughAll).toBeUndefined();
    expect(feature.tipAngle).toBeUndefined();
  });

  it("says what is missing before a preview: the place, then the body", () => {
    expect(readForm(startForm({}, settings, false), ctx).missing).toBe("placement");
    expect(readForm(startForm({ points: [CIRCLE] }, settings, false), ctx).missing).toBe("body");
    expect(readForm(startForm({ mode: "face", face: FACE, body: "b1" }, settings, false), ctx).missing).toBe("placement");
    expect(started({ mode: "face", face: FACE, edge1: EDGE1, edge2: EDGE2 }).reading.missing).toBeNull();
  });

  it("reads only the fields of the choices", () => {
    expect(fieldsOf(startForm({}, settings, false))).toEqual(["diameter", "depth"]);
    expect(fieldsOf({ ...startForm({}, settings, false), end: "through" })).toEqual(["diameter"]);
    expect(fieldsOf({ ...startForm({ mode: "face" }, settings, false), holeType: "counterbore", tip: true })).toEqual([
      "distance1",
      "distance2",
      "diameter",
      "counterboreDiameter",
      "counterboreDepth",
      "depth",
      "tipAngle",
    ]);
    // Text in a field the choices do not read is no error.
    expect(started({ end: "through", depth: "abc", tipAngle: "zzz", counterboreDiameter: "x" }).reading.errors).toEqual({});
  });

  it("names every field that does not read, and lets a distance be 0 but not negative", () => {
    const { reading } = started({ diameter: "0", depth: "abc" });
    expect(Object.fromEntries(Object.entries(reading.errors).map(([k, v]) => [k, v.error]))).toEqual({ diameter: "notPositive", depth: "notANumber" });
    expect(reading.numbersOk).toBe(false);
    const face = { mode: "face", face: FACE, edge1: EDGE1, edge2: EDGE2 } as const;
    expect(started({ ...face, distance1: "0" }).reading.errors).toEqual({});
    expect(Object.keys(started({ ...face, distance2: "-1" }).reading.errors)).toEqual(["distance2"]);
  });

  it("names the relations between the numbers as problems of the form", () => {
    expect(started({ holeType: "counterbore", counterboreDiameter: "8", diameter: "10" }).reading.problems).toEqual(["cboreDiameter"]);
    expect(started({ holeType: "counterbore", counterboreDepth: "10" }).reading.problems).toEqual(["cboreDepth"]);
    expect(started({ holeType: "counterbore", counterboreDepth: "12", end: "through" }).reading.problems).toEqual([]);
    expect(started({ holeType: "countersink", countersinkDiameter: "9" }).reading.problems).toEqual(["csinkDiameter"]);
    expect(started({ holeType: "countersink", countersinkAngle: "180" }).reading.problems).toEqual(["csinkAngle"]);
    // 90 degrees from 30 to 10 mm goes 10 mm deep: not less than a depth of 10.
    expect(started({ holeType: "countersink", countersinkDiameter: "30" }).reading.problems).toEqual(["csinkDepth"]);
    expect(started({ tip: true, tipAngle: "180" }).reading.problems).toEqual(["tipAngle"]);
    expect(started({ tip: true, tipAngle: "118" }).reading.problems).toEqual([]);
    expect(started({ threaded: true }).reading.problems).toEqual(["noThreadSize"]);
    expect(started({ threaded: true, size: "M6" }).reading.problems).toEqual([]);
  });

  it("fills the numbers from a size of the tables, the tap drill for a thread, and leaves other text alone", () => {
    const base = startForm({}, settings, false);
    expect(withSize({ ...base, size: "M6" }, settings, false).diameter).toBe("6.6");
    expect(withSize({ ...base, size: "M6", fit: "fine" }, settings, false).diameter).toBe("6.4");
    expect(withSize({ ...base, size: "M6", threaded: true }, settings, false).diameter).toBe("5");
    const bored = withSize({ ...base, size: "M6", holeType: "counterbore" }, settings, false);
    expect([bored.counterboreDiameter, bored.counterboreDepth]).toEqual(["11", "6.4"]);
    const sunk = withSize({ ...base, size: "m6", holeType: "countersink" }, settings, false);
    expect([sunk.countersinkDiameter, sunk.countersinkAngle]).toEqual(["13.4", "90"]);
    expect(withSize({ ...base, size: "M7" }, settings, false)).toEqual({ ...base, size: "M7" });
    expect(withSize({ ...base, size: "hello" }, settings, false)).toEqual({ ...base, size: "hello" });
  });

  it("stores the standard the numbers came from and a cosmetic thread for a hole that is for a thread", () => {
    const plain = started({ size: "M6", diameter: "6.6" }).feature;
    expect(plain.standard).toEqual({ norm: "ISO 273", size: "M6", fit: "medium" });
    expect(plain.thread).toBeUndefined();
    const tapped = started({ size: "M6", threaded: true, diameter: "5" }).feature;
    expect(tapped.standard).toMatchObject({ norm: "ISO 261", size: "M6" });
    expect(tapped.thread).toMatchObject({ standard: "ISO metric", size: "M6", pitch: mmQ(1), diameter: mmQ(6), fit: "6H" });
    expect(started().feature.standard).toBeUndefined();
  });

  it("takes a fine pitch for the thread: the tap drill follows it, another size starts with its coarse pitch, and an edited step keeps it", () => {
    const base = { ...startForm({}, settings, false), size: "M12", threaded: true };
    expect(withSize(base, settings, false).diameter).toBe("10.25");
    const fine = withSize({ ...base, pitch: mmQ(1.25) }, settings, false);
    expect(fine.diameter).toBe("10.75");
    expect(withSizeText(fine, "m12").pitch).toEqual(mmQ(1.25));
    expect(withSizeText(fine, "M14").pitch).toBeNull();
    const step = started({ size: "M12", threaded: true, pitch: mmQ(1.25), diameter: "10.75" }).feature;
    expect(step.thread).toMatchObject({ size: "M12", pitch: mmQ(1.25), diameter: mmQ(12) });
    expect(formFromFeature(step, settings, false).pitch).toEqual(mmQ(1.25));
    // A pitch of no table and one that is a formula stay as they are stored.
    for (const pitch of [mmQ(1.1), { value: 1.75, unit: "mm" as const, expression: "p" }]) {
      expect(formFromFeature({ ...step, thread: { ...step.thread!, pitch } }, settings, false).pitch).toEqual(pitch);
    }
    expect(formFromFeature({ ...step, thread: { ...step.thread!, pitch: mmQ(1.75) } }, settings, false).pitch).toBeNull();
  });

  it("stores only the fields of the type and the end, and a drill point only on a blind hole", () => {
    const through = started({ holeType: "counterbore", end: "through", tip: true }).feature;
    expect(through).toMatchObject({ holeType: "counterbore", throughAll: true, counterboreDiameter: mmQ(15), counterboreDepth: mmQ(5) });
    expect(through.depth).toBeUndefined();
    expect(through.tipAngle).toBeUndefined();
    expect(through.countersinkDiameter).toBeUndefined();
    expect(started({ tip: true }).feature.tipAngle).toEqual(deg(118));
  });

  it("round-trips a step through the form, for both places", () => {
    for (const overrides of [
      { holeType: "countersink", countersinkDiameter: "14", countersinkAngle: "100", tip: true, tipAngle: "120" },
      { mode: "face", face: FACE, edge1: EDGE1, edge2: EDGE2, distance1: "12", distance2: "0", end: "through", size: "M8", diameter: "9" },
    ] as Partial<HoleForm>[]) {
      const { feature } = started(overrides);
      const form = formFromFeature(feature, settings, false);
      expect(featureFromForm(feature, form, readForm(form, ctx))).toEqual(feature);
    }
  });
});

describe("the step as a document value", () => {
  it("is appended, then replaced in place, and holds the rules of the document", () => {
    const doc = withCircle();
    const { feature } = started();
    const added = withHole(doc, feature);
    expect(last(added).id).toBe("f9");
    const wider = withHole(added, { ...feature, diameter: mmQ(12) });
    expect(wider.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect(stepProblems(added, "hole")).toEqual([]);
    expect(stepProblems(withHole(doc, { ...feature, depth: undefined }), "hole").join(" ")).toContain("neither depth nor throughAll");
    expect(stepProblems(withHole(doc, { ...feature, throughAll: true }), "hole").join(" ")).toContain("both depth and throughAll");
  });
});

describe("the commands", () => {
  it("create a hole at the centre of a sketch circle as one undo step", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", diameter: "6", depth: "8" }));
    expect(last(store.getSnapshot())).toMatchObject({
      id: r.feature,
      type: "hole",
      name: "Bohrung1",
      placement: { kind: "points", points: [CIRCLE] },
      holeType: "simple",
      diameter: mmQ(6),
      depth: mmQ(8),
      body: "b1",
    });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("start from the dialog's values", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1" }));
    expect(last(store.getSnapshot())).toMatchObject({ diameter: mmQ(10), depth: mmQ(10), holeType: "simple" });
  });

  it("take a size of the tables for the numbers, and explicit numbers win over it", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", size: "M6", holeType: "counterbore", depth: "20" }));
    expect(last(store.getSnapshot())).toMatchObject({
      holeType: "counterbore",
      diameter: mmQ(6.6),
      counterboreDiameter: mmQ(11),
      counterboreDepth: mmQ(6.4),
      standard: { norm: "ISO 273", size: "M6", fit: "medium" },
    });
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", size: "M6", fit: "coarse", diameter: "7.5" }));
    expect(last(store.getSnapshot())).toMatchObject({ diameter: mmQ(7.5), standard: { size: "M6", fit: "coarse" } });
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", size: "M8", threaded: true, throughAll: true }));
    expect(last(store.getSnapshot())).toMatchObject({ diameter: mmQ(6.75), throughAll: true, thread: { size: "M8", pitch: mmQ(1.25) } });
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", size: "M8", threaded: true, pitch: "1" }));
    expect(last(store.getSnapshot())).toMatchObject({ diameter: mmQ(7), thread: { size: "M8", pitch: { value: 1 } } });
    const before = store.getSnapshot();
    for (const wrong of [{ pitch: "1" }, { threaded: true, pitch: "8" }]) expect(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", size: "M8", ...wrong })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(before);
  });

  it("make countersunk and drill-point holes, and holes through all", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", holeType: "countersink", size: "M5", throughAll: true }));
    expect(last(store.getSnapshot())).toMatchObject({ holeType: "countersink", throughAll: true, countersinkAngle: deg(90) });
    expect(last(store.getSnapshot()).type === "hole" && (last(store.getSnapshot()) as HoleFeature).depth).toBeFalsy();
    okResult(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", tipAngle: "118 deg" }));
    expect(last(store.getSnapshot())).toMatchObject({ tipAngle: deg(118), depth: mmQ(10) });
  });

  it("make a hole on a face at two distances from two edges, the body following the face", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    okResult(await commands.run("hole.create", { face: FACE, edge1: "f2:end:l1", distance1: "12", edge2: "f2:end:l2", distance2: "15", diameter: "5" }));
    expect(last(store.getSnapshot())).toMatchObject({
      placement: { kind: "face", face: FACE, edge1: EDGE1, distance1: mmQ(12), edge2: EDGE2, distance2: mmQ(15) },
      body: "b1",
      diameter: mmQ(5),
    });
  });

  it("refuse bad places, bodies and values without changing the document", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    const before = store.getSnapshot();
    const at = [{ sketch: "f5", curve: "c5" }];
    expect(await commands.run("hole.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "points", code: "required" }] } } });
    expect(await commands.run("hole.create", { points: at })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "body", code: "required" }] } } });
    expect(await commands.run("hole.create", { points: at, body: "b9" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await commands.run("hole.create", { points: at, face: FACE, body: "b1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("hole.create", { points: [{ sketch: "f5" }], body: "b1" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "onePlace" }] } } });
    expect(await commands.run("hole.create", { points: at, body: "b1", edge1: "f2:end:l1" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "faceNeeded" }] } } });
    expect(await commands.run("hole.create", { points: at, body: "b1", diameter: "0" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("hole.create", { points: at, body: "b1", throughAll: true, depth: "5" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "oneEnd" }] } } });
    expect(await commands.run("hole.create", { points: at, body: "b1", throughAll: true, tipAngle: "118" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "noTip" }] } } });
    expect(await commands.run("hole.create", { points: at, body: "b1", holeType: "counterbore", counterboreDiameter: "4", diameter: "6" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "counterboreDiameter", code: "cboreDiameter" }] } },
    });
    expect(await commands.run("hole.create", { points: at, body: "b1", threaded: true })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "size", code: "noThreadSize" }] } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "hole" ? { code: "cut_misses", message: "refused (test)" } : null) });
    store.commit(withCircle());
    const before = store.getSnapshot();
    expect(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "cut_misses" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step", async () => {
    const { commands, store } = setup();
    store.commit(withCircle());
    const made = okResult<{ feature: string }>(await commands.run("hole.create", { points: [{ sketch: "f5", curve: "c5" }], body: "b1", diameter: "6", depth: "8" }));
    const depth = undoDepth(store);
    okResult(await commands.run("hole.edit", { feature: made.feature, diameter: "8", holeType: "counterbore", counterboreDiameter: "14", counterboreDepth: "3" }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "hole")).toHaveLength(1);
    expect(last(doc)).toMatchObject({ id: made.feature, holeType: "counterbore", diameter: mmQ(8), counterboreDiameter: mmQ(14), counterboreDepth: mmQ(3), depth: mmQ(8) });
    expect(undoDepth(store)).toBe(depth + 1);
    // Back to a plain hole: the counterbore fields leave the step.
    okResult(await commands.run("hole.edit", { feature: made.feature, holeType: "simple", throughAll: true }));
    const plain = last(store.getSnapshot()) as HoleFeature;
    expect(plain).toMatchObject({ holeType: "simple", throughAll: true });
    expect(plain.counterboreDiameter).toBeUndefined();
    expect(plain.depth).toBeUndefined();
    expect(await commands.run("hole.edit", { feature: "f99", diameter: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(withCircle());
    const made = holeContextOf(model, i18n.getState().t);
    expect(made).not.toBeNull();
    const api: HoleModelApi = { startHole: () => startHoleEditor(made!), editHole: (id) => editHoleEditor(made!, id) };
    const command = new HoleCommand(api, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }

  it("opens with the start values and the choice it was given, and commits once", async () => {
    const { command, store } = make();
    command.begin({ mode: "points", points: [CIRCLE], body: "b1" });
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", form: { diameter: "10", depth: "10", holeType: "simple" }, invalid: null });
    command.setText("diameter", "6");
    command.setText("depth", "12");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot().timeline.filter((f) => f.type === "hole")).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ type: "hole", name: "Bohrung1", diameter: mmQ(6), depth: mmQ(12), body: "b1" });
  });

  it("says what is missing and does not commit before the places and the body are chosen", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState().invalid).toEqual({ kind: "noPlacement" });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    command.togglePoint(CIRCLE);
    expect(command.getState().invalid).toEqual({ kind: "noBody" });
    command.setBody("b1");
    expect(command.getState().invalid).toBeNull();
    // A second click on the same circle takes it out again.
    expect(command.togglePoint(CIRCLE)).toBe("removed");
    expect(command.getState().form?.points).toEqual([]);
    command.cancel();
    expect(store.getSnapshot().timeline.filter((f) => f.type === "hole")).toHaveLength(0);
  });

  it("shows a field that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin({ points: [CIRCLE], body: "b1" });
    command.setText("depth", "x");
    expect(command.getState().touched).toContain("depth");
    expect(Object.keys(command.getState().reading!.errors)).toEqual(["depth"]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot().timeline.filter((f) => f.type === "hole")).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
  });

  it("takes the numbers of a size and lets them be changed afterwards", async () => {
    const { command, store } = make();
    command.begin({ points: [CIRCLE], body: "b1" });
    command.setHoleType("counterbore");
    command.setSize("M6");
    expect(command.getState().form).toMatchObject({ diameter: "6.6", counterboreDiameter: "11", counterboreDepth: "6.4" });
    command.setFit("fine");
    expect(command.getState().form?.diameter).toBe("6.4");
    command.setThreaded(true);
    expect(command.getState().form?.diameter).toBe("5");
    command.setText("diameter", "5.2");
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ holeType: "counterbore", diameter: mmQ(5.2), thread: { size: "M6" } });
  });

  it("follows the face with the body, and clears the edges when another face is chosen", () => {
    const { command } = make();
    command.begin();
    command.setFace(FACE);
    command.pickEdge(EDGE1);
    command.pickEdge(EDGE2);
    expect(command.getState().form).toMatchObject({ mode: "face", face: FACE, body: "b1", edge1: EDGE1, edge2: EDGE2 });
    expect(command.getState().invalid).toBeNull();
    command.setFace({ body: "b1", face: "f2:start" });
    expect(command.getState().form).toMatchObject({ edge1: null, edge2: null });
    command.cancel();
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ points: [CIRCLE], body: "b1" });
    command.setEnd("through");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, form: { end: "through", points: [CIRCLE], body: "b1" } });
    command.setEnd("blind");
    command.setText("depth", "4");
    await command.confirm();
    expect(store.getSnapshot().timeline.filter((f) => f.type === "hole")).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ depth: mmQ(4) });
    expect((last(store.getSnapshot()) as HoleFeature).throughAll).toBeUndefined();
  });
});
