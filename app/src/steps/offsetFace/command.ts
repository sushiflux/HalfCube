// The dialog command of the offset face step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(faces?)--> dialog (a new step; without faces the field waits for clicks in the view)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The text of the distance field lives here (form.ts); every change reads it again, and when it reads, the number goes to the editor, which previews
// it through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands answer busy
// instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import { lengthNumberText } from "../../document/display.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, OffsetFaceEditor } from "./editor.ts";
import { offsetFaceStep } from "./feature.ts";
import { defaultForm, formOfFeature, readForm, type FieldError, type OffsetFaceForm } from "./form.ts";
import type { OffsetFaceTool } from "./spec.ts";
import { defaultDraft, editOffsetFace, startOffsetFace, type OffsetFaceHost } from "./start.ts";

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

export interface OffsetFaceState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  /** Which command writes the step (its name and icon); an edit keeps the one that made it. */
  tool: OffsetFaceTool;
  faces: readonly BodyFaceRef[];
  form: OffsetFaceForm;
  /** The distance does not read, once the user has typed or tried OK (a field never scolds before it was used). */
  error: FieldError | null;
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
  /** The distance the field reads (mm, signed), null while it does not read: what a drag arrow in the view shows. */
  distanceMm: number | null;
}

export interface CommittedStep {
  featureId: string;
  bodyId: string | null;
  mode: "create" | "edit";
}

/** What a click on a face of the view did to the choice. */
export type FaceToggle = "added" | "removed" | "otherBody";

export interface OffsetFaceCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in the distance may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

const sameFace = (a: BodyFaceRef, b: BodyFaceRef): boolean => a.body === b.body && a.face === b.face;

export class OffsetFaceCommand {
  private state: OffsetFaceState;
  private readonly listeners = new Set<() => void>();
  private editor: OffsetFaceEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: OffsetFaceHost;
  private options: OffsetFaceCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: OffsetFaceHost, options: OffsetFaceCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): OffsetFaceState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      tool: "offsetFace",
      faces: [],
      form: { text: "", written: null },
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
      distanceMm: null,
    };
  }

  configure(options: OffsetFaceCommandOptions): void {
    this.options = options;
  }

  getState = (): OffsetFaceState => this.state;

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

  /**
   * Starts a new step; with faces chosen beforehand (a selection) the preview shows at once, otherwise the field waits for clicks. `tool` names the
   * command that writes the step (its default name and icon): "Drücken/Ziehen" starts this dialog with "pressPull".
   */
  begin(faces: readonly BodyFaceRef[] = [], tool: OffsetFaceTool = "offsetFace"): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startOffsetFace(this.host, defaultDraft(faces, tool)), defaultForm(this.fmt()), "create");
  }

  /** Opens an existing step; with `repick` its faces are cleared at once, as "Neu wählen" does (a step whose faces are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = offsetFaceStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no offset face step "${featureId}".`);
      this.attach(editOffsetFace(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
    if (options.repick) this.setFaces([]);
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

  setText(text: string): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, text }, touched: true });
    this.apply();
  }

  /** A drag arrow was moved: its signed distance becomes the field's text, rounded like a typed value (a 0 there is a 0 the field refuses). */
  setDistance(signedMm: number): void {
    if (!this.open()) return;
    const text = lengthNumberText(signedMm, this.options.settings(), this.options.decimalComma);
    this.set({ form: { text, written: null }, touched: true });
    this.apply();
  }

  /**
   * A face of the view was clicked: a chosen one leaves the choice, another joins it. The step moves faces of one body, so a face of another body
   * is refused (the user clears the choice first).
   */
  toggleFace(face: BodyFaceRef): FaceToggle | null {
    if (!this.open()) return null;
    const faces = this.state.faces;
    if (faces.some((f) => sameFace(f, face))) {
      this.setFaces(faces.filter((f) => !sameFace(f, face)));
      return "removed";
    }
    if (faces.length > 0 && faces[0]!.body !== face.body) return "otherBody";
    this.setFaces([...faces, face]);
    return "added";
  }

  setFaces(faces: readonly BodyFaceRef[]): void {
    if (!this.open()) return;
    this.set({ faces, failure: null });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.error !== null || this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: editor.bodyId, mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: OffsetFaceEditor, form: OffsetFaceForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, tool: view.draft.tool, faces: view.draft.faces, form, distanceMm: view.draft.distance.value };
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

  /** Reads the text again; when it reads, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const scope = this.options.scope;
    const read = readForm(s.form, { ...this.fmt(), ...(scope ? { scope: () => scope(s.featureId) } : {}) });
    if (!read.ok) {
      this.set({ error: read.error, distanceMm: null });
      this.editor.pause();
      return;
    }
    this.set({ error: null, failure: null, distanceMm: read.distance.value });
    this.editor.set({ faces: s.faces, distance: read.distance, tool: s.tool });
  }

  private set(patch: Partial<OffsetFaceState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("offsetFace");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
