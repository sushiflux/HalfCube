// From the document's analysis entries, the model the engine built and the answers of the analysis requests to what the 3D view draws and
// what the window says about each entry. Pure functions (no React, no engine): the hook use-analyses.ts only asks the engine for what
// planRequests lists, keeps the answers in a cache and calls buildAnalysisContent again.
//
// What an entry asks for and what it draws is its kind's business (plan and build of analyses/<kind>/index.ts); here is only the loop over the entries.
// Asked is for every entry whose eye is on, once for entries that need the same answer. An answer counts only for the body as it is now: it names the
// mesh key of the body it was computed on, and an answer for another key is ignored (the model changed meanwhile and the next plan asks again).
import { SURFACE_CHANNEL, type SurfaceWant } from "../../analyses/common/surfaces.ts";
import { BuildMemo, type AnalysisCache, type AnalysisWant, type BuildContext, type Cached, type EntryContent, type EntryStatus, type Locale } from "../../analyses/content.ts";
import { COMB_CHANNEL, type CombWant } from "../../analyses/curvatureComb/content.ts";
import { analysisOf } from "../../analyses/registry.ts";
import { STOPPED, type RequestStore } from "../../analyses/requests.ts";
import { rulesOf } from "../../analyses/rules.ts";
import { analysesOf } from "../../document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../document/types.ts";
import { catalogues, formatMessage, lookup } from "../../i18n/core.ts";
import type { CombAnalysis, SurfaceAnalysis } from "../../model/analysis-service.ts";
import type { ModelView } from "../../model/index.ts";
import type { ValueRange } from "../../viewport/analysis-math.ts";
import type { AnalysisContent } from "../../viewport/types.ts";

export { surfaceKey, vertexWeights, type SurfaceWant } from "../../analyses/common/surfaces.ts";
export { BuildMemo, type AnalysisCache, type Cached, type EntryStatus } from "../../analyses/content.ts";
export type { CombWant } from "../../analyses/curvatureComb/content.ts";

/** The answers of the engine, by channel and request key. A mutable store that the hook keeps in one place; the pure functions below only read it. */
export class AnalysisStore implements AnalysisCache, RequestStore {
  private readonly channels = new Map<string, Map<string, Cached<unknown>>>();

  get(channel: string, key: string): Cached<unknown> | undefined {
    return this.channels.get(channel)?.get(key);
  }

  set(channel: string, key: string, value: Cached<unknown>): void {
    const answers = this.channels.get(channel) ?? new Map<string, Cached<unknown>>();
    this.channels.set(channel, answers.set(key, value));
  }

  delete(channel: string, key: string): void {
    this.channels.get(channel)?.delete(key);
  }

  /** The answers of the two channels that more than one kind reads or that are asked most, with their types. */
  surface(key: string): Cached<SurfaceAnalysis> | undefined {
    return this.get(SURFACE_CHANNEL, key) as Cached<SurfaceAnalysis> | undefined;
  }

  comb(key: string): Cached<CombAnalysis> | undefined {
    return this.get(COMB_CHANNEL, key) as Cached<CombAnalysis> | undefined;
  }

  setSurface(key: string, value: Cached<SurfaceAnalysis>): void {
    this.set(SURFACE_CHANNEL, key, value);
  }

  setComb(key: string, value: Cached<CombAnalysis>): void {
    this.set(COMB_CHANNEL, key, value);
  }

  /** Forgets every failed answer, so the next plan asks for it again; one the user stopped stays until he asks again (analyses/requests.ts). */
  forgetFailures(): void {
    for (const answers of this.channels.values()) for (const [k, v] of answers) if (v.state === "failed" && v.code !== STOPPED) answers.delete(k);
  }

  /** Lets go of every answer that nothing asks for (an answer holds a mesh): what is kept is named by the keys of the surfaces, of the combs and of the other requests. */
  keepOnly(surfaces: ReadonlySet<string>, combs: ReadonlySet<string>, others: readonly AnalysisWant[] = []): void {
    for (const [channel, answers] of this.channels) {
      const keep = channel === SURFACE_CHANNEL ? surfaces : channel === COMB_CHANNEL ? combs : new Set(others.filter((w) => w.channel === channel).map((w) => w.key));
      for (const k of [...answers.keys()]) if (!keep.has(k)) answers.delete(k);
    }
  }
}

/** What the engine is asked for, each request once. */
export interface Plan {
  surfaces: SurfaceWant[];
  combs: CombWant[];
  /** Every request of another channel. */
  others: AnalysisWant[];
}

/** Whether an entry takes part: its eye is on and this version offers its kind. */
const isActive = (entry: Analysis): boolean => entry.visible && rulesOf(entry.kind).ready;

/** The requests the entries with an eye on need, without duplicates. */
export function planRequests(doc: HalfCubeDocument, view: ModelView, activePlace?: string): Plan {
  const wants = new Map<string, AnalysisWant>();
  for (const entry of analysesOf(doc)) {
    if (!isActive(entry)) continue;
    for (const want of analysisOf(entry.kind).plan({ doc, view, ...(activePlace === undefined ? {} : { activePlace }) }, entry)) wants.set(`${want.channel} ${want.key}`, want);
  }
  const all = [...wants.values()];
  return {
    surfaces: all.filter((w): w is SurfaceWant => w.channel === SURFACE_CHANNEL),
    combs: all.filter((w): w is CombWant => w.channel === COMB_CHANNEL),
    others: all.filter((w) => w.channel !== SURFACE_CHANNEL && w.channel !== COMB_CHANNEL),
  };
}

/** The lists a content can have beyond the surfaces and the combs; the compiler holds the table to the type. */
const MORE_LISTS = Object.keys({ lines: true, markers: true, volumes: true, sections: true, guides: true, numbers: true } satisfies Record<Exclude<keyof AnalysisContent, "surfaces" | "combs">, true>) as Exclude<keyof AnalysisContent, "surfaces" | "combs">[];

const sameItems = (a: readonly unknown[] = [], b: readonly unknown[] = []): boolean => a.length === b.length && a.every((item, i) => item === b[i]);

/** True when two contents hold the very same surfaces, lines and marks (nothing to upload again). */
export function sameContent(a: AnalysisContent | null, b: AnalysisContent): boolean {
  return a !== null && sameItems(a.surfaces, b.surfaces) && sameItems(a.combs, b.combs) && MORE_LISTS.every((list) => sameItems(a[list], b[list]));
}

export interface BuiltAnalysis {
  content: AnalysisContent;
  statuses: Map<string, EntryStatus>;
  /** The colour bar range of every visible entry that has one (what its surfaces are drawn with). */
  ranges: Map<string, ValueRange>;
}

export interface BuildOptions {
  /** The display style shades faces: the surfaces are then drawn; without faces (wireframe) they are left out, the rest stays. */
  shaded: boolean;
  /** The words and number format of the window, for what a kind writes into what it draws; absent: English with a decimal point. */
  locale?: Locale;
  /** The id of the active component; absent: the top one. */
  activeComponent?: string;
  /** The place of it that is worked at; absent: the space of the document. */
  activePlace?: string;
}

/** The locale a build has when its caller names none. */
const ENGLISH: Locale = { t: (key, params) => formatMessage(lookup(catalogues.en, key), params), decimalComma: false };

export function buildAnalysisContent(doc: HalfCubeDocument, view: ModelView, cache: AnalysisCache, options: BuildOptions, memo: BuildMemo = new BuildMemo()): BuiltAnalysis {
  const kept = new Set<string>();
  const statuses = new Map<string, EntryStatus>();
  const ranges = new Map<string, ValueRange>();
  const made: EntryContent[] = [];

  for (const entry of analysesOf(doc)) {
    if (!isActive(entry)) {
      statuses.set(entry.id, { state: entry.visible ? "unsupported" : "hidden", missing: 0 });
      continue;
    }
    // What an entry remembers is its own: the names its kind uses are kept apart by the id of the entry.
    const own = (name: string): string => {
      const key = `${entry.id}:${name}`;
      kept.add(key);
      return key;
    };
    const ctx: BuildContext = {
      doc,
      view,
      shaded: options.shaded,
      locale: options.locale ?? ENGLISH,
      ...(options.activeComponent !== undefined ? { activeComponent: options.activeComponent } : {}),
      ...(options.activePlace !== undefined ? { activePlace: options.activePlace } : {}),
      // One channel has one type of answer (AnalysisWant), so the stored answer is of the type the request names.
      answer: <T>(want: AnalysisWant<T>) => cache.get(want.channel, want.key) as Cached<T> | undefined,
      memo: (name, deps, make) => memo.get(own(name), deps, make),
      previous: (name) => memo.peek(own(name)),
    };
    const built = analysisOf(entry.kind).build(ctx, entry);
    made.push(built);
    statuses.set(entry.id, built.status);
    if (built.range) ranges.set(entry.id, built.range);
  }
  memo.keepOnly(kept);

  const content: AnalysisContent = { surfaces: options.shaded ? made.flatMap((m) => m.surfaces ?? []) : [], combs: made.flatMap((m) => m.combs ?? []) };
  for (const list of MORE_LISTS) {
    const items = made.flatMap((m): readonly unknown[] => m[list] ?? []);
    if (items.length > 0) Object.assign(content, { [list]: items });
  }
  return { content, statuses, ranges };
}
