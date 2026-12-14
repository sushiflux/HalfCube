// The command "insert mesh" as a small state machine, independent of React and of the 3D view:
//
//   idle --begin--> choosing (the native file dialog, then the engine reads the file) --> dialog (a new step), or idle when no file came of it
//   idle --edit(step)--> dialog (an existing step)
//   dialog --chooseFile--> dialog with another file, or with the file it had
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The chosen file is held in the mesh store while the command runs; afterwards the document keeps it, when a step names it. While the command runs it holds
// the model preview, so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { MeshFacts, MeshFormat } from "../../model/meshes.ts";
import type { MeshImportEditor } from "./editor.ts";
import { meshImportStep } from "./feature.ts";
import { chooseAndRead, type ChooseMeshFile, type MeshFileFailure, type MeshFileResult, type ReadMeshFile } from "./file.ts";
import { formOf, ORIGIN_PLACEMENT, readForm, type FieldError, type PlaceForm } from "./form.ts";
import { guessUnit, type MeshAxis, type MeshUnit } from "./spec.ts";
import { editMeshImport, startMeshImport, type MeshImportHost } from "./start.ts";

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CommandFailure =
  /** The engine computed the preview and the step failed. */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer. The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The values cannot become a step (the document check says why). */
  | { kind: "invalid"; message: string }
  /** Another file was chosen and not taken; the dialog keeps the one it had. */
  | { kind: "file"; failure: MeshFileFailure };

export interface MeshImportState {
  phase: "idle" | "choosing" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  /** The name of the chosen file; null for the file of an existing step (the document knows it by its checksum only). */
  fileName: string | null;
  /** What is in the file; null while the program does not have it (a lost file). */
  facts: MeshFacts | null;
  format: MeshFormat;
  unit: MeshUnit;
  /** The unit is the program's guess and the user has not chosen one. */
  unitGuessed: boolean;
  form: PlaceForm;
  errors: readonly FieldError[];
  /** Another file is being chosen or read. */
  choosingFile: boolean;
  pending: boolean;
  confirming: boolean;
  /** The document check refuses the values. */
  invalid: string | null;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  bodyId: string;
  mode: "create" | "edit";
}

export interface MeshImportOptions {
  decimalComma: boolean;
  scope?: (featureId: string | null, axis: MeshAxis) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
  /** The first file did not come into the program, so there is no dialog to say it in. */
  onNoFile?: (failure: MeshFileFailure) => void;
}

const IDLE: MeshImportState = {
  phase: "idle",
  mode: "create",
  featureId: null,
  name: null,
  fileName: null,
  facts: null,
  format: "stl",
  unit: "mm",
  unitGuessed: false,
  form: { texts: { x: "", y: "", z: "" }, written: {} },
  errors: [],
  choosingFile: false,
  pending: false,
  confirming: false,
  invalid: null,
  failure: null,
};

export class MeshImportCommand {
  private state: MeshImportState = IDLE;
  private readonly listeners = new Set<() => void>();
  private editor: MeshImportEditor | null = null;
  private offEditor: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private releaseFile: (() => void) | null = null;
  /** Counts the runs of the command: an answer of an earlier run (a file that was still being read) is dropped. */
  private run = 0;
  private readonly host: MeshImportHost;
  private readonly choose: ChooseMeshFile;
  private options: MeshImportOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: MeshImportHost, choose: ChooseMeshFile, options: MeshImportOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.choose = choose;
    this.options = options;
    this.dialogs = dialogs;
  }

  configure(options: MeshImportOptions): void {
    this.options = options;
  }

  getState = (): MeshImportState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  // ---- start and end ----------------------------------------------------------------------------------------------------

  /** Asks for a file at once and opens the dialog with it. */
  async begin(): Promise<void> {
    if (this.active || !this.claim()) return;
    this.set({ ...IDLE, phase: "choosing" });
    const result = await this.ask();
    if (result === null) return;
    if (result.kind !== "read") {
      this.end();
      if (result.kind === "failed") this.options.onNoFile?.(result.failure);
      return;
    }
    const { file } = result;
    this.takeFile(file);
    const unit = guessUnit(file.facts.bbox);
    this.attach(startMeshImport(this.host, { checksum: file.facts.checksum, format: file.facts.format, unit, placement: ORIGIN_PLACEMENT }), "create");
    this.set({ fileName: file.name, unitGuessed: true });
  }

  edit(featureId: string): void {
    if (this.active) return;
    const feature = meshImportStep(this.host.store.getSnapshot(), featureId);
    if (!feature || !this.claim()) return;
    this.releaseFile = this.host.meshes.hold(feature.checksum);
    this.attach(editMeshImport(this.host, featureId), "edit");
  }

  cancel(): void {
    if (!this.active) return;
    this.editor?.cancel();
    this.end();
  }

  dispose(): void {
    this.cancel();
    this.listeners.clear();
  }

  /** After an engine restart a preview that did not come is asked for again. */
  engineReady(): void {
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine") this.apply();
  }

  // ---- changes ----------------------------------------------------------------------------------------------------------

  /** Another file for the step; its unit and its place stay, a guessed unit is guessed again. */
  async chooseFile(): Promise<void> {
    if (!this.open() || this.state.choosingFile) return;
    this.set({ choosingFile: true, failure: null });
    const result = await this.ask();
    if (result === null) return;
    this.set({ choosingFile: false });
    if (result.kind === "cancelled") return this.fromEditor();
    if (result.kind === "failed") return this.set({ failure: { kind: "file", failure: result.failure } });
    const { file } = result;
    this.takeFile(file);
    this.set({ fileName: file.name, facts: file.facts, format: file.facts.format, ...(this.state.unitGuessed ? { unit: guessUnit(file.facts.bbox) } : {}) });
    this.apply();
  }

  setUnit(unit: MeshUnit): void {
    if (!this.open()) return;
    this.set({ unit, unitGuessed: false });
    this.apply();
  }

  setText(axis: MeshAxis, text: string): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, texts: { ...this.state.form.texts, [axis]: text } } });
    this.apply();
  }

  async confirm(): Promise<void> {
    const { editor } = this;
    if (!this.open() || !editor || this.state.choosingFile || this.state.errors.length > 0 || this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: editor.start.id, bodyId: editor.start.body.id, mode: this.state.mode };
      this.end();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ---- internals --------------------------------------------------------------------------------------------------------

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  /** Chooses and reads a file; null when the command ended in the meantime (the file is let go). */
  private async ask(): Promise<MeshFileResult | null> {
    const run = this.run;
    const result = await chooseAndRead(this.choose, this.host.meshes, () => this.host.store.getSnapshot(), this.state.featureId ?? undefined);
    if (run === this.run) return result;
    if (result.kind === "read") result.file.release();
    return null;
  }

  private takeFile(file: ReadMeshFile): void {
    this.releaseFile?.();
    this.releaseFile = file.release;
  }

  private attach(editor: MeshImportEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    const { draft } = editor.getView();
    this.state = {
      ...IDLE,
      phase: "dialog",
      mode,
      featureId: editor.start.id,
      name: editor.start.name,
      format: draft.format,
      unit: draft.unit,
      form: formOf(draft.placement, { settings: this.host.store.getSnapshot().settings, decimalComma: this.options.decimalComma }),
    };
    this.offEditor = editor.subscribe(() => this.fromEditor());
    this.fromEditor();
  }

  private end(): void {
    this.run += 1;
    this.offEditor?.();
    this.offEditor = null;
    this.editor = null;
    this.releaseFile?.();
    this.releaseFile = null;
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
    this.set(IDLE);
  }

  /** What the editor says (the engine's answer, an invalid reason) becomes state. */
  private fromEditor(): void {
    if (!this.editor || this.state.phase !== "dialog") return;
    const view = this.editor.getView();
    const problem = view.step?.state === "error" ? view.step.problem : undefined;
    const before = this.state.failure;
    const kept = before && before.kind !== "preview" && before.kind !== "engine" ? before : null;
    const failure: CommandFailure | null = view.error ? { kind: "engine", error: view.error } : problem ? { kind: "preview", problem } : kept;
    this.set({ pending: view.pending, invalid: view.invalid, failure, facts: this.host.meshes.factsOf(view.draft.checksum, view.draft.format) ?? null });
  }

  /** Reads the texts again; when they read, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const { editor, state } = this;
    if (!editor || state.phase !== "dialog") return;
    const { scope, decimalComma } = this.options;
    const read = readForm(state.form, { settings: this.host.store.getSnapshot().settings, decimalComma, ...(scope ? { scope: (axis) => scope(state.featureId, axis) } : {}) });
    if (!read.ok) {
      this.set({ errors: read.errors });
      editor.pause();
      return;
    }
    this.set({ errors: [], failure: null });
    editor.set({ ...(state.facts ? { checksum: state.facts.checksum, format: state.facts.format } : {}), unit: state.unit, placement: read.placement });
  }

  private set(patch: Partial<MeshImportState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("meshImport");
    return this.releaseDialog !== null;
  }
}
