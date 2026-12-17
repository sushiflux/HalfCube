// The editor of a step that inserts a mesh: its values are previewed through the engine (model.sync with purpose preview, the committed document plus this
// step), so the preview is exactly what OK produces. OK commits only after the preview of exactly these values succeeded, as one undo step; Cancel shows
// the committed document again. The step keeps its body id when it is edited, also with another file.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, HalfCubeDocument, MeshImportFeature } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { meshImportFeature, withMeshImport, type MeshDraft } from "./feature.ts";

export interface MeshImportEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

export interface MeshImportStart {
  id: string;
  name: string;
  body: Body;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<MeshImportFeature>;
  draft: MeshDraft;
}

export interface MeshImportView {
  draft: MeshDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  /** The document check refuses the values: its own sentence (English). */
  invalid: string | null;
  /** The engine did not answer the last preview. */
  error: Error | null;
}

const CLOSED: EditOutcome = { ok: false, reason: "invalid", message: "The command is already closed." };

export class MeshImportEditor {
  readonly start: MeshImportStart;
  private view: MeshImportView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: MeshImportEditorDeps;

  constructor(deps: MeshImportEditorDeps, start: MeshImportStart) {
    this.deps = deps;
    this.start = start;
    this.view = { draft: start.draft, step: null, pending: false, invalid: null, error: null };
    this.previewNow();
  }

  /** The step this command makes or edits. */
  get featureId(): string {
    return this.start.id;
  }

  getView = (): MeshImportView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<MeshDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /** A field does not read: nothing is previewed and the committed model is shown. */
  pause(): void {
    if (this.closed) return;
    this.latest = null;
    this.update({ pending: false, step: null, error: null });
    void this.deps.sync.clearPreview();
  }

  async commit(): Promise<EditOutcome> {
    // Wait for the answer to exactly the current values (a newer set replaces the promise).
    for (;;) {
      if (this.closed) return CLOSED;
      if (this.view.invalid !== null) return { ok: false, reason: "invalid", message: this.view.invalid };
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const r = await pending;
      if (this.closed) return CLOSED;
      if (pending !== this.latest) continue;
      if (r.kind === "superseded") {
        this.previewNow();
        continue;
      }
      if (r.kind === "failed") return { ok: false, reason: "engine", error: r.error };
      const step = r.value.message.steps.find((s) => s.featureId === this.start.id);
      if (step?.problem && step.state === "error") return { ok: false, reason: "rejected", problem: step.problem, conflicting: [], redundant: [] };
      break;
    }
    const doc = this.build(this.deps.store.getSnapshot());
    this.closed = true;
    commitStep(this.deps.store, doc, this.start.id);
    void this.deps.sync.clearPreview();
    return { ok: true };
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    void this.deps.sync.clearPreview();
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const { id, name, body, rest } = this.start;
    return withMeshImport(committed, meshImportFeature({ ...this.view.draft, id, name, body: body.id }, rest), body);
  }

  private previewNow(): void {
    const problems = stepProblems(this.build(this.deps.store.getSnapshot()), "meshImport");
    if (problems.length > 0) {
      this.latest = null;
      this.update({ invalid: problems.join(" "), pending: false, step: null, error: null });
      void this.deps.sync.clearPreview();
      return;
    }
    this.update({ invalid: null, pending: true });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c), features: [this.start.id] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") this.update({ step: r.value.message.steps.find((s) => s.featureId === this.start.id) ?? null, pending: false, error: null });
      else if (r.kind === "failed") this.update({ pending: false, error: r.error });
    });
  }

  private update(patch: Partial<MeshImportView>): void {
    this.view = { ...this.view, ...patch };
    for (const l of [...this.listeners]) l();
  }
}
