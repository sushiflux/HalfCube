// The dialog command of the mirror step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; the objects and the plane are chosen in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Every change goes to the editor, which previews it through the engine. While the command runs it holds the model preview (claimed from the
// command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog. The mirror has no number to
// type, so nothing here reads text.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { GeomRef } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, MirrorEditor } from "./mirror-editor.ts";
import { mirrorStep, type MirrorSource } from "./mirror-feature.ts";
import { defaultDraft, editMirror, startMirror, type MirrorHost } from "./mirror-start.ts";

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

export type Operation = "newBody" | "join" | "cut" | "intersect";

export interface MirrorState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  source: MirrorSource;
  objects: readonly string[];
  plane: GeomRef | null;
  operation: Operation;
  targets: readonly string[];
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The first body the step made (newBody), for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface MirrorCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

export class MirrorCommand {
  private state: MirrorState;
  private readonly listeners = new Set<() => void>();
  private editor: MirrorEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: MirrorHost;
  private options: MirrorCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: MirrorHost, options: MirrorCommandOptions = {}, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): MirrorState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      source: "bodies",
      objects: [],
      plane: null,
      operation: "newBody",
      targets: [],
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: MirrorCommandOptions): void {
    this.options = options;
  }

  getState = (): MirrorState => this.state;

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

  /** Starts a new step; with bodies selected beforehand the dialog opens with them chosen. */
  begin(seed: { source?: MirrorSource; objects?: readonly string[]; plane?: GeomRef } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startMirror(this.host, defaultDraft(seed)), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      if (!mirrorStep(this.host.store.getSnapshot(), featureId)) throw new Error(`The document has no mirror step "${featureId}".`);
      this.attach(editMirror(this.host, featureId), "edit");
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
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine" && this.editor) this.editor.set({});
  }

  // ------------------------------------------------------------------------------------------------ changes

  /** Bodies or steps: the objects chosen so far are of the other kind and are dropped. */
  setSource(source: MirrorSource): void {
    if (!this.open() || source === this.state.source) return;
    this.change({ source, objects: [] });
  }

  /** A click on an object: it joins the choice, or leaves it when it was chosen. */
  toggleObject(id: string): "added" | "removed" {
    if (!this.open()) return "removed";
    const now = this.state.objects;
    if (now.includes(id)) {
      this.change({ objects: now.filter((o) => o !== id) });
      return "removed";
    }
    this.change({ objects: [...now, id] });
    return "added";
  }

  clearObjects(): void {
    if (!this.open()) return;
    this.change({ objects: [] });
  }

  setPlane(plane: GeomRef | null): void {
    if (!this.open()) return;
    this.change({ plane });
  }

  setOperation(operation: Operation, offered: readonly string[]): void {
    if (!this.open()) return;
    // newBody has no target, a join keeps the first, cut and intersect keep what is chosen (and still offered).
    const kept = this.state.targets.filter((b) => offered.includes(b));
    const targets = operation === "newBody" ? [] : operation === "join" ? kept.slice(0, 1) : kept;
    this.change({ operation, targets });
  }

  setTargets(targets: readonly string[]): void {
    if (!this.open()) return;
    this.change({ targets });
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    if (this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const bodyId = editor.bodyIds[0] ?? null;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId, mode: s.mode };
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

  private change(patch: Partial<MirrorState>): void {
    this.set({ ...patch, failure: null });
    const s = this.state;
    this.editor?.set({ source: s.source, objects: s.objects, plane: s.plane, choice: { operation: s.operation, targets: s.targets } });
  }

  private attach(editor: MirrorEditor, mode: "create" | "edit"): void {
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
      source: d.source,
      objects: d.objects,
      plane: d.plane,
      operation: d.choice.operation,
      targets: d.choice.targets,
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

  private set(patch: Partial<MirrorState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("mirror");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
