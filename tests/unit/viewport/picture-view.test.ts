// The view that draws the pictures of a video, over a stand-in: how large it is, what it is given and in which order, and that it is freed when it cannot start.
import { describe, expect, it } from "vitest";
import { composePlacements, invertPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { openPictureView, PICTURE_VIEW_HEIGHT, pictureSizeOf, type PictureSource } from "../../../app/src/viewport/picture-view.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import type { CameraPose } from "../../../app/src/viewport/types.ts";

const camera: CameraPose = { eye: [0, -500, 0], target: [0, 0, 0], up: [0, 0, 1], projection: "perspective", orthoHeight: 300 };
const id = sceneIdOf("b1", "");

const source = (change: Partial<PictureSource> = {}): PictureSource => ({
  shown: {
    calls: [{ key: "setStyle", args: ["style"] }, { key: "setBodies", args: [["body"]] }, { key: "setSketches", args: [[]] }],
    opacities: new Map([[id, 0.4]]),
    graphics: { resolutionScale: 2 } as PictureSource["shown"]["graphics"],
    displayStyle: "shadedEdges",
    renderer: "auto",
  },
  inverse: null,
  camera,
  ...change,
});

function standIn(fails: string | null = null) {
  const calls: [string, unknown[]][] = [];
  const options: Record<string, unknown>[] = [];
  const viewport = new Proxy({}, {
    get: (_, name) =>
      name === "then" ? undefined : (...args: unknown[]) => {
        calls.push([String(name), args]);
        if (name === fails) throw new Error("no memory");
        return name === "whenComplete" || name === "drawPicture" ? Promise.resolve() : undefined;
      },
  });
  return { calls, options, create: (async (o: Record<string, unknown>) => (options.push(o), viewport)) as unknown as Parameters<typeof openPictureView>[3] };
}

describe("the size", () => {
  it("is the same view in every size of the picture, only finer", () => {
    for (const [w, h] of [[1280, 720], [1920, 1080], [3840, 2160]] as const) {
      const size = pictureSizeOf(w, h, 1);
      expect([size.width, size.height]).toEqual([1280, PICTURE_VIEW_HEIGHT]);
      expect(Math.round(size.width * size.pixelRatio)).toBe(w);
    }
  });

  it("is drawn finer as the quality asks, but never with more pixels than the largest video has", () => {
    expect(pictureSizeOf(1280, 720, 2).pixelRatio).toBe(2);
    expect(pictureSizeOf(1920, 1080, 2).pixelRatio).toBe(3);
    expect(pictureSizeOf(1920, 1080, 4).pixelRatio).toBe(3);
    expect(pictureSizeOf(3840, 2160, 2).pixelRatio).toBe(3);
    expect(pictureSizeOf(1280, 720, 0.5).pixelRatio).toBe(1);
  });
});

describe("what it shows", () => {
  it("is what the visible view showed, without grid and origin, and complete before the first picture", async () => {
    const s = standIn();
    const view = await openPictureView(source(), 1920, 1080, s.create);
    expect(s.options[0]).toMatchObject({ style: "style", renderer: "auto", displayStyle: "shadedEdges", testHooks: false });
    expect(s.calls.map(([name]) => name)).toEqual(["setGridVisible", "setOriginVisible", "setStyle", "setBodies", "setBodyOpacity", "setSketches", "whenComplete"]);
    expect(s.calls[4]![1]).toEqual([id, 0.4]);
    s.calls.length = 0;
    const read = (): void => undefined;
    const places = new Map<typeof id, Placement>([[id, { move: [1, 2, 3], turn: [0, 0, 0, 1] } satisfies Placement]]);
    await view.draw({ places, fades: new Map([[id, 0.5]]), camera: null }, read);
    expect(s.calls.map(([name]) => name)).toEqual(["setLivePlacements", "setLiveFades", "setCameraPose", "drawPicture"]);
    expect(s.calls[0]![1][0]).toBe(places);
    expect(s.calls[2]![1]).toEqual([camera, false]);
    view.dispose();
    expect(s.calls.at(-1)![0]).toBe("dispose");
  });

  it("the document lies elsewhere in the view: places and camera are carried over", async () => {
    const s = standIn();
    const frame: Placement = { move: [10, 0, 0], turn: [0, 0, 0, 1] };
    const inverse = invertPlacement(frame);
    const view = await openPictureView(source({ inverse }), 1280, 720, s.create);
    s.calls.length = 0;
    await view.draw({ places: new Map([[id, frame]]), fades: new Map(), camera }, () => undefined);
    expect((s.calls[0]![1][0] as Map<unknown, Placement>).get(id)).toEqual(composePlacements(inverse, frame));
    expect((s.calls[2]![1][0] as CameraPose).eye[0]).toBeCloseTo(-10, 9);
  });

  it("a view that cannot take the content is freed", async () => {
    const s = standIn("setBodies");
    await expect(openPictureView(source(), 1280, 720, s.create)).rejects.toThrow("no memory");
    expect(s.calls.at(-1)![0]).toBe("dispose");
  });
});
