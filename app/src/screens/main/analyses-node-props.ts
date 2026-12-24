// What the browser tree and the properties under it get from the window for the analysis entries: the entries with what the window
// knows about each, what is open on one of them, and the actions. The decisions (commands, status line, failure dialogs, the delete
// question) live in use-analyses.ts; the components draw and call back.
import type { AnalysisOutcome, AnalysisRowsProps } from "../../analyses/ui-types.ts";
import type { Analysis } from "../../document/types.ts";
import type { EntryStatus } from "./analysis-content.ts";

export type { AnalysisOutcome };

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
  /** Why the plus cannot be used now (the animation workspace), or null or absent: it can. */
  addReason?: string | null | undefined;
  /** The small text after the name of an entry: what it points at. */
  detailOf: (entry: Analysis) => string;
}

/** The properties under the tree: what the rows of the kind get, and what the frame around them needs. */
export interface AnalysisPropertiesProps extends AnalysisRowsProps {
  /** The display style shades faces; without faces a kind that colours them pauses and the panel says so. */
  readonly shaded: boolean;
  onShowShaded(this: void): void;
}
