// The shapes of the rules of an analysis kind: what the document layer asks about a kind instead of deciding it by its name (defaults, setting names,
// the targets it can have, what it displaces when it is shown). Types and one helper only, no bundler glob and no React: the document layer runs
// in Node too (the end-to-end specs and the desktop process load it). The window's side of a kind is in registry.ts and ui-registry.ts.
import type { TargetGap } from "../document/analysis-resolve.ts";
import type { Analysis, HalfCubeDocument } from "../document/types.ts";

export type AnalysisKind = Analysis["kind"];
/** The entry of one kind. */
export type AnalysisOf<K extends AnalysisKind> = Extract<Analysis, { kind: K }>;
/** What an entry of any kind points at. */
export type AnalysisTarget = Analysis["target"];
type Settings<A> = A extends Analysis ? Omit<A, "id" | "kind" | "name" | "visible" | "target"> : never;
/** The settings of a kind: every field of its entry that is not common to all kinds. */
export type SettingsOf<K extends AnalysisKind> = Settings<AnalysisOf<K>>;

/** The heading a kind stands under in the "Analyse" menu. */
export const ANALYSIS_GROUPS = ["faces", "bodies", "curves"] as const;
export type AnalysisGroup = (typeof ANALYSIS_GROUPS)[number];

/**
 * What an entry does to the others when its eye goes on:
 *  - "colours": it colours faces, and per body only one such entry shows its colours at a time (the one shown last wins);
 *  - "cut": it cuts the view, and the document shows one cut at a time;
 *  - "own": it draws something of its own and neither hides another entry nor is hidden by one.
 */
export type AnalysisShows = "colours" | "cut" | "own";

/**
 * A family of targets: the target kinds a kind of entry can have, with what the document layer needs to know about them. The families are in
 * common/target-families.ts. Methods take the target of the family; an entry that passed the schema has no other.
 */
export interface TargetFamily<T extends AnalysisTarget = AnalysisTarget> {
  /** The target kinds, in the order a message names them. */
  readonly kinds: readonly T["kind"][];
  /** The texts of what is wrong with the target itself, whatever the document holds (a list that names nothing). `at` is its path. */
  listIssues(target: T, at: string): string[];
  /** Every reference of the target that leads nowhere, structural and soft. */
  gaps(doc: HalfCubeDocument, target: T): TargetGap[];
  /** The ids of the bodies the target covers (the rule "one colouring entry per body" compares them). */
  bodies(doc: HalfCubeDocument, target: T): readonly string[];
  /** The target without its dead structural references: the same object when none was dead, null when nothing is left to point at. */
  prune(doc: HalfCubeDocument, bodies: ReadonlySet<string>, target: T): T | null;
}

/**
 * What the document layer knows about one kind. Methods (not function-valued fields), so the rules of one kind fit the table of all.
 *
 * Geometry that a setting names (the plane of a section, a pull direction) is no business of the document layer: a reference the model does not
 * resolve is kept as it is, and the kind's own content says that it is missing.
 */
export interface AnalysisRules<K extends AnalysisKind = AnalysisKind> {
  readonly kind: K;
  /** The kind is offered to the user (its ready.ts): in the menu and by the command that adds an entry. An entry of any kind is kept in a document. */
  readonly ready: boolean;
  /** The heading in the menu and the place under it: the lower rank stands first. */
  readonly group: AnalysisGroup;
  readonly rank: number;
  readonly shows: AnalysisShows;
  readonly targets: TargetFamily;
  /** The start values of the settings, a fresh copy each time. Its keys are the names a settings patch may use. */
  defaults(): SettingsOf<K>;
  /** What is wrong with the settings beyond the schema (limits between two fields). Technical texts that start with `path`. */
  settingIssues?(entry: AnalysisOf<K>, path: string): string[];
}

/** Makes the rules of a kind; the type parameter checks them against the entry type. */
export function defineAnalysisRules<K extends AnalysisKind>(rules: AnalysisRules<K>): AnalysisRules<K> {
  return rules;
}
