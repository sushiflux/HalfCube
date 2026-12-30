// The lamps of the user in the real picture program, from the document to the pixels: each kind lights where it should and as strongly as it should, a bulb as much as a
// modelled one at every size of the model, and with all lights off the picture is the one without lights. Skipped when the program has not been built.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { withSurface } from "../../../app/src/materials/surface-edit.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, type FromProgram } from "../../../app/src/render/generated/protocol.ts";
import { buildScene, takeSnapshot } from "../../../app/src/render/scene.ts";
import { DEFAULT_FOV_Y, defaultView, orthoHeightOf, poseOfView, viewFromOrientation, withProjection, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { describeUnless, nativeReleaseExe } from "../engine/helpers/builds.ts";
import { changed, lampBox, mapOf, xyz } from "../lights/helpers.ts";
import { docWith, modelView } from "./helpers.ts";

const folder = process.env.HALFCUBE_RENDER_TEST_DIR ?? dirname(nativeReleaseExe);
const exe = join(folder, "halfcube-render.exe"), launcher = join(folder, "halfcube-engine-sandbox.exe");
const skip = process.platform !== "win32" || !existsSync(exe) || !existsSync(launcher) ? `picture program missing (${exe})` : false;

const SIZE = 128;
const LENS: Lens = { width: SIZE, height: SIZE, fovY: DEFAULT_FOV_Y };
/** At scale 1: a plate of 200 x 200 with its top at height 0, and over its middle a small block with its underside at 60. */
const plate = (k: number): BodyView => lampBox("b1", [-100 * k, -100 * k, -4 * k], [200 * k, 200 * k, 4 * k]);
const block = (k: number): BodyView => lampBox("b2", [-3 * k, -3 * k, 60 * k], [6 * k, 6 * k, 3 * k], "f2");

/** A ball as a mesh. */
function ball(id: string, center: Vec3, radius: number): BodyView {
  const [rows, columns] = [24, 48], normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= columns; j++) {
      const [t, p] = [(i / rows) * Math.PI, (j / columns) * 2 * Math.PI];
      normals.push(Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t));
    }
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < columns; j++) {
      const a = i * (columns + 1) + j, b = a + columns + 1;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
    }
  const box = lampBox(id, [center[0] - radius, center[1] - radius, center[2] - radius], [2 * radius, 2 * radius, 2 * radius], "f3");
  return { ...box, faces: [{ name: "f3:round" }], mesh: { positions: Float32Array.from(normals, (n, i) => n * radius + center[i % 3]!), normals: Float32Array.from(normals), indices: Uint32Array.from(indices), triangleFace: new Uint32Array(indices.length / 3) } } as unknown as BodyView;
}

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

describeUnless(skip, "lamps in the picture program with Cycles", () => {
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
  /** Without the light of the mood (`mood` keeps it), so that what is measured comes from the lamps. The picture from straight above (or `view`) of a model `k` times as large, x to the right and y up; `at` reads the light at a point of the plate. */
  async function picture(doc: HalfCubeDocument, views: BodyView[], k: number, { view, samples = 1024, mood = false }: { view?: ViewState; samples?: number; mood?: boolean } = {}) {
    const above = view ?? viewFromOrientation({ ...withProjection(defaultView(), "orthographic"), distance: 340 * k }, [0, 0, 0], [0, 0, -1], [0, 1, 0]);
    const snapshot = takeSnapshot(doc, modelView(...views), poseOfView(above, LENS), undefined, LENS.fovY)!;
    const { message: built, payload } = buildScene(snapshot, new Map(), ++id);
    const none = { r: 0, g: 0, b: 0 }, message = mood ? built : { ...built, light: { ...built.light, zenith: none, horizon: none, lamps: [] } };
    const taken = next("sceneReady", "error");
    transport.send(JSON.stringify(message), payload);
    expect((await taken).message).toMatchObject({ type: "sceneReady" });
    const done = next("result", "error");
    transport.send(JSON.stringify({ type: "render", job: id, scene: id, size: { width: SIZE, height: SIZE }, samples, noiseThreshold: 0, seconds: 0, denoise: false }), null);
    const { message: result, pixels } = await done;
    expect(result).toMatchObject({ type: "result", end: "samples" });
    const scale = SIZE / orthoHeightOf(above, LENS);
    const at = (x: number, y: number, channel = 1): number => {
      const [px, py] = [SIZE / 2 + x * k * scale, SIZE / 2 - y * k * scale].map(Math.round) as [number, number];
      let sum = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) sum += lightOf(pixels[((py + dy) * SIZE + px + dx) * 4 + channel]!);
      return sum / 25;
    };
    return { pixels, at };
  }
  const base = (...ids: string[]): HalfCubeDocument => withRenderSetup(docWith(ids.map((b) => ({ id: b }))), { ...DEFAULT_RENDER_SETUP, mood: "dark" });
  const under = (k: number) => ({ body: "b2", face: "f2:side1", point: xyz(0, 0, 60 * k) });
  /** The light that came from the lamp alone. */
  const POINTS: [number, number][] = [[30, 0], [0, 50], [-60, -40]];

  it("a bulb lights as strongly as a modelled one of the same strength, whether the model has 5 mm or 2 m", async () => {
    for (const k of [0.025, 1, 10]) {
      const views = [plate(k), block(k)], bodies = mapOf(...views), radius = 4 * k, dark = await picture(base("b1", "b2"), views, k);
      const lamp = changed(base("b1", "b2"), bodies, { command: "lamp.create", params: { kind: "bulb", seat: under(k), size: 2 * radius, strength: 0.3, color: "#ffffff" } }).doc;
      const lit = await picture(lamp, views, k);
      const glow = withSurface(base("b1", "b2", "b3"), { kind: "bodies", targets: { bodies: ["b3"] } }, { kind: "glow", glow: { on: true, color: "#ffffff", strength: 0.3 } }, () => "y70");
      if (!glow.ok) throw new Error("no glow");
      const modelled = await picture(glow.doc, [...views, ball("b3", [0, 0, 60 * k - radius - 0.3 * k], radius)], k);
      const ratios = POINTS.map(([x, y]) => (lit.at(x, y) - dark.at(x, y)) / (modelled.at(x, y) - dark.at(x, y)));
      console.info(`bulb / modelled bulb, plate of ${200 * k} mm: ${ratios.map((r) => r.toFixed(3)).join(", ")}; light at the first point ${lit.at(30, 0).toFixed(4)} over ${dark.at(30, 0).toFixed(4)}`);
      for (const r of ratios) {
        expect(r).toBeGreaterThan(0.85);
        expect(r).toBeLessThan(1.15);
      }
    }
  }, 180_000);

  it("a spotlight lights its cone with a soft edge and nothing beside it", async () => {
    const views = [plate(1), block(1)], bodies = mapOf(...views), dark = await picture(base("b1", "b2"), views, 1);
    const spot = (params: object) => picture(changed(base("b1", "b2"), bodies, { command: "lamp.create", params: { kind: "spot", seat: under(1), strength: 0.5, color: "#ffffff", cone: 60, ...params } }).doc, views, 1);
    const straight = await spot({}), got = (x: number, y: number) => straight.at(x, y) - dark.at(x, y);
    // The cone of 60 degrees reaches 34 on the plate.
    const profile = [8, 16, 24, 28, 32, 40, 60].map((x) => got(x, 0));
    console.info(`spotlight of 60 degrees at 60 above the plate, light at 8, 16, 24, 28, 32, 40, 60: ${profile.map((v) => v.toFixed(4)).join(", ")}`);
    expect(profile[0]!).toBeGreaterThan(0.05);
    for (let i = 1; i < 5; i++) expect(profile[i]!).toBeLessThan(profile[i - 1]!);
    expect(profile[4]!).toBeLessThan(0.3 * profile[0]!);
    expect(profile[4]!).toBeGreaterThan(0.001);
    // Only what the plate throws back and the ground gives.
    for (const v of profile.slice(5)) expect(Math.abs(v)).toBeLessThan(0.02 * profile[0]!);
    // Aimed at a point of the plate it lights that one.
    const aimed = await spot({ cone: 30, target: { body: "b1", point: xyz(50, 40, 0) } });
    expect(aimed.at(50, 40) - dark.at(50, 40)).toBeGreaterThan(0.01);
    expect(aimed.at(-50, 40) - dark.at(-50, 40)).toBeLessThan(0.001);
  }, 120_000);

  it("a panel lights the plate evenly under it, as strongly as its size and strength say", async () => {
    const views = [plate(1), block(1)], bodies = mapOf(...views), dark = await picture(base("b1", "b2"), views, 1);
    const panel = (width: number, height: number) => picture(changed(base("b1", "b2"), bodies, { command: "lamp.create", params: { kind: "panel", seat: under(1), strength: 0.2, color: "#ffffff", width, height, lift: 1 } }).doc, views, 1);
    const small = await panel(10, 10), large = await panel(60, 20);
    const gain = (p: typeof small, x: number, y: number) => p.at(x, y) - dark.at(x, y);
    console.info(`panel 10 x 10 and 60 x 20, light at (15, 0), (0, 15), (60, 0), (0, 60): ${[small, large].map((p) => [[15, 0], [0, 15], [60, 0], [0, 60]].map(([x, y]) => gain(p, x!, y!).toFixed(4)).join(", ")).join(" | ")}`);
    // The light does not depend on the size, only how it is spread.
    expect(gain(large, 15, 0) / gain(small, 15, 0)).toBeGreaterThan(0.75);
    expect(gain(large, 15, 0) / gain(small, 15, 0)).toBeLessThan(1.1);
    // The long side is along x.
    expect(gain(large, 75, 0)).toBeGreaterThan(1.1 * gain(large, 0, 75));
    expect(Math.abs(gain(small, 60, 0) / gain(small, 0, 60) - 1)).toBeLessThan(0.12);
  }, 120_000);

  it("a strip lights along its edge", async () => {
    // Along the lower front edge of a long block over the plate.
    const long = lampBox("b2", [-60, 0, 30], [120, 3, 6], "f2");
    const strip = { ...long, edges: [{ name: "f2:low", pointStart: 0, pointCount: 2, curve: "line" }], mesh: { ...long.mesh, edgePoints: Float64Array.from([-60, 0, 30, 60, 0, 30]) } } as unknown as BodyView;
    const views = [plate(1), strip], dark = await picture(base("b1", "b2"), views, 1);
    const lit = await picture(changed(base("b1", "b2"), mapOf(...views), { command: "lamp.create", params: { kind: "strip", seat: { body: "b2", edge: "f2:low" }, strength: 0.2, color: "#ffffff" } }).doc, views, 1);
    const gain = (x: number, y: number) => lit.at(x, y) - dark.at(x, y);
    console.info(`strip, light in front of it at x = -40, 0, 40, and as far away sideways: ${[gain(-40, -20), gain(0, -20), gain(40, -20), gain(85, -20)].map((v) => v.toFixed(4)).join(", ")}`);
    expect(gain(0, -20)).toBeGreaterThan(0.02);
    expect(Math.abs(gain(-40, -20) / gain(40, -20) - 1)).toBeLessThan(0.12);
    expect(gain(40, -20)).toBeGreaterThan(0.6 * gain(0, -20));
    expect(gain(85, -20)).toBeLessThan(0.5 * gain(0, -20));
  }, 120_000);

  it("has its colour, is not seen itself, and its shadow gets softer with its size", async () => {
    const views = [plate(1), block(1)], bodies = mapOf(...views), dark = await picture(base("b1", "b2"), views, 1);
    const red = await picture(changed(base("b1", "b2"), bodies, { command: "lamp.create", params: { kind: "bulb", seat: under(1), strength: 1, color: "#ff0000" } }).doc, views, 1);
    expect(red.at(30, 0, 0) - dark.at(30, 0, 0)).toBeGreaterThan(0.02);
    expect(Math.abs(red.at(30, 0, 1) - dark.at(30, 0, 1))).toBeLessThan(0.002);
    // A bulb above the plate, not hidden by anything: from above, nothing but the lit plate is seen.
    const above = { body: "b1", face: "f1:side0", point: xyz(-50, 50, 0) };
    const seen = await picture(changed(base("b1", "b2"), bodies, { command: "lamp.create", params: { kind: "bulb", seat: above, lift: 40, size: 20, strength: 0.3, color: "#ffffff" } }).doc, views, 1);
    expect(seen.at(-50, 50)).toBeLessThan(0.6);
    expect(seen.at(-50, 50) / seen.at(-42, 50)).toBeGreaterThan(0.95);
    expect(seen.at(-50, 50) / seen.at(-42, 50)).toBeLessThan(1.15);
  }, 120_000);

  it("with all lights off it is the picture without lights, byte by byte", async () => {
    const views = [plate(1), block(1)], bodies = mapOf(...views);
    const made = changed(base("b1", "b2"), bodies, { command: "lamp.create", params: { kind: "bulb", seat: under(1) } });
    const off = changed(made.doc, bodies, { command: "lamp.set", params: { lamps: [made.id!], on: false } }).doc;
    const [without, with_] = [await picture(base("b1", "b2"), views, 1, { samples: 16, mood: true }), await picture(off, views, 1, { samples: 16, mood: true })];
    expect(Buffer.compare(without.pixels, with_.pixels)).toBe(0);
  }, 60_000);
});
