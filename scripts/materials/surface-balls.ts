// Makes the pictures of the balls on the tiles of the surfaces (app/src/materials/surfaces/balls/*.webp) with the picture program itself, in the light of the mood
// "studio", so a tile shows what a part looks like. Run it after build_surfaces.py, when the light changes or the picture program gets a new version:
//
//   node scripts/materials/surface-balls.ts --program <halfcube-render.exe> [--samples 512] [--folder <surfaces folder>] [--only key,key]
//
// Each ball is as large as the surface says (ballSize), so its pattern can be recognised. The background is transparent: one picture serves light and dark. A browser
// without a window (the installed Edge or Chrome) decodes the pictures and writes the WebP files, the way the program decodes them.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright-core";
import { DEFAULT_RENDER_SETUP } from "../../app/src/document/render-setup.ts";
import { COAT_ROUGHNESS } from "../../app/src/materials/surface-pixels.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, readToProgram, type FromProgram, type RenderBuffer, type RenderTexture, type SceneMessage } from "../../app/src/render/generated/protocol.ts";
import { lightOf, linearColor } from "../../app/src/render/light.ts";
import { NativeTransport } from "../../desktop/src/native-transport.ts";

interface Surface {
  key: string;
  baseColor: string;
  metalness: number;
  roughness: number;
  clearcoat?: number;
  texture: { color?: string; roughness?: string; height?: string; tileWidth: number; tileHeight: number; rotation: number; relief?: number };
  ball: string;
  ballSize: number;
}

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const exe = option("program");
if (!exe) throw new Error("--program <halfcube-render.exe> is missing.");
const samples = Number(option("samples") ?? 512);
const folder = resolve(option("folder") ?? fileURLToPath(new URL("../../app/src/materials/surfaces", import.meta.url)));
const only = option("only")?.split(",");
/** Side of the picture in pixels: a tile shows the ball about 60 px high, on a display scaled to 300 % that is 180. */
const SIDE = 192;
const DRAWN = SIDE * 2;

// ---- the pictures ------------------------------------------------------------------------------------------------------------------------

async function openBrowser(): Promise<Browser> {
  for (const channel of ["msedge", "chrome"]) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch {
      // Not installed: the next one.
    }
  }
  throw new Error("Neither Edge nor Chrome could be started.");
}
const browser = await openBrowser();
const page = await browser.newPage();

async function decode(file: string): Promise<{ width: number; height: number; rgba: Buffer }> {
  const { width, height, data } = await page.evaluate(async (url) => {
    const bitmap = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext("2d")!;
    context.drawImage(bitmap, 0, 0);
    const bytes = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let text = "";
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return { width: bitmap.width, height: bitmap.height, data: btoa(text) };
  }, `data:image/jpeg;base64,${readFileSync(resolve(folder, file)).toString("base64")}`);
  return { width, height, rgba: Buffer.from(data, "base64") };
}

/** Half the size, as WebP. */
async function webp(rgba: Uint8Array): Promise<Buffer> {
  const text = await page.evaluate(
    async ({ data, from, to }) => {
      const pixels = Uint8ClampedArray.from(atob(data), (c) => c.charCodeAt(0));
      const large = new OffscreenCanvas(from, from), small = new OffscreenCanvas(to, to);
      large.getContext("2d")!.putImageData(new ImageData(pixels, from, from), 0, 0);
      const context = small.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(large, 0, 0, to, to);
      const bytes = new Uint8Array(await (await small.convertToBlob({ type: "image/webp", quality: 0.9 })).arrayBuffer());
      return btoa(String.fromCharCode(...bytes));
    },
    { data: Buffer.from(rgba).toString("base64"), from: DRAWN, to: SIDE },
  );
  return Buffer.from(text, "base64");
}

// ---- the scene, in metres ----------------------------------------------------------------------------------------------------------------

const AROUND = 256, DOWN = 128;

async function sceneOf(s: Surface, id: number): Promise<{ message: SceneMessage; payload: ArrayBuffer }> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const put = (data: Float32Array | Uint32Array | Uint8Array): RenderBuffer => {
    const at = { offset: size, byteLength: data.byteLength };
    parts.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    size = Math.ceil((size + data.byteLength) / 16) * 16;
    parts.push(new Uint8Array(size - at.offset - data.byteLength));
    return at;
  };
  const radius = s.ballSize / 2000;
  const normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= DOWN; i++) {
    for (let k = 0; k <= AROUND; k++) {
      const down = (Math.PI * i) / DOWN, round = (2 * Math.PI * k) / AROUND;
      normals.push(Math.sin(down) * Math.cos(round), Math.sin(down) * Math.sin(round), Math.cos(down));
    }
  }
  for (let i = 0; i < DOWN; i++) {
    for (let k = 0; k < AROUND; k++) {
      const a = i * (AROUND + 1) + k, b = a + AROUND + 1;
      if (i > 0) indices.push(a, b, a + 1);
      if (i < DOWN - 1) indices.push(a + 1, b, b + 1);
    }
  }
  const textures: RenderTexture[] = [];
  const texture = async (file: string | undefined, kind: RenderTexture["kind"]): Promise<number | undefined> => {
    if (!file) return undefined;
    const { width, height, rgba } = await decode(file);
    return textures.push({ width, height, kind, pixels: put(kind === "color" ? rgba : Uint8Array.from({ length: width * height }, (_, i) => rgba[i * 4])) }) - 1;
  };
  const t = s.texture;
  const color = await texture(t.color, "color"), roughness = await texture(t.roughness, "value"), height = await texture(t.height, "value");
  const mesh = { vertexCount: normals.length / 3, triangleCount: indices.length / 3, positions: put(Float32Array.from(normals, (v) => v * radius)), normals: put(new Float32Array(normals)), indices: put(new Uint32Array(indices)), look: 0, origin: { x: 0, y: 0, z: 0 } };
  const payload = new Uint8Array(size);
  let to = 0;
  for (const part of parts) {
    payload.set(part, to);
    to += part.byteLength;
  }
  const tilt = (14 * Math.PI) / 180, far = radius * 12;
  // The ground lies so far below that nothing of its shadow is in the picture.
  const { light, ground } = lightOf({ ...DEFAULT_RENDER_SETUP, mood: "studio", transparent: true }, radius, -radius * 60);
  const message: SceneMessage = {
    type: "scene", scene: id, meshes: [mesh], instances: [{ mesh: 0, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] }], textures, light, ground,
    looks: [{
      color: linearColor(s.baseColor), metalness: s.metalness, roughness: s.roughness, transmission: 0, ior: 1.45, opacity: 1,
      surface: { ...(color === undefined ? {} : { color }), ...(roughness === undefined ? {} : { roughness }), ...(height === undefined ? {} : { height }), tileWidth: t.tileWidth / 1000, tileHeight: t.tileHeight / 1000, rotation: t.rotation, relief: height === undefined ? 0 : (t.relief ?? 0) / 1000, strength: 1 },
      ...(s.clearcoat ? { coat: { weight: s.clearcoat, roughness: COAT_ROUGHNESS } } : {}),
    }],
    camera: {
      projection: "perspective", eye: { x: 0, y: -Math.cos(tilt) * far, z: Math.sin(tilt) * far }, forward: { x: 0, y: Math.cos(tilt), z: -Math.sin(tilt) }, up: { x: 0, y: Math.sin(tilt), z: Math.cos(tilt) },
      fovY: 2 * Math.asin(1.03 / 12), height: radius * 2.06, near: radius, far: radius * 200, aperture: 0, focus: far,
    },
  };
  return { message: readToProgram(message, payload.byteLength) as SceneMessage, payload: payload.buffer };
}

// ---- the picture program -----------------------------------------------------------------------------------------------------------------

const transport = new NativeTransport({ exe: resolve(exe), what: "render" });
let answer: ((message: FromProgram, payload: Uint8Array) => void) | null = null;
transport.onMessage = (header, payload) => answer?.(readFromProgram(JSON.parse(header), payload?.byteLength ?? 0), new Uint8Array(payload ?? new ArrayBuffer(0)));
const until = (wanted: FromProgram["type"]): Promise<Uint8Array> =>
  new Promise((done, failed) => {
    answer = (message, payload) => {
      if (message.type === wanted) done(payload);
      else if (message.type === "error") failed(new Error(`${message.code}: ${message.message}`));
    };
  });

try {
  const { surfaces } = JSON.parse(readFileSync(resolve(folder, "surfaces.json"), "utf8")) as { surfaces: Surface[] };
  mkdirSync(resolve(folder, "balls"), { recursive: true });
  await transport.start();
  const ready = until("ready");
  transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
  await ready;
  let total = 0, id = 0;
  for (const surface of surfaces) {
    if (only && !only.includes(surface.key)) continue;
    const scene = await sceneOf(surface, ++id);
    const taken = until("sceneReady");
    transport.send(JSON.stringify(scene.message), scene.payload);
    await taken;
    const done = until("result");
    transport.send(JSON.stringify({ type: "render", job: id, scene: id, size: { width: DRAWN, height: DRAWN }, samples, noiseThreshold: 0, seconds: 0, denoise: true }), null);
    const picture = await webp((await done).subarray(0, DRAWN * DRAWN * 4));
    writeFileSync(resolve(folder, surface.ball), picture);
    total += picture.byteLength;
    console.log(`${surface.ball}  ${(picture.byteLength / 1024).toFixed(1)} KiB`);
  }
  console.log(`${id} balls, ${(total / 1024).toFixed(0)} KiB`);
} finally {
  transport.kill();
  await browser.close();
}
