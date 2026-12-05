// The dialog command of the draft step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(faces?, neutral?)--> dialog (a new step; what is not chosen yet waits for clicks in the view)
//   idle --edit(step)---------------> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Three things are chosen with clicks in the view: the faces to tilt, the neutral plane and, if it is not the neutral plane's normal, the pull
// direction. `target` says which one the next click is for (the dialog's rows are buttons that aim it); the clicks themselves are the window's
// business (ui.tsx), the command only takes what they chose. The texts of the angle fields live here (form.ts); every change reads them again, and
// when they read, the numbers go to the editor, which previews them through the engine. While the command runs it holds the model preview (claimed
// from the command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings, GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { DraftEditor, InvalidReason } from "./editor.ts";
import { draftStep, sameGeomRef } from "./feature.ts";
import { defaultForm, formOfFeature, readForm, type AngleKey, type DraftForm, type FieldError } from "./form.ts";
import type { DraftTarget } from "./spec.ts";
import { defaultDraft, editDraft, startDraft, type DraftHost } from "./start.ts";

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

export interface DraftState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  faces: readonly BodyFaceRef[];
  neutral: GeomRef | null;
  /** The pull direction; null: it follows the neutral plane. */
  pull: GeomRef | null;
  /** The two sides of the neutral plane, each with its own angle. */
  twoSided: boolean;
  /** The pull direction reversed. */
  flip: boolean;
  form: DraftForm;
  /** What the next click in the view is for. */
  target: DraftTarget;
  /** The fields in use that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The body the step changed, for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

/** What a click on a face of the view did to the choice. */
export type FaceToggle = "added" | "removed" | "otherBody";

export interface DraftCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in an angle field may use (the document's, this step's own slot of the field as the one being edited). */
  scope?: (featureId: string | null, key: AngleKey) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

const sameFace = (a: BodyFaceRef, b: BodyFaceRef): boolean => a.body === b.body && a.face === b.face;

export class DraftCommand {
  private state: DraftState;
  private readonly listeners = new Set<() => void>();
  private editor: DraftEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: DraftHost;
  private options: DraftCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: DraftHost, options: DraftCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): DraftState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      faces: [],
      neutral: null,
      pull: null,
      twoSided: false,
      flip: false,
      form: { texts: { angle: "", angle2: "" }, written: {} },
      target: "faces",
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: DraftCommandOptions): void {
    this.options = options;
  }

  getState = (): DraftState => this.state;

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

  /** Starts a new step; with faces chosen beforehand (a selection) the next click is for the neutral plane, otherwise for the faces. */
  begin(faces: readonly BodyFaceRef[] = [], neutral: GeomRef | null = null): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startDraft(this.host, defaultDraft(faces, neutral)), defaultForm(this.fmt()), "create");
  }

  /** Opens an existing step. */
  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = draftStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no draft step "${featureId}".`);
      this.attach(editDraft(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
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

  setText(key: AngleKey, text: string): void {
    if (!this.open()) return;
    const form: DraftForm = { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } };
    this.set({ form, touched: true });
    this.apply();
  }

  /**
   * One angle, or one per side of the neutral plane. The second field of a draft that was one-sided starts at what the first one says (the two halves
   * of a mould usually have the same draft); a second field the user has already typed in keeps its text.
   */
  setTwoSided(twoSided: boolean): void {
    if (!this.open() || twoSided === this.state.twoSided) return;
    let form = this.state.form;
    const untouched = form.written.angle2 !== undefined && form.written.angle2.text === form.texts.angle2;
    if (twoSided && untouched) {
      // The second field takes the first one's text, and its value too while the first field still shows what the program wrote.
      const written = { ...form.written };
      const first = form.written.angle;
      if (first && first.text === form.texts.angle) written.angle2 = first;
      else delete written.angle2;
      form = { texts: { ...form.texts, angle2: form.texts.angle }, written };
    }
    this.set({ twoSided, form });
    this.apply();
  }

  setFlip(flip: boolean): void {
    if (!this.open() || flip === this.state.flip) return;
    this.set({ flip });
    this.apply();
  }

  /** The row the next click in the view is for. */
  setTarget(target: DraftTarget): void {
    if (!this.open() || target === this.state.target) return;
    this.set({ target });
  }

  /**
   * A face of the view was clicked: a chosen one leaves the choice, another joins it. A draft takes the faces of one body, so a face of another
   * body is refused (the user clears the choice first).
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

  /** The neutral plane; null clears it. With nothing else chosen the next click is for the faces. */
  setNeutral(neutral: GeomRef | null): void {
    if (!this.open()) return;
    const target = neutral !== null && this.state.faces.length === 0 ? "faces" : this.state.target;
    this.set({ neutral, target, failure: null });
    this.apply();
  }

  /** The pull direction; null puts it back to the neutral plane's normal. */
  setPull(pull: GeomRef | null): void {
    if (!this.open()) return;
    this.set({ pull: pull !== null && sameGeomRef(pull, this.state.neutral) ? null : pull, failure: null });
    this.apply();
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
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: this.state.faces[0]?.body ?? null, mode: s.mode };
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

  private attach(editor: DraftEditor, form: DraftForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    const d = view.draft;
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      faces: d.faces,
      neutral: d.neutral,
      pull: d.pull,
      twoSided: d.angle2 !== null,
      flip: d.flip,
      form,
      // A new step with faces already chosen waits for the neutral plane; otherwise the faces come first.
      target: d.faces.length > 0 && d.neutral === null ? "neutral" : "faces",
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

  /** Reads the texts again; when they read, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const scope = this.options.scope;
    const read = readForm(s.form, s.twoSided, { ...this.fmt(), ...(scope ? { scope: (key: AngleKey) => scope(s.featureId, key) } : {}) });
    if (!read.ok) {
      this.set({ errors: read.errors });
      this.editor.pause();
      return;
    }
    this.set({ errors: [], failure: null });
    this.editor.set({ faces: s.faces, neutral: s.neutral, pull: s.pull, angle: read.angle, angle2: read.angle2, flip: s.flip });
  }

  private set(patch: Partial<DraftState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("draft");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
