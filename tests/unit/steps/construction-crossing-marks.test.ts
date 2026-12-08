// The crossing the construction dialog "Schnittpunkt k von n" asks the view to highlight: it is named only from a valid, current preview of the chosen
// number, and every other state (none, number too large, a reference removed, a preview on its way, the dialog closed) names nothing.
import { describe, expect, it } from "vitest";
import type { GeomRef } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { applyCrossingMarks, crossingMarksOf } from "../../../app/src/steps/construction-common/crossing-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import type { CrossingMarks } from "../../../app/src/viewport/crossing-marks.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, type FakeEngineOptions } from "../commands/helpers.ts";

const l1: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const l2: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l2" };
const plane: GeomRef = { kind: "originPlane", plane: "xy" };
const settle = () => new Promise((r) => setTimeout(r, 0));

const point = (crossings?: number): StepStatus["datum"] => ({ kind: "point", origin: { x: 1, y: 2, z: 3 }, ...(crossings !== undefined ? { crossings } : {}) });
const built = (crossings?: number, state: StepStatus["state"] = "ok"): StepStatus => ({ featureId: "f9", state, cached: false, ms: 0, datum: point(crossings) });
const view = (step: StepStatus | null, patch: Partial<{ pending: boolean; error: Error | null; invalid: string | null }> = {}) => ({ step, pending: false, error: null, invalid: null, ...patch });
const marksOf = (whichText: string, step: StepStatus | null, patch = {}, method: Parameters<typeof crossingMarksOf>[0]["method"] = "twoCurves", whichOk = true) =>
  crossingMarksOf({ method, whichText, whichOk, view: view(step, patch) });

describe("which crossing the view marks", () => {
  it("marks the point of a valid preview with the number and the count of the dialog", () => {
    expect(marksOf("2", built(3))).toEqual({ chosen: { point: [1, 2, 3], number: 2, count: 3 }, others: [] });
    expect(marksOf("1", built(1))).toEqual({ chosen: { point: [1, 2, 3], number: 1, count: 1 }, others: [] });
    expect(marksOf("1", built(2, "warning"))).toMatchObject({ chosen: { number: 1, count: 2 } });
  });

  it("marks nothing while the field is none (no crossing) or the number is too large or no number", () => {
    expect(marksOf("1", built(0))).toBeNull();
    expect(marksOf("4", built(3))).toBeNull();
    expect(marksOf("0", built(3), {}, "twoCurves", false)).toBeNull();
    expect(marksOf("abc", built(3), {}, "twoCurves", false)).toBeNull();
  });

  it("marks nothing without an answer, with a refused or count-less answer, or a datum that is no point", () => {
    expect(marksOf("1", null)).toBeNull();
    expect(marksOf("1", built())).toBeNull();
    expect(marksOf("1", { ...built(3), state: "error" })).toBeNull();
    expect(marksOf("1", { ...built(3), datum: { kind: "plane", origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 }, crossings: 3 } })).toBeNull();
  });

  it("marks nothing while a new preview is on its way, after a failed one, or at a place the step cannot have", () => {
    expect(marksOf("2", built(3), { pending: true })).toBeNull();
    expect(marksOf("2", built(3), { error: new Error("engine") })).toBeNull();
    expect(marksOf("2", built(3), { invalid: "later step" })).toBeNull();
  });

  it("marks nothing for a method without several crossings, or without a method (the dialog is closed)", () => {
    expect(marksOf("1", built(3), {}, "at")).toBeNull();
    expect(marksOf("1", built(3), {}, null)).toBeNull();
  });
});

describe("the marks along the life of the dialog", () => {
  const setup = (options: FakeEngineOptions) => {
    const engine = fakeEngine(options);
    const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    const command = new DatumCommand(model, { type: "constructionPoint", defaultName: (n) => `Punkt${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
    return command;
  };
  const crossings = (n: number): FakeEngineOptions => ({ stepExtra: (st) => (st.type === "constructionPoint" ? { datum: { kind: "point", origin: { x: 4, y: 5, z: 6 }, crossings: n } } : null) });
  const current = (command: DatumCommand) => crossingMarksOf(command.getState());

  it("follows the number: the old mark goes the moment the number changes and the new one comes with the new answer", async () => {
    const command = setup(crossings(3));
    command.begin("twoCurves");
    expect(current(command)).toBeNull();
    command.setRef("curve1", l1);
    expect(current(command)).toBeNull();
    command.setRef("curve2", l2);
    expect(current(command)).toBeNull(); // the preview is on its way
    await settle();
    expect(current(command)).toMatchObject({ chosen: { point: [4, 5, 6], number: 1, count: 3 } });
    command.setWhichText("3");
    expect(current(command)).toBeNull();
    await settle();
    expect(current(command)).toMatchObject({ chosen: { number: 3, count: 3 } });
    command.setWhichText("4");
    await settle();
    expect(current(command)).toBeNull(); // too large for three crossings
    command.setWhichText("2");
    await settle();
    expect(current(command)).toMatchObject({ chosen: { number: 2 } });
    command.cancel();
  });

  it("clears when a reference is removed, and on Cancel", async () => {
    const command = setup(crossings(2));
    command.begin("curvePlane");
    command.setRef("curve", l1);
    command.setRef("plane", plane);
    await settle();
    expect(current(command)).not.toBeNull();
    command.setRef("plane", null);
    expect(current(command)).toBeNull();
    await settle();
    expect(current(command)).toBeNull();
    command.setRef("plane", plane);
    await settle();
    expect(current(command)).not.toBeNull();
    command.cancel();
    expect(current(command)).toBeNull();
  });

  it("clears on OK", async () => {
    const command = setup(crossings(2));
    command.begin("twoCurves");
    command.setRef("curve1", l1);
    command.setRef("curve2", l2);
    await settle();
    expect(current(command)).not.toBeNull();
    expect(await command.confirm()).toBe(true);
    expect(current(command)).toBeNull();
  });
});

describe("handing the marks to the view", () => {
  it("sets them, and the cleanup of the effect (a new value, Esc, a tool change, unmount) takes them away", () => {
    const calls: (CrossingMarks | null)[] = [];
    const viewport = { setCrossingMarks: (marks: CrossingMarks | null) => void calls.push(marks) };
    const marks: CrossingMarks = { chosen: { point: [1, 2, 3], number: 2, count: 3 }, others: [] };
    const cleanup = applyCrossingMarks(viewport, marks);
    expect(calls).toEqual([marks]);
    cleanup();
    expect(calls).toEqual([marks, null]);
  });
});
