// What a panel for the picture of the user works with: whether there is one, its name and a small picture of it, and choosing another one. The commands
// render.loadLight and render.removeLight change the document; this only follows it, and only while someone looks: the pixels are not read before the picture is
// needed. No React: a view follows getState / subscribe.
import type { LightFileBridge } from "../files/light-file-types.ts";
import type { DialogLabels, FileError } from "../files/types.ts";
import { surroundingsOf } from "../document/surroundings.ts";
import type { DocumentStore } from "../document/store.ts";
import type { LightPictureTaken, SurroundingsPictures } from "./pictures.ts";
import { LIGHT_PICTURE_CODES, type LightPictureProblem } from "./problem.ts";

/** The picture the document has. */
export interface OwnLightPicture {
  readonly name: string;
  readonly checksum: string;
  readonly width: number;
  readonly height: number;
  /** lost: its file is not there or cannot be read, so the 3D view shows the light of the mood and no picture can be rendered. */
  readonly state: "reading" | "ready" | "lost";
  /** A PNG file as a data URL, 256 x 128 pixels at most; null while there is none. */
  readonly thumbnail: string | null;
}

/** Why the last file was not taken: the system did not hand it over, or it is no picture that gives light. */
export type OwnLightFailure = { readonly name: string } & ({ readonly kind: "file"; readonly error: FileError } | { readonly kind: "picture"; readonly problem: LightPictureProblem });

export interface OwnLightState {
  /** false: this page cannot open such a file (the browser demo). */
  readonly available: boolean;
  /** choosing: the dialog is open; reading: the file is worked through, which takes some seconds. */
  readonly loading: { readonly step: "choosing" } | { readonly step: "reading"; readonly name: string } | null;
  readonly picture: OwnLightPicture | null;
  /** Until the next file is chosen or dismissFailure(). The document is as it was. */
  readonly failure: OwnLightFailure | null;
}

/** busy: another file is being loaded. */
export type OwnLightChosen = Extract<LightPictureTaken, { ok: true }> | { ok: false; reason: "cancelled" | "busy" } | { ok: false; reason: "failed"; failure: OwnLightFailure };

export interface OwnLightDeps {
  readonly store: Pick<DocumentStore, "getSnapshot" | "subscribe">;
  readonly pictures: SurroundingsPictures;
  /** undefined: this page has no files. */
  readonly bridge: LightFileBridge | undefined;
}

export class OwnLight {
  private readonly deps: OwnLightDeps;
  private state: OwnLightState;
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  /** The project the failure belongs to. */
  private project: string;
  /** While there are listeners. */
  private following: (() => void)[] = [];
  private thumbnail: { checksum: string; url: string } | null = null;

  constructor(deps: OwnLightDeps) {
    this.deps = deps;
    this.state = { available: deps.bridge !== undefined, loading: null, picture: null, failure: null };
    const { store, pictures } = deps;
    const say = (): void => pictures.use(surroundingsOf(store.getSnapshot())?.checksum ?? null);
    say();
    this.project = store.getSnapshot().documentId;
    this.off = store.subscribe(() => {
      say();
      const { documentId } = store.getSnapshot();
      if (documentId === this.project) return;
      // What went wrong in the project before is no matter of this one.
      this.project = documentId;
      this.dismissFailure();
    });
  }

  /** OwnLightState.available, for who wants to know no more: it reads no picture. */
  get available(): boolean {
    return this.deps.bridge !== undefined;
  }

  /** The same object until something of it changes. */
  getState = (): OwnLightState => {
    if (this.following.length === 0) this.follow();
    return this.state;
  };

  subscribe = (listener: () => void): (() => void) => {
    const { store, pictures } = this.deps;
    this.listeners.add(listener);
    if (this.following.length === 0) {
      this.following = [store.subscribe(() => this.follow()), pictures.onReady(() => this.follow())];
      this.follow();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) for (const off of this.following.splice(0)) off();
    };
  };

  dispose(): void {
    this.off();
    for (const off of this.following.splice(0)) off();
    this.listeners.clear();
  }

  dismissFailure(): void {
    if (this.state.failure) this.set({ failure: null });
  }

  /** Says why a file that was read is not taken all the same (the project would be too large with it). */
  refuse(failure: OwnLightFailure): void {
    this.set({ failure });
  }

  /** Lets the user choose a file and reads it. The document does not change; `release` has to be called when it has the picture. `fallback`: the name of a picture whose file has none. */
  async choose(labels: DialogLabels, fallback: string): Promise<OwnLightChosen> {
    const { bridge, pictures } = this.deps;
    if (!bridge) throw new Error("This page cannot open files.");
    if (this.state.loading) return { ok: false, reason: "busy" };
    this.set({ loading: { step: "choosing" }, failure: null });
    const { project } = this;
    const failed = (failure: OwnLightFailure): OwnLightChosen => {
      if (project === this.project) this.set({ failure });
      return { ok: false, reason: "failed", failure };
    };
    try {
      const opened = await bridge.open({ labels });
      if (opened.kind === "cancelled") return { ok: false, reason: "cancelled" };
      if (opened.kind === "error") return failed({ kind: "file", name: opened.error.path ?? "", error: opened.error });
      if (opened.kind === "other") return failed({ kind: "picture", name: opened.displayName, problem: { code: LIGHT_PICTURE_CODES.notAPicture } });
      const { displayName: name, bytes } = opened;
      this.set({ loading: { step: "reading", name } });
      const taken = await pictures.take(bytes, name, fallback);
      return taken.ok ? taken : failed({ kind: "picture", name, problem: taken.problem });
    } finally {
      this.set({ loading: null });
    }
  }

  private follow(): void {
    const { store, pictures } = this.deps;
    const now = surroundingsOf(store.getSnapshot()), before = this.state.picture;
    if (!now) {
      if (!before) return;
      this.thumbnail = null;
      return this.set({ picture: null });
    }
    const look = pictures.get(now.checksum);
    if (look.state === "ready" && this.thumbnail?.checksum !== now.checksum) this.thumbnail = { checksum: now.checksum, url: pngUrl(look.pixels.thumbnail) };
    const thumbnail = this.thumbnail?.checksum === now.checksum ? this.thumbnail.url : null;
    if (before && before.name === now.name && before.checksum === now.checksum && before.state === look.state && before.thumbnail === thumbnail) return;
    this.set({ picture: { name: now.name, checksum: now.checksum, width: now.width, height: now.height, state: look.state, thumbnail } });
  }

  private set(patch: Partial<OwnLightState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}

function pngUrl(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/png;base64,${btoa(text)}`;
}
