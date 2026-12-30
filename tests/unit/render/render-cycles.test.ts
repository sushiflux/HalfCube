// The real picture program (halfcube-render with Cycles) behind the real launcher: it runs in the strictest sandbox, light has the strength the protocol
// says, bodies lie where the camera says, and a cancel is quick. Skipped when it has not been built (render/scripts/build-windows.ps1 -Install).
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  RENDER_CANCEL_GRACE_MS,
  RENDER_PROTOCOL_VERSION,
  readFromProgram,
  type FromProgram,
  type RenderCamera,
  type RenderGround,
  type RenderLight,
  type RenderLook,
  type RenderMessage,
  type SceneMessage,
} from "../../../app/src/render/generated/protocol.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { describeUnless, nativeReleaseExe } from "../engine/helpers/builds.ts";

const folder = process.env.HALFCUBE_RENDER_TEST_DIR ?? dirname(nativeReleaseExe);
const exe = join(folder, "halfcube-render.exe"), launcher = join(folder, "halfcube-engine-sandbox.exe");
const skip = process.platform !== "win32" || !existsSync(exe) || !existsSync(launcher) ? `picture program missing (${exe})` : false;

type Answer = { message: FromProgram; pixels: Uint8Array };
const SIZE = 64;

const NO_LIGHT = { r: 0, g: 0, b: 0 };
const grey = (v: number) => ({ r: v, g: v, b: v });
const MATTE: RenderLook = { color: grey(0.5), metalness: 0, roughness: 1, transmission: 0, ior: 1, opacity: 1 };
/** Straight down from 1 m onto a square of 0.2 m, which fills the picture. */
const DOWN: RenderCamera = {
  projection: "orthographic", eye: { x: 0, y: 0, z: 1 }, forward: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 },
  fovY: 0.5, height: 0.1, near: 0, far: 10, aperture: 0, focus: 1,
};
const GROUND: RenderGround = { z: -1, color: grey(0), roughness: 1, mirror: false, background: NO_LIGHT, transparent: true };

/** A level square of `side` metres at height 0, seen from above. */
function square(id: number, side: number, over: { light?: Partial<RenderLight>; look?: Partial<RenderLook>; camera?: Partial<RenderCamera>; ground?: Partial<RenderGround>; at?: [number, number] }) {
  const h = side / 2;
  const positions = new Float32Array([-h, -h, 0, h, -h, 0, h, h, 0, -h, h, 0]), normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint32Array([0, 1, 2, 0, 2, 3]);
  const payload = new Uint8Array(120);
  payload.set(new Uint8Array(positions.buffer), 0);
  payload.set(new Uint8Array(normals.buffer), 48);
  payload.set(new Uint8Array(indices.buffer), 96);
  const [x, y] = over.at ?? [0, 0];
  const message: SceneMessage = {
    type: "scene", scene: id,
    meshes: [{ vertexCount: 4, triangleCount: 2, positions: { offset: 0, byteLength: 48 }, normals: { offset: 48, byteLength: 48 }, indices: { offset: 96, byteLength: 24 }, look: 0 }],
    instances: [{ mesh: 0, matrix: [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, 0] }],
    looks: [{ ...MATTE, ...over.look }], textures: [],
    light: { zenith: NO_LIGHT, horizon: NO_LIGHT, lamps: [], exposure: 1, ...over.light },
    ground: { ...GROUND, ...over.ground },
    camera: { ...DOWN, ...over.camera },
  };
  return { message, payload: payload.buffer };
}

/** The scene with a pane of 0.3 m, `thick` metres, 0.1 m above the square; or with two of them in one body that meet like a roof along the y axis, 0.3 m above it. */
function withPane({ message, payload }: ReturnType<typeof square>, thick: number, look: Partial<RenderLook>, roof = false): ReturnType<typeof square> {
  const positions: number[] = [], normals: number[] = [];
  // Which way a pane falls, -1 or 1; 0 for the level one.
  for (const fall of roof ? [-1, 1] : [0]) for (const axis of [0, 1, 2])
    for (const side of [-1, 1]) {
      const at = (u: number, v: number): void => {
        const p = [0, 0, 0], n = [0, 0, 0];
        [p[axis], p[(axis + 1) % 3], p[(axis + 2) % 3], n[axis]] = [side, u, v, side];
        if (fall) {
          const along = 0.15 * (p[0]! + 1) + thick / 2, out = (p[2]! * thick) / 2, c = Math.SQRT1_2;
          positions.push(fall * c * (along + out), p[1]! * 0.15, 0.3 + c * (out - along));
          normals.push(fall * c * (n[0]! + n[2]!), n[1]!, c * (n[2]! - n[0]!));
        } else {
          positions.push(p[0]! * 0.15, p[1]! * 0.15, 0.1 + (p[2]! * thick) / 2);
          normals.push(...n);
        }
      };
      const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
      for (const [u, v] of side > 0 === fall >= 0 ? corners : corners.toReversed()) at(u, v);
    }
  return withBody({ message, payload }, positions, normals, look);
}

/** The scene with one more body, given corner by corner. */
function withBody({ message, payload }: ReturnType<typeof square>, positions: number[], normals: number[], look: Partial<RenderLook>): ReturnType<typeof square> {
  const count = positions.length / 3, floats = count * 12;
  const start = Math.ceil(payload.byteLength / 16) * 16, out = new Uint8Array(start + count * 28);
  out.set(new Uint8Array(payload), 0);
  out.set(new Uint8Array(new Float32Array(positions).buffer), start);
  out.set(new Uint8Array(new Float32Array(normals).buffer), start + floats);
  out.set(new Uint8Array(Uint32Array.from({ length: count }, (_, i) => i).buffer), start + 2 * floats);
  const mesh = {
    vertexCount: count, triangleCount: count / 3, look: message.looks.length,
    positions: { offset: start, byteLength: floats }, normals: { offset: start + floats, byteLength: floats }, indices: { offset: start + 2 * floats, byteLength: count * 4 },
  };
  return {
    message: {
      ...message,
      meshes: [...message.meshes, mesh],
      instances: [...message.instances, { mesh: message.meshes.length, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }],
      looks: [...message.looks, { ...MATTE, ...look }],
    },
    payload: out.buffer,
  };
}

/** A quarter of a pipe along the y axis, open to below, cut into `steps` flat pieces; seen from above between its radii (m). */
function vault(inner: number, outer: number, steps: number): [positions: number[], normals: number[]] {
  const positions: number[] = [], normals: number[] = [];
  const piece = (corners: number[][], normalsOf: number[][]): void => [0, 1, 2, 0, 2, 3].forEach((i) => (positions.push(...corners[i]!), normals.push(...normalsOf[i]!)));
  const at = (radius: number, i: number, y: number): number[] => {
    const angle = Math.PI / 4 + (Math.PI / 2) * (i / steps);
    return [radius * Math.cos(angle), y, radius * Math.sin(angle)];
  };
  const y = 0.05;
  for (let i = 0; i < steps; i++) {
    const [a, b] = [at(1, i, 0), at(1, i + 1, 0)], down = [a, b].map((n) => n.map((v) => -v));
    piece([at(outer, i, -y), at(outer, i, y), at(outer, i + 1, y), at(outer, i + 1, -y)], [a, a, b, b]);
    piece([at(inner, i + 1, -y), at(inner, i + 1, y), at(inner, i, y), at(inner, i, -y)], [down[1]!, down[1]!, down[0]!, down[0]!]);
    for (const side of [-1, 1]) {
      const edge = [at(outer, i, side * y), at(outer, i + 1, side * y), at(inner, i + 1, side * y), at(inner, i, side * y)], n = [0, side, 0];
      piece(side > 0 ? edge.toReversed() : edge, [n, n, n, n]);
    }
  }
  for (const [i, turn] of [[0, 1], [steps, -1]] as const) {
    const end = [at(inner, i, -y), at(inner, i, y), at(outer, i, y), at(outer, i, -y)], [x, , z] = at(1, i, 0), n = [z! * turn, 0, -x! * turn];
    piece(turn > 0 ? end : end.toReversed(), [n, n, n, n]);
  }
  return [positions, normals];
}

/** The light behind a byte, the other way round. */
function lightOf(byte: number): number {
  let [low, high] = [0, 0.7];
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    [low, high] = exactByteOf(middle) < byte ? [middle, high] : [low, middle];
  }
  return low;
}

/** The byte of a grey light after the picture's tone curve below its bright part, and sRGB. */
const byteOf = (light: number): number => Math.round(exactByteOf(light));
function exactByteOf(light: number): number {
  const v = light - (light < 0.08 ? light - 6.25 * light * light : 0.04);
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
}

describeUnless(skip, "the picture program with Cycles", () => {
  let transport: NativeTransport | undefined;
  let level = "";
  let hello: FromProgram;
  const waiting: { wanted: string[]; done: (answer: Answer) => void }[] = [];
  const next = (...wanted: string[]): Promise<Answer> => new Promise((done) => waiting.push({ wanted, done }));

  async function begin(memoryMb: number): Promise<void> {
    transport?.kill();
    transport = new NativeTransport({ exe, what: "render", launcher: { exe: launcher, args: ["--program=render", `--memory-mb=${memoryMb}`] } });
    transport.onSandbox = (report) => (level = report.level);
    transport.onMessage = (header, payload) => {
      const message = readFromProgram(JSON.parse(header), payload?.byteLength ?? 0);
      const at = waiting.findIndex((w) => w.wanted.includes(message.type));
      if (at >= 0) waiting.splice(at, 1)[0]!.done({ message, pixels: new Uint8Array(payload ?? new ArrayBuffer(0)) });
    };
    await transport.start();
    const ready = next("ready");
    transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
    hello = (await ready).message;
  }
  beforeAll(() => begin(8192), 60_000);
  afterAll(() => transport?.kill());

  let scenes = 0;
  async function take(scene: { message: SceneMessage; payload: ArrayBuffer }): Promise<void> {
    const taken = next("sceneReady", "error");
    transport!.send(JSON.stringify(scene.message), scene.payload);
    expect((await taken).message).toEqual({ type: "sceneReady", scene: scene.message.scene });
  }
  function ask(over: Partial<RenderMessage> = {}): void {
    transport!.send(JSON.stringify({ type: "render", job: scenes, scene: scenes, size: { width: SIZE, height: SIZE }, samples: 64, noiseThreshold: 0, seconds: 0, denoise: false, ...over }), null);
  }
  async function picture(over: Parameters<typeof square>[2], side = 0.2): Promise<Uint8Array> {
    await take(square(++scenes, side, over));
    const done = next("result", "error");
    ask();
    const { message, pixels } = await done;
    expect(message).toMatchObject({ type: "result", end: "samples", samples: 64 });
    return pixels;
  }
  const middle = (pixels: Uint8Array): number[] => [...pixels.subarray((SIZE / 2) * SIZE * 4 + (SIZE / 2) * 4, (SIZE / 2) * SIZE * 4 + (SIZE / 2) * 4 + 4)];

  it("says what it is and runs in the strictest sandbox", () => {
    expect(hello).toMatchObject({ type: "ready", program: "cycles", version: "5.3.0", devices: [{ id: "cpu", kind: "cpu", usable: true }] });
    expect(level).toBe("lpac");
  });

  it("an even sky lights a matte surface with its colour times the light", async () => {
    const [r, g, b, a] = middle(await picture({ light: { zenith: grey(0.6), horizon: grey(0.6) } }));
    expect(a).toBe(255);
    // A little less than half of it: the thin shine over the matte part takes its share.
    for (const v of [r!, g!, b!]) expect(Math.abs(v - byteOf(0.3))).toBeLessThanOrEqual(6);
  }, 60_000);

  it("a lamp lights as strongly as its radiance, its area and its distance say, and only to its front", async () => {
    const lamp = { center: { x: 0, y: 0, z: 2 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, width: 0.2, height: 0.2, radiance: grey(60) };
    // color / pi * radiance * area / distance^2
    const wanted = (0.5 / Math.PI) * 60 * ((0.2 * 0.2) / 4);
    const [r, , , a] = middle(await picture({ light: { lamps: [lamp] } }));
    expect(a).toBe(255);
    expect(Math.abs(r! - byteOf(wanted))).toBeLessThanOrEqual(6);
    const [behind] = middle(await picture({ light: { lamps: [{ ...lamp, up: { x: 0, y: -1, z: 0 } }] } }));
    expect(behind).toBe(0);
  }, 60_000);

  it("a body that comes or goes in a film is there by as much as the picture says", async () => {
    for (const opacity of [0.25, 0.5, 0.75]) {
      const { message, payload } = square(++scenes, 0.2, { light: { zenith: grey(0.6), horizon: grey(0.6) }, look: { fades: true } });
      await take({ message: { ...message, instances: message.instances.map((i) => ({ ...i, opacity })) }, payload });
      const done = next("result", "error");
      ask({ samples: 1024 });
      // Over the whole picture: every ray goes through or not, so a single pixel says little.
      const { pixels } = await done;
      let sum = 0;
      for (let i = 3; i < pixels.length; i += 4) sum += pixels[i]!;
      expect(Math.abs(sum / (SIZE * SIZE) - 255 * opacity), `${opacity}`).toBeLessThan(3);
    }
  }, 60_000);

  it("light goes through a pane onto what lies behind it, and a thick piece of the same glass takes more of it", async () => {
    // Beside the camera, so the pane does not mirror it there.
    const lamp = { center: { x: 0.8, y: 0, z: 2 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, width: 0.2, height: 0.2, radiance: grey(200) };
    const behind = async (glass?: { thick: number; depth: number }): Promise<number> => {
      const under = square(++scenes, 0.4, { light: { lamps: [lamp] } });
      const scene = glass ? withPane(under, glass.thick, { color: grey(0.4), roughness: 0, transmission: 1, ior: 1.5, depth: glass.depth }) : under;
      await take(scene);
      const done = next("result", "error");
      ask({ samples: 256 });
      const { message, pixels } = await done;
      expect(message).toMatchObject({ type: "result" });
      return lightOf(middle(pixels)[0]!);
    };
    const open = await behind();
    // Twice through its two faces, on the way of the light and on the way to the eye: 0.96 to the power of 4.
    const pane = (await behind({ thick: 0.004, depth: 100 })) / open;
    expect(pane).toBeGreaterThan(0.75);
    expect(pane).toBeLessThan(0.95);
    // The same pane when 4 mm are all it takes to have the colour: once 0.4 each way.
    const dark = (await behind({ thick: 0.004, depth: 0.004 })) / open;
    expect(dark / pane).toBeGreaterThan(0.12);
    expect(dark / pane).toBeLessThan(0.2);
  }, 60_000);

  it("panes at an angle show what lies behind them where it is, not beside it", async () => {
    // How many columns of the middle row the square of 0.04 m takes from its first to its last.
    const width = async (glass: boolean): Promise<number> => {
      const under = square(++scenes, 0.04, { light: { zenith: grey(1) }, camera: { height: 0.06 } });
      await take(glass ? withPane(under, 0.015, { color: grey(0.9), roughness: 0, transmission: 1, ior: 1.5, depth: 100 }, true) : under);
      const done = next("result", "error");
      ask({ samples: 128 });
      const { message, pixels } = await done;
      expect(message).toMatchObject({ type: "result" });
      const row = Array.from({ length: SIZE }, (_, x) => lightOf(pixels[((SIZE / 2) * SIZE + x) * 4]!));
      // The square covers a third of its first and last column.
      const least = row.toSorted((p, q) => p - q)[SIZE / 2]! / 5;
      const lit = row.flatMap((light, x) => (light > least ? [x] : []));
      return lit.at(-1)! - lit[0]! + 1;
    };
    const open = await width(false);
    expect(open).toBeGreaterThan(38);
    // Real panes of this thickness would move each edge by about 5 columns.
    expect(Math.abs((await width(true)) - open)).toBeLessThanOrEqual(1);
  }, 60_000);

  it("a body that touches bent glass is seen through it as whole as one that stands a little off it", async () => {
    const even = { zenith: grey(0.6), horizon: grey(0.6) };
    const glass: Partial<RenderLook> = { color: grey(0.9), roughness: 0, transmission: 1, ior: 1.5, depth: 100 };
    const light = async (outer: number): Promise<number> => {
      const print = withBody(square(++scenes, 0.001, { light: even, camera: { height: 0.03 } }), ...vault(0.025, outer, 16), { color: grey(0.8) });
      await take(withBody(print, ...vault(0.026, 0.03, 16), glass));
      const done = next("result", "error");
      ask({ samples: 256 });
      const { message, pixels } = await done;
      expect(message).toMatchObject({ type: "result" });
      return Array.from({ length: SIZE * SIZE }, (_, i) => lightOf(pixels[i * 4]!)).reduce((sum, v) => sum + v, 0) / SIZE ** 2;
    };
    const touching = await light(0.026), apart = await light(0.0257);
    expect(touching / apart).toBeGreaterThan(0.96);
    expect(touching / apart).toBeLessThan(1.04);
  }, 60_000);

  it("denoised, an even picture is even up to its corners", async () => {
    await take(square(++scenes, 0.4, { light: { zenith: grey(0.6), horizon: grey(0.6) } }));
    const done = next("result", "error");
    ask({ denoise: true, samples: 16, size: { width: 640, height: 360 } });
    const { pixels } = await done;
    let [low, high] = [255, 0];
    for (let i = 0; i < pixels.length; i += 4) [low, high] = [Math.min(low, pixels[i]!), Math.max(high, pixels[i]!)];
    expect(high - low).toBeLessThanOrEqual(4);
  }, 60_000);

  it.each(["perspective", "orthographic"] as const)("%s: a body lies where the camera says, x to the right and y up, first row at the top", async (projection) => {
    // 20 mm wide, its middle 25 mm to the right and 25 mm up, in a picture that shows 100 mm.
    const camera = { projection, fovY: 2 * Math.atan(0.05) };
    const pixels = await picture({ light: { zenith: grey(0.6), horizon: grey(0.6) }, camera, at: [0.025, 0.025] }, 0.02);
    let [left, top, right, bottom] = [SIZE, SIZE, 0, 0];
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++)
        if (pixels[(y * SIZE + x) * 4 + 3]! >= 128) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), Math.max(bottom, y + 1)];
    const at = (mm: number): number => (mm / 100) * SIZE;
    [at(65), at(15), at(85), at(35)].forEach((edge, i) => expect(Math.abs([left, top, right, bottom][i]! - edge)).toBeLessThanOrEqual(1));
  }, 60_000);

  it("a device that is not there is told, and the program goes on", async () => {
    await take(square(++scenes, 0.2, {}));
    const failed = next("result", "error");
    ask({ device: "cuda:0" });
    expect((await failed).message).toMatchObject({ type: "error", code: "device_failed", job: scenes });
    const fine = next("result", "error");
    ask({ device: "cpu", samples: 1 });
    expect((await fine).message).toMatchObject({ type: "result" });
  }, 60_000);

  it("a time limit ends a picture with what is there", async () => {
    await take(square(++scenes, 0.2, { light: { zenith: grey(0.6), horizon: grey(0.6) } }));
    const done = next("result", "error");
    ask({ size: { width: 1920, height: 1080 }, samples: 16_384, seconds: 2 });
    expect((await done).message).toMatchObject({ type: "result", end: "time" });
  }, 60_000);

  it("a cancel is answered before the program would be ended for it, and leaves the last preview", async () => {
    await take(square(++scenes, 0.2, { light: { zenith: grey(0.6), horizon: grey(0.6) } }));
    const preview = next("preview");
    const done = next("result", "cancelled", "error");
    ask({ size: { width: 1920, height: 1080 }, samples: 16_384, denoise: true });
    await preview;
    const asked = performance.now();
    transport!.send(JSON.stringify({ type: "cancel", job: scenes }), null);
    const { message, pixels } = await done;
    expect(message).toMatchObject({ type: "cancelled", size: { width: 1920, height: 1080 } });
    expect(pixels.length).toBe(1920 * 1080 * 4);
    // A sample that has begun is finished first. On an idle computer that is a fraction of a second; on a busy one the program, which gives way to all others, waits for
    // its turn. What counts is the time the host gives it: after that the program is ended.
    expect(performance.now() - asked).toBeLessThan(RENDER_CANCEL_GRACE_MS);
  }, 60_000);

  // Last: it goes on with a program that may have less.
  it("a picture the memory cannot do is refused at once and not after the calculation, a smaller one still comes about", async () => {
    await begin(2560);
    await take(square(++scenes, 0.2, { light: { zenith: grey(0.6), horizon: grey(0.6) } }));
    const asked = performance.now();
    const refused = next("result", "error");
    ask({ size: { width: 3840, height: 2160 }, samples: 16_384, denoise: true });
    expect((await refused).message).toMatchObject({ type: "error", code: "out_of_memory", job: scenes });
    expect(performance.now() - asked).toBeLessThan(2000);
    const done = next("result", "error");
    ask({ size: { width: 1920, height: 1080 }, samples: 1, denoise: true });
    expect((await done).message).toMatchObject({ type: "result", samples: 1 });
  }, 120_000);
});
