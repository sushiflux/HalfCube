// Makes pictures of the open document: keeps the picture program while it is needed, takes the snapshot, gets the fine meshes, sends the scene, follows the
// picture while it gets clearer and puts the finished one into the project. One picture at a time. No React: a view follows getState / subscribe.
//
// The program runs from open() (the workspace was entered) or the first picture until close(); a picture that is being made then is finished first. When the
// program ends by itself, the picture is lost and the reason is shown; the next picture starts a new program. Engine and document are not concerned.
import type { PlacedBody } from "../assembly/placed-bodies.ts";
import { renderSetupOf, withRenderSetup } from "../document/render-setup.ts";
import type { RenderSetup } from "../document/types.ts";
import type { DocumentStore } from "../document/store.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { ModelView } from "../model/editors.ts";
import type { CameraPose } from "../viewport/types.ts";
import { checkSize } from "./check.ts";
import type { RenderConnect, RenderConnection } from "./connection.ts";
import type { RenderFailure, RenderFailureReason } from "./failure.ts";
import { MAX_RENDER_ID, RenderProtocolError, type ErrorMessage, type FromProgram, type RenderDevice, type RenderSize } from "./generated/protocol.ts";
import type { PictureTimes } from "./times.ts";
import { pixelsOf, QUALITY, smallerSize, type RenderDeviceChoice, type RenderQuality, type RenderSizeName } from "./output.ts";
import { encodePng } from "./png.ts";
import type { PictureLimit, ProjectPictures } from "./pictures.ts";
import { inPortions } from "../materials/portions.ts";
import type { SurfacePictures } from "../materials/surface-pictures.ts";
import type { SurroundingsPictures } from "../surroundings/pictures.ts";
import { fetchFineMeshes, picturesIn, sceneWork, takeSnapshot, type FineMeshes, type SceneSnapshot } from "./scene.ts";

/** off: no program runs. idle: it waits for a picture. preparing: meshes and scene. rendering: the picture gets clearer. finishing: it becomes a file. stopping: cancelled. */
export type RenderPhase = "off" | "starting" | "idle" | "preparing" | "rendering" | "finishing" | "stopping";

/** A picture that can be drawn: RGBA, 8 bit each, sRGB, not multiplied with alpha, rows from the top (ImageData takes it as it is). */
export interface LivePicture {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  samples: number;
}

export interface RenderJob {
  /** Another one is another picture. */
  id: number;
  quality: RenderQuality;
  sizeName: RenderSizeName;
  size: RenderSize;
  setup: Readonly<RenderSetup>;
  /** 0 to 1 within the phase. */
  part: number;
  samples: number;
  /** performance.now() of the start. */
  startedAt: number;
  /** Only to learn how long it takes: it does not get into the project. */
  trial: boolean;
  /** The whole picture as exact as it is by now; null until there is one. */
  picture: LivePicture | null;
}

export interface RenderState {
  /** false: this page has no picture program (the browser demo). */
  available: boolean;
  phase: RenderPhase;
  job: RenderJob | null;
  /** Why the last picture did not come about, until the next one or dismissFailure(). `smaller`: the size to offer instead (too little memory). */
  failure: (RenderFailure & { smaller: RenderSizeName | null }) | null;
  /** How the last job ended, set in the same step in which it goes; checksum: its picture in the project. Null before the first one. */
  last: { job: number; kind: RenderOutcome["kind"]; checksum: string | null } | null;
  /** Of the running program; empty before. */
  devices: readonly RenderDevice[];
  /** What calculates; null before the program is ready. "stand-in": the simple one of a development build. */
  program: { name: "cycles" | "stand-in"; version: string } | null;
  /** The sandbox level the program runs at, as for the engine; null until it said so. */
  sandbox: string | null;
}

export interface RenderRequest {
  quality: RenderQuality;
  size: RenderSizeName;
  pose: CameraPose;
  /** The vertical angle the pose is meant for (radians); absent: that of the 3D view. */
  viewFovY?: number;
  device?: RenderDeviceChoice;
  /** What the view shows when that is not every visible body at its place (an isolation, the exploded view). */
  places?: readonly PlacedBody[];
  /** A picture of this size only to learn how long it takes, with a background and in no project (a film is made of such pictures). */
  trial?: RenderSize;
}

/**
 * cancelled: checksum of what was there by then, null when nothing was. done: null when another document was opened meanwhile, and for a trial. busy: a film had begun in
 * the program just before, as for RenderStart.
 */
export type RenderOutcome = { kind: "busy" } | { kind: "done"; checksum: string | null } | { kind: "cancelled"; checksum: string | null } | { kind: "failed"; failure: RenderFailure };

export type RenderStart = { ok: true; job: number; done: Promise<RenderOutcome> } | { ok: false; reason: "busy" } | { ok: false; reason: "failed"; failure: RenderFailure };

export interface RenderSessionDeps {
  store: DocumentStore;
  /** The shown model. */
  view: () => ModelView;
  analysis: Pick<AnalysisService, "request">;
  pictures: ProjectPictures;
  /** What else would keep a picture of that many bytes out of the project file: the model files lie in it too. */
  fileLimit?: (bytes: number) => PictureLimit | null;
  /** The pictures on the surfaces. */
  surfaces?: Pick<SurfacePictures, "all">;
  /** The pictures that give the light. */
  surroundings?: Pick<SurroundingsPictures, "pixels">;
  /** Gets the time of every finished picture. */
  times?: PictureTimes;
  /** Something else is calculated: no picture begins then. */
  occupied?: () => boolean;
  /** null: this page has no picture program. */
  connect: RenderConnect | null;
  now?: () => Date;
  log?: (line: string) => void;
}

class Failed extends Error {
  readonly failure: RenderFailure;
  constructor(reason: RenderFailureReason, detail: string, more: Partial<RenderFailure> = {}) {
    super(detail);
    this.failure = { reason, detail, ...more };
  }
}

/** The program calculates a film. */
class Occupied extends Error {}

interface Answer {
  message: FromProgram;
  payload: ArrayBuffer | null;
}

/** A PNG is never larger than its pixels and a little around them. */
const largestFile = (size: { width: number; height: number }): number => Math.ceil(size.width * size.height * 4 * 1.01) + 65_536;

const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const OF_PROGRAM: Readonly<Partial<Record<ErrorMessage["code"], RenderFailureReason>>> = { out_of_memory: "memory", device_failed: "device_failed", limit_exceeded: "scene_too_large" };

export class RenderSession {
  private readonly deps: RenderSessionDeps;
  private state: RenderState;
  private readonly listeners = new Set<() => void>();
  private connection: RenderConnection | null = null;
  private connecting: Promise<RenderConnection> | null = null;
  /** Counts the programs: what one that was let go still says is about nothing any more. */
  private generation = 0;
  private wanted = false;
  private jobs = 0;
  private abort: AbortController | null = null;
  /** The meshes of the last picture. */
  private meshes: FineMeshes = new Map();
  /** Who waits for the next answer of the program. */
  private waiting: { take(answer: Answer): void; fail(error: Failed | Occupied): void } | null = null;

  constructor(deps: RenderSessionDeps) {
    this.deps = deps;
    this.state = { available: deps.connect !== null, phase: "off", job: null, failure: null, last: null, devices: [], program: null, sandbox: null };
  }

  getState = (): RenderState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The workspace was entered: the program starts, so the first picture does not wait for it. What goes wrong here is only said when a picture is wanted. */
  open(): void {
    this.wanted = true;
    if (this.deps.connect) this.connected().catch((error: unknown) => this.log(`Bildprogramm nicht gestartet: ${textOf(error)}`));
  }

  /** The workspace was left: the program ends, after the picture that is being made. */
  close(): void {
    this.wanted = false;
    this.endIfUnused();
  }

  /** Another document takes the place of this one: ends the picture and the program at once and forgets the meshes. */
  reset(): void {
    this.abort?.abort();
    this.disconnect();
    this.meshes = new Map();
    this.set({ failure: null });
    if (this.wanted) this.open();
  }

  /** Gives the memory of a waiting program back, for something large that is calculated elsewhere; the next picture starts it anew. */
  rest(): void {
    if (this.state.job || !this.connection) return;
    this.disconnect();
  }

  dismissFailure(): void {
    if (this.state.failure) this.set({ failure: null });
  }

  /**
   * Begins a picture of what is there now. The snapshot is taken before this returns: nothing the user does afterwards reaches the picture. `done` never
   * rejects; the state says the same as it does.
   */
  start(request: RenderRequest): RenderStart {
    if (this.state.job || this.deps.occupied?.()) return { ok: false, reason: "busy" };
    const { store, view, connect } = this.deps;
    const doc = store.getSnapshot();
    const { trial } = request;
    const size = trial ?? pixelsOf(request.size, renderSetupOf(doc).aspect);
    const refuse = (failure: RenderFailure): RenderStart => {
      this.fail(failure, request.size);
      return { ok: false, reason: "failed", failure };
    };
    if (!connect) return refuse({ reason: "not_here", detail: "" });
    // There has to be room for the largest file it can become: a picture that took an hour is not lost at the end.
    const limit = trial ? null : this.limitFor(largestFile(size));
    if (limit) return refuse({ reason: "project_full", detail: "", limit });
    try {
      checkSize(size);
    } catch (error) {
      return refuse({ reason: "picture_too_large", detail: textOf(error), size });
    }
    const taken = takeSnapshot(doc, view(), request.pose, request.places, request.viewFovY);
    const snapshot = taken && trial ? { ...taken, setup: { ...taken.setup, transparent: false } } : taken;
    if (!snapshot) return refuse({ reason: "nothing_visible", detail: "", size });
    const id = this.jobs >= MAX_RENDER_ID ? 1 : this.jobs + 1;
    this.jobs = id;
    const abort = new AbortController();
    this.abort = abort;
    const job: RenderJob = { id, quality: request.quality, sizeName: request.size, size, setup: snapshot.setup, part: 0, samples: 0, startedAt: performance.now(), trial: trial !== undefined, picture: null };
    this.set({ phase: "preparing", failure: null, job });
    return { ok: true, job: id, done: this.make(job, request, snapshot, abort.signal) };
  }

  /** Stops the picture; what is there by then stays as a picture of the project. False when none is being made or it is done already. */
  cancel(): boolean {
    const { job, phase } = this.state;
    if (!job || phase === "stopping" || phase === "finishing") return false;
    if (phase === "rendering") this.connection?.send({ type: "cancel", job: job.id });
    else this.abort?.abort();
    this.set({ phase: "stopping" });
    return true;
  }

  // ---- a picture -------------------------------------------------------------------------------------------------------

  private async make(job: RenderJob, request: RenderRequest, snapshot: SceneSnapshot, signal: AbortSignal): Promise<RenderOutcome> {
    let outcome: RenderOutcome;
    try {
      outcome = await this.calculate(job, request, snapshot, signal);
    } catch (error) {
      if (signal.aborted) outcome = { kind: "cancelled", checksum: null };
      else if (error instanceof Occupied) outcome = { kind: "busy" };
      else if (this.state.phase === "stopping") {
        // It did not stop by itself and was ended: what the user wanted all the same, and what was seen last is there.
        this.log(`Bild beim Abbrechen beendet: ${textOf(error)}`);
        outcome = { kind: "cancelled", checksum: request.trial ? null : await this.keepLast(request.quality, snapshot) };
      } else {
        const failure: RenderFailure = error instanceof Failed ? error.failure : { reason: "internal", detail: textOf(error) };
        outcome = { kind: "failed", failure: { size: job.size, ...failure } };
      }
    }
    this.abort = null;
    this.waiting = null;
    this.set({ job: null, phase: this.connection ? "idle" : "off", last: { job: job.id, kind: outcome.kind, checksum: "checksum" in outcome ? outcome.checksum : null } });
    if (outcome.kind === "failed") this.fail(outcome.failure, request.size);
    this.endIfUnused();
    return outcome;
  }

  private async calculate({ id, size }: RenderJob, request: RenderRequest, snapshot: SceneSnapshot, signal: AbortSignal): Promise<RenderOutcome> {
    // The program starts while the engine cuts the meshes; that it could not is told when the meshes are there.
    const program = this.connected();
    program.catch(() => undefined);
    try {
      this.meshes = await fetchFineMeshes(snapshot, this.deps.analysis, this.meshes, { signal, progress: (part) => this.setJob({ part }) });
    } catch (error) {
      signal.throwIfAborted();
      throw new Failed("mesh_failed", textOf(error));
    }
    const connection = await Promise.race([program, aborted(signal)]);
    let scene;
    try {
      // Large pictures take a while to decode, and nothing stops the decoder: stopping the picture does not wait for it.
      const textures = await Promise.race([Promise.resolve(this.deps.surfaces?.all(picturesIn(snapshot))), aborted(signal)]);
      const own = snapshot.setup.surroundings;
      const around = own && (await Promise.race([Promise.resolve(this.deps.surroundings?.pixels(own.checksum)), aborted(signal)]));
      if (own && !around) throw new Failed("light_lost", "");
      scene = await inPortions(sceneWork(snapshot, this.meshes, id, textures, undefined, around ?? undefined), signal);
    } catch (error) {
      // RangeError: a buffer the page cannot hold.
      if (error instanceof RenderProtocolError || error instanceof RangeError) throw new Failed("scene_too_large", textOf(error));
      throw error;
    }
    const taken = this.answer((m) => m.type === "sceneReady" && m.scene === id);
    connection.send(scene.message, scene.payload);
    await Promise.race([taken, aborted(signal)]);
    const end = this.answer((m) => (m.type === "result" || m.type === "cancelled") && m.job === id);
    connection.send({ type: "render", job: id, scene: id, size, ...QUALITY[request.quality], seconds: 0, ...this.deviceFor(request.device) });
    this.set({ phase: "rendering" });
    this.setJob({ part: 0 });
    const begun = performance.now();
    const { message, payload } = await Promise.race([end, aborted(signal)]);
    if (message.type !== "result" && message.type !== "cancelled") throw new Failed("internal", `Unexpected answer "${message.type}".`);
    const kind = message.type === "cancelled" ? "cancelled" : "done";
    if (kind === "done") this.deps.times?.add(request.quality, size, (performance.now() - begun) / 1000);
    if (!message.size || !message.pixels || request.trial) return { kind, checksum: null };
    const picture = pixelsIn(payload, message.size, message.pixels, message.samples);
    this.set({ phase: "finishing" });
    this.setJob({ picture });
    return { kind, checksum: await this.keep(picture, request.quality, snapshot, kind === "cancelled") };
  }

  private limitFor(bytes: number): PictureLimit | null {
    return this.deps.pictures.limitFor(bytes) ?? this.deps.fileLimit?.(bytes) ?? null;
  }

  /** Puts the picture into the project. Null when that is another one by now. */
  private async keep(picture: LivePicture, quality: RenderQuality, { doc, setup }: SceneSnapshot, stopped: boolean): Promise<string | null> {
    const { store, pictures, now = () => new Date() } = this.deps;
    const bytes = await encodePng(picture.width, picture.height, picture.pixels);
    const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) => b.toString(16).padStart(2, "0")).join("");
    if (store.getSnapshot().documentId !== doc.documentId) return null;
    if (pictures.byChecksum(checksum)) return checksum;
    const limit = this.limitFor(bytes.byteLength);
    if (limit) throw new Failed("project_full", "", { limit });
    const { width, height, samples } = picture;
    pictures.add({ checksum, width, height, createdAt: now().toISOString(), mood: setup.surroundings ? "own" : setup.mood, quality, samples, transparent: setup.transparent, stopped, bytes });
    store.markUnsaved();
    return checksum;
  }

  private async keepLast(quality: RenderQuality, snapshot: SceneSnapshot): Promise<string | null> {
    const picture = this.state.job?.picture;
    if (!picture) return null;
    return this.keep(picture, quality, snapshot, true).catch((error: unknown) => {
      this.log(`Abgebrochenes Bild nicht behalten: ${textOf(error)}`);
      return null;
    });
  }

  private deviceFor(choice: RenderDeviceChoice | undefined): { device?: string } {
    const cpu = choice === "cpu" ? this.state.devices.find((d) => d.kind === "cpu" && d.usable) : undefined;
    return cpu ? { device: cpu.id } : {};
  }

  // ---- the program ------------------------------------------------------------------------------------------------------

  private connected(): Promise<RenderConnection> {
    if (this.connection) return Promise.resolve(this.connection);
    if (this.connecting) return this.connecting;
    const connecting = this.connect().finally(() => {
      if (this.connecting === connecting) this.connecting = null;
    });
    this.connecting = connecting;
    return connecting;
  }

  private async connect(): Promise<RenderConnection> {
    const { connect } = this.deps;
    if (!connect) throw new Failed("not_here", "");
    const generation = ++this.generation;
    const current = (): boolean => generation === this.generation;
    if (!this.state.job) this.set({ phase: "starting" });
    const ready = deferred<void>();
    ready.promise.catch(() => undefined);
    let started: RenderConnection | null = null;
    try {
      const result = await connect({
        message: (message, payload) => {
          if (!current()) return;
          if (message.type !== "ready") return this.received(message, payload);
          this.set({ devices: message.devices, program: { name: message.program, version: message.version } });
          ready.resolve();
        },
        sandbox: (level) => {
          if (current()) this.set({ sandbox: level });
        },
        end: ({ reason, message, diagnostics }) => {
          this.log(`Bildprogramm beendet (${reason}): ${message}${diagnostics ? `\n${diagnostics}` : ""}`);
          const error = new Failed(reason === "protocol" ? "internal" : reason, message);
          ready.reject(error);
          if (current()) this.ended(error);
        },
      });
      if (!result.ok) throw new Failed("missing", result.details ? `${result.message} (${result.details})` : result.message);
      started = result.connection;
      // Let go while it was starting.
      if (!current()) throw new Failed("internal", "The picture program was not needed any more.");
      await ready.promise;
      if (!current()) throw new Failed("internal", "The picture program was not needed any more.");
    } catch (error) {
      started?.close();
      if (current() && !this.state.job) this.set({ phase: "off" });
      throw error;
    }
    this.connection = started;
    if (!this.state.job) this.set({ phase: "idle" });
    // The workspace was left while it was starting.
    this.endIfUnused();
    return started;
  }

  private received(message: FromProgram, payload: ArrayBuffer | null): void {
    const { job } = this.state;
    if (message.type === "progress" || message.type === "preview") {
      if (!job || message.job !== job.id) return;
      if (message.type === "progress") return this.setJob({ part: message.part, samples: message.samples });
      try {
        this.setJob({ samples: message.samples, picture: pixelsIn(payload, message.size, message.pixels, message.samples) });
      } catch (error) {
        this.waiting?.fail(new Failed("internal", textOf(error)));
      }
      return;
    }
    if (message.type !== "error") return this.waiting?.take({ message, payload });
    // About an earlier picture.
    if ((message.job ?? message.scene ?? job?.id) !== job?.id) return;
    if (message.code === "busy") return this.waiting?.fail(new Occupied(message.message));
    this.waiting?.fail(new Failed(OF_PROGRAM[message.code] ?? "internal", message.detail ? `${message.message} ${message.detail}` : message.message));
  }

  private answer(is: (message: FromProgram) => boolean): Promise<Answer> {
    const { promise, resolve, reject } = deferred<Answer>();
    // It may fail before anyone waits for it.
    promise.catch(() => undefined);
    this.waiting = {
      take: (answer) => {
        if (is(answer.message)) resolve(answer);
      },
      fail: reject,
    };
    return promise;
  }

  private endIfUnused(): void {
    if (!this.wanted && !this.state.job && this.connection) this.disconnect();
  }

  private disconnect(): void {
    const { connection } = this;
    this.ended(new Failed("internal", "The picture program was ended."));
    connection?.close();
  }

  /** There is no program any more. */
  private ended(error: Failed): void {
    this.generation++;
    this.connection = null;
    this.connecting = null;
    this.set({ devices: [], program: null, sandbox: null, ...(this.state.job ? {} : { phase: "off" }) });
    this.waiting?.fail(error);
  }

  // ---- state ------------------------------------------------------------------------------------------------------------

  private fail(failure: RenderFailure, size: RenderSizeName): void {
    this.log(`Kein Bild (${failure.reason}): ${failure.detail}`);
    this.set({ failure: { ...failure, smaller: failure.reason === "memory" ? smallerSize(size) : null } });
  }

  private log(line: string): void {
    this.deps.log?.(line);
  }

  private setJob(patch: Partial<RenderJob>): void {
    if (this.state.job) this.set({ job: { ...this.state.job, ...patch } });
  }

  private set(patch: Partial<RenderState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: Error) => void } {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Rejects when the signal is given. */
function aborted(signal: AbortSignal): Promise<never> {
  const promise = new Promise<never>((_, reject) => {
    const stop = (): void => reject(new Error("The picture was stopped."));
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });
  promise.catch(() => undefined);
  return promise;
}

function pixelsIn(payload: ArrayBuffer | null, { width, height }: RenderSize, at: { offset: number; byteLength: number }, samples: number): LivePicture {
  if (!payload || at.byteLength !== width * height * 4 || at.offset + at.byteLength > payload.byteLength) throw new Error(`A picture of ${width} x ${height} pixels came with ${at.byteLength} bytes.`);
  return { width, height, samples, pixels: new Uint8ClampedArray(payload, at.offset, at.byteLength) };
}

/** Changes how pictures of the document are made: one commit, none when nothing is different. null takes a value away (focalLength). */
export function changeRenderSetup(store: DocumentStore, patch: { [K in keyof RenderSetup]?: RenderSetup[K] | null }): boolean {
  const before = store.getSnapshot();
  const next = { ...renderSetupOf(before) } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  const doc = withRenderSetup(before, next as unknown as RenderSetup);
  if (doc === before) return false;
  store.commit(doc);
  return true;
}
