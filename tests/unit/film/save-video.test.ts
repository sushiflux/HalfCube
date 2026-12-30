// The video of a film with a scripted encoder: every picture once and in order, as far as the film is, and what is said when one cannot be read.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilmPictureError } from "../../../app/src/film/pictures.ts";
import { writeFilm } from "../../../app/src/film/save-video.ts";
import { FakeEncoders, Frame, GreyCanvas, MemorySink } from "../video/helpers.ts";

const film = { width: 1280, height: 720, fps: 30 };
/** What the encoder was given, picture by picture. */
let given: { pixels: Uint8Array; format?: string; colorSpace?: VideoColorSpaceInit }[] = [];
beforeEach(() => {
  given = [];
  vi.stubGlobal("VideoFrame", class extends Frame {
    constructor(pixels: Uint8Array, init: { timestamp: number; format?: string; colorSpace?: VideoColorSpaceInit }) {
      super(given.length, init.timestamp);
      given.push({ pixels, format: init.format, colorSpace: init.colorSpace });
    }
  });
  // Every picture is of one grey, brighter from one to the next.
  vi.stubGlobal("OffscreenCanvas", GreyCanvas);
});
afterEach(() => vi.unstubAllGlobals());

function rig(lost?: number) {
  const encoders = new FakeEncoders(), sink = new MemorySink(), loaded: number[] = [], open = new Set<number>();
  const load = (index: number): Promise<ImageBitmap> => {
    if (index === lost) return Promise.reject(new FilmPictureError({ reason: "picture_lost", detail: "", picture: index + 1 }));
    loaded.push(index);
    open.add(index);
    return Promise.resolve({ index, close: () => open.delete(index) } as unknown as ImageBitmap);
  };
  const progress: number[] = [];
  const write = (count: number, signal = new AbortController().signal) => writeFilm({ film, count, pictures: { load }, sink, signal, encoders: encoders.factory as never, onProgress: (done) => void progress.push(done) });
  return { write, sink, loaded, open, progress };
}

describe("the video of a film", () => {
  it("has every finished picture once, in order, and none stays open", async () => {
    const r = rig();
    expect((await r.write(12)).kind).toBe("saved");
    expect(r.loaded).toEqual(Array.from({ length: 12 }, (_, i) => i));
    expect(r.progress.at(-1)).toBe(12);
    expect(r.open.size).toBe(0);
    expect(given.map(({ pixels }) => pixels[0])).toEqual(Array.from({ length: 12 }, (_, i) => Math.round(16 + (i * 10 * 219) / 255)));
  });

  it("gives the encoder limited-range pictures and says so: of others it makes a video that is too bright", async () => {
    await rig().write(1);
    expect(given).toMatchObject([{ format: "I420", colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } }]);
    expect(given[0]!.pixels).toHaveLength(film.width * film.height * 1.5);
  });

  it("is not made without a picture that is broken, and says which", async () => {
    const r = rig(5);
    expect(await r.write(12)).toEqual({ kind: "lost", problem: { reason: "picture_lost", detail: "", picture: 6 } });
    expect(r.open.size).toBe(0);
  });

  it("can be cancelled", async () => {
    const r = rig(), abort = new AbortController();
    abort.abort();
    expect((await r.write(12, abort.signal)).kind).toBe("cancelled");
  });
});
