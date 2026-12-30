// A film store without a main process, for tests and views of the interface: it behaves as FilmStore promises (app/src/film/types.ts) and calculates a picture whenever
// calculate() is called. Every state can be put there directly with `put` and `set`.
import type { FilmFailure } from "../../../app/src/film/failure.ts";
import { planOf } from "../../../app/src/film/plan.ts";
import { changeFilmSettings, DEFAULT_FILM_SETTINGS, FILM_FPS, FILM_PIXELS, type FilmSettings } from "../../../app/src/film/settings.ts";
import type { Film, FilmPlan, FilmPlayback, FilmResult, FilmSaveOptions, FilmSaveResult, FilmStartResult, FilmState, FilmStore, FilmView } from "../../../app/src/film/types.ts";
import { PictureTimes } from "../../../app/src/render/times.ts";

const OK: FilmResult = { ok: true };
const BYTES = 1_500_000;

export class FakeFilmStore implements FilmStore {
  readonly times = new PictureTimes();
  /** Drawn for every picture of a film; without it playing rejects. */
  picture: ((film: string, index: number) => Promise<ImageBitmap>) | null = null;
  /** What the next start, resume, save or trial answers instead of doing it. */
  refuse: Exclude<FilmResult, { ok: true }> | null = null;
  secondsPerPicture = 50;
  animationEndMs = 5000;
  private state: FilmState;
  private readonly listeners = new Set<() => void>();
  private ids = 0;

  constructor(state: Partial<FilmState> = {}) {
    this.state = { available: true, loaded: true, settings: DEFAULT_FILM_SETTINGS, preparing: null, films: [], broken: [], freeBytes: 200e9, saving: null, failure: null, ...state };
  }

  getState = (): FilmState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  set(patch: Partial<FilmState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }

  /** Puts a film there, or changes the one with this id. */
  put(film: Partial<Film>): Film {
    const id = film.id ?? (++this.ids).toString(16).padStart(32, "0");
    const old = this.state.films.find((f) => f.id === id);
    const { width, height } = FILM_PIXELS[film.size ?? old?.size ?? "fullHd"];
    const next: Film = {
      id, kind: "turntable", name: "", project: "", quality: "standard", size: "fullHd", width, height, fps: FILM_FPS, count: 240, done: 0, createdAt: "2026-01-01T10:00:00.000Z",
      bytes: 0, phase: "paused", part: null, secondsPerPicture: null, secondsLeft: null, rest: "possible", failure: null, ...old, ...film,
    };
    this.set({ films: old ? this.state.films.map((f) => (f.id === id ? next : f)) : [next, ...this.state.films] });
    return next;
  }

  /** The running film gets that many finished pictures; the last one finishes it. */
  calculate(pictures = 1): void {
    const film = this.state.films.find((f) => f.phase === "running");
    if (!film) return;
    const done = Math.min(film.count, film.done + pictures), finished = done === film.count;
    this.put({
      id: film.id, done, bytes: done * BYTES, phase: finished ? "finished" : "running", part: finished ? null : 0,
      secondsPerPicture: this.secondsPerPicture, secondsLeft: finished ? null : (film.count - done) * this.secondsPerPicture,
    });
  }

  /** The running film pauses by itself. */
  fail(failure: FilmFailure): void {
    const film = this.state.films.find((f) => f.phase === "running");
    if (film) this.put({ id: film.id, phase: "paused", part: null, secondsLeft: null, failure });
  }

  choose(patch: Partial<FilmSettings>): void {
    this.set({ settings: changeFilmSettings(this.state.settings, patch) });
  }

  plan = (settings = this.state.settings, animationEndMs = this.animationEndMs): FilmPlan => planOf(settings, animationEndMs, this.state.films, this.times, this.state.freeBytes);

  async trial(_view: FilmView): Promise<FilmResult> {
    const refused = this.refused();
    if (refused) return refused;
    const { quality, size } = this.state.settings;
    this.times.add(quality, FILM_PIXELS[size], this.secondsPerPicture);
    this.set({});
    return OK;
  }

  async start(_view: FilmView): Promise<FilmStartResult> {
    const refused = this.refused();
    if (refused) return refused;
    const { kind, quality, size } = this.state.settings;
    return { ok: true, film: this.put({ kind, quality, size, name: kind === "animation" ? "Animation 1" : "", count: this.plan().count, phase: "running", part: 0 }).id };
  }

  cancelStart(): void {
    this.set({ preparing: null });
  }

  async pause(film: string): Promise<FilmResult> {
    this.put({ id: film, phase: "paused", part: null, secondsLeft: null });
    return OK;
  }

  async resume(film: string): Promise<FilmResult> {
    const refused = this.refused();
    if (refused) return refused;
    this.put({ id: film, phase: "running", part: 0, failure: null });
    return OK;
  }

  async delete(film: string): Promise<FilmResult> {
    this.set({ films: this.state.films.filter((f) => f.id !== film), broken: this.state.broken.filter((f) => f.id !== film) });
    return OK;
  }

  async saveVideo(_film: string, options: FilmSaveOptions): Promise<FilmSaveResult> {
    return this.refused() ?? { ok: true, name: `${options.suggestedName}.mp4`, reveal: async () => ({ ok: true }) };
  }

  cancelSave(): void {
    this.set({ saving: null });
  }

  play(film: string): FilmPlayback {
    const there = new Map<number, ImageBitmap>();
    const load = async (index: number): Promise<ImageBitmap> => {
      if (!this.picture) throw new Error("The fake film has no pictures.");
      const bitmap = await this.picture(film, index);
      there.set(index, bitmap);
      return bitmap;
    };
    return { load, peek: (index) => there.get(index) ?? null, close: () => there.clear() };
  }

  dismissFailure(): void {
    this.set({ failure: null });
  }

  dispose(): void {
    this.listeners.clear();
  }

  private refused(): Exclude<FilmResult, { ok: true }> | null {
    const { refuse } = this;
    this.refuse = null;
    if (refuse?.reason === "failed") this.set({ failure: refuse.failure });
    if (refuse) return refuse;
    return this.state.films.some((f) => f.phase === "running") ? { ok: false, reason: "busy" } : null;
  }
}
