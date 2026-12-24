// The picture of an animation at a time: how a value goes from one move to the next, what happens when moves meet, every kind of move, and that the same time
// is the same picture whichever way one came to it.
import { describe, expect, it } from "vitest";
import { applyPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { solveTree } from "../../../app/src/assembly/tree.ts";
import { frameAt, pictureOf, stageOf, motionOf, type Motion } from "../../../app/src/animation/index.ts";
import type { HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { at, turned, type LinkedParts } from "../assembly/linkage.ts";
import { aboutZ, animationOf, degreesAboutZ, motionIn, pictureAt, placeIn, sceneOf, viewFrom, xyz, type Scene } from "./scene.ts";

/** A fixed frame with a door (hinge j1 at x = 100), a handle on the door (hinge j2, 40 further out), a drawer (slider j3 along Z) and a free box. */
const PARTS: LinkedParts = {
  parts: [
    { id: "frame", placement: turned(0), fixed: true },
    { id: "door", placement: turned(0, [100, 0, 0]) },
    { id: "handle", placement: turned(0, [140, 0, 0]) },
    { id: "drawer", placement: turned(0) },
    { id: "box", placement: turned(0, [0, 200, 0]) },
  ],
  joints: [
    { id: "j1", a: "frame", b: "door", frameA: at(100, 0), frameB: at(0, 0), spec: { type: "revolute" }, values: [0] },
    { id: "j2", a: "door", b: "handle", frameA: at(40, 0), frameB: at(0, 0), spec: { type: "revolute" }, values: [0] },
    { id: "j3", a: "frame", b: "drawer", frameA: at(0, 0), frameB: at(0, 0), spec: { type: "slider" }, values: [0] },
  ],
};
const scene = sceneOf(PARTS);
const withJoint = (change: (j: Joint) => Partial<Joint>): Scene => sceneOf(PARTS, change);
const hinge = (to: number, more: object = {}) => ({ kind: "joint" as const, joint: "j1", index: 0, unit: "deg" as const, to, ...more });
const slide = (to: number, more: object = {}) => ({ kind: "joint" as const, joint: "j3", index: 0, unit: "mm" as const, to, ...more });
const put = (part: string, offset: ReturnType<typeof xyz>, turn = aboutZ(0), more: object = {}) => ({ kind: "place" as const, part, offset, turn, ...more });
const value = (motion: Motion, time: number, joint = "j1"): number | undefined => frameAt(motion, time).joints.get(joint)?.[0];
const expectNear = (a: readonly number[] | undefined, b: readonly number[], digits = 9): void => {
  expect(a).toHaveLength(b.length);
  b.forEach((v, i) => expect(a![i]).toBeCloseTo(v, digits));
};
const MIDDLE: Vec3 = [20, 0, 5];

describe("the value at a time", () => {
  it("starts gently and stops gently, or goes evenly", () => {
    const soft = motionIn(scene, [{ ...hinge(100), even: undefined }]);
    expect([0, 250, 500, 1000].map((t) => value(soft, t))).toEqual([0, 100 * 0.25 * 0.25 * 2.5, 50, 100]);
    expect(value(motionIn(scene, [hinge(100)]), 250)).toBe(25);
  });

  it("starts each move from what holds when it begins, and stays where a move ended", () => {
    const motion = motionIn(scene, [hinge(30, { start: 2000 }), hinge(90)]);
    expect([500, 1000, 1500, 2000, 2500, 3000, 9000].map((t) => value(motion, t))).toEqual([45, 90, 90, 90, 60, 30, 30]);
  });

  it("is the model before the first move", () => {
    const motion = motionIn(withJoint((j) => (j.id === "j1" ? { values: [20] } : {})), [hinge(90, { start: 500 })]);
    expect(value(motion, 499)).toBeUndefined();
    expect(pictureAt(motion, 499).places.size).toBe(0);
    expect([500, 1000, 1500].map((t) => value(motion, t))).toEqual([20, 55, 90]);
  });

  it("is the beginning before the beginning and for a time that is none", () => {
    const motion = motionIn(scene, [hinge(90)]);
    expect(frameAt(motion, -5)).toEqual(frameAt(motion, 0));
    expect(frameAt(motion, Number.NaN)).toEqual(frameAt(motion, 0));
  });
});

describe("moves that meet", () => {
  it("of different targets run at the same time, on the same part too", () => {
    const motion = motionIn(scene, [hinge(90), slide(50), put("box", xyz(10, 0, 0))]);
    const picture = pictureAt(motion, 500);
    expect(degreesAboutZ(placeIn(picture, "door"))).toBeCloseTo(45);
    expectNear(placeIn(picture, "drawer")!.move, [0, 0, 25]);
    expectNear(placeIn(picture, "box")!.move, [5, 200, 0]);
    expect(motion.marks.size).toBe(0);
  });

  it("of the same target: the one that begins later counts, and both are marked", () => {
    const motion = motionIn(scene, [hinge(100), hinge(0, { start: 500 })]);
    expect([499, 500, 1000, 1500].map((t) => value(motion, t))).toEqual([49.9, 50, 25, 0]);
    expect(motion.marks).toEqual(new Map([["z1", [{ kind: "overlap" }]], ["z2", [{ kind: "overlap" }]]]));
    expect(motionIn(scene, [hinge(100), hinge(0, { start: 1000 })]).marks.size).toBe(0);
  });

  it("counts linked joints as one target and moves all of them", () => {
    const linked = withJoint((j) => (j.id === "j3" ? { link: { joint: "j1", ratio: 0.5 } } : {}));
    const motion = motionIn(linked, [hinge(90), slide(10, { start: 500 })]);
    expect([value(motion, 400), value(motion, 400, "j3")]).toEqual([36, 18]);
    // The move of the follower begins at 45 degrees and ends at 10 mm, which is 20 degrees.
    expect([value(motion, 1500), value(motion, 1500, "j3")]).toEqual([20, 10]);
    expect([...motion.marks.keys()].sort()).toEqual(["z1", "z2"]);
    const picture = pictureAt(motion, 1500);
    expect(degreesAboutZ(placeIn(picture, "door"))).toBeCloseTo(20);
    expectNear(placeIn(picture, "drawer")!.move, [0, 0, 10]);
  });

  it("stops at the limit of a joint, says how far it goes and leaves the stored value alone", () => {
    const limited = withJoint((j) => (j.id === "j1" ? { limits: [{ max: 90 }] } : {}));
    const animation = animationOf([hinge(180), hinge(0, { start: 1000 })]);
    const motion = motionOf(stageOf(limited), animation);
    expect([250, 500, 750, 1000, 1500].map((t) => value(motion, t))).toEqual([45, 90, 90, 90, 45]);
    expect(motion.marks).toEqual(new Map([["z1", [{ kind: "limit", value: 90 }]]]));
    expect(animation.moves[0]).toMatchObject({ to: 180 });
  });

  it("stops linked joints at the limit of any of them, in the unit of the move", () => {
    const linked = withJoint((j) => (j.id === "j3" ? { link: { joint: "j1", ratio: 0.5 }, limits: [{ max: 20 }] } : {}));
    const motion = motionIn(linked, [hinge(90)]);
    expect([value(motion, 1000), value(motion, 1000, "j3")]).toEqual([40, 20]);
    expect(motion.marks.get("z1")).toEqual([{ kind: "limit", value: 40 }]);
    expect(motionIn(linked, [slide(30)]).marks.get("z1")).toEqual([{ kind: "limit", value: 20 }]);
  });

  it("multiplies what is faded inside each other", () => {
    const motion = motionIn(scene, [
      { kind: "fade", target: "box", hidden: true },
      { kind: "fade", target: "b-box", hidden: true },
      { kind: "fade", target: "door", hidden: true, start: 1000 },
      { kind: "fade", target: "door", hidden: false, start: 2000 },
    ]);
    expect(pictureAt(motion, 0).fades.size).toBe(0);
    expect([...pictureAt(motion, 500).fades]).toEqual([["b-box@box", 0.25]]);
    expect(Object.fromEntries(pictureAt(motion, 2500).fades)).toEqual({ "b-door@door": 0.5, "b-box@box": 0 });
  });
});

describe("a part that is moved freely", () => {
  it("goes straight with its middle and turns about it the short way", () => {
    // The middle of the box ends 60 mm to the right, turned by a half turn less ten degrees.
    const turn = aboutZ(170);
    const q = [turn.x, turn.y, turn.z, turn.w] as Placement["turn"];
    const swung = applyPlacement({ move: [0, 0, 0], turn: q }, MIDDLE);
    const offset = xyz(60 + MIDDLE[0] - swung[0], MIDDLE[1] - swung[1], 0);
    const motion = motionIn(scene, [put("box", offset, turn)]);
    for (const t of [0, 250, 500, 1000]) {
      const place = placeIn(pictureAt(motion, t), "box") ?? turned(0, [0, 200, 0]);
      expectNear(applyPlacement(place, MIDDLE), [20 + (60 * t) / 1000, 200, 5]);
      expect(degreesAboutZ(place)).toBeCloseTo((170 * t) / 1000);
    }
    expectNear(placeIn(pictureAt(motion, 1000), "box")!.move, [offset.x, 200 + offset.y, 0]);
  });

  it("takes the parts along that hang on it by joints", () => {
    const loose = sceneOf({ parts: PARTS.parts.map((p) => ({ ...p, fixed: false })), joints: PARTS.joints });
    const motion = motionIn(loose, [put("frame", xyz(0, 0, 70)), hinge(90)]);
    const picture = pictureAt(motion, 1000);
    expectNear(placeIn(picture, "door")!.move, [100, 0, 70]);
    expectNear(placeIn(picture, "handle")!.move, [100, 40, 70]);
    expectNear(placeIn(picture, "drawer")!.move, [0, 0, 70]);
    expect(motion.marks.size).toBe(0);
  });

  it("is not moved when it is held or a joint says where it is", () => {
    const motion = motionIn(scene, [put("frame", xyz(5)), put("door", xyz(5)), put("box", xyz(5))]);
    expect(motion.marks).toEqual(new Map([["z1", [{ kind: "fixed" }]], ["z2", [{ kind: "jointed" }]]]));
    expect([...pictureAt(motion, 1000).places.keys()]).toEqual(["b-box@box"]);
    expect(["frame", "door", "box"].map(motion.stage.holdOf)).toEqual(["fixed", "joint", null]);
  });

  it("can be a body inside its part, and goes with the part", () => {
    const motion = motionIn(scene, [put("b-door", xyz(0, 0, 8)), hinge(90)]);
    const place = placeIn(pictureAt(motion, 1000), "door")!;
    expectNear(place.move, [100, 0, 8]);
    expect(degreesAboutZ(place)).toBeCloseTo(90);
  });

  it("is moved at every place of the part it lies in", () => {
    // h1 (with b1) lies in h3 as i2, and h3 is there twice.
    const doc = { ...occurrenceBase(), occurrences: occurrenceBase().occurrences!.map(({ fixed: _fixed, ...o }) => o) } as HalfCubeDocument;
    const boxOf = () => ({ min: xyz(), max: xyz(10, 10, 10) });
    const stage = stageOf({ doc, frames: new Map(), boxOf });
    const motion = motionOf(stage, animationOf([put("i2", xyz(0, 0, 9))]));
    const { places } = pictureAt(motion, 1000);
    expect([...places.keys()].map(String).sort()).toEqual(["b1@i3/i2", "b1@i4/i2", "b2@i3/i2", "b2@i4/i2"]);
    for (const b of stage.bodies) {
      const model = stage.places[b.place]!.at;
      const now = places.get(b.id);
      if (now) expectNear(now.move, [model.move[0], model.move[1], model.move[2] + 9]);
    }
  });
});

describe("the exploded view", () => {
  it("opens and closes, from closed or from what the first move says", () => {
    const explode = (to: number, start: number, from?: number) => ({ kind: "explode" as const, to, start, ...(from === undefined ? {} : { from }) });
    expect([0, 500, 1000].map((t) => frameAt(motionIn(scene, [explode(1, 0)]), t).explode)).toEqual([0, 0.5, 1]);
    // The first in time counts, wherever it stands in the list; it holds from the beginning on. That of another one means nothing.
    const motion = motionIn(scene, [explode(1, 3000, 0.2), explode(0, 1000, 1)]);
    expect([0, 999, 1500, 2000, 3000, 3500].map((t) => frameAt(motion, t).explode)).toEqual([1, 1, 0.5, 0, 0, 0.5]);
  });

  it("comes on top of where the joints have the parts", () => {
    const apart = pictureAt(motionIn(scene, [{ kind: "explode", to: 1 }]), 1000);
    const both = pictureAt(motionIn(scene, [{ kind: "explode", to: 1 }, slide(50)]), 1000);
    const still = placeIn(apart, "drawer")?.move ?? [0, 0, 0];
    expectNear(placeIn(both, "drawer")!.move, [still[0], still[1], still[2] + 50]);
    const door = pictureAt(motionIn(scene, [{ kind: "explode", to: 1 }, hinge(90)]), 1000);
    // The way of a part of the top level is not turned: only what lies inside the door turns with it.
    expectNear(placeIn(door, "door")!.move, placeIn(apart, "door")!.move);
    expect(degreesAboutZ(placeIn(door, "door"))).toBeCloseTo(90);
  });

  it("turns the way of what lies inside a part with that part", () => {
    const two = sceneOf(PARTS);
    const doc = { ...two.doc, components: two.doc.components.map((c) => (c.id === "h-box" ? { ...c, bodies: [c.bodies[0]!, { ...c.bodies[0]!, id: "b-lid" }] } : c)) };
    const inside: Scene = { ...two, doc, boxOf: (id) => (id === "b-lid" ? { min: xyz(0, -5, 20), max: xyz(60, 5, 30) } : two.boxOf(id)) };
    const turn = aboutZ(90);
    const lid = sceneIdOf("b-lid", "box");
    const alone = pictureAt(motionIn(inside, [{ kind: "explode", to: 1 }]), 1000);
    const swung = pictureAt(motionIn(inside, [{ kind: "explode", to: 1 }, put("box", xyz(), turn)]), 1000);
    const way = (p: typeof alone): Vec3 => {
      const [a, b] = [p.places.get(lid)!.move, p.places.get(sceneIdOf("b-box", "box"))!.move];
      return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    };
    const [x, y, z] = way(alone);
    expect(Math.hypot(x, y, z)).toBeGreaterThan(1);
    expectNear(way(swung), [-y, x, z]);
  });
});

describe("the camera", () => {
  const views = [viewFrom("v1", xyz(0, -100, 0)), viewFrom("v2", xyz(100, 0, 0))];
  const seen: Scene = { ...scene, doc: { ...scene.doc, views } };
  const start = viewFrom("", xyz(0, -100, 0)).pose;
  const eye = (motion: Motion, t: number): readonly number[] => frameAt(motion, t).camera!.eye;

  it("is the user's until a move leads it, and goes from view to view", () => {
    expect(frameAt(motionIn(seen, [hinge(90)]), 500).camera).toBeNull();
    const motion = motionIn(seen, [{ kind: "view", view: "v2" }], { startView: start });
    expectNear(eye(motion, 0), [0, -100, 0], 6);
    expectNear(eye(motion, 500), [100 * Math.SQRT1_2, -100 * Math.SQRT1_2, 0], 6);
    expectNear(eye(motion, 1000), [100, 0, 0], 6);
  });

  it("starts at the first view when the animation keeps none", () => {
    expectNear(eye(motionIn(seen, [{ kind: "view", view: "v2", start: 500 }]), 0), [100, 0, 0], 6);
    expect(frameAt(motionIn(seen, [{ kind: "turntable", by: 90 }]), 0).camera).toBeNull();
  });

  it("turns around with a turntable, on top of the views, also more than once round", () => {
    expect(frameAt(motionIn(seen, [{ kind: "turntable", by: 360 }], { startView: start }), 1000).camera!.target).toEqual([0, 0, 0]);
    const round = motionIn(seen, [{ kind: "turntable", by: 720, duration: 8000 }], { startView: start });
    expectNear(eye(round, 1000), [100, 0, 0], 6);
    expectNear(eye(round, 8000), [0, -100, 0], 6);
    // The view that follows starts where the turntable has the camera and ends exactly at the view.
    const then = motionIn(seen, [{ kind: "turntable", by: 180 }, { kind: "view", view: "v1", start: 1000 }], { startView: start });
    expectNear(eye(then, 1000), [0, 100, 0], 6);
    expectNear(eye(then, 2000), [0, -100, 0], 6);
    // Both at once: the view leads to its place, the turntable adds what it turns from then on.
    const both = motionIn(seen, [{ kind: "view", view: "v1" }, { kind: "turntable", by: 90 }], { startView: start });
    expectNear(eye(both, 1000), [100, 0, 0], 6);
  });
});

describe("texts", () => {
  it("come and go softly, one at a time", () => {
    const motion = motionIn(scene, [
      { kind: "text", text: "Tür", duration: 2000 },
      { kind: "text", text: "Kurz", start: 1000, duration: 400 },
    ]);
    const shown = (t: number) => frameAt(motion, t).text;
    expect(shown(0)).toEqual({ move: "z1", text: "Tür", opacity: 0 });
    expect(shown(150)!.opacity).toBe(0.5);
    expect(shown(900)!.opacity).toBe(1);
    expect(shown(1100)).toEqual({ move: "z2", text: "Kurz", opacity: 0.5 });
    expect(shown(1500)).toEqual({ move: "z1", text: "Tür", opacity: 1 });
    expect(shown(2001)).toBeNull();
  });
});

describe("moves that cannot do anything", () => {
  it("are left out and marked, and the rest plays", () => {
    const motion = motionIn(scene, [
      hinge(90, { joint: "gone" }),
      hinge(90, { unit: "mm" }),
      put("gone", xyz(5)),
      { kind: "fade", target: "gone", hidden: true },
      { kind: "view", view: "gone" },
      slide(50),
    ]);
    expect([...motion.marks]).toEqual(["z1", "z2", "z3", "z4", "z5"].map((id) => [id, [{ kind: "lost" }]]));
    const picture = pictureAt(motion, 1000);
    expect([...picture.places.keys()]).toEqual(["b-drawer@drawer"]);
    expect(picture.camera).toBeNull();
  });

  it("are those of a joint that is switched off or has lost its reference", () => {
    const off = motionIn(withJoint((j) => (j.id === "j1" ? { suppressed: true } : {})), [hinge(90)]);
    expect(off.marks.get("z1")).toEqual([{ kind: "suppressed" }]);
    expect(pictureAt(off, 1000).places.size).toBe(0);
    const lost = sceneOf({ ...PARTS, joints: PARTS.joints.map((j) => (j.id === "j1" ? { ...j, frameA: null } : j)) });
    expect(motionIn(lost, [hinge(90)]).marks.get("z1")).toEqual([{ kind: "noReference" }]);
  });

  it("leave an animation without moves as the model", () => {
    const motion = motionIn(scene, []);
    expect(motion.end).toBe(0);
    expect(pictureAt(motion, 0)).toMatchObject({ places: new Map(), fades: new Map(), camera: null, text: null });
  });
});

describe("the whole picture", () => {
  const views = [viewFrom("v1", xyz(0, -100, 30)), viewFrom("v2", xyz(100, 0, 60))];
  const everything = motionIn({ ...scene, doc: { ...scene.doc, views } }, [
    hinge(110, { duration: 1500 }),
    slide(80, { start: 700 }),
    hinge(20, { start: 1600, even: undefined }),
    put("box", xyz(30, -20, 10), aboutZ(120), { start: 300 }),
    { kind: "explode", to: 0, from: 1, duration: 1200 },
    { kind: "fade", target: "box", hidden: true, start: 1500 },
    { kind: "view", view: "v2", start: 200 },
    { kind: "turntable", by: 200, start: 500, duration: 2000 },
    { kind: "text", text: "Text" },
  ], { startView: views[0]!.pose });

  it("is the same forwards, backwards and on its own", () => {
    const times = Array.from({ length: 80 }, (_, i) => i * 37);
    const forwards = times.map((t) => pictureAt(everything, t));
    const backwards = [...times].reverse().map((t) => pictureAt(everything, t)).reverse();
    expect(backwards).toEqual(forwards);
    expect(pictureOf(everything, frameAt(everything, times[41]!))).toEqual(forwards[41]);
  });

  it("puts the parts of joints where the assembly itself would", () => {
    const { joints } = frameAt(everything, 1000);
    const values = PARTS.joints.map((j) => ({ ...j, values: (joints.get(j.id) ?? [0]).map((v) => (j.spec.type === "slider" ? v : (v * Math.PI) / 180)) }));
    const tree = solveTree(PARTS.parts, values);
    const motion = motionIn(scene, [hinge(110, { duration: 1500 }), slide(80, { start: 700 })]);
    for (const part of ["door", "handle", "drawer"]) expectNear(placeIn(pictureAt(motion, 1000), part)!.move, tree.placements.get(part)!.move);
    expect(tree.used).toHaveLength(3);
  });
});
