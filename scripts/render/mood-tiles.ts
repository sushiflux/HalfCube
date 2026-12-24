// Makes the four small pictures on the tiles of the light (app/src/screens/main/render/moods/*.png) with the picture program itself and the very light the program
// gives it, so a tile shows what its mood does. Run it again when the moods in app/src/render/light.ts change or the picture program gets a new version:
//
//   node scripts/render/mood-tiles.ts --program <halfcube-render.exe> [--samples 1024]
//
// The scene is made here: three round bodies, turned from a profile line.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_RENDER_SETUP, RENDER_MOODS, type RenderMood } from "../../app/src/document/render-setup.ts";
import { RENDER_PROTOCOL_VERSION, readFromProgram, type FromProgram, type RenderLook, type RenderMesh, type SceneMessage } from "../../app/src/render/generated/protocol.ts";
import { lightOf, linearColor } from "../../app/src/render/light.ts";
import { encodePng } from "../../app/src/render/png.ts";
import { NativeTransport } from "../../desktop/src/native-transport.ts";

const option = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};
const exe = option("program");
if (!exe) throw new Error("--program <halfcube-render.exe> is missing.");
const samples = Number(option("samples") ?? 1024);
const out = resolve(option("out") ?? fileURLToPath(new URL("../../app/src/screens/main/render/moods", import.meta.url)));
const SIZE = { width: 320, height: 180 };

// ---- the scene, in metres ----------------------------------------------------------------------------------------------------------------

/** A point of a profile line: distance from the axis, height, and the normal there. */
type Point = readonly [r: number, z: number, nr: number, nz: number];
const AROUND = 192;

const arc = (r: number, z: number, radius: number, from: number, to: number, steps = 24): Point[] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [r + radius * Math.cos(a), z + radius * Math.sin(a), Math.cos(a), Math.sin(a)];
  });
/** An upright round body with rounded edges, from the ground up. */
const drum = (radius: number, height: number, edge: number, foot = 0.0015): Point[] => [
  [0, 0, 0, -1], ...arc(radius - foot, foot, foot, -90, 0, 6), ...arc(radius - edge, height - edge, edge, 0, 90), [0, height, 0, 1],
];
const ball = (radius: number): Point[] => arc(0, radius, radius, -90, 90, 96);

const look = (color: string, over: Partial<RenderLook> = {}): RenderLook => ({ color: linearColor(color), metalness: 0, roughness: 0.4, transmission: 0, ior: 1.5, opacity: 1, ...over });
const BODIES = [
  { profile: drum(0.052, 0.074, 0.012), look: look("#e9e6df", { roughness: 0.45 }), at: [-0.03, 0.02] },
  { profile: ball(0.03), look: look("#1f75ae", { roughness: 0.16 }), at: [0.058, -0.022] },
  { profile: drum(0.02, 0.018, 0.004), look: look("#d6d9dc", { metalness: 1, roughness: 0.22 }), at: [0.012, -0.066] },
] as const;

function sceneOf(mood: RenderMood, id: number): { message: SceneMessage; payload: ArrayBuffer } {
  const parts: Uint8Array[] = [];
  let size = 0;
  const put = (data: Float32Array | Uint32Array) => {
    const at = { offset: size, byteLength: data.byteLength };
    parts.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    size = Math.ceil((size + data.byteLength) / 16) * 16;
    parts.push(new Uint8Array(size - at.offset - data.byteLength));
    return at;
  };
  const meshes = BODIES.map(({ profile }, i): RenderMesh => {
    const positions: number[] = [], normals: number[] = [], indices: number[] = [];
    for (const [r, z, nr, nz] of profile) {
      for (let k = 0; k <= AROUND; k++) {
        const a = (2 * Math.PI * k) / AROUND;
        positions.push(r * Math.cos(a), r * Math.sin(a), z);
        normals.push(nr * Math.cos(a), nr * Math.sin(a), nz);
      }
    }
    for (let p = 0; p + 1 < profile.length; p++) {
      for (let k = 0; k < AROUND; k++) {
        const a = p * (AROUND + 1) + k, b = a + AROUND + 1;
        if (profile[p][0] > 0) indices.push(a, a + 1, b + 1);
        if (profile[p + 1][0] > 0) indices.push(a, b + 1, b);
      }
    }
    return { vertexCount: positions.length / 3, triangleCount: indices.length / 3, positions: put(new Float32Array(positions)), normals: put(new Float32Array(normals)), indices: put(new Uint32Array(indices)), look: i };
  });
  const payload = new Uint8Array(size);
  let to = 0;
  for (const part of parts) {
    payload.set(part, to);
    to += part.byteLength;
  }
  const eye = { x: 0.1, y: -0.62, z: 0.2 }, aim = { x: 0.008, y: 0, z: 0.032 };
  const way = { x: aim.x - eye.x, y: aim.y - eye.y, z: aim.z - eye.z }, far = Math.hypot(way.x, way.y, way.z);
  const forward = { x: way.x / far, y: way.y / far, z: way.z / far }, flat = Math.hypot(forward.x, forward.y);
  const up = { x: (-forward.x * forward.z) / flat, y: (-forward.y * forward.z) / flat, z: flat };
  const { light, ground } = lightOf({ ...DEFAULT_RENDER_SETUP, mood }, 0.11, 0);
  return {
    message: {
      type: "scene", scene: id, meshes, light, ground,
      instances: BODIES.map(({ at: [x, y] }, mesh) => ({ mesh, matrix: [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, 0] })),
      looks: BODIES.map((b) => b.look),
      camera: { projection: "perspective", eye, forward, up, fovY: 0.27, height: 0.2, near: 0.01, far: 100, aperture: 0, focus: far },
    },
    payload: payload.buffer,
  };
}

// ---- the picture program -----------------------------------------------------------------------------------------------------------------

const transport = new NativeTransport({ exe: resolve(exe), what: "render" });
let answer: ((message: FromProgram, payload: Uint8Array) => void) | null = null;
transport.onMessage = (header, payload) => answer?.(readFromProgram(JSON.parse(header), payload?.byteLength ?? 0), new Uint8Array(payload ?? new ArrayBuffer(0)));
const until = (wanted: FromProgram["type"]): Promise<{ message: FromProgram; payload: Uint8Array }> =>
  new Promise((done, failed) => {
    answer = (message, payload) => {
      if (message.type === wanted) done({ message, payload });
      else if (message.type === "error") failed(new Error(`${message.code}: ${message.message}`));
    };
  });

mkdirSync(out, { recursive: true });
await transport.start();
try {
  const ready = until("ready");
  transport.send(JSON.stringify({ type: "hello", protocolVersion: RENDER_PROTOCOL_VERSION }), null);
  const { message: program } = await ready;
  if (program.type === "ready") console.log(`${program.program} ${program.version}`);
  for (const [i, mood] of RENDER_MOODS.entries()) {
    const id = i + 1;
    const scene = sceneOf(mood, id);
    const taken = until("sceneReady");
    transport.send(JSON.stringify(scene.message), scene.payload);
    await taken;
    const done = until("result");
    transport.send(JSON.stringify({ type: "render", job: id, scene: id, size: SIZE, samples, noiseThreshold: 0, seconds: 0, denoise: true }), null);
    const { payload } = await done;
    const png = await encodePng(SIZE.width, SIZE.height, payload.subarray(0, SIZE.width * SIZE.height * 4));
    writeFileSync(resolve(out, `${mood}.png`), png);
    console.log(`${mood}.png  ${(png.byteLength / 1024).toFixed(0)} KiB`);
  }
} finally {
  transport.kill();
}
