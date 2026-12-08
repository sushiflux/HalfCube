// The preview and the one undo step of a coordinate system, shared by the dialog and the commands.
//
// The values are previewed through the engine (model.sync with purpose preview: the committed document plus this step), so what OK commits is
// what the engine built. OK waits for the answer to exactly the current values and commits only when the step did not fail there; Cancel sends
// the committed document again. The step makes no body: its preview is the frame the engine reports (StepStatus.frame) or why it failed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { CoordinateSystemFeature, HalfCubeDocument } from "../../document/types.ts";
import { appendFeature, replaceFeature } from "../../model/doc-edit.ts";
import type { EditOutcome, HalfCubeModel } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";
import { datumProblems } from "../construction-common/datum-editor.ts";

/** What the editor knows about the current values. */
export interface CoordinateSystemView {
  /** The engine's state of the step for the current values (null: none yet, or a reference is missing). */
  step: StepStatus | null;
  /** A preview is being computed. */
  pending: boolean;
  /** The engine did not answer the last preview. */
  error: Error | null;
  /** Why the current values cannot be a step at this place (a reference to a later step); null: they can. */
  invalid: string | null;
}

export const EMPTY_VIEW: CoordinateSystemView = { step: null, pending: false, error: null, invalid: null };

const CLOSED: EditOutcome = { ok: false, reason: "invalid", message: "The editor of the coordinate system is already closed." };

export class CoordinateSystemEditor {
  readonly featureId: string;
  private readonly store: DocumentStore;
  private readonly sync: ModelPreviewHost;
  private readonly editing: boolean;
  private feature: CoordinateSystemFeature | null;
  private view: CoordinateSystemView = EMPTY_VIEW;
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly listeners = new Set<() => void>();

  /** editing: the step replaces the one of its id in place instead of being appended. A model without an engine side cannot preview and throws. */
  constructor(model: HalfCubeModel, featureId: string, editing: boolean, initial: CoordinateSystemFeature | null) {
    const host = editorHostOf(model, "a coordinate system");
    this.store = host.store;
    this.sync = host.sync;
    this.featureId = featureId;
    this.editing = editing;
    this.feature = initial;
    this.previewNow();
  }

  getView = (): CoordinateSystemView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The step with new values; null while a reference is missing: the committed model is shown. */
  set(feature: CoordinateSystemFeature | null): void {
    if (this.closed) return;
    if (feature && feature.id !== this.featureId) throw new Error(`The editor of "${this.featureId}" was given the step "${feature.id}".`);
    this.feature = feature;
    this.previewNow();
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return CLOSED;
    for (;;) {
      if (!this.feature) return { ok: false, reason: "invalid", message: "Choose every reference of the coordinate system first." };
      if (this.view.invalid !== null) return { ok: false, reason: "invalid", message: this.view.invalid };
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const answer = await pending;
      if (this.closed) return CLOSED;
      // The values changed while the answer was on its way: only the answer to the current ones counts.
      if (pending !== this.latest) continue;
      if (answer.kind === "superseded") {
        this.previewNow();
        continue;
      }
      if (answer.kind === "failed") return { ok: false, reason: "engine", error: answer.error };
      const step = this.stepOf(answer.value);
      if (step?.state === "error" && step.problem) return { ok: false, reason: "rejected", problem: step.problem, conflicting: [], redundant: [] };
      const doc = this.build(this.store.getSnapshot(), this.feature);
      this.closed = true;
      this.store.commit(doc);
      void this.sync.clearPreview();
      return { ok: true };
    }
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    void this.sync.clearPreview();
  }

  private build(committed: HalfCubeDocument, feature: CoordinateSystemFeature): HalfCubeDocument {
    return this.editing ? replaceFeature(committed, feature) : appendFeature(committed, feature);
  }

  private stepOf(reply: Reply<"model.sync">): StepStatus | null {
    return reply.message.steps.find((s) => s.featureId === this.featureId) ?? null;
  }

  private previewNow(): void {
    const feature = this.feature;
    const problems = feature ? datumProblems(this.build(this.store.getSnapshot(), feature), this.featureId) : [];
    if (!feature || problems.length > 0) {
      // Nothing the engine could build: the committed model stays, the dialog says what is missing or why.
      this.latest = null;
      this.update({ ...EMPTY_VIEW, invalid: problems.length > 0 ? problems.join(" ") : null });
      void this.sync.clearPreview();
      return;
    }
    this.update({ ...this.view, pending: true, invalid: null });
    const promise = this.sync.setPreview({ build: (c) => this.build(c, feature), features: [this.featureId] });
    this.latest = promise;
    void promise.then((answer) => {
      if (this.closed || promise !== this.latest) return;
      if (answer.kind === "done") this.update({ step: this.stepOf(answer.value), pending: false, error: null, invalid: null });
      else if (answer.kind === "failed") this.update({ ...this.view, pending: false, error: answer.error });
    });
  }

  private update(view: CoordinateSystemView): void {
    this.view = view;
    for (const l of [...this.listeners]) l();
  }
}
