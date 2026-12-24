// The dialog command of the combine step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed?)--> dialog (a new step; target and tools are chosen with clicks in the view while the dialog is open)
//   idle --edit(step)-----> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// Every change goes to the editor, which previews it through the engine. While the command runs it holds the model preview (claimed from the
// command workspace), so scripted commands answer busy instead of replacing the preview under the open dialog. The combine has no number to
// type, so nothing here reads text.
import type { DialogOwner } from "../../commands/workspace.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { TargetOperation } from "../../ui/feature-dialog/index.ts";
import type { CombineEditor, InvalidReason } from "./editor.ts";
import { combineStep } from "./feature.ts";
import { fieldToFill, pickBody, type PickField, type PickOutcome } from "./pick.ts";
import { defaultDraft, editCombine, startCombine, type CombineHost } from "./start.ts";
import type { CombineDraft } from "./editor.ts";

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

export interface CombineState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  target: string | null;
  tools: readonly string[];
  operation: TargetOperation;
  keepTools: boolean;
  /** The pick field that takes the next click in the view. */
  active: PickField;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  /** The body the step changed (the target), for the selection after OK. */
  bodyId: string | null;
  mode: "create" | "edit";
}

export interface CombineCommandOptions {
  onCommitted?: (step: CommittedStep) => void;
}

export class CombineCommand {
  private state: CombineState;
  private readonly listeners = new Set<() => void>();
  private editor: CombineEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: CombineHost;
  private options: CombineCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: CombineHost, options: CombineCommandOptions = {}, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): CombineState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      target: null,
      tools: [],
      operation: "join",
      keepTools: false,
      active: "target",
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: CombineCommandOptions): void {
    this.options = options;
  }

  getState = (): CombineState => this.state;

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

  /** Starts a new step; with bodies selected beforehand the dialog opens with them chosen (the first is the target). */
  begin(seed: Partial<CombineDraft> = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startCombine(this.host, defaultDraft(seed)), "create");
  }

  /** Opens an existing step; with `repick` what an earlier step ended is cleared at once, as "Neu wählen" does (a step whose body is gone). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      if (!combineStep(this.host.store.getSnapshot(), featureId)) throw new Error(`The document has no combine step "${featureId}".`);
      this.attach(editCombine(this.host, featureId), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
    if (options.repick) this.repickLost();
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

  /** The pick field that takes the next click in the view. */
  setActive(active: PickField): void {
    if (!this.open() || active === this.state.active) return;
    this.set({ active });
  }

  /** A click on a body in the view (see pick.ts); the caller says what the outcome was, in words. */
  pick(body: string): PickOutcome {
    if (!this.open()) return { kind: "notOffered" };
    const s = this.state;
    const outcome = pickBody(s, body, this.offered());
    if (outcome.kind === "changed") this.change({ target: outcome.target, tools: outcome.tools, active: outcome.active });
    return outcome;
  }

  setTarget(target: string | null): void {
    if (!this.open()) return;
    // A body is either the target or a tool.
    this.change({ target, tools: this.state.tools.filter((b) => b !== target), active: fieldToFill(target) });
  }

  setTools(tools: readonly string[]): void {
    if (!this.open()) return;
    this.change({ tools: tools.filter((b) => b !== this.state.target), active: "tools" });
  }

  setOperation(operation: TargetOperation): void {
    if (!this.open()) return;
    this.change({ operation });
  }

  setKeepTools(keepTools: boolean): void {
    if (!this.open()) return;
    this.change({ keepTools });
  }

  /** "Neu wählen" at the target: the target is cleared and takes the next click. */
  repickTarget(): void {
    this.setTarget(null);
  }

  /** "Neu wählen" at the tools: the tools that are gone (an earlier step ended them) are taken out, the others stay; the tools take the next click. */
  repickTools(): void {
    if (!this.open()) return;
    const offered = this.offered();
    this.change({ tools: this.state.tools.filter((b) => offered.includes(b)), active: "tools" });
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    if (this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", bodyId: s.target, mode: s.mode };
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

  /** The bodies the step may use at its place of the timeline. */
  private offered(): string[] {
    return bodiesBefore(this.host.store.getSnapshot(), this.state.mode === "edit" ? this.state.featureId : null, this.host.store.activeComponent);
  }

  /** What an earlier step ended or a later step makes is no longer chosen. */
  private repickLost(): void {
    const offered = this.offered();
    const target = this.state.target !== null && offered.includes(this.state.target) ? this.state.target : null;
    this.change({ target, tools: this.state.tools.filter((b) => offered.includes(b)), active: fieldToFill(target) });
  }

  private change(patch: Partial<CombineState>): void {
    this.set({ ...patch, failure: null });
    const s = this.state;
    this.editor?.set({ target: s.target, tools: s.tools, operation: s.operation, keepTools: s.keepTools });
  }

  private attach(editor: CombineEditor, mode: "create" | "edit"): void {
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
      target: d.target,
      tools: d.tools,
      operation: d.operation,
      keepTools: d.keepTools,
      active: fieldToFill(d.target),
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

  private set(patch: Partial<CombineState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("combine");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
