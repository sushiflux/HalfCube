// The editor of a fillet step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. A fillet changes its body in place and makes none, so there is no body record and no
// operation.
//
// A draft without edges (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed. A set that has no edge yet is not sent
// (the engine needs at least one edge per set), but OK stays off until it has one or is taken out, so nothing is dropped behind the user's back.
import type { Reply } from "../../engine/client.ts";
import type { BodyResult, StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { FilletFeature, HalfCubeDocument } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { filletFeature, withFillet, type FilletSetDraft } from "./feature.ts";

export interface FilletEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's text is the command's business). */
export interface FilletDraft {
  sets: readonly FilletSetDraft[];
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  /** No set names an edge yet. */
  | { kind: "noEdges" }
  /** A set (1-based) has no edge: it is to be filled or taken out. */
  | { kind: "emptySet"; set: number }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface FilletView {
  featureId: string;
  name: string;
  draft: FilletDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface FilletStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<FilletFeature>;
  draft: FilletDraft;
  /** No preview before `resume()`: an edit first asks for the body as it was before the step (see FilletCommand.edit). */
  deferred?: boolean;
}

export class FilletEditor {
  readonly featureId: string;
  private view: FilletView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  /** A deferred editor keeps the values it is given and previews when it is resumed. */
  private waiting: boolean;
  private readonly deps: FilletEditorDeps;
  private readonly start: FilletStart;

  constructor(deps: FilletEditorDeps, start: FilletStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.waiting = start.deferred === true;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    if (this.waiting) this.update({ invalid: this.invalidReason(deps.store.getSnapshot()) });
    else this.previewNow();
  }

  getView = (): FilletView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<FilletDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    if (this.waiting) this.update({ invalid: this.invalidReason(this.deps.store.getSnapshot()) });
    else this.previewNow();
  }

  /** Starts the preview of a deferred editor (its values were set while it waited). */
  resume(): void {
    if (this.closed || !this.waiting) return;
    this.waiting = false;
    this.previewNow();
  }

  /** A value cannot be read (a field holds a text that is no number): nothing is previewed and the committed model is shown. */
  pause(): void {
    if (this.closed) return;
    this.latest = null;
    this.update({ pending: false, step: null });
    if (!this.waiting) void this.deps.sync.clearPreview();
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The command is already closed." };
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) return { ok: false, reason: "invalid", message: invalidText(invalid) };
    // A deferred editor (a script edits without waiting for the body before the step) previews now: OK needs the answer to exactly these values.
    if (this.waiting) {
      this.waiting = false;
      this.previewNow();
    }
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

  /** The step for the draft: the sets that name an edge (an empty one is no input of the engine). */
  private feature(): FilletFeature {
    const sets = this.view.draft.sets.filter((s) => s.edges.length > 0);
    return filletFeature({ id: this.featureId, name: this.view.name, sets }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withFillet(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const sets = this.view.draft.sets;
    if (sets.every((s) => s.edges.length === 0)) return { kind: "noEdges" };
    const empty = sets.findIndex((s) => s.edges.length === 0);
    if (empty >= 0) return { kind: "emptySet", set: empty + 1 };
    const problems = stepProblems(this.build(committed), "fillet");
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  /** What the engine could build from the draft: the sets with edges (OK still waits for an empty set to be filled or taken out). */
  private buildableReason(committed: HalfCubeDocument): InvalidReason | null {
    const sets = this.view.draft.sets;
    if (sets.every((s) => s.edges.length === 0)) return { kind: "noEdges" };
    const problems = stepProblems(this.build(committed), "fillet");
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  private previewNow(): void {
    const committed = this.deps.store.getSnapshot();
    const buildable = this.buildableReason(committed);
    if (buildable) {
      // Nothing the engine could build: the committed model stays, the dialog says why.
      this.latest = null;
      this.update({ invalid: buildable, pending: false, step: null });
      void this.deps.sync.clearPreview();
      return;
    }
    // A set with no edge yet is waited for: the others are previewed, OK says why it is off.
    this.update({ invalid: this.invalidReason(committed), pending: true });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c), features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
        const next: FilletView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<FilletView>): void {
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
    case "noEdges":
      return "Choose the edges to round first.";
    case "emptySet":
      return `Set ${reason.set} has no edge: choose its edges or take the set out.`;
    case "document":
      return reason.text;
  }
}

/** The bodies of an answer as the picks need them: the edges with their names and tangent chains (the body as the answer's document built it). */
export function chainBodiesOf(bodies: readonly BodyResult[]): { id: string; edges: BodyResult["edges"]; faces: BodyResult["faces"]; preview: false }[] {
  return bodies.map((b) => ({ id: b.bodyId, edges: b.edges, faces: b.faces, preview: false as const }));
}
