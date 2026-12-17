// The editor of a pattern step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document
// plus this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly
// these values succeeded; Cancel sends the committed document again. The twin of the revolve editor (steps/revolve/revolve-editor.ts) for a step
// that makes one body per copy: it keeps the body record of each copy by the copy's key (its place and object, kinds/pattern.ts patternCopyKeys),
// so a record stays with its copy when places are left out or counts change, and a count that goes up and down again gives the same ids and names.
//
// A draft without objects or without the reference its layout needs is not previewed and cannot be committed; neither is one with more copies
// than a pattern makes (the engine would fail it by name).
//
// The places left out are shown too: the engine makes no copy there, so the preview holds a second step, the "ghost", right before the step: a
// pattern as new bodies of exactly the places that are left out (it skips every other place). Its bodies are drawn as outlines by the view and
// never reach the committed document (commit and the checks build the document without it).
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { copiesNothing, PATTERN_MAX_COPIES, patternCopies, patternCopyKeys, solidsAtLeast } from "../../document/kinds/pattern.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, HalfCubeDocument, PatternFeature, Quantity, Scalar } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import {
  bodiesNeeded,
  patternFeature,
  withPattern,
  type OperationChoice,
  type PatternDistribution,
  type PatternLayout,
  type PatternOrientation,
  type PatternPlace,
  type PatternSource,
} from "./pattern-feature.ts";
import { ghostSkips, splitPlaces, type PlaceGrid } from "./pattern-skip.ts";

export interface PatternEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's texts are the command's business). */
export interface PatternDraft {
  source: PatternSource;
  objects: readonly string[];
  layout: PatternLayout;
  /** Null while the user has not chosen it yet. */
  direction1: GeomRef | null;
  /** Null: one row. */
  direction2: GeomRef | null;
  axis: GeomRef | null;
  path: readonly GeomRef[];
  orientation: PatternOrientation;
  distribution: PatternDistribution;
  /** The counts with their formulas (a count bound to a parameter keeps its expression). */
  count1: Scalar;
  count2: Scalar;
  spacing1: Quantity;
  spacing2: Quantity;
  /** The progression in percent (100: the source's size), with their formulas. */
  sizeStart: Scalar;
  sizeEnd: Scalar;
  /** Null: spacing1 between all places. */
  spacingEnd: Quantity | null;
  /** Null: the original's own distance from the axis (start), the start's (end). */
  radiusStart: Quantity | null;
  radiusEnd: Quantity | null;
  skipped: readonly PatternPlace[];
  choice: OperationChoice;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noObject" }
  | { kind: "noDirection" }
  | { kind: "noAxis" }
  | { kind: "noPath" }
  | { kind: "noTarget" }
  /** More solids than a step may make: the copied places times what the objects hold at least (solidsAtLeast), a lower bound of the engine's count (pattern_too_many). */
  | { kind: "tooMany"; copies: number; allowed: number }
  /** Every place but the source's is left out (a count was made smaller while places were left out): the step would copy nothing. */
  | { kind: "noCopyLeft" }
  /** An edit stopped the step making a body that steps after it use. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** Another problem the document check finds: its own sentences (English), for the details of a command answer; the dialog words it itself. */
  | { kind: "document"; text: string };

export interface PatternView {
  featureId: string;
  name: string;
  draft: PatternDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
  /** The id of the ghost step of the preview, and the ids of the bodies it makes (the copies left out); null and empty while no place is left out. */
  ghostId: string | null;
  ghostBodies: readonly string[];
}

export interface PatternStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<PatternFeature>;
  draft: PatternDraft;
  /** The body records the step makes now (an edit: its own, in order); more are made with makeBody when the copies grow (createdBy is the step's own id; the ghost step's are made from them). */
  bodies: readonly Body[];
  /** A new body record for the step, given the records the step holds so far (so its default name follows theirs). */
  makeBody: (held: readonly Body[]) => Body;
  editing: boolean;
}

/** The step a draft stands for, with the body ids it needs (filled in by the editor). */
export function featureOf(id: string, name: string, draft: PatternDraft, bodyIds: readonly string[], rest: StepBase<PatternFeature>): PatternFeature {
  return patternFeature(
    {
      id,
      name,
      source: draft.source,
      objects: draft.objects,
      layout: draft.layout,
      direction1: draft.direction1,
      direction2: draft.direction2,
      axis: draft.axis,
      path: draft.path,
      orientation: draft.orientation,
      distribution: draft.distribution,
      count1: draft.count1,
      count2: draft.direction2 ? draft.count2 : null,
      spacing1: draft.spacing1,
      spacing2: draft.direction2 ? draft.spacing2 : null,
      sizeStart: draft.sizeStart,
      sizeEnd: draft.sizeEnd,
      spacingEnd: draft.spacingEnd,
      radiusStart: draft.radiusStart,
      radiusEnd: draft.radiusEnd,
      skipped: draft.skipped,
      bodyIds,
      choice: draft.choice,
    },
    rest,
  );
}

/** The places of a draft: the count along the first direction and the rows of the second (1 without one). */
export function draftGrid(draft: PatternDraft): PlaceGrid {
  return { count1: draft.count1.value, rows: draft.layout === "rectangular" && draft.direction2 ? draft.count2.value : 1 };
}

/** The places left out that the draft still has (the step drops the others, see patternFeature). */
export function draftSkipped(draft: PatternDraft): PatternPlace[] {
  return splitPlaces(draft.skipped, draftGrid(draft)).live;
}

/** The copies of a draft, of every object together. */
export function draftCopies(draft: PatternDraft): number {
  return patternCopies({
    count1: draft.count1,
    ...(draft.layout === "rectangular" && draft.direction2 ? { direction2: draft.direction2, count2: draft.count2 } : {}),
    skipped: draftSkipped(draft),
    objects: [...draft.objects],
  });
}

/**
 * The keys of the copies of a draft (kinds/pattern.ts patternCopyKeys), in the order the engine gives them their bodies; empty while the draft
 * works on existing bodies, or has counts that are no whole numbers or more copies than a pattern makes.
 */
export function draftCopyKeys(draft: PatternDraft): string[] {
  if (draft.choice.operation !== "newBody") return [];
  const second = draft.layout === "rectangular" && draft.direction2 ? { direction2: draft.direction2, count2: draft.count2 } : {};
  return patternCopyKeys({ count1: draft.count1, ...second, skipped: draftSkipped(draft), objects: [...draft.objects] }) ?? [];
}

export class PatternEditor {
  readonly featureId: string;
  private view: PatternView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  /** The body record of each copy key the step has had in this dialog: a copy that comes back gets its record back. */
  private readonly byKey = new Map<string, Body>();
  /** Records of the step that belong to no key (a document whose records did not match its copies): new copies take them first. */
  private readonly spare: Body[] = [];
  /** Every body record the step has held in this dialog (for the default name of the next one). */
  private readonly held: Body[];
  /** The body records the ghost step has held in this dialog (the first n are the ones it makes now). */
  private readonly ghostPool: Body[] = [];
  private ghostStepId: string | null = null;
  private closed = false;
  private readonly deps: PatternEditorDeps;
  private readonly start: PatternStart;

  constructor(deps: PatternEditorDeps, start: PatternStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.held = [...start.bodies];
    // The records of an existing step belong to its copies in order (the k-th record is the copy with the k-th key).
    const keys = draftCopyKeys(start.draft);
    start.bodies.forEach((b, i) => {
      const key = keys[i];
      if (key === undefined) this.spare.push(b);
      else this.byKey.set(key, b);
    });
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null, ghostId: null, ghostBodies: [] };
    this.previewNow();
  }

  getView = (): PatternView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows. */
  set(patch: Partial<PatternDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /** The values cannot be read (a field holds a text that is no number): nothing is previewed and the committed model is shown. */
  pause(): void {
    if (this.closed) return;
    this.latest = null;
    this.update({ pending: false, step: null, ghostId: null, ghostBodies: [] });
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

  /** The ids of the bodies the step makes now (empty while it works on existing bodies). */
  get bodyIds(): string[] {
    const d = this.view.draft;
    if (d.choice.operation !== "newBody") return [];
    return this.bodiesFor(draftCopyKeys(d)).map((b) => b.id);
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** The body record of each copy key, in that order: the one the key had, else a spare record of the step, else a new one. */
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

  /** The body a step names that makes none now (its formulas give counts of 1): its first one, which the first copy takes when there is one again. */
  private idleBody(): Body {
    const body = this.held[0] ?? this.newRecord();
    if (!this.start.bodies.includes(body) && !this.spare.includes(body) && ![...this.byKey.values()].includes(body)) this.spare.push(body);
    return body;
  }

  /** The step for the current draft and the body records it makes. */
  private feature(): { feature: PatternFeature; made: Body[] } {
    const d = this.view.draft;
    const made = this.bodiesFor(draftCopyKeys(d));
    const ids = made.length > 0 || d.choice.operation !== "newBody" ? made.map((b) => b.id) : [this.idleBody().id];
    const feature = featureOf(this.featureId, this.view.name, d, ids, this.start.rest);
    return { feature, made: made.slice(0, bodiesNeeded(feature)) };
  }

  /** The document with the step (what OK commits and the checks read). */
  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const { feature, made } = this.feature();
    return withPattern(committed, feature, made);
  }

  /** The first n body records of the ghost step, made as needed (they are the step's own records with the ghost as their maker). */
  private ghostBodies(n: number, ghostId: string): Body[] {
    while (this.ghostPool.length < n) this.ghostPool.push({ ...this.start.makeBody([...this.held, ...this.ghostPool]), createdBy: ghostId });
    return this.ghostPool.slice(0, n);
  }

  /**
   * The ghost step of the draft: the same pattern as new bodies at exactly the places that are left out, or null while none is (or the draft
   * has no objects to copy). Its id is made the first time it is needed.
   */
  private ghost(): { feature: PatternFeature; made: Body[] } | null {
    const d = this.view.draft;
    const skipped = draftSkipped(d);
    if (skipped.length === 0 || d.objects.length === 0) return null;
    this.ghostStepId ??= this.deps.store.newId("f");
    const id = this.ghostStepId;
    const asGhost: PatternDraft = { ...d, skipped: ghostSkips(draftGrid(d), skipped), choice: { operation: "newBody", targets: [] } };
    const made = this.ghostBodies(Math.max(0, draftCopies(asGhost)), id);
    const feature = featureOf(id, this.view.name, asGhost, made.map((b) => b.id), this.start.rest);
    return { feature, made: made.slice(0, bodiesNeeded(feature)) };
  }

  /** The document of the preview: the step, and the ghost step in the timeline right before it (so it copies what the step copies). */
  private buildPreview(committed: HalfCubeDocument): { doc: HalfCubeDocument; ghost: string | null } {
    const doc = this.build(committed);
    const ghost = this.ghost();
    if (!ghost) return { doc, ghost: null };
    const withGhost = withPattern(doc, ghost.feature, ghost.made);
    const timeline = withGhost.timeline.filter((f) => f.id !== ghost.feature.id);
    const at = timeline.findIndex((f) => f.id === this.featureId);
    timeline.splice(at < 0 ? timeline.length : at, 0, ghost.feature);
    return { doc: { ...withGhost, timeline }, ghost: ghost.feature.id };
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    if (d.objects.length === 0) return { kind: "noObject" };
    if (d.layout === "rectangular" && !d.direction1) return { kind: "noDirection" };
    if (d.layout === "circular" && !d.axis) return { kind: "noAxis" };
    if (d.layout === "path" && d.path.length === 0) return { kind: "noPath" };
    if (d.choice.operation !== "newBody" && d.choice.targets.length === 0) return { kind: "noTarget" };
    const copies = draftCopies(d);
    if (copies < 1 && !copiesNothing({ count1: d.count1, ...(d.layout === "rectangular" && d.direction2 ? { direction2: d.direction2, count2: d.count2 } : {}) })) return { kind: "noCopyLeft" };
    // The copied places times the solids of the objects: a pattern of a pattern copies all the copies of the first one.
    const solids = (copies / d.objects.length) * solidsAtLeast(committed, d.source, d.objects);
    if (solids > PATTERN_MAX_COPIES) return { kind: "tooMany", copies: solids, allowed: PATTERN_MAX_COPIES };
    // A body this step made before and makes no more (fewer copies, or no longer newBody): steps after it that use it would lose their base.
    if (this.start.editing) {
      const now = new Set(this.bodiesFor(draftCopyKeys(d)).map((b) => b.id));
      for (const b of this.start.bodies) {
        if (now.has(b.id)) continue;
        const users = laterUsesOfBody(committed, this.featureId, b.id);
        if (users.length > 0) return { kind: "bodyInUse", body: b.id, steps: users };
      }
    }
    const problems = stepProblems(this.build(committed), "pattern");
    return problems.length > 0 ? { kind: "document", text: problems.join(" ") } : null;
  }

  private previewNow(): void {
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) {
      // Nothing the engine could build: the committed model stays, the dialog says why.
      this.latest = null;
      this.update({ invalid, pending: false, step: null, ghostId: null, ghostBodies: [] });
      void this.deps.sync.clearPreview();
      return;
    }
    const ghost = this.ghost();
    this.update({ invalid: null, pending: true, ghostId: ghost?.feature.id ?? null, ghostBodies: ghost?.made.map((b) => b.id) ?? [] });
    const promise = this.deps.sync.setPreview({ build: (c) => this.buildPreview(c).doc, features: ghost ? [this.featureId, ghost.feature.id] : [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
        const next: PatternView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<PatternView>): void {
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
      return "Choose the bodies or steps to copy first.";
    case "noDirection":
      return "Choose the direction of the pattern first.";
    case "noAxis":
      return "Choose the axis of the pattern first.";
    case "noPath":
      return "Choose the path of the pattern first.";
    case "noTarget":
      return "Choose the body the step works on first.";
    case "tooMany":
      return `That would be at least ${reason.copies} bodies; a pattern makes at most ${reason.allowed}.`;
    case "noCopyLeft":
      return "Every place but the source's is left out, so the pattern would copy nothing. Make a count larger or copy a left-out place again.";
    case "bodyInUse":
      return `The body "${reason.body}" of this step is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}
