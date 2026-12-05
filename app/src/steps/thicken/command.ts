// The dialog command of the thicken step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(faces?)--> dialog (a new step; without faces the field waits for clicks in the view)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The text of the thickness field lives here (form.ts); every change reads it again, and when it reads, the number goes to the editor, which
// previews it through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands
// answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, ThickenEditor } from "./editor.ts";
import { thickenStep } from "./feature.ts";
import { defaultForm, formOfFeature, readForm, type FieldError, type ThickenForm } from "./form.ts";
import type { ThickenSide } from "./spec.ts";
import { defaultDraft, editThicken, startThicken, type ThickenHost } from "./start.ts";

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

export interface ThickenState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  faces: readonly BodyFaceRef[];
  form: ThickenForm;
  side: ThickenSide;
  operation: "newBody" | "join" | "cut" | "intersect";
  targets: readonly string[];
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

/** What a click on a face of the view did to the choice. */
export type FaceToggle = "added" | "removed" | "otherBody";

export interface ThickenCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in the thickness may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

const sameFace = (a: BodyFaceRef, b: BodyFaceRef): boolean => a.body === b.body && a.face === b.face;

export class ThickenCommand {
  private state: ThickenState;
  private readonly listeners = new Set<() => void>();
  private editor: ThickenEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: ThickenHost;
  private options: ThickenCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: ThickenHost, options: ThickenCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): ThickenState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      faces: [],
      form: { text: "", written: null },
      side: "outside",
      operation: "newBody",
      targets: [],
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: ThickenCommandOptions): void {
    this.options = options;
  }

  getState = (): ThickenState => this.state;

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

  /** Starts a new step; with faces chosen beforehand (a selection) the preview shows at once, otherwise the field waits for clicks. */
  begin(faces: readonly BodyFaceRef[] = []): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startThicken(this.host, defaultDraft(faces)), defaultForm(this.fmt()), "create");
  }

  /** Opens an existing step; with `repick` its faces are cleared at once, as "Neu wählen" does (a step whose faces are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = thickenStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no thicken step "${featureId}".`);
      this.attach(editThicken(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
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

  setSide(side: ThickenSide): void {
    if (!this.open()) return;
    this.set({ side });
    this.apply();
  }

  setOperation(operation: ThickenState["operation"], offered: readonly string[]): void {
    if (!this.open()) return;
    // What the choice becomes: newBody has no target, a join keeps the first, cut and intersect keep what is chosen (and still offered).
    const kept = this.state.targets.filter((b) => offered.includes(b));
    const targets = operation === "newBody" ? [] : operation === "join" ? kept.slice(0, 1) : kept;
    this.set({ operation, targets });
    this.apply();
  }

  setTargets(targets: readonly string[]): void {
    if (!this.open()) return;
    this.set({ targets });
    this.apply();
  }

  /**
   * A face of the view was clicked: a chosen one leaves the choice, another joins it. A thickening takes the faces of one body, so a face of
   * another body is refused (the user clears the choice first).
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

  private attach(editor: ThickenEditor, form: ThickenForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      faces: view.draft.faces,
      form,
      side: view.draft.side,
      operation: view.draft.choice.operation,
      targets: view.draft.choice.targets,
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
    this.editor.set({ faces: s.faces, thickness: read.thickness, side: s.side, choice: { operation: s.operation, targets: s.targets } });
  }

  private set(patch: Partial<ThickenState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("thicken");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
