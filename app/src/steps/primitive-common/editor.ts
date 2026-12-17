// The editor of a primitive step (box, cylinder, sphere, torus): the dialog's values are previewed through the engine (model.sync with
// purpose preview, the committed document plus this step), so the preview is exactly what OK produces and the UI computes no geometry.
// OK commits only after the preview of exactly these values succeeded; Cancel sends the committed document again. It is the twin of the
// extrusion's editor (steps/extrude/extrude-editor.ts) for a step that has no input to pick but a plane and numbers.
//
// The plane is where the solid stands and nothing else: no sketch is made on it and nothing is worked out from the face under the pointer;
// the user chose it. A draft without a plane (the dialog is open, the plane is not chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, HalfCubeDocument, PlaneRef, Quantity } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { primitiveFeature, withPrimitive, type OperationChoice } from "./feature.ts";
import type { PrimitiveFeature, PrimitiveType, SizeField } from "./spec.ts";

export interface PrimitiveEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's texts are the command's business). */
export interface PrimitiveDraft {
  /** Null while the user has not chosen it yet. */
  plane: PlaneRef | null;
  centerX: number;
  centerY: number;
  sizes: Readonly<Partial<Record<SizeField, Quantity>>>;
  symmetric: boolean;
  choice: OperationChoice;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noPlane" }
  | { kind: "noTarget" }
  /** An edit stopped the step making a body that steps after it use. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface PrimitiveView {
  featureId: string;
  name: string;
  draft: PrimitiveDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface PrimitiveStart {
  type: PrimitiveType;
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<PrimitiveFeature>;
  draft: PrimitiveDraft;
  /** The body record the step makes while its operation is newBody: its own, or a function that makes one on first use (a step that was a join). */
  body: Body | (() => Body);
  editing: boolean;
  /** The body an existing step made before it was edited (null: it made none); an edit that stops making it must not take it from later steps. */
  madeBefore: string | null;
}

export class PrimitiveEditor {
  readonly featureId: string;
  private view: PrimitiveView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private ownBody: Body | null;
  private readonly makeBody: (() => Body) | null;
  private closed = false;
  private readonly deps: PrimitiveEditorDeps;
  private readonly start: PrimitiveStart;

  constructor(deps: PrimitiveEditorDeps, start: PrimitiveStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.ownBody = typeof start.body === "function" ? null : start.body;
    this.makeBody = typeof start.body === "function" ? start.body : null;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): PrimitiveView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows. */
  set(patch: Partial<PrimitiveDraft>): void {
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
    const doc = this.build(this.deps.store.getSnapshot());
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

  /** The step for the current draft; only with a plane. */
  private feature(): PrimitiveFeature {
    const d = this.view.draft;
    if (!d.plane) throw new Error(`The step "${this.featureId}" has no plane.`);
    const bodyId = d.choice.operation === "newBody" ? this.body().id : "";
    return primitiveFeature(
      this.start.type,
      { id: this.featureId, name: this.view.name, plane: d.plane, centerX: d.centerX, centerY: d.centerY, sizes: d.sizes, symmetric: d.symmetric, bodyId, choice: d.choice },
      this.start.rest,
    );
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const feature = this.feature();
    return withPrimitive(committed, feature, feature.operation === "newBody" ? this.body() : null);
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (!d.plane) return { kind: "noPlane" };
    if (d.choice.operation !== "newBody" && d.choice.targets.length === 0) return { kind: "noTarget" };
    // The step stops making its body (newBody to join, cut or intersect): steps after it that use that body would lose their base.
    if (this.start.editing && this.start.madeBefore && d.choice.operation !== "newBody") {
      const users = laterUsesOfBody(committed, this.featureId, this.start.madeBefore);
      if (users.length > 0) return { kind: "bodyInUse", body: this.start.madeBefore, steps: users };
    }
    const problems = stepProblems(this.build(committed), this.start.type);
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
        const next: PrimitiveView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<PrimitiveView>): void {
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
    case "noPlane":
      return "Choose the plane or flat face the solid stands on first.";
    case "noTarget":
      return "Choose the body the step works on first.";
    case "bodyInUse":
      return `The body "${reason.body}" of this step is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}
