// Bodies, documents and a scripted picture program for the tests of rendered pictures.
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { BodyView, ModelView } from "../../../app/src/model/editors.ts";
import type { RenderConnect, RenderConnectResult, RenderEvents } from "../../../app/src/render/connection.ts";
import { RENDER_PROTOCOL_VERSION, type FromProgram, type ToProgram } from "../../../app/src/render/generated/protocol.ts";

type P = [number, number, number];

const SIDES: readonly { normal: P; corners: readonly [P, P, P, P] }[] = [
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[0, 1, 0], [1, 1, 0], [1, 0, 0], [0, 0, 0]] },
  { normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { normal: [0, 1, 0], corners: [[1, 1, 0], [0, 1, 0], [0, 1, 1], [1, 1, 1]] },
  { normal: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { normal: [-1, 0, 0], corners: [[0, 1, 0], [0, 0, 0], [0, 0, 1], [0, 1, 1]] },
];

/** A box from `at` with these sides (mm), its faces in the order top, bottom, front, back, right, left. */
export function boxView(id: string, at: P, size: P, over: Partial<BodyView> = {}): BodyView {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [], triangleFace: number[] = [];
  SIDES.forEach(({ normal, corners }, face) => {
    const first = positions.length / 3;
    for (const c of corners) {
      positions.push(at[0] + c[0] * size[0], at[1] + c[1] * size[1], at[2] + c[2] * size[2]);
      normals.push(...normal);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    triangleFace.push(face, face);
  });
  return {
    id,
    meshKey: `${id}-key`,
    bbox: { min: { x: at[0], y: at[1], z: at[2] }, max: { x: at[0] + size[0], y: at[1] + size[1], z: at[2] + size[2] } },
    faces: SIDES.map((_, i) => ({ name: `f1:side${i}`, triangleStart: 2 * i, triangleCount: 2 })),
    mesh: { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint32Array(indices), triangleFace: new Uint32Array(triangleFace) },
    ...over,
  } as unknown as BodyView;
}

export const modelView = (...bodies: BodyView[]): ModelView => ({ revision: 1, purpose: "commit", pending: false, steps: [], bodies }) as unknown as ModelView;

export function docWith(bodies: (Partial<Body> & { id: string })[], over: Partial<HalfCubeDocument> = {}): HalfCubeDocument {
  const doc = createEmptyDocument({ rootName: "Teil", documentId: "doc-render" });
  return { ...doc, components: [{ ...doc.components[0]!, bodies: bodies.map((b) => ({ name: b.id, createdBy: "f1", visible: true, ...b })) }], ...over };
}

export interface ScriptedProgram {
  connect: RenderConnect;
  sent: { message: ToProgram; payload: ArrayBuffer | null }[];
  starts: number;
  closed: number;
  /** What the next start answers instead of a connection. */
  refuse: Exclude<RenderConnectResult, { ok: true }> | null;
  /** Whether it says "ready" by itself. */
  ready: boolean;
  /** Whether it takes a scene by itself. */
  takesScenes: boolean;
  events: RenderEvents;
  say(message: FromProgram, payload?: ArrayBuffer): void;
}

/** A picture program that says what the test tells it to. */
export function scripted(): ScriptedProgram {
  const p: ScriptedProgram = {
    sent: [], starts: 0, closed: 0, refuse: null, ready: true, takesScenes: true,
    events: null as never,
    say: (message, payload) => p.events.message(message, payload ?? null),
    connect: (events) => {
      p.starts++;
      if (p.refuse) return Promise.resolve(p.refuse);
      p.events = events;
      if (p.ready) queueMicrotask(() => events.message(READY, null));
      return Promise.resolve({
        ok: true,
        connection: {
          send: (message, payload) => {
            p.sent.push({ message, payload: payload ?? null });
            if (message.type === "scene" && p.takesScenes) queueMicrotask(() => events.message({ type: "sceneReady", scene: message.scene }, null));
          },
          close: () => {
            p.closed++;
          },
        },
      });
    },
  };
  return p;
}

export const READY: FromProgram = { type: "ready", program: "stand-in", version: "test", revision: "test", protocolVersion: RENDER_PROTOCOL_VERSION, devices: [{ id: "cpu", kind: "cpu", name: "CPU", usable: true }] };
