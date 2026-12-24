// The exploded view outside React: opening, gliding, the value it remembers, what the 3D view is told, which part the arrows are for, what closes the view, and
// what a typed percentage means.
import { beforeEach, describe, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { withExplodeChange } from "../../../app/src/document/explode-offsets.ts";
import { percentProblem, percentValue } from "../../../app/src/screens/main/explode-text.ts";
import { buildKeyOf, chosenNode, dragStep, ExplodeView, guideSegments, type ExplodeClock, type ExplodeInput, type ExplodeTarget } from "../../../app/src/screens/main/explode-view.ts";
import { scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { sceneRefOf } from "../../../app/src/viewport/scene-id.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const base = occurrenceBase();
const at = (x: number) => ({ min: { x, y: 0, z: 0 }, max: { x: x + 10, y: 10, z: 10 } });
const BOXES: Record<string, ReturnType<typeof at>> = { b1: at(0), b2: at(20), b4: at(-40), b5: at(60) };

class TestClock implements ExplodeClock {
  time = 0;
  reduced = false;
  private run: (() => void) | null = null;
  now = () => this.time;
  frame = (run: () => void) => {
    this.run = run;
    return 1;
  };
  cancel = () => {
    this.run = null;
  };
  still = () => this.reduced;
  /** Lets one frame pass; false when none was waited for. */
  tick(ms = 16): boolean {
    const { run } = this;
    this.run = null;
    this.time += ms;
    run?.();
    return run !== null;
  }
  settle(): number {
    let frames = 0;
    while (this.tick()) if (++frames > 1000) throw new Error("never settles");
    return frames;
  }
}
type Placed = Parameters<ExplodeTarget["setLivePlacements"]>[0];
class TestTarget {
  placed: Placed = null;
  lines: Float64Array | null = null;
  hidden = new Set<string>();
  setLivePlacements = (p: Placed): void => {
    this.placed = p;
  };
  setGuideLines = (l: Float64Array | null): void => {
    this.lines = l;
  };
  bodyIds = () => ["b1@i1", "b1@i3/i2", "b1@i4/i2", "b2@i1", "b2@i3/i2", "b2@i4/i2", "b4", "b5"].filter((id) => !this.hidden.has(id)) as never;
}

let clock: TestClock;
let target: TestTarget;
let view: ExplodeView;
const inputOf = (doc: HalfCubeDocument): ExplodeInput => ({ doc, places: scenePlaces(doc), active: { component: "root", path: "" }, boxOf: (id) => BOXES[id], frames: new Map(), viewport: target });
beforeEach(() => {
  clock = new TestClock();
  target = new TestTarget();
  view = new ExplodeView(clock);
  view.update(inputOf(base));
});

describe("the exploded view", () => {
  it("glides open to 100 %, remembers the slider and opens there again", () => {
    expect(target.placed).toBeNull();
    expect(view.open()).toBe(true);
    expect(view.get()).toMatchObject({ on: true, t: 0, goal: 1, levels: true, lines: true, depth: "all" });
    clock.tick();
    expect(view.get().t).toBeGreaterThan(0);
    expect(view.get().t).toBeLessThan(1);
    clock.settle();
    expect(view.get().t).toBe(1);
    expect(target.placed!.size).toBeGreaterThan(0);
    expect(target.lines!.length % 6).toBe(0);
    view.slideTo(0.4);
    expect(view.get()).toMatchObject({ t: 0.4, goal: 0.4 });
    view.close();
    expect(view.get()).toMatchObject({ on: true, closing: true });
    clock.settle();
    expect(view.isOn()).toBe(false);
    expect([target.placed, target.lines]).toEqual([null, null]);
    view.open();
    clock.settle();
    expect(view.get().t).toBe(0.4);
  });

  it("goes together at once when something works with the real places, also in the middle of a glide", () => {
    view.open();
    clock.tick();
    view.collapse();
    expect(view.isOn()).toBe(false);
    expect(target.placed).toBeNull();
    expect(clock.tick()).toBe(false);
  });

  it("moves without gliding for people who asked for less motion", () => {
    clock.reduced = true;
    view.open();
    expect(view.get().t).toBe(1);
    view.close();
    expect(view.isOn()).toBe(false);
  });

  it("a slider at 0 keeps the view open, moves nothing and is not what it opens with next time", () => {
    clock.reduced = true;
    view.open();
    view.slideTo(0);
    expect(view.isOn()).toBe(true);
    expect(target.placed!.size).toBe(0);
    expect(target.lines).toBeNull();
    // Everything is in its place: what belongs to the real places, like the origin, is drawn again.
    expect(view.isApart()).toBe(false);
    view.slideTo(1);
    expect(view.isApart()).toBe(true);
    view.slideTo(0);
    view.close();
    expect(view.isApart()).toBe(false);
    view.open();
    expect(view.get().t).toBe(1);
  });

  it("does not open when there are not two bodies", () => {
    view.update({ ...inputOf(base), boxOf: (id) => (id === "b5" ? BOXES.b5 : undefined) });
    expect(view.open()).toBe(false);
    expect(view.isOn()).toBe(false);
  });

  it("plans once for a slider run and puts everything back when it goes away", () => {
    clock.reduced = true;
    view.open();
    const scene = view.scene();
    for (let i = 0; i <= 100; i++) view.slideTo(i / 100);
    expect(view.scene()).toBe(scene);
    view.dispose();
    expect(target.placed).toBeNull();
  });

  it("shows a drag before it is saved, and nothing of it once it is dropped", () => {
    clock.reduced = true;
    view.open();
    const before = view.displacementOf("i1");
    view.setDrag(withExplodeChange(base, { occurrences: new Map([["i1", { x: 7, y: 0, z: 0 }]]) }));
    expect(view.displacementOf("i1")[0]).toBeCloseTo(before[0] + 7, 9);
    view.setDrag(null);
    expect(view.displacementOf("i1")).toEqual(before);
  });

  it("draws lines only when they are wanted, and none for what is hidden", () => {
    clock.reduced = true;
    view.open();
    const all = target.lines!.length;
    target.hidden = new Set(["b4"]);
    const scene = view.scene()!;
    const by = new Map([...scene.nodes.keys()].map((id) => [id, view.displacementOf(id)]));
    expect(guideSegments(scene, by, new Set(target.bodyIds())).length).toBeLessThan(all);
    view.setLines(false);
    expect(target.lines).toBeNull();
    expect(target.placed!.size).toBeGreaterThan(0);
  });

  it("one level moves whole parts", () => {
    clock.reduced = true;
    view.open();
    view.setDepth("one");
    expect([...view.scene()!.nodes.values()].filter((n) => n.kind === "body").map((n) => n.id)).toEqual(["b5"]);
    expect(view.get().levels).toBe(true);
  });
});

describe("what the arrows are for", () => {
  const face = (id: string, path: string) => sceneRefOf({ kind: "face", bodyId: id, faceId: 0 }, path);
  const part = { component: "h1", path: "i1" };
  it("is the chosen part, the body of a selected face, and nothing for several things", () => {
    const scene = view.scene()!;
    const whole = [sceneRefOf({ kind: "component", componentId: "h1" }, "i1")];
    expect(chosenNode(scene, base, [part], whole)?.id).toBe("i1");
    expect(chosenNode(scene, base, [part], [face("b1", "i1")])?.id).toBe("b1@i1");
    expect(chosenNode(scene, base, [], [face("b5", "")])?.id).toBe("b5");
    expect(chosenNode(scene, base, [part, { component: "h4", path: "" }], whole)).toBeNull();
    expect(chosenNode(scene, base, [part], [face("b1", "i1"), face("b2", "i1")])).toBeNull();
    expect(chosenNode(scene, base, [], [])).toBeNull();
  });
});

describe("what closes the view", () => {
  const same = (a: HalfCubeDocument, b: HalfCubeDocument) => buildKeyOf(a).every((v, i) => v === buildKeyOf(b)[i]);
  it("is a change of steps, values or places, not an offset or a name", () => {
    expect(same(base, withExplodeChange(base, { occurrences: new Map([["i1", { x: 7, y: 0, z: 0 }]]) }))).toBe(true);
    expect(same(base, { ...base, components: base.components.map((c) => ({ ...c, name: `${c.name}!` })) })).toBe(true);
    expect(same(base, { ...base, timeline: [...base.timeline] })).toBe(false);
    expect(same(base, { ...base, occurrences: base.occurrences!.slice(1) })).toBe(false);
  });
});

describe("numbers", () => {
  it("snaps a drag to 1, 2 or 5 of a power of ten by the size", () => {
    expect([760, 500, 200, 60, 8].map(dragStep).map((n) => Number(n.toPrecision(6)))).toEqual([5, 5, 2, 0.5, 0.05]);
    expect([0, Number.NaN, Infinity].map(dragStep)).toEqual([1, 1, 1]);
  });
  it("reads a percentage and says what is wrong with it", () => {
    expect(["60", " 60 % ", "12,6", "0", "100"].map(percentValue)).toEqual([60, 60, 13, 0, 100]);
    expect(["", "%", "abc", "1e2", "101", "-1"].map(percentProblem)).toEqual(["percentEmpty", "percentEmpty", "percentNotNumber", "percentNotNumber", "percentRange", "percentRange"]);
    expect(percentValue("abc")).toBeNull();
  });
});
