// What the browser tree and the properties under it get from the window for the analysis entries: the entries with what the window
// knows about each, what is open on one of them, and the actions. The decisions (commands, status line, failure dialogs, the delete
// question) live in use-analyses.ts; the components draw and call back.
import type { Analysis, CombTarget, HalfCubeDocument, SketchFeature, SurfaceTarget } from "../../document/types.ts";
import type { AnalysisSettingsPatch } from "../../document/index.ts";
import type { EntryStatus } from "./analysis-content.ts";
import type { PickMode } from "./analysis-model.ts";

/** How an action ended, for the caller that has something open (the inline rename stays open when the model was busy or the name was refused). */
export type AnalysisOutcome = "done" | "busy" | "failed";

export interface AnalysisMenuState {
  id: string;
  x: number;
  y: number;
}

export interface AnalysesNodeProps {
  entries: readonly Analysis[];
  statuses: ReadonlyMap<string, EntryStatus>;
  expanded: boolean;
  onToggle: () => void;
  /** The entry whose properties are shown (null: none). */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** The entry whose name is typed in its row. */
  renamingId: string | null;
  onStartRename: (id: string) => void;
  onRename: (id: string, name: string, focusRow: boolean) => Promise<AnalysisOutcome>;
  onCloseRename: (focusRow: boolean) => void;
  menu: AnalysisMenuState | null;
  onOpenMenu: (id: string, x: number, y: number) => void;
  onCloseMenu: () => void;
  onSetVisible: (id: string, visible: boolean) => void;
  onAskDelete: (id: string) => void;
  /** The plus on the node: opens the "Analyse" menu under it. */
  onAdd: (anchor: DOMRect) => void;
  /** The small text after the name of an entry: what it points at. */
  detailOf: (entry: Analysis) => string;
}

export interface AnalysisPropertiesProps {
  entry: Analysis;
  status: EntryStatus;
  doc: HalfCubeDocument;
  /** The sketches a comb can sit on, in timeline order. */
  sketches: readonly SketchFeature[];
  /** The display style shades faces; without faces a zebra or a map pauses and the panel says so. */
  shaded: boolean;
  onShowShaded: () => void;
  decimalComma: boolean;
  /** A change of settings (one undo step). Returns how it ended; "failed" shows the failure dialog itself. */
  onSettings: (patch: AnalysisSettingsPatch) => Promise<AnalysisOutcome>;
  onTarget: (target: SurfaceTarget | CombTarget) => Promise<AnalysisOutcome>;
  /** The face, edge or curve pick mode of the 3D view that is on, or null. */
  pickMode: PickMode | null;
  onPickMode: (mode: PickMode | null) => void;
  /** What a comb points at when the user switches to edges or to curves: the first one there is (null: there is none, the choice is off). */
  startTargets: { edges: CombTarget | null; curves: CombTarget | null };
}
