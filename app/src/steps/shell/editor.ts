// The editor of a shell step: the dialog's values are previewed through the engine (model.sync with purpose preview, the committed document plus this
// step), so the preview is exactly what OK produces and the UI computes no geometry. OK commits only after the preview of exactly these values
// succeeded; Cancel sends the committed document again. The twin of the thicken editor (steps/thicken/editor.ts) for a step that changes its body in
// place, like the chamfer editor: it makes no body, so there is no body record and no operation.
//
// A draft without a body (the dialog is open, nothing is chosen yet) is not previewed and cannot be committed. A body without open faces is a
// closed hollow body: that is a step like any other.
import type { Reply } from "../../engine/client.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { stepProblems } from "../../document/step-problems.ts";
import type { DocumentStore } from "../../document/store.ts";
import type { BodyFaceRef, HalfCubeDocument, Quantity, ShellFeature } from "../../document/types.ts";
import type { StepBase } from "../../model/doc-edit.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { LatestResult } from "../../model/latest-only.ts";
import type { ModelPreviewHost } from "../../model/preview-host.ts";
import { shellFeature, withShell } from "./feature.ts";
import type { ShellSide } from "./spec.ts";

export interface ShellEditorDeps {
  store: DocumentStore;
  sync: ModelPreviewHost;
}

/** The values of a step as the editor holds them: numbers, not texts (the dialog's text is the command's business). */
export interface ShellDraft {
  /** The body that is hollowed out; null while none is chosen. */
  body: string | null;
  /** Faces of that body that are removed; empty: a closed hollow body. */
  openFaces: readonly BodyFaceRef[];
  thickness: Quantity;
  side: ShellSide;
}

/** Why the values cannot become a step at all (nothing the engine could build): OK stays off and the dialog says why. */
export type InvalidReason =
  | { kind: "noBody" }
  /** The document check's own sentence (English). */
  | { kind: "document"; text: string };

export interface ShellView {
  featureId: string;
  name: string;
  draft: ShellDraft;
  /** The engine's answer for the last previewed values. */
  step: StepStatus | null;
  pending: boolean;
  invalid: InvalidReason | null;
  /** The engine did not answer the last preview. */
  error?: Error;
}

export interface ShellStart {
  /** New step: id and name chosen by the caller. Editing: the existing step's. */
  id: string;
  name: string;
  /** What an existing step has besides the draft's values (its component, `suppressed`). */
  rest: StepBase<ShellFeature>;
  draft: ShellDraft;
  editing: boolean;
}

export class ShellEditor {
  readonly featureId: string;
  private view: ShellView;
  private readonly listeners = new Set<() => void>();
  private latest: Promise<LatestResult<Reply<"model.sync">>> | null = null;
  private closed = false;
  private readonly deps: ShellEditorDeps;
  private readonly start: ShellStart;

  constructor(deps: ShellEditorDeps, start: ShellStart) {
    this.deps = deps;
    this.start = start;
    this.featureId = start.id;
    this.view = { featureId: start.id, name: start.name, draft: start.draft, step: null, pending: false, invalid: null };
    this.previewNow();
  }

  getView = (): ShellView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Changes values; the preview follows (the last one wins). */
  set(patch: Partial<ShellDraft>): void {
    if (this.closed) return;
    this.update({ draft: { ...this.view.draft, ...patch } });
    this.previewNow();
  }

  /** The thickness cannot be read (the field holds a text that is no number): nothing is previewed and the committed model is shown. */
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
    if (!doc) return { ok: false, reason: "invalid", message: invalidText({ kind: "noBody" }) };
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

  /** The body the step hollows out (null while none is chosen). */
  get bodyId(): string | null {
    return this.view.draft.body;
  }

  // ------------------------------------------------------------------------------------------------ internals

  private feature(): ShellFeature | null {
    const d = this.view.draft;
    if (d.body === null) return null;
    return shellFeature({ id: this.featureId, name: this.view.name, body: d.body, openFaces: d.openFaces, thickness: d.thickness, side: d.side }, this.start.rest);
  }

  private build(committed: HalfCubeDocument): HalfCubeDocument | null {
    const feature = this.feature();
    return feature ? withShell(committed, feature) : null;
  }

  private invalidReason(committed: HalfCubeDocument): InvalidReason | null {
    const doc = this.build(committed);
    if (!doc) return { kind: "noBody" };
    const problems = stepProblems(doc, "shell");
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
    const promise = this.deps.sync.setPreview({ build: (c) => this.build(c) ?? c, features: [this.featureId] });
    this.latest = promise;
    void promise.then((r) => {
      if (this.closed || promise !== this.latest) return;
      if (r.kind === "done") {
        const step = r.value.message.steps.find((s) => s.featureId === this.featureId);
        const next: ShellView = { ...this.view, step: step ?? null, pending: false };
        delete next.error;
        this.view = next;
        this.emit();
      } else if (r.kind === "failed") {
        this.update({ pending: false, error: r.error });
      }
    });
  }

  private update(patch: Partial<ShellView>): void {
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
    case "noBody":
      return "Choose the body to hollow out (or its faces that stay open) first.";
    case "document":
      return reason.text;
  }
}
