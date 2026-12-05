// The places of a pattern that are left out: which place a click on a copy means, the toggle of the dialog command, the ghost step that
// the preview holds for the places left out, and that OK writes `skipped` and Cancel writes nothing. The geometry is the engine's business (the
// stand-in engine of the command tests answers every step ok); here only names, lists and documents are looked at.
import { describe, expect, it } from "vitest";
import type { GeomRef, HalfCubeDocument, PatternFeature } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import type { ModelPreview } from "../../../app/src/model/model-sync.ts";
import { PatternCommand } from "../../../app/src/steps/pattern/pattern-command.ts";
import { draftCopies } from "../../../app/src/steps/pattern/pattern-editor.ts";
import { copiesLeft, copyOfFace, copyPlaces, facesOfCopy, ghostSkips, isCopyPlace, placeOfName, splitPlaces, toggledPlace } from "../../../app/src/steps/pattern/pattern-skip.ts";
import { defaultDraft, hostOf } from "../../../app/src/steps/pattern/pattern-start.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { setup, undoDepth } from "../commands/helpers.ts";

const xAxis: GeomRef = { kind: "originAxis", axis: "x" };
const yAxis: GeomRef = { kind: "originAxis", axis: "y" };
const zAxis: GeomRef = { kind: "originAxis", axis: "z" };
const bodies = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies);

describe("the places of a layout and their names", () => {
  it("lists the copies of a grid with the first direction fastest, never the source's own place", () => {
    expect(copyPlaces({ count1: 3, rows: 1 })).toEqual([{ index1: 1 }, { index1: 2 }]);
    expect(copyPlaces({ count1: 2, rows: 2 })).toEqual([{ index1: 1 }, { index1: 0, index2: 1 }, { index1: 1, index2: 1 }]);
    expect(isCopyPlace({ index1: 0 }, { count1: 3, rows: 1 })).toBe(false);
    expect(isCopyPlace({ index1: 3 }, { count1: 3, rows: 1 })).toBe(false);
    expect(isCopyPlace({ index1: 1, index2: 1 }, { count1: 3, rows: 1 })).toBe(false);
  });

  it("reads the place from the copy word of a persistent name, only for the step's own word", () => {
    expect(placeOfName("f3:side:l4@f5.2", "f5")).toEqual({ index1: 2 });
    expect(placeOfName("f3:side:l4@f5.2.1", "f5")).toEqual({ index1: 2, index2: 1 });
    expect(placeOfName("f3:side:l4@f5.2@f9.m", "f5")).toEqual({ index1: 2 });
    expect(placeOfName("f3:side:l4@f5.2:cap", "f5")).toEqual({ index1: 2 });
    // The source's own faces, another step's copies, a step whose id only starts like this one.
    expect(placeOfName("f3:side:l4", "f5")).toBeNull();
    expect(placeOfName("f3:side:l4@f6.2", "f5")).toBeNull();
    expect(placeOfName("f3:side:l4@f55.2", "f5")).toBeNull();
    expect(placeOfName("f3:side:l4@f5.m", "f5")).toBeNull();
  });

  it("toggles a place in the list and drops the places a grid has not, keeping each place once", () => {
    expect(toggledPlace([{ index1: 2 }], { index1: 4 })).toEqual([{ index1: 2 }, { index1: 4 }]);
    expect(toggledPlace([{ index1: 2 }, { index1: 4 }], { index1: 2 })).toEqual([{ index1: 4 }]);
    expect(splitPlaces([{ index1: 2 }, { index1: 5 }, { index1: 2 }, { index1: 1, index2: 1 }], { count1: 4, rows: 1 })).toEqual({ live: [{ index1: 2 }], stale: [{ index1: 5 }, { index1: 1, index2: 1 }] });
  });

  it("keeps one copy: leaving out the last one is refused by the count, and the ghost skips exactly the places that are not left out", () => {
    expect(copiesLeft({ count1: 3, rows: 1 }, [{ index1: 1 }], 1)).toBe(1);
    expect(copiesLeft({ count1: 3, rows: 1 }, [{ index1: 1 }, { index1: 2 }], 1)).toBe(0);
    expect(copiesLeft({ count1: 3, rows: 1 }, [{ index1: 1 }], 2)).toBe(2);
    expect(ghostSkips({ count1: 4, rows: 1 }, [{ index1: 2 }])).toEqual([{ index1: 1 }, { index1: 3 }]);
    expect(ghostSkips({ count1: 2, rows: 2 }, [{ index1: 1, index2: 1 }])).toEqual([{ index1: 1 }, { index1: 0, index2: 1 }]);
  });
});

describe("what a click on a face is", () => {
  const body = (id: string, preview: boolean, names: string[], edges: string[] = []): BodyView =>
    ({ id, preview, faces: names.map((name) => ({ name, refName: name })), edges: edges.map((name) => ({ name, refName: name })) }) as unknown as BodyView;
  const shown = [body("b1", false, ["f2:end"]), body("b7", true, ["f2:end@f5.1", "f2:side@f5.1"], ["f2:edge:x@f5.1"]), body("b8", true, ["f2:end@f9.2", "f2:side@f9.2"]), body("b9", true, ["f2:end@f5.2"])];

  it("is a copy of the step at its place, or a copy of the ghost step (a place left out), or nothing", () => {
    expect(copyOfFace({ kind: "face", bodyId: "b7", faceId: 1 }, shown, "f5", "f9")).toEqual({ place: { index1: 1 }, ghost: false });
    expect(copyOfFace({ kind: "face", bodyId: "b8", faceId: 0 }, shown, "f5", "f9")).toEqual({ place: { index1: 2 }, ghost: true });
    expect(copyOfFace({ kind: "face", bodyId: "b8", faceId: 0 }, shown, "f5", null)).toBeNull();
    expect(copyOfFace({ kind: "face", bodyId: "b1", faceId: 0 }, shown, "f5", "f9")).toBeNull();
    expect(copyOfFace({ kind: "face", bodyId: "b7", faceId: 5 }, shown, "f5", "f9")).toBeNull();
  });

  it("is the same copy when the click hits an edge of it (an edge near the pointer wins over the face under it)", () => {
    expect(copyOfFace({ kind: "edge", bodyId: "b7", edgeId: 0 }, shown, "f5", "f9")).toEqual({ place: { index1: 1 }, ghost: false });
    expect(copyOfFace({ kind: "edge", bodyId: "b7", edgeId: 3 }, shown, "f5", "f9")).toBeNull();
    expect(copyOfFace({ kind: "edge", bodyId: "b1", edgeId: 0 }, shown, "f5", "f9")).toBeNull();
  });

  it("marks every face of the copy under the pointer, in the bodies of the preview only", () => {
    expect(facesOfCopy({ index1: 1 }, "f5", shown)).toEqual([
      { kind: "face", bodyId: "b7", faceId: 0 },
      { kind: "face", bodyId: "b7", faceId: 1 },
    ]);
    expect(facesOfCopy({ index1: 2 }, "f9", shown)).toEqual([
      { kind: "face", bodyId: "b8", faceId: 0 },
      { kind: "face", bodyId: "b8", faceId: 1 },
    ]);
  });
});

describe("leaving out copies in the dialog", () => {
  /** The dialog command on a document with the box b1, and every preview document it sent (built on the committed one at the moment of sending). */
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const base = hostOf(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` });
    const previews: { doc: HalfCubeDocument; features: string[] }[] = [];
    const sync = {
      setPreview: (preview: ModelPreview) => {
        previews.push({ doc: preview.build(store.getSnapshot()), features: preview.features });
        return base.sync.setPreview(preview);
      },
      clearPreview: () => base.sync.clearPreview(),
    };
    const command = new PatternCommand({ ...base, sync }, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store, previews };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is PatternFeature => f.type === "pattern");
  const lastPreview = (previews: ReturnType<typeof make>["previews"]) => previews[previews.length - 1]!;
  /** A dialog with six places in a row, as new bodies. */
  function six() {
    const made = make();
    made.command.begin({ objects: ["b1"] });
    made.command.setReference("direction1", xAxis);
    made.command.setText("count1", "6");
    return made;
  }

  it("leaves a place out and copies it again with a click; the count of copies follows", () => {
    const { command } = six();
    expect(command.toggleSkipped({ index1: 2 })).toBe("skipped");
    expect(command.getState().skipped).toEqual([{ index1: 2 }]);
    expect(command.toggleSkipped({ index1: 4 })).toBe("skipped");
    expect(command.getState().skipped).toEqual([{ index1: 2 }, { index1: 4 }]);
    expect(draftCopies({ ...defaultDraft({ objects: ["b1"] }), count1: { value: 6 }, skipped: command.getState().skipped })).toBe(3);
    expect(command.toggleSkipped({ index1: 2 })).toBe("copied");
    expect(command.getState().skipped).toEqual([{ index1: 4 }]);
    command.clearSkipped();
    expect(command.getState().skipped).toEqual([]);
    command.cancel();
  });

  it("refuses the source's own place, a place the layout has not and the last copy, and changes nothing then", () => {
    const { command } = six();
    expect(command.toggleSkipped({ index1: 0 })).toBe("refused");
    expect(command.toggleSkipped({ index1: 6 })).toBe("refused");
    expect(command.toggleSkipped({ index1: 1, index2: 1 })).toBe("refused");
    for (const i of [1, 2, 3, 4]) expect(command.toggleSkipped({ index1: i })).toBe("skipped");
    expect(command.toggleSkipped({ index1: 5 })).toBe("last");
    expect(command.getState().skipped).toHaveLength(4);
    expect(command.toggleSkipped({ index1: 4 })).toBe("copied");
    command.cancel();
    expect(command.toggleSkipped({ index1: 1 })).toBe("refused");
  });

  it("writes the places in skipped[] on OK, as one undo step, and nothing on Cancel", async () => {
    const { command, store } = six();
    const depth = undoDepth(store);
    command.toggleSkipped({ index1: 2 });
    command.toggleSkipped({ index1: 4 });
    command.toggleSkipped({ index1: 4 });
    command.toggleSkipped({ index1: 3 });
    // Nothing is in the document before OK: not the step, not a body.
    expect(steps(store)).toHaveLength(0);
    expect(undoDepth(store)).toBe(depth);
    await command.confirm();
    expect(steps(store)).toMatchObject([{ count1: { value: 6 }, skipped: [{ index1: 2 }, { index1: 3 }] }]);
    expect(undoDepth(store)).toBe(depth + 1);
    // No ghost step and no body of it in the document: 6 places - the source - 2 left out = 3 new bodies.
    expect(store.getSnapshot().timeline.filter((f) => f.type === "pattern")).toHaveLength(1);
    expect(bodies(store.getSnapshot()).filter((b) => b.createdBy === steps(store)[0]!.id)).toHaveLength(3);

    // Cancelled, a toggle leaves the document as it was.
    const before = store.getSnapshot();
    command.edit(steps(store)[0]!.id);
    expect(command.getState().skipped).toEqual([{ index1: 2 }, { index1: 3 }]);
    command.toggleSkipped({ index1: 2 });
    command.toggleSkipped({ index1: 5 });
    command.cancel();
    expect(store.getSnapshot()).toBe(before);
    expect(command.getState().phase).toBe("idle");
  });

  it("drops a place that no longer exists when the count shrinks, and the count of copies follows", () => {
    const { command } = six();
    command.toggleSkipped({ index1: 2 });
    command.toggleSkipped({ index1: 5 });
    command.setText("count1", "4");
    expect(command.getState().skipped).toEqual([{ index1: 2 }]);
    // A second row goes away with its direction: its places are dropped too.
    command.setReference("direction2", yAxis);
    command.setText("count2", "2");
    expect(command.toggleSkipped({ index1: 1, index2: 1 })).toBe("skipped");
    command.setReference("direction2", null);
    expect(command.getState().skipped).toEqual([{ index1: 2 }]);
    command.cancel();
  });

  it("does not lose a place while a count is typed digit by digit: it comes back when the count has it again, and not after another layout", () => {
    const { command } = six();
    command.toggleSkipped({ index1: 5 });
    command.setText("count1", "2");
    expect(command.getState().skipped).toEqual([]);
    command.setText("count1", "20");
    expect(command.getState().skipped).toEqual([{ index1: 5 }]);
    // A text that is no count keeps the list as it is.
    command.setText("count1", "x");
    expect(command.getState().skipped).toEqual([{ index1: 5 }]);
    command.setText("count1", "3");
    expect(command.getState().skipped).toEqual([]);
    command.setLayout("circular");
    command.setText("count1", "20");
    expect(command.getState().skipped).toEqual([]);
    command.cancel();
  });

  it("previews the places left out as a ghost step right before the step: new bodies at exactly those places, never in the committed document", () => {
    const { command, store, previews } = six();
    // Nothing is left out: no ghost.
    expect(lastPreview(previews).doc.timeline.filter((f) => f.type === "pattern")).toHaveLength(1);
    expect(command.getState()).toMatchObject({ ghostId: null, ghostBodies: [] });
    command.toggleSkipped({ index1: 2 });
    command.toggleSkipped({ index1: 4 });
    const { doc, features } = lastPreview(previews);
    const patterns = doc.timeline.filter((f): f is PatternFeature => f.type === "pattern");
    const { featureId, ghostId, ghostBodies } = command.getState();
    expect(patterns.map((f) => f.id)).toEqual([ghostId, featureId]);
    expect(features).toEqual([featureId, ghostId]);
    const [ghost, real] = patterns as [PatternFeature, PatternFeature];
    // The step skips what is left out; the ghost skips every other copy, so it copies exactly those places, as new bodies of the same objects.
    expect(real.skipped).toEqual([{ index1: 2 }, { index1: 4 }]);
    expect(ghost).toMatchObject({ operation: "newBody", objects: ["b1"], count1: { value: 6 }, layout: "rectangular", direction1: xAxis, spacing1: { value: 10, unit: "mm" } });
    expect(ghost.skipped).toEqual([{ index1: 1 }, { index1: 3 }, { index1: 5 }]);
    expect(ghostBodies).toHaveLength(2);
    expect(bodies(doc).filter((b) => b.createdBy === ghostId).map((b) => b.id)).toEqual(ghostBodies);
    expect(bodies(doc).filter((b) => b.createdBy === featureId)).toHaveLength(3);
    // The committed document knows neither the step nor the ghost, nor a body of either.
    expect(steps(store)).toHaveLength(0);
    expect(bodies(store.getSnapshot()).map((b) => b.id)).toEqual(["b1"]);
    command.cancel();
  });

  it("puts the ghost before the step also when an existing step is edited", async () => {
    const { command, store, previews } = six();
    await command.confirm();
    const id = steps(store)[0]!.id;
    command.edit(id);
    command.toggleSkipped({ index1: 3 });
    const patterns = lastPreview(previews).doc.timeline.filter((f) => f.type === "pattern");
    expect(patterns.map((f) => f.id)).toEqual([command.getState().ghostId, id]);
    command.cancel();
  });

  it("works around an axis and with two rows: the ghost reads the same grid", () => {
    const { command, previews } = make();
    command.begin({ objects: ["b1"], layout: "circular" });
    command.setReference("axis", zAxis);
    command.setText("count1", "5");
    command.toggleSkipped({ index1: 3 });
    let ghost = lastPreview(previews).doc.timeline.find((f) => f.type === "pattern" && f.id === command.getState().ghostId) as PatternFeature;
    expect(ghost).toMatchObject({ layout: "circular", axis: zAxis, operation: "newBody" });
    expect(ghost.skipped).toEqual([{ index1: 1 }, { index1: 2 }, { index1: 4 }]);
    command.cancel();

    command.begin({ objects: ["b1"] });
    command.setReference("direction1", xAxis);
    command.setReference("direction2", yAxis);
    command.setText("count1", "2");
    command.setText("count2", "2");
    expect(command.toggleSkipped({ index1: 1, index2: 1 })).toBe("skipped");
    ghost = lastPreview(previews).doc.timeline.find((f) => f.type === "pattern" && f.id === command.getState().ghostId) as PatternFeature;
    expect(ghost.skipped).toEqual([{ index1: 1 }, { index1: 0, index2: 1 }]);
    command.cancel();
  });
});
