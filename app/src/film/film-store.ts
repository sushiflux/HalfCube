// The films as a view sees them (FilmStore in types.ts), over the main process: it mirrors the list the main process tells, works out the scene and the motion of a new
// film and hands them over, and turns stored pictures into something to look at or a video. No React.
import type { DocumentStore } from "../document/store.ts";
import { chooseVideoTarget, type VideoTargetResult } from "../files/video-file.ts";
import type { VideoBeginRequest } from "../files/video-types.ts";
import type { SurfacePictures } from "../materials/surface-pictures.ts";
import type { SurroundingsPictures } from "../surroundings/pictures.ts";
import { nextTurn, PORTION_MS } from "../materials/portions.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { ModelView } from "../model/editors.ts";
import type { RenderSession } from "../render/session.ts";
import type { PictureTimes } from "../render/times.ts";
import { MAX_FILM_NAME, MAX_FILM_PIECE_BYTES, type FilmAnswer, type FilmBridge, type FilmListing, type FilmProblem, type FilmRecord } from "./bridge.ts";
import type { FilmFailure } from "./failure.ts";
import { FilmPictures, playbackOf } from "./pictures.ts";
import { planOf } from "./plan.ts";
import { FilmStartError, prepareFilm, takeFilm, type TakenFilm } from "./prepare.ts";
import { writeFilm } from "./save-video.ts";
import { changeFilmSettings, DEFAULT_FILM_SETTINGS, FILM_FPS, FILM_PIXELS, type FilmSettings } from "./settings.ts";
import type { Film, FilmPlan, FilmPlayback, FilmResult, FilmSaveOptions, FilmSaveResult, FilmStartResult, FilmState, FilmStore, FilmView } from "./types.ts";

export interface FilmStoreDeps {
  /** undefined: this page cannot make films. */
  bridge: FilmBridge | undefined;
  document: Pick<DocumentStore, "getSnapshot">;
  view: () => ModelView;
  analysis: Pick<AnalysisService, "request">;
  surfaces?: Pick<SurfacePictures, "all" | "factsOf" | "hold">;
  surroundings?: Pick<SurroundingsPictures, "pixels" | "hold">;
  /** What makes single pictures: never at the same time as a film, and it makes the trial. */
  render: Pick<RenderSession, "getState" | "start" | "rest">;
  times: PictureTimes;
  chooseTarget?: (request: VideoBeginRequest) => Promise<VideoTargetResult>;
  log?: (line: string) => void;
}

type Failed = Exclude<FilmResult, { ok: true }>;

const BUSY: Failed = { ok: false, reason: "busy" };
const CANCELLED: Failed = { ok: false, reason: "cancelled" };
const failureOf = (problem: FilmProblem): FilmFailure => ({ kind: "film", ...problem });
const internal = (error: unknown): FilmFailure => ({ kind: "film", reason: "internal", detail: error instanceof Error ? error.message : String(error) });
/** Cut between characters. */
const shortened = (name: string): string => Array.from(name).reduce((out, c) => (out.length + c.length <= MAX_FILM_NAME ? out + c : out), "");
/** How often the films of other windows are looked at again. */
const LOOK_AGAIN_MS = 15_000;

export class DesktopFilmStore implements FilmStore {
  private readonly deps: FilmStoreDeps;
  private state: FilmState;
  private readonly listeners = new Set<() => void>();
  private readonly offs: (() => void)[] = [];
  private starting: AbortController | null = null;
  /** A film shall go on; the main process has not answered yet. */
  private resuming = false;
  private saving: AbortController | null = null;
  private again: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(deps: FilmStoreDeps) {
    this.deps = deps;
    this.state = { available: deps.bridge !== undefined, loaded: deps.bridge === undefined, settings: DEFAULT_FILM_SETTINGS, preparing: null, films: [], broken: [], freeBytes: null, saving: null, failure: null };
    if (!deps.bridge) return;
    this.offs.push(
      deps.bridge.onState((listing) => this.take(listing)),
      // What a plan says changes with it.
      deps.times.subscribe(() => this.set({})),
    );
    void this.refresh();
  }

  getState = (): FilmState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Whether a film is being calculated or about to be: no picture begins then. */
  get occupied(): boolean {
    return this.starting !== null || this.resuming || this.state.films.some((f) => f.phase === "running");
  }

  choose(patch: Partial<FilmSettings>): void {
    this.set({ settings: changeFilmSettings(this.state.settings, patch) });
  }

  plan = (settings: FilmSettings = this.state.settings, animationEndMs = 0): FilmPlan => planOf(settings, animationEndMs, this.state.films, this.deps.times, this.state.freeBytes);

  async trial(view: FilmView): Promise<FilmResult> {
    if (this.occupied) return BUSY;
    const { quality, size, kind } = this.state.settings;
    let taken: TakenFilm;
    try {
      // The still model: how an animation looks in between hardly changes how long a picture takes.
      taken = takeFilm({ ...this.state.settings, kind: "turntable" }, kind === "animation" ? { ...view, places: undefined } : view, view.motion?.doc ?? this.deps.document.getSnapshot(), this.deps.view());
    } catch (error) {
      return this.failed(error instanceof FilmStartError ? error.failure : internal(error));
    }
    const { pose, viewFovY, places } = taken.snapshot;
    const started = this.deps.render.start({ quality, size: "small", trial: { ...FILM_PIXELS[size] }, pose, places, ...(viewFovY === undefined ? {} : { viewFovY }), ...(view.device ? { device: view.device } : {}) });
    if (!started.ok) return started.reason === "busy" ? BUSY : this.failed({ kind: "render", failure: started.failure });
    this.set({ failure: null });
    const outcome = await started.done;
    if (outcome.kind === "busy") return BUSY;
    if (outcome.kind === "failed") return this.failed({ kind: "render", failure: outcome.failure });
    return outcome.kind === "cancelled" ? CANCELLED : { ok: true };
  }

  async start(view: FilmView): Promise<FilmStartResult> {
    const { bridge, render } = this.deps;
    if (!bridge) return this.failed({ kind: "film", reason: "not_here", detail: "" });
    if (this.occupied || render.getState().job) return BUSY;
    const { settings } = this.state;
    let taken: TakenFilm;
    try {
      taken = takeFilm(settings, view, this.deps.document.getSnapshot(), this.deps.view());
    } catch (error) {
      return this.failed(error instanceof FilmStartError ? error.failure : internal(error));
    }
    const abort = new AbortController();
    this.starting = abort;
    this.set({ failure: null, preparing: { kind: settings.kind, part: 0 } });
    // The scene that waits in the program for pictures would lie in the memory twice.
    render.rest();
    let id: string | null = null;
    try {
      id = await this.handOver(bridge, taken, abort.signal, (made) => (id = made));
      return { ok: true, film: id };
    } catch (error) {
      if (id !== null) await bridge.discard(id).catch(() => undefined);
      if (error instanceof Refused) return error.busy ? BUSY : this.failed(failureOf(error.problem!));
      if (abort.signal.aborted) return CANCELLED;
      return this.failed(error instanceof FilmStartError ? error.failure : internal(error));
    } finally {
      this.starting = null;
      this.set({ preparing: null });
    }
  }

  cancelStart(): void {
    this.starting?.abort(new DOMException("The film was not started.", "AbortError"));
  }

  pause(film: string): Promise<FilmResult> {
    return this.ask((bridge) => bridge.pause(film));
  }

  async resume(film: string): Promise<FilmResult> {
    if (this.starting || this.resuming || this.deps.render.getState().job || this.state.films.some((f) => f.phase === "running" && f.id !== film)) return BUSY;
    this.resuming = true;
    try {
      this.deps.render.rest();
      return await this.ask((bridge) => bridge.resume(film));
    } finally {
      this.resuming = false;
    }
  }

  async delete(film: string): Promise<FilmResult> {
    if (this.state.saving?.film === film) this.cancelSave();
    return this.ask((bridge) => bridge.delete(film));
  }

  async saveVideo(id: string, { suggestedName, labels }: FilmSaveOptions): Promise<FilmSaveResult> {
    const { bridge } = this.deps;
    if (!bridge) return this.failed({ kind: "film", reason: "not_here", detail: "" });
    const film = this.state.films.find((f) => f.id === id);
    if (!film || film.done === 0) return this.failed({ kind: "film", reason: film ? "picture_lost" : "gone", detail: "", ...(film ? { picture: 1 } : {}) });
    if (this.saving) return BUSY;
    const abort = new AbortController();
    this.saving = abort;
    // What is finished now: a film that runs on does not make the video longer while it is written.
    const count = film.done;
    this.set({ failure: null });
    try {
      const chosen = await (this.deps.chooseTarget ?? chooseVideoTarget)({ suggestedName, ...(labels ? { labels } : {}) });
      if (chosen.kind === "cancelled") return CANCELLED;
      if (chosen.kind === "error") return this.failed({ kind: "video", name: chosen.error.name, error: { reason: "write_failed", detail: chosen.error.systemText, cause: { error: chosen.error } } });
      const { target } = chosen, { name, sink } = target;
      this.set({ saving: { film: id, done: 0, total: count } });
      const result = await writeFilm({ film, count, pictures: new FilmPictures(bridge, film), sink, signal: abort.signal, onProgress: (done, total) => this.set({ saving: { film: id, done, total } }) });
      if (result.kind === "saved") return { ok: true, name, reveal: () => target.reveal() };
      if (result.kind === "cancelled") return CANCELLED;
      return this.failed(result.kind === "lost" ? failureOf(result.problem) : { kind: "video", name, error: result.error });
    } catch (error) {
      return this.failed(internal(error));
    } finally {
      this.saving = null;
      this.set({ saving: null });
    }
  }

  cancelSave(): void {
    this.saving?.abort();
  }

  play(id: string, width?: number): FilmPlayback {
    const { bridge } = this.deps;
    const film = this.state.films.find((f) => f.id === id);
    if (!bridge || !film) return { load: () => Promise.reject(new Error("There is no such film.")), peek: () => null, close: () => undefined };
    return playbackOf(new FilmPictures(bridge, film, width), () => this.state.films.find((f) => f.id === id)?.done ?? 0);
  }

  dismissFailure(): void {
    if (this.state.failure) this.set({ failure: null });
  }

  dispose(): void {
    this.disposed = true;
    this.cancelStart();
    this.cancelSave();
    if (this.again) clearTimeout(this.again);
    for (const off of this.offs) off();
    this.listeners.clear();
  }

  // ---- a new film -----------------------------------------------------------------------------------------------------

  private async handOver(bridge: FilmBridge, taken: TakenFilm, signal: AbortSignal, begun: (id: string) => void): Promise<string> {
    const progress = (part: number): void => this.set({ preparing: { kind: taken.settings.kind, part } });
    const prepared = await prepareFilm(taken, { analysis: this.deps.analysis, ...(this.deps.surfaces ? { surfaces: this.deps.surfaces } : {}), ...(this.deps.surroundings ? { surroundings: this.deps.surroundings } : {}), signal, progress });
    const { facts, texts, scene, motionBytes } = prepared;
    const sceneBytes = scene.reduce((n, piece) => n + piece.byteLength, 0);
    // Ends the player behind the motion also when the film does not get so far.
    const motion = prepared.motion(MAX_FILM_PIECE_BYTES);
    try {
      const answer = await bridge.begin({ ...facts, name: shortened(facts.name), project: shortened(taken.project), texts: [...texts], cpu: taken.view.device === "cpu", sceneBytes, motionBytes });
      if (!answer.ok) throw new Refused(answer);
      const { id } = answer;
      begun(id);
      let position = 0, written = 0;
      const write = async (part: "scene" | "motion", bytes: Uint8Array): Promise<void> => {
        signal.throwIfAborted();
        const stored = await bridge.write({ id, part, position, bytes });
        if (!stored.ok) throw new Refused(stored);
        position += bytes.byteLength;
        written += bytes.byteLength;
        progress(0.6 + (0.4 * written) / (sceneBytes + motionBytes));
      };
      for (const file of scene) for (let from = 0; from < file.byteLength; from += MAX_FILM_PIECE_BYTES) await write("scene", file.subarray(from, from + MAX_FILM_PIECE_BYTES));
      position = 0;
      let since = performance.now();
      for (const piece of motion) {
        if (piece) await write("motion", piece);
        else if (performance.now() - since < PORTION_MS) continue;
        else await new Promise<void>(nextTurn);
        signal.throwIfAborted();
        since = performance.now();
      }
      const committed = await bridge.commit(id);
      if (!committed.ok) throw new Refused(committed);
      // Cancelled while the main process was beginning it: it runs by now.
      if (signal.aborted) {
        const deleted = await bridge.delete(id);
        if (!deleted.ok) throw new Refused(deleted);
        signal.throwIfAborted();
      }
      return id;
    } finally {
      motion.return();
      prepared.dispose();
    }
  }

  // ---- the list -------------------------------------------------------------------------------------------------------

  private async refresh(): Promise<void> {
    try {
      this.take(await this.deps.bridge!.list());
    } catch (error) {
      this.deps.log?.(`Filme nicht gelesen: ${error instanceof Error ? error.message : String(error)}`);
      this.set({ loaded: true });
    }
  }

  private take(listing: FilmListing): void {
    if (this.disposed) return;
    this.set({ loaded: true, films: listing.films.map(filmOf), broken: listing.broken, freeBytes: listing.freeBytes });
    if (this.again) clearTimeout(this.again);
    this.again = listing.films.some((f) => f.phase === "elsewhere") ? setTimeout(() => void this.refresh(), LOOK_AGAIN_MS) : null;
  }

  private async ask(call: (bridge: FilmBridge) => Promise<FilmAnswer>): Promise<FilmResult> {
    const { bridge } = this.deps;
    if (!bridge) return this.failed({ kind: "film", reason: "not_here", detail: "" });
    this.set({ failure: null });
    try {
      const answer = await call(bridge);
      if (answer.ok) return answer;
      return answer.reason === "busy" ? BUSY : this.failed(failureOf(answer.problem));
    } catch (error) {
      return this.failed(internal(error));
    }
  }

  private failed(failure: FilmFailure): { ok: false; reason: "failed"; failure: FilmFailure } {
    this.deps.log?.(`Film: ${failure.kind === "film" ? `${failure.reason} ${failure.detail}` : failure.kind === "render" ? `${failure.failure.reason} ${failure.failure.detail}` : `${failure.error.reason} ${failure.error.detail}`}`);
    this.set({ failure });
    return { ok: false, reason: "failed", failure };
  }

  private set(patch: Partial<FilmState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
}

class Refused extends Error {
  readonly busy: boolean;
  readonly problem: FilmProblem | null;
  constructor(answer: Exclude<FilmAnswer, { ok: true }>) {
    super(answer.reason);
    this.busy = answer.reason === "busy";
    this.problem = answer.reason === "failed" ? answer.problem : null;
  }
}

function filmOf({ failure, ...record }: FilmRecord): Film {
  const { secondsPerPicture: each, phase, count, done } = record;
  return {
    ...record,
    fps: FILM_FPS,
    secondsLeft: each === null || phase === "finished" || phase === "elsewhere" ? null : Math.max(0, each * (count - done - (record.part ?? 0))),
    failure: failure && failureOf(failure),
  };
}
