// What the render workspace shows, outside React and outside the document: the picture on the screen, a light that is just being dragged, the open menu, and what was
// measured since the program started. It follows the session that makes the pictures: a new picture comes to the front by itself, a finished one stays there.
import type { RenderSetup } from "../../../document/types.ts";
import type { FilmState, FilmStore } from "../../../film/types.ts";
import type { Making } from "../film/film-model.ts";
import { QUALITY, type RenderQuality, type RenderSizeName } from "../../../render/output.ts";
import type { ProjectPictures } from "../../../render/pictures.ts";
import type { RenderSession } from "../../../render/session.ts";
import type { SurfaceFailure } from "../surfaces/surface-failure.ts";
import { LightDesk } from "./lights/light-desk.ts";
import { RestTime } from "./rest-time.ts";
import type { RenderMenu } from "./tool-wiring.ts";

/** What lies over the model; null: nothing, the model is there. A film without an id is the one that is being prepared. */
export type Shown = { readonly kind: "film"; readonly id: string | null } | { readonly kind: "job" } | { readonly kind: "failure" } | { readonly kind: "picture"; readonly checksum: string } | null;

/** The tabs beside the model. */
export type RenderPanelTab = "light" | "surfaces" | "film";

export interface RenderDeskState {
  readonly panel: RenderPanelTab;
  /** What the button makes: a picture, a turntable or a video. */
  readonly make: Making;
  /** The turn or the animation is shown in the 3D view, without calculating anything. */
  readonly preview: boolean;
  /** Films that were there, paused, when the program started. */
  readonly reopened: ReadonlySet<string>;
  /** Why the last surface was not taken; null: nothing to say. */
  readonly surfaceFailure: SurfaceFailure | null;
  readonly shown: Shown;
  /** The setup while a slider is dragged; null: the one of the document. */
  readonly draft: Readonly<RenderSetup> | null;
  readonly menu: RenderMenu | "quality" | null;
  /** The sliders of the light are unfolded. */
  readonly finer: boolean;
  /** When the picture that is being made will be done (performance.now()); null as long as that would be a guess. */
  readonly endsAt: number | null;
  /** How far a cancelled picture got (percent), as long as the program runs. */
  readonly stoppedAt: ReadonlyMap<string, number>;
  /** How long the last picture of a quality and size took (ms). */
  readonly took: ReadonlyMap<string, number>;
  /** Pictures that are in no saved file yet. */
  readonly unsaved: ReadonlySet<string>;
}

export const tookKey = (quality: RenderQuality, size: RenderSizeName): string => `${quality}/${size}`;

export type RenderNote = "ready" | "failed" | "cancelled" | "cancelledEmpty" | "filmReady" | "filmPaused";

export interface RenderDeskDeps {
  session: Pick<RenderSession, "getState" | "subscribe">;
  pictures: Pick<ProjectPictures, "byChecksum" | "subscribe">;
  films?: Pick<FilmStore, "getState" | "subscribe">;
  now?: () => number;
}

const START: RenderDeskState = { panel: "light", make: "picture", preview: false, reopened: new Set(), surfaceFailure: null, shown: null, draft: null, menu: null, finer: false, endsAt: null, stoppedAt: new Map(), took: new Map(), unsaved: new Set() };

export class RenderDesk {
  /** The list of lights and their handles on the model. */
  readonly lights = new LightDesk();
  private state = START;
  private readonly listeners = new Set<() => void>();
  private readonly deps: RenderDeskDeps;
  private seen: ReturnType<RenderSession["getState"]>;
  private part = 0;
  /** The bodies a surface is being downloaded for; empty: none. */
  private loadingFor: readonly string[] = [];
  private turn: Promise<void> = Promise.resolve();
  /** Counts the projects: what was chosen in one is not done in the next. */
  private project = 0;
  /** When the picture began to get clearer, and what follows from its course since. */
  private course: { began: number; rest: RestTime } | null = null;
  private onEnd: ((note: RenderNote) => void) | null = null;
  private seenFilms: FilmState | null = null;

  /** Which bodies the download is for. Not part of the state: nothing is drawn from it. */
  waitFor = (bodies: readonly string[]): void => void (this.loadingFor = bodies);
  waitsFor = (bodies: readonly string[]): boolean => this.loadingFor.some((id) => bodies.includes(id));

  constructor(deps: RenderDeskDeps, panel: RenderPanelTab = "light", make: Making = "picture") {
    this.deps = deps;
    this.state = { ...START, panel: panel === "film" && make === "picture" ? "light" : panel, make };
    this.seen = deps.session.getState();
    this.followFilms();
  }

  /** Follows the session until the returned function is called. */
  connect(): () => void {
    const offs = [this.deps.session.subscribe(() => this.follow()), this.deps.pictures.subscribe(() => this.checkShown())];
    if (this.deps.films) offs.push(this.deps.films.subscribe(() => this.followFilms()));
    this.follow();
    this.followFilms();
    return () => offs.forEach((off) => off());
  }

  /** Told when a picture ended; the window says it in the status bar. One listener. */
  listenEnd(listener: (note: RenderNote) => void): () => void {
    this.onEnd = listener;
    return () => {
      if (this.onEnd === listener) this.onEnd = null;
    };
  }

  getState = (): RenderDeskState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  show(shown: Shown): void {
    if (shown) this.lights.endPlacing();
    else if (this.state.shown === null) return;
    this.set({ shown, ...(shown ? { preview: false } : {}) });
  }

  /** A film has its own tab beside the model, which comes to the front with it. */
  setMake(make: Making): void {
    if (make === this.state.make) return;
    const panel: RenderPanelTab = make !== "picture" ? "film" : this.state.panel === "film" ? "light" : this.state.panel;
    this.set({ make, panel, preview: false, shown: null, menu: this.state.menu === "format" ? null : this.state.menu });
  }

  setPreview(preview: boolean): void {
    if (preview !== this.state.preview) this.set({ preview, ...(preview ? { shown: null, menu: null } : {}) });
  }

  setMenu(menu: RenderDeskState["menu"]): void {
    if (menu !== this.state.menu) this.set({ menu });
  }

  toggleMenu(menu: RenderMenu | "quality"): void {
    this.set({ menu: this.state.menu === menu ? null : menu });
  }

  setPanel(panel: RenderPanelTab): void {
    if (panel === this.state.panel) return;
    this.lights.leave();
    this.set({ panel, preview: false });
  }

  setSurfaceFailure(surfaceFailure: SurfaceFailure | null): void {
    if (surfaceFailure !== this.state.surfaceFailure) this.set({ surfaceFailure });
  }

  /** Choices of surfaces are stored in the order they were made, though the pictures of one take longer to load than those of the next. */
  inTurn(work: () => Promise<void>): void {
    const { project } = this, unlessLeft = async (): Promise<void> => (project === this.project ? work() : undefined);
    this.turn = this.turn.then(unlessLeft, unlessLeft);
  }

  setFiner(finer: boolean): void {
    this.set({ finer });
  }

  /** A value that is just being dragged: the model shows it, nothing is stored. A picture on the screen gives way to the model. */
  preview(draft: Readonly<RenderSetup> | null): void {
    this.set({ draft, ...(draft ? { shown: null, preview: false } : {}) });
  }

  /** The project was saved: every picture is in the file. */
  saved(): void {
    if (this.state.unsaved.size > 0) this.set({ unsaved: new Set() });
  }

  /** The workspace was left: menus and drags end, the picture that was looked at is there again on return. */
  leave(): void {
    this.lights.leave();
    this.set({ menu: null, draft: null, surfaceFailure: null, preview: false });
  }

  /** Another project: choices that wait for their turn are dropped, and those made there do not wait for one that is still loading. */
  reset(): void {
    this.lights.reset();
    this.project++;
    this.turn = Promise.resolve();
    this.loadingFor = [];
    const { panel, make, finer, took, reopened } = this.state;
    // Films belong to the PC: what is known of them stays.
    this.set({ ...START, panel, make, finer, took, reopened });
  }

  private follow(): void {
    const { session, now = () => performance.now() } = this.deps;
    const next = session.getState();
    const before = this.seen;
    this.seen = next;
    // A trial picture only measures the time: it is no picture of the project and is not shown.
    if (next.job?.trial) return;
    if (before.job?.trial && !next.job) return;
    if (next.job && next.job.id !== before.job?.id) {
      this.part = 0;
      this.set({ shown: { kind: "job" }, endsAt: null, menu: null });
    }
    if (next.job && next.phase === "rendering") {
      this.part = next.job.part;
      if (before.phase !== "rendering" || !this.course) this.course = { began: now(), rest: new RestTime({ ...next.job.size, denoise: QUALITY[next.job.quality].denoise }) };
      const at = now() - this.course.began;
      const rest = this.course.rest.add(at, this.part);
      const endsAt = rest === null ? null : this.course.began + at + rest;
      if (endsAt !== this.state.endsAt) this.set({ endsAt });
    }
    if (before.job && !next.job) this.ended(before.job.quality, before.job.sizeName, now() - before.job.startedAt, next.last);
    if (next.failure !== before.failure) {
      // It belongs to what the user just asked for, whatever was on the screen.
      if (next.failure) this.set({ shown: { kind: "failure" } });
      else if (this.state.shown?.kind === "failure") this.set({ shown: null });
      if (next.failure) this.onEnd?.("failed");
    }
  }

  private ended(quality: RenderQuality, size: RenderSizeName, ms: number, last: ReturnType<RenderSession["getState"]>["last"]): void {
    const { state } = this;
    const watching = state.shown?.kind === "job";
    const checksum = last?.checksum ?? null;
    if (checksum === null) {
      this.set({ endsAt: null, ...(watching ? { shown: null } : {}) });
      if (last?.kind === "cancelled") this.onEnd?.("cancelledEmpty");
      return;
    }
    const cancelled = last?.kind === "cancelled";
    this.set({
      endsAt: null,
      unsaved: new Set([...state.unsaved, checksum]),
      ...(watching ? { shown: { kind: "picture", checksum } } : {}),
      ...(cancelled ? { stoppedAt: new Map([...state.stoppedAt, [checksum, Math.floor(this.part * 100)]]) } : { took: new Map([...state.took, [tookKey(quality, size), ms]]) }),
    });
    this.onEnd?.(cancelled ? "cancelled" : "ready");
  }

  private followFilms(): void {
    const next = this.deps.films?.getState();
    if (!next) return;
    const before = this.seenFilms;
    if (next === before) return;
    this.seenFilms = next;
    if (next.loaded && !before?.loaded) {
      const paused = next.films.filter((f) => f.phase === "paused").map((f) => f.id);
      if (paused.length > 0) this.set({ reopened: new Set(paused) });
    }
    if (!before?.loaded) return;
    if (next.preparing && !before.preparing) this.set({ shown: { kind: "film", id: null }, menu: null, preview: false });
    for (const film of next.films) {
      const was = before.films.find((f) => f.id === film.id);
      // The film that was just started comes to the front.
      if (!was && film.phase === "running") this.set({ shown: { kind: "film", id: film.id }, preview: false });
      if (was?.phase === "running" && film.phase === "finished") this.onEnd?.("filmReady");
      if (was?.phase === "running" && film.phase === "paused" && film.failure) this.onEnd?.("filmPaused");
    }
    const now = this.state.shown;
    if (now?.kind !== "film") return;
    const gone = now.id === null ? !next.preparing : !next.films.some((f) => f.id === now.id) && !next.broken.some((f) => f.id === now.id);
    if (gone) this.set({ shown: null });
  }

  private checkShown(): void {
    const { shown } = this.state;
    if (shown?.kind === "picture" && !this.deps.pictures.byChecksum(shown.checksum)) this.set({ shown: null });
  }

  private set(patch: Partial<RenderDeskState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
}
