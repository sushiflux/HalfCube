// The arithmetic of the animation's timeline and the rule by which moving a part becomes a movement.
import { describe, expect, it } from "vitest";
import type { Animation, AnimationMove, HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { applyEdit, moveUnderHead, newTiming, PREVIEW_MOVE, RECORD_MS } from "../../../app/src/screens/main/animation/edit-model.ts";
import { oncePerFrame } from "../../../app/src/screens/main/animation/trail-model.ts";
import { lanesOf, readSeconds, roomOf, rowsOf, secondsText, shiftMove, snapEdge, spanOf, stretchEnd, stretchStart, ticksOf } from "../../../app/src/screens/main/animation/timeline-model.ts";

const side = (part: string) => ({ path: [part], ref: { kind: "bodyEdge" as const, edge: { body: `b-${part}`, edge: "f1:e" } } });
const joint = (id: string, moving: string, more: Partial<Joint> = {}): Joint => ({ id, name: id, in: "root", kind: "revolute", a: side("k"), b: side(moving), moves: "b", values: [0], ...more });

const doc = { joints: [joint("j1", "door"), joint("j2", "drawer", { kind: "slider" })] } as Pick<HalfCubeDocument, "joints">;

const jointMove = (id: string, start: number, duration: number, to = 90, of = "j1"): AnimationMove => ({ id, kind: "joint", joint: of, index: 0, unit: of === "j2" ? "mm" : "deg", to, start, duration });
const animation = (...moves: AnimationMove[]): Animation => ({ id: "z1", name: "A", moves });
const turn = { x: 0, y: 0, z: 0, w: 1 };

describe("rows of the timeline", () => {
  it("has one row per part, in the order the first move was made", () => {
    const rows = rowsOf(doc, animation(jointMove("z3", 2000, 500, 100, "j2"), jointMove("z2", 0, 500), { id: "z4", kind: "fade", target: "drawer", hidden: true, start: 0, duration: 100 }, { id: "z5", kind: "explode", to: 1, start: 0, duration: 100 }));
    expect(rows.map((r) => [r.key, r.moves.map((m) => m.id)])).toEqual([
      ["part:drawer", ["z3", "z4"]],
      ["part:door", ["z2"]],
      ["explode", ["z5"]],
    ]);
  });

  it("gives a joint that is gone a row of its own", () => {
    expect(rowsOf(doc, animation(jointMove("z2", 0, 500, 1, "j9"))).map((r) => r.key)).toEqual(["joint:j9"]);
  });

  it("puts bars that run at the same time under each other", () => {
    const { lane, count } = lanesOf([jointMove("a", 0, 1000), jointMove("b", 500, 1000), jointMove("c", 1500, 100)]);
    expect([lane.get("a"), lane.get("b"), lane.get("c"), count]).toEqual([0, 1, 0, 2]);
  });
});

describe("room of a bar", () => {
  const moves = [jointMove("a", 0, 1000), jointMove("b", 2000, 1000), jointMove("c", 5000, 500), jointMove("other", 1200, 3000, 1, "j2")];
  const room = roomOf(doc, animation(...moves), moves[1]!);

  it("ends at the neighbours of the same thing only", () => {
    expect([room.min, room.max, room.before?.id, room.after?.id]).toEqual([1000, 5000, "a", "c"]);
  });

  it("bumps a dragged bar against them", () => {
    expect(shiftMove(moves[1]!, room, 500)).toEqual({ start: 1000, duration: 1000, stop: "before" });
    expect(shiftMove(moves[1]!, room, 4800)).toEqual({ start: 4000, duration: 1000, stop: "after" });
    expect(shiftMove(moves[1]!, room, 3000)).toEqual({ start: 3000, duration: 1000 });
  });

  it("stops at zero", () => {
    expect(shiftMove(moves[0]!, roomOf(doc, animation(moves[0]!), moves[0]!), -100)).toEqual({ start: 0, duration: 1000, stop: "zero" });
  });

  it("stretches either end within the room and the lengths a move may have", () => {
    expect(stretchStart(moves[1]!, room, 2950)).toEqual({ start: 2900, duration: 100, stop: "short" });
    expect(stretchStart(moves[1]!, room, 0)).toEqual({ start: 1000, duration: 2000, stop: "before" });
    expect(stretchEnd(moves[1]!, room, 9000)).toEqual({ start: 2000, duration: 3000, stop: "after" });
    expect(stretchEnd(moves[1]!, room, 2000)).toEqual({ start: 2000, duration: 100, stop: "short" });
    expect(stretchEnd(jointMove("x", 0, 100), { min: 0, max: 600_000 }, 90_000)).toEqual({ start: 0, duration: 60_000, stop: "long" });
  });

  it("does not push apart moves that overlap already", () => {
    const two = [jointMove("a", 0, 2000), jointMove("b", 1000, 2000)];
    const own = roomOf(doc, animation(...two), two[1]!);
    expect(own.min).toBe(1000);
  });
});

describe("snapping, scale and seconds", () => {
  it("catches an edge nearby, else the grid", () => {
    expect(snapEdge(1460, [1500, 3000], 70)).toBe(1500);
    expect(snapEdge(1360, [1500], 70)).toBe(1400);
  });

  it("shows at least twelve seconds and room behind the end", () => {
    expect([spanOf(0), spanOf(11_000), spanOf(20_300)]).toEqual([12_000, 13_000, 22_000]);
  });

  it("numbers the ruler only where the numbers have room", () => {
    const labels = (width: number, span: number) => ticksOf(span, width).flatMap((t) => (t.label === undefined ? [] : [t.label]));
    expect(labels(1200, 12_000).slice(0, 3)).toEqual([0, 1, 2]);
    expect(labels(200, 60_000)).toEqual([0, 15, 30, 45]);
  });

  it("writes and reads seconds with the decimal sign of the language", () => {
    expect([secondsText(3200, true), secondsText(12_000, true), secondsText(12_000, false, true)]).toEqual(["3,2", "12", "12.0"]);
    expect([readSeconds("1,5"), readSeconds(" 2.04 s"), readSeconds("-1"), readSeconds("x"), readSeconds("")]).toEqual([1500, 2000, null, null, null]);
  });
});

describe("moving a part makes a movement", () => {
  const door = { kind: "joint", joint: "j1", index: 0, value: 80 } as const;

  it("begins at the play head, takes 1.5 s and stores where it ends", () => {
    const out = applyEdit(doc, animation(), door, 2000, null, 0);
    expect(out).toMatchObject({ added: true, create: { kind: "joint", joint: "j1", index: 0, to: 80, start: 2000, duration: RECORD_MS }, move: { id: PREVIEW_MOVE, unit: "deg" } });
  });

  it("is shorter only when the next move of the same thing is in the way", () => {
    expect(newTiming(doc, animation(jointMove("b", 2600, 500)), "joint:j1:0", 2000)).toEqual({ start: 2000, duration: 600 });
    expect(newTiming(doc, animation(jointMove("b", 2600, 500, 1, "j2")), "joint:j1:0", 2000)).toEqual({ start: 2000, duration: RECORD_MS });
    expect(applyEdit(doc, animation(jointMove("b", 2050, 500)), door, 2000, null, 0)).toEqual({ kind: "full" });
  });

  it("changes the end of the move the play head stands on", () => {
    const moves = animation(jointMove("a", 0, 1000));
    expect(applyEdit(doc, moves, door, 0, null)).toMatchObject({ added: false, move: { id: "a", to: 80, start: 0 }, patch: { to: 80 } });
    expect(applyEdit(doc, moves, door, 900, null)).toMatchObject({ added: false, move: { id: "a" } });
    // At its end it is over: a new one begins.
    expect(applyEdit(doc, moves, door, 1000, null, 90)).toMatchObject({ added: true, create: { start: 1000 } });
  });

  it("changes the chosen bar of the same thing, wherever the play head is", () => {
    const moves = animation(jointMove("a", 0, 1000));
    expect(moveUnderHead(doc, moves, "joint:j1:0", 1000, "a")?.id).toBe("a");
    expect(moveUnderHead(doc, moves, "joint:j2:0", 1000, "a")).toBeUndefined();
  });

  it("makes no move for the value that is there", () => {
    expect(applyEdit(doc, animation(), { ...door, value: 0 }, 500, null, 0)).toEqual({ kind: "same" });
  });

  it("writes a value of a linked joint at the ratio of the move it changes", () => {
    const linked = { joints: [joint("j1", "door"), joint("j3", "flap", { link: { joint: "j1", ratio: 2 } })] } as Pick<HalfCubeDocument, "joints">;
    const out = applyEdit(linked, animation(jointMove("a", 0, 1000, 10, "j1")), { kind: "joint", joint: "j3", index: 0, value: 60 }, 500, null);
    expect(out).toMatchObject({ move: { id: "a", joint: "j1", to: 30 } });
  });

  it("stores a free part by how far it is from its place", () => {
    const edit = { kind: "place", part: "door", offset: { x: 5, y: 0, z: 0 }, turn } as const;
    expect(applyEdit(doc, animation(), edit, 0, null)).toMatchObject({ added: true, create: { kind: "place", part: "door", offset: { x: 5 }, duration: RECORD_MS } });
    const there = animation({ id: "p", kind: "place", part: "door", offset: { x: 1, y: 0, z: 0 }, turn, start: 0, duration: 1000 });
    expect(applyEdit(doc, there, edit, 500, null)).toMatchObject({ added: false, patch: { offset: { x: 5 }, turn } });
  });

  it("changes only the timing of a dragged bar", () => {
    const out = applyEdit(doc, animation(jointMove("a", 0, 1000)), { kind: "time", move: "a", timing: { start: 300, duration: 700 } }, 0, null);
    expect(out).toMatchObject({ move: { start: 300, duration: 700, to: 90 }, patch: { start: 300, duration: 700 } });
  });
});

describe("the way of a part", () => {
  it("is worked out at most once per screen frame, however often the picture changes", () => {
    let frame: (() => void) | null = null;
    let runs = 0;
    const next = oncePerFrame(() => runs++, (cb) => ((frame = cb), 1), () => (frame = null));
    for (let i = 0; i < 20; i++) next.ask();
    expect(runs).toBe(0);
    (frame as (() => void) | null)?.();
    expect(runs).toBe(1);
    next.ask();
    next.stop();
    expect(frame).toBeNull();
    expect(runs).toBe(1);
  });
});
