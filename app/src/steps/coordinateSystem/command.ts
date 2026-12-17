// The coordinate system command as a small state machine, independent of React and of the 3D view:
//
//   idle --begin--> dialog (a new step; its references are chosen in the view while the dialog is open)
//   idle --edit(step)--> dialog (an existing step)
//   dialog --confirm (OK)--> idle, ONE undo step      dialog --cancel--> idle, nothing changed
//
// While it runs it holds the model preview in the command workspace (DialogOwner), so other commands answer busy instead of replacing the
// preview under the open dialog; it does not start while the workspace refuses the claim (a sketch is open, a command waits for the engine).
import type { DialogOwner } from "../../commands/workspace.ts";
import type { CoordinateSystemFeature, GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { newStepBase, nextNumber } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/editors.ts";
import { definitionOf, draftOf, START_DRAFT, type CoordinateSystemDraft, type CoordinateSystemWay, type RefField } from "./draft.ts";
import { CoordinateSystemEditor, EMPTY_VIEW, type CoordinateSystemView } from "./editor.ts";

/** Why OK did not work: the engine refused the step, did not answer, or the values are no step. */
export type CoordinateSystemFailure = { kind: "rejected"; problem: Problem } | { kind: "engine"; error: Error } | { kind: "invalid"; message: string };

export interface CoordinateSystemState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  draft: CoordinateSystemDraft;
  /** The field the user aimed the next click at (its button); null: the first one that is empty. */
  aimed: RefField | null;
  view: CoordinateSystemView;
  /** OK was pressed and the answer has not come yet. */
  confirming: boolean;
  failure: CoordinateSystemFailure | null;
}

export interface CoordinateSystemCommandOptions {
  /** The default name of a new step ("Koordinatensystem{n}"). */
  defaultName: (n: number) => string;
  onCommitted?: (featureId: string) => void;
}

const IDLE: CoordinateSystemState = { phase: "idle", mode: "create", featureId: null, name: null, draft: START_DRAFT, aimed: null, view: EMPTY_VIEW, confirming: false, failure: null };

export class CoordinateSystemCommand {
  private state: CoordinateSystemState = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly model: HalfCubeModel;
  private options: CoordinateSystemCommandOptions;
  private readonly dialogs: DialogOwner | null;
  private editor: CoordinateSystemEditor | null = null;
  private offEditor: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  /** The step being edited, as the document had it (eye, component and switch stay). */
  private base: CoordinateSystemFeature | null = null;

  constructor(model: HalfCubeModel, options: CoordinateSystemCommandOptions, dialogs: DialogOwner | null = null) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs;
  }

  configure(options: CoordinateSystemCommandOptions): void {
    this.options = options;
  }

  getState = (): CoordinateSystemState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  /** A new coordinate system; its references are chosen in the view. */
  begin(): void {
    if (this.active || !this.claim()) return;
    this.open(null, START_DRAFT);
  }

  /** Opens an existing coordinate system; throws when the document has none of that id. */
  edit(featureId: string): void {
    if (this.active) return;
    const found = this.model.document.getSnapshot().timeline.find((f) => f.id === featureId);
    if (found?.type !== "coordinateSystem") throw new Error(`The document has no coordinate system "${featureId}".`);
    if (!this.claim()) return;
    this.open(found, draftOf(found.definition));
  }

  setWay(way: CoordinateSystemWay): void {
    if (way !== this.state.draft.way) this.change({ way });
  }

  /** A reference chosen in the view, or taken out with null. */
  setRef(field: RefField, geom: GeomRef | null): void {
    const refs = { ...this.state.draft.refs };
    if (geom) refs[field] = geom;
    else delete refs[field];
    // The next click goes on to the first empty field; a field that was just emptied is the one to choose again.
    this.change({ refs }, geom ? null : field);
  }

  setSecond(second: "y" | "z"): void {
    if (second !== this.state.draft.second) this.change({ second });
  }

  setFlipX(flipX: boolean): void {
    this.change({ flipX });
  }

  setFlipSecond(flipSecond: boolean): void {
    this.change({ flipSecond });
  }

  /** The user aimed the next click at a field (its button). */
  activate(field: RefField): void {
    if (this.active) this.set({ aimed: field });
  }

  async confirm(): Promise<boolean> {
    const editor = this.editor;
    if (!editor || this.state.confirming) return false;
    this.set({ confirming: true, failure: null });
    const outcome = await editor.commit();
    if (editor !== this.editor) return false;
    if (outcome.ok) {
      this.close();
      this.options.onCommitted?.(editor.featureId);
      return true;
    }
    this.set({
      confirming: false,
      failure: outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message },
    });
    return false;
  }

  cancel(): void {
    if (!this.active) return;
    this.editor?.cancel();
    this.close();
  }

  /** After an engine restart the preview that did not come is asked for again. */
  engineReady(): void {
    if (this.state.view.error) this.editor?.set(this.feature());
  }

  dispose(): void {
    this.cancel();
  }

  /** The step the current values make, or null while a reference is missing. */
  feature(): CoordinateSystemFeature | null {
    const { featureId, name, draft } = this.state;
    const definition = definitionOf(draft);
    if (featureId === null || name === null || definition === null) return null;
    const base = this.base;
    return base ? { ...base, definition } : { id: featureId, type: "coordinateSystem", name, ...newStepBase(this.model.document), visible: true, definition };
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** New values: a failure of OK belongs to the old ones. */
  private change(patch: Partial<CoordinateSystemDraft>, aimed: RefField | null = this.state.aimed): void {
    if (!this.active) return;
    this.set({ draft: { ...this.state.draft, ...patch }, aimed, failure: null });
    this.editor?.set(this.feature());
  }

  /** Opens the dialog under the claim just taken; a failure to open gives the claim back. */
  private open(base: CoordinateSystemFeature | null, draft: CoordinateSystemDraft): void {
    const store = this.model.document;
    try {
      const featureId = base?.id ?? store.newId("f");
      const name = base?.name ?? this.options.defaultName(nextNumber(store.getSnapshot(), "coordinateSystem"));
      this.base = base;
      this.state = { ...IDLE, phase: "dialog", mode: base ? "edit" : "create", featureId, name, draft };
      const editor = new CoordinateSystemEditor(this.model, featureId, base !== null, this.feature());
      this.editor = editor;
      this.offEditor = editor.subscribe(() => this.set({ view: editor.getView() }));
      this.set({ view: editor.getView() });
    } catch (error) {
      this.close();
      throw error;
    }
  }

  private close(): void {
    this.offEditor?.();
    this.offEditor = null;
    this.editor = null;
    this.base = null;
    this.releaseDialog?.();
    this.releaseDialog = null;
    this.state = IDLE;
    this.emit();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("coordinateSystem");
    return this.releaseDialog !== null;
  }

  private set(patch: Partial<CoordinateSystemState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
