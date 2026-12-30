// Pictures on surfaces in the real picture program: every pixel of a rendered ball has the colour that the formula of the 3D view (materials/box-projection.ts) gives for
// its place on the body, whichever way the ball is turned and wherever it lies in its body. Skipped when the program has not been built.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { applyDirection, invertPlacement } from "../../../app/src/assembly/placement.ts";
import { boxSides, NUMBERS, tilingOf } from "../../../app/src/materials/box-projection.ts";
import { brightnessOf, type SurfacePixels } from "../../../app/src/materials/surface-pixels.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, type FromProgram, type RenderLight, type RenderLook, type RenderSurface, type SceneMessage } from "../../../app/src/render/generated/protocol.ts";
import { quatNormalize, quatRotate, type Quat } from "../../../app/src/viewport/rotation.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { checker, hills } from "../../fixtures/surfaces/patterns.ts";
import { describeUnless, nativeReleaseExe } from "../engine/helpers/builds.ts";

const folder = process.env.HALFCUBE_RENDER_TEST_DIR ?? dirname(nativeReleaseExe);
const exe = join(folder, "halfcube-render.exe"), launcher = join(folder, "halfcube-engine-sandbox.exe");
const skip = process.platform !== "win32" || !existsSync(exe) || !existsSync(launcher) ? `picture program missing (${exe})` : false;

const SIZE = 160, RADIUS = 0.05;
const even = (v: number) => ({ r: v, g: v, b: v });

/** A ball of many triangles with its true normals (m). */
function ball(): { positions: Float32Array; normals: Float32Array; indices: Uint32Array } {
  const rows = 128, columns = 256, normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= rows; i++)
    for (let k = 0; k <= columns; k++) {
      const a = (Math.PI * i) / rows, b = (2 * Math.PI * k) / columns;
      normals.push(Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a));
      if (i === rows || k === columns) continue;
      const at = i * (columns + 1) + k, below = at + columns + 1;
      if (i > 0) indices.push(at, below, at + 1);
      if (i < rows - 1) indices.push(at + 1, below, below + 1);
    }
  return { positions: Float32Array.from(normals, (v) => v * RADIUS), normals: new Float32Array(normals), indices: new Uint32Array(indices) };
}

function sceneOf(id: number, look: Partial<RenderLook>, pictures: { kind: "color" | "value"; pixels: SurfacePixels }[], origin: Vec3, turn: Quat, light = 0.7, lamps: RenderLight["lamps"] = []): { message: SceneMessage; payload: ArrayBuffer } {
  const parts: Uint8Array[] = [];
  let length = 0;
  const put = (a: Float32Array | Uint32Array | Uint8Array): { offset: number; byteLength: number } => {
    const offset = length;
    parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array((16 - (a.byteLength % 16)) % 16));
    length += a.byteLength + ((16 - (a.byteLength % 16)) % 16);
    return { offset, byteLength: a.byteLength };
  };
  const { positions, normals, indices } = ball();
  const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((d) => quatRotate(turn, d)) as [Vec3, Vec3, Vec3];
  const message: SceneMessage = {
    type: "scene", scene: id,
    meshes: [{ vertexCount: positions.length / 3, triangleCount: indices.length / 3, positions: put(positions), normals: put(normals), indices: put(indices), look: 0, origin: { x: origin[0], y: origin[1], z: origin[2] } }],
    instances: [{ mesh: 0, matrix: [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0] }],
    looks: [{ color: even(0.5), metalness: 0, roughness: 1, transmission: 0, ior: 1, opacity: 1, ...look }],
    textures: pictures.map(({ kind, pixels }) => ({ width: pixels.width, height: pixels.height, kind, pixels: put(kind === "color" ? pixels.rgba : brightnessOf(pixels)) })),
    light: { zenith: even(light), horizon: even(light), lamps, exposure: 1 },
    ground: { z: -1, color: even(0), roughness: 1, mirror: false, background: even(0), transparent: true },
    camera: { projection: "orthographic", eye: { x: 0, y: 0, z: 1 }, forward: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 }, fovY: 0.5, height: 2.2 * RADIUS, near: 0, far: 10, aperture: 0, focus: 1 },
  };
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return { message, payload: out.buffer };
}

/** What the picture has at a place given in tiles, between the pixels too, as linear light. */
function lookUp({ width, height, rgba }: SurfacePixels, u: number, v: number): [number, number, number] {
  const x = (u - Math.floor(u)) * width - 0.5, y = (1 - (v - Math.floor(v))) * height - 0.5, [x0, y0] = [Math.floor(x), Math.floor(y)];
  const out: [number, number, number] = [0, 0, 0];
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const w = (dx ? x - x0 : 1 - x + x0) * (dy ? y - y0 : 1 - y + y0), at = (((y0 + dy + height) % height) * width + ((x0 + dx + width) % width)) * 4;
    for (const c of [0, 1, 2] as const) out[c] += w * (rgba[at + c]! / 255 <= 0.04045 ? rgba[at + c]! / 255 / 12.92 : ((rgba[at + c]! / 255 + 0.055) / 1.055) ** 2.4);
  }
  return out;
}

/** The tone curve of the picture below its bright part, and sRGB. */
function bytesOf(light: readonly number[]): number[] {
  const low = Math.min(...light), off = low < 0.08 ? low - 6.25 * low * low : 0.04;
  return light.map((v) => v - off).map((v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
}

describeUnless(skip, "pictures on surfaces with Cycles", () => {
  let transport: NativeTransport | undefined;
  let next: { wanted: string[]; done: (a: { message: FromProgram; pixels: Uint8Array }) => void } | null = null;
  const answer = (...wanted: string[]): Promise<{ message: FromProgram; pixels: Uint8Array }> => new Promise((done) => (next = { wanted: [...wanted, "error"], done }));
  beforeAll(async () => {
    transport = new NativeTransport({ exe, what: "render", launcher: { exe: launcher, args: ["--program=render", "--memory-mb=8192"] } });
    transport.onMessage = (header, payload) => {
      const message = readFromProgram(JSON.parse(header), payload?.byteLength ?? 0);
      if (!next?.wanted.includes(message.type)) return;
      const { done } = next;
      next = null;
      done({ message, pixels: new Uint8Array(payload ?? new ArrayBuffer(0)) });
    };
    await transport.start();
    const ready = answer("ready");
    transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
    await ready;
  }, 60_000);
  afterAll(() => transport?.kill());

  let id = 0;
  async function picture(...rest: Parameters<typeof sceneOf> extends [number, ...infer R] ? R : never): Promise<Uint8Array> {
    const { message, payload } = sceneOf(++id, ...rest);
    const taken = answer("sceneReady");
    transport!.send(JSON.stringify(message), payload);
    expect((await taken).message).toEqual({ type: "sceneReady", scene: id });
    const done = answer("result");
    transport!.send(JSON.stringify({ type: "render", job: id, scene: id, size: { width: SIZE, height: SIZE }, samples: 64, noiseThreshold: 0, seconds: 0, denoise: false }), null);
    const { message: result, pixels } = await done;
    expect(result).toMatchObject({ type: "result" });
    return pixels;
  }

  const TILE = { tileWidth: 0.031, tileHeight: 0.023 };
  const turned = quatNormalize([0.3, -0.5, 0.2, 0.8]);
  /** Every pixel well inside the ball with its place on the body (m) and its normal there. */
  function* places(origin: Vec3, turn: Quat): Generator<{ at: number; x: number; y: number; point: Vec3; normal: Vec3 }> {
    const back = invertPlacement({ move: [0, 0, 0], turn });
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const px = (((x + 0.5) / SIZE) * 2 - 1) * 1.1, py = (1 - ((y + 0.5) / SIZE) * 2) * 1.1, rest = 1 - px * px - py * py;
        if (rest < 0.12) continue;
        const normal = applyDirection(back, [px, py, Math.sqrt(rest)]);
        yield { at: (y * SIZE + x) * 4, x, y, normal, point: [origin[0] + normal[0] * RADIUS, origin[1] + normal[1] * RADIUS, origin[2] + normal[2] * RADIUS] };
      }
  }

  it.each([
    ["at rest", [0, 0, 0], [0, 0, 0, 1], 0],
    ["turned, away from the origin of its body, with a turned picture", [0.312, -0.207, 0.118], turned, 25],
    ["seen from below", [0.01, 0.02, 0.03], [1, 0, 0, 0], -70],
    ["at less than full strength, over the colour of the surface", [0.1, 0, 0], turned, 10, 0.35],
  ] as [string, Vec3, Quat, number, number?][])("a colour lies where the formula says: %s", async (_name, origin, turn, rotation, strength = 1) => {
    const pattern = checker(64), surface: RenderSurface = { color: 0, ...TILE, rotation, relief: 0, strength }, plain = [0.6, 0.2, 0.05];
    const pixels = await picture({ surface, color: { r: plain[0]!, g: plain[1]!, b: plain[2]! } }, [{ kind: "color", pixels: pattern }], origin, turn, 1);
    const flat = await picture({ color: even(0.4) }, [], origin, turn, 1);
    const tiling = tilingOf({ ...TILE, rotation });
    let sum = 0, count = 0, far = 0;
    for (const { at, point, normal } of places(origin, turn)) {
      const light = [0, 0, 0];
      for (const s of boxSides(NUMBERS, point, normal, tiling)) if (s.weight > 0) lookUp(pattern, s.u, s.v).forEach((v, c) => (light[c]! += v * s.weight));
      // How much of the light a matt surface gives back is measured, not assumed.
      const share = brightnessAt(flat, at) / 0.4;
      const wanted = bytesOf(light.map((v, c) => (v * strength + plain[c]! * (1 - strength)) * share));
      const off = Math.max(...wanted.map((v, c) => Math.abs(v - pixels[at + c]!)));
      sum += off;
      count++;
      if (off > 40) far++;
    }
    expect(count).toBeGreaterThan(10_000);
    expect(sum / count).toBeLessThan(5);
    // Pixels on the line between two fields.
    expect(far / count).toBeLessThan(0.06);
  }, 120_000);

  it("what rises to one side looks to the other: a slope is bright under a lamp from below it and dark under one from above it", async () => {
    // A picture that rises evenly from its left to its right edge, and is as large as the ball: over the middle of the ball it only rises.
    const size = 64, rgba = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) rgba.fill(Math.round(((i % size) / (size - 1)) * 255), i * 4, i * 4 + 4);
    const slope = { kind: "value" as const, pixels: { width: size, height: size, rgba } };
    const surface: RenderSurface = { height: 0, tileWidth: 0.1, tileHeight: 0.1, rotation: 0, relief: 0.05, strength: 1 };
    const middle = ((SIZE / 2) * SIZE + SIZE / 2) * 4;
    const seen = async (side: 1 | -1, look: Partial<RenderLook>): Promise<number> => {
      const d = Math.SQRT1_2, lamp = { center: { x: side * d, y: 0, z: d }, right: { x: d, y: 0, z: -side * d }, up: { x: 0, y: 1, z: 0 }, width: 0.3, height: 0.3, radiance: even(8) };
      return (await picture(look, look.surface ? [slope] : [], [0.05, 0, 0], [0, 0, 0, 1], 0, [lamp]))[middle]!;
    };
    const flat = await seen(-1, {});
    expect(flat).toBeGreaterThan(20);
    expect(Math.abs((await seen(1, {})) - flat), "the lamps are alike").toBeLessThan(6);
    expect(await seen(-1, { surface }), "lit from the lower side").toBeGreaterThan(flat + 10);
    expect(await seen(1, { surface }), "lit from the higher side").toBeLessThan(flat - 10);
  }, 120_000);

  it("a height tilts the light, a roughness and a coat change the shine, a glow shines without any light", async () => {
    const grey = { kind: "value" as const, pixels: hills(64, 1) }, rest: [Vec3, Quat] = [[0, 0, 0], [0, 0, 0, 1]];
    const spread = (p: Uint8Array): number => {
      const values = [...places(...rest)].map(({ at }) => p[at]!), mean = values.reduce((a, b) => a + b, 0) / values.length;
      return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
    };
    const plain = await picture({ metalness: 1, roughness: 0.4 }, [], ...rest), bumpy = await picture({ metalness: 1, roughness: 0.4, surface: { height: 0, ...TILE, rotation: 0, relief: 0.004, strength: 1 } }, [grey], ...rest);
    expect(spread(bumpy)).toBeGreaterThan(spread(plain) + 2);
    const glow = await picture({ color: even(0), glow: { r: 0.4, g: 0.1, b: 0 } }, [], ...rest, 0);
    const middle = ((SIZE / 2) * SIZE + SIZE / 2) * 4;
    expect(glow[middle]!).toBeGreaterThan(120);
    expect(glow[middle + 2]!).toBeLessThan(20);
  }, 120_000);
});

/** The light behind a grey pixel. */
function brightnessAt(pixels: Uint8Array, at: number): number {
  let [low, high] = [0, 0.7];
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    [low, high] = bytesOf([middle, middle, middle])[0]! < pixels[at]! ? [middle, high] : [low, middle];
  }
  return low;
}
