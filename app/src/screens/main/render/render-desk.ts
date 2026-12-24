// What the render workspace shows, outside React and outside the document: the picture on the screen, a light that is just being dragged, the open menu, and what was
// measured since the program started. It follows the session that makes the pictures: a new picture comes to the front by itself, a finished one stays there.
import type { RenderSetup } from "../../../document/types.ts";
import { QUALITY, type RenderQuality, type RenderSizeName } from "../../../render/output.ts";
import type { ProjectPictures } from "../../../render/pictures.ts";
import type { RenderSession } from "../../../render/session.ts";
import { RestTime } from "./rest-time.ts";
import type { RenderMenu } from "./tool-wiring.ts";

/** What lies over the model; null: nothing, the model is there. */
export type Shown = { readonly kind: "job" } | { readonly kind: "failure" } | { readonly kind: "picture"; readonly checksum: string } | null;

export interface RenderDeskState {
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

export type RenderNote = "ready" | "failed" | "cancelled" | "cancelledEmpty";

export interface RenderDeskDeps {
  session: Pick<RenderSession, "getState" | "subscribe">;
  pictures: Pick<ProjectPictures, "byChecksum" | "subscribe">;
  now?: () => number;
}

const START: RenderDeskState = { shown: null, draft: null, menu: null, finer: false, endsAt: null, stoppedAt: new Map(), took: new Map(), unsaved: new Set() };

export class RenderDesk {
  private state = START;
  private readonly listeners = new Set<() => void>();
  private readonly deps: RenderDeskDeps;
  private seen: ReturnType<RenderSession["getState"]>;
  private part = 0;
  /** When the picture began to get clearer, and what follows from its course since. */
  private course: { began: number; rest: RestTime } | null = null;
  private onEnd: ((note: RenderNote) => void) | null = null;

  constructor(deps: RenderDeskDeps) {
    this.deps = deps;
    this.seen = deps.session.getState();
  }

  /** Follows the session until the returned function is called. */
  connect(): () => void {
    const offs = [this.deps.session.subscribe(() => this.follow()), this.deps.pictures.subscribe(() => this.checkShown())];
    this.follow();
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
    this.set({ shown });
  }

  setMenu(menu: RenderDeskState["menu"]): void {
    if (menu !== this.state.menu) this.set({ menu });
  }

  toggleMenu(menu: RenderMenu | "quality"): void {
    this.set({ menu: this.state.menu === menu ? null : menu });
  }

  setFiner(finer: boolean): void {
    this.set({ finer });
  }

  /** A value that is just being dragged: the model shows it, nothing is stored. A picture on the screen gives way to the model. */
  preview(draft: Readonly<RenderSetup> | null): void {
    this.set({ draft, ...(draft ? { shown: null } : {}) });
  }

  /** The project was saved: every picture is in the file. */
  saved(): void {
    if (this.state.unsaved.size > 0) this.set({ unsaved: new Set() });
  }

  /** The workspace was left: menus and drags end, the picture that was looked at is there again on return. */
  leave(): void {
    this.set({ menu: null, draft: null });
  }

  /** Another project. */
  reset(): void {
    this.set({ ...START, finer: this.state.finer, took: this.state.took });
  }

  private follow(): void {
    const { session, now = () => performance.now() } = this.deps;
    const next = session.getState();
    const before = this.seen;
    this.seen = next;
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

  private checkShown(): void {
    const { shown } = this.state;
    if (shown?.kind === "picture" && !this.deps.pictures.byChecksum(shown.checksum)) this.set({ shown: null });
  }

  private set(patch: Partial<RenderDeskState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }
}
