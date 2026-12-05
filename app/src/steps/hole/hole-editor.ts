// The editor of a hole step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus this
// step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. The same shape as the coil's editor (steps/coil/coil-editor.ts), for a step that makes no
// body: it changes the body it names, so there is no body record to keep.
//
// Values that cannot become a step yet (no place for the holes, no body) are not previewed; the dialog says what is missing.
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { HalfCubeDocument, HoleFeature } from "../../document/types.ts";
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { appendFeature, findFeature, replaceFeature } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";

export interface HoleEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values the dialog sets: the step, or why there is none yet. */
export type HoleDraft = { feature: HoleFeature } | { missing: "placement" | "body" };

/** Why values cannot become a step at all: the dialog words it (its own language); `invalidText` is the English sentence for commands and logs. */
export type HoleInvalid = { kind: "noPlacement" } | { kind: "noBody" } | { kind: "document"; text: string };

export function invalidText(reason: HoleInvalid): string {
  switch (reason.kind) {
    case "noPlacement":
      return "Choose where the holes go first: points of a sketch, or a face with two edges.";
    case "noBody":
      return "Choose the body the holes are cut into first.";
    case "document":
      return reason.text;
  }
}

export interface HoleView {
  featureId: string;
  name: string;
  /** The engine's state of the step for the current values; null before the first answer. */
  step: StepStatus | null;
  /** A preview is being computed. */
  pending: boolean;
  /** The engine did not answer (crash, restart, time limit). */
  error?: Error;
  /** Why the current values cannot become a step at all. */
  invalid?: HoleInvalid;
}

export interface HoleStart {
  /** The step as it starts (new: ids and names chosen by the caller; editing: the existing step). */
  feature: HoleFeature;
  /** The draft a new step starts with (without a place for the holes it is not a step yet). */
  draft: HoleDraft;
  editing: boolean;
}

/** The document with this hole step: replaced in place when the timeline has it, appended otherwise. */
export function withHole(doc: HalfCubeDocument, feature: HoleFeature): HalfCubeDocument {
  return findFeature(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}

export class HoleEditor {
  readonly featureId: string;
  private view: HoleView;
  private draft: HoleDraft;
  private readonly listeners = new Set<() => void>();
  private readonly deps: HoleEditorDeps;
  private readonly start: HoleStart;
  /** Answer for the current values (replaced on every set). */
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;

  constructor(deps: HoleEditorDeps, start: HoleStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.feature.id;
    this.draft = start.draft;
    this.view = { featureId: start.feature.id, name: start.feature.name, step: null, pending: false };
    this.previewNow();
  }

  getView = (): HoleView => this.view;

  /** The step the editor holds now, or null while a place or a body is missing. */
  getFeature = (): HoleFeature | null => ("feature" in this.draft ? this.draft.feature : null);

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Replaces the values; the preview follows (the last one wins). */
  set(draft: HoleDraft): void {
    if (this.closed) return;
    this.draft = draft;
    this.previewNow();
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The hole command is already closed." };
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) return { ok: false, reason: "invalid", message: invalidText(invalid) };
    // Wait for the answer to exactly the current values (a newer set replaces the promise).
    for (;;) {
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const r = await pending;
      if (this.closed) return { ok: false, reason: "invalid", message: "The hole command is already closed." };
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

  private feature(): HoleFeature {
    if (!("feature" in this.draft)) throw new Error(`The hole "${this.featureId}" has no place or no body yet.`);
    return this.draft.feature;
  }

  /** The document with this step: appended (new) or replaced in place (editing). */
  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withHole(committed, this.feature());
  }

  /** Why the current values cannot become a step on top of the committed document, or null. */
  private invalidReason(committed: HalfCubeDocument): HoleInvalid | null {
    if ("missing" in this.draft) return { kind: this.draft.missing === "placement" ? "noPlacement" : "noBody" };
    const problems = stepProblems(this.build(committed), "hole");
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  private previewNow(): void {
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) {
      // Nothing the engine could build: the committed model stays, the view says why.
      this.latest = null;
      this.update({ invalid, pending: false });
      void this.deps.sync.clearPreview();
      return;
    }
    if (this.view.invalid !== undefined) {
      const next = { ...this.view };
      delete next.invalid;
      this.view = next;
    }
    this.update({ pending: true, name: this.feature().name });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c), features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
        const next: HoleView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<HoleView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
