// A picture of the user as light in the real picture program, from the document to the pixels: every direction of it is where it belongs, it is as bright as it says,
// a sun of a few pixels gives a clean picture with its shadow on the right side, and an orthographic view sees it too. Skipped when the program has not been built.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import type { RenderSetup } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, type FromProgram } from "../../../app/src/render/generated/protocol.ts";
import { photoStrengthOf } from "../../../app/src/render/light.ts";
import { buildScene, takeSnapshot, type LightPixels } from "../../../app/src/render/scene.ts";
import type { CameraPose } from "../../../app/src/viewport/types.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { describeUnless, nativeReleaseExe } from "../engine/helpers/builds.ts";
import { lampBox } from "../lights/helpers.ts";
import { COLORS, directionsPicture, evenPicture, irradiance, sunPicture } from "../surroundings/pictures-made.ts";
import { docWith, modelView } from "./helpers.ts";

const folder = process.env.HALFCUBE_RENDER_TEST_DIR ?? dirname(nativeReleaseExe);
const exe = join(folder, "halfcube-render.exe"), launcher = join(folder, "halfcube-engine-sandbox.exe");
const skip = process.platform !== "win32" || !existsSync(exe) || !existsSync(launcher) ? `picture program missing (${exe})` : false;

const SIZE = 96;
/** A cube of 20 mm that stands on the ground, its middle at the origin. */
const CUBE = lampBox("b1", [-10, -10, -10], [20, 20, 20]);
const OUT: Record<"right" | "left" | "back" | "front", Vec3> = { right: [1, 0, 0], left: [-1, 0, 0], back: [0, 1, 0], front: [0, -1, 0] };

/** The light behind a byte: the picture's tone curve below its bright part, and sRGB, the other way round. */
function lightOf(byte: number): number {
  const byteOf = (light: number): number => {
    const v = light - (light < 0.08 ? light - 6.25 * light * light : 0.04);
    return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  };
  let [low, high] = [0, 0.7];
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    [low, high] = byteOf(middle) < byte ? [middle, high] : [low, middle];
  }
  return low;
}

describeUnless(skip, "a picture of the user as light in the picture program with Cycles", () => {
  let transport: NativeTransport;
  const waiting: { wanted: string[]; done: (answer: { message: FromProgram; pixels: Uint8Array }) => void }[] = [];
  const next = (...wanted: string[]) => new Promise<{ message: FromProgram; pixels: Uint8Array }>((done) => waiting.push({ wanted, done }));
  beforeAll(async () => {
    transport = new NativeTransport({ exe, what: "render", launcher: { exe: launcher, args: ["--program=render", "--memory-mb=8192"] } });
    transport.onMessage = (header, payload) => {
      const message = readFromProgram(JSON.parse(header), payload?.byteLength ?? 0);
      const at = waiting.findIndex((w) => w.wanted.includes(message.type));
      if (at >= 0) waiting.splice(at, 1)[0]!.done({ message, pixels: new Uint8Array(payload ?? new ArrayBuffer(0)) });
    };
    await transport.start();
    const ready = next("ready");
    transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
    await ready;
  }, 60_000);
  afterAll(() => transport?.kill());

  let id = 0;
  async function picture(around: LightPixels, pose: Partial<CameraPose> & Pick<CameraPose, "eye" | "target">, { views = [CUBE], samples = 64, denoise = false, ...setup }: { views?: BodyView[]; samples?: number; denoise?: boolean } & Partial<RenderSetup> = {}) {
    const facts = { name: "Hof", checksum: "a".repeat(64), width: around.width, height: around.height, bytes: 100 };
    const doc = withRenderSetup(docWith(views.map((v) => ({ id: v.id }))), { ...DEFAULT_RENDER_SETUP, aspect: "square", ...setup, surroundings: facts });
    const { message, payload } = buildScene(takeSnapshot(doc, modelView(...views), { up: [0, 0, 1], projection: "perspective", orthoHeight: 60, ...pose }, undefined, 0.7)!, new Map(), ++id, undefined, around);
    const taken = next("sceneReady", "error");
    transport.send(JSON.stringify(message), payload);
    expect((await taken).message).toMatchObject({ type: "sceneReady" });
    const done = next("result", "error");
    transport.send(JSON.stringify({ type: "render", job: id, scene: id, size: { width: SIZE, height: SIZE }, samples, noiseThreshold: 0, seconds: 0, denoise }), null);
    const { message: result, pixels } = await done;
    expect(result).toMatchObject({ type: "result" });
    /** The mean light in a small square; across and up run from -1 to 1. */
    const at = (across: number, up: number): [number, number, number] => {
      const px = Math.round(((across + 1) / 2) * (SIZE - 1)), py = Math.round(((1 - up) / 2) * (SIZE - 1)), sum: [number, number, number] = [0, 0, 0];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) for (let c = 0; c < 3; c++) sum[c]! += lightOf(pixels[((py + dy) * SIZE + px + dx) * 4 + c]!) / 25;
      return sum;
    };
    return { pixels, at };
  }

  /** Which of the coloured directions this light comes from. */
  function directionOf(light: readonly number[], among: Readonly<Record<string, readonly number[]>> = COLORS): string {
    const length = Math.hypot(...light);
    const like = ([, c]: [string, readonly number[]]): number => c.reduce((sum, v, i) => sum + v * light[i]!, 0) / Math.hypot(...c) / length;
    return Object.entries(among).reduce((best, entry) => (like(entry) > like(best) ? entry : best))[0];
  }
  /** What a face gets that looks into each direction: half of everything there is, most of it from right in front. */
  const facing = (around: LightPixels & { rgbe: Uint8Array<ArrayBuffer> }) => Object.fromEntries(Object.entries({ ...OUT, up: [0, 0, 1] as Vec3 }).map(([name, normal]) => [name, irradiance(around, normal)]));
  /** Far above the cube, or beside it, so that nothing but the picture is seen. */
  const looking = (out: Vec3) => {
    const aside: Vec3 = Math.abs(out[2]) < 0.5 ? [0, 0, 500] : [500, 0, 0];
    return { eye: aside, target: aside.map((v, i) => v + 100 * out[i]!) as unknown as Vec3 };
  };

  it("has every direction where it belongs, seen behind the bodies and on them, not mirrored", async () => {
    const around = directionsPicture(256);
    for (const projection of ["perspective", "orthographic"] as const) {
      for (const [name, out] of Object.entries(OUT)) {
        const seen = await picture(around, { ...looking(out), projection }, { samples: 4 });
        expect(directionOf(seen.at(0, 0)), `${projection}, looking to the ${name}`).toBe(name);
      }
      expect(directionOf((await picture(around, { ...looking([0, 0, 1]), up: [0, 1, 0], projection }, { samples: 4 })).at(0, 0))).toBe("up");
    }
    // Between the back and the right: looking there, the back is on the left hand.
    const between = await picture(around, { ...looking([Math.SQRT1_2, Math.SQRT1_2, 0]) }, { samples: 4 });
    expect([directionOf(between.at(-0.5, 0)), directionOf(between.at(0.5, 0))]).toEqual(["back", "right"]);
    // Each side of the cube has the light of the direction it looks at.
    for (const [name, out] of Object.entries(OUT)) {
      const side = await picture(around, { eye: out.map((v) => 60 * v) as unknown as Vec3, target: [0, 0, 0] });
      expect(directionOf(side.at(0, 0), facing(around)), `the ${name} side`).toBe(name);
    }
  }, 180_000);

  it("turns counter-clockwise seen from above, as the lamps of a mood do", async () => {
    const around = directionsPicture(256);
    // What was in front has come to the right.
    const seen = await picture(around, looking([1, 0, 0]), { samples: 4, direction: 90 });
    expect(directionOf(seen.at(0, 0))).toBe("front");
    const side = await picture(around, { eye: [60, 0, 0], target: [0, 0, 0] }, { direction: 90 });
    expect(directionOf(side.at(0, 0), facing(around))).toBe("front");
  }, 60_000);

  it("shows in an orthographic view the very background of a perspective one", async () => {
    const around = directionsPicture(256);
    const pose = looking([0.6, 0.7, 0.2]);
    const [flat, deep] = [await picture(around, { ...pose, projection: "orthographic" }, { samples: 64 }), await picture(around, pose, { samples: 64 })];
    // The edges between two colours are drawn from random points inside a pixel.
    const other = flat.pixels.reduce((n, v, i) => n + (Math.abs(v - deep.pixels[i]!) > 24 ? 1 : 0), 0);
    expect(other / flat.pixels.length).toBeLessThan(0.005);
    // With the edge around the picture that the denoiser needs.
    const clean = await picture(around, { ...pose, projection: "orthographic" }, { samples: 64, denoise: true });
    expect(clean.pixels.reduce((n, v, i) => n + (Math.abs(v - flat.pixels[i]!) > 24 ? 1 : 0), 0) / flat.pixels.length).toBeLessThan(0.005);
  }, 60_000);

  it("is as bright as it says and as the brightness makes it, from one end to the other", async () => {
    // Under an even light a grey body is as bright as its colour says. Looked at from above, nothing else is near.
    const even = evenPicture(64, [0.2, 0.2, 0.2]);
    const above = { eye: [0, 0, 80] as Vec3, target: [0, 0, 0] as Vec3, up: [0, 1, 0] as Vec3 };
    const plain = await picture(even, above, { samples: 256 });
    const background = await picture(even, looking([1, 0, 0]), { samples: 4 });
    expect(background.at(0, 0)[1]).toBeCloseTo(0.2, 2);
    // A photograph so much darker or brighter, made up for by the brightness, gives the same.
    for (const brightness of [-100, -60, 40, 100]) {
      const other = evenPicture(64, [1, 1, 1].map(() => 0.2 / photoStrengthOf({ brightness })) as [number, number, number]);
      expect((await picture(other, looking([1, 0, 0]), { samples: 4, brightness })).at(0, 0)[1], `background at ${brightness}`).toBeCloseTo(0.2, 2);
      const share = (await picture(other, above, { samples: 256, brightness })).at(0, 0)[1] / plain.at(0, 0)[1];
      expect(share, `a body at ${brightness}`).toBeGreaterThan(0.97);
      expect(share, `a body at ${brightness}`).toBeLessThan(1.03);
    }
    // A sun of a few pixels gives a face as much light as the picture says.
    const sun = sunPicture(512, { azimuth: 90, elevation: 50, radius: 1.5, light: 2500, sky: 0.02 });
    const lit = await picture(sun, above, { samples: 256 });
    const share = lit.at(0, 0)[1] / plain.at(0, 0)[1], wanted = irradiance(sun, [0, 0, 1])[1]! / irradiance(even, [0, 0, 1])[1]!;
    console.info(`light of a small sun on a face: ${share.toFixed(3)} of the even light, expected ${wanted.toFixed(3)}`);
    expect(share / wanted).toBeGreaterThan(0.95);
    expect(share / wanted).toBeLessThan(1.05);
  }, 60_000);

  it("a small sun gives a clean picture and a shadow on the other side", async () => {
    const sun = sunPicture(1024, { azimuth: 90, elevation: 45, radius: 1.5, light: 25_000, sky: 0.15 });
    const above = { eye: [0, 0, 200] as Vec3, target: [0, 0, 0] as Vec3, up: [0, 1, 0] as Vec3 };
    const { pixels, at } = await picture(sun, above, { samples: 16 });
    // The sun is on the right: the shadow of the cube falls to the left.
    const [left, right] = [at(-0.29, 0)[1], at(0.29, 0)[1]];
    console.info(`ground to the left of the cube ${left.toFixed(3)}, to the right ${right.toFixed(3)}`);
    expect(left).toBeLessThan(0.6 * right);
    // Without looking for it on purpose, single pixels would be many times brighter than what is around them.
    let loud = 0;
    for (let y = 2; y < SIZE - 2; y++)
      for (let x = 2; x < SIZE - 2; x++) {
        const around: number[] = [];
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx || dy) around.push(pixels[((y + dy) * SIZE + x + dx) * 4 + 1]!);
        around.sort((a, b) => a - b);
        if (pixels[(y * SIZE + x) * 4 + 1]! > around[around.length - 1]! + 60) loud++;
      }
    expect(loud).toBeLessThanOrEqual(2);
  }, 60_000);

  it.each([1024, 4096])("the rim of a small sun leaves no dots, however long it is calculated and wherever it is turned to (%i pixels wide)", async (width) => {
    const sun = sunPicture(width, { azimuth: 90, elevation: 45, radius: (2.5 * width) / 2048, light: 30_000, sky: 0.35 });
    const pose = { eye: [-60, -60, 90] as Vec3, target: [-10, 0, -8] as Vec3 };
    let dark = 0, loud = 0;
    for (const direction of [0, 37.3]) {
      const { pixels } = await picture(sun, pose, { samples: 384, direction });
      for (let y = 1; y < SIZE - 1; y++)
        for (let x = 1; x < SIZE - 1; x++) {
          const near: number[] = [], here = pixels[(y * SIZE + x) * 4 + 1]!;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) near.push(pixels[((y + dy) * SIZE + x + dx) * 4 + 1]!);
          if (here < Math.min(...near) - 15) dark++;
          if (here > Math.max(...near) + 25) loud++;
        }
    }
    console.info(`${width} pixels wide: ${dark} dark and ${loud} bright dots`);
    expect([dark, loud]).toEqual([0, 0]);
  }, 120_000);

  it("leaves only the shadow on the ground, and without a background only light", async () => {
    const sun = sunPicture(512, { azimuth: 90, elevation: 45, radius: 2, light: 9000, sky: 0.15 });
    const pose = { eye: [0, -120, 70] as Vec3, target: [0, 0, 0] as Vec3 };
    const seen = await picture(sun, pose, { samples: 128 });
    // Beside the cube, away from the shadow, there is the picture itself.
    const clear = await picture(sun, { eye: [2000, -120, 70], target: [2000, 0, 0] }, { samples: 16 });
    for (const [x, y] of [[0.8, 0.5], [0.8, 0.8], [-0.85, 0.8]] as const) expect(Math.abs(seen.at(x, y)[1] / clear.at(x, y)[1] - 1)).toBeLessThan(0.12);
    const alone = await picture(sun, pose, { samples: 128, transparent: true });
    const alpha = (x: number, y: number): number => alone.pixels[(Math.round(((1 - y) / 2) * (SIZE - 1)) * SIZE + Math.round(((x + 1) / 2) * (SIZE - 1))) * 4 + 3]!;
    expect(alpha(0.8, 0.8)).toBe(0);
    expect(alpha(0, 0)).toBe(255);
    expect(alpha(-0.4, -0.15)).toBeGreaterThan(60);
    expect(alone.at(0, 0)[1]).toBeCloseTo(seen.at(0, 0)[1], 1);
  }, 60_000);
});
