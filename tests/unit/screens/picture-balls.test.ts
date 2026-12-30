// The balls of the user's own pictures in the list of surfaces: a large picture is unpacked once for its ball and is not asked for again, whatever else is loaded.
import { describe, expect, it, vi } from "vitest";
import { SurfacePictures, type DecodePicture } from "../../../app/src/materials/surface-pictures.ts";
import { PictureBalls } from "../../../app/src/screens/main/surfaces/picture-balls.ts";

/** The header of a PNG file of this size. */
const png = (width: number, height: number, mark: number): Uint8Array => {
  const file = new Uint8Array(45), view = new DataView(file.buffer);
  file.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...Buffer.from("IHDR")]);
  view.setUint32(16, width);
  view.setUint32(20, height);
  file[44] = mark;
  return file;
};

function setup(width: number, height: number, count: number) {
  const kept = new Map(Array.from({ length: count }, (_, i) => [`p${i}`, png(width, height, i)])), told = new Set<(c: string) => void>();
  let atOnce = 0, most = 0;
  const decode = vi.fn<DecodePicture>(async (_file, header) => {
    most = Math.max(most, ++atOnce);
    await new Promise((done) => setTimeout(done));
    atOnce--;
    // The size counts here, not what is on it.
    return { width: header.width, height: header.height, rgba: new Uint8Array(4) };
  });
  const files = { bytesOf: (c: string) => kept.get(c), add: () => undefined, hold: () => () => undefined, onAdded: (f: (c: string) => void) => (told.add(f), () => void told.delete(f)) };
  const pictures = new SurfacePictures(files, { decode });
  return { balls: new PictureBalls(pictures), pictures, decode, most: () => most, arrive: (c: string, file: Uint8Array) => (kept.set(c, file), told.forEach((f) => f(c))) };
}
const wait = (ms = 80): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe("the balls of own pictures", () => {
  it("three pictures of 12 megapixels, more than are kept at hand, are unpacked once each and one after the other", async () => {
    const { balls, decode, most } = setup(4000, 3000, 3), told = vi.fn<() => void>();
    balls.subscribe(told);
    for (const c of ["p0", "p1", "p2"]) balls.ask(c, 16);
    await wait();
    expect(decode).toHaveBeenCalledTimes(3);
    expect(most()).toBe(1);
    expect(["p0", "p1", "p2"].map((c) => balls.get(c, 16)?.length)).toEqual([1024, 1024, 1024]);
    expect(told).toHaveBeenCalled();
  });

  it("another picture that becomes ready does not ask for them again, and a ball stays the same object", async () => {
    const { balls, pictures, decode } = setup(4000, 3000, 4);
    balls.ask("p0", 16);
    balls.ask("p1", 16);
    await wait();
    const ball = balls.get("p0", 16);
    pictures.get("p2");
    await wait();
    pictures.get("p3");
    await wait();
    balls.ask("p0", 16);
    await wait();
    expect(decode).toHaveBeenCalledTimes(4);
    expect(ball).not.toBeNull();
    expect(balls.get("p0", 16)).toBe(ball);
  });

  it("a picture whose file is not there yet gets its ball when the file comes", async () => {
    const { balls, decode, arrive } = setup(8, 8, 0);
    balls.ask("late", 16);
    await wait(10);
    expect(balls.get("late", 16)).toBeNull();
    arrive("late", png(8, 8, 1));
    await wait(20);
    expect(balls.get("late", 16)).not.toBeNull();
    expect(decode).toHaveBeenCalledTimes(1);
  });
});
