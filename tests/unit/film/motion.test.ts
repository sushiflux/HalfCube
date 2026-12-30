// What moves in a film and what does not: a turn closes without a jump, light, ground and camera stand still in it, and an animation is taken picture by picture.
import { describe, expect, it } from "vitest";
import { composePlacements, IDENTITY_PLACEMENT, type Placement } from "../../../app/src/assembly/placement.ts";
import { MAX_FILM_PIECE_BYTES } from "../../../app/src/film/bridge.ts";
import { MOTION_FIRST_BYTES, motionHeadBytes, readMotionHead, readMotionRecord, readSceneFile } from "../../../app/src/film/files.ts";
import { animationMotion, turnPreview, turntableMotion } from "../../../app/src/film/motion.ts";
import type { FilmStartError } from "../../../app/src/film/prepare.ts";
import { inPortions } from "../../../app/src/materials/portions.ts";
import { sceneWork } from "../../../app/src/render/scene.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import { joined, litBoxesDoc, POSE, prepared, turntable } from "./helpers.ts";

const places = [{ body: "b1", path: "" }, { body: "b2", path: "o1", at: { move: [30, 0, 5], turn: [0, 0, 0, 1] } }] as unknown as Parameters<typeof turntableMotion>[0];
const CENTER: [number, number, number] = [10, 20, 30];
const pointAt = ({ move, turn }: Placement, p: [number, number, number]) => composePlacements({ move, turn }, { move: p, turn: [0, 0, 0, 1] }).move;
const near = (a: readonly number[], b: readonly number[], digits = 9) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));

/** Every picture of a film as the picture program gets it. */
async function records(taken = turntable()) {
  const film = await prepared(taken);
  const motion = joined(film.motion(MAX_FILM_PIECE_BYTES)), scene = readSceneFile(joined(film.scene));
  film.dispose();
  expect(motion.byteLength).toBe(film.motionBytes);
  const head = readMotionHead(motion.subarray(0, motionHeadBytes(motion.subarray(0, MOTION_FIRST_BYTES), motion.byteLength)));
  const at = (i: number) => {
    const { position, length } = head.record(i);
    return readMotionRecord(motion.subarray(position, position + length), head.meshes, scene.message.lamps);
  };
  return { scene: scene.message, pictures: Array.from({ length: head.pictures }, (_, i) => at(i)) };
}

describe("a turntable", () => {
  it("has the present view as its first picture, and the one after the last would be the first again to the last digit", () => {
    for (const direction of ["left", "right"] as const) {
      const motion = turntableMotion(places, CENTER, POSE, 8, direction);
      expect(motion.count).toBe(240);
      expect(motion.at(0).places).toEqual([IDENTITY_PLACEMENT, places[1]!.at]);
      expect(motion.at(motion.count)).toEqual(motion.at(0));
    }
  });

  it("turns by the same angle from every picture to the next, also from the last to the first", () => {
    const motion = turntableMotion(places, CENTER, POSE, 3, "right");
    const steps = Array.from({ length: motion.count }, (_, i) => {
      const [a, b] = [motion.at(i), motion.at((i + 1) % motion.count)].map((m) => pointAt(m.places[1]!, [7, -3, 2]));
      return Math.hypot(b![0] - a![0], b![1] - a![1], b![2] - a![2]);
    });
    expect(Math.max(...steps) - Math.min(...steps)).toBeLessThan(1e-9);
    expect(steps[0]).toBeGreaterThan(0.1);
  });

  it("turns everything as one about the vertical through the middle", () => {
    const quarter = turntableMotion(places, CENTER, POSE, 4, "right").at(30);
    // A quarter counter-clockwise: (dx, dy) becomes (-dy, dx), the height stays.
    expect(quarter.places).toHaveLength(2);
    near(pointAt(quarter.places[0]!, [15, 20, 7]), [10, 25, 7]);
    near(pointAt(quarter.places[1]!, [0, 0, 0]), [10 + 20, 20 + 20, 5]);
    // To the left what is in front (towards -Y) goes to the left (towards -X).
    near(pointAt(turntableMotion(places, CENTER, POSE, 4, "left").at(30).places[0]!, [10, 10, 0]), [0, 20, 0]);
  });

  it("is what the preview in the 3D view shows", () => {
    const motion = turntableMotion(places, CENTER, POSE, 8, "left");
    for (const i of [0, 17, 239]) {
      const preview = turnPreview(places, CENTER, i / motion.count, "left");
      expect(places.map(({ body, path }) => preview.get(sceneIdOf(body, path)))).toEqual(motion.at(i).places);
    }
  });

  it("moves only the parts: camera, light and ground are the same in all pictures, and those of a single picture", async () => {
    const { scene, pictures } = await records();
    expect(pictures).toHaveLength(90);
    for (const p of pictures) {
      expect(p.camera).toEqual(pictures[0]!.camera);
      expect(p.instances).toHaveLength(2);
      expect(p.instances.every((i) => i.opacity === undefined)).toBe(true);
    }
    // Light and ground lie in the scene, which is sent once, and are those of a picture made with "Rendern"; the first picture is the scene itself.
    const { snapshot } = turntable();
    const single = (await inPortions(sceneWork(snapshot, new Map(), 1), new AbortController().signal)).message;
    const { light, ground, camera } = JSON.parse(JSON.stringify(single)) as typeof single;
    expect({ light: scene.light, ground: scene.ground, camera: scene.camera }).toEqual({ light, ground, camera });
    expect(JSON.parse(JSON.stringify(pictures[0]!.camera))).toEqual(camera);
    pictures[0]!.instances.forEach((at, i) => near(at.matrix, scene.instances[i]!.matrix, 6));
    expect(new Set(pictures.map((p) => p.instances[0]!.matrix.join()))).toHaveProperty("size", 90);
  });

  it("takes the lamps of the user along, in the first picture where a single picture has them", async () => {
    const { scene, pictures } = await records(turntable({}, {}, litBoxesDoc()));
    expect(scene.lamps).toHaveLength(1);
    expect(pictures).toHaveLength(90);
    const lamps = pictures.map((p) => p.lamps![0]!), { center, intensity } = scene.lamps![0]!;
    near([lamps[0]!.center.x, lamps[0]!.center.y, lamps[0]!.center.z], [center.x, center.y, center.z], 6);
    // Half a turn later it is on the other side of the axis, at the same height and as bright.
    near([lamps[45]!.center.x, lamps[45]!.center.y, lamps[45]!.center.z], [-center.x, -center.y, center.z], 6);
    expect(new Set(lamps.map((l) => JSON.stringify(l.intensity))).size).toBe(1);
    near([lamps[0]!.intensity.r], [intensity.r], 6);
    expect(new Set(lamps.map((l) => l.center.x)).size).toBeGreaterThan(40);
  });

  it("never gets a see-through background, whatever the project says", async () => {
    expect((await records()).scene.ground.transparent).toBe(false);
  });
});

describe("an animation", () => {
  const still = { places: new Map(), fades: new Map(), camera: null, text: null };
  it("takes each picture at its time, with what is there, its camera and its text", () => {
    const id = sceneIdOf("b1", "");
    const at = (time: number) => ({ ...still, places: new Map([[id, { move: [time, 0, 0], turn: [0, 0, 0, 1] }]]), fades: new Map([[id, time / 1000]]), camera: { ...POSE, orthoHeight: time }, text: time > 500 ? { move: "z1", text: "Auf", opacity: 0.5 } : null });
    const motion = animationMotion({ end: 1000, pictureAt: at as never }, [{ body: "b1", path: "" }] as never, POSE, (p) => ({ ...p, orthoHeight: p.orthoHeight * 2 }));
    const moment = motion.at(15);
    expect(moment).toMatchObject({ places: [{ move: [500, 0, 0] }], there: [0.5], pose: { orthoHeight: 1000 }, text: null });
    expect(motion.at(motion.count - 1).text).toEqual({ text: "Auf", opacity: 0.5 });
  });

  it("keeps equal pictures: standing still is time too", () => {
    const motion = animationMotion({ end: 2000, pictureAt: () => still as never }, [{ body: "b1", path: "" }] as never, POSE, (p) => p);
    expect(motion.count).toBeGreaterThanOrEqual(60);
  });

  it("without an animation, or with an empty one, is no film", () => {
    let error: unknown;
    try {
      turntable({ kind: "animation", animation: "z1" });
    } catch (e) {
      error = e;
    }
    expect((error as FilmStartError).failure).toMatchObject({ kind: "film", reason: "nothing_moves" });
  });
});
