// The editor of a loft step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document
// plus this step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly
// these values succeeded; Cancel sends the committed document again. It is the twin of the sweep editor (steps/sweep/sweep-editor.ts) for a
// step whose inputs are sections in order and, as a guide, rails or a centre line.
//
// A draft with fewer than two sections, without an area among them, or with a guide that has nothing chosen yet is not previewed and cannot
// be committed. How the sections are matched (start points, arc length) is the engine's business; the app only stores what the user chose.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { laterUsesOfBody } from "../../document/extrude-input.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { Body, GeomRef, HalfCubeDocument, LoftFeature } from "../../document/types.ts";
import { withSketchVisible, type StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import { commitStep } from "../../model/new-component.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { loftFeature, sectionSketches, withLoft, type LoftGuide, type LoftSection, type OperationChoice } from "./loft-feature.ts";

export interface LoftEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them. */
export interface LoftDraft {
  /** The sections in order; empty while the user has not chosen yet. */
  sections: readonly LoftSection[];
  ruled: boolean;
  closed: boolean;
  guide: LoftGuide;
  /** The rails (each a chain in order); only read with the guide "rails". A rail without curves is one the user has not chosen yet. */
  rails: readonly (readonly GeomRef[])[];
  /** The centre line chain; only read with the guide "centreLine". */
  centreLine: readonly GeomRef[];
  choice: OperationChoice;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  /** Fewer than two sections. */
  | { kind: "fewSections" }
  /** Every section is a point: a loft needs at least one area. */
  | { kind: "noProfile" }
  /** Closing the loft with fewer than three sections or with a point section. */
  | { kind: "closedTooFew" }
  /** The guide "rails" without a rail chosen. */
  | { kind: "noRail" }
  /** The guide "centreLine" without its chain. */
  | { kind: "noCentreLine" }
  | { kind: "noTarget" }
  /** An edit stopped the step making a body that steps after it use. */
  | { kind: "bodyInUse"; body: string; steps: readonly string[] }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface LoftView {
  featureId: string;
  name: string;
  draft: LoftDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface LoftStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<LoftFeature>;
  draft: LoftDraft;
  /** The body record the step makes while its operation is newBody: its own, or a function that makes one on first use (a step that was a join). */
  body: Body | (() => Body);
  editing: boolean;
  /** The body an existing step made before it was edited (null: it made none); an edit that stops making it must not take it from later steps. */
  madeBefore: string | null;
}

/** The rails the step stores: the ones with curves (an empty rail is a field the user has not filled yet). */
export const chosenRails = (draft: Pick<LoftDraft, "rails">): (readonly GeomRef[])[] => draft.rails.filter((r) => r.length > 0);

/** Why the draft cannot be built at all, before the document check; null when it can. */
export function draftProblem(d: LoftDraft): InvalidReason | null {
  if (d.sections.length < 2) return { kind: "fewSections" };
  if (!d.sections.some((s) => s.profile)) return { kind: "noProfile" };
  if (d.closed && (d.sections.length < 3 || d.sections.some((s) => s.point))) return { kind: "closedTooFew" };
  if (d.guide === "rails" && chosenRails(d).length === 0) return { kind: "noRail" };
  if (d.guide === "centreLine" && d.centreLine.length === 0) return { kind: "noCentreLine" };
  if (d.choice.operation !== "newBody" && d.choice.targets.length === 0) return { kind: "noTarget" };
  return null;
}

export class LoftEditor {
  readonly featureId: string;
  private view: LoftView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private ownBody: Body | null;
  private readonly makeBody: (() => Body) | null;
  private closed = false;
  private readonly deps: LoftEditorDeps;
  private readonly start: LoftStart;

  constructor(deps: LoftEditorDeps, start: LoftStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.ownBody = typeof start.body === "function" ? null : start.body;
    this.makeBody = typeof start.body === "function" ? start.body : null;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): LoftView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows. */
  set(patch: Partial<LoftDraft>): void {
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
    const built = this.build(this.deps.store.getSnapshot());
    // A new step made from sketch areas hides the sketches of its sections, in the same undo step: their lines lie on the new body and would
    // cover its caps (undo shows them again, same rule as the extrusion). An edit leaves the eyes as they are. Sketches that only give a
    // point, a start point, a rail or the centre line stay as they are.
    const doc = this.start.editing ? built : sectionSketches(this.view.draft.sections).reduce((d, sketch) => withSketchVisible(d, sketch, false), built);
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

  /** The step for the current draft; only once draftProblem has nothing to say. */
  private feature(): LoftFeature {
    const d = this.view.draft;
    const bodyId = d.choice.operation === "newBody" ? this.body().id : "";
    return loftFeature(
      { id: this.featureId, name: this.view.name, sections: d.sections, ruled: d.ruled, closed: d.closed, guide: d.guide, rails: chosenRails(d), centreLine: d.centreLine, bodyId, choice: d.choice },
      this.start.rest,
    );
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const feature = this.feature();
    return withLoft(committed, feature, feature.operation === "newBody" ? this.body() : null);
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const d = this.view.draft;
    const first = draftProblem(d);
    if (first) return first;
    // The step stops making its body (newBody to join, cut or intersect): steps after it that use that body would lose their base.
    if (this.start.editing && this.start.madeBefore && d.choice.operation !== "newBody") {
      const users = laterUsesOfBody(committed, this.featureId, this.start.madeBefore);
      if (users.length > 0) return { kind: "bodyInUse", body: this.start.madeBefore, steps: users };
    }
    const problems = stepProblems(this.build(committed), "loft");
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
        const next: LoftView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<LoftView>): void {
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
    case "fewSections":
      return "Choose at least two sections first.";
    case "noProfile":
      return "A loft needs at least one closed area of a sketch among its sections; only the first and the last may be a point.";
    case "closedTooFew":
      return "A closed loft needs at least three sections and no point section.";
    case "noRail":
      return "Choose a rail first, or switch the guide off.";
    case "noCentreLine":
      return "Choose the centre line first, or switch the guide off.";
    case "noTarget":
      return "Choose the body the step works on first.";
    case "bodyInUse":
      return `The body "${reason.body}" of this step is used by ${reason.steps.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    case "document":
      return reason.text;
  }
}
