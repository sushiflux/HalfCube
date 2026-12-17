// The editor of an offset face step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document
// plus this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these
// values succeeded; Cancel sends the committed document again. The twin of the scale editor (steps/scale/editor.ts) for a step whose input is a set
// of faces of one body: the body keeps its id and is changed in place, so there are no body records and no body that could still be in use.
//
// A draft without faces (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, HalfCubeDocument, OffsetFaceFeature, Quantity } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { offsetFaceFeature, withOffsetFace } from "./feature.ts";
import type { OffsetFaceTool } from "./spec.ts";

export interface OffsetFaceEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's text is the command's business). */
export interface OffsetFaceDraft {
  faces: readonly BodyFaceRef[];
  distance: Quantity;
  /** Which command writes the step; an edit keeps the one that made it. */
  tool: OffsetFaceTool;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noFaces" }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface OffsetFaceView {
  featureId: string;
  name: string;
  draft: OffsetFaceDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface OffsetFaceStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<OffsetFaceFeature>;
  draft: OffsetFaceDraft;
}

export class OffsetFaceEditor {
  readonly featureId: string;
  private view: OffsetFaceView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: OffsetFaceEditorDeps;
  private readonly start: OffsetFaceStart;

  constructor(deps: OffsetFaceEditorDeps, start: OffsetFaceStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): OffsetFaceView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The body the step changes (the body of its faces), null while no face is chosen. */
  get bodyId(): string | null {
    return this.view.draft.faces[0]?.body ?? null;
  }

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<OffsetFaceDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /** The distance cannot be read (the field holds a text that is no number, or 0): nothing is previewed and the committed model is shown. */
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

  private feature(): OffsetFaceFeature {
    const d = this.view.draft;
    return offsetFaceFeature({ id: this.featureId, name: this.view.name, faces: d.faces, distance: d.distance, tool: d.tool }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withOffsetFace(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    if (this.view.draft.faces.length === 0) return { kind: "noFaces" };
    const problems = stepProblems(this.build(committed), "offsetFace");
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
        const next: OffsetFaceView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<OffsetFaceView>): void {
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
      return "Choose the faces to move first.";
    case "document":
      return reason.text;
  }
}
