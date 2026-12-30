// A stand-in engine for the drawing service and its commands: it answers model.sync with the bodies of a stored model and drawing.anchors, drawing.facts and
// drawing.views with the stored answers of the real engine (tests/fixtures/drawing). The corner of a cabinet also answers for each of its bodies alone and has sections,
// equal bodies and seen places (cabinet-engine.ts). Requests of a type can be held back, made to fail, and are all kept.
import { EngineCommandError, EngineCrashedError } from "../../../app/src/engine/errors.ts";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { DrawingAnchorRequest, DrawingPartSize, DrawingThickness, DrawingViewRequest, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import type { DrawingDefaults } from "../../../app/src/model/drawing-edit.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { MeasureText } from "../../../app/src/drawing/types.ts";
import { cabinetReply } from "./cabinet-engine.ts";
import { drawingAnswers, type DrawingModel } from "../../fixtures/drawing/drawing-answers.ts";
import { measure } from "./sheet-helpers.ts";

export const commandError = (code: string, id = 0): EngineCommandError => new EngineCommandError({ type: "error", replyTo: id, code, message: `${code} (test)` } as never, id);
export const crashError = (): EngineCrashedError => new EngineCrashedError({ message: "The engine ended unexpectedly (test)." } as never);

export interface Request {
  readonly id: number;
  readonly type: string;
  readonly command: Record<string, unknown>;
}

interface Held {
  readonly id: number;
  readonly answer: () => void;
  readonly fail: (error: Error) => void;
}

export function fakeDrawingEngine(model: DrawingModel) {
  const stored = drawingAnswers(model);
  const stamps = new Map(stored.answers.views.message.bodies.map((s) => [s.body, s.meshKey]));
  if (stored.answers.facts) stamps.set(stored.bodies[0]!.body, stored.answers.facts.meshKey);
  const control = {
    /** Appended to every mesh key, to stand for a part that changed. */
    version: "",
    /** How many edges each body has, for the rule about large models. */
    edgesPerBody: 0,
    hold: new Set<string>(),
    fail: new Map<string, () => Error>(),
    /** Steps the rebuild reports as failed. */
    failedSteps: new Set<string>(),
    /** What drawing.parts says of a body instead: another size, or that it is not built. */
    sizes: new Map<string, DrawingPartSize | undefined | "unbuilt">(),
    /** What drawing.thickness says instead of the way through the flat model. */
    thickness: null as DrawingThickness | null,
    /** Added to the revision of an answer of drawing.anchors, to stand for an answer about another state of the model. */
    revisionShift: 0,
  };
  const requests: Request[] = [];
  const cancelled: number[] = [];
  const held: Held[] = [];
  let ready = true;
  const readyListeners = new Set<() => void>();
  let n = 0;
  /** The revision of the last model.sync, which every answer about the model names. */
  let revision = 0;

  const reply = (id: number, type: string, command: Record<string, unknown>): { message: unknown; payload: ArrayBuffer | null } => {
    const meshKey = (body: string) => `${stamps.get(body)}${control.version}`;
    if (type === "model.sync") {
      revision = command["revision"] as number;
      const document = command["document"] as { timeline: { id: string }[]; components: { bodies: { id: string; createdBy: string }[] }[] };
      const empty = { offset: 0, byteLength: 0 };
      const bodies = document.components.flatMap((c) => c.bodies).filter((b) => stamps.has(b.id)).map((b) => ({
        bodyId: b.id,
        featureId: b.createdBy,
        meshKey: meshKey(b.id),
        preview: false,
        volume: 1,
        area: 1,
        bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
        faces: [],
        edges: Array.from({ length: control.edgesPerBody }, () => ({})),
        vertices: [],
        mesh: { vertexCount: 0, triangleCount: 0, edgePointCount: 0, origin: { x: 0, y: 0, z: 0 }, positions: empty, normals: empty, indices: empty, triangleFace: empty, edgePoints: empty },
      }));
      const steps: StepStatus[] = document.timeline.map((f) => ({ featureId: f.id, state: control.failedSteps.has(f.id) ? "error" : "ok", cached: false, ms: 0 }));
      return {
        message: { type: "modelResult", replyTo: id, revision: command["revision"], purpose: command["purpose"], outcome: "ok", steps, bodies, timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } },
        payload: new ArrayBuffer(0),
      };
    }
    if (model === "cabinet-corner") {
      const own = cabinetReply(type, command, { id, revision, meshKey, sizes: control.sizes });
      if (own) return own;
    }
    if (type === "drawing.facts") {
      const facts = stored.answers.facts;
      if (!facts || command["body"] !== stored.bodies[0]!.body) throw commandError("unknown_body", id);
      return { message: { ...facts, replyTo: id, revision, meshKey: meshKey(stored.bodies[0]!.body) }, payload: null };
    }
    if (type === "drawing.thickness") {
      // The way through the flat model: from the outermost level of a direction to the other one.
      const ends = (stored.answers.facts?.levels ?? []).filter((l) => l.axis === "z");
      const level = ends.findIndex((l) => l.faces.includes(command["face"] as string));
      const from = ends[level], to = level === 0 ? ends.at(-1) : ends[0];
      const seenFlat = Math.abs((command["towards"] as { z: number }).z) === 1;
      const thickness = control.thickness ?? (!from || !to ? { state: "lost" } : !seenFlat ? { state: "unclear", reason: "notFlat" } : { state: "ok", face: to.faces[0], distance: Math.abs(from.at - to.at), flat: true, parallel: true });
      return { message: { type: "drawingThicknessResult", replyTo: id, revision, thickness, timeMs: 1 }, payload: null };
    }
    if (type === "drawing.anchors") {
      const bodies = command["bodies"] as string[];
      const answers = (command["anchors"] as DrawingAnchorRequest[]).map((request) => {
        // The stored requests name the bodies by their place in the stored list.
        const moved = "entry" in request ? { ...request, entry: stored.requests.anchors.bodies.indexOf(bodies[request.entry]!) } : request;
        const i = stored.requests.anchors.anchors.findIndex((r) => JSON.stringify(sorted(r)) === JSON.stringify(sorted(moved)));
        return stored.answers.anchors.anchors[i] ?? { state: "lost" };
      });
      return { message: { type: "drawingAnchorsResult", replyTo: id, revision: revision + control.revisionShift, anchors: answers, timeMs: 1 }, payload: null };
    }
    if (type === "drawing.views") {
      const file = stored.answers.views.message;
      const views = (command["views"] as DrawingViewRequest[]).map((v) => {
        const i = stored.requests.views.views.findIndex((r) => JSON.stringify(sorted(r.towards)) === JSON.stringify(sorted(v.towards)));
        return file.views[Math.max(0, i)]!;
      });
      const bodies = (command["bodies"] as string[]).map((body) => ({ body, meshKey: meshKey(body) }));
      return { message: { ...file, replyTo: id, bodies, views }, payload: stored.payload.slice(0) };
    }
    throw new Error(`The fake drawing engine does not answer ${type}.`);
  };

  const link: EngineLink = {
    isReady: () => ready,
    onReady: (listener) => {
      readyListeners.add(listener);
      return () => readyListeners.delete(listener);
    },
    request: (command: CommandInput) => {
      const id = ++n;
      const fields = command as unknown as Record<string, unknown> & { type: string };
      requests.push({ id, type: fields.type, command: fields });
      let resolve!: (value: never) => void, reject!: (error: Error) => void;
      const promise = new Promise<never>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      const answer = () => {
        try {
          const failure = control.fail.get(fields.type);
          if (failure) reject(failure());
          else resolve(reply(id, fields.type, fields) as never);
        } catch (error) {
          reject(error as Error);
        }
      };
      if (control.hold.has(fields.type)) held.push({ id, answer, fail: reject });
      else queueMicrotask(answer);
      return { id, reply: promise };
    },
    cancel: (id) => {
      cancelled.push(id);
      const i = held.findIndex((h) => h.id === id);
      if (i >= 0) held.splice(i, 1)[0]!.fail(commandError("cancelled", id));
    },
  };

  return {
    stored,
    link,
    control,
    requests,
    cancelled,
    held,
    /** How often a command of this type was sent. */
    count: (type: string) => requests.filter((r) => r.type === type).length,
    /** Answers everything that is held back now. */
    release: () => {
      for (const h of held.splice(0)) h.answer();
    },
    restart: () => {
      ready = false;
      ready = true;
      for (const listener of readyListeners) listener();
    },
  };
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sorted((value as Record<string, unknown>)[k])]));
}

/** A model on the stand-in engine with the stored document loaded and the fonts of the sheet at hand. */
export function drawingModel(name: DrawingModel, measureText: MeasureText = measure, defaults?: DrawingDefaults) {
  const engine = fakeDrawingEngine(name);
  const model = new HalfCubeModelImpl(engine.link, createEmptyDocument({ rootName: "Teil", documentId: "doc-drawing" }), {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    drawings: { measure: async () => measureText },
    ...(defaults ? { drawingDefaults: async () => defaults } : {}),
  });
  model.document.load(engine.stored.document);
  return { engine, model, commands: model.commands, store: model.document, service: model.drawings };
}
