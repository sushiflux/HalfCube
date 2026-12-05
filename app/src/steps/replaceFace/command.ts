// The dialog command of the replace face step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(faces?)--> dialog (a new step; what is not chosen yet waits for clicks in the view)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Two things are chosen with clicks in the view: the faces to replace and the target that replaces them. `aim` says which one the next click is for
// (the dialog's rows are buttons that aim it); the clicks themselves are the window's business (ui.tsx), which turns them into stored references.
// Every change goes to the editor, which previews it through the engine as soon as both are chosen. While the command runs it holds the model
// preview (claimed from the command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { BodyFaceRef, GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, ReplaceFaceEditor } from "./editor.ts";
import { replaceFaceStep, sameTarget } from "./feature.ts";
import type { ReplaceFaceAim } from "./spec.ts";
import { defaultDraft, editReplaceFace, startReplaceFace, type ReplaceFaceHost } from "./start.ts";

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

export interface ReplaceFaceState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  faces: readonly BodyFaceRef[];
  target: GeomRef | null;
  /** What the next click in the view is for. */
  aim: ReplaceFaceAim;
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

/** What a click on a face of the view did to the choice of faces. */
export type FaceToggle = "added" | "removed" | "otherBody";

export interface ReplaceFaceCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

const sameFace = (a: BodyFaceRef, b: BodyFaceRef): boolean => a.body === b.body && a.face === b.face;

export class ReplaceFaceCommand {
  private state: ReplaceFaceState;
  private readonly listeners = new Set<() => void>();
  private editor: ReplaceFaceEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: ReplaceFaceHost;
  private options: ReplaceFaceCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: ReplaceFaceHost, options: ReplaceFaceCommandOptions = {}, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): ReplaceFaceState {
    return { phase: "idle", mode: "create", featureId: null, name: null, faces: [], target: null, aim: "faces", invalid: null, pending: false, confirming: false, failure: null };
  }

  configure(options: ReplaceFaceCommandOptions): void {
    this.options = options;
  }

  getState = (): ReplaceFaceState => this.state;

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

  /** Starts a new step; with faces chosen beforehand (a selection) the next click is for the target, otherwise for the faces. */
  begin(faces: readonly BodyFaceRef[] = []): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startReplaceFace(this.host, defaultDraft(faces)), "create");
  }

  /** Opens an existing step; with `repick` its faces are cleared at once, as "Neu wählen" does (a step whose faces are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      if (!replaceFaceStep(this.host.store.getSnapshot(), featureId)) throw new Error(`The document has no replace face step "${featureId}".`);
      this.attach(editReplaceFace(this.host, featureId), "edit");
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

  /** Which of the two things the next click in the view is for. */
  setAim(aim: ReplaceFaceAim): void {
    if (!this.open() || aim === this.state.aim) return;
    this.set({ aim });
  }

  /**
   * A face of the view was clicked for the faces: a chosen one leaves the choice, another joins it. The step replaces faces of one body, so a face of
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

  /** The target; null clears it. A target chosen while no face is chosen yet sends the next click to the faces. */
  setTarget(target: GeomRef | null): void {
    if (!this.open()) return;
    if (sameTarget(target, this.state.target)) return;
    const aim: ReplaceFaceAim = target !== null && this.state.faces.length === 0 ? "faces" : target === null ? "target" : this.state.aim;
    this.set({ target, aim, failure: null });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.apply();
    if (this.state.invalid !== null) return;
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

  private attach(editor: ReplaceFaceEditor, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    const { faces, target } = view.draft;
    // A new step with faces already chosen waits for the target; otherwise the faces come first.
    const aim: ReplaceFaceAim = faces.length > 0 && target === null ? "target" : "faces";
    this.state = { ...this.idle(), phase: "dialog", mode, featureId: view.featureId, name: view.name, faces, target, aim };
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

  /** The choice goes to the editor, which previews it once both the faces and the target are chosen. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    this.editor.set({ faces: s.faces, target: s.target });
  }

  private set(patch: Partial<ReplaceFaceState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("replaceFace");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
