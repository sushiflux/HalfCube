// The pipe command as a small state machine, independent of React and of the 3D view (so it can be tested with a made-up model):
//
//   idle --begin(seed?)--> dialog     idle --edit(step)--> dialog (an existing step)
//   dialog --confirm (OK)--> idle, ONE undo step     dialog --cancel--> idle, nothing changed
//
// The dialog opens at once; the path is chosen by clicks on sketch curves and body edges in the view while it is open (steps/common/chain-pick.ts
// decides what a click does to the chain). The values go to the PipeEditor, which previews them through the engine (latest value wins) and
// commits them as one undo step. This class adds what the dialog needs around it: the form (the text of every field), its reading (errors per
// field, shown once a field was touched or OK was tried), the failure to show (a refused preview, a refused OK, an engine that did not answer).
//
// While the command runs it holds the model preview: it claims it from the command workspace (DialogOwner), so the commands answer busy
// instead of replacing the preview or committing under the open dialog, and it does not start while the workspace refuses the claim.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, PipeFeature } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { FeatureOperation } from "../../ui/feature-dialog/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainClick, chainMove, chainOf, chainRemoveAt, type ChainRef, type ChainRefusal, type ChainWorld } from "../common/chain-pick.ts";
import type { PipeEditor, PipeInvalid, PipeView } from "./pipe-editor.ts";
import { featureFromForm, formFromFeature, readForm, type PipeFieldId, type PipeForm, type PipeReading, type PipeSection } from "./pipe-form.ts";

/** What the command needs to make editors: a new pipe (with the path chosen so far) and the editor of an existing step. */
export interface PipeModelApi {
  startPipe(path: readonly ChainRef[]): PipeEditor;
  editPipe(featureId: string): PipeEditor;
}

/** Why the dialog shows a message instead of (or next to) the preview. */
export type PipeFailure =
  /** The engine computed the preview and the step failed (a path the section cannot follow, no valid solid ...). */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer (crash, restart, time limit). The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The command itself cannot do this (a programming error of the caller). */
  | { kind: "invalid"; message: string };

export interface PipeState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  bodyId: string | null;
  form: PipeForm | null;
  /** The form read as values: the error of a field shows once the field was touched (see `touched`). */
  reading: PipeReading | null;
  /** The fields the user has typed in, plus the ones OK was tried with: only those show their error. */
  touched: readonly string[];
  invalid: PipeInvalid | null;
  pending: boolean;
  confirming: boolean;
  failure: PipeFailure | null;
}

export interface CommittedPipe {
  featureId: string;
  bodyId: string;
  mode: "create" | "edit";
}

export interface PipeCommandOptions {
  /** The decimal comma of the language. */
  decimalComma: boolean;
  /** The document settings now (read at every use). */
  settings: () => DocumentSettings;
  /** The names a formula of a field may use: the document's, with this field of this step as the value being edited. */
  scope?: (featureId: string | null, field: PipeFieldId) => NameScope | undefined;
  /** The pipe was committed (one undo step). */
  onCommitted?: (step: CommittedPipe) => void;
}

/** What a click on a curve or an edge did to the path: it joined, left, or was refused for this reason. */
export type PathResult = "added" | "removed" | ChainRefusal;

const idleState: PipeState = {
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

function sameFailure(a: PipeFailure | null, b: PipeFailure | null): boolean {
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

export class PipeCommand {
  private state: PipeState = idleState;
  private editor: PipeEditor | null = null;
  private base: PipeFeature | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly model: PipeModelApi;
  private options: PipeCommandOptions;
  private readonly dialogs: DialogOwner | null;
  private releaseDialog: (() => void) | null = null;
  /** The failure of the last OK, kept until the user changes something. */
  private refused: PipeFailure | null = null;

  /** dialogs: where the command claims the model preview while it runs (absent: it claims nothing, for tests of the form alone). */
  constructor(model: PipeModelApi, options: PipeCommandOptions, dialogs?: DialogOwner) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs ?? null;
  }

  /** Replaces the options (the language changed, or the owner of the command has a new handler). */
  configure(options: PipeCommandOptions): void {
    this.options = options;
  }

  getState = (): PipeState => this.state;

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

  /** Starts a new pipe: the dialog opens at once with the start values; a path chosen beforehand (a selection) is taken over. */
  begin(path: readonly ChainRef[] = []): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.refused = null;
    let editor: PipeEditor;
    try {
      editor = this.model.startPipe(path);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    this.open(editor, "create");
  }

  /** Opens an existing pipe for editing, with the values it has. */
  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.refused = null;
    let editor: PipeEditor;
    try {
      editor = this.model.editPipe(featureId);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    this.open(editor, "edit");
  }

  private open(editor: PipeEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    this.unsubscribe = editor.subscribe(() => this.refresh());
    const feature = editor.getValues().feature;
    this.base = feature;
    const form = formFromFeature(feature, this.options.settings(), this.options.decimalComma);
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
      this.set({ touched: ["sectionSize", "wall"] });
      return null;
    }
    this.set({ confirming: true });
    const outcome = await editor.commit();
    if (this.editor !== editor) return outcome; // cancelled while waiting
    if (outcome.ok) {
      const view = editor.getView();
      const done: CommittedPipe = { featureId: view.featureId, bodyId: view.bodyId, mode: this.state.mode };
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
  setText(field: PipeFieldId, text: string): void {
    this.change((form) => ({ ...form, [field]: text }), field);
  }

  setSection(section: PipeSection): void {
    this.change((form) => ({ ...form, section }));
  }

  setHollow(hollow: boolean): void {
    this.change((form) => ({ ...form, hollow }), hollow ? "wall" : undefined);
  }

  setOperation(operation: FeatureOperation): void {
    this.change((form) => ({ ...form, operation, targets: operation === "newBody" ? [] : form.targets }));
  }

  setTargets(targets: readonly string[]): void {
    this.change((form) => ({ ...form, targets }));
  }

  // ------------------------------------------------------------------------------------------------ the path

  /** A click on a curve of a sketch or an edge of a body: it joins the end of the path, or leaves it when it is part of it (chain-pick.ts). */
  clickPath(ref: EntityRef, world: ChainWorld): PathResult {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !s.form) return "notUsable";
    const click = chainClick(ref, world, chainOf(s.form.path));
    if ("refusal" in click) return click.refusal;
    this.change((form) => ({ ...form, path: click.chain }));
    return click.change;
  }

  setPath(path: readonly ChainRef[]): void {
    this.change((form) => ({ ...form, path: [...path] }));
  }

  removePathAt(index: number): void {
    this.setPath(chainRemoveAt(chainOf(this.state.form?.path ?? []), index));
  }

  movePath(from: number, to: number): void {
    this.setPath(chainMove(chainOf(this.state.form?.path ?? []), from, to));
  }

  clearPath(): void {
    this.setPath([]);
  }

  // ------------------------------------------------------------------------------------------------ internals

  private change(update: (form: PipeForm) => PipeForm, touched?: string): void {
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

  private read(form: PipeForm, featureId: string | null): PipeReading {
    const scope = this.options.scope;
    return readForm(form, { settings: this.options.settings(), decimalComma: this.options.decimalComma, ...(scope ? { scope: (field: PipeFieldId) => scope(featureId, field) } : {}) });
  }

  /** Sends the values to the editor when the form reads; otherwise the preview pauses and the committed model shows. */
  private send(): void {
    const s = this.state;
    const editor = this.editor;
    if (!editor || !s.form || !this.base) return;
    if (!s.reading?.ok) {
      editor.pause();
      return;
    }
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
    const view: PipeView = editor.getView();
    const s = this.state;
    let failure: PipeFailure | null = this.refused;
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

  private set(patch: Partial<PipeState>): void {
    this.state = { ...this.state, ...patch };
    // Back to idle (OK, Cancel, dispose): the preview belongs to nobody again, before the listeners hear of it.
    if (this.state.phase === "idle") this.unclaim();
    for (const l of [...this.listeners]) l();
  }

  /** Claims the model preview for this run; false when the workspace refuses it (the input is ignored then). */
  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("pipe");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
