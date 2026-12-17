// The editor of a combine step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. The twin of the thicken editor (steps/thicken/editor.ts) for a step that makes no body: the
// target is changed in place and the tools end with the step.
//
// A draft without a target or without tools (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { CombineFeature, HalfCubeDocument } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { combineFeature, withCombine } from "./feature.ts";
import type { CombineOperation } from "./spec.ts";

export interface CombineEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them. */
export interface CombineDraft {
  /** The body that is changed; null while it is not chosen. */
  target: string | null;
  tools: readonly string[];
  operation: CombineOperation;
  keepTools: boolean;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noTarget" }
  | { kind: "noTools" }
  /** A tool is the target. The dialog never lets this happen (choosing one removes the other); a command or a script can. */
  | { kind: "targetIsTool"; body: string }
  /** Steps after this one still use a tool that the step would end. */
  | { kind: "toolInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface CombineView {
  featureId: string;
  name: string;
  draft: CombineDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface CombineStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<CombineFeature>;
  draft: CombineDraft;
  editing: boolean;
}

export class CombineEditor {
  readonly featureId: string;
  private view: CombineView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: CombineEditorDeps;
  private readonly start: CombineStart;

  constructor(deps: CombineEditorDeps, start: CombineStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): CombineView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<CombineDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The command is already closed." };
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) return { ok: false, reason: "invalid", message: invalidText(invalid) };
    // Wait for the answer to exactly the current values (a newer set replaces the promise).
    for (;;) {
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const r = await pending;
      if (this.closed) return { ok: false, reason: "invalid", message: "The command is already closed." };
      if (pending !== this.latest) continue;
      if (r.kind === "superseded") {
        this.previewNow();
        continue;
      }
      if (r.kind === "failed") return { ok: false, reason: "engine", error: r.error };
      const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
      if (step?.problem && step.state === "error") return { ok: false, reason: "rejected", problem: step.problem, conflicting: [], redundant: [] };
      break;
    }
    const doc = this.build(this.deps.store.getSnapshot());
    this.closed = true;
    this.deps.store.commit(doc);
    void this.deps.sync.clearPreview();
    return { ok: true };
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    void this.deps.sync.clearPreview();
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** The step for the values now; only called once the values name a target. */
  private feature(): CombineFeature {
    const d = this.view.draft;
    return combineFeature({ id: this.featureId, name: this.view.name, target: d.target ?? "", tools: d.tools, operation: d.operation, keepTools: d.keepTools }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withCombine(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (d.target === null) return { kind: "noTarget" };
    if (d.tools.length === 0) return { kind: "noTools" };
    if (d.tools.includes(d.target)) return { kind: "targetIsTool", body: d.target };
    // A tool that this step ends cannot be used by a step after it: that step would lose it. An existing step can have such steps after it, and
    // so can a new one: it goes at the rollback marker, in front of the steps behind the marker, which the built document already has after it.
    const built = this.build(committed);
    if (!d.keepTools) {
      for (const body of d.tools) {
        const users = laterUsesOfBody(built, this.featureId, body);
        if (users.length > 0) return { kind: "toolInUse", body, steps: users };
      }
    }
    const problems = stepProblems(built, "combine");
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  private previewNow(): void {
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) {
      // Nothing the engine could build: the committed model stays, the dialog says why.
      this.latest = null;
      this.update({ invalid, pending: false, step: null });
      void this.deps.sync.clearPreview();
      return;
    }
    this.update({ invalid: null, pending: true });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c), features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
        const next: CombineView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<CombineView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

/** The English sentence of an invalid reason, for a command's refusal. */
export function invalidText(reason: InvalidReason): string {
  switch (reason.kind) {
    case "noTarget":
      return "Choose the target body first.";
    case "noTools":
      return "Choose at least one tool body first.";
    case "targetIsTool":
      return `The body "${reason.body}" is the target; a body cannot be combined with itself.`;
    case "toolInUse":
      return `The body "${reason.body}" is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; this step would end it. Keep the tools, or choose another body.`;
    case "document":
      return reason.text;
  }
}
