// The editor of a draft step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. The twin of the scale editor (steps/scale/editor.ts): a draft makes no body, the body it
// names keeps its id and is changed in place, so there are no body records and no body that could still be in use.
//
// A draft without faces or without a neutral plane (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, DraftFeature, GeomRef, HalfCubeDocument, Quantity } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { draftFeature, withDraft } from "./feature.ts";

export interface DraftEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's text is the command's business). */
export interface DraftDraft {
  faces: readonly BodyFaceRef[];
  /** The plane the faces tilt about; null while none is chosen. */
  neutral: GeomRef | null;
  /** The pull direction; null: it follows the neutral plane (the plane's normal). */
  pull: GeomRef | null;
  angle: Quantity;
  /** The angle of the other side of the neutral plane; null: one-sided. */
  angle2: Quantity | null;
  flip: boolean;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noFaces" }
  | { kind: "noNeutral" }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface DraftView {
  featureId: string;
  name: string;
  draft: DraftDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface DraftStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<DraftFeature>;
  draft: DraftDraft;
}

export class DraftEditor {
  readonly featureId: string;
  private view: DraftView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: DraftEditorDeps;
  private readonly start: DraftStart;

  constructor(deps: DraftEditorDeps, start: DraftStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): DraftView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<DraftDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /** An angle cannot be read (the field holds a text that is no number): nothing is previewed and the committed model is shown. */
  pause(): void {
    if (this.closed) return;
    this.latest = null;
    this.update({ pending: false, step: null });
    void this.deps.sync.clearPreview();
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

  /** The step for the values; only called once a neutral plane is chosen (invalidReason refuses before). */
  private feature(): DraftFeature {
    const d = this.view.draft;
    if (!d.neutral) throw new Error(`The step "${this.featureId}" has no neutral plane.`);
    return draftFeature({ id: this.featureId, name: this.view.name, faces: d.faces, neutral: d.neutral, pull: d.pull, angle: d.angle, angle2: d.angle2, flip: d.flip }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withDraft(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (d.faces.length === 0) return { kind: "noFaces" };
    if (d.neutral === null) return { kind: "noNeutral" };
    const problems = stepProblems(this.build(committed), "draft");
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
        const next: DraftView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<DraftView>): void {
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
    case "noFaces":
      return "Choose the faces to tilt first.";
    case "noNeutral":
      return "Choose the neutral plane first.";
    case "document":
      return reason.text;
  }
}
