// Surfaces from the net, in the main process: searches in the list of the service Poly Haven and downloads the pictures of a find. Nothing is asked for before
// the first search. The list, and what the finds of this session are made of, is kept in memory only. The page names words or the id of a find, never an address.
import { createHash } from "node:crypto";
import {
  NET_SURFACE_CODES,
  type NetFound,
  type NetLoadResult,
  type NetProgress,
  type NetSearchRequest,
  type NetSearchResult,
  type NetSurfaceError,
} from "../../../app/src/net-surfaces/types.ts";
import type { FetchPort } from "../report/relay-client.ts";
import { download, downloadJson, errorOf, NetFailure, pooled } from "./download.ts";
import { groupOf, indexOf, searchIn, type SurfaceIndex } from "./search.ts";
import { AnswerChanged, filesUrl, isBallPicture, LIST_URL, MAX_MAP_BYTES, type ListedSurface, type MapFile, type MapFiles, parseFiles, parseList } from "./service-answers.ts";

/** So many finds one answer brings. */
export const FINDS_PER_ANSWER = 24;
/** So many entries of the list are looked at for one answer at most; those without all three pictures are left out. */
const MAX_LOOKED_AT = 72;
/** So many requests run at the same time. */
export const AT_ONCE = 6;
const MAX_LIST_BYTES = 16 * 1024 * 1024;
const MAX_FILES_BYTES = 1024 * 1024;
const MAX_BALL_BYTES = 200 * 1024;
/** A list older than this is fetched again with the next new search: as long as the service itself lets its answers be kept. */
const LIST_AGE_MS = 12 * 60 * 60_000;

/**
 * After so many requests within a minute no new search or download begins until some of them are older; what runs is finished. A page of finds takes about 50 requests,
 * so this is one every 5 seconds, without a break.
 */
export const MAX_REQUESTS_A_MINUTE = 600;
const MINUTE_MS = 60_000;
/** The longest a whole search and a whole download may take, however many requests they are made of. */
const LONGEST_MS = { search: 3 * MINUTE_MS, load: 10 * MINUTE_MS } as const;

export interface NetSurfacesServiceOptions {
  fetch: FetchPort;
  onProgress: (progress: NetProgress) => void;
  log: (line: string) => void;
  now?: () => number;
  stallMs?: number;
  longestMs?: Record<NetProgress["of"], number>;
}

type Run = { readonly control: AbortController };

export class NetSurfacesService {
  private readonly options: NetSurfacesServiceOptions;
  private readonly now: () => number;
  private list: { index: SurfaceIndex; at: number } | null = null;
  /** What the service said about the files of an entry; null: it does not have the three pictures every surface needs. */
  private readonly files = new Map<string, MapFiles | null>();
  /** What was handed to the page, by id: only this can be downloaded. */
  private readonly found = new Map<string, ListedSurface>();
  /** When the requests of the last minute began. */
  private asked: number[] = [];
  private readonly running: { search: Run | null; load: Run | null } = { search: null, load: null };

  constructor(options: NetSurfacesServiceOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  search(request: NetSearchRequest): Promise<NetSearchResult> {
    return this.run<NetSearchResult>("search", (signal, progress) => this.find(request, signal, progress));
  }

  load(id: string): Promise<NetLoadResult> {
    return this.run<NetLoadResult>("load", (signal, progress) => this.fetchMaps(id, signal, progress));
  }

  cancel(what: NetProgress["of"]): void {
    this.running[what]?.control.abort();
  }

  dispose(): void {
    this.cancel("search");
    this.cancel("load");
  }

  /** One search and one download at a time; a new one ends the one before. */
  private async run<T>(of: NetProgress["of"], work: (signal: AbortSignal, progress: (done: number, total: number) => void) => Promise<T>): Promise<T | { kind: "cancelled" } | { kind: "failed"; error: NetSurfaceError }> {
    this.cancel(of);
    const run: Run = { control: new AbortController() };
    this.running[of] = run;
    const { signal } = run.control, longest = (this.options.longestMs ?? LONGEST_MS)[of];
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      run.control.abort();
    }, longest);
    try {
      if (this.requestsOfLastMinute() >= MAX_REQUESTS_A_MINUTE) throw new NetFailure(NET_SURFACE_CODES.tooMany, `More than ${MAX_REQUESTS_A_MINUTE} requests within a minute.`);
      const answer = await work(signal, (done, total) => {
        if (!signal.aborted) this.options.onProgress({ of, done, total });
      });
      signal.throwIfAborted();
      return answer;
    } catch (error) {
      if (signal.aborted && !late) return { kind: "cancelled" };
      const failed = errorOf(late ? new NetFailure(NET_SURFACE_CODES.service, `Not finished within ${longest / 1000} s.`) : error);
      this.options.log(`surfaces from the net: ${of} failed (${failed.code}): ${failed.systemText}`);
      return { kind: "failed", error: failed };
    } finally {
      clearTimeout(timer);
      // What else of it still runs is of no use any more.
      run.control.abort();
      if (this.running[of] === run) this.running[of] = null;
    }
  }

  private requestsOfLastMinute(): number {
    const now = this.now();
    // One from the future is there when the clock was set back.
    this.asked = this.asked.filter((at) => at <= now && now - at < MINUTE_MS);
    return this.asked.length;
  }

  private request(signal: AbortSignal, max: number) {
    const { stallMs } = this.options;
    const fetch: FetchPort = (url, init) => {
      this.asked.push(this.now());
      return this.options.fetch(url, init);
    };
    return { fetch, signal, max, ...(stallMs === undefined ? {} : { stallMs }) };
  }

  private async find({ query, group, from }: NetSearchRequest, signal: AbortSignal, progress: (done: number, total: number) => void): Promise<NetSearchResult> {
    let done = 0, total = 1 + 2 * FINDS_PER_ANSWER;
    progress(done, total);
    if (this.list === null || (from === 0 && this.now() - this.list.at > LIST_AGE_MS)) {
      const surfaces = parseList(await downloadJson(LIST_URL, this.request(signal, MAX_LIST_BYTES)));
      this.files.clear();
      this.list = { index: indexOf(surfaces), at: this.now() };
    }
    const hits = searchIn(this.list.index, query, group);
    const step = (): void => progress(++done, total);
    const usable: { surface: ListedSurface; maps: MapFiles }[] = [];
    let at = from, looked = 0, changed: AnswerChanged | null = null;
    total = 1 + 2 * Math.min(FINDS_PER_ANSWER, Math.max(0, hits.length - at));
    step();
    while (at < hits.length && usable.length < FINDS_PER_ANSWER && looked < MAX_LOOKED_AT) {
      const batch = hits.slice(at, at + FINDS_PER_ANSWER - usable.length);
      const maps: (MapFiles | null)[] = batch.map(() => null);
      if (looked > 0) total += batch.length;
      // oxlint-disable-next-line no-await-in-loop -- how many more are looked at depends on what these have
      await pooled(batch, AT_ONCE, async (surface, i) => {
        try {
          maps[i] = await this.filesOf(surface, signal);
        } catch (error) {
          if (!(error instanceof AnswerChanged)) throw error;
          changed = error;
        }
        step();
      });
      batch.forEach((surface, i) => {
        if (maps[i]) usable.push({ surface, maps: maps[i] });
      });
      at += batch.length;
      looked += batch.length;
    }
    if (usable.length === 0 && changed !== null) throw changed as AnswerChanged;
    total = done + usable.length;
    const finds: NetFound[] = usable.map(({ surface: { id, name, author, width }, maps }) => ({ id, name, author, bytes: bytesOf(maps), width, realWidth: width, ball: null }));
    await pooled(usable, AT_ONCE, async ({ surface }, i) => {
      finds[i]!.ball = await this.ballOf(surface, signal);
      step();
    });
    signal.throwIfAborted();
    for (const { surface } of usable) this.found.set(surface.id, surface);
    return { kind: "found", finds, next: at < hits.length ? at : null };
  }

  private async filesOf(surface: ListedSurface, signal: AbortSignal): Promise<MapFiles | null> {
    const { id } = surface;
    const known = this.files.get(id);
    if (known !== undefined) return known;
    let maps: MapFiles | null;
    try {
      maps = parseFiles(await downloadJson(filesUrl(id), this.request(signal, MAX_FILES_BYTES)), groupOf(surface) === "metal");
    } catch (error) {
      // It is in the list, but not there any more.
      if (!(error instanceof NetFailure) || (error.status !== 404 && error.status !== 410)) throw error;
      maps = null;
    }
    this.files.set(id, maps);
    return maps;
  }

  /** The picture of a find. Without one the find is still of use. */
  private async ballOf(surface: ListedSurface, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer> | null> {
    if (surface.ball === null) return null;
    try {
      const bytes = await download(surface.ball, this.request(signal, MAX_BALL_BYTES));
      return isBallPicture(bytes) ? bytes : null;
    } catch {
      return null;
    }
  }

  private async fetchMaps(id: string, signal: AbortSignal, progress: (done: number, total: number) => void): Promise<NetLoadResult> {
    const surface = this.found.get(id), maps = surface ? await this.filesOf(surface, signal) : null;
    if (maps === null) throw new Error("Only a surface that was found in this session can be downloaded.");
    const total = bytesOf(maps);
    let done = 0;
    progress(0, total);
    const get = async ({ url, bytes: size, md5 }: MapFile): Promise<Uint8Array<ArrayBuffer>> => {
      const bytes = await download(url, {
        ...this.request(signal, MAX_MAP_BYTES),
        onBytes: (more) => progress((done += more), total),
      });
      // The connection says who sent the file; the checksum, whether it is the whole and right one.
      if (bytes.byteLength !== size || createHash("md5").update(bytes).digest("hex") !== md5) {
        throw new NetFailure(NET_SURFACE_CODES.checksum, `${new URL(url).pathname.split("/").at(-1)}: ${bytes.byteLength} of ${size} bytes, or another checksum than listed`);
      }
      return bytes;
    };
    const [color, roughness, height, metal] = await Promise.all([get(maps.color), get(maps.roughness), get(maps.height), maps.metal && get(maps.metal)]);
    return { kind: "loaded", color, roughness, height, metal: metal && { file: metal, packed: maps.metal!.packed } };
  }
}

const bytesOf = ({ color, roughness, height, metal }: MapFiles): number => color.bytes + roughness.bytes + height.bytes + (metal?.bytes ?? 0);
