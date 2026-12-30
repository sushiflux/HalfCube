// Surfaces from the net as the window works with them: what was searched for and found, how far a download is, and putting a find on a part. It lives as long as the
// model, so what was found is still there when the panel is opened again. Nothing is asked for before search() is called.
import type { CommandResult } from "../commands/registry.ts";
import type { DocumentStore } from "../document/store.ts";
import { TEXTURE_ROLES, type TextureRole } from "../document/surface.ts";
import { shortened } from "../document/text.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { AppearanceTarget } from "../materials/assign-appearance.ts";
import { ownAppearancesOf } from "../materials/own-look.ts";
import { targetParams } from "../materials/surface-editor.ts";
import type { PictureTaken, SurfacePictures } from "../materials/surface-pictures.ts";
import { netOriginOf, originOfFind } from "./origin.ts";
import { MAX_NET_QUERY, NET_SURFACE_CODES, type NetFound, type NetSearchRequest, type NetSurfaceError, type NetSurfaceGroup, type NetSurfacesBridge } from "./types.ts";

/** A find as a tile shows it. `ball`: address of the picture for an <img>, or null. */
export type NetFind = Readonly<Omit<NetFound, "ball"> & { ball: string | null }>;

export interface NetAsked {
  readonly query: string;
  readonly group: NetSurfaceGroup | null;
}

export type NetSearchState =
  /** Nothing was searched for yet: nothing was asked for in the net either. */
  | { readonly kind: "idle" }
  /** `part`: 0 to 1. */
  | { readonly kind: "searching"; readonly asked: NetAsked; readonly part: number }
  /** An empty list: nothing found. `more`: "none", "there" (call more()), "searching", or why the last more() failed. */
  | { readonly kind: "found"; readonly asked: NetAsked; readonly finds: readonly NetFind[]; readonly more: "none" | "there" | "searching" | NetSurfaceError }
  | { readonly kind: "failed"; readonly asked: NetAsked; readonly error: NetSurfaceError };

export interface NetSurfacesState {
  readonly search: NetSearchState;
  /** The find that is being downloaded, and how much of it is there. */
  readonly loading: { readonly id: string; readonly bytes: number; readonly total: number } | null;
}

/** What became of a click on a find. Everything but "done" with result.ok leaves the part as it was. */
export type NetPut =
  | { readonly kind: "done"; readonly result: CommandResult }
  /** A picture cannot be used, or a limit of the project is reached (text: surfacePictureText). */
  | { readonly kind: "refused"; readonly refused: Extract<PictureTaken, { ok: false }> }
  | { readonly kind: "failed"; readonly error: NetSurfaceError }
  | { readonly kind: "cancelled" };

export interface NetSurfacesOptions {
  /** Undefined: a page without the main process (the browser demo). */
  bridge: NetSurfacesBridge | undefined;
  store: DocumentStore;
  pictures: Pick<SurfacePictures, "take" | "averageIn">;
  run: (id: string, params: object) => Promise<CommandResult>;
  /** The address of a picture, and letting go of it. */
  urls?: { make: (bytes: Uint8Array<ArrayBuffer>) => string; drop: (url: string) => void };
}

const blobUrls: NonNullable<NetSurfacesOptions["urls"]> = {
  make: (bytes) => URL.createObjectURL(new Blob([bytes], { type: "image/webp" })),
  drop: (url) => URL.revokeObjectURL(url),
};
const internal = (error: unknown): NetSurfaceError => ({ code: NET_SURFACE_CODES.internal, systemText: error instanceof Error ? error.message : String(error) });

type Checksums = { [K in TextureRole]?: string };
/** What was downloaded since the program started: the pictures of each find by its id. The panel and the window of the appearance work with the same pictures, so both know it. */
const DOWNLOADED = new WeakMap<object, Map<string, Checksums>>();

export class NetSurfaces {
  /** False where there is no net to search in: the switch is not shown. */
  readonly available: boolean;
  private readonly options: NetSurfacesOptions;
  private readonly urls: NonNullable<NetSurfacesOptions["urls"]>;
  private state: NetSurfacesState = { search: { kind: "idle" }, loading: null };
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  /** Counts searches and downloads: an answer to an older one changes nothing. */
  private searches = 0;
  private loads = 0;
  private readonly downloaded: Map<string, Checksums>;
  private next: number | null = null;
  /** What is being stored in the document: one after the other, so that the last click counts. */
  private storing: Promise<unknown> = Promise.resolve();

  constructor(options: NetSurfacesOptions) {
    this.options = options;
    this.urls = options.urls ?? blobUrls;
    this.available = options.bridge !== undefined;
    this.downloaded = DOWNLOADED.get(options.pictures) ?? new Map<string, Checksums>();
    DOWNLOADED.set(options.pictures, this.downloaded);
    this.off =
      options.bridge?.onProgress(({ of, done, total }) => {
        const { search, loading } = this.state;
        if (of === "load" && loading) this.set({ loading: { ...loading, bytes: Math.min(done, loading.total) } });
        else if (of === "search" && search.kind === "searching") this.set({ search: { ...search, part: total > 0 ? Math.max(search.part, Math.min(1, done / total)) : 0 } });
      }) ?? (() => undefined);
  }

  /** The same object until something changes. */
  getState = (): NetSurfacesState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Searches in the net. Only ever because the user asked for it: this is the moment the service sees the user's IP address. */
  async search(query: string, group: NetSurfaceGroup | null = null): Promise<void> {
    const asked: NetAsked = { query: shortened(query.trim(), MAX_NET_QUERY), group };
    this.dropFinds();
    this.next = null;
    this.set({ search: { kind: "searching", asked, part: 0 } });
    const turn = ++this.searches, answer = await this.ask({ ...asked, from: 0 });
    if (turn !== this.searches) return;
    if (answer.kind === "cancelled") this.set({ search: { kind: "idle" } });
    else if (answer.kind === "failed") this.set({ search: { kind: "failed", asked, error: answer.error } });
    else {
      this.next = answer.next;
      this.set({ search: { kind: "found", asked, finds: answer.finds.map(this.shown), more: answer.next === null ? "none" : "there" } });
    }
  }

  /** The following finds, added at the end. Does nothing when there are none or they are on their way. */
  async more(): Promise<void> {
    const { search } = this.state;
    if (search.kind !== "found" || search.more === "searching" || this.next === null) return;
    this.set({ search: { ...search, more: "searching" } });
    const turn = ++this.searches, answer = await this.ask({ ...search.asked, from: this.next });
    if (turn !== this.searches) return;
    if (answer.kind === "cancelled") this.set({ search: { ...search, more: "there" } });
    else if (answer.kind === "failed") this.set({ search: { ...search, more: answer.error } });
    else {
      this.next = answer.next;
      this.set({ search: { ...search, finds: [...search.finds, ...answer.finds.map(this.shown)], more: answer.next === null ? "none" : "there" } });
    }
  }

  cancelSearch(): void {
    this.cancel("search");
  }

  /** Stops the download, also when everything is here and the pictures are being unpacked: put() answers "cancelled" and the part stays as it is. */
  cancelLoad(): void {
    this.loads++;
    this.cancel("load");
    if (this.state.loading) this.set({ loading: null });
  }

  /**
   * The surface of the document that is this find; null when it is not in the project. Where a surface came from is only a note in the project file, and one of a
   * stranger can give any picture the name of a find. So it counts only with the very pictures that were downloaded since the program started; otherwise a click
   * downloads the find.
   */
  inProject(doc: HalfCubeDocument, id: string): string | null {
    const pictures = this.downloaded.get(id);
    if (pictures === undefined) return null;
    return ownAppearancesOf(doc).find((a) => netOriginOf(a)?.id === id && TEXTURE_ROLES.every((role) => a.texture?.[role]?.checksum === pictures[role]))?.id ?? null;
  }

  /**
   * Downloads a find and puts it on the target, as one undo step. One of this session that is in the project already is taken from there, without the net. A second call while one
   * downloads takes its place: the first answers "cancelled".
   */
  async put(target: AppearanceTarget, find: NetFind): Promise<NetPut> {
    const { bridge, store, pictures, run } = this.options, { documentId } = store.getSnapshot();
    if (this.state.loading) this.cancelLoad();
    const turn = ++this.loads;
    // Stopped, another find was clicked, or another project is open by now.
    const stale = (): boolean => turn !== this.loads || store.getSnapshot().documentId !== documentId;
    const stored = (params: object): Promise<NetPut> => {
      const work = this.storing.then(async (): Promise<NetPut> => {
        if (stale()) return { kind: "cancelled" };
        const result = await run("body.setSurface", { ...targetParams(target), ...params });
        // A command that found another project in the end has nothing to say to its user.
        return !result.ok && store.getSnapshot().documentId !== documentId ? { kind: "cancelled" } : { kind: "done", result };
      });
      this.storing = work.catch(() => undefined);
      return work;
    };
    const known = this.inProject(store.getSnapshot(), find.id);
    if (known !== null) return stored({ appearance: known });
    if (!bridge) return { kind: "failed", error: internal("This page has no access to the net.") };
    this.set({ loading: { id: find.id, bytes: 0, total: find.bytes } });
    const releases: (() => void)[] = [];
    try {
      const answer = await bridge.load(find.id);
      if (stale()) return { kind: "cancelled" };
      if (answer.kind !== "loaded") return answer;
      const taken: Checksums = {};
      for (const role of TEXTURE_ROLES) {
        // oxlint-disable-next-line no-await-in-loop -- one after the other: each is unpacked
        const picture = await pictures.take(answer[role]);
        if (picture.ok) releases.push(picture.release);
        if (stale()) return { kind: "cancelled" };
        if (!picture.ok) return { kind: "refused", refused: picture };
        taken[role] = picture.picture.checksum;
      }
      this.downloaded.set(find.id, taken);
      // One value for the whole surface: how much of it is metal. The picture it comes from is not kept.
      const metal = answer.metal ? await pictures.averageIn(answer.metal.file, answer.metal.packed ? "blue" : "grey") : null;
      if (stale()) return { kind: "cancelled" };
      if (metal?.ok === false) return { kind: "refused", refused: metal };
      return await stored({ ...taken, name: find.name, size: find.width, metalness: metal?.value ?? 0, origin: originOfFind(find) });
    } catch (error) {
      return stale() ? { kind: "cancelled" } : { kind: "failed", error: internal(error) };
    } finally {
      for (const release of releases) release();
      if (turn === this.loads) this.set({ loading: null });
    }
  }

  dispose(): void {
    this.searches++;
    this.loads++;
    if (this.state.search.kind === "searching") this.cancelSearch();
    if (this.state.loading) this.cancelLoad();
    this.off();
    this.dropFinds();
    this.listeners.clear();
  }

  private async ask(request: NetSearchRequest): ReturnType<NetSurfacesBridge["search"]> {
    const { bridge } = this.options;
    if (!bridge) return { kind: "failed", error: internal("This page has no access to the net.") };
    try {
      return await bridge.search(request);
    } catch (error) {
      return { kind: "failed", error: internal(error) };
    }
  }

  private cancel(what: "search" | "load"): void {
    this.options.bridge?.cancel(what).catch(() => undefined);
  }

  private shown = (found: NetFound): NetFind => ({ ...found, ball: found.ball && this.urls.make(found.ball) });

  private dropFinds(): void {
    const { search } = this.state;
    if (search.kind === "found") for (const { ball } of search.finds) if (ball !== null) this.urls.drop(ball);
  }

  private set(patch: Partial<NetSurfacesState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
