// The dialog command of the emboss step as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(regions?, faces?)--> dialog (a new step; what is not chosen yet waits for clicks in the view)
//   idle --edit(step)---------------> dialog (an existing step)
//   dialog --confirm--> idle, ONE undo step        dialog --cancel--> idle, nothing changed
//
// The text of the depth field lives here (form.ts); every change reads it again, and when it reads, the values go to the editor, which previews
// them through the engine. While the command runs it holds the model preview (claimed from the command workspace), so scripted commands answer busy
// instead of replacing the preview under the open dialog.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings, GeomRef, ProfileRef } from "../../document/types.ts";
import { distinctProfiles } from "../../document/kinds/refs.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { InvalidReason, EmbossEditor } from "./editor.ts";
import { embossStep, sameFace, sameProfile } from "./feature.ts";
import { defaultForm, formOfFeature, readForm, type EmbossForm, type FormRead } from "./form.ts";
import type { EmbossMode } from "./spec.ts";
import { defaultDraft, editEmboss, startEmboss, type EmbossHost } from "./start.ts";

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CommandFailure =
  /** The engine computed the preview and the step failed. */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer. The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The values cannot become a step (the document check says why). */
  | { kind: "invalid"; message: string };

export interface EmbossState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  profiles: readonly ProfileRef[];
  faces: readonly BodyFaceRef[];
  form: EmbossForm;
  embossMode: EmbossMode;
  direction: GeomRef | null;
  /** The depth does not read, once the user has typed or tried OK (a field never scolds before it was used). */
  error: Extract<FormRead, { ok: false }>["error"] | null;
  touched: boolean;
  invalid: InvalidReason | null;
  pending: boolean;
  confirming: boolean;
  failure: CommandFailure | null;
}

export interface CommittedStep {
  featureId: string;
  mode: "create" | "edit";
}

/** What a click on a region or a face did to the choice. A step takes regions of one sketch and faces of one body. */
export type ToggleResult = "added" | "removed" | "otherSketch" | "otherBody";

export interface EmbossCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in the depth may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

export class EmbossCommand {
  private state: EmbossState;
  private readonly listeners = new Set<() => void>();
  private editor: EmbossEditor | null = null;
  private off: (() => void) | null = null;
  private releaseDialog: (() => void) | null = null;
  private readonly host: EmbossHost;
  private options: EmbossCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: EmbossHost, options: EmbossCommandOptions, dialogs?: DialogOwner) {
    this.host = host;
    this.options = options;
    this.dialogs = dialogs;
    this.state = this.idle();
  }

  private idle(): EmbossState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      profiles: [],
      faces: [],
      form: { text: "", written: null },
      embossMode: "emboss",
      direction: null,
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: EmbossCommandOptions): void {
    this.options = options;
  }

  getState = (): EmbossState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get active(): boolean {
    return this.state.phase !== "idle";
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /** Starts a new step; with regions and faces chosen beforehand (a selection) the preview shows at once, otherwise the fields wait for clicks. */
  begin(profiles: readonly ProfileRef[] = [], faces: readonly BodyFaceRef[] = []): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attach(startEmboss(this.host, defaultDraft(distinctProfiles(profiles), faces)), defaultForm(this.fmt()), "create");
  }

  /** Opens an existing step; with `repick` its faces are cleared at once (the menu entry of a step whose faces are lost). */
  edit(featureId: string, options: { repick?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = embossStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no emboss step "${featureId}".`);
      this.attach(editEmboss(this.host, featureId), formOfFeature(feature, this.fmt()), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
    if (options.repick) this.setFaces([]);
  }

  cancel(): void {
    if (this.state.phase === "idle") return;
    this.editor?.cancel();
    this.detach();
  }

  dispose(): void {
    this.cancel();
    this.listeners.clear();
  }

  /** After an engine restart a preview that did not come is asked for again. */
  engineReady(): void {
    if (this.state.phase === "dialog" && this.state.failure?.kind === "engine") this.apply();
  }

  // ------------------------------------------------------------------------------------------------ changes

  setText(text: string): void {
    if (!this.open()) return;
    this.set({ form: { ...this.state.form, text }, touched: true });
    this.apply();
  }

  setMode(embossMode: EmbossMode): void {
    if (!this.open()) return;
    this.set({ embossMode });
    this.apply();
  }

  /** The direction the regions are projected in; null: the sketch normal. */
  setDirection(direction: GeomRef | null): void {
    if (!this.open()) return;
    this.set({ direction, failure: null });
    this.apply();
  }

  /** A region of the view was clicked: a chosen one leaves the choice, another of the same sketch joins it. */
  toggleProfile(ref: ProfileRef): ToggleResult | null {
    if (!this.open()) return null;
    const now = this.state.profiles;
    if (now.some((p) => sameProfile(p, ref))) {
      this.setProfiles(now.filter((p) => !sameProfile(p, ref)));
      return "removed";
    }
    if (now.length > 0 && now[0]!.sketch !== ref.sketch) return "otherSketch";
    this.setProfiles([...now, ref]);
    return "added";
  }

  /** The chosen regions; a region named twice is taken once (the engine refuses a region twice). */
  setProfiles(profiles: readonly ProfileRef[]): void {
    if (!this.open()) return;
    this.set({ profiles: distinctProfiles(profiles), failure: null });
    this.apply();
  }

  /** A face of the view was clicked: a chosen one leaves the choice, another of the same body joins it. */
  toggleFace(face: BodyFaceRef): ToggleResult | null {
    if (!this.open()) return null;
    const now = this.state.faces;
    if (now.some((f) => sameFace(f, face))) {
      this.setFaces(now.filter((f) => !sameFace(f, face)));
      return "removed";
    }
    if (now.length > 0 && now[0]!.body !== face.body) return "otherBody";
    this.setFaces([...now, face]);
    return "added";
  }

  setFaces(faces: readonly BodyFaceRef[]): void {
    if (!this.open()) return;
    this.set({ faces, failure: null });
    this.apply();
  }

  async confirm(): Promise<void> {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !this.editor) return;
    this.set({ touched: true });
    this.apply();
    if (this.state.error !== null || this.state.invalid !== null) return;
    this.set({ confirming: true, failure: null });
    const editor = this.editor;
    const outcome = await editor.commit();
    if (this.editor !== editor) return;
    if (outcome.ok) {
      const done: CommittedStep = { featureId: s.featureId ?? "", mode: s.mode };
      this.detach();
      this.options.onCommitted?.(done);
      return;
    }
    const failure: CommandFailure =
      outcome.reason === "rejected" ? { kind: "rejected", problem: outcome.problem } : outcome.reason === "engine" ? { kind: "engine", error: outcome.error } : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false, failure });
  }

  // ------------------------------------------------------------------------------------------------ internals

  private open(): boolean {
    return this.state.phase === "dialog" && !this.state.confirming;
  }

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attach(editor: EmbossEditor, form: EmbossForm, mode: "create" | "edit"): void {
    this.editor = editor;
    const view = editor.getView();
    this.off = editor.subscribe(() => this.fromEditor());
    this.state = {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      profiles: view.draft.profiles,
      faces: view.draft.faces,
      form,
      embossMode: view.draft.mode,
      direction: view.draft.direction,
    };
    this.fromEditor();
  }

  private detach(): void {
    this.off?.();
    this.off = null;
    this.editor = null;
    this.state = this.idle();
    this.unclaim();
    this.emit();
  }

  /** What the editor says (the engine's answer, an invalid reason) becomes state. */
  private fromEditor(): void {
    if (!this.editor || this.state.phase === "idle") return;
    const view = this.editor.getView();
    const problem = view.step?.state === "error" ? view.step.problem : undefined;
    const kept = this.state.failure && (this.state.failure.kind === "rejected" || this.state.failure.kind === "invalid") ? this.state.failure : null;
    const failure: CommandFailure | null = view.error ? { kind: "engine", error: view.error } : problem ? { kind: "preview", problem } : kept;
    this.set({ pending: view.pending, invalid: view.invalid, failure });
  }

  /** Reads the text again; when it reads, the values go to the editor (which previews), otherwise the preview pauses. */
  private apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const scope = this.options.scope;
    const read = readForm(s.form, { ...this.fmt(), ...(scope ? { scope: () => scope(s.featureId) } : {}) });
    if (!read.ok) {
      this.set({ error: read.error });
      this.editor.pause();
      return;
    }
    this.set({ error: null, failure: null });
    this.editor.set({ profiles: s.profiles, faces: s.faces, depth: read.depth, mode: s.embossMode, direction: s.direction });
  }

  private set(patch: Partial<EmbossState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("emboss");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
