// Extrude command: the dialog values are previewed through the engine (model.sync with purpose preview, the
// committed document plus this step), so the preview is exactly what OK produces and the UI computes no geometry.
// OK commits only after the preview of exactly these values succeeded; Cancel sends the committed document again.
//
// The regions of the sketch for hover and selection come from one sketch.solve with profiles when the command opens
// (with the element states, so every region also says whether it is determined). A face input has no regions; its face can be
// replaced by another one (set({ face }), how a step that lost its face is repaired), and distance, extent, operation and join target change.
//
// The operation decides which body the step writes: newBody makes the editor's own body record (the step's existing body, or a
// new record when an edited join becomes newBody), join fuses into the target and makes no body (doc-edit.ts, withExtrusion).
// Values that cannot become a valid step (a join without a target, a change that takes away a body later steps use) are not
// previewed; the view says why (invalid) and OK refuses them.
import type { Reply } from "../../engine/client.ts";
import type { FacePlane, StepStatus } from "../../engine/generated/protocol.ts";
import type { DocumentStore } from "../../document/store.ts";
import { extrusionProblems, laterUsesOfBody, sketchFaceBody } from "../../document/extrude-input.ts";
import type { BodyFaceRef, Body, ExtrudeFeature, HalfCubeDocument, Quantity, SketchFeature } from "../../document/types.ts";
import { sketchFeature, withSketchVisible } from "../../model/doc-edit.ts";
import { withExtrusion } from "./doc-edit.ts";
import type { EditOutcome, ExtrudeEditor, ExtrudeParams, ExtrudePatch, ExtrudeView, SketchProfiles } from "../../model/editors.ts";
import type { EngineLink } from "../../model/engine-link.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelSync } from "../../model/model-sync.ts";
import { commitStep } from "../../model/new-component.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { SketchPlaneError, sketchNeedsEngineState, sketchPlaneState, solvePlaneOf } from "../../model/sketch-frames.ts";
import { solveSketchProfiles } from "../../model/sketch-profiles.ts";

export interface ExtrudeEditorDeps {
  link: EngineLink;
  store: DocumentStore;
  sync: ModelSync;
}

export interface ExtrudeStart {
  /** New step: ids and names chosen by the caller. Editing: the existing step. */
  feature: ExtrudeFeature;
  /**
   * The body record the step makes while its operation is newBody (createdBy is the step). A newBody step: its body. A join step:
   * a function that makes the record on first use, when the operation becomes newBody (a new id and default name from the caller).
   */
  body: Body | (() => Body);
  /** Editing an existing step (it is replaced in place) rather than appending a new one. */
  editing: boolean;
}

/**
 * The fields of a sketch extrusion beyond profile, extent and distance, as the step stores them: only what the extent has (distance2 and
 * taper2 belong to twoSides, toObject to the extent toObject), and a taper or an offset of 0 is not stored (the key of the step then stays
 * that of a plain extrusion). A value that is a formula is stored even while it is 0: it follows its names when they change.
 */
export function extendedFields(p: ExtrudeParams): Partial<ExtrudeFeature> {
  const set = (q: Quantity | null | undefined): q is Quantity => q !== null && q !== undefined && (q.value !== 0 || q.expression !== undefined);
  return {
    ...(p.regions && p.regions.length > 0 ? { regions: [...p.regions] } : {}),
    ...(set(p.taper) ? { taper: p.taper } : {}),
    ...(p.extent === "twoSides" && p.distance2 ? { distance2: p.distance2 } : {}),
    ...(p.extent === "twoSides" && set(p.taper2) ? { taper2: p.taper2 } : {}),
    ...(set(p.startOffset) ? { startOffset: p.startOffset } : {}),
    ...(p.extent === "toObject" && p.toObject ? { toObject: p.toObject } : {}),
  };
}

export class ExtrudeEditorImpl implements ExtrudeEditor {
  readonly featureId: string;
  private view: ExtrudeView;
  private readonly listeners = new Set<() => void>();
  private readonly deps: ExtrudeEditorDeps;
  private readonly start: ExtrudeStart;
  /** Answer for the current values (replaced on every set). */
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private ownBody: Body | null;
  private readonly makeBody: (() => Body) | null;
  private closed = false;
  private readonly cleanup: (() => void)[] = [];

  constructor(deps: ExtrudeEditorDeps, start: ExtrudeStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.feature.id;
    const f = start.feature;
    if (!f.profile === !f.face) throw new Error(`The extrusion "${f.id}" needs exactly one input (a sketch region or a body face).`);
    this.ownBody = typeof start.body === "function" ? null : start.body;
    this.makeBody = typeof start.body === "function" ? start.body : null;
    const target = f.operation !== "newBody" ? f.body : null;
    this.view = {
      featureId: f.id,
      name: f.name,
      bodyId: f.body,
      sketch: f.profile?.sketch ?? "",
      ...(f.face ? { face: f.face } : {}),
      ...this.knownFacePlane(),
      frame: null,
      params: {
        region: f.profile && f.profile.region !== "" ? f.profile.region : null,
        extent: f.extent,
        distance: f.distance,
        operation: f.operation,
        target,
        ...(f.operation !== "newBody" && f.moreTargets ? { moreTargets: f.moreTargets } : {}),
        ...(f.taper ? { taper: f.taper } : {}),
        ...(f.distance2 ? { distance2: f.distance2 } : {}),
        ...(f.taper2 ? { taper2: f.taper2 } : {}),
        ...(f.startOffset ? { startOffset: f.startOffset } : {}),
        ...(f.toObject ? { toObject: f.toObject } : {}),
        ...(f.regions ? { regions: f.regions } : {}),
      },
      profiles: null,
      step: null,
      pending: false,
    };
    if (f.profile) this.loadProfiles();
    this.cleanup.push(
      deps.link.onReady(() => {
        if (this.view.profiles === null && !this.view.face) this.loadProfiles();
      }),
    );
    this.previewNow();
  }

  getView = (): ExtrudeView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  set(patch: ExtrudePatch): void {
    if (this.closed) return;
    const { face: chosen, ...values } = patch;
    const next: ExtrudeParams = { ...this.view.params, ...values };
    // A face input has no region and none of the extended values; only another face replaces its input, a region never does.
    if (this.view.face) {
      next.region = null;
      delete next.regions;
    }
    this.changeFace(chosen, values.target !== undefined, next);
    // A face input joined, cut or intersected without a named target goes into the face's own body, a region of a sketch on a body face
    // into that body (the defaults of defaultExtrudeOperation). Only when the operation was just chosen: a target the user cleared stays cleared.
    if (values.operation !== undefined && this.operation(next) !== "newBody" && !next.target) {
      const own = this.view.face?.body ?? (this.view.sketch ? sketchFaceBody(this.deps.store.getSnapshot(), this.view.sketch) : null);
      if (own) next.target = own;
    }
    if (next.target === undefined) next.target = null;
    this.update({ params: next, bodyId: this.resultBody(next) });
    this.previewNow();
  }

  /**
   * Replaces the face of a face input (a sketch input has none and keeps its sketch). The old answer is dropped with it: its plane and
   * its refusal (usually reference_lost or reference_ambiguous) belong to the old face, so neither is shown for the new one. A join that went into the old
   * face's own body (the default) goes into the new face's body; one the user aimed at another body (targetChosen, or a target that is
   * not the old face's body) stays where it was.
   */
  private changeFace(chosen: BodyFaceRef | undefined, targetChosen: boolean, next: ExtrudeParams): void {
    const old = this.view.face;
    if (!chosen || !old || (chosen.body === old.body && chosen.face === old.face)) return;
    if (!targetChosen && next.target === old.body) next.target = chosen.body;
    const view: ExtrudeView = { ...this.view, face: { body: chosen.body, face: chosen.face }, step: null };
    delete view.facePlane;
    this.view = view;
  }

  async commit(): Promise<EditOutcome> {
    if (this.closed) return { ok: false, reason: "invalid", message: "The extrude command is already closed." };
    if (!this.view.face && this.view.params.region === null) return { ok: false, reason: "invalid", message: "Choose a profile to extrude first." };
    const invalid = this.invalidReason(this.deps.store.getSnapshot());
    if (invalid) return { ok: false, reason: "invalid", message: invalid };
    if (this.view.params.distance.value === 0) return { ok: false, reason: "invalid", message: "The distance is 0 mm; an extrusion needs a length." };
    // Wait for the answer to exactly the current values (a newer set replaces the promise).
    for (;;) {
      const pending = this.latest;
      if (!pending) return { ok: false, reason: "invalid", message: "There is no preview to commit." };
      const r = await pending;
      if (this.closed) return { ok: false, reason: "invalid", message: "The extrude command is already closed." };
      if (pending !== this.latest) continue;
      if (r.kind === "superseded") {
        this.previewNow();
        continue;
      }
      if (r.kind === "failed") return { ok: false, reason: "engine", error: r.error };
      const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
      if (step?.problem && step.state === "error") {
        return { ok: false, reason: "rejected", problem: step.problem, conflicting: [], redundant: [] };
      }
      break;
    }
    const built = this.build(this.deps.store.getSnapshot());
    // A new step made from areas of a sketch hides that sketch, in the same undo step: its lines lie on the new body and would cover
    // the faces it made (undo shows it again). A face input hides nothing, and an edited step leaves the eyes as they are.
    const doc = !this.start.editing && !this.view.face && this.view.sketch ? withSketchVisible(built, this.view.sketch, false) : built;
    this.close();
    commitStep(this.deps.store, doc, this.featureId);
    void this.deps.sync.clearPreview();
    return { ok: true };
  }

  cancel(): void {
    if (this.closed) return;
    this.close();
    void this.deps.sync.clearPreview();
  }

  // ------------------------------------------------------------------------------------------------ internals

  private operation(p: ExtrudeParams = this.view.params): ExtrudeFeature["operation"] {
    return p.operation ?? "newBody";
  }

  /** The body the values write to: the step's own body (newBody) or the join target ("" while none is chosen). */
  private resultBody(p: ExtrudeParams): string {
    return this.operation(p) !== "newBody" ? (p.target ?? "") : this.body().id;
  }

  /** The body record of a newBody step, made on first use for a step that was a join. */
  private body(): Body {
    this.ownBody ??= this.makeBody ? this.makeBody() : null;
    if (!this.ownBody) throw new Error(`The extrusion "${this.featureId}" has no body record to make.`);
    return this.ownBody;
  }

  private feature(): ExtrudeFeature {
    const p = this.view.params;
    const { profile: _profile, face: _face, regions: _regions, taper: _taper, distance2: _distance2, taper2: _taper2, startOffset: _startOffset, toObject: _toObject, moreTargets: _moreTargets, ...rest } = this.start.feature;
    const operation = this.operation(p);
    return {
      ...rest,
      ...(this.view.face ? { face: this.view.face } : { profile: { sketch: this.view.sketch, region: p.region ?? "" }, ...extendedFields(p) }),
      extent: p.extent,
      distance: p.distance,
      operation,
      body: operation !== "newBody" ? (p.target ?? "") : this.body().id,
      // Only cut and intersect work on more than one body; the other targets stay in the editor's values, so going back to them restores them.
      ...(operation === "cut" || operation === "intersect" ? (p.moreTargets && p.moreTargets.length > 0 ? { moreTargets: [...p.moreTargets] } : {}) : {}),
    };
  }

  /** The document with this step: appended (new) or replaced in place (editing), with the body it makes or without one (join). */
  private build(committed: HalfCubeDocument): HalfCubeDocument {
    const feature = this.feature();
    return withExtrusion(committed, feature, feature.operation === "newBody" ? this.body() : null);
  }

  /** Why the current values cannot become a step on top of the committed document, or null. */
  private invalidReason(committed: HalfCubeDocument): string | null {
    const p = this.view.params;
    if (this.operation(p) !== "newBody" && !p.target) return this.operation(p) === "join" ? "Choose the body to join the extrusion to." : "Choose the body the extrusion works on.";
    if (p.extent === "toObject" && !this.view.face && !p.toObject) return "Choose the plane or face the extrusion runs up to.";
    // The step stops making its body (newBody to join, cut or intersect): steps after it that use that body would lose their base.
    const made = this.start.feature.operation === "newBody" ? this.start.feature.body : null;
    if (this.start.editing && made && this.operation(p) !== "newBody") {
      const users = laterUsesOfBody(committed, this.featureId, made);
      if (users.length > 0) return `The body "${made}" of this extrusion is used by ${users.map((id) => `"${id}"`).join(", ")}; the step cannot stop making it.`;
    }
    const problems = extrusionProblems(this.build(committed));
    return problems.length > 0 ? problems.join(" ") : null;
  }

  private previewNow(): void {
    if (!this.view.face && this.view.params.region === null) {
      // Nothing to show yet: the committed model (an edited step keeps its old body until a region is chosen).
      this.latest = null;
      return;
    }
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
    if (this.view.params.distance.value === 0) {
      // A length of 0 (typed or dragged to) is no length. The engine refuses it, so it is never asked: the committed model stays and the dialog shows the arrow at the profile.
      this.latest = null;
      this.update({ pending: false, step: null });
      void this.deps.sync.clearPreview();
      return;
    }
    this.update({ pending: true });
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c), features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step: StepStatus | undefined = r.value.message.steps.find((s) => s.featureId === this.featureId);
        // The input face cannot change while the editor is open, so an answer without a plane (a failed step) keeps the known one.
        const next: ExtrudeView = { ...this.view, step: step ?? null, pending: false, ...(step?.inputPlane ? { facePlane: step.inputPlane } : {}) };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  /**
   * The input face's plane as far as the model already knows it: for a step in the shown model its step state (the plane before
   * the step), otherwise (a new step at the end) the face on the body as it is now.
   */
  private knownFacePlane(): { facePlane?: FacePlane } {
    const face = this.start.feature.face;
    if (!face) return {};
    const model = this.deps.sync.getView();
    const own = model.steps.find((s) => s.featureId === this.featureId);
    if (own) return own.inputPlane ? { facePlane: own.inputPlane } : {};
    const plane = model.bodies.find((b) => b.id === face.body)?.faces.find((f) => isNamedBy(f, face.face))?.plane;
    return plane ? { facePlane: plane } : {};
  }

  private loadProfiles(): void {
    const sketch = sketchFeature(this.deps.store.getSnapshot(), this.view.sketch);
    if (!sketch || !this.deps.link.isReady()) return;
    // A sketch on a body face is solved on the frame and projected edges the model gives it: the shown answer when it was built on
    // the same steps before the sketch, else the rebuild on its way (just after the sketch was finished) or this dialog's preview.
    void this.solvePlane(sketch).then(
      (result) => {
        if (result && !this.closed) this.update({ frame: result.frame, profiles: result.profiles });
      },
      (e: unknown) => {
        if (!this.closed) this.update({ error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
  }

  /** The regions of the sketch on its plane; null when the dialog closed before the plane was known. */
  private async solvePlane(sketch: SketchFeature): Promise<SketchProfiles | null> {
    // A sketch on an origin plane without projections needs nothing of the rebuild.
    if (!sketchNeedsEngineState(sketch)) return solveSketchProfiles(this.deps.link, sketch);
    const steps = await this.deps.sync.waitPlaneSteps(sketch.id);
    if (this.closed) return null;
    const state = steps ? sketchPlaneState(sketch, steps) : ({ state: "pending" } as const);
    if (state.state !== "resolved") throw new SketchPlaneError(sketch.id, state.state === "failed" ? state.problem : null);
    return solveSketchProfiles(this.deps.link, sketch, solvePlaneOf(sketch, state));
  }

  private close(): void {
    this.closed = true;
    for (const c of this.cleanup.splice(0)) c();
  }

  private update(patch: Partial<ExtrudeView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}
