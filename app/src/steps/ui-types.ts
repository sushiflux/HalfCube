// What the window gives a step kind's UI module, and what that module gives back. The main window knows only these two shapes: "the
// function command that is running now" and "the commands that can be started"; it never names a kind's dialog, keys or pick modes.
import type { ReactNode, RefObject } from "react";
import type { CommandResult } from "../commands/registry.ts";
import type { CommandWorkspace } from "../commands/workspace.ts";
import type { Feature, HalfCubeDocument } from "../document/types.ts";
import type { Translate } from "../i18n/core.ts";
import type { GlyphName } from "../ui/glyph-data.ts";
import type { HalfCubeModel, ModelView, SketchEditor, SketchView } from "../model/index.ts";
import type { CatalogueEntry } from "../screens/main/profile-catalogue.ts";
import type { Failure } from "../screens/main/failure.ts";
import type { StatusMessage } from "../screens/main/use-status-line.ts";
import type { ViewState } from "../viewport/camera.ts";
import type { EntityRef } from "../viewport/index.ts";
import type { DocumentView } from "../viewport/document-view.ts";

/** The face of a body as the view names it (body id and index in BodyView.faces) looked up to what the document stores: the name a new reference to it stores (its reference name where the engine gives a shorter one, else its persistent name) and whether it is flat. */
export type FaceLookup = (bodyId: string, faceId: number) => { name: string; plane?: unknown } | undefined;

/** Everything of the window a function command may read or do. Plain values and functions; the window builds it once per render. */
export interface StepUiContext {
  model: HalfCubeModel;
  workspace: CommandWorkspace;
  doc: HalfCubeDocument;
  /** What the engine last answered (bodies with their faces, step states). */
  modelView: ModelView;
  engineReady: boolean;
  t: Translate;
  /** The language writes numbers with a decimal comma. */
  decimalComma: boolean;
  /** The 3D view; null before it exists. */
  viewport: DocumentView | null;
  /** The same, read at the moment an action runs (not at render). */
  viewportRef: RefObject<DocumentView | null>;
  /** The closed areas of the finished sketches (see screens/main/profile-catalogue.ts). */
  catalogue: readonly CatalogueEntry[];
  /** The open sketch, and its view. */
  editor: SketchEditor | null;
  sketchView: SketchView | null;
  /** The open sketch is being finished (shared with the window's own "Skizze beenden"). */
  finishing: boolean;
  setFinishing: (finishing: boolean) => void;
  /** The camera as it was before the open sketch turned it to the plane, in the coordinates of the document (null: no sketch open). */
  viewBeforeSketch: RefObject<{ editor: unknown; view: ViewState } | null>;
  /** The step selected in the tree or the timeline. */
  selectedStepId: string | null;
  /** What is selected in the 3D view, read at the moment an action runs; without what lies on mesh bodies, which no function can work on. */
  viewSelectionRef: RefObject<readonly EntityRef[]>;
  /** The same with the mesh bodies, for what only needs the body and not its faces (deleting it). */
  fullSelectionRef: RefObject<readonly EntityRef[]>;
  faceLookup: FaceLookup;
  /** Says something in the status line. */
  showStatus: (message: StatusMessage) => void;
  /** Shows a failure in the window's own error dialog. */
  report: (failure: Failure | readonly Failure[]) => Promise<void>;
  /**
   * Runs a command of the command interface for an action of the window. A failure is reported with the window's own error code; "busy"
   * (a gesture or a dialog is in progress) is ignored. Never throws; true when the command ran.
   */
  runCommand: (id: string, params: Record<string, unknown>, failure: (error: Error, details?: Record<string, unknown>) => Failure) => Promise<boolean>;
  /** Runs a command of the command interface and hands back its whole answer (its result, or the error with its details); the caller says what went wrong. */
  runCommandAnswer: (id: string, params: Record<string, unknown>) => Promise<CommandResult>;
  /** Ends what a new command must not start under: the navigation mode of the bar, the choice of a sketch plane and what is chosen in the view for an analysis. */
  endModes: () => void;
  /** Selects a step (and a row of the tree) after a command made it. */
  selectStep: (stepId: string, treeRowId: string | null) => void;
}

/** The step being made in a dialog: it is not in the document yet, but the timeline already shows where it will go. */
export interface StepDraft {
  featureId: string;
  label: string;
  /** The step kind (the protocol's type name). */
  type: Feature["type"];
  /** The symbol, for a kind whose symbol follows its values (a pattern by its layout); the kind's own symbol when absent. */
  glyph?: GlyphName;
}

/** One function command as the window uses it. */
export interface StepCommandUi {
  /** The step kind the command makes (the protocol's type name). */
  readonly type: string;
  /** A command of this kind is running (as of the last render). */
  readonly active: boolean;
  /** The same, read now (for what runs between two renders). */
  isActive: () => boolean;
  /**
   * The command only reads the model and holds nothing that could be lost (measuring): undo and the unit of the document stay usable while it runs, and it
   * ends by itself when the clicks are needed for something else.
   */
  readonly readsOnly?: boolean;
  /** What is picked for the command, for the status line; null or absent: the window says what is selected. */
  readonly picked?: string | null;
  /** Why the toolbar button cannot start the command right now (null: it can). */
  readonly unavailable: string | null;
  /** Starts the command like its toolbar button does, from what is selected; pressing it again while it asks for an input ends it. */
  start: () => void;
  /**
   * Starts the command with this sketch area as its input, whatever is selected (a hand-off from another command, which has the area from a click).
   * Present only for a kind that starts from areas; an area the command does not know (not in the catalogue now) starts it as the toolbar button
   * does without a selection. Does nothing while a command runs or a sketch is open.
   */
  startFromArea?: (area: { sketchId: string; regionId: string }) => void;
  /** Opens an existing step of this kind in the command's dialog. */
  edit: (featureId: string) => void;
  /**
   * Opens an existing step of this kind and starts choosing its lost input again at once, as the dialog's own "Neu wählen" does (the menu
   * entry of a step whose stored face or area is not found any more). Present only for a kind that can do this: the window offers the menu
   * entry for no other kind.
   */
  repick?: (featureId: string) => void;
  /** Ends the command without a change; does nothing when none runs. */
  cancel: () => void;
  /**
   * The command is making a NEW step (as opposed to editing an existing one), from its first moment on, also while it still asks for its
   * input. The window remembers the kind as the last command the user started, for the repeat key (Space); editing a step never counts.
   */
  readonly creating: boolean;
  /**
   * The command was started by another command that handed it its input (Drücken/Ziehen giving a sketch area to the extrusion), not by the user's own
   * start. The repeat key then keeps the command the user started; a kind that is never handed anything leaves this out.
   */
  readonly handedOver?: boolean;
  /** The step being made (not an existing step being edited), for the timeline. */
  readonly draft: StepDraft | null;
  /** The step whose dialog is open, new or existing: marked as being edited in the tree and the timeline. */
  readonly editingId: string | null;
  /** The name of that step, for the status line. */
  readonly editingName: string | null;
  /** What the command shows over the 3D view: its hint while it asks for an input, its dialog. */
  readonly overlay: ReactNode;
}

/** The UI module of a step kind (steps/<kind>/ui.tsx default-exports one). */
export interface StepUi {
  /** The step kind; the folder is named after it. */
  readonly type: string;
  /**
   * The React hook that runs the kind's function command in the window. It is called once per render, in the same order every time (the
   * modules are sorted by type), so it may use every hook. All of the command's wiring to the window lives in it: its keys, the picks and
   * the highlight in the 3D view, the dialog.
   */
  useCommand: (context: StepUiContext) => StepCommandUi;
}

/** Makes the UI module of a kind. */
export function defineStepUi(ui: StepUi): StepUi {
  return ui;
}
