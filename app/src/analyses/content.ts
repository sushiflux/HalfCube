// What an analysis kind exchanges with the window: the requests it needs (AnalysisWant), the answers in their store, what it gives the 3D view to draw
// (EntryContent) and the memory of what it made last time, so nothing is uploaded again while nothing changed. Shapes and small helpers only, no React
// and no list of kinds; the loop over the entries of a document is in screens/main/analysis-content.ts.
import type { HalfCubeDocument } from "../document/types.ts";
import type { Translate } from "../i18n/core.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { ModelView } from "../model/index.ts";
import type { Unbuilt } from "../screens/main/analysis-unbuilt.ts";
import type { ValueRange } from "../viewport/analysis-math.ts";
import type { AnalysisContent } from "../viewport/types.ts";

/** An answer in the store: being asked, there, or failed with the engine's error code and text. */
export type Cached<T> = { state: "loading" } | { state: "ready"; value: T } | { state: "failed"; code: string; message: string };

/**
 * One request an entry needs. Two entries that need the same thing give the same channel and key, and it is asked once. The key names everything the
 * answer depends on, also the mesh keys of the bodies it is computed on: a changed body is another key, so it is asked again. The channel is the name of
 * the kind of answer (one channel, one type T).
 */
export interface AnalysisWant<T = unknown> {
  readonly channel: string;
  readonly key: string;
  /** `signal` ends when no entry needs the answer any more: a long check hands it to the engine (RequestOptions of the service), which then stops computing. */
  ask(service: AnalysisService, signal?: AbortSignal): Promise<T>;
}

/** Where the answers are read. */
export interface AnalysisCache {
  get(channel: string, key: string): Cached<unknown> | undefined;
}

/** What the window says about one entry. */
export interface EntryStatus {
  /**
   * ready: it is drawn; loading: the engine is asked; failed: the engine refused (code and text); hidden: the eye is off; empty: nothing to draw yet;
   * unsupported: a kind this version does not offer (its ready.ts is off), so the entry is kept and draws nothing.
   */
  state: "ready" | "loading" | "failed" | "hidden" | "empty" | "unsupported";
  code?: string;
  message?: string;
  /** Faces, edges or bodies the engine does not have any more (they are shown as missing). */
  missing: number;
  /** What else the user should know about what is drawn (a part of it could not be computed), in the language of the window. */
  note?: string;
  /**
   * Bodies of the target that are not built (their step is suppressed, behind the rollback marker or failed), so the entry has nothing to
   * draw for them: every body of the target (state "empty") or only some of them. Absent when all are built or nothing says otherwise.
   */
  unbuilt?: Unbuilt;
  /** What the properties of the kind show beside the settings (numbers, a list of pairs); the kind's own ui.tsx reads what its own content wrote. */
  facts?: unknown;
}

/** The answers and the model a kind plans its requests from. */
export interface PlanContext {
  readonly doc: HalfCubeDocument;
  readonly view: ModelView;
  /** The id of the active component (what a dialog makes goes there); absent: the top one. */
  readonly activeComponent?: string;
  /** The place of it that is worked at (document/active-place.ts); absent: the space of the document. */
  readonly activePlace?: string;
}

/** The words and the number format of the window, for a kind that puts text into what it draws (a card beside a mark). */
export interface Locale {
  readonly t: Translate;
  /** Numbers are written with a decimal comma. */
  readonly decimalComma: boolean;
}

/** What a kind builds the content of one entry from. Names are the kind's own; two entries never share what they remember. */
export interface BuildContext extends PlanContext {
  /** The language of the window; a build that depends on it must name `locale.t` in what it remembers (ctx.memo), so a change of language makes the text again. */
  readonly locale: Locale;
  /** The display style shades faces. Coloured surfaces are left out of a wireframe by the caller; anything else decides for itself. */
  readonly shaded: boolean;
  /** The answer to a request, or undefined when it was not asked yet. */
  answer<T>(want: AnalysisWant<T>): Cached<T> | undefined;
  /** The value made last time when every dependency is the same object (or equal primitive), otherwise made again. */
  memo<T>(name: string, deps: readonly unknown[], make: () => T): T;
  /** What memo made last time under this name, whatever it depended on; it is kept for the next build. */
  previous<T>(name: string): T | undefined;
}

/** What one entry gives the 3D view and the window. A list that is absent is empty. */
export interface EntryContent extends Partial<AnalysisContent> {
  readonly status: EntryStatus;
  /** The two ends of the colour bar the surfaces are drawn with; a kind with a legend gets it there. */
  readonly range?: ValueRange | null;
}

/**
 * Remembers what was made for an entry while nothing it depends on has changed. The document hands out the same entry object until it is
 * edited and the engine's answer is the same object until it is asked for again, so a commit that touches something else (a sketch edit, a
 * rename of another entry) makes the same surfaces and lines again, and the 3D view has nothing to upload. A fresh memo remembers nothing.
 */
export class BuildMemo {
  private readonly made = new Map<string, { deps: readonly unknown[]; value: unknown }>();

  /** The value made for `key` last time when every dependency is the same object (or equal primitive), otherwise made again by `make`. */
  get<T>(key: string, deps: readonly unknown[], make: () => T): T {
    const known = this.made.get(key);
    if (known && known.deps.length === deps.length && known.deps.every((d, i) => Object.is(d, deps[i]))) return known.value as T;
    const value = make();
    this.made.set(key, { deps, value });
    return value;
  }

  /** What was made for `key` last time, whatever it depended on (undefined when nothing was). */
  peek<T>(key: string): T | undefined {
    return this.made.get(key)?.value as T | undefined;
  }

  /** Forgets the entries that are not in `keys` any more. */
  keepOnly(keys: ReadonlySet<string>): void {
    for (const k of [...this.made.keys()]) if (!keys.has(k)) this.made.delete(k);
  }
}
