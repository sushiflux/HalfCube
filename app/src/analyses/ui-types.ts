// The shape of the React side of an analysis kind (analyses/<kind>/ui.tsx): the rows of its properties under the browser tree, the colour bar over the 3D
// view and what is drawn over the view while its entry is selected (an arrow to drag). The frame around them (title, hint, heights) is the window's.
import type { ComponentType } from "react";
import type { HalfCubeDocument, SketchFeature } from "../document/types.ts";
import type { ModelView } from "../model/index.ts";
import type { ValueRange } from "../viewport/analysis-math.ts";
import type { Viewport } from "../viewport/index.ts";
import type { EntryStatus } from "./content.ts";
import type { AnalysisKind, AnalysisOf, SettingsOf } from "./types.ts";

/** How an action ended, for the caller that has something open. "failed" has shown its own dialog. */
export type AnalysisOutcome = "done" | "busy" | "failed";

/** What the rows of the properties get. Methods (not function-valued fields), so the rows of one kind fit the frame of all. */
export interface AnalysisRowsProps<K extends AnalysisKind = AnalysisKind> {
  /** The entry as the document has it. */
  readonly entry: AnalysisOf<K>;
  readonly status: EntryStatus;
  readonly doc: HalfCubeDocument;
  /** The id of the active component: what the choice "component" points at; absent: the top one. */
  readonly activeComponent?: string | undefined;
  /** The place of it that is worked at; absent: the space of the document. */
  readonly activePlace?: string | undefined;
  /** The model the view shows. */
  readonly view: ModelView;
  /** The sketches a comb can sit on, in timeline order. */
  readonly sketches: readonly SketchFeature[];
  readonly decimalComma: boolean;
  /** A change of settings (one undo step). */
  onSettings(this: void, patch: Partial<SettingsOf<K>>): Promise<AnalysisOutcome>;
  onTarget(this: void, target: AnalysisOf<K>["target"]): Promise<AnalysisOutcome>;
  /**
   * Settings the view already shows but the document does not have (a value that is being dragged); null takes them back. They end by themselves with the
   * next change of the entry. Nothing is asked of the engine for them.
   */
  onPreview(this: void, patch: Partial<SettingsOf<K>> | null): void;
  /** Asks the engine once more for what the user stopped (a status "failed" with the code "cancelled"). */
  onRecompute(this: void): void;
  /** The name of the pick (AnalysisDescriptor.picks) that is on in the 3D view, or null. */
  readonly pickMode: string | null;
  onPickMode(this: void, mode: string | null): void;
}

/** What the colour bar gets: an entry that is shown, with the two ends of its bar. */
export interface AnalysisLegendProps<K extends AnalysisKind = AnalysisKind> {
  readonly entry: AnalysisOf<K>;
  readonly range: ValueRange;
  readonly status: EntryStatus;
  readonly doc: HalfCubeDocument;
  readonly decimalComma: boolean;
}

/** What is drawn over the view while an entry of the kind is selected and shown: the rows' props and the 3D view. */
export interface AnalysisActiveProps<K extends AnalysisKind = AnalysisKind> extends AnalysisRowsProps<K> {
  /** The 3D view in the coordinates of the document (document-view.ts, inDocument), whatever part is worked on. */
  readonly viewport: Viewport;
}

export interface AnalysisUi<K extends AnalysisKind = AnalysisKind> {
  readonly kind: K;
  /** The first row: what the entry points at (common/rows.tsx has the usual ones). */
  readonly Target: ComponentType<AnalysisRowsProps<K>>;
  /** The settings that are the kind's own; the block keeps a height of at least three rows. */
  readonly Settings: ComponentType<AnalysisRowsProps<K>>;
  /** The rows below them (accuracy and edges of a kind that colours faces). */
  readonly More?: ComponentType<AnalysisRowsProps<K>>;
  /** The colour bar at the bottom left of the view, shown while the entry has a range (EntryContent.range). */
  readonly Legend?: ComponentType<AnalysisLegendProps<K>>;
  readonly Active?: ComponentType<AnalysisActiveProps<K>>;
}

/** Makes the UI of a kind; the type parameter checks its components against the entry type. */
export function defineAnalysisUi<K extends AnalysisKind>(ui: AnalysisUi<K>): AnalysisUi {
  // The components take the entry of their own kind; the register hands a UI only entries of the kind it is registered for.
  return ui as unknown as AnalysisUi;
}
