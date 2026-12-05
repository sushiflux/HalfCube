// Findings of the app review against the real native engine: a move whose pattern copy is held by a tangency is refused before the solver
// is asked (H1a) and, without that check, after it (H1b); a blend from one end of a curve to its other end (N10). Skipped, with the reason in the
// name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Quantity, SketchData } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { ModifyModule } from "../../../app/src/model/sketch-modify.ts";
import move from "../../../app/src/model/sketch-modify/move.ts";
import { modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import { chooseElements, movePoints, moveMotion } from "../../../app/src/model/sketch-transform.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "./real-engine-link.ts";

const mm = (value: number): Quantity => ({ value, unit: "mm" });
const deg = (value: number): Quantity => ({ value, unit: "deg" });

/** The case of the review: circle c1 is the source of a rectangular pattern, its copy c2 lies 20 mm on and is tangent to the fixed line l9. */
function patternTangent(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p8", x: -50, y: -10 },
      { id: "p9", x: 50, y: -10 },
    ],
    lines: [{ id: "l9", p1: "p8", p2: "p9", construction: false }],
    circles: [
      { id: "c1", center: "p1", radius: 10, construction: false },
      { id: "c2", center: "p2", radius: 10, construction: false },
    ],
    constraints: [
      { id: "k1", kind: "fix", refs: ["l9"] },
      { id: "k2", kind: "tangent", refs: ["c2", "l9"] },
    ],
    patterns: [{ id: "m1", kind: "rectangular", sources: ["c1"], count1: 2, direction1: deg(0), spacing1: mm(20), instances: [{ index: [1, 0], copies: ["c2"] }] }],
  };
}

describeUnless(skipUnlessNativeRelease, "review findings against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  async function open(sketch: SketchData, modifiers?: (id: string) => ModifyModule | undefined) {
    const store = new DocumentStore(document(sketch));
    const editor = await SketchEditorImpl.open({ link: realLink(engine), store, ...(modifiers ? { modifiers } : {}) }, "f1", () => undefined, {});
    const now = (): SketchData => sketchFeature(store.getSnapshot(), "f1")!.sketch;
    const modify = (id: string, input: unknown): Promise<EditOutcome> => (editor as unknown as { modify(id: string, input: unknown): Promise<EditOutcome> }).modify(id, input);
    return { store, editor, now, modify };
  }

  it("H1a: moving the source 5 mm up is refused naming the tangency of its copy; the circle keeps its place and its radius", async () => {
    const s = await open(patternTangent());
    expect(s.editor.getView().status).toBe("solved");
    const before = s.store.getSnapshot();
    expect(await s.modify("move", { ids: ["c1"], dx: 0, dy: 5 })).toMatchObject({ ok: false, reason: "invalid", code: "moveBound", params: { name: "k2" } });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.now().circles.find((c) => c.id === "c1")!.radius).toBe(10);
    // Along the line the copy stays tangent: the move goes through and both circles arrive.
    expect(await s.modify("move", { ids: ["c1"], dx: 7, dy: 0 })).toEqual({ ok: true });
    const at = (id: string) => s.now().points.find((p) => p.id === id)!;
    expect([at("p1").x, at("p1").y, at("p2").x, at("p2").y].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([7, 0, 27, 0]);
  });

  it("H1b: without the check before solving, the check after it refuses the same move (the solver did not leave c1 where it was put)", async () => {
    // The move module without its check before solving: only the check after solving (verify) stands between the solver and the document.
    const unchecked = {
      ...move,
      apply: (draft, input) => {
        const i = input as { ids: string[]; dx: number; dy: number };
        movePoints(draft.sketch, chooseElements(draft.sketch, i.ids, "move"), moveMotion([0, 0], 0, i.dx, i.dy));
      },
    } as ModifyModule;
    const s = await open(patternTangent(), (id) => (id === "move" ? unchecked : modifyModule(id as "move")));
    const before = s.store.getSnapshot();
    expect(await s.modify("move", { ids: ["c1"], dx: 0, dy: 5 })).toMatchObject({ ok: false, reason: "invalid", code: "moveBound", params: { name: "k2" } });
    expect(s.store.getSnapshot()).toBe(before);
    expect(s.store.canUndo).toBe(false);
  });

  it("N10: a blend from one end of an arc to its other end is refused, the sketch stays", async () => {
    const s = await open({
      points: [{ id: "o", x: 0, y: 0 }, { id: "a", x: 10, y: 0 }, { id: "b", x: 0, y: 10 }],
      lines: [],
      circles: [],
      arcs: [{ id: "r1", center: "o", start: "a", end: "b", construction: false }],
      constraints: [],
    });
    const out = await s.modify("blend", { a: "r1", endA: "start", b: "r1", endB: "end" });
    expect(out).toMatchObject({ ok: false, reason: "invalid", code: "blendSameCurve" });
    expect(s.store.canUndo).toBe(false);
  });
});
