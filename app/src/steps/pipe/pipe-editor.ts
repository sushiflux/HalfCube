// The editor of a pipe step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these
// values succeeded; Cancel sends the committed document again. The same shape as the coil's editor (steps/coil/coil-editor.ts), for a step whose
// input is a path chain: a pipe consumes no sketch areas, so committing it hides no sketch.
//
// A step without a path (the dialog is open, the user has not chosen yet) is not previewed and cannot be committed.
import { pruneAnalyses } from "../../document/analysis-targets.ts";
import { bodiesBefore, laterUsesOfBody } from "../../document/extrude-input.ts";
import { splitTargets } from "../../document/kinds/body-operation.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, HalfCubeDocument, PipeFeature } from "../../document/types.ts";
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { appendFeature, bodyOf, findFeature, replaceFeature, withBody } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";

export interface PipeEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values the dialog sets: the step's own fields (its body and targets are decided here from the operation) and the target bodies. */
export interface PipeValues {
  feature: PipeFeature;
  targets: readonly string[];
}

/** Why values cannot become a step at all: the dialog words it (its own language); `invalidText` is the English sentence for commands and logs. */
export type PipeInvalid =
  | { kind: "noPath" }
  | { kind: "noTarget" }
  | { kind: "notBefore"; body: string }
  | { kind: "inUse"; body: string; steps: readonly string[] }
  | { kind: "document"; text: string };

export function invalidText(reason: PipeInvalid): string {
  switch (reason.kind) {
    case "noPath":
      return "Choose the path the pipe runs along first.";
    case "noTarget":
      return "Choose the body the pipe works on.";
    case "notBefore":
      return `The body "${reason.body}" is not made by a step before this pipe.`;
    case "inUse":
      return `The body "${reason.body}" of this pipe is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}

export interface PipeView {
  featureId: string;
  name: string;
  bodyId: string;
  /** The engine's state of the step for the current values; null before the first answer. */
  step: StepStatus | null;
  /** A preview is being computed. */
  pending: boolean;
  /** The engine did not answer (crash, restart, time limit). */
  error?: Error;
  /** Why the current values cannot become a step at all; the dialog words it. */
  invalid?: PipeInvalid;
}

export interface PipeStart {
  /** New step: the step with ids and names chosen by the caller. Editing: the existing step. */
  feature: PipeFeature;
  /** The body record the step makes while its operation is newBody (createdBy is the step), or a function that makes it on first use. */
  body: Body | (() => Body);
  editing: boolean;
}

/** The document with this pipe step: replaced in place when the timeline has it, appended otherwise, with the body it makes (newBody) or none. */
export function withPipe(doc: HalfCubeDocument, feature: PipeFeature, made: Body | null): HalfCubeDocument {
  const existing = findFeature(doc, feature.id);
  const placed = existing ? replaceFeature(doc, feature) : appendFeature(doc, feature);
  if (feature.operation === "newBody") {
    if (!made || made.id !== feature.body || made.createdBy !== feature.id) {
      throw new Error(`The pipe "${feature.id}" makes the body "${feature.body}" but was given ${made ? `the body "${made.id}" of "${made.createdBy}"` : "no body record"}.`);
    }
    return bodyOf(placed, made.id) ? placed : withBody(placed, made);
  }
  // A step that stopped making its body (newBody changed to join, cut or intersect): the record leaves with the analyses that refer to it.
  const stale = placed.components.some((c) => c.bodies.some((b) => b.createdBy === feature.id));
  if (!stale) return placed;
  const without = { ...placed, components: placed.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.createdBy !== feature.id) })) };
  return pruneAnalyses(without).doc;
}

export class PipeEditor {
  readonly featureId: string;
  private view: PipeView;
  private values: PipeValues;
  private readonly listeners = new Set<() => void>();
  private readonly deps: PipeEditorDeps;
  private readonly start: PipeStart;
  private ownBody: Body | null;
  private readonly makeBody: (() => Body) | null;
  /** Answer for the current values (replaced on every set). */
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;

  constructor(deps: PipeEditorDeps, start: PipeStart) {
    this.deps = deps;
    this.start = start;
    const f = start.feature;
    this.featureId = f.id;
    this.ownBody = typeof start.body === "function" ? null : start.body;
    this.makeBody = typeof start.body === "function" ? start.body : null;
    this.values = { feature: f, targets: f.operation === "newBody" ? [] : [f.body, ...(f.moreTargets ?? [])] };
    this.view = { featureId: f.id, name: f.name, bodyId: f.body, step: null, pending: false };
    this.previewNow();
  }

  getView = (): PipeView => this.view;

  /** The values the editor holds now (the stored ones until the dialog sets others). */
  getValues = (): PipeValues => this.values;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Replaces the values; the preview follows (the last one wins). */
  set(values: PipeValues): void {
    if (this.closed) return;
    this.values = values;
    this.update({ name: values.feature.name, bodyId: this.resultBody() });
    this.previewNow();
  }

  /**
   * The values cannot be read (a field holds a text that is no number): nothing is previewed and the committed model is shown, the editor keeps
   * its last good values. OK is the command's to refuse while a field is wrong.
   */
  pause(): void {
    if (this.closed) return;
    this.latest = null;
    this.update({ pending: false, step: null });
    void this.deps.sync.clearPreview();
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The pipe command is already closed." };
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) return { ok: false, reason: "invalid", message: invalidText(invalid) };
    // Wait for the answer to exactly the current values (a newer set replaces the promise).
    for (;;) {
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const r = await pending;
      if (this.closed) return { ok: false, reason: "invalid", message: "The pipe command is already closed." };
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

  // ------------------------------------------------------------------------------------------------ internals

  private operation(): PipeFeature["operation"] {
    return this.values.feature.operation;
  }

  /** The body the values write to: the step's own body (newBody) or the first target ("" while none is chosen). */
  private resultBody(): string {
    return this.operation() === "newBody" ? this.body().id : (this.values.targets[0] ?? "");
  }

  /** The body record of a newBody step, made on first use for a step that was a join. */
  private body(): Body {
    this.ownBody ??= this.makeBody ? this.makeBody() : null;
    if (!this.ownBody) throw new Error(`The pipe "${this.featureId}" has no body record to make.`);
    return this.ownBody;
  }

  private feature(): PipeFeature {
    const { moreTargets: _drop, ...rest } = this.values.feature;
    if (this.operation() === "newBody") return { ...rest, body: this.body().id };
    const split = splitTargets(this.values.targets);
    return { ...rest, body: split.body, ...(split.moreTargets ? { moreTargets: split.moreTargets } : {}) };
  }

  /** The document with this step: appended (new) or replaced in place (editing), with the body it makes or without one. */
  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const feature = this.feature();
    return withPipe(committed, feature, feature.operation === "newBody" ? this.body() : null);
  }

  /** Why the current values cannot become a step on top of the committed document, or null. */
  private invalidReason(committed: HalfCubeDocument): PipeInvalid | null {
    if (this.values.feature.path.length === 0) return { kind: "noPath" };
    const operation = this.operation();
    if (operation !== "newBody") {
      if (this.values.targets.length === 0) return { kind: "noTarget" };
      const offered = bodiesBefore(committed, this.start.editing ? this.featureId : null, this.deps.store.activeComponent);
      const missing = this.values.targets.find((t) => !offered.includes(t));
      if (missing !== undefined) return { kind: "notBefore", body: missing };
    }
    // The step stops making its body: steps after it that use that body would lose their base.
    const made = this.start.feature.operation === "newBody" ? this.start.feature.body : null;
    if (this.start.editing && made && operation !== "newBody") {
      const users = laterUsesOfBody(committed, this.featureId, made);
      if (users.length > 0) return { kind: "inUse", body: made, steps: users };
    }
    const problems = stepProblems(this.build(committed), "pipe");
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  private previewNow(): void {
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) {
      // Nothing the engine could build: the committed model stays, the view says why.
      this.latest = null;
      this.update({ invalid, pending: false, step: null });
      void this.deps.sync.clearPreview();
      return;
    }
    if (this.view.invalid !== undefined) {
      const next = { ...this.view };
      delete next.invalid;
      this.view = next;
    }
    this.update({ pending: true });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c), features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
        const next: PipeView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<PipeView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
