// The coil command as a small state machine, independent of React and of the 3D view (so it can be tested with a made-up model):
//
//   idle --begin(plane)--> dialog     idle --edit(step)--> dialog (an existing step)
//   dialog --confirm (OK)--> idle, ONE undo step     dialog --cancel--> idle, nothing changed
//
// The dialog opens at once on the plane that was chosen (an origin plane unless the selection says otherwise); another plane is chosen by a
// click in the view while it is open. The values go to the CoilEditor, which previews them through the engine (latest value wins) and commits
// them as one undo step. This class adds what the dialog needs around it: the form (the text of every field), its reading (errors per field,
// shown once a field was touched or OK was tried), the failure to show (a refused preview, a refused OK, an engine that did not answer).
//
// While the command runs it holds the model preview: it claims it from the command workspace (DialogOwner), so the commands answer busy
// instead of replacing the preview or committing under the open dialog, and it does not start while the workspace refuses the claim.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { CoilFeature, DocumentSettings, PlaneRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { CoilEditor, CoilInvalid, CoilView } from "./coil-editor.ts";
import { featureFromForm, formFromFeature, readForm, startForm, type CoilFieldId, type CoilForm, type CoilReading, type CoilSection, type CoilType } from "./coil-form.ts";
import type { FeatureOperation } from "../../ui/feature-dialog/types.ts";

/** What the command needs to make editors: a new coil on a plane and the editor of an existing step. */
export interface CoilModelApi {
  startCoil(plane: PlaneRef): CoilEditor;
  editCoil(featureId: string): CoilEditor;
}

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CoilFailure =
  /** The engine computed the preview and the step failed (turns that run into each other, no valid solid ...). */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer (crash, restart, time limit). The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The command itself cannot do this (a programming error of the caller). */
  | { kind: "invalid"; message: string };

export interface CoilState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  bodyId: string | null;
  form: CoilForm | null;
  /** The form read as values: the error of a field shows once the field was touched (see `touched`). */
  reading: CoilReading | null;
  /** The fields the user has typed in, plus the ones OK was tried with: only those show their error. */
  touched: readonly string[];
  /** The plane of the coil is gone from the model (a face an earlier step removed): the dialog says so. */
  invalid: CoilInvalid | null;
  pending: boolean;
  confirming: boolean;
  failure: CoilFailure | null;
}

export interface CommittedCoil {
  featureId: string;
  bodyId: string;
  mode: "create" | "edit";
}

export interface CoilCommandOptions {
  /** The decimal comma of the language. */
  decimalComma: boolean;
  /** The document settings now (read at every use). */
  settings: () => DocumentSettings;
  /** The names a formula of a field may use: the document's, with this field of this step as the value being edited. */
  scope?: (featureId: string | null, field: CoilFieldId) => NameScope | undefined;
  /** The coil was committed (one undo step). */
  onCommitted?: (step: CommittedCoil) => void;
}

const idleState: CoilState = {
  phase: "idle",
  mode: "create",
  featureId: null,
  name: null,
  bodyId: null,
  form: null,
  reading: null,
  touched: [],
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
};

function sameFailure(a: CoilFailure | null, b: CoilFailure | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "preview":
    case "rejected":
      return a.problem === (b as typeof a).problem;
    case "engine":
      return a.error === (b as typeof a).error;
    case "invalid":
      return a.message === (b as typeof a).message;
  }
}

/** The text fields of the form, by the id the dialog uses. */
export type CoilTextField = "centerX" | "centerY" | "diameter" | "revolutions" | "height" | "pitch" | "angle" | "sectionSize";

export class CoilCommand {
  private state: CoilState = idleState;
  private editor: CoilEditor | null = null;
  private base: CoilFeature | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly model: CoilModelApi;
  private options: CoilCommandOptions;
  private readonly dialogs: DialogOwner | null;
  private releaseDialog: (() => void) | null = null;
  /** The failure of the last OK, kept until the user changes something. */
  private refused: CoilFailure | null = null;

  /** dialogs: where the command claims the model preview while it runs (absent: it claims nothing, for tests of the form alone). */
  constructor(model: CoilModelApi, options: CoilCommandOptions, dialogs?: DialogOwner) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs ?? null;
  }

  /** Replaces the options (the language changed, or the owner of the command has a new handler). */
  configure(options: CoilCommandOptions): void {
    this.options = options;
  }

  getState = (): CoilState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /** Starts a new coil on the plane: the dialog opens at once with the start values, previewed. */
  begin(plane: PlaneRef): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.refused = null;
    let editor: CoilEditor;
    try {
      editor = this.model.startCoil(plane);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    this.open(editor, "create");
  }

  /** Opens an existing coil for editing, with the values it has. */
  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.refused = null;
    let editor: CoilEditor;
    try {
      editor = this.model.editCoil(featureId);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    this.open(editor, "edit");
  }

  private open(editor: CoilEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    this.unsubscribe = editor.subscribe(() => this.refresh());
    const feature = editor.getValues().feature;
    this.base = feature;
    const settings = this.options.settings();
    const form = formFromFeature(feature, settings, this.options.decimalComma);
    this.set({ ...idleState, phase: "dialog", mode, featureId: feature.id, name: feature.name, bodyId: feature.body, form, reading: this.read(form, feature.id), touched: [] });
    this.refresh();
  }

  /** OK. Does nothing while a value is not valid; otherwise commits one undo step or shows why not. */
  async confirm(): Promise<EditOutcome | null> {
    const s = this.state;
    const editor = this.editor;
    if (s.phase !== "dialog" || !editor || !s.form || s.confirming) return null;
    if (!s.reading?.ok || s.invalid !== null) {
      // A try with a value that is not valid shows what is wrong with every field.
      this.set({ touched: ["centerX", "centerY", "diameter", "revolutions", "height", "pitch", "angle", "sectionSize"] });
      return null;
    }
    this.set({ confirming: true });
    const outcome = await editor.commit();
    if (this.editor !== editor) return outcome; // cancelled while waiting
    if (outcome.ok) {
      const view = editor.getView();
      const done: CommittedCoil = { featureId: view.featureId, bodyId: view.bodyId, mode: this.state.mode };
      this.detach(false);
      this.set({ ...idleState });
      this.options.onCommitted?.(done);
      return outcome;
    }
    this.refused =
      outcome.reason === "rejected"
        ? { kind: "rejected", problem: outcome.problem }
        : outcome.reason === "engine"
          ? { kind: "engine", error: outcome.error }
          : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false });
    this.refresh();
    return outcome;
  }

  /** Cancel, Esc or the corner button: nothing is committed and the preview disappears. */
  cancel(): void {
    if (this.state.phase === "idle") return;
    this.detach(true);
    this.refused = null;
    this.set({ ...idleState });
  }

  /** The window goes away (or the model is replaced): a running command is cancelled. The command can be used again afterwards. */
  dispose(): void {
    if (this.state.phase !== "idle") this.cancel();
  }

  /** The engine is ready again (after a restart): a preview that did not come is asked for once more. */
  engineReady(): void {
    if (this.editor?.getView().error) this.send();
  }

  // ------------------------------------------------------------------------------------------------ the form

  /** The user typed in a field (every keystroke): a valid form is previewed, the last valid one stays shown otherwise. */
  setText(field: CoilTextField, text: string): void {
    this.change((form) => ({ ...form, [field]: text }), field);
  }

  setType(coilType: CoilType): void {
    this.change((form) => ({ ...form, coilType }));
  }

  setSection(section: CoilSection): void {
    this.change((form) => ({ ...form, section }));
  }

  setReversed(reversed: boolean): void {
    this.change((form) => ({ ...form, reversed }));
  }

  /** The plane of the coil: another origin plane or a flat face. The centre keeps its numbers (they are in the new plane's frame from now on). */
  setPlane(plane: PlaneRef): void {
    this.change((form) => ({ ...form, plane }));
  }

  setOperation(operation: FeatureOperation): void {
    this.change((form) => ({ ...form, operation, targets: operation === "newBody" ? [] : form.targets }));
  }

  setTargets(targets: readonly string[]): void {
    this.change((form) => ({ ...form, targets }));
  }

  /** The start values of the form are the ones of a new coil on the chosen plane (used by tests and by the plane change of a new step). */
  resetTo(plane: PlaneRef): void {
    const s = this.state;
    if (s.phase !== "dialog" || !s.form) return;
    this.change(() => startForm(plane, this.options.settings(), this.options.decimalComma));
  }

  // ------------------------------------------------------------------------------------------------ internals

  private change(update: (form: CoilForm) => CoilForm, touched?: string): void {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !s.form) return;
    this.refused = null;
    const form = update(s.form);
    this.set({
      form,
      reading: this.read(form, s.featureId),
      touched: touched && !s.touched.includes(touched) ? [...s.touched, touched] : s.touched,
      failure: null,
    });
    this.send();
    this.refresh();
  }

  private read(form: CoilForm, featureId: string | null): CoilReading {
    const scope = this.options.scope;
    return readForm(form, { settings: this.options.settings(), decimalComma: this.options.decimalComma, ...(scope ? { scope: (field: CoilFieldId) => scope(featureId, field) } : {}) });
  }

  /** Sends the values to the editor when the form reads: otherwise the last valid values stay in the preview. */
  private send(): void {
    const s = this.state;
    const editor = this.editor;
    if (!editor || !s.form || !s.reading?.ok || !this.base) return;
    editor.set({ feature: featureFromForm(this.base, s.form, s.reading), targets: s.form.targets });
  }

  private detach(cancelEditor: boolean): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    const editor = this.editor;
    this.editor = null;
    this.base = null;
    if (editor && cancelEditor) editor.cancel();
  }

  /** Takes what the editor knows (pending, the step's outcome, an engine error, why the values are invalid) into the state. */
  private refresh(): void {
    const editor = this.editor;
    if (!editor) return;
    const view: CoilView = editor.getView();
    const s = this.state;
    let failure: CoilFailure | null = this.refused;
    if (!failure) {
      if (view.error) failure = { kind: "engine", error: view.error };
      // A refused preview is shown once the answer to the current values is in (not for the answer to an older value).
      else if (!view.pending && view.step?.state === "error" && view.step.problem && s.reading?.ok && !view.invalid) failure = { kind: "preview", problem: view.step.problem };
    }
    if (sameFailure(failure, s.failure)) failure = s.failure;
    const invalid = view.invalid ?? null;
    if (s.pending !== view.pending || failure !== s.failure || invalid !== s.invalid || s.bodyId !== view.bodyId || s.name !== view.name) {
      this.set({ pending: view.pending, failure, invalid, bodyId: view.bodyId, name: view.name });
    }
  }

  private set(patch: Partial<CoilState>): void {
    this.state = { ...this.state, ...patch };
    // Back to idle (OK, Cancel, dispose): the preview belongs to nobody again, before the listeners hear of it.
    if (this.state.phase === "idle") this.unclaim();
    for (const l of [...this.listeners]) l();
  }

  /** Claims the model preview for this run; false when the workspace refuses it (the input is ignored then). */
  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("coil");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
