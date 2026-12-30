// The textures of surfaces are made in portions: a large picture never holds the window up, a small one is there at once, and who waits for all of them waits long enough.
import { DataUtils, type DataTexture } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SurfacePicture, SurfaceTexture } from "../../../app/src/document/types.ts";
import { finished, inPortions, PORTION_MS, workUntil, type Portioned } from "../../../app/src/materials/portions.ts";
import { brightnessOf, seamlessPixels, seamlessWork, slopesOf, type SurfacePixels } from "../../../app/src/materials/surface-pixels.ts";
import { SurfaceTextures } from "../../../app/src/viewport/three-surface.ts";

const A = "a".repeat(64), B = "b".repeat(64), C = "c".repeat(64);
const rough = (width: number, height: number): SurfacePixels => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 2654435761) >>> 24;
  return { width, height, rgba };
};
const picture = (checksum: string, { width, height }: SurfacePixels): SurfacePicture => ({ checksum, type: "png", width, height, bytes: 1 });
const laid = (more: Partial<SurfaceTexture>): SurfaceTexture => ({ tileWidth: 10, tileHeight: 10, rotation: 0, ...more });

/** A view with these surfaces; `pass` is what the 3D view does when a picture is ready. */
function view(pixels: Map<string, SurfacePixels>, looks: SurfaceTexture[]) {
  let maps: ReturnType<SurfaceTextures["mapsOf"]>[] = [], passes = 0;
  const pass = (): void => {
    passes++;
    textures.begin();
    maps = looks.map((t) => textures.mapsOf(t));
    textures.end();
  };
  const textures = new SurfaceTextures(() => pass());
  const source = { get: (checksum: string) => pixels.get(checksum) ?? null, onReady: () => () => undefined, settled: () => Promise.resolve() };
  return { textures, pass, looks, start: () => textures.setSource(source), get maps() { return maps; }, get passes() { return passes; } };
}
const data = (t: unknown): ArrayLike<number> => (t as DataTexture).image.data as unknown as ArrayLike<number>;
const same = (a: ArrayLike<number>, b: ArrayLike<number>): boolean => a.length === b.length && Array.prototype.every.call(a, (v, i) => v === b[i]);

afterEach(() => vi.restoreAllMocks());

describe("work in portions", () => {
  it("stops when its time is over, and gives the same in the end", async () => {
    const p = rough(700, 500), whole = seamlessPixels({ ...p });
    const work = seamlessWork(p);
    expect(workUntil(work, -1).done).toBe(false);
    expect(Buffer.from(finished(work).rgba).equals(Buffer.from(whole.rgba))).toBe(true);
    expect(Buffer.from((await inPortions(seamlessWork({ ...p }))).rgba).equals(Buffer.from(whole.rgba))).toBe(true);
  });

  it("ends when it is stopped, with the reason", async () => {
    function* endless(): Portioned<never> {
      for (;;) yield;
    }
    const stop = new AbortController(), work = inPortions(endless(), stop.signal);
    setTimeout(() => stop.abort(new Error("stopped")), 5);
    await expect(work).rejects.toThrow("stopped");
  });
});

describe("the textures of a view", () => {
  it("small ones are there in the pass that asks for them", async () => {
    const p = rough(32, 32), v = view(new Map([[A, p]]), [laid({ color: picture(A, p), height: picture(A, p), relief: 0.5, seamless: true })]);
    v.start();
    expect(v.maps[0]!.color).not.toBeNull();
    expect(v.maps[0]!.slope).not.toBeNull();
    expect([v.textures.complete, v.textures.busy, v.passes]).toEqual([true, false, 1]);
    await v.textures.settled();
    v.textures.dispose();
  });

  it("large ones come one after the other, with the numbers they would have at once, and no turn of the window takes much longer than a portion", async () => {
    const p = rough(2048, 1500), v = view(new Map([[A, p], [B, p]]), [laid({ color: picture(A, p), roughness: picture(B, p), height: picture(B, p), relief: 0.5, seamless: true })]);
    let longest = 0, last = performance.now(), on = true;
    const look = (): void => {
      const now = performance.now();
      longest = Math.max(longest, now - last);
      last = now;
      if (on) setImmediate(look);
    };
    v.start();
    expect([v.textures.complete, v.textures.busy, v.maps[0]!.color]).toEqual([false, true, null]);
    last = performance.now();
    setImmediate(look);
    await v.textures.settled();
    on = false;
    expect([v.textures.complete, v.textures.busy]).toEqual([true, false]);
    // The pass that shows one texture can already finish the next one.
    expect(v.passes).toBeGreaterThan(1);
    expect(v.passes).toBeLessThanOrEqual(4);
    const whole = seamlessPixels(p), { color, roughness, slope } = v.maps[0]!;
    expect(same(data(color), whole.rgba)).toBe(true);
    expect(same(data(roughness), brightnessOf(whole))).toBe(true);
    expect(same(data(slope), Uint16Array.from(slopesOf(whole), (s) => DataUtils.toHalfFloat(s)))).toBe(true);
    // Far below the seconds it took in one go; the room is for a machine that is busy with other tests.
    expect(longest).toBeLessThan(PORTION_MS * 25);
    v.textures.dispose();
  });

  it("the picture as it is stands in while its version without edges is made", async () => {
    const p = rough(1600, 1600), v = view(new Map([[A, p]]), [laid({ color: picture(A, p) })]);
    v.start();
    await v.textures.settled();
    const plain = v.maps[0]!.color;
    v.looks[0] = laid({ color: picture(A, p), seamless: true });
    v.pass();
    expect(v.maps[0]!.color).toBe(plain);
    expect(v.textures.complete).toBe(false);
    await v.textures.settled();
    expect(v.maps[0]!.color).not.toBe(plain);
    v.textures.dispose();
  });

  it("one that nobody asks for any more is not made, one that is missing keeps nobody waiting, and the end lets everybody go", async () => {
    const p = rough(2048, 2048), v = view(new Map([[A, p], [B, p]]), [laid({ color: picture(A, p), height: picture(C, p), relief: 0.5 })]);
    v.start();
    v.looks[0] = laid({ height: picture(C, p), relief: 0.5 });
    v.pass();
    expect(v.textures.busy).toBe(false);
    await v.textures.settled();
    v.looks[0] = laid({ color: picture(B, p) });
    v.pass();
    const waiting = v.textures.settled();
    v.textures.dispose();
    await waiting;
  });

  it("one there is no memory for is said once, and its surface shows its plain values", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const p = rough(64, 64), broken = { ...p, get rgba(): Uint8Array<ArrayBuffer> { throw new RangeError("Array buffer allocation failed"); } };
    const v = view(new Map([[A, broken]]), [laid({ color: picture(A, p) })]);
    v.start();
    v.pass();
    await v.textures.settled();
    expect(v.maps[0]!.color).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    v.textures.dispose();
  });
});
