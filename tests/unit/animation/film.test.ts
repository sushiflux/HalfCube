// Which moment each picture of a video shows: exact times, the picture of the end, several animations in a row.
import { describe, expect, it } from "vitest";
import { filmLength, filmOf, samePicture, type FilmPart } from "../../../app/src/animation/index.ts";
import type { Picture } from "../../../app/src/animation/picture.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import { SNAP_TOLERANCE } from "../../../app/src/assembly/placement.ts";
import { motionIn, pictureAt, sceneOf, xyz } from "./scene.ts";

const still: Picture = { places: new Map(), fades: new Map(), camera: null, text: null } as unknown as Picture;
/** A part that is moved along X, `x(ms)` far. */
const slide = (end: number, x: (time: number) => number): FilmPart => ({
  end,
  pictureAt: (time) => ({ ...still, places: new Map([[sceneIdOf("b1", ""), { move: [x(time), 0, 0], turn: [0, 0, 0, 1] }]]) }) as unknown as Picture,
});
const timesOf = (film: ReturnType<typeof filmOf>): number[] => Array.from({ length: film.count }, (_, i) => film.at(i).time);

describe("the pictures of one animation", () => {
  it("stand at exact times, and the end has its own when it falls between two or on the last", () => {
    const film = filmOf([slide(100, (t) => t)], 30);
    expect(timesOf(film)).toEqual([0, 1000 / 30, 2000 / 30, 100]);
    const between = filmOf([slide(110, (t) => t)], 30);
    expect(timesOf(between)).toEqual([0, 1000 / 30, 2000 / 30, 100, 110]);
  });

  it("do not drift over an hour", () => {
    const film = filmOf([slide(3_600_000, (t) => t)], 60);
    expect(film.count).toBe(216_001);
    expect(film.at(215_999).time).toBe((215_999 * 1000) / 60);
    expect(film.at(216_000).time).toBe(3_600_000);
  });

  it.each([[30, 301], [60, 601]] as const)("ten seconds at %i per second are %i, a movement that comes back to its beginning one less", (fps, count) => {
    expect(filmOf([slide(10_000, (t) => t)], fps).count).toBe(count);
    const loop = filmOf([slide(10_000, (t) => (t % 10_000) / 1000)], fps);
    expect(loop.count).toBe(count - 1);
    expect(loop.at(count - 2).time).toBe(((count - 2) * 1000) / fps);
  });

  it("an animation in which nothing moves is one picture", () => {
    expect(timesOf(filmOf([slide(0, () => 0)], 30))).toEqual([0]);
  });

  it("there is none before the first and after the last", () => {
    const film = filmOf([slide(100, (t) => t)], 30);
    for (const index of [-1, 4, 0.5]) expect(() => film.at(index)).toThrow(RangeError);
  });
});

describe("several animations", () => {
  it("follow each other, each from its own beginning, and an end that the next one begins with is not shown twice", () => {
    const film = filmOf([slide(100, (t) => t), slide(100, (t) => 100 - t), slide(50, () => 7)], 30);
    expect(Array.from({ length: film.count }, (_, i) => film.at(i)).map(({ part, time }) => `${part}:${Math.round(time)}`)).toEqual(["0:0", "0:33", "0:67", "1:0", "1:33", "1:67", "1:100", "2:0", "2:33", "2:50"]);
  });

  it("the length said beforehand is never too short", () => {
    const parts = [slide(100, (t) => t), slide(110, (t) => 100 - t), slide(10_000, () => 0)];
    expect(filmLength(parts.map((p) => p.end), 30)).toBeGreaterThanOrEqual(filmOf(parts, 30).count);
    expect(filmLength([10_000], 30)).toBe(301);
    expect(filmLength([], 30)).toBe(0);
  });
});

describe("whether two pictures show the same", () => {
  const id = sceneIdOf("b1", "");
  const at = (x: number) => ({ move: [x, 0, 0], turn: [0, 0, 0, 1] }) as const;
  const camera = (x: number) => ({ eye: [x, -100, 0], target: [0, 0, 0], up: [0, 0, 1], projection: "perspective", orthoHeight: 100 }) as const;
  const of = (change: object): Picture => ({ ...still, ...change });

  it("places, faintness, camera and text count, tiny differences of the arithmetic do not", () => {
    const pairs: [string, object, object, boolean][] = [
      ["place", { places: new Map([[id, at(0)]]) }, { places: new Map([[id, at(SNAP_TOLERANCE.distance / 2)]]) }, true],
      ["place", { places: new Map([[id, at(0)]]) }, { places: new Map([[id, at(1)]]) }, false],
      ["place", { places: new Map([[id, at(0)]]) }, { places: new Map() }, false],
      ["fade", { fades: new Map([[id, 1]]) }, { fades: new Map() }, true],
      ["fade", { fades: new Map([[id, 0.5]]) }, { fades: new Map() }, false],
      ["camera", { camera: camera(0) }, { camera: camera(0.001) }, true],
      ["camera", { camera: camera(0) }, { camera: camera(5) }, false],
      ["camera", { camera: camera(0) }, { camera: null }, false],
      ["text", { text: { text: "a", opacity: 0 } }, { text: { text: "a", opacity: 1 } }, false],
      ["text", { text: { text: "a", opacity: 1 } }, { text: { text: "b", opacity: 1 } }, false],
    ];
    for (const [what, a, b, same] of pairs) expect(samePicture(of(a), of(b)), `${what} ${same}`).toBe(same);
  });

  it("a whole turn of the turntable ends as it begins, half a one does not", () => {
    const scene = sceneOf({ parts: [{ id: "p", placement: { move: [0, 0, 0], turn: [0, 0, 0, 1] }, fixed: false }], joints: [] } as unknown as Parameters<typeof sceneOf>[0]);
    const startView = { target: xyz(), eye: xyz(0, -200, 50), up: xyz(0, 0, 1), projection: "perspective", orthoHeight: 100 } as const;
    const count = (by: number): number => {
      const motion = motionIn(scene, [{ kind: "turntable", by, duration: 2000 }], { startView });
      return filmOf([{ end: 2000, pictureAt: (t) => pictureAt(motion, t) }], 30).count;
    };
    expect(count(360)).toBe(60);
    expect(count(180)).toBe(61);
  });
});

