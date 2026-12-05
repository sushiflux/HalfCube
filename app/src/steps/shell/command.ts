// The dialog command of the shell step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(body?, faces?)--> dialog (a new step; without a body the open faces wait for clicks in the view)
//   idle --edit(step)-------------> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The dialog holds the body, the faces of it that stay open (none: a closed hollow body), the wall thickness and the side the wall grows to. The text
// of the thickness field lives here (form.ts); every change reads it again, and when it reads, the values go to the editor, which previews them
// through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands answer busy
// instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, ShellEditor } from "./editor.ts";
import { shellStep } from "./feature.ts";
import { defaultForm, formOfFeature, readForm, type FieldError, type ShellForm } from "./form.ts";
import type { ShellSide } from "./spec.ts";
import { defaultDraft, editShell, startShell, type ShellHost } from "./start.ts";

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

export interface ShellState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  /** The body that is hollowed out; null while none is chosen. */
  body: string | null;
  openFaces: readonly BodyFaceRef[];
  form: ShellForm;
  side: ShellSide;
  /** The thickness does not read, once the user has typed or tried OK (a field never scolds before it was used). */
  error: FieldError | null;
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  bodyId: string | null;
  mode: "create" | "edit";
}

/**
 * What a click on a face of the view did to the choice: a face opened, or closed again; `switched`: the face is of another body and nothing was open
 * yet, so the step now hollows that body out; `otherBody`: the face is of another body while faces of the chosen one are open (refused).
 */
export type FaceToggle = "added" | "removed" | "switched" | "otherBody";

export interface ShellCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in the thickness may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

const sameFace = (a: BodyFaceRef, b: BodyFaceRef): boolean => a.body === b.body && a.face === b.face;

export class ShellCommand {
  private state: ShellState;
  private readonly listeners = new Set<() => void>();
  private editor: ShellEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: ShellHost;
  private options: ShellCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: ShellHost, options: ShellCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): ShellState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      body: null,
      openFaces: [],
      form: { text: "", written: null },
      side: "inside",
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: ShellCommandOptions): void {
    this.options = options;
  }

  getState = (): ShellState => this.state;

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
   * Starts a new step. Faces chosen beforehand (a selection) are its open faces and their body the one hollowed out; a body chosen beforehand is
   * hollowed out closed; with neither the dialog waits for a click on a face (or the choice of the body in its field).
   */
  begin(input: { body?: string | null; openFaces?: readonly BodyFaceRef[] } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startShell(this.host, defaultDraft(input)), defaultForm(this.fmt()), "create");
  }

  /** Opens an existing step; with `repick` its open faces are cleared at once, as "Neu wählen" does (a step whose faces are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = shellStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no shell step "${featureId}".`);
      this.attach(editShell(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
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

  setSide(side: ShellSide): void {
    if (!this.open()) return;
    this.set({ side });
    this.apply();
  }

  /** The body chosen in its field: the open faces of another body go, those of this body stay. */
  setBody(body: string | null): void {
    if (!this.open()) return;
    this.set({ body, openFaces: this.state.openFaces.filter((f) => f.body === body), failure: null });
    this.apply();
  }

  /**
   * A face of the view was clicked (as a face of the body before the step, pick.ts): an open one closes again, another one opens. The first face
   * also chooses the body; a face of another body takes over as long as no face is open, otherwise it is refused (the user closes the faces first).
   */
  toggleFace(face: BodyFaceRef): FaceToggle | null {
    if (!this.open()) return null;
    const { openFaces, body } = this.state;
    if (openFaces.some((f) => sameFace(f, face))) {
      this.setFaces(openFaces.filter((f) => !sameFace(f, face)));
      return "removed";
    }
    if (body !== null && face.body !== body) {
      if (openFaces.length > 0) return "otherBody";
      this.set({ body: face.body, openFaces: [face], failure: null });
      this.apply();
      return "switched";
    }
    this.set({ body: face.body, openFaces: [...openFaces, face], failure: null });
    this.apply();
    return "added";
  }

  /** The open faces as a whole (its "Leeren" button, "Neu wählen" of lost faces): the body stays. */
  setFaces(faces: readonly BodyFaceRef[]): void {
    if (!this.open()) return;
    const body = faces[0]?.body ?? this.state.body;
    this.set({ body, openFaces: faces.filter((f) => f.body === body), failure: null });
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

  private attach(editor: ShellEditor, form: ShellForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      body: view.draft.body,
      openFaces: view.draft.openFaces,
      form,
      side: view.draft.side,
    };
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
      this.set({ error: read.error });
      this.editor.pause();
      return;
    }
    this.set({ error: null, failure: null });
    this.editor.set({ body: s.body, openFaces: s.openFaces, thickness: read.thickness, side: s.side });
  }

  private set(patch: Partial<ShellState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("shell");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
