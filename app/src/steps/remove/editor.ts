// The editor of a remove step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. The twin of the thicken editor for a step whose only input is a list of bodies.
//
// A draft without bodies (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed.
import { bodiesBefore, laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { HalfCubeDocument, RemoveFeature } from "../../document/types.ts";
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { removeFeature, withRemove } from "./feature.ts";

export interface RemoveEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them. */
export interface RemoveDraft {
  bodies: readonly string[];
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noBodies" }
  /** A body that is not there at this place of the timeline: made by a later step, or already ended by a step before. */
  | { kind: "notOffered"; body: string }
  /** Steps after this one still use the body, so they would lose it. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface RemoveView {
  featureId: string;
  name: string;
  draft: RemoveDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface RemoveStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<RemoveFeature>;
  draft: RemoveDraft;
  editing: boolean;
}

export class RemoveEditor {
  readonly featureId: string;
  private view: RemoveView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: RemoveEditorDeps;
  private readonly start: RemoveStart;

  constructor(deps: RemoveEditorDeps, start: RemoveStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): RemoveView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<RemoveDraft>): void {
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

  private feature(): RemoveFeature {
    return removeFeature({ id: this.featureId, name: this.view.name, bodies: this.view.draft.bodies }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withRemove(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const bodies = this.view.draft.bodies;
    if (bodies.length === 0) return { kind: "noBodies" };
    const offered = bodiesBefore(committed, this.start.editing ? this.featureId : null, this.deps.store.activeComponent);
    const missing = bodies.find((b) => !offered.includes(b));
    if (missing !== undefined) return { kind: "notOffered", body: missing };
    // The steps after this one (an edit keeps its place; a new step goes at the rollback marker, so the steps behind it come after it).
    const built = this.build(committed);
    for (const body of bodies) {
      const users = laterUsesOfBody(built, this.featureId, body);
      if (users.length > 0) return { kind: "bodyInUse", body, steps: users };
    }
    const problems = stepProblems(built, "remove");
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
        const next: RemoveView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<RemoveView>): void {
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
    case "noBodies":
      return "Choose the bodies to remove first.";
    case "notOffered":
      return `The body "${reason.body}" is not there at this place of the timeline (a later step makes it, or an earlier step already took it out of the result).`;
    case "bodyInUse":
      return `The body "${reason.body}" is used by ${reason.steps.map((id) => `"${id}"`).join(", ")} after this step; take it out only when no step after it needs it.`;
    case "document":
      return reason.text;
  }
}
