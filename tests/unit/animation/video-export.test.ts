// What the video of an animation gives the encoder: every picture as it was drawn, in the colours of a video. The view, the text and the encoder are stand-ins.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { exportVideo } from "../../../app/src/screens/main/animation/video-export.ts";
import { FakeEncoders, Frame, GreyCanvas, MemorySink } from "../video/helpers.ts";
import { turned } from "../assembly/linkage.ts";
import { animationOf, sceneOf, aboutZ, xyz } from "./scene.ts";

const encoders = vi.hoisted(() => ({ factory: null as unknown }));
vi.mock("../../../app/src/video/webcodecs.ts", () => ({ webCodecsEncoders: () => encoders.factory }));
vi.mock("../../../app/src/viewport/index.ts", () => ({ createPictureViewport: null, GraphicsLostError: class extends Error {} }));
vi.mock("../../../app/src/screens/main/animation/text-painter.ts", () => ({ loadTextFont: () => Promise.resolve(), TextPainter: class { draw(): void {} } }));
vi.mock("../../../app/src/viewport/picture-view.ts", () => ({
  PICTURE_VIEW_HEIGHT: 720,
  openPictureView: () => {
    let index = 0;
    return Promise.resolve({ draw: (_: unknown, read: (canvas: unknown) => void) => Promise.resolve(read({ index: index++ })), dispose: () => undefined });
  },
}));

/** The format of the frames the browser engine makes of a canvas. */
let ofCanvas = "RGBX";
const given: { pixels: unknown; format?: string; colorSpace?: VideoColorSpaceInit }[] = [];
const made: Frame[] = [];
beforeEach(() => {
  given.length = made.length = 0;
  encoders.factory = new FakeEncoders().factory;
  vi.stubGlobal("OffscreenCanvas", GreyCanvas);
  vi.stubGlobal("VideoFrame", class extends Frame {
    readonly format: string;
    constructor(pixels: unknown, init: { timestamp: number; format?: string; colorSpace?: VideoColorSpaceInit }) {
      super(Math.round((init.timestamp * 30) / 1e6), init.timestamp);
      this.format = init.format ?? ofCanvas;
      made.push(this);
      given[this.index] = { pixels, format: this.format, colorSpace: init.colorSpace };
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

async function exported(): Promise<void> {
  const scene = sceneOf({ parts: [{ id: "box", placement: turned(0) }], joints: [] });
  const animation = animationOf([{ kind: "place", part: "box", offset: xyz(100), turn: aboutZ(0), duration: 200 }]);
  const result = await exportVideo({
    source: { input: { ...scene, doc: { ...scene.doc, animations: [animation] }, link: null }, view: {} as never },
    animations: [animation.id],
    format: { width: 1280, height: 720, fps: 30 },
    sink: new MemorySink(),
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
  expect(result).toMatchObject({ kind: "saved", frames: 7 });
  expect(given).toHaveLength(7);
  expect(made.every((frame) => frame.closed === 1)).toBe(true);
}

it("a picture on the graphics card goes to the encoder as it is", async () => {
  ofCanvas = "RGBX";
  await exported();
  expect(made).toHaveLength(7);
  expect(given.every(({ pixels }) => pixels instanceof GreyCanvas)).toBe(true);
});

it.each(["BGRX", "BGRA"])("of a picture in main memory (%s) the encoder gets limited-range pixels that say so: left to itself it makes a video that is too bright", async (format) => {
  ofCanvas = format;
  await exported();
  for (const [i, { pixels, format, colorSpace }] of given.entries()) {
    expect({ format, colorSpace }).toEqual({ format: "I420", colorSpace: { primaries: "bt709", transfer: "bt709", matrix: "bt709", fullRange: false } });
    expect(pixels).toHaveLength(1280 * 720 * 1.5);
    expect((pixels as Uint8Array)[0]).toBe(Math.round(16 + (i * 10 * 219) / 255));
  }
});
