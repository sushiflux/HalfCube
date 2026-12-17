// The editor of a move or align step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. The twin of the mirror editor (steps/mirror/mirror-editor.ts) for steps that move whole bodies:
// with copy each object gets a body record of its own, kept by the object's id, so an object taken out of the middle or added never hands one copy's
// record to another, and a choice that grows and shrinks again gives the same ids and names.
//
// One class for both kinds: what differs (what the step holds besides its objects and copy, and what it still lacks) is the adapter's business.
// A draft without objects, or one the adapter calls incomplete, is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, HalfCubeDocument } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { withMotion, type MotionStep } from "./feature.ts";

export interface MotionEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** What every motion draft holds: the bodies that move and whether they are copied. */
export interface MotionDraft {
  objects: readonly string[];
  copy: boolean;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noObject" }
  /** A rotation without its axis. */
  | { kind: "noAxis" }
  /** A move from point to point without one of its points. */
  | { kind: "noFrom" }
  | { kind: "noTo" }
  /** An edit stopped the step making a body that steps after it use. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

/** The reasons that need no values (a kind of motion says one of these while it lacks a reference). */
export const INCOMPLETE = { noAxis: { kind: "noAxis" }, noFrom: { kind: "noFrom" }, noTo: { kind: "noTo" } } as const satisfies Record<string, InvalidReason>;

/** What a kind of motion adds to the shared editor. */
export interface MotionAdapter<D extends MotionDraft, F extends MotionStep> {
  readonly type: F["type"];
  /** What the draft still lacks before it can be a step (not counting the objects), or null. */
  incomplete(draft: D): InvalidReason | null;
  /** The step for the draft; `rest` carries what an existing step has besides the draft's values (its component, `suppressed`). */
  feature(id: string, name: string, draft: D, rest: StepBase<F>): F;
}

export interface MotionView<D extends MotionDraft> {
  featureId: string;
  name: string;
  draft: D;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface MotionStart<D extends MotionDraft, F extends MotionStep> {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<F>;
  draft: D;
  /** The body records the step makes now (an edit with copy: its own, in order); more are made with makeBody when the objects grow. */
  bodies: readonly Body[];
  /** A new body record for the step, given the records the step holds so far (so its default name follows theirs). */
  makeBody: (held: readonly Body[]) => Body;
  editing: boolean;
}

export class MotionEditor<D extends MotionDraft, F extends MotionStep> {
  readonly featureId: string;
  private view: MotionView<D>;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  /** The body record of each object the step has copied in this dialog: an object chosen again gets its record back. */
  private readonly byKey = new Map<string, Body>();
  /** Records of the step that belong to no object (a document whose records did not match its objects): new copies take them first. */
  private readonly spare: Body[] = [];
  /** Every body record the step has held in this dialog (for the default name of the next one). */
  private readonly held: Body[];
  private closed = false;
  private readonly deps: MotionEditorDeps;
  private readonly adapter: MotionAdapter<D, F>;
  private readonly start: MotionStart<D, F>;

  constructor(deps: MotionEditorDeps, adapter: MotionAdapter<D, F>, start: MotionStart<D, F>) {
    this.deps = deps;
    this.adapter = adapter;
    this.start = start;
    this.featureId = start.id;
    this.held = [...start.bodies];
    // The records of an existing step belong to its objects in order (the k-th record is the copy of the k-th object).
    start.bodies.forEach((b, i) => {
      const key = start.draft.objects[i];
      if (key === undefined) this.spare.push(b);
      else this.byKey.set(key, b);
    });
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): MotionView<D> => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<D>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /** A number cannot be read (the field holds a text that is no number): nothing is previewed and the committed model is shown. */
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

  /** The ids of the bodies the step makes now, in the order of the objects (empty without copy). */
  get bodyIds(): string[] {
    const d = this.view.draft;
    return d.copy ? this.bodiesFor(d.objects).map((b) => b.id) : [];
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** The body record of each object, in that order: the one the object had, else a spare record of the step, else a new one. */
  private bodiesFor(keys: readonly string[]): Body[] {
    return keys.map((key) => {
      let body = this.byKey.get(key);
      if (!body) {
        body = this.spare.shift() ?? this.newRecord();
        this.byKey.set(key, body);
      }
      return body;
    });
  }

  private newRecord(): Body {
    const body = this.start.makeBody(this.held);
    this.held.push(body);
    return body;
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const d = this.view.draft;
    const feature = this.adapter.feature(this.featureId, this.view.name, d, this.start.rest);
    return withMotion(committed, feature, d.copy ? this.bodiesFor(d.objects) : []);
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (d.objects.length === 0) return { kind: "noObject" };
    const lacking = this.adapter.incomplete(d);
    if (lacking) return lacking;
    // A body this step made before and makes no more (fewer objects, or no longer a copy): steps after it that use it would lose their base.
    if (this.start.editing) {
      const now = new Set(d.copy ? this.bodiesFor(d.objects).map((b) => b.id) : []);
      for (const b of this.start.bodies) {
        if (now.has(b.id)) continue;
        const users = laterUsesOfBody(committed, this.featureId, b.id);
        if (users.length > 0) return { kind: "bodyInUse", body: b.id, steps: users };
      }
    }
    const problems = stepProblems(this.build(committed), this.adapter.type);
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
        const next: MotionView<D> = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<MotionView<D>>): void {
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
    case "noObject":
      return "Choose the bodies to move first.";
    case "noAxis":
      return "Choose the axis to turn about first.";
    case "noFrom":
      return "Choose the point to move from first.";
    case "noTo":
      return "Choose the point to move to first.";
    case "bodyInUse":
      return `The body "${reason.body}" of this step is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}
