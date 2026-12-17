// The editor of a sweep step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document
// plus this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly
// these values succeeded; Cancel sends the committed document again. It is the twin of the primitive editor (steps/primitive-common/editor.ts)
// for a step whose inputs are sketch areas and a path chain.
//
// A draft without profiles or without a path (the dialog is open, the user has not chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, HalfCubeDocument, ProfileRef, Quantity, Scalar, SweepFeature } from "../../document/types.ts";
import { withSketchVisible, type StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { sweepFeature, withSweep, type OperationChoice, type SweepOrientation } from "./sweep-feature.ts";

export interface SweepEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's texts are the command's business). */
export interface SweepDraft {
  profiles: readonly ProfileRef[];
  /** The path chain in order (curves of sketches, edges of bodies); empty while the user has not chosen it yet. */
  path: readonly GeomRef[];
  orientation: SweepOrientation;
  twist: Quantity | null;
  scale: Scalar | null;
  choice: OperationChoice;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noProfile" }
  | { kind: "noPath" }
  | { kind: "noTarget" }
  /** An edit stopped the step making a body that steps after it use. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface SweepView {
  featureId: string;
  name: string;
  draft: SweepDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface SweepStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<SweepFeature>;
  draft: SweepDraft;
  /** The body record the step makes while its operation is newBody: its own, or a function that makes one on first use (a step that was a join). */
  body: Body | (() => Body);
  editing: boolean;
  /** The body an existing step made before it was edited (null: it made none); an edit that stops making it must not take it from later steps. */
  madeBefore: string | null;
}

export class SweepEditor {
  readonly featureId: string;
  private view: SweepView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private ownBody: Body | null;
  private readonly makeBody: (() => Body) | null;
  private closed = false;
  private readonly deps: SweepEditorDeps;
  private readonly start: SweepStart;

  constructor(deps: SweepEditorDeps, start: SweepStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.ownBody = typeof start.body === "function" ? null : start.body;
    this.makeBody = typeof start.body === "function" ? start.body : null;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): SweepView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows. */
  set(patch: Partial<SweepDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /**
   * The values cannot be read (a field holds a text that is no number): nothing is previewed and the committed model is shown, the draft
   * keeps its last good values. OK is the command's to refuse while a field is wrong.
   */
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
    const built = this.build(this.deps.store.getSnapshot());
    // A new step made from sketch areas hides the sketches it used, in the same undo step: their lines lie on the new body and would cover its
    // faces (undo shows them again, same rule as the extrusion). An edit leaves the eyes as they are.
    const doc = this.start.editing ? built : [...new Set(this.view.draft.profiles.map((p) => p.sketch))].reduce((d, sketch) => withSketchVisible(d, sketch, false), built);
    this.closed = true;
    commitStep(this.deps.store, doc, this.featureId);
    void this.deps.sync.clearPreview();
    return { ok: true };
  }

  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    void this.deps.sync.clearPreview();
  }

  /** The id of the body the step makes now (null while its operation works on existing bodies). */
  get bodyId(): string | null {
    return this.view.draft.choice.operation === "newBody" ? this.body().id : null;
  }

  // ------------------------------------------------------------------------------------------------ internals

  private body(): Body {
    this.ownBody ??= this.makeBody ? this.makeBody() : null;
    if (!this.ownBody) throw new Error(`The step "${this.featureId}" has no body record to make.`);
    return this.ownBody;
  }

  /** The step for the current draft; only with profiles and a path. */
  private feature(): SweepFeature {
    const d = this.view.draft;
    if (d.path.length === 0 || d.profiles.length === 0) throw new Error(`The step "${this.featureId}" has no profile or no path.`);
    const bodyId = d.choice.operation === "newBody" ? this.body().id : "";
    return sweepFeature(
      { id: this.featureId, name: this.view.name, profiles: d.profiles, path: d.path, orientation: d.orientation, twist: d.twist, scale: d.scale, bodyId, choice: d.choice },
      this.start.rest,
    );
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const feature = this.feature();
    return withSweep(committed, feature, feature.operation === "newBody" ? this.body() : null);
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (d.profiles.length === 0) return { kind: "noProfile" };
    if (d.path.length === 0) return { kind: "noPath" };
    if (d.choice.operation !== "newBody" && d.choice.targets.length === 0) return { kind: "noTarget" };
    // The step stops making its body (newBody to join, cut or intersect): steps after it that use that body would lose their base.
    if (this.start.editing && this.start.madeBefore && d.choice.operation !== "newBody") {
      const users = laterUsesOfBody(committed, this.featureId, this.start.madeBefore);
      if (users.length > 0) return { kind: "bodyInUse", body: this.start.madeBefore, steps: users };
    }
    const problems = stepProblems(this.build(committed), "sweep");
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
        const next: SweepView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<SweepView>): void {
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
    case "noProfile":
      return "Choose the closed areas of a sketch to sweep first.";
    case "noPath":
      return "Choose the path to sweep along first.";
    case "noTarget":
      return "Choose the body the step works on first.";
    case "bodyInUse":
      return `The body "${reason.body}" of this step is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}
