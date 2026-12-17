// The dialog command of a thread step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(face?)--> dialog (a new step; without a face the field waits for a click on a cylindrical face in the view)
//   idle --edit(step)----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The texts of the fields live here (form.ts); every change reads them again, and when all read, the values go to the editor, which previews them
// through the engine (the engine checks the face). When a face is chosen, what the view tells about it (its diameter and whether it is the wall of a
// hole, face-cylinder.ts) sets the side and, until the user typed a size, suggests the size that fits it. While the command runs it holds the model
// preview (claimed from the command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, ThreadDraft, ThreadEditor } from "./editor.ts";
import type { CylinderEstimate } from "./face-cylinder.ts";
import { threadStep } from "./feature.ts";
import { chosenOf, defaultForm, formOfFeature, putSize, readForm, withPitch, withSizeText, type FieldError, type ThreadField, type ThreadForm, type ThreadLengthField } from "./form.ts";
import { DEFAULT_STANDARD, fitOf, standardOf, suggestSize } from "./standards.ts";
import { defaultDraft, editThread, START_SIZE, startThread, type ThreadHost } from "./start.ts";

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CommandFailure =
  /** The engine computed the preview and the step failed. */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer. The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The values cannot become a step (the document check says why). */
  | { kind: "invalid"; message: string };

export interface ThreadState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  face: BodyFaceRef | null;
  /** What the view tells about the chosen face; null while none is chosen or the view cannot tell (an edited step before its face is shown). */
  cylinder: CylinderEstimate | null;
  /** An inner thread: the face is the wall of a hole. Follows the face; an edited step keeps its own until another face is chosen. */
  internal: boolean;
  /** The tolerance class an edited step stores when its standard is none of the tables (kept as it is). */
  keptFit: string | null;
  form: ThreadForm;
  /** The values last handed to the editor (what the preview shows); null while a field does not read or nothing was handed yet. */
  applied: ThreadDraft | null;
  /** The user chose a size or a pitch: a new face no longer replaces it with the suggestion. */
  sizeTyped: boolean;
  /** The fields that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  mode: "create" | "edit";
}

export interface ThreadCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a field may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: ThreadLengthField) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class ThreadCommand {
  private state: ThreadState;
  private readonly listeners = new Set<() => void>();
  private editor: ThreadEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: ThreadHost;
  private options: ThreadCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: ThreadHost, options: ThreadCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): ThreadState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      face: null,
      cylinder: null,
      internal: false,
      keptFit: null,
      form: { texts: { size: "", length: "", offset: "", pitch: "" }, written: {}, tablePitch: null, customPitch: false, full: true, reversed: false, modelled: false },
      applied: null,
      sizeTyped: false,
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: ThreadCommandOptions): void {
    this.options = options;
  }

  getState = (): ThreadState => this.state;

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

  /** Starts a new step; with a face chosen beforehand (a selection) the preview runs at once, otherwise the field waits for a click. */
  begin(face: BodyFaceRef | null = null, cylinder: CylinderEstimate | null = null): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    const internal = cylinder?.internal ?? false;
    const form = putSize(defaultForm(this.fmt()), chosenOf(START_SIZE)!, this.fmt());
    this.attach(startThread(this.host, defaultDraft(face, internal)), form, "create");
    if (face) this.chooseFace(face, cylinder);
  }

  edit(featureId: string, cylinder: CylinderEstimate | null = null): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = threadStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no thread step "${featureId}".`);
      this.attach(editThread(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
      // An edited step keeps its size and side; what the view tells about its face only fills in the hints.
      this.set({ cylinder, internal: feature.internal, keptFit: standardOf(feature.standard) ? null : feature.fit, sizeTyped: true });
    } catch (error) {
      this.unclaim();
      throw error;
    }
  }

  cancel(): void {
    if (this.state.phase === "idle") return;
    this.editor?.cancel();
    this.detach();
  }

  dispose(): void {
    this.cancel();
    this.listeners.clear();
  }

  /** After an engine restart a preview that did not come is asked for again. */
  engineReady(): void {
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine") this.apply();
  }

  // ------------------------------------------------------------------------------------------------ changes

  setText(key: ThreadField, text: string): void {
    if (!this.open()) return;
    const before = this.state.form;
    const form = key === "size" ? withSizeText(before, text) : { ...before, texts: { ...before.texts, [key]: text } };
    this.set({ form, touched: true, ...(key === "size" || key === "pitch" ? { sizeTyped: true } : {}) });
    this.apply();
  }

  /** A pitch of the tables (mm), or the user's own (typed in the field "pitch"). */
  setPitch(choice: number | "custom"): void {
    if (!this.open()) return;
    this.set({ form: withPitch(this.state.form, choice, this.fmt()), sizeTyped: true });
    this.apply();
  }

  setFull(full: boolean): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, full } });
    this.apply();
  }

  setReversed(reversed: boolean): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, reversed } });
    this.apply();
  }

  /** Modelled (the groove is cut into the body) or cosmetic. */
  setModelled(modelled: boolean): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, modelled } });
    this.apply();
  }

  /**
   * A face was chosen in the view (or cleared with null). `cylinder` is what the view tells about it: the side follows it, and as long as the user
   * has not typed a size the size that fits it is suggested.
   */
  setFace(face: BodyFaceRef | null, cylinder: CylinderEstimate | null = null): void {
    if (!this.open()) return;
    this.chooseFace(face, cylinder);
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.errors.length > 0 || this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  private chooseFace(face: BodyFaceRef | null, cylinder: CylinderEstimate | null): void {
    const patch: Partial<ThreadState> = { face, cylinder: face ? cylinder : null, failure: null };
    if (face && cylinder) {
      patch.internal = cylinder.internal;
      // A face of another side drops the class an edited step kept; the table's class of the new side applies.
      patch.keptFit = null;
      if (!this.state.sizeTyped) {
        const standard = standardOf(DEFAULT_STANDARD)!;
        const size = suggestSize(standard, cylinder.diameter, cylinder.internal);
        patch.form = putSize(this.state.form, chosenOf(size.name, standard.id)!, this.fmt());
      }
    }
    this.set(patch);
    this.apply();
  }

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: ThreadEditor, form: ThreadForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, face: view.draft.face, internal: view.draft.internal, applied: view.draft, form };
    this.fromEditor();
  }

  private detach(): void {
    this.off?.();
    this.off = null;
    this.editor = null;
    this.state = this.idle();
    this.unclaim();
    this.emit();
  }

  /** What the editor says (the engine's answer, an invalid reason) becomes state. */
  private fromEditor(): void {
    if (!this.editor || this.state.phase === "idle") return;
    const view = this.editor.getView();
    const problem = view.step?.state === "error" ? view.step.problem : undefined;
    const kept = this.state.failure && (this.state.failure.kind === "rejected" || this.state.failure.kind === "invalid") ? this.state.failure : null;
    const failure: CommandFailure | null = view.error ? { kind: "engine", error: view.error } : problem ? { kind: "preview", problem } : kept;
    this.set({ pending: view.pending, invalid: view.invalid, failure });
  }

  /** Reads the texts again; when all read, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const ctx = { ...this.fmt(), ...(this.options.scope ? { scope: (field: ThreadLengthField) => this.options.scope?.(s.featureId, field) } : {}) };
    const read = readForm(s.form, ctx);
    if (!read.ok) {
      this.set({ errors: read.errors, applied: null });
      this.editor.pause();
      return;
    }
    const standard = standardOf(read.size.standard);
    const draft: ThreadDraft = {
      face: s.face,
      standard: read.size.standard,
      size: read.size.name,
      pitch: read.size.pitch,
      fit: standard ? fitOf(standard, s.internal) : (s.keptFit ?? ""),
      ...(read.size.diameter ? { diameter: read.size.diameter } : {}),
      internal: s.internal,
      extent: s.form.full
        ? { full: true }
        : { full: false, length: read.length!, ...(read.offset ? { offset: read.offset } : {}), ...(s.form.reversed ? { reversed: true } : {}) },
      modelled: s.form.modelled,
    };
    this.set({ errors: [], failure: null, applied: draft });
    this.editor.set(draft);
  }

  private set(patch: Partial<ThreadState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("thread");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
