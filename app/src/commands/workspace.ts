// What the commands work on besides the document: the open sketch editor, the interactive dialog that holds the model
// preview, and the services the commands need from outside (the file service of the desktop program).
//
// The workspace is the single owner of the open sketch. The UI opens and finishes sketches through the sketch commands
// and reads the open editor from here (sketch, getState / subscribe), so a sketch opened by a command, a shortcut or a test
// is the sketch the UI shows, and the UI's tools and the commands always act on the same editor. There is never a second
// editor on the same document.
//
// A sketch on a sheet of a drawing is open in the same way, with an editor on a document of its own (model/sheet-sketch.ts). sketchStore says which document the open sketch is
// in. Everything the sheet gets of it is one undo step of the document, whose group stays open as long as the sketch: that group is the sketch's own and no sign that something
// else is under way.
//
// Undo inside an open sketch reaches back only as far as the steps made in the sketch (model/sketch-history.ts, the one
// implementation of that counting); outside a sketch undo and redo are the document's.
import type { FilmView } from "../film/types.ts";
import type { DocumentStore } from "../document/store.ts";
import type { ViewPose } from "../document/types.ts";
import type { SourceFile } from "../files/link-types.ts";
import type { LinkWatch } from "../files/link-watch.ts";
import { autoConstrainSketch } from "../model/auto-constrain-run.ts";
import type { SketchEditor } from "../model/editors.ts";
import type { OpenSheetSketch } from "../model/sheet-sketch.ts";
import { SketchHistory } from "../model/sketch-history.ts";
import type { PlacedBody } from "../assembly/placed-bodies.ts";
import { workspaceOpensDialog, type Workspace } from "../screens/main/workspace-lock.ts";

/**
 * What the file commands (document.new, open, save, saveAs) call. The desktop program provides it once the file service
 * exists; until then those commands are unavailable. The page never names a file path: token is the opaque value the main
 * process issued after its own file dialog (absent: the main process shows the dialog).
 */
export interface FileService {
  newDocument(): Promise<unknown>;
  open(params: { token?: string }): Promise<unknown>;
  save(): Promise<unknown>;
  saveAs(params: { token?: string }): Promise<unknown>;
  /** Asks for a file to import with the native dialog and opens the import dialog with it; nothing happens when the user cancels. */
  importFile(): Promise<unknown>;
  /** Asks for a project file with the native dialog and reads it; null when the user cancelled or the file cannot be read (the reason was shown). */
  pickProject(): Promise<SourceFile | null>;
  /** Looking at the files of the linked parts, and reading or opening the one a link names. Absent where the program cannot look (the browser demo). */
  linked?: Pick<LinkWatch, "look" | "readKnown" | "openFile" | "getState">;
}

/**
 * What the view commands (view.save, view.recall) need from the 3D view: the camera as plain document data. The window provides it
 * while its viewport exists; without it the commands that need the camera are unavailable. Setting the pose never changes the document.
 */
export interface CameraService {
  /** The camera now (during a transition: where it is heading). */
  getPose(): ViewPose;
  /** Moves the camera to the pose, smoothly when animate is true (the viewport leaves out the motion when the user asked for less of it). */
  setPose(pose: ViewPose, animate: boolean): void;
}

/**
 * What can be isolated in the 3D view: a body, a sketch step, a component or a selection set (screens/main/isolation-model.ts says what each leaves visible). `at`: at
 * one of the places it is shown at, the path of occurrences to it ("i7/i3"); without it at all of them.
 */
export type IsolationTarget = { kind: "body"; id: string; at?: string } | { kind: "sketch"; id: string } | { kind: "component"; id: string; at?: string } | { kind: "set"; id: string };

/**
 * What the isolation commands (view.isolate, view.endIsolation) and selectionSet.select need from the window: the state of the view that is not part of the document.
 * The window provides it while its 3D view exists; without it those commands are unavailable. Nothing here changes the document or makes an undo step.
 */
export interface ViewStateService {
  /** What is isolated now, or null. */
  isolation(): { target: IsolationTarget; label: string } | null;
  /** Isolates the target (replacing an earlier isolation); not_found when the document has no such thing or the set names nothing that exists. */
  isolate(target: IsolationTarget): { ok: true; label: string; changed: boolean } | { ok: false; reason: "not_found" };
  /** Ends the isolation; false when there was none. */
  endIsolation(): boolean;
  /** Makes what the set names the selection of the view; missing counts the things that are gone. */
  selectSet(id: string): { ok: true; selected: number; missing: number } | { ok: false; reason: "not_found" };
}

/** The interactive dialog of the UI that owns the model preview while it is open: the type of the step kind it makes ("extrude"; see steps/). */
export type DialogKind = string;

/** Why a dialog cannot take the model preview now: another dialog holds it, a sketch is open, or an undo group is open (a command waits for the engine, or a gesture is in progress). */
export type ClaimBlock = { kind: "dialog"; dialog: DialogKind } | { kind: "sketch" } | { kind: "gesture" };

/** What an interactive dialog uses to tell the commands that it is open (CommandWorkspace implements it). */
export interface DialogOwner {
  /**
   * Claims the model preview for a dialog. Returns the release function, or null when the dialog must not open now: another
   * dialog is open, a sketch is open, or an undo group is open (a command waits for the engine, or a gesture is in
   * progress); the UI then ignores the input, like any input while the program is busy.
   */
  claimDialog(kind: DialogKind): (() => void) | null;
}

export interface WorkspaceState {
  /** The workspace the window is in: a state of the window, never of the document (screens/main/workspace-lock.ts says what it allows). */
  mode: Workspace;
  /** The id of the open sketch, or null. */
  sketch: string | null;
  /** Where the open sketch lies when it is one on a sheet; its id is `sketch`, which names no step of the timeline then. */
  sheetSketch?: OpenSheetSketch["place"] | undefined;
  /** The interactive dialog that owns the model preview, or null. While one is open, commands answer busy. */
  dialog: DialogKind | null;
  /** Undo and redo as the commands see them (inside a sketch only its own steps). */
  canUndo: boolean;
  canRedo: boolean;
}

interface OpenSketch {
  editor: SketchEditor;
  history: SketchHistory;
  /** Of a sketch on a sheet. */
  sheet: OpenSheetSketch | null;
  off: () => void;
}

export class CommandWorkspace implements DialogOwner {
  private readonly store: DocumentStore;
  private open: OpenSketch | null = null;
  private dialogClaim: { kind: DialogKind } | null = null;
  private shownMode: Workspace = "design";
  private state: WorkspaceState;
  /** The editor the listeners were last told about (a new editor on the same sketch is a change too). */
  private stateEditor: SketchEditor | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly offStore: () => void;
  private fileService: FileService | null = null;
  private cameraService: CameraService | null = null;
  private viewStateService: ViewStateService | null = null;
  private autoConstrainOnFinish: (() => boolean) | null = null;
  private autoConstrainNote: ((count: number) => void) | null = null;

  constructor(store: DocumentStore) {
    this.store = store;
    this.state = this.compute();
    // canUndo and canRedo of the document change with every change of it.
    this.offStore = store.subscribe(() => {
      // The document went back, forward or away under a sketch on a sheet: the drawing is not the one it was opened in any more.
      if (this.open?.sheet?.lost) this.endSheetSketch();
      else this.refresh();
    });
  }

  getState = (): WorkspaceState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The open sketch editor, or null. Stable between changes (usable as a useSyncExternalStore snapshot). */
  get sketch(): SketchEditor | null {
    return this.open?.editor ?? null;
  }

  /** The open sketch when it is one on a sheet of a drawing, or null. */
  get sheetSketch(): OpenSheetSketch | null {
    return this.open?.sheet ?? null;
  }

  /** The document the open sketch is in: for one on a sheet its own, else (also without an open sketch) the document of the window. */
  get sketchStore(): DocumentStore {
    return this.open?.sheet?.store ?? this.store;
  }

  /** The workspace the window is in. */
  get mode(): Workspace {
    return this.shownMode;
  }

  /**
   * Changes the workspace. Leaving the design workspace is refused (false) while something is under way that would change the model
   * afterwards: a dialog, an open sketch or an undo group (claimBlock). Going back to the design workspace always works.
   *
   * A sketch on a sheet belongs to the workspace it is drawn in and ends here, at once and as it is. An edit the engine is still working on is not waited for; who can wait
   * finishes the sketch first (finishSketch).
   */
  setMode(mode: Workspace): boolean {
    if (mode === this.shownMode) return true;
    this.endSheetSketch();
    if (mode !== "design" && this.claimBlock !== null) return false;
    this.shownMode = mode;
    this.refresh();
    return true;
  }

  /** The interactive dialog that owns the model preview, or null. */
  get dialog(): DialogKind | null {
    return this.dialogClaim?.kind ?? null;
  }

  get files(): FileService | null {
    return this.fileService;
  }

  get camera(): CameraService | null {
    return this.cameraService;
  }

  /** What the 3D view shows and where, set by the window while that is not every visible body at its place (an isolation, the exploded view); its answer null: ask the document. */
  renderPlaces: (() => readonly PlacedBody[] | null) | null = null;

  /**
   * How much of the height of the 3D view the frame of the picture takes (0 to 1), set by the window while it draws one; null: all of it. The frame
   * lies in the middle of the view.
   */
  renderShare: number | null = null;

  provideRenderPlaces(places: (() => readonly PlacedBody[] | null) | null): void {
    this.renderPlaces = places;
  }

  /** The same for the frame of a film, which is always 16 : 9, whatever the format of the pictures. */
  filmShare: number | null = null;

  provideRenderShare(share: number | null, filmShare: number | null = share): void {
    this.renderShare = share;
    this.filmShare = filmShare;
  }

  /** What a film is made with besides what the view shows: where its animations come from and the name of the project. */
  filmContext: (() => { motion: FilmView["motion"]; project: string }) | null = null;

  provideFilmContext(context: (() => { motion: FilmView["motion"]; project: string }) | null): void {
    this.filmContext = context;
  }

  get viewState(): ViewStateService | null {
    return this.viewStateService;
  }

  /** Sets (or removes, with null) the view state the isolation commands use. */
  provideViewState(service: ViewStateService | null): void {
    this.viewStateService = service;
    this.refresh();
  }

  /** Sets (or removes, with null) the camera the view commands use. */
  provideCamera(service: CameraService | null): void {
    this.cameraService = service;
    this.refresh();
  }

  /** Sets (or removes, with null) the file service the file commands use. */
  provideFiles(service: FileService | null): void {
    this.fileService = service;
    this.refresh();
  }

  /**
   * Sets (or removes, with null) the answer to "does finishing a sketch set its constraints first?": the setting "Beim Beenden Abhängigkeiten
   * automatisch setzen" of the settings dialog, read at every finish so a change applies at once. Without it finishing never sets any.
   */
  provideAutoConstrainOnFinish(get: (() => boolean) | null): void {
    this.autoConstrainOnFinish = get;
  }

  /**
   * Sets (or removes, with null) the listener told how many constraints finishing a sketch set by itself (only called for a count above zero),
   * so the window can say it in the status bar. The listener changes nothing in the document.
   */
  provideAutoConstrainNote(listener: ((count: number) => void) | null): void {
    this.autoConstrainNote = listener;
  }

  /**
   * Makes an open sketch editor the workspace's sketch; its undo starts at this moment. Replaces an earlier one without
   * finishing it (the sketch commands never do that: sketch.create and sketch.edit need no open sketch). `sheet`: the sketch lies on
   * a sheet of a drawing, and its undo is that of its own document.
   */
  attachSketch(editor: SketchEditor, sheet: OpenSheetSketch | null = null): void {
    this.release();
    const history = sheet?.history ?? new SketchHistory(this.store);
    this.open = { editor, history, sheet, off: history.subscribe(() => this.refresh()) };
    this.refresh();
  }

  /** Ends a sketch on a sheet without waiting for anything; nothing happens when none is open. */
  private endSheetSketch(): void {
    const open = this.open;
    if (!open?.sheet) return;
    this.detachSketch();
    open.editor.finish().catch((error: unknown) => console.warn("The editor of the sketch on the sheet did not end properly.", error));
  }

  /** Forgets the sketch editor without finishing it (after it was finished elsewhere). */
  detachSketch(): void {
    this.release();
    this.refresh();
  }

  /**
   * Finishes the open sketch and forgets it: what sketch.finish does, and what the file flow does before another document
   * replaces this one. Does nothing without an open sketch. The editor is forgotten even when finishing throws.
   *
   * With the setting "set constraints automatically when finishing" the command of that name runs first, as an undo step of its own (the
   * document's undo takes it back after the sketch is finished). Whatever it cannot do (the engine did not answer, nothing fits) never keeps the
   * sketch from being finished: it is logged and finishing goes on.
   *
   * auto: false leaves that step out. The file flow passes it when another document is about to replace this one: the sketch is thrown away
   * with it, so constraints set on it would be work (and a status line "n constraints set") for a document nobody sees any more.
   */
  async finishSketch(options: { auto?: boolean } = {}): Promise<SketchEditor | null> {
    const open = this.open;
    if (!open) return null;
    try {
      if (options.auto !== false) await this.autoConstrainBeforeFinish(open.editor);
      await open.editor.finish();
    } finally {
      // A sketch attached while this one was finishing stays.
      if (this.open === open) this.detachSketch();
    }
    return open.editor;
  }

  private async autoConstrainBeforeFinish(editor: SketchEditor): Promise<void> {
    if (!this.autoConstrainOnFinish?.()) return;
    try {
      // While a gesture's undo group is open (a dimension value box) the step joins that group: this method cannot close a group it does not own.
      const outcome = await autoConstrainSketch(editor);
      if (!outcome.ok) console.warn("The constraints could not be set automatically before the sketch was finished.", outcome);
      else if (outcome.added.length > 0) this.autoConstrainNote?.(outcome.added.length);
    } catch (error) {
      console.warn("The constraints could not be set automatically before the sketch was finished.", error);
    }
  }

  /** What keeps a dialog from taking the model preview now (the first of: a dialog, a sketch, an undo group), or null when nothing does. */
  get claimBlock(): ClaimBlock | null {
    if (this.dialogClaim) return { kind: "dialog", dialog: this.dialogClaim.kind };
    if (this.open) return { kind: "sketch" };
    if (this.store.grouping) return { kind: "gesture" };
    return null;
  }

  claimDialog(kind: DialogKind): (() => void) | null {
    // Only the design workspace changes the model: no dialog that would gets the preview anywhere else.
    if (!workspaceOpensDialog(this.shownMode, kind) || this.claimBlock !== null) return null;
    const claim = { kind };
    this.dialogClaim = claim;
    this.refresh();
    return () => {
      if (this.dialogClaim !== claim) return;
      this.dialogClaim = null;
      this.refresh();
    };
  }

  get canUndo(): boolean {
    return this.open ? this.open.history.getState().canUndo : this.store.canUndo;
  }

  get canRedo(): boolean {
    return this.open ? this.open.history.getState().canRedo : this.store.canRedo;
  }

  undo(): boolean {
    const done = this.open ? this.open.history.undo() : this.store.undo();
    this.refresh();
    return done;
  }

  redo(): boolean {
    const done = this.open ? this.open.history.redo() : this.store.redo();
    this.refresh();
    return done;
  }

  dispose(): void {
    this.release();
    this.dialogClaim = null;
    this.offStore();
    this.listeners.clear();
  }

  private release(): void {
    const open = this.open;
    if (!open) return;
    this.open = null;
    open.off();
    open.history.dispose();
    open.sheet?.close();
  }

  private compute(): WorkspaceState {
    return { mode: this.shownMode, sketch: this.open?.editor.sketchId ?? null, sheetSketch: this.open?.sheet?.place, dialog: this.dialog, canUndo: this.canUndo, canRedo: this.canRedo };
  }

  private refresh(): void {
    const next = this.compute();
    const s = this.state;
    const editor = this.sketch;
    if (editor === this.stateEditor && next.mode === s.mode && next.sketch === s.sketch && next.dialog === s.dialog && next.canUndo === s.canUndo && next.canRedo === s.canRedo) return;
    this.state = next;
    this.stateEditor = editor;
    for (const l of [...this.listeners]) l();
  }
}
