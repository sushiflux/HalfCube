// The editor of a replace face step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document
// plus this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these
// values succeeded; Cancel sends the committed document again. The twin of the offset face editor (steps/offsetFace/editor.ts) for a step whose
// input is a set of faces of one body and a target: the body keeps its id and is changed in place, so there are no body records.
//
// A draft without faces or without a target (the dialog is open, not everything is chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, GeomRef, HalfCubeDocument, ReplaceFaceFeature } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { replaceFaceFeature, withReplaceFace } from "./feature.ts";

export interface ReplaceFaceEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's text is the command's business). */
export interface ReplaceFaceDraft {
  faces: readonly BodyFaceRef[];
  /** The surface that replaces the faces: a face of a body (any surface), an origin plane or a construction plane; null while none is chosen. */
  target: GeomRef | null;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noFaces" }
  | { kind: "noTarget" }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface ReplaceFaceView {
  featureId: string;
  name: string;
  draft: ReplaceFaceDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface ReplaceFaceStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<ReplaceFaceFeature>;
  draft: ReplaceFaceDraft;
}

export class ReplaceFaceEditor {
  readonly featureId: string;
  private view: ReplaceFaceView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: ReplaceFaceEditorDeps;
  private readonly start: ReplaceFaceStart;

  constructor(deps: ReplaceFaceEditorDeps, start: ReplaceFaceStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): ReplaceFaceView => this.view;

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
  set(patch: Partial<ReplaceFaceDraft>): void {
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

  /** The step for the draft; only called once the draft has a target (invalidReason first). */
  private feature(): ReplaceFaceFeature {
    const d = this.view.draft;
    if (!d.target) throw new Error("A replace face step needs a target.");
    return replaceFaceFeature({ id: this.featureId, name: this.view.name, faces: d.faces, target: d.target }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withReplaceFace(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    if (this.view.draft.faces.length === 0) return { kind: "noFaces" };
    if (this.view.draft.target === null) return { kind: "noTarget" };
    const problems = stepProblems(this.build(committed), "replaceFace");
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
        const next: ReplaceFaceView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<ReplaceFaceView>): void {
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
      return "Choose the faces to replace first.";
    case "noTarget":
      return "Choose the target that replaces the faces first.";
    case "document":
      return reason.text;
  }
}
