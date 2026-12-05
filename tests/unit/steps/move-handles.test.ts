// The host side of the arrows and rings of the move command: the algebra of a motion about the pivot, the data handed to the view, and one
// drag against a fake seam (what it writes while it runs, what it puts back on cancel). The matrices it writes must pass the step's own rigid check.
import { describe, expect, it } from "vitest";
import { rigidMatrixFault } from "../../../app/src/document/kinds/move.ts";
import {
  boundsOf,
  centreOf,
  HandleDrag,
  handlesDataOf,
  IDENTITY3,
  isIdentityRotation,
  matrixOfMotion,
  motionOfDraft,
  orthonormalise,
  rotationAbout,
  sameMotion,
  startBoxesOf,
  startBoxOf,
  unionOf,
  withOffset,
  withTurn,
  type HandleMotion,
  type HandleSeam,
} from "../../../app/src/steps/move/handles.ts";
import type { Bounds, Vec3 } from "../../../app/src/viewport/math.ts";

const box = (min: Vec3, max: Vec3): Bounds => ({ min, max });
const unit = box([0, 0, 0], [10, 20, 30]);
const PIVOT: Vec3 = [5, 10, 15];

/** Applies a 3 x 4 matrix in rows to a point. */
const through = (m: readonly number[], p: Vec3): Vec3 => [m[0]! * p[0] + m[1]! * p[1] + m[2]! * p[2] + m[3]!, m[4]! * p[0] + m[5]! * p[1] + m[6]! * p[2] + m[7]!, m[8]! * p[0] + m[9]! * p[1] + m[10]! * p[2] + m[11]!];
const near = (a: Vec3, b: Vec3) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));
const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/**
 * A seam that keeps what the dialog would hold: the motion as numbers, and the three fields as texts (a field the handles never wrote keeps its text, a
 * formula for instance, exactly as the real command does).
 */
function fakeSeam(start: HandleMotion, texts: Record<"x" | "y" | "z", string> = { x: String(start.vector[0]), y: String(start.vector[1]), z: String(start.vector[2]) }) {
  const state = { motion: start as HandleMotion | null, texts: { ...texts }, writes: [] as string[], keys: [] as string[][] };
  const seam: HandleSeam = {
    handleMotion: () => state.motion,
    captureHandleForm: () => ({ motion: state.motion, texts: { ...state.texts } }),
    restoreHandleForm: (snapshot) => {
      const s = snapshot as { motion: HandleMotion | null; texts: Record<"x" | "y" | "z", string> };
      state.motion = s.motion;
      state.texts = { ...s.texts };
      state.writes.push("restore");
    },
    setTranslation: (v) => {
      const now = state.motion?.vector ?? [0, 0, 0];
      state.motion = { kind: "translate", vector: [v.x ?? now[0], v.y ?? now[1], v.z ?? now[2]], matrix: state.motion?.matrix ?? [] };
      for (const key of ["x", "y", "z"] as const) if (v[key] !== undefined) state.texts[key] = String(v[key]);
      state.keys.push(Object.keys(v));
      state.writes.push("translate");
    },
    setFree: (matrix) => {
      state.motion = { kind: "free", vector: state.motion?.vector ?? [0, 0, 0], matrix };
      state.writes.push("free");
    },
  };
  return { seam, state };
}

const translating = (v: [number, number, number]): HandleMotion => ({ kind: "translate", vector: v, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] });

describe("the algebra of a motion about the pivot", () => {
  it("turns right-handed about each world axis", () => {
    const x = rotationAbout(0, Math.PI / 2);
    expect([x[0], x[4], x[5], x[7], x[8]].map((v) => Math.round(v!))).toEqual([1, 0, -1, 1, 0]);
    const z = rotationAbout(2, Math.PI / 2);
    // X axis goes to Y when turned a quarter about Z.
    expect([z[0]! * 1, z[3]! * 1].map((v) => Math.round(v))).toEqual([0, 1]);
  });

  it("keeps the rows orthonormal after many compositions", () => {
    let r = IDENTITY3;
    for (let i = 0; i < 500; i++) r = withTurn({ rotation: r, offset: [0, 0, 0] }, (i % 3) as 0 | 1 | 2, 0.37).rotation;
    const m = matrixOfMotion({ rotation: r, offset: [1, 2, 3] }, PIVOT);
    expect(rigidMatrixFault(m)).toBe("");
    const o = orthonormalise([1, 0.0001, 0, 0, 1, 0, 0, 0, 1]);
    expect(Math.hypot(o[0]!, o[1]!, o[2]!)).toBeCloseTo(1, 12);
    expect(o[0]! * o[3]! + o[1]! * o[4]! + o[2]! * o[5]!).toBeCloseTo(0, 12);
  });

  it("writes the matrix as [R | c - R c + d], so the pivot goes to the pivot plus the offset", () => {
    const motion = withTurn({ rotation: IDENTITY3, offset: [7, -2, 4] }, 2, 1.1);
    const m = matrixOfMotion(motion, PIVOT);
    near(through(m, PIVOT), [PIVOT[0] + 7, PIVOT[1] - 2, PIVOT[2] + 4]);
    expect(rigidMatrixFault(m)).toBe("");
  });

  it("reads a matrix back to the motion it was written from", () => {
    const motion = withTurn({ rotation: IDENTITY3, offset: [3, 4, 5] }, 0, 0.8);
    const m = matrixOfMotion(motion, PIVOT);
    const back = motionOfDraft({ kind: "free", vector: [0, 0, 0], matrix: m }, PIVOT)!;
    expect(sameMotion(back, motion, 1e-9)).toBe(true);
  });

  it("shows a translation as no turn and refuses the kinds the handles cannot show", () => {
    const t = motionOfDraft(translating([1, 2, 3]), PIVOT)!;
    expect(isIdentityRotation(t.rotation)).toBe(true);
    expect(t.offset).toEqual([1, 2, 3]);
    expect(motionOfDraft({ kind: "rotate", vector: [0, 0, 0], matrix: [] }, PIVOT)).toBeNull();
    expect(motionOfDraft({ kind: "pointToPoint", vector: [0, 0, 0], matrix: [] }, PIVOT)).toBeNull();
    expect(motionOfDraft({ kind: "free", vector: [0, 0, 0], matrix: [1, 2] }, PIVOT)).toBeNull();
  });
});

describe("the data for the view", () => {
  it("is the union of the boxes with the pivot at its centre", () => {
    const u = unionOf([unit, box([-4, 5, 0], [2, 8, 50])])!;
    expect(u).toEqual({ min: [-4, 0, 0], max: [10, 20, 50] });
    expect(centreOf(u)).toEqual([3, 10, 25]);
    expect(unionOf([])).toBeNull();
  });

  it("converts the engine's corners and takes a translation back for a step that is being edited", () => {
    expect(boundsOf({ min: { x: 1, y: 2, z: 3 }, max: { x: 4, y: 5, z: 6 } })).toEqual({ min: [1, 2, 3], max: [4, 5, 6] });
    expect(startBoxOf(unit, null)).toBe(unit);
    expect(startBoxOf(box([10, 0, 0], [20, 20, 30]), translating([10, 0, 0]))).toEqual({ min: [0, 0, 0], max: [10, 20, 30] });
  });

  it("takes a free motion back too, so the pivot of a step that is opened again is where the bodies were before it", () => {
    // A box turned a quarter about Z around its own centre (5, 10, 15) and moved by d = (7, -3, 2): the engine's box of the result is the turned box.
    const motion = withOffset(withTurn({ rotation: IDENTITY3, offset: [0, 0, 0] }, 2, Math.PI / 2), [7, -3, 2]);
    const matrix = matrixOfMotion(motion, PIVOT);
    const shownBox = box([PIVOT[0] - 10 + 7, PIVOT[1] - 5 - 3, 0 + 2], [PIVOT[0] + 10 + 7, PIVOT[1] + 5 - 3, 30 + 2]);
    const free: HandleMotion = { kind: "free", vector: [0, 0, 0], matrix };
    const back = startBoxOf(shownBox, free);
    near(back.min, unit.min);
    near(back.max, unit.max);
    expect(back.max[2]).toBeCloseTo(30, 9);
    // The handles then stand on the bodies: pivot plus offset is the centre of what the view shows.
    const shown = handlesDataOf([back], free, null)!;
    near(add3(shown.pivot, shown.data.offset), centreOf(shownBox));
  });

  it("takes the shown box back only for the bodies the step moved when it was opened; a body added in the dialog is shown where it is", () => {
    const moved = translating([10, 0, 0]);
    const bodies = [
      { id: "a", bbox: { min: { x: 10, y: 0, z: 0 }, max: { x: 20, y: 20, z: 30 } } },
      { id: "b", bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 20, z: 30 } } },
    ];
    const boxes = startBoxesOf(["a", "b"], bodies, new Set(["a"]), moved);
    expect(boxes.get("a")).toEqual({ min: [0, 0, 0], max: [10, 20, 30] });
    expect(boxes.get("b")).toEqual({ min: [0, 0, 0], max: [10, 20, 30] });
    // A body the model does not show yet gets no box.
    expect(startBoxesOf(["c"], bodies, new Set(), null).size).toBe(0);
  });

  it("carries the offset, the box and whether the motion turns, and is null without a body or for a kind it cannot show", () => {
    const shown = handlesDataOf([unit], translating([1, 2, 3]), 0)!;
    expect(shown.pivot).toEqual(PIVOT);
    expect(shown.data).toMatchObject({ start: PIVOT, offset: [1, 2, 3], turned: false, dimension: 0 });
    const turned = handlesDataOf([unit], { kind: "free", vector: [0, 0, 0], matrix: matrixOfMotion(withTurn({ rotation: IDENTITY3, offset: [0, 0, 0] }, 1, 0.5), PIVOT) }, null)!;
    expect(turned.data.turned).toBe(true);
    expect(handlesDataOf([], translating([0, 0, 0]), null)).toBeNull();
    expect(handlesDataOf([unit], null, null)).toBeNull();
    expect(handlesDataOf([unit], { kind: "rotate", vector: [0, 0, 0], matrix: [] }, null)).toBeNull();
  });
});

describe("a drag", () => {
  it("of an arrow writes the total offset along its axis as a translation and leaves the other axes alone", () => {
    const { seam, state } = fakeSeam(translating([1, 2, 3]));
    const drag = HandleDrag.begin(seam, PIVOT)!;
    drag.apply({ kind: "translate", axis: 1, offset: [99, 40, 99] });
    expect(state.motion).toMatchObject({ kind: "translate", vector: [1, 40, 3] });
    expect(state.writes).toEqual(["translate"]);
  });

  it("of an arrow keeps the turn the motion has and writes a free motion", () => {
    const start = { kind: "free" as const, vector: [0, 0, 0] as [number, number, number], matrix: matrixOfMotion(withTurn({ rotation: IDENTITY3, offset: [0, 0, 0] }, 2, 0.6), PIVOT) };
    const { seam, state } = fakeSeam(start);
    const drag = HandleDrag.begin(seam, PIVOT)!;
    drag.apply({ kind: "translate", axis: 0, offset: [12, 0, 0] });
    expect(state.motion!.kind).toBe("free");
    expect(rigidMatrixFault(state.motion!.matrix)).toBe("");
    const now = motionOfDraft(state.motion!, PIVOT)!;
    const was = motionOfDraft(start, PIVOT)!;
    expect(now.offset[0]).toBeCloseTo(12, 9);
    expect(now.rotation).toEqual(was.rotation);
  });

  it("of a ring turns about the axis through the pivot from the state at the start, as a total (not added to the previous move)", () => {
    const { seam, state } = fakeSeam(translating([4, 0, 0]));
    const drag = HandleDrag.begin(seam, PIVOT)!;
    drag.apply({ kind: "rotate", axis: 2, angleDeg: 30, anchor: [0, 0, 0] });
    drag.apply({ kind: "rotate", axis: 2, angleDeg: 90, anchor: [0, 0, 0] });
    expect(state.motion!.kind).toBe("free");
    expect(rigidMatrixFault(state.motion!.matrix)).toBe("");
    // The pivot lands at the old offset: the turn is about the pivot, the offset stays.
    near(through(state.motion!.matrix, PIVOT), [PIVOT[0] + 4, PIVOT[1], PIVOT[2]]);
    // A point one unit in +X from the pivot is a quarter turn about Z away: +Y.
    near(through(state.motion!.matrix, [PIVOT[0] + 1, PIVOT[1], PIVOT[2]]), [PIVOT[0] + 4, PIVOT[1] + 1, PIVOT[2]]);
  });

  it("writes only the axis it moves: a formula in another field is left alone", () => {
    const { seam, state } = fakeSeam(translating([5, 2, 3]), { x: "Breite/2", y: "2", z: "3" });
    const drag = HandleDrag.begin(seam, PIVOT)!;
    drag.apply({ kind: "translate", axis: 2, offset: [5, 2, 40] });
    expect(state.keys).toEqual([["z"]]);
    expect(state.texts).toEqual({ x: "Breite/2", y: "2", z: "40" });
  });

  it("changes nothing for a click without a move, and for a ring turned back to 0", () => {
    const { seam, state } = fakeSeam(translating([5, 2, 3]), { x: "Breite/2", y: "2", z: "3" });
    const click = HandleDrag.begin(seam, PIVOT)!;
    click.apply({ kind: "translate", axis: 2, offset: [5, 2, 3] });
    expect(state.writes).toEqual([]);
    const ring = HandleDrag.begin(seam, PIVOT)!;
    ring.apply({ kind: "rotate", axis: 0, angleDeg: 0, anchor: [0, 0, 0] });
    expect(state.writes).toEqual([]);
    expect(state.texts.x).toBe("Breite/2");
  });

  it("gives the fields back as they were when a drag ends where it started", () => {
    const { seam, state } = fakeSeam(translating([5, 2, 3]), { x: "Breite/2", y: "2", z: "3" });
    const drag = HandleDrag.begin(seam, PIVOT)!;
    drag.apply({ kind: "translate", axis: 1, offset: [5, 9, 3] });
    expect(state.texts.y).toBe("9");
    drag.apply({ kind: "translate", axis: 1, offset: [5, 2, 3] });
    expect(state.texts).toEqual({ x: "Breite/2", y: "2", z: "3" });
  });

  it("writes all three lengths when a free motion turns into a plain translation", () => {
    const matrix = matrixOfMotion(withOffset(withTurn({ rotation: IDENTITY3, offset: [0, 0, 0] }, 2, 0.6), [5, 6, 7]), PIVOT);
    const { seam, state } = fakeSeam({ kind: "free", vector: [0, 0, 0], matrix });
    const drag = HandleDrag.begin(seam, PIVOT)!;
    // Turning the ring back by the angle the motion has leaves no turn: the motion is a translation, all three lengths are written.
    drag.apply({ kind: "rotate", axis: 2, angleDeg: (-0.6 * 180) / Math.PI, anchor: [0, 0, 0] });
    expect(state.motion!.kind).toBe("translate");
    expect([...state.keys[0]!].sort()).toEqual(["x", "y", "z"]);
  });

  it("puts the whole dialog back on cancel, formulas included", () => {
    const { seam, state } = fakeSeam(translating([5, 2, 3]), { x: "Breite/2", y: "2", z: "3" });
    const drag = HandleDrag.begin(seam, PIVOT)!;
    drag.apply({ kind: "translate", axis: 1, offset: [5, 9, 3] });
    drag.apply({ kind: "rotate", axis: 0, angleDeg: 45, anchor: [0, 0, 0] });
    drag.restore();
    expect(state.texts).toEqual({ x: "Breite/2", y: "2", z: "3" });
    expect(state.motion).toMatchObject({ kind: "translate", vector: [5, 2, 3] });
  });

  it("puts the dialog back on cancel: the kind and the numbers it had", () => {
    const first = fakeSeam(translating([1, 2, 3]));
    const a = HandleDrag.begin(first.seam, PIVOT)!;
    a.apply({ kind: "rotate", axis: 0, angleDeg: 45, anchor: [0, 0, 0] });
    expect(first.state.motion!.kind).toBe("free");
    a.restore();
    expect(first.state.motion).toMatchObject({ kind: "translate", vector: [1, 2, 3] });

    const matrix = matrixOfMotion(withOffset(withTurn({ rotation: IDENTITY3, offset: [0, 0, 0] }, 1, 0.4), [5, 6, 7]), PIVOT);
    const second = fakeSeam({ kind: "free", vector: [0, 0, 0], matrix });
    const b = HandleDrag.begin(second.seam, PIVOT)!;
    b.apply({ kind: "translate", axis: 2, offset: [0, 0, 99] });
    b.restore();
    expect(second.state.motion).toMatchObject({ kind: "free", matrix });
  });

  it("does not start where the dialog holds a kind the handles cannot show", () => {
    const { seam } = fakeSeam({ kind: "rotate", vector: [0, 0, 0], matrix: [] });
    expect(HandleDrag.begin(seam, PIVOT)).toBeNull();
    expect(HandleDrag.begin(fakeSeam(translating([0, 0, 0])).seam, PIVOT)).not.toBeNull();
  });
});
