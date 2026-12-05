// The cuts of model/curve-cuts.ts: the engine's answer kept once per sketch state, the curve under the pointer, and the pieces trim, break and
// extend hand to curve-rewrite.ts, worked out locally from answers written in the exact form of the protocol (CurveCuts, CurveCut,
// CurveExtensionHit). The last block asks the real native engine for the cuts and trims with them (skipped when the build is missing).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { CurveCuts } from "../../../app/src/engine/generated/protocol.ts";
import {
  breakPieces,
  CurveCutsCache,
  curveUnderPointer,
  cutsOf,
  dividingCuts,
  extendPieces,
  extensionHit,
  nearerEnd,
  pieceAround,
  trimPieces,
} from "../../../app/src/model/curve-cuts.ts";
import { curveGeometry } from "../../../app/src/model/curve-pieces.ts";
import { splitCurve, type SplitInput } from "../../../app/src/model/curve-rewrite.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { CurveOpsOutcome } from "../../../app/src/model/editors.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import type { ModifyModule } from "../../../app/src/model/sketch-modify.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "./real-engine-link.ts";

/** l1 from (0,0) to (20,0), crossed by l2 (x = 5) and l3 (x = 15); circle c1 (r 4 about (10,0)) crosses l1 at x = 6 and 14; l4 stops at x = 5 above. */
function sketch(): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p3", x: 5, y: -5 },
      { id: "p4", x: 5, y: 5 },
      { id: "p5", x: 15, y: -5 },
      { id: "p6", x: 15, y: 5 },
      { id: "c", x: 10, y: 0 },
      { id: "p7", x: 0, y: 3 },
      { id: "p8", x: 2, y: 3 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
      { id: "l3", p1: "p5", p2: "p6", construction: false },
      { id: "l4", p1: "p7", p2: "p8", construction: false },
    ],
    circles: [{ id: "c1", center: "c", radius: 4, construction: false }],
    constraints: [],
  };
}

/** The engine's answer for l1 and c1, as sketch.curveOps (op cuts) sends it: sorted by t, with the kind of each place. */
const l1Cuts: CurveCuts = {
  curve: "l1",
  cuts: [
    { t: 0.25, x: 5, y: 0, with: "l2", kind: "cross" },
    { t: 0.3, x: 6, y: 0, with: "c1", kind: "cross" },
    { t: 0.7, x: 14, y: 0, with: "c1", kind: "cross" },
    { t: 0.75, x: 15, y: 0, with: "l3", kind: "cross" },
  ],
  extensions: [],
};
const c1Cuts: CurveCuts = {
  curve: "c1",
  cuts: [
    { t: 0, x: 14, y: 0, with: "l1", kind: "cross" },
    { t: Math.PI, x: 6, y: 0, with: "l1", kind: "cross" },
  ],
};
const l4Cuts: CurveCuts = {
  curve: "l4",
  cuts: [],
  extensions: [
    { end: "end", t: 2.5, x: 5, y: 3, with: "l2" },
    { end: "end", t: 7.5, x: 15, y: 3, with: "l3" },
  ],
};

describe("the answer per sketch state", () => {
  const ok = (value: CurveCuts[]): CurveOpsOutcome<CurveCuts[]> => ({ ok: true, value });

  it("asks once per state, also while the first question runs; a new state asks again and forgets the old answer", async () => {
    const cache = new CurveCutsCache();
    const a = {};
    const b = {};
    let asked = 0;
    const ask = async () => {
      asked += 1;
      return ok([l1Cuts]);
    };
    expect(cache.current(a)).toBeNull();
    const first = cache.get(a, ask);
    const again = cache.get(a, ask);
    expect(again).toBe(first);
    expect(await first).toEqual(ok([l1Cuts]));
    expect(cache.current(a)).toEqual([l1Cuts]);
    await cache.get(a, ask);
    expect(asked).toBe(1);
    await cache.get(b, ask);
    expect(asked).toBe(2);
    expect(cache.current(a)).toBeNull();
    cache.clear();
    expect(cache.current(b)).toBeNull();
  });

  it("a late answer for an old state is not kept for the new one", async () => {
    const cache = new CurveCutsCache();
    const a = {};
    const b = {};
    let release: (v: CurveOpsOutcome<CurveCuts[]>) => void = () => undefined;
    const slow = cache.get(a, () => new Promise((r) => (release = r)));
    await cache.get(b, async () => ok([c1Cuts]));
    release(ok([l1Cuts]));
    await slow;
    expect(cache.current(b)).toEqual([c1Cuts]);
  });

  it("an engine failure (an answer or a throw) is not kept: the next question asks again; a problem of the sketch is", async () => {
    const cache = new CurveCutsCache();
    const a = {};
    let asked = 0;
    const failing = async (): Promise<CurveOpsOutcome<CurveCuts[]>> => {
      asked += 1;
      return { ok: false, reason: "engine", error: new Error("gone") };
    };
    expect((await cache.get(a, failing)).ok).toBe(false);
    await cache.get(a, failing);
    expect(asked).toBe(2);
    const thrown = await cache.get(a, () => Promise.reject(new Error("boom")));
    expect(thrown).toMatchObject({ ok: false, reason: "engine" });
    const problem = async (): Promise<CurveOpsOutcome<CurveCuts[]>> => {
      asked += 1;
      return { ok: false, reason: "problem", problem: { code: "SKETCH-001", message: "x" } as never };
    };
    const k = {};
    await cache.get(k, problem);
    await cache.get(k, problem);
    expect(asked).toBe(3);
    expect(cache.current(k)).toBeNull();
  });

  it("finds a curve's entry", () => {
    expect(cutsOf([l1Cuts, c1Cuts], "c1")).toBe(c1Cuts);
    expect(cutsOf([l1Cuts], "l9")).toBeNull();
  });
});

describe("the curve under the pointer", () => {
  it("the nearest curve within the distance, with its parameter as CurveCut.t", () => {
    const s = sketch();
    expect(curveUnderPointer(s, [10, 0.3], 1)).toMatchObject({ curve: "l1", t: 0.5 });
    const onCircle = curveUnderPointer(s, [10, 4.2], 1)!;
    expect(onCircle.curve).toBe("c1");
    expect(onCircle.t).toBeCloseTo(Math.PI / 2, 12);
    expect(curveUnderPointer(s, [10, 10], 1)).toBeNull();
    expect(curveUnderPointer(s, [10, 0.3], 1, { only: (id) => id !== "l1" })).toBeNull();
  });

  it("projected curves only when asked", () => {
    const s = {
      ...sketch(),
      projected: { points: [{ id: "@vertex:a", x: 0, y: -1 }, { id: "@vertex:b", x: 20, y: -1 }], lines: [{ id: "@edge:e1", p1: "@vertex:a", p2: "@vertex:b" }], circles: [], arcs: [] },
    };
    expect(curveUnderPointer(s, [10, -0.8], 0.5)).toBeNull();
    expect(curveUnderPointer(s, [10, -0.8], 0.5, { projected: true })).toMatchObject({ curve: "@edge:e1", t: 0.5 });
  });
});

describe("pieces between cuts", () => {
  it("the dividing cuts: one per place, not the ends of an open curve, not the curve itself when another curve is there", () => {
    const s = sketch();
    const g = curveGeometry(s, "l1")!;
    const entry: CurveCuts = {
      curve: "l1",
      cuts: [
        { t: 0, x: 0, y: 0, with: "l9", kind: "end" },
        { t: 0.25, x: 5, y: 0, with: "l1", kind: "cross" },
        { t: 0.25, x: 5, y: 0, with: "l2", kind: "cross" },
        { t: 0.25 + 1e-12, x: 5, y: 0, with: "l5", kind: "cross" },
        { t: 1, x: 20, y: 0, with: "l8", kind: "end" },
      ],
    };
    expect(dividingCuts(g, entry).map((c) => [c.t, c.with])).toEqual([[0.25, "l2"]]);
  });

  it("trim on a line: the pieces on both sides of the clicked one, each end held to the curve that cuts it", () => {
    const s = sketch();
    expect(pieceAround(s, l1Cuts, 0.5)).toMatchObject({ index: 2, from: { at: "cut", t: 0.3, boundary: "c1" }, to: { at: "cut", t: 0.7, boundary: "c1" } });
    expect(trimPieces(s, l1Cuts, 0.5)).toEqual([
      { from: { at: "start" }, to: { at: "cut", t: 0.3, boundary: "c1" } },
      { from: { at: "cut", t: 0.7, boundary: "c1" }, to: { at: "end" } },
    ]);
    // The end piece: only what lies before it stays.
    expect(trimPieces(s, l1Cuts, 0.9)).toEqual([{ from: { at: "start" }, to: { at: "cut", t: 0.75, boundary: "l3" } }]);
    expect(trimPieces(s, l1Cuts, 0.1)).toEqual([{ from: { at: "cut", t: 0.25, boundary: "l2" }, to: { at: "end" } }]);
  });

  it("an end point of the other curve on the cut is named as the cut's point", () => {
    const s = sketch();
    const entry: CurveCuts = { curve: "l1", cuts: [{ t: 0.5, x: 10, y: 0, with: "lT", kind: "end" }] };
    s.points.push({ id: "pt", x: 10, y: 0 }, { id: "pu", x: 10, y: 8 });
    s.lines.push({ id: "lT", p1: "pt", p2: "pu", construction: false });
    expect(trimPieces(s, entry, 0.8)).toEqual([{ from: { at: "start" }, to: { at: "cut", t: 0.5, point: "pt", boundary: "lT" } }]);
  });

  it("nothing cuts the curve: no piece (trimNoCut)", () => {
    expect(trimPieces(sketch(), { curve: "l4", cuts: [] }, 0.5)).toBeNull();
    expect(breakPieces(sketch(), { curve: "l4", cuts: [] }, 0.5)).toBeNull();
  });

  it("trim on a circle: the rest from the cut after the clicked piece round to the one before it; one cut only leaves nothing", () => {
    const s = sketch();
    // Clicked above (pi/2): the lower half stays, from pi round to 0.
    expect(trimPieces(s, c1Cuts, Math.PI / 2)).toEqual([{ from: { at: "cut", t: Math.PI, boundary: "l1" }, to: { at: "cut", t: 0, boundary: "l1" } }]);
    // Clicked below: across the seam.
    expect(trimPieces(s, c1Cuts, -Math.PI / 2)).toEqual([{ from: { at: "cut", t: 0, boundary: "l1" }, to: { at: "cut", t: Math.PI, boundary: "l1" } }]);
    expect(trimPieces(s, { curve: "c1", cuts: [c1Cuts.cuts[0]!] }, 1)).toBeNull();
  });

  it("break: the clicked piece becomes its own curve, the start keeps the id; on a circle the clicked piece keeps it", () => {
    const s = sketch();
    expect(breakPieces(s, l1Cuts, 0.5)).toEqual({
      pieces: [
        { from: { at: "start" }, to: { at: "cut", t: 0.3, boundary: "c1" } },
        { from: { at: "cut", t: 0.3, boundary: "c1" }, to: { at: "cut", t: 0.7, boundary: "c1" } },
        { from: { at: "cut", t: 0.7, boundary: "c1" }, to: { at: "end" } },
      ],
      keep: 0,
    });
    expect(breakPieces(s, c1Cuts, Math.PI / 2)).toEqual({
      pieces: [
        { from: { at: "cut", t: 0, boundary: "l1" }, to: { at: "cut", t: Math.PI, boundary: "l1" } },
        { from: { at: "cut", t: Math.PI, boundary: "l1" }, to: { at: "cut", t: 0, boundary: "l1" } },
      ],
      keep: 0,
    });
  });

  it("extend: the nearer end, the nearest hit beyond it, one piece from the other end to the hit", () => {
    const s = sketch();
    const g = curveGeometry(s, "l4")!;
    expect(nearerEnd(g, [1.8, 3])).toBe("end");
    expect(nearerEnd(g, [0.2, 3])).toBe("start");
    expect(nearerEnd(curveGeometry(s, "c1")!, [10, 4])).toBeNull();
    expect(extensionHit(l4Cuts, "end")).toMatchObject({ with: "l2", t: 2.5 });
    expect(extensionHit(l4Cuts, "start")).toBeNull();
    expect(extendPieces(s, l4Cuts, "end")).toEqual([{ from: { at: "start" }, to: { at: "cut", t: 2.5, boundary: "l2" } }]);
    expect(extendPieces(s, l4Cuts, "start")).toBeNull();
    expect(extendPieces(s, c1Cuts, "end")).toBeNull();
  });

});

// ---------------------------------------------------------------------------------------------------------------------

const trimModule = { id: "trim", step: "trim", apply: (draft: unknown, input: unknown) => void splitCurve(draft as never, input as SplitInput) } as unknown as ModifyModule;

describeUnless(skipUnlessNativeRelease, "cuts and trim against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  it("the engine's cuts are kept per state; trimming l1 between the circle's cuts is solved, and the cache asks again after it", async () => {
    const s = sketch();
    s.constraints = [
      { id: "k1", kind: "fix", refs: ["l1"] },
      { id: "k2", kind: "fix", refs: ["c1"] },
      { id: "k3", kind: "fix", refs: ["l2"] },
      { id: "k4", kind: "fix", refs: ["l3"] },
      { id: "k5", kind: "fix", refs: ["l4"] },
    ];
    const store = new DocumentStore(document(s));
    const editor = await SketchEditorImpl.open({ link: realLink(engine), store, modifiers: (id) => (id === "trim" ? trimModule : undefined) }, "f1", () => undefined);
    const cache = new CurveCutsCache();
    let asked = 0;
    const ask = () => {
      asked += 1;
      return editor.curveOps({ op: "cuts" });
    };
    const key = editor.getView();
    const out = await cache.get(key, ask);
    expect(out.ok).toBe(true);
    await cache.get(key, ask);
    expect(asked).toBe(1);
    const entry = cutsOf(cache.current(key)!, "l1")!;
    // Where the protocol says: l2 at 0.25, the circle at 0.3 and 0.7, l3 at 0.75 (t of a line from p1 to p2).
    const ts = dividingCuts(curveGeometry(s, "l1")!, entry).map((c) => [Math.round(c.t * 1e9) / 1e9, c.with]);
    expect(ts).toEqual([[0.25, "l2"], [0.3, "c1"], [0.7, "c1"], [0.75, "l3"]]);
    const c1 = cutsOf(cache.current(key)!, "c1")!;
    expect(dividingCuts(curveGeometry(s, "c1")!, c1).map((c) => Math.round(c.t * 1e9) / 1e9)).toEqual([0, Math.round(Math.PI * 1e9) / 1e9]);

    const pieces = trimPieces(s, entry, 0.5)!;
    // l1 is fixed: the new piece is fixed too, so the sketch stays determined.
    expect(await editor.modify("trim" as never, { curve: "l1", pieces } as never)).toEqual({ ok: true });
    const view = editor.getView();
    expect(view.status).toBe("solved");
    expect(view.dof).toBe(0);
    const now = sketchFeature(store.getSnapshot(), "f1")!.sketch;
    const ends = now.lines.filter((l) => l.id === "l1" || !["l2", "l3", "l4"].includes(l.id)).map((l) => [l.p1, l.p2].map((id) => view.points.find((p) => p.id === id)!.x));
    expect(ends.map((e) => e.map((x) => Math.round(x * 1e9) / 1e9))).toEqual([[0, 6], [14, 20]]);

    // A new state: the cache asks again and the trimmed l1 no longer reaches the circle's far side.
    expect(cache.current(editor.getView())).toBeNull();
    const after = await cache.get(editor.getView(), ask);
    expect(asked).toBe(2);
    expect(after.ok && cutsOf(after.value, "l1")!.cuts.some((c) => c.with === "l3")).toBe(false);
    expect(engine.schemaErrors).toEqual([]);
  });
});
