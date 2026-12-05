// A stand-in engine for the command tests: sketch.solve solves every sketch where it is (nothing moves) unless the test
// refuses it, and reports one closed area for three or more lines plus one per circle; model.sync reports every step as ok,
// except an extrusion of 999 mm, which fails, and the steps the test gives a problem (stepProblem). Enough to drive the commands through the real model layer.
import type { CommandInput, Reply } from "../../../app/src/engine/client.ts";
import type { ModelResult, Problem, Region, SketchSolveResult, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import type { SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { topFaceFrame, topFaceProjected } from "../../fixtures/engine/cases.ts";
import { loadAllRecordings } from "../../fixtures/engine/recording.ts";
import { ReplayLink, requestKey } from "../../fixtures/engine/replay.ts";

export interface FakeEngineOptions {
  /** Return a status to refuse the proposed sketch, or null to solve it. */
  refuse?: (sketch: SketchData) => "conflicting" | "redundant" | null;
  /** The constraints the engine names as taking part with the explained one, answered with a refusal of a request that asks to explain (command.explain). */
  explained?: string[];
  /** Every request of these types fails as if the engine had crashed. */
  crash?: Set<string>;
  /** Every request of these types fails with this error (a refusal of the engine client, for example), instead of the crash text of crash. */
  fail?: Map<string, Error>;
  /** A problem for a step of model.sync (the step fails with it), or null for the default answer. */
  stepProblem?: (step: { id: string; type: string }) => Problem | null;
  /** More fields for the state of a step of model.sync (e.g. inputPlane). */
  stepExtra?: (step: { id: string; type: string }) => Partial<StepStatus> | null;
}

const EMPTY = { offset: 0, byteLength: 0 };

function region(key: string, outer: string[]): Region {
  return { key, outer, holes: [], area: 1, determined: false, fill: { positions: EMPTY, indices: EMPTY, triangleCount: 0 }, loops: [] };
}

export function regionsOf(sketch: SketchData): Region[] {
  const out: Region[] = [];
  const lines = sketch.lines.filter((l) => !l.construction).map((l) => l.id);
  if (lines.length >= 3) out.push(region([...lines].sort().join(","), lines));
  for (const c of sketch.circles) if (!c.construction) out.push(region(c.id, [c.id]));
  return out;
}

export function fakeEngine(options: FakeEngineOptions = {}) {
  let n = 0;
  const sent: string[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: (command: { type: string } & Record<string, unknown>) => {
      const id = ++n;
      sent.push(command.type);
      const failure = options.fail?.get(command.type);
      if (failure) return { id, reply: Promise.reject(failure) };
      if (options.crash?.has(command.type)) return { id, reply: Promise.reject(new Error("The engine ended unexpectedly (test).")) };
      if (command.type === "sketch.solve") {
        const sketch = command.sketch as SketchData;
        const refused = options.refuse?.(sketch) ?? null;
        const message: SketchSolveResult = {
          type: "sketchSolveResult",
          replyTo: id,
          status: refused ?? "solved",
          dof: 0,
          points: sketch.points.map((p) => ({ id: p.id, x: p.x, y: p.y })),
          circles: [],
          entities: {},
          constraints: {},
          conflicting: refused === "conflicting" ? ["k9"] : [],
          redundant: refused === "redundant" ? ["d3"] : [],
          ...(refused && command.explain !== undefined && options.explained ? { explained: options.explained } : {}),
          partiallyRedundant: [],
          reference: {},
          profiles: command.profiles ? regionsOf(sketch) : [],
          freedom: [],
          frame: { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
          timeMs: 1,
        };
        const reply: Promise<Reply<"sketch.solve">> = Promise.resolve({ message, payload: new ArrayBuffer(0) });
        return { id, reply };
      }
      if (command.type === "model.sync") {
        const doc = command.document as { timeline: { id: string; type: string; distance?: { value: number } }[] };
        const steps: StepStatus[] = doc.timeline.map((f): StepStatus => {
          const extra = options.stepExtra?.(f) ?? {};
          const problem = options.stepProblem?.(f) ?? null;
          if (problem) return { featureId: f.id, state: "error", cached: false, ms: 0, problem, ...extra };
          if (f.type === "extrude" && f.distance?.value === 999) {
            return { featureId: f.id, state: "error", cached: false, ms: 0, problem: { code: "kernel_failed", message: "The kernel could not build the extrusion (test)." }, ...extra };
          }
          return { featureId: f.id, state: "ok", cached: false, ms: 0, ...extra };
        });
        const message: ModelResult = {
          type: "modelResult",
          replyTo: id,
          revision: command.revision as number,
          purpose: command.purpose as "commit" | "preview",
          outcome: steps.some((s) => s.state === "error") ? "error" : "ok",
          steps,
          bodies: [],
          timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 },
        };
        const reply: Promise<Reply<"model.sync">> = Promise.resolve({ message, payload: new ArrayBuffer(0) });
        return { id, reply };
      }
      return { id, reply: Promise.reject(new Error(`The fake engine does not answer ${command.type}.`)) };
    },
    cancel: () => undefined,
  };
  return { link, sent };
}

export function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, createEmptyDocument({ rootName: "Teil", documentId: "doc-commands" }), {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
  });
  return { model, commands: model.commands, store: model.document, engine };
}

/** Undo steps in the store, counted by undoing until nothing is left (and redoing back). */
export function undoDepth(store: DocumentStore): number {
  let n = 0;
  while (store.undo()) n += 1;
  for (let i = 0; i < n; i++) store.redo();
  return n;
}

/** The result of an answer that must have succeeded (fails the test with the error otherwise). */
export function okResult<R>(answer: { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } }): R {
  if (!answer.ok) throw new Error(`Expected success, got ${answer.error.code}: ${answer.error.message}`);
  return answer.result as R;
}

/**
 * Recorded engine answers where there are some (tests/fixtures/engine), the stand-in engine for the rest; every request is kept with
 * whether a recording answered it. The stand-in answers a sketch on a body face with the frame and projected edges of the top face
 * of the box of the recordings, so sketches created by a test (with ids no recording has) can be opened too.
 */
export function mixedEngine() {
  const replay = new ReplayLink(recordings());
  const keys = new Set(recordings().map((r) => requestKey(r.recorded.command)).filter((k): k is string => k !== null));
  const fake = fakeEngine({
    stepExtra: (step) => {
      const f = step as unknown as SketchFeature;
      return f.type === "sketch" && f.plane.kind === "bodyFace" ? { frame: topFaceFrame, projected: topFaceProjected } : null;
    },
  });
  const sent: { command: CommandInput; recorded: boolean }[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: (l) => replay.onReady(l),
    request: (command, options) => {
      const key = requestKey(command);
      const recorded = key !== null && keys.has(key);
      sent.push({ command, recorded });
      return recorded ? replay.request(command, options) : fake.link.request(command as never, options);
    },
    cancel: () => undefined,
  };
  return { link, sent };
}

let loaded: ReturnType<typeof loadAllRecordings> | null = null;
function recordings(): ReturnType<typeof loadAllRecordings> {
  loaded ??= loadAllRecordings();
  return loaded;
}
