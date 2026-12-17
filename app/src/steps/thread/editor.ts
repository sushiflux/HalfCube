// The editor of a thread step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus
// this step), so the engine checks the face (a cylinder, the stored side, an offset inside it) before OK, and OK commits only after the preview of
// exactly these values succeeded; Cancel sends the committed document again. The twin of the wall editor (steps/wall-common/editor.ts) for a step
// that changes no body: its one input is a cylindrical face.
//
// A draft without a face (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, HalfCubeDocument, Quantity, ThreadFeature } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { threadFeature, withThread, type ThreadExtent } from "./feature.ts";

export interface ThreadEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's texts are the command's business). */
export interface ThreadDraft {
  /** Null while the user has not chosen it yet. */
  face: BodyFaceRef | null;
  standard: string;
  size: string;
  pitch: Quantity;
  fit: string;
  diameter?: Quantity;
  internal: boolean;
  extent: ThreadExtent;
  /** The groove is cut into the body (a modelled thread); false: cosmetic. */
  modelled: boolean;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason = { kind: "noFace" } | { kind: "document"; text: string };

export interface ThreadView {
  featureId: string;
  name: string;
  draft: ThreadDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface ThreadStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<ThreadFeature>;
  draft: ThreadDraft;
}

export class ThreadEditor {
  readonly featureId: string;
  private view: ThreadView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: ThreadEditorDeps;
  private readonly start: ThreadStart;

  constructor(deps: ThreadEditorDeps, start: ThreadStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): ThreadView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Replaces the values (the whole draft); the preview follows (the last one wins). */
  set(draft: ThreadDraft): void {
    if (this.closed) return;
    this.update({ draft });
    this.previewNow();
  }

  /** The values cannot be read (a field holds a text that is no number or no size): nothing is previewed, the committed model is shown. */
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

  /** The step for the current draft; only with a face. */
  private feature(): ThreadFeature {
    const d = this.view.draft;
    if (d.face === null) throw new Error(`The step "${this.featureId}" has no face.`);
    return threadFeature(
      {
        id: this.featureId,
        name: this.view.name,
        face: d.face,
        standard: d.standard,
        size: d.size,
        pitch: d.pitch,
        fit: d.fit,
        ...(d.diameter ? { diameter: d.diameter } : {}),
        internal: d.internal,
        extent: d.extent,
        modelled: d.modelled,
      },
      this.start.rest,
    );
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument {
    return withThread(committed, this.feature());
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    if (this.view.draft.face === null) return { kind: "noFace" };
    const problems = stepProblems(this.build(committed), "thread");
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
        const next: ThreadView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<ThreadView>): void {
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
    case "noFace":
      return "Choose the cylindrical face the thread lies on first.";
    case "document":
      return reason.text;
  }
}
