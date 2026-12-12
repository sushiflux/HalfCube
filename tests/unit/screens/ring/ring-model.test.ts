// The ring menu's rules (roadmap 1.3, E138): the arbitration of the right button (short click, quick stroke, open ring), the geometry of the ring, where it is
// placed and the order the keys walk. All pure (ring-model.ts); the real window is in tests/e2e/specs/ring-menu.spec.ts.
import { describe, expect, it } from "vitest";
import {
  RING_HOLD_MS,
  RING_INNER_PX,
  RING_LIST_WIDTH_PX,
  RING_OUTER_PX,
  RING_REACH_PX,
  RING_SLOP_PX,
  hitRing,
  idleMachine,
  listHeight,
  placeRing,
  reasonOf,
  sameTarget,
  sectorOf,
  stepMachine,
  stepTarget,
  strokeField,
  type Point,
  type RingContent,
  type RingInput,
  type RingMachine,
  type RingTarget,
} from "../../../../app/src/screens/main/ring/ring-model.ts";

const at = (x: number, y: number): Point => ({ x, y });
const NONE: RingTarget = { kind: "none" };

/** Runs inputs one after another; returns the last state and every effect. */
function run(inputs: RingInput[], from: RingMachine = idleMachine) {
  let state = from;
  const effects = inputs.map((input) => {
    const step = stepMachine(state, input);
    state = step.state;
    return step.effect;
  });
  return { state, effects };
}
const down = (x = 400, y = 300, eligible = true): RingInput => ({ type: "down", at: at(x, y), eligible });

const content = (over: Partial<RingContent> = {}): RingContent => ({
  context: "body",
  fields: ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, glyph: "check", label: id.toUpperCase(), unavailable: null })),
  head: { name: "Boden", kind: "Körper" },
  rows: [
    { id: "r1", glyph: "check", label: "R1", unavailable: null },
    { id: "r2", glyph: "check", label: "R2", unavailable: "no", separator: true },
  ],
  repeat: { label: null, unavailable: "nothing" },
  ...over,
});

describe("the constants", () => {
  it("are the mockup's starting values", () => {
    expect(RING_HOLD_MS).toBe(300);
    expect(RING_SLOP_PX).toBe(24);
    expect(RING_OUTER_PX).toBeGreaterThan(RING_INNER_PX);
  });
});

describe("the arbitration of the right button", () => {
  it("a press that is not ours (touch, with another button down, off the view) starts nothing", () => {
    expect(run([down(400, 300, false)]).state).toEqual(idleMachine);
  });

  it("a short click is left alone: pressed, released, no effect of ours (the body menu and the sketch's cancel go on)", () => {
    const { effects, state } = run([down(), { type: "up", at: at(400, 300), target: NONE }]);
    expect(effects[1]).toEqual({ kind: "click" });
    expect(state).toEqual(idleMachine);
  });

  it("jitter below the slop is still a click, at any speed up to the hold time", () => {
    const { effects } = run([down(), { type: "move", at: at(405, 304) }, { type: "move", at: at(400 + RING_SLOP_PX - 1, 300) }, { type: "up", at: at(402, 301), target: NONE }]);
    expect(effects.at(-1)).toEqual({ kind: "click" });
  });

  it("a move of the slop or more before the hold time is a stroke; released it takes the field in its direction and nothing opens", () => {
    const { effects, state } = run([down(), { type: "move", at: at(400, 300 - RING_SLOP_PX) }, { type: "move", at: at(400, 240) }, { type: "up", at: at(400, 240), target: NONE }]);
    expect(effects.map((e) => e.kind)).toEqual(["none", "none", "none", "stroke"]);
    expect(effects[3]).toEqual({ kind: "stroke", field: 0 });
    expect(state).toEqual(idleMachine);
  });

  it("the stroke goes by the direction at the release: up 0, up right 1, down right 2, down 3, down left 4, up left 5 of six", () => {
    for (const [to, field] of [[at(400, 240), 0], [at(460, 266), 1], [at(460, 334), 2], [at(400, 360), 3], [at(340, 334), 4], [at(340, 266), 5]] as const) {
      const { effects } = run([down(), { type: "move", at: to }, { type: "up", at: to, target: NONE }]);
      expect(effects.at(-1)).toEqual({ kind: "stroke", field });
    }
  });

  it("an 18 px drag is below the 24 px minimum: released it picks no field and is a short click (E145)", () => {
    for (const to of [at(400, 282), at(418, 300), at(387, 287)] as const) {
      const { effects, state } = run([down(), { type: "move", at: to }, { type: "up", at: to, target: NONE }]);
      expect(effects.map((e) => e.kind)).not.toContain("stroke");
      expect(effects.at(-1)).toEqual({ kind: "click" });
      expect(state).toEqual(idleMachine);
    }
    expect(strokeField(at(0, 0), at(0, -18))).toBeNull();
  });

  it("a stroke that came back to within the slop is a click again", () => {
    const { effects } = run([down(), { type: "move", at: at(440, 300) }, { type: "move", at: at(403, 301) }, { type: "up", at: at(403, 301), target: NONE }]);
    expect(effects.at(-1)).toEqual({ kind: "click" });
  });

  it("held to the hold time the ring opens at the press point, whatever the pointer did meanwhile", () => {
    const still = run([down(), { type: "hold" }]);
    expect(still.effects[1]).toEqual({ kind: "open", at: at(400, 300) });
    expect(still.state.phase).toBe("ring");
    const moved = run([down(), { type: "move", at: at(450, 300) }, { type: "hold" }]);
    expect(moved.effects[2]).toEqual({ kind: "open", at: at(400, 300) });
    expect(moved.state.moved).toBe(true);
  });

  it("a hold with nothing pressed does nothing (the timer came late)", () => {
    expect(run([{ type: "hold" }]).effects[0]).toEqual({ kind: "none" });
    expect(run([down(), { type: "up", at: at(400, 300), target: NONE }, { type: "hold" }]).effects[2]).toEqual({ kind: "none" });
  });

  it("an open ring released over a field after a move takes the field; over a row too", () => {
    for (const target of [{ kind: "field", index: 2 } as const, { kind: "row", id: "r1" } as const]) {
      const { effects, state } = run([down(), { type: "hold" }, { type: "move", at: at(470, 340) }, { type: "up", at: at(470, 340), target }]);
      expect(effects[3]).toEqual({ kind: "choose", target });
      expect(state).toEqual(idleMachine);
    }
  });

  it("an open ring released over the centre, over nothing or without any move stays open for a click and the keys", () => {
    const moved = (target: RingTarget) => run([down(), { type: "hold" }, { type: "move", at: at(470, 340) }, { type: "up", at: at(470, 340), target }]).effects[3];
    expect(moved({ kind: "centre" })).toEqual({ kind: "keep" });
    expect(moved(NONE)).toEqual({ kind: "keep" });
    // A ring moved in from the window edge lies under the pointer: a release without a move must not take what is there.
    expect(run([down(), { type: "hold" }, { type: "up", at: at(400, 300), target: { kind: "field", index: 3 } }]).effects[2]).toEqual({ kind: "keep" });
  });

  it("a second press while one is under way, and anything while idle, change nothing", () => {
    const first = run([down(), { type: "move", at: at(500, 300) }]);
    expect(stepMachine(first.state, down(10, 10)).state).toBe(first.state);
    expect(stepMachine(idleMachine, { type: "move", at: at(1, 1) }).state).toBe(idleMachine);
    expect(stepMachine(idleMachine, { type: "up", at: at(1, 1), target: NONE }).effect).toEqual({ kind: "none" });
  });

  it("cancel ends everything without a result", () => {
    expect(run([down(), { type: "hold" }, { type: "cancel" }]).state).toEqual(idleMachine);
  });
});

describe("the geometry of the ring", () => {
  it("six fields clockwise from the top; each field's middle points at its own number", () => {
    expect([sectorOf(0, -50), sectorOf(50, -30), sectorOf(50, 30), sectorOf(0, 50), sectorOf(-50, 30), sectorOf(-50, -30)]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("the centre disc, a field up to the reach beyond the edge, and nothing further out", () => {
    const c = at(500, 400);
    expect(hitRing(c, at(500, 400))).toEqual({ kind: "centre" });
    expect(hitRing(c, at(500 + RING_INNER_PX - 1, 400))).toEqual({ kind: "centre" });
    expect(hitRing(c, at(500, 400 - RING_INNER_PX - 1))).toEqual({ kind: "field", index: 0 });
    expect(hitRing(c, at(500, 400 - RING_OUTER_PX - RING_REACH_PX + 1))).toEqual({ kind: "field", index: 0 });
    expect(hitRing(c, at(500, 400 - RING_OUTER_PX - RING_REACH_PX - 1))).toEqual(NONE);
  });

  it("a stroke shorter than the slop points at nothing", () => {
    expect(strokeField(at(0, 0), at(RING_SLOP_PX - 1, 0))).toBeNull();
    expect(strokeField(at(0, 0), at(0, -RING_SLOP_PX))).toBe(0);
  });

  it("works for any number of fields", () => {
    expect(sectorOf(0, -10, 8)).toBe(0);
    expect(sectorOf(10, 0, 8)).toBe(2);
    expect(sectorOf(0, -10, 4)).toBe(0);
    expect(sectorOf(-10, 0, 4)).toBe(3);
  });
});

describe("where the ring and its list stand", () => {
  const win = { width: 1200, height: 800 };
  it("in the middle of the window: the ring at the press point, the list under it, centred on it", () => {
    const place = placeRing(at(600, 300), win, content());
    expect(place.centre).toEqual(at(600, 300));
    expect(place.moved).toBe(false);
    expect(place.list?.above).toBe(false);
    expect(place.list?.left).toBe(600 - RING_LIST_WIDTH_PX / 2);
    expect(place.list!.top).toBeGreaterThan(300 + RING_OUTER_PX);
  });

  it("near an edge the ring moves in so it is whole, and says so", () => {
    const place = placeRing(at(10, 5), win, content());
    expect(place.moved).toBe(true);
    expect(place.centre.x).toBeGreaterThan(RING_OUTER_PX);
    expect(place.centre.y).toBeGreaterThan(RING_OUTER_PX);
    expect(place.list!.left).toBeGreaterThanOrEqual(0);
  });

  it("without room below, the list stands above the ring, inside the window", () => {
    const place = placeRing(at(600, 700), win, content());
    expect(place.list?.above).toBe(true);
    expect(place.list!.top).toBeGreaterThanOrEqual(0);
    expect(place.list!.top + listHeight(content())).toBeLessThanOrEqual(place.centre.y - RING_OUTER_PX);
  });

  it("no list for a ring without rows", () => {
    expect(placeRing(at(600, 300), win, content({ rows: [], head: null })).list).toBeNull();
  });

  it("a row that says why it cannot be used makes the list taller", () => {
    const plain = content({ rows: [{ id: "x", glyph: "check", label: "X", unavailable: null }] });
    const reason = content({ rows: [{ id: "x", glyph: "check", label: "X", unavailable: "why" }] });
    expect(listHeight(reason)).toBeGreaterThan(listHeight(plain));
  });
});

describe("the keys", () => {
  const c = content();
  it("walk the fields clockwise, the centre, then the rows, round and round", () => {
    const seen: RingTarget[] = [];
    let at: RingTarget | null = null;
    for (let i = 0; i < 10; i++) {
      at = stepTarget(c, at, "ArrowDown");
      seen.push(at!);
    }
    expect(seen.map((t) => (t.kind === "field" ? `f${t.index}` : t.kind === "row" ? t.id : t.kind))).toEqual(["f0", "f1", "f2", "f3", "f4", "f5", "centre", "r1", "r2", "f0"]);
  });

  it("Right is Down and Left is Up; Up from nothing is the last entry; Home and End jump", () => {
    expect(stepTarget(c, { kind: "field", index: 2 }, "ArrowRight")).toEqual({ kind: "field", index: 3 });
    expect(stepTarget(c, { kind: "field", index: 2 }, "ArrowLeft")).toEqual({ kind: "field", index: 1 });
    expect(stepTarget(c, null, "ArrowUp")).toEqual({ kind: "row", id: "r2" });
    expect(stepTarget(c, { kind: "centre" }, "Home")).toEqual({ kind: "field", index: 0 });
    expect(stepTarget(c, { kind: "centre" }, "End")).toEqual({ kind: "row", id: "r2" });
    expect(stepTarget(c, { kind: "centre" }, "x")).toBeNull();
  });

  it("an entry's reason is the registry's own text; an unknown target has none", () => {
    expect(reasonOf(c, { kind: "centre" })).toBe("nothing");
    expect(reasonOf(c, { kind: "row", id: "r2" })).toBe("no");
    expect(reasonOf(c, { kind: "row", id: "r1" })).toBeNull();
    expect(reasonOf(c, NONE)).toBeNull();
    expect(sameTarget({ kind: "field", index: 1 }, { kind: "field", index: 1 })).toBe(true);
    expect(sameTarget({ kind: "field", index: 1 }, { kind: "row", id: "x" })).toBe(false);
    expect(sameTarget(null, null)).toBe(true);
  });
});
