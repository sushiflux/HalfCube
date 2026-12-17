// The editor of a mirror step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document
// plus this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly
// these values succeeded; Cancel sends the committed document again. The twin of the pattern editor (steps/pattern/pattern-editor.ts) for a step
// that makes one body per mirrored object: it keeps the body record of each object by its key (kinds/mirror.ts mirrorCopyKeys), so an object
// taken out of the middle or added never hands one image's record to another, and a choice that grows and shrinks again gives the same ids and names.
//
// A draft without objects or without a plane is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { mirrorCopyKeys } from "../../document/kinds/mirror.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, HalfCubeDocument, MirrorFeature } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { bodiesNeeded, mirrorFeature, withMirror, type MirrorSource, type OperationChoice } from "./mirror-feature.ts";

export interface MirrorEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them. */
export interface MirrorDraft {
  source: MirrorSource;
  objects: readonly string[];
  /** Null while the user has not chosen it yet. */
  plane: GeomRef | null;
  choice: OperationChoice;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noObject" }
  | { kind: "noPlane" }
  | { kind: "noTarget" }
  /** An edit stopped the step making a body that steps after it use. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface MirrorView {
  featureId: string;
  name: string;
  draft: MirrorDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface MirrorStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<MirrorFeature>;
  draft: MirrorDraft;
  /** The body records the step makes now (an edit: its own, in order); more are made with makeBody when the objects grow. */
  bodies: readonly Body[];
  /** A new body record for the step, given the records the step holds so far (so its default name follows theirs). */
  makeBody: (held: readonly Body[]) => Body;
  editing: boolean;
}

/** The step a draft stands for, with the body ids it needs. The plane is required: callers check for it first. */
export function featureOf(id: string, name: string, draft: MirrorDraft, plane: GeomRef, bodyIds: readonly string[], rest: StepBase<MirrorFeature>): MirrorFeature {
  return mirrorFeature({ id, name, source: draft.source, objects: draft.objects, plane, bodyIds, choice: draft.choice }, rest);
}

export class MirrorEditor {
  readonly featureId: string;
  private view: MirrorView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  /** The body record of each object key the step has had in this dialog: an object chosen again gets its record back. */
  private readonly byKey = new Map<string, Body>();
  /** Records of the step that belong to no key (a document whose records did not match its objects): new images take them first. */
  private readonly spare: Body[] = [];
  /** Every body record the step has held in this dialog (for the default name of the next one). */
  private readonly held: Body[];
  private closed = false;
  private readonly deps: MirrorEditorDeps;
  private readonly start: MirrorStart;

  constructor(deps: MirrorEditorDeps, start: MirrorStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.held = [...start.bodies];
    // The records of an existing step belong to its objects in order (the k-th record is the image of the k-th object).
    const keys = start.draft.choice.operation === "newBody" ? mirrorCopyKeys(start.draft) : [];
    start.bodies.forEach((b, i) => {
      const key = keys[i];
      if (key === undefined) this.spare.push(b);
      else this.byKey.set(key, b);
    });
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): MirrorView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows. */
  set(patch: Partial<MirrorDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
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

  /** The ids of the bodies the step makes now (empty while it works on existing bodies). */
  get bodyIds(): string[] {
    const d = this.view.draft;
    if (d.choice.operation !== "newBody") return [];
    return this.bodiesFor(mirrorCopyKeys(d)).map((b) => b.id);
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** The body record of each object key, in that order: the one the key had, else a spare record of the step, else a new one. */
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

  /** The step for the current draft (it has a plane) and the body records it makes. */
  private feature(plane: GeomRef): { feature: MirrorFeature; made: Body[] } {
    const d = this.view.draft;
    const made = d.choice.operation === "newBody" ? this.bodiesFor(mirrorCopyKeys(d)) : [];
    const feature = featureOf(this.featureId, this.view.name, d, plane, made.map((b) => b.id), this.start.rest);
    return { feature, made: made.slice(0, bodiesNeeded(feature)) };
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const plane = this.view.draft.plane;
    if (!plane) throw new Error("The mirror has no plane yet.");
    const { feature, made } = this.feature(plane);
    return withMirror(committed, feature, made);
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (d.objects.length === 0) return { kind: "noObject" };
    if (!d.plane) return { kind: "noPlane" };
    if (d.choice.operation !== "newBody" && d.choice.targets.length === 0) return { kind: "noTarget" };
    // A body this step made before and makes no more (fewer objects, or no longer newBody): steps after it that use it would lose their base.
    if (this.start.editing) {
      const now = new Set(d.choice.operation === "newBody" ? this.bodiesFor(mirrorCopyKeys(d)).map((b) => b.id) : []);
      for (const b of this.start.bodies) {
        if (now.has(b.id)) continue;
        const users = laterUsesOfBody(committed, this.featureId, b.id);
        if (users.length > 0) return { kind: "bodyInUse", body: b.id, steps: users };
      }
    }
    const problems = stepProblems(this.build(committed), "mirror");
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
        const next: MirrorView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<MirrorView>): void {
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
      return "Choose the bodies or steps to mirror first.";
    case "noPlane":
      return "Choose the mirror plane first.";
    case "noTarget":
      return "Choose the body the step works on first.";
    case "bodyInUse":
      return `The body "${reason.body}" of this step is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}
