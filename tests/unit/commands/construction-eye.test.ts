// The command behind the eyes of the browser folder "Konstruktion" (construction.setVisible): one construction step, all of them, one undo step,
// no step when nothing changes, and the refusal of an id that is no construction step.
import { describe, expect, it } from "vitest";
import { constructionStepIds, withConstructionVisible } from "../../../app/src/document/construction-visible.ts";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const plane = (id: string, visible = true): ConstructionPlaneFeature => ({ id, type: "constructionPlane", name: id, component: "root", visible, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } } });
const axis = (id: string): ConstructionAxisFeature => ({ id, type: "constructionAxis", name: id, component: "root", visible: true, definition: { kind: "twoPoints", point1: { kind: "originPoint" }, point2: { kind: "originPoint" } } });

function withSteps() {
  const s = setup();
  const doc = s.store.getSnapshot();
  s.store.commit({ ...doc, timeline: [...doc.timeline, plane("f7"), axis("f8")] });
  return s;
}
const eyes = (doc: HalfCubeDocument) => doc.timeline.flatMap((f) => (f.type === "constructionPlane" || f.type === "constructionAxis" ? [[f.id, f.visible]] : []));

describe("withConstructionVisible", () => {
  const doc = { ...setup().store.getSnapshot(), timeline: [plane("f7"), axis("f8")] };

  it("sets the eye of the named steps, or of all", () => {
    expect(eyes(withConstructionVisible(doc, ["f7"], false))).toEqual([["f7", false], ["f8", true]]);
    expect(eyes(withConstructionVisible(doc, null, false))).toEqual([["f7", false], ["f8", false]]);
  });

  it("gives the same document back when nothing changes", () => {
    expect(withConstructionVisible(doc, null, true)).toBe(doc);
    expect(withConstructionVisible(doc, ["nothing"], false)).toBe(doc);
  });

  it("lists the ids of the construction steps only", () => {
    expect(constructionStepIds(doc)).toEqual(["f7", "f8"]);
  });
});

describe("construction.setVisible", () => {
  it("hides one step as one undo step and answers what happened", async () => {
    const { commands, store } = withSteps();
    const before = undoDepth(store);
    expect(okResult(await commands.run("construction.setVisible", { steps: ["f7"], visible: false }))).toEqual({ steps: ["f7"], visible: false, changed: true });
    expect(eyes(store.getSnapshot())).toEqual([["f7", false], ["f8", true]]);
    expect(undoDepth(store)).toBe(before + 1);
    expect(okResult(await commands.run("construction.setVisible", { steps: ["f7"], visible: false }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(before + 1);
  });

  it("is the eye of the folder when it names no step: all of them in one undo step", async () => {
    const { commands, store } = withSteps();
    const before = undoDepth(store);
    expect(okResult(await commands.run("construction.setVisible", { visible: false }))).toMatchObject({ steps: ["f7", "f8"], changed: true });
    expect(eyes(store.getSnapshot())).toEqual([["f7", false], ["f8", false]]);
    expect(undoDepth(store)).toBe(before + 1);
    await commands.run("construction.setVisible", { visible: true });
    expect(eyes(store.getSnapshot())).toEqual([["f7", true], ["f8", true]]);
  });

  it("refuses an id that is no construction step, and changes nothing", async () => {
    const { commands, store } = withSteps();
    const doc = store.getSnapshot();
    expect(await commands.run("construction.setVisible", { steps: ["f1"], visible: false })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(doc);
  });

  it("checks its parameters and is listed", async () => {
    const { commands } = withSteps();
    expect(await commands.run("construction.setVisible", { steps: [], visible: false })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("construction.setVisible", { steps: ["f7"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(commands.list().some((c) => c.id === "construction.setVisible")).toBe(true);
  });
});
