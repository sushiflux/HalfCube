// Opens a project with the real engine and gives the scene for the picture program. What the engine answered is kept in a work folder, so another camera or
// other light does not calculate the model again.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { HalfCubeDocument, RenderSetup } from "../../app/src/document/types.ts";
import { EngineClient } from "../../app/src/engine/client.ts";
import type { ModelResult } from "../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../app/src/files/file-engine.ts";
import { bodyView } from "../../app/src/model/payload.ts";
import { toScene } from "../../app/src/render/camera.ts";
import { buildScene, fetchFineMeshes, sceneBounds, takeSnapshot, type FineMesh, type FineMeshes } from "../../app/src/render/scene.ts";
import type { SceneMessage } from "../../app/src/render/generated/protocol.ts";
import type { CameraPose } from "../../app/src/viewport/types.ts";
import type { Vec3 } from "../../app/src/viewport/math.ts";
import { NativeTransport } from "../../desktop/src/native-transport.ts";

export interface WelcomeScene { message: SceneMessage; payload: ArrayBuffer }

export interface Model {
  /** A point of the document (mm) in the scene of the picture program (m). */
  toScene: (point: Vec3) => Vec3;
  scene: (pose: CameraPose, setup: Partial<RenderSetup>, id: number, fovY: number) => WelcomeScene;
}

export async function openModel(file: string, engineExe: string, work: string): Promise<Model> {
  mkdirSync(work, { recursive: true });
  const stamp = `${statSync(file).size}-${Math.round(statSync(file).mtimeMs)}`;
  const kept = join(work, `model-${stamp}`);
  if (!existsSync(`${kept}.json`)) await askEngine(file, engineExe, kept);
  const { doc, result } = JSON.parse(readFileSync(`${kept}.json`, "utf8")) as { doc: HalfCubeDocument; result: ModelResult };
  const payload = bufferOf(`${kept}.bin`);
  const ended = new Set((result.endedBodies ?? []).map((e) => e.body));
  const views = result.bodies.filter((b) => !ended.has(b.bodyId)).map((b) => bodyView(b, payload));
  const fine = readFine(kept);
  const all = takeSnapshot(doc, { bodies: views }, ANY_POSE);
  if (!all) throw new Error("The project shows no body.");
  const { center } = sceneBounds(all);
  return {
    toScene: (point) => toScene(point, center),
    scene(pose, setup, id, fovY) {
      const snapshot = takeSnapshot(doc, { bodies: views }, pose, undefined, fovY);
      if (!snapshot) throw new Error("The project shows no body.");
      return buildScene({ ...snapshot, setup: { ...snapshot.setup, ...setup } }, fine, id);
    },
  };
}

const ANY_POSE: CameraPose = { eye: [0, -1000, 0], target: [0, 0, 0], up: [0, 0, 1], projection: "perspective", orthoHeight: 1000 };

const bufferOf = (path: string): ArrayBuffer => {
  const bytes = readFileSync(path);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

async function askEngine(file: string, engineExe: string, kept: string): Promise<void> {
  const client = new EngineClient({ clientName: "welcome-picture", createTransport: () => new NativeTransport({ exe: resolve(engineExe) }) });
  await client.start();
  try {
    const { doc } = await createFileEngine(() => client).unpack(new Uint8Array(readFileSync(file)));
    const answer = await client.request({ type: "model.sync", revision: 1, document: doc, purpose: "commit" }).reply;
    const result = answer.message;
    const bad = result.steps.filter((s) => s.state !== "ok");
    if (bad.length > 0) throw new Error(`${bad.length} steps of the project are not ok: ${JSON.stringify(bad[0])}`);
    const payload = answer.payload ?? new ArrayBuffer(0);
    const views = result.bodies.map((b) => bodyView(b, payload));
    const snapshot = takeSnapshot(doc, { bodies: views }, ANY_POSE);
    if (!snapshot) throw new Error("The project shows no body.");
    const analysis = { request: (message: unknown) => client.request(message as never).reply };
    writeFine(kept, await fetchFineMeshes(snapshot, analysis as never, new Map()));
    writeFileSync(`${kept}.bin`, new Uint8Array(payload));
    writeFileSync(`${kept}.json`, JSON.stringify({ doc, result }));
    console.log(`${result.steps.length} steps, ${result.bodies.length} bodies`);
  } finally {
    await client.stop();
  }
}

const PARTS = ["positions", "normals", "indices", "triangleFace"] as const;

function writeFine(kept: string, meshes: FineMeshes): void {
  const blocks: Buffer[] = [];
  let at = 0;
  const list = [...meshes].map(([key, mesh]) => ({
    key, origin: mesh.origin,
    parts: PARTS.map((name) => {
      const values = mesh[name] as Float32Array | Uint32Array;
      blocks.push(Buffer.from(values.buffer, values.byteOffset, values.byteLength));
      at += values.byteLength;
      return { offset: at - values.byteLength, length: values.length };
    }),
  }));
  writeFileSync(`${kept}-fine.bin`, Buffer.concat(blocks));
  writeFileSync(`${kept}-fine.json`, JSON.stringify(list));
}

function readFine(kept: string): FineMeshes {
  const payload = bufferOf(`${kept}-fine.bin`);
  const list = JSON.parse(readFileSync(`${kept}-fine.json`, "utf8")) as { key: string; origin: FineMesh["origin"]; parts: { offset: number; length: number }[] }[];
  return new Map(list.map(({ key, origin, parts: [p, n, i, t] }) => [key, {
    origin,
    positions: new Float32Array(payload, p.offset, p.length),
    normals: new Float32Array(payload, n.offset, n.length),
    indices: new Uint32Array(payload, i.offset, i.length),
    triangleFace: new Uint32Array(payload, t.offset, t.length),
  }]));
}
