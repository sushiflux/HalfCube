// The editor of the three split steps (split body, split face, split along the silhouette): the dialog's values are previewed through the engine
// (model.sync with purpose preview, the committed document plus this step), so the preview is exactly what OK produces and the UI computes no
// geometry. OK commits only after the preview of exactly these values succeeded; Cancel sends the committed document again. The twin of the scale
// editor (steps/scale/editor.ts) with one addition for split body:
//
//   the number of bodies a split body makes is the engine's answer (how many pieces the tools cut), never worked out here. The step lists one body
//   record per further piece (the first piece keeps the body's id); when the preview answers split_pieces_changed with values.pieces, the editor
//   lists exactly pieces - 1 records (the ones it has first, in order, new ones after them) and previews again. A record the step held before and
//   no longer needs is refused while a later step uses that body (bodyInUse), like a move that stops copying.
//
// A draft that is not complete (nothing chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, Feature, HalfCubeDocument } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";

export type SplitType = "splitBody" | "splitFace" | "splitSilhouette";

export interface SplitEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  /** Something the step needs is not chosen yet; `what` names the field (the kind's own word key). */
  | { kind: "incomplete"; what: string }
  /** A body the step made before and makes no more is used by later steps. */
  | { kind: "bodyInUse"; body: string; steps: string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

/** What the editor needs to know of a kind. */
export interface SplitAdapter<D, F extends Feature> {
  type: SplitType;
  feature(id: string, name: string, draft: D, rest: StepBase<F>): F;
  /** The document with the step (replaced in place or appended) and, for a split body, its body records. */
  place(committed: HalfCubeDocument, feature: F, bodies: readonly Body[]): HalfCubeDocument;
  /** What is not chosen yet; null when the draft is complete. */
  incomplete(draft: D): InvalidReason | null;
  /** The kind makes further bodies, one record per piece after the first (split body). */
  listsBodies: boolean;
}

export interface SplitView<D> {
  featureId: string;
  name: string;
  draft: D;
  /** The body records of the further pieces (split body; empty otherwise). */
  bodies: readonly Body[];
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface SplitStart<D, F extends Feature> {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<F>;
  draft: D;
  /** The body records the step lists now (an edit: its own, in order; a new split body: one, for the most common split in two). */
  bodies: readonly Body[];
  /** A new body record for the step, given the records it holds so far (so its default name follows theirs). */
  makeBody?: (held: readonly Body[]) => Body;
  editing: boolean;
}

/** The problem code with which the engine says how many pieces a split body gives. */
export const PIECES_CHANGED = "split_pieces_changed";

/** The number of pieces a split_pieces_changed answer reports, or null for any other answer. */
export function piecesOf(step: StepStatus | null | undefined): number | null {
  if (step?.state !== "error" || step.problem?.code !== PIECES_CHANGED) return null;
  const pieces = step.problem.values?.["pieces"];
  return typeof pieces === "number" && Number.isInteger(pieces) && pieces >= 2 ? pieces : null;
}

export class SplitEditor<D, F extends Feature> {
  readonly featureId: string;
  private view: SplitView<D>;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  /** Every body record the step has held in this dialog: a piece count that goes down and up again gets the same records back. */
  private readonly held: Body[];
  private readonly deps: SplitEditorDeps;
  private readonly adapter: SplitAdapter<D, F>;
  private readonly start: SplitStart<D, F>;

  constructor(deps: SplitEditorDeps, adapter: SplitAdapter<D, F>, start: SplitStart<D, F>) {
    this.deps = deps;
    this.adapter = adapter;
    this.start = start;
    this.featureId = start.id;
    this.held = [...start.bodies];
    this.view = { featureId: start.id, name: start.name, draft: start.draft, bodies: start.bodies, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): SplitView<D> => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Changes values; the preview follows (the last one wins). A change that leaves the step as it was (a choice of the dialog that only says what
   * the next click is for, such as the kind of tool) keeps the preview there is.
   */
  set(patch: Partial<D>): void {
    if (this.closed) return;
    const before = this.signature();
    this.update({ draft: { ...this.view.draft, ...patch } });
    if (this.signature() === before && (this.latest !== null || this.view.invalid !== null)) return;
    this.previewNow();
  }

  /** Asks for the preview of the values again (after an engine restart the last one never came). */
  retry(): void {
    if (!this.closed) this.previewNow();
  }

  /** The step these values make and what they lack, as one text: two drafts with the same signature preview the same. */
  private signature(): string {
    return JSON.stringify([this.feature(), this.adapter.incomplete(this.view.draft), this.view.bodies.map((b) => b.id)]);
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The command is already closed." };
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) return { ok: false, reason: "invalid", message: invalidText(invalid) };
    // Wait for the answer to exactly the current values (a newer set replaces the promise). A split body whose piece count changed lists the right
    // number of bodies and is previewed again; a count that keeps changing is refused after a few rounds.
    for (let rounds = 0; ; ) {
      const pending = this.latest;
      if (!pending) {
        const now = this.view.invalid;
        return { ok: false, reason: "invalid", message: now ? invalidText(now) : "There is no preview to commit." };
      }
      const r = await pending;
      if (this.closed) return { ok: false, reason: "invalid", message: "The command is already closed." };
      if (pending !== this.latest) continue;
      if (r.kind === "superseded") {
        this.previewNow();
        continue;
      }
      if (r.kind === "failed") return { ok: false, reason: "engine", error: r.error };
      const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
      if (this.adapter.listsBodies && piecesOf(step) !== null && rounds < 3) {
        rounds += 1;
        // The preview's answer has already listed the bodies and asked again (fromAnswer); wait for that answer.
        if (this.latest === pending) this.previewNow();
        continue;
      }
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

  private feature(): F {
    return this.adapter.feature(this.featureId, this.view.name, this.view.draft, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return this.adapter.place(committed, this.feature(), this.view.bodies);
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const lacking = this.adapter.incomplete(this.view.draft);
    if (lacking) return lacking;
    // A body this step made before and makes no more: steps after it that use it would lose their base.
    if (this.start.editing) {
      const now = new Set(this.view.bodies.map((b) => b.id));
      for (const b of this.start.bodies) {
        if (now.has(b.id)) continue;
        const users = laterUsesOfBody(committed, this.featureId, b.id);
        if (users.length > 0) return { kind: "bodyInUse", body: b.id, steps: users };
      }
    }
    const problems = stepProblems(this.build(committed), this.adapter.type);
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  /** The body records for `count` further pieces: the ones held first, in order, then new ones. */
  private recordsFor(count: number): Body[] {
    const make = this.start.makeBody;
    while (this.held.length < count && make) this.held.push(make(this.held));
    return this.held.slice(0, count);
  }

  /** A split body's answer says how many pieces there are: list as many bodies and preview again. True when it did. */
  private fromAnswer(step: StepStatus | undefined): boolean {
    if (!this.adapter.listsBodies) return false;
    const pieces = piecesOf(step);
    if (pieces === null || pieces - 1 === this.view.bodies.length) return false;
    this.update({ bodies: this.recordsFor(pieces - 1) });
    this.previewNow();
    return true;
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
        if (this.fromAnswer(step)) return;
        const next: SplitView<D> = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<SplitView<D>>): void {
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
    case "incomplete":
      return `Choose the ${reason.what} first.`;
    case "bodyInUse":
      return `The body "${reason.body}" that this step made is used by the later steps ${reason.steps.join(", ")}; the split would no longer make it.`;
    case "document":
      return reason.text;
  }
}
