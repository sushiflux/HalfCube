// The shape of what the window knows about an analysis kind beyond its rules: its symbol, the settings a command takes, what a new entry starts on, what a
// click in the 3D view chooses, which requests it needs and what it draws. One descriptor per kind, in analyses/<kind>/index.ts, found by registry.ts.
// The rules (types.ts) are the part the document layer needs in Node; the React side of a kind is ui.tsx (ui-types.ts).
import type { Shape } from "../commands/params.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { ModelView } from "../model/index.ts";
import type { GlyphName } from "../ui/glyph-data.ts";
import type { EntityRef } from "../viewport/types.ts";
import type { AnalysisWant, BuildContext, EntryContent, PlanContext } from "./content.ts";
import type { AnalysisKind, AnalysisOf, SettingsOf } from "./types.ts";

/** What a new entry can be started from. */
export interface StartContext {
  readonly doc: HalfCubeDocument;
  readonly view: ModelView;
  /** The timeline step of the sketch that is selected, or null. */
  readonly selectedSketchId: string | null;
  /** The id of the active component; absent: the top one. */
  readonly activeComponent?: string;
  /** The place of it that is worked at; absent: the space of the document. */
  readonly activePlace?: string;
  /** What is selected in the 3D view. */
  readonly selection: readonly EntityRef[];
}

/** What a click in the view reads: the document and the model the view shows. */
export interface PickContext {
  readonly doc: HalfCubeDocument;
  readonly view: ModelView;
  /** The active component and the place it is worked at; absent: the space of the document. */
  readonly activeComponent?: string;
  readonly activePlace?: string;
}

/** What a click changes: the target of the entry, some of its settings, or nothing, with the reason in the status line. */
export type PickChange<K extends AnalysisKind = AnalysisKind> = { target: AnalysisOf<K>["target"] } | { settings: Partial<SettingsOf<K>> } | { refused: MessageKey };

/**
 * One thing that is chosen with clicks in the 3D view while the properties of an entry are open: the faces of the target, the plane of a section, a
 * direction. Its name is the key in the descriptor's `picks`; the properties switch it on with onPickMode(name). common/picks.ts has the usual ones.
 */
export interface AnalysisPick<K extends AnalysisKind = AnalysisKind> {
  /** The kinds of thing the view offers meanwhile. */
  readonly kinds: readonly EntityRef["kind"][];
  /** The sentence under the properties while it is on. */
  readonly hint: MessageKey;
  /** The pick ends after the first click that changed something (one plane, one direction); absent: it stays on until it is ended. */
  readonly once?: boolean;
  /** What a click on `ref` changes; null: nothing, and nothing is said. */
  choose(ctx: PickContext, entry: AnalysisOf<K>, ref: EntityRef): PickChange<K> | null;
  /** What is marked in the view meanwhile: what is chosen already. */
  marked(ctx: PickContext, entry: AnalysisOf<K>): EntityRef[];
}

/** What the window knows about one kind. Methods (not function-valued fields), so the descriptor of one kind fits the register of all. */
export interface AnalysisDescriptor<K extends AnalysisKind = AnalysisKind> {
  /** The protocol's name of the kind; the folder is named after it. */
  readonly kind: K;
  /** The symbol in the menu, in the browser tree and above the properties. */
  readonly glyph: GlyphName;
  /** The word a new entry is named after ("Zebra 1"); absent: the name of the kind in the menu (main.analysis.kind.<kind>). */
  readonly entryName?: MessageKey;
  /** The settings as the commands take them, every field optional. The document check holds the values to the kind's limits. */
  readonly settings: Shape;
  /** What a new entry points at; null: there is nothing it could, and the menu entry is off and says `noTarget`. */
  startTarget(ctx: StartContext): AnalysisOf<K>["target"] | null;
  readonly noTarget?: MessageKey;
  /** Settings of a new entry that differ from the defaults because of what is selected (the plane of a section). */
  startSettings?(ctx: StartContext): Partial<SettingsOf<K>>;
  /** What is chosen with clicks in the view, by name. */
  readonly picks?: Readonly<Record<string, AnalysisPick<K>>>;
  /** The kind colours faces: it needs a display style that shades them, and pauses in a wireframe (the properties say so). */
  readonly needsFaces: boolean;
  /** The requests an entry with its eye on needs. Called only for a model that is not being built. */
  plan(ctx: PlanContext, entry: AnalysisOf<K>): readonly AnalysisWant[];
  /** What an entry with its eye on draws, from the answers that are there. Called on every change, so what is costly goes through ctx.memo. */
  build(ctx: BuildContext, entry: AnalysisOf<K>): EntryContent;
}

/** Makes the descriptor of a kind; the type parameter checks its methods against the entry type. */
export function defineAnalysis<K extends AnalysisKind>(descriptor: AnalysisDescriptor<K>): AnalysisDescriptor {
  // Methods take the entry of their own kind; the register hands a descriptor only entries of the kind it is registered for.
  return descriptor as unknown as AnalysisDescriptor;
}
