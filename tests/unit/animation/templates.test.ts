// The ready-made movements: what each one adds, where it starts (the play head, or behind what is busy), what it does with what is there already, and that there is
// no movement when there is no room.
import { describe, expect, it } from "vitest";
import {
  assemble,
  explodeAt,
  explodeOpen,
  fade,
  fadeAt,
  insertStart,
  openAndClose,
  openStretch,
  showText,
  toView,
  turntable,
  type OpenJoint,
  type TemplateInput,
} from "../../../app/src/animation/templates.ts";
import { MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVES } from "../../../app/src/document/animations.ts";
import type { AnimationMove, Joint } from "../../../app/src/document/types.ts";
import { animationOf } from "./scene.ts";

const joint = (id: string, link?: { joint: string; ratio: number }): Joint =>
  ({ id, name: id, in: "root", kind: "revolute", a: { path: ["a"] }, b: { path: ["b"] }, moves: "b", values: [0], ...(link ? { link } : {}) }) as unknown as Joint;

const inputOf = (moves: Parameters<typeof animationOf>[0] = [], head = 0, joints: Joint[] = [joint("door"), joint("drawer")]): TemplateInput => ({
  doc: { joints },
  animation: animationOf(moves),
  head,
});
const opens = (id: string, at = 0, range = { min: 0, max: 90 }): OpenJoint => ({ joint: id, index: 0, at: () => at, range });
const door = { kind: "joint" as const, joint: "door", index: 0, unit: "deg" as const, to: 90 };
const times = (moves: readonly { start: number; duration: number }[]) => moves.map((m) => [m.start, m.duration]);

describe("where a movement starts", () => {
  it("at the play head when nothing it moves runs from there on", () => {
    expect(insertStart(inputOf([], 1230), new Set(["turntable"]))).toBe(1200);
    // Another thing moving at that time is no reason to wait; neither is an earlier movement of the same thing that has ended there.
    expect(insertStart(inputOf([{ ...door, start: 0, duration: 1000 }], 500), new Set(["turntable"]))).toBe(500);
    expect(insertStart(inputOf([{ ...door, start: 0, duration: 1000 }], 1000), new Set(["joint:door:0"]))).toBe(1000);
  });

  it("half a second behind the last movement of what is busy, on the grid", () => {
    const moves = [{ ...door, start: 0, duration: 1530 }, { ...door, id: "later", start: 4000, duration: 500 }];
    expect(insertStart(inputOf(moves, 200), new Set(["joint:door:0"]))).toBe(5000);
    expect(insertStart(inputOf(moves.slice(0, 1), 200), new Set(["joint:door:0"]))).toBe(2100);
  });
});

describe("open and close", () => {
  it("goes to the farther end and back to where it was, with a rest between", () => {
    const made = openAndClose(inputOf([], 1000), [opens("door", 10)])!;
    expect(made.moves).toEqual([
      { kind: "joint", joint: "door", index: 0, to: 90, start: 1000, duration: 1500 },
      { kind: "joint", joint: "door", index: 0, to: 10, start: 3000, duration: 1500 },
    ]);
    expect([made.from, made.to]).toEqual([1000, 4500]);
    // Already open: it closes and opens again.
    expect(openAndClose(inputOf(), [opens("door", 80)])!.moves.map((m) => (m as { to: number }).to)).toEqual([0, 80]);
    expect(openAndClose(inputOf(), [opens("door", 0, { min: -120, max: 30 })])!.moves.map((m) => (m as { to: number }).to)).toEqual([-120, 0]);
  });

  it("takes the value the joint has where the movement starts, not at the play head", () => {
    const busy = inputOf([{ ...door, start: 0, duration: 1500 }], 0);
    const made = openAndClose(busy, [{ joint: "door", index: 0, at: (time) => (time >= 1500 ? 90 : 0), range: { min: 0, max: 90 } }])!;
    expect(made.from).toBe(2000);
    expect(made.moves.map((m) => (m as { to: number }).to)).toEqual([0, 90]);
  });

  it("moves several connections at the same time, linked ones once", () => {
    const linked = [joint("door"), joint("other", { joint: "door", ratio: -1 }), joint("drawer")];
    const made = openAndClose(inputOf([], 0, linked), [opens("door"), opens("other"), opens("drawer")])!;
    expect(made.moves.map((m) => [(m as { joint: string }).joint, m.start])).toEqual([["door", 0], ["door", 2000], ["drawer", 0], ["drawer", 2000]]);
  });
});

describe("explosion and assembly", () => {
  const exploded = { kind: "explode" as const, to: 1, start: 0, duration: 1000 };

  it("how far the exploded view is open follows the movements", () => {
    const input = inputOf([exploded]);
    expect([explodeAt(input.animation, 0), explodeAt(input.animation, 500), explodeAt(input.animation, 3000)]).toEqual([0, 0.5, 1]);
    // The beginning of the first movement holds before it.
    expect(explodeAt(animationOf([{ kind: "explode", from: 1, to: 0, start: 2000 }]), 0)).toBe(1);
  });

  it("opens; when it is open already, closes first", () => {
    expect(explodeOpen(inputOf())!.moves).toEqual([{ kind: "explode", to: 1, start: 0, duration: 2000 }]);
    const again = explodeOpen(inputOf([exploded], 2000))!.moves;
    expect(again.map((m) => (m as { to: number }).to)).toEqual([0, 1]);
    expect(times(again)).toEqual([[2000, 1500], [4000, 2000]]);
  });

  it("assembles from the exploded view; without one the animation begins with the parts apart", () => {
    expect(assemble(inputOf())!.moves).toEqual([{ kind: "explode", from: 1, to: 0, start: 0, duration: 3000 }]);
    expect(assemble(inputOf([exploded], 1000))!.moves).toEqual([{ kind: "explode", to: 0, start: 1000, duration: 2000 }]);
    // Closed again after an explosion: they fly out first.
    const closed = [exploded, { kind: "explode" as const, id: "shut", to: 0, start: 1000, duration: 1000 }];
    expect(assemble(inputOf(closed, 3000))!.moves.map((m) => (m as { to: number }).to)).toEqual([1, 0]);
  });
});

describe("the single movements", () => {
  it("turntable, view and text", () => {
    expect(turntable(inputOf([], 300))!.moves).toEqual([{ kind: "turntable", by: 360, start: 300, duration: 5000 }]);
    expect(toView(inputOf(), "v1")!.moves).toEqual([{ kind: "view", view: "v1", start: 0, duration: 1500 }]);
    expect(showText(inputOf(), "New text")!.moves).toEqual([{ kind: "text", text: "New text", start: 0, duration: 2500 }]);
  });

  it("fades out what is there and back in what is gone, each thing for itself", () => {
    const gone = { kind: "fade" as const, target: "drawer", hidden: true, start: 0, duration: 1000 };
    const input = inputOf([gone], 2000);
    expect(fadeAt(input.animation, "drawer", 2000)).toBe(0);
    expect(fade(input, ["door", "drawer", "door"])!.moves).toEqual([
      { kind: "fade", target: "door", hidden: true, start: 2000, duration: 1000 },
      { kind: "fade", target: "drawer", hidden: false, start: 2000, duration: 1000 },
    ]);
  });
});

describe("no room", () => {
  it("behind the longest time or with too many movements there is none", () => {
    expect(turntable(inputOf([], MAX_ANIMATION_END_MS - 1000))).toBeNull();
    const full: AnimationMove[] = Array.from({ length: MAX_ANIMATION_MOVES }, (_, i) => ({ id: `m${i}`, kind: "text", text: "a", start: 0, duration: 100 }));
    expect(fade({ doc: { joints: [] }, animation: { moves: full }, head: 0 }, ["door"])).toBeNull();
  });
});

describe("how far a joint opens", () => {
  const none = { min: -Infinity, max: Infinity };

  it("turns a quarter turn the positive way from where the model has it when it has no limit", () => {
    expect(openStretch(none, 0, "angle", 400)).toEqual({ min: 0, max: 90 });
    expect(openStretch(none, -15, "angle", 400)).toEqual({ min: -15, max: 75 });
  });

  it("slides two thirds of the moving part's length, in whole millimetres and at least one", () => {
    expect(openStretch(none, 0, "length", 391)).toEqual({ min: 0, max: 261 });
    expect(openStretch(none, 20, "length", 100)).toEqual({ min: 20, max: 87 });
    expect(openStretch(none, 0, "length", 0.3)).toEqual({ min: 0, max: 1 });
  });

  it("goes to the free side when only the lower limit is set", () => {
    expect(openStretch({ min: 0, max: Infinity }, 0, "angle", 400)).toEqual({ min: 0, max: 90 });
    expect(openStretch({ min: -30, max: Infinity }, 0, "length", 150)).toEqual({ min: 0, max: 100 });
  });

  it("goes to the free side when the only upper limit is where the joint rests", () => {
    expect(openStretch({ min: -Infinity, max: 0 }, 0, "angle", 400)).toEqual({ min: -90, max: 0 });
    expect(openStretch({ min: -Infinity, max: 50 }, 50, "length", 150)).toEqual({ min: -50, max: 50 });
  });

  it("goes to the upper limit when that is the positive way, short or far", () => {
    expect(openStretch({ min: -Infinity, max: 45 }, 0, "angle", 400)).toEqual({ min: 0, max: 45 });
    expect(openStretch({ min: -Infinity, max: 250 }, 10, "length", 90)).toEqual({ min: 10, max: 250 });
  });

  it("keeps both limits as they are", () => {
    expect(openStretch({ min: -120, max: 30 }, 0, "angle", 400)).toEqual({ min: -120, max: 30 });
  });

  it("opens from where the model has the joint and closes first when it stands open", () => {
    const range = openStretch(none, 0, "angle", 400);
    expect(openAndClose(inputOf(), [opens("door", 0, range)])!.moves.map((m) => (m as { to: number }).to)).toEqual([90, 0]);
    expect(openAndClose(inputOf(), [opens("door", 90, range)])!.moves.map((m) => (m as { to: number }).to)).toEqual([0, 90]);
  });
});
