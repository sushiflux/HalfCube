// The 3D curve command as a small state machine, independent of React and of the 3D view:
//
//   idle --begin--> dialog (a new step; its sources are chosen in the view while the dialog is open)
//   idle --edit(step)--> dialog (an existing step)
//   dialog --confirm (OK)--> idle, ONE undo step      dialog --cancel--> idle, nothing changed
//
// While it runs it holds the model preview in the command workspace (DialogOwner), so other commands answer busy instead of replacing the
// preview under the open dialog; it does not start while the workspace refuses the claim (a sketch is open, a command waits for the engine).
import type { DialogOwner } from "../../commands/workspace.ts";
import type { Curve3dFeature, Curve3dSurfaceRef, GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { newStepBase, nextNumber } from "../../model/doc-edit.ts";
import type { HalfCubeModel } from "../../model/editors.ts";
import { definitionOf, draftOf, isListField, START_DRAFT, type Curve3dDraft, type Curve3dKind, type ProjectionDirection, type RefField } from "./draft.ts";
import { Curve3dEditor, EMPTY_VIEW, type Curve3dView } from "./editor.ts";

/** Why OK did not work: the engine refused the step, did not answer, or the values are no step. */
export type Curve3dFailure = { kind: "rejected"; problem: Problem } | { kind: "engine"; error: Error } | { kind: "invalid"; message: string };

export interface Curve3dState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  draft: Curve3dDraft;
  /** The field the user aimed the next click at (its button); null: the first one that still needs a source. */
  aimed: RefField | null;
  view: Curve3dView;
  /** OK was pressed and the answer has not come yet. */
  confirming: boolean;
  failure: Curve3dFailure | null;
}

export interface Curve3dCommandOptions {
  /** The default name of a new step by its kind ("Schnittkurve{n}", "Projektion{n}", "Kantenkurve{n}", "Raumkurve{n}"). */
  defaultName: (kind: Curve3dKind, n: number) => string;
  onCommitted?: (featureId: string) => void;
}

const IDLE: Curve3dState = { phase: "idle", mode: "create", featureId: null, name: null, draft: START_DRAFT, aimed: null, view: EMPTY_VIEW, confirming: false, failure: null };

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export class Curve3dCommand {
  private state: Curve3dState = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly model: HalfCubeModel;
  private options: Curve3dCommandOptions;
  private readonly dialogs: DialogOwner | null;
  private editor: Curve3dEditor | null = null;
  private offEditor: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  /** The step being edited, as the document had it (eye, component and switch stay). */
  private base: Curve3dFeature | null = null;
  /** The name of a new step was typed by nobody: it follows the kind (Schnittkurve1 becomes Projektion1 when the kind changes). */
  private nameFollowsKind = false;

  constructor(model: HalfCubeModel, options: Curve3dCommandOptions, dialogs: DialogOwner | null = null) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs;
  }

  configure(options: Curve3dCommandOptions): void {
    this.options = options;
  }

  getState = (): Curve3dState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  /** A new 3D curve; its sources are chosen in the view. */
  begin(kind: Curve3dKind = START_DRAFT.kind): void {
    if (this.active || !this.claim()) return;
    this.open(null, { ...START_DRAFT, kind });
  }

  /** Opens an existing 3D curve; throws when the document has none of that id. */
  edit(featureId: string): void {
    if (this.active) return;
    const found = this.model.document.getSnapshot().timeline.find((f) => f.id === featureId);
    if (found?.type !== "curve3d") throw new Error(`The document has no 3D curve "${featureId}".`);
    if (!this.claim()) return;
    this.open(found, draftOf(found.definition));
  }

  setKind(kind: Curve3dKind): void {
    if (kind === this.state.draft.kind || !this.active) return;
    if (this.nameFollowsKind) this.state = { ...this.state, name: this.newName(kind) };
    this.change({ kind }, null);
  }

  /**
   * A source chosen in the view for a field. A single source (a surface) is replaced, or taken out when it is clicked again; a list takes one more,
   * or loses one that is clicked again (the order of the clicks is the order of the list: the links of a chain, the points of a curve).
   */
  pick(field: RefField, source: GeomRef | Curve3dSurfaceRef): void {
    const { draft } = this.state;
    if (!isListField(field)) {
      const surface = source as Curve3dSurfaceRef;
      const taken = same(draft[field], surface);
      const patch: Partial<Curve3dDraft> = taken ? { [field]: undefined } : { [field]: surface };
      // Clicked again: the field is the one to choose again; otherwise the next click goes on to the next field that needs a source.
      this.change(patch, taken ? field : null);
      return;
    }
    const list = draft[field];
    const at = list.findIndex((r) => same(r, source));
    const next = at >= 0 ? list.filter((_, i) => i !== at) : [...list, source as GeomRef];
    // A list keeps the aim it has: the user goes on adding to it.
    this.change({ [field]: next });
  }

  /** Empties a field (the cross of its chip). */
  clear(field: RefField): void {
    if (!isListField(field)) this.change({ [field]: undefined }, field);
    else this.change({ [field]: [] }, field);
  }

  setDirection(direction: ProjectionDirection): void {
    if (direction !== this.state.draft.direction) this.change({ direction });
  }

  setClosed(closed: boolean): void {
    if (closed !== this.state.draft.closed) this.change({ closed });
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

  /** The step the current values make, or null while a source is missing. */
  feature(): Curve3dFeature | null {
    const { featureId, name, draft } = this.state;
    const definition = definitionOf(draft);
    if (featureId === null || name === null || definition === null) return null;
    const base = this.base;
    return base ? { ...base, definition } : { id: featureId, type: "curve3d", name, ...newStepBase(this.model.document), visible: true, definition };
  }

  // ------------------------------------------------------------------------------------------------ internals

  private newName(kind: Curve3dKind): string {
    // The number counts the 3D curves of the document, whatever their kind (Schnittkurve1, then Projektion2).
    return this.options.defaultName(kind, nextNumber(this.model.document.getSnapshot(), "curve3d"));
  }

  /** New values: a failure of OK belongs to the old ones. */
  private change(patch: Partial<Curve3dDraft>, aimed: RefField | null = this.state.aimed): void {
    if (!this.active) return;
    const draft = { ...this.state.draft, ...patch };
    // A field set to undefined is taken out, so the draft never holds a key without a value.
    for (const key of ["first", "second"] as const) if (draft[key] === undefined) delete draft[key];
    this.set({ draft, aimed, failure: null });
    this.editor?.set(this.feature());
  }

  /** Opens the dialog under the claim just taken; a failure to open gives the claim back. */
  private open(base: Curve3dFeature | null, draft: Curve3dDraft): void {
    const store = this.model.document;
    try {
      const featureId = base?.id ?? store.newId("f");
      this.nameFollowsKind = base === null;
      const name = base?.name ?? this.newName(draft.kind);
      this.base = base;
      this.state = { ...IDLE, phase: "dialog", mode: base ? "edit" : "create", featureId, name, draft };
      const editor = new Curve3dEditor(this.model, featureId, base !== null, this.feature());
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
    this.releaseDialog ??= this.dialogs.claimDialog("curve3d");
    return this.releaseDialog !== null;
  }

  private set(patch: Partial<Curve3dState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
