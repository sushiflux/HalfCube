// The preview and the one undo step of a construction step (a plane, an axis or a point), shared by the dialogs and the commands of the three kinds.
//
// The values are previewed through the engine (model.sync with purpose preview: the committed document plus this step), so what OK commits
// is exactly what the engine built. OK waits for the answer to exactly the current values and commits only when the step did not fail there;
// Cancel sends the committed document again. A construction step makes no body, so its preview is the datum in StepStatus.datum (the view
// draws it once the view draws it) and the failure the step reports (reference_lost, datum_degenerate ...).
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { bodiesMadeBy, stepProblemsOf } from "../../document/kinds/derive.ts";
import { creatorLookup } from "../../document/kinds/refs.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, Feature, HalfCubeDocument } from "../../document/types.ts";
import { appendFeature, replaceFeature } from "../../model/doc-edit.ts";
import type { EditOutcome, HalfCubeModel } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { editorHostOf, type ModelPreviewHost } from "../../model/preview-host.ts";

/** A construction step this editor previews and commits. */
export type DatumFeature = ConstructionPlaneFeature | ConstructionAxisFeature | ConstructionPointFeature;

export interface DatumEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The store and the preview of a model (model/preview-host.ts); a model without an engine side cannot preview a construction step and says so. */
export function datumDeps(model: HalfCubeModel): DatumEditorDeps {
  const host = editorHostOf(model, "a construction step");
  return { store: host.store, sync: host.sync };
}

/** What the editor knows about the current values. */
export interface DatumView {
  /** The engine's state of the step for the current values (null: none yet, or no complete values). */
  step: StepStatus | null;
  /** A preview is being computed. */
  pending: boolean;
  /** The engine did not answer the last preview. */
  error: Error | null;
  /** Why the current values cannot be a step of the document at this place (a reference to a later step); null: they can. */
  invalid: string | null;
}

/**
 * What the document check holds against this one step at its place in the document (its references must come before it): the same rules
 * the document check runs for every step (document/step-problems.ts), for this step only.
 */
export function datumProblems(doc: HalfCubeDocument, featureId: string): string[] {
  const creatorOf = creatorLookup(doc.components);
  const built = new Set<string>();
  const earlier = new Map<string, Feature>();
  for (const [i, feature] of doc.timeline.entries()) {
    if (feature.id === featureId) return stepProblemsOf(feature, { doc, path: `document.timeline[${i}]`, built, earlier, creatorOf });
    for (const body of bodiesMadeBy(feature, doc)) built.add(body);
    earlier.set(feature.id, feature);
  }
  return [];
}

export class DatumEditor<F extends DatumFeature> {
  readonly featureId: string;
  private feature: F | null;
  private view: DatumView = { step: null, pending: false, error: null, invalid: null };
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly listeners = new Set<() => void>();

  /** featureId: the step (a new one gets its id from the caller); editing: it replaces the step of that id in place instead of being appended. */
  private readonly deps: DatumEditorDeps;
  private readonly editing: boolean;

  constructor(deps: DatumEditorDeps, featureId: string, editing: boolean, initial: F | null) {
    this.deps = deps;
    this.editing = editing;
    this.featureId = featureId;
    this.feature = initial;
    this.previewNow();
  }

  getView = (): DatumView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The step with new values; null while the values are not complete (a reference not chosen yet): the committed model is shown. */
  set(feature: F | null): void {
    if (this.closed) return;
    if (feature && feature.id !== this.featureId) throw new Error(`The editor of "${this.featureId}" was given the step "${feature.id}".`);
    this.feature = feature;
    this.previewNow();
  }

  /** The document with this step: appended (new) or replaced in place (editing). */
  build(committed: HalfCubeDocument, feature: F): HalfCubeDocument {
    return this.editing ? replaceFeature(committed, feature) : appendFeature(committed, feature);
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The construction step's editor is already closed." };
    if (!this.feature) return { ok: false, reason: "invalid", message: "Choose every reference of the construction step first." };
    if (this.view.invalid) return { ok: false, reason: "invalid", message: this.view.invalid };
    for (;;) {
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const r = await pending;
      if (this.closed) return { ok: false, reason: "invalid", message: "The construction step's editor is already closed." };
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
    const doc = this.build(this.deps.store.getSnapshot(), this.feature);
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

  private previewNow(): void {
    const feature = this.feature;
    if (!feature) {
      this.latest = null;
      this.update({ step: null, pending: false, invalid: null });
      void this.deps.sync.clearPreview();
      return;
    }
    const problems = datumProblems(this.build(this.deps.store.getSnapshot(), feature), this.featureId);
    if (problems.length > 0) {
      // Nothing the engine could build at this place: the committed model stays, the dialog says why.
      this.latest = null;
      this.update({ step: null, pending: false, invalid: problems.join(" ") });
      void this.deps.sync.clearPreview();
      return;
    }
    this.update({ pending: true, invalid: null });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c, feature), features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") this.update({ step: r.value.message.steps.find((s) => s.featureId === this.featureId) ?? null, pending: false, error: null });
      else if (r.kind === "failed") this.update({ pending: false, error: r.error });
    });
  }

  private update(patch: Partial<DatumView>): void {
    this.view = { ...this.view, ...patch };
    for (const l of [...this.listeners]) l();
  }
}
