// The hole command as a small state machine, independent of React and of the 3D view (so it can be tested with a made-up model):
//
//   idle --begin(seed)--> dialog     idle --edit(step)--> dialog (an existing step)
//   dialog --confirm (OK)--> idle, ONE undo step     dialog --cancel--> idle, nothing changed
//
// The dialog opens at once; where the holes go is chosen by clicks in the view while it is open (a circle of a sketch, or a face and two of its
// edges). The values go to the HoleEditor, which previews them through the engine (latest value wins) and commits them as one undo step. This
// class adds what the dialog needs around it: the form (the text of every field), its reading (errors per field, shown once a field was touched
// or OK was tried), the failure to show (a refused preview, a refused OK, an engine that did not answer).
//
// While the command runs it holds the model preview: it claims it from the command workspace (DialogOwner), so the commands answer busy instead
// of replacing the preview or committing under the open dialog, and it does not start while the workspace refuses the claim.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyEdgeRef, BodyFaceRef, DocumentSettings, GeomRef, HoleFeature } from "../../document/types.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import type { EditOutcome } from "../../model/editors.ts";
import type { HoleEditor, HoleInvalid, HoleView } from "./hole-editor.ts";
import {
  featureFromForm,
  formFromFeature,
  readForm,
  startForm,
  withSize,
  withSizeText,
  type HoleEnd,
  type HoleFieldId,
  type HoleForm,
  type HoleReading,
  type HoleType,
  type PlacementMode,
} from "./hole-form.ts";
import type { HoleStarted } from "./hole-start.ts";
import type { ClearanceFit } from "./standards.ts";

/** What the command needs to make editors: a new hole and the editor of an existing step. */
export interface HoleModelApi {
  startHole(): HoleStarted;
  editHole(featureId: string): HoleStarted;
}

/** Why the dialog shows a message instead of (or next to) the preview. */
export type HoleFailure =
  /** The engine computed the preview and the step failed (a hole that reaches no material, a place outside the face ...). */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer (crash, restart, time limit). The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The command itself cannot do this (a programming error of the caller). */
  | { kind: "invalid"; message: string };

export interface HoleState {
  phase: "idle" | "dialog";
  mode: "create" | "edit";
  featureId: string | null;
  name: string | null;
  form: HoleForm | null;
  /** The form read as values: the error of a field shows once the field was touched (see `touched`). */
  reading: HoleReading | null;
  /** The fields the user has typed in, plus the ones OK was tried with: only those show their error. */
  touched: readonly string[];
  /** Why the values cannot become a step at all (no place, no body, a rule of the document). */
  invalid: HoleInvalid | null;
  pending: boolean;
  confirming: boolean;
  failure: HoleFailure | null;
}

export interface CommittedHole {
  featureId: string;
  mode: "create" | "edit";
}

export interface HoleCommandOptions {
  /** The decimal comma of the language. */
  decimalComma: boolean;
  /** The document settings now (read at every use). */
  settings: () => DocumentSettings;
  /** The names a formula of a field may use: the document's, with this field of this step as the value being edited. */
  scope?: (featureId: string | null, field: HoleFieldId) => NameScope | undefined;
  /** The hole was committed (one undo step). */
  onCommitted?: (step: CommittedHole) => void;
}

/** What the window knows when the command starts: the choice made in the view before, and the body to cut into when there is only one. */
export type HoleSeed = Partial<Pick<HoleForm, "mode" | "points" | "face" | "body">>;

const idleState: HoleState = {
  phase: "idle",
  mode: "create",
  featureId: null,
  name: null,
  form: null,
  reading: null,
  touched: [],
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
};

function sameFailure(a: HoleFailure | null, b: HoleFailure | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "preview":
    case "rejected":
      return a.problem === (b as typeof a).problem;
    case "engine":
      return a.error === (b as typeof a).error;
    case "invalid":
      return a.message === (b as typeof a).message;
  }
}

/** The same reference of a sketch point or of a circle's centre twice is one place. */
const sameGeom = (a: GeomRef, b: GeomRef): boolean => JSON.stringify(a) === JSON.stringify(b);

export class HoleCommand {
  private state: HoleState = idleState;
  private editor: HoleEditor | null = null;
  private base: HoleFeature | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly model: HoleModelApi;
  private options: HoleCommandOptions;
  private readonly dialogs: DialogOwner | null;
  private releaseDialog: (() => void) | null = null;
  /** The failure of the last OK, kept until the user changes something. */
  private refused: HoleFailure | null = null;

  /** dialogs: where the command claims the model preview while it runs (absent: it claims nothing, for tests of the form alone). */
  constructor(model: HoleModelApi, options: HoleCommandOptions, dialogs?: DialogOwner) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs ?? null;
  }

  /** Replaces the options (the language changed, or the owner of the command has a new handler). */
  configure(options: HoleCommandOptions): void {
    this.options = options;
  }

  getState = (): HoleState => this.state;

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

  /** Starts a new hole: the dialog opens at once with the start values (and the choice the seed brings). */
  begin(seed: HoleSeed = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.refused = null;
    let started: HoleStarted;
    try {
      started = this.model.startHole();
    } catch (error) {
      this.unclaim();
      throw error;
    }
    const form = startForm(seed, this.options.settings(), this.options.decimalComma);
    this.open(started, form, "create");
  }

  /** Opens an existing hole for editing, with the values it has. */
  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.refused = null;
    let started: HoleStarted;
    try {
      started = this.model.editHole(featureId);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    this.open(started, formFromFeature(started.feature, this.options.settings(), this.options.decimalComma), "edit");
  }

  private open(started: HoleStarted, form: HoleForm, mode: "create" | "edit"): void {
    this.editor = started.editor;
    this.unsubscribe = started.editor.subscribe(() => this.refresh());
    this.base = started.feature;
    this.set({ ...idleState, phase: "dialog", mode, featureId: started.feature.id, name: started.feature.name, form, reading: this.read(form, started.feature.id), touched: [] });
    this.send();
    this.refresh();
  }

  /** OK. Does nothing while a value is not valid; otherwise commits one undo step or shows why not. */
  async confirm(): Promise<EditOutcome | null> {
    const s = this.state;
    const editor = this.editor;
    if (s.phase !== "dialog" || !editor || !s.form || s.confirming) return null;
    if (!s.reading?.numbersOk || s.reading.missing !== null || s.invalid !== null) {
      // A try with a value that is not valid shows what is wrong with every field.
      this.set({ touched: ["distance1", "distance2", "diameter", "depth", "tipAngle", "counterboreDiameter", "counterboreDepth", "countersinkDiameter", "countersinkAngle", "size"] });
      return null;
    }
    this.set({ confirming: true });
    const outcome = await editor.commit();
    if (this.editor !== editor) return outcome; // cancelled while waiting
    if (outcome.ok) {
      const done: CommittedHole = { featureId: editor.featureId, mode: this.state.mode };
      this.detach(false);
      this.set({ ...idleState });
      this.options.onCommitted?.(done);
      return outcome;
    }
    this.refused =
      outcome.reason === "rejected"
        ? { kind: "rejected", problem: outcome.problem }
        : outcome.reason === "engine"
          ? { kind: "engine", error: outcome.error }
          : { kind: "invalid", message: outcome.message };
    this.set({ confirming: false });
    this.refresh();
    return outcome;
  }

  /** Cancel, Esc or the corner button: nothing is committed and the preview disappears. */
  cancel(): void {
    if (this.state.phase === "idle") return;
    this.detach(true);
    this.refused = null;
    this.set({ ...idleState });
  }

  /** The window goes away (or the model is replaced): a running command is cancelled. The command can be used again afterwards. */
  dispose(): void {
    if (this.state.phase !== "idle") this.cancel();
  }

  /** The engine is ready again (after a restart): a preview that did not come is asked for once more. */
  engineReady(): void {
    if (this.editor?.getView().error) this.send();
  }

  // ------------------------------------------------------------------------------------------------ the form

  /** The user typed in a number field (every keystroke): a valid form is previewed, the last valid one stays shown otherwise. */
  setText(field: HoleFieldId, text: string): void {
    this.change((form) => ({ ...form, [field]: text }), field);
  }

  /** The size field: a size of the tables fills the numbers; anything else is kept as typed and changes none. */
  setSize(size: string): void {
    this.change((form) => this.sized(withSizeText(form, size)), "size");
  }

  /** The pitch of the thread the hole is for (mm); null: the coarse one of the size. The thread hole follows it. */
  setPitch(pitch: number | null): void {
    this.change((form) => this.sized({ ...form, pitch: pitch === null ? null : { value: pitch, unit: "mm" } }));
  }

  setFit(fit: ClearanceFit): void {
    this.change((form) => this.sized({ ...form, fit }));
  }

  setThreaded(threaded: boolean): void {
    this.change((form) => this.sized({ ...form, threaded }));
  }

  setHoleType(holeType: HoleType): void {
    this.change((form) => this.sized({ ...form, holeType }));
  }

  setEnd(end: HoleEnd): void {
    this.change((form) => ({ ...form, end }));
  }

  setTip(tip: boolean): void {
    this.change((form) => ({ ...form, tip }));
  }

  setMode(mode: PlacementMode): void {
    this.change((form) => ({ ...form, mode }));
  }

  /** A circle's centre or a point of a sketch joins the places (a second click on it takes it away again). */
  togglePoint(ref: GeomRef): "added" | "removed" {
    const s = this.state;
    const had = s.form?.points.some((p) => sameGeom(p, ref)) ?? false;
    this.change((form) => ({ ...form, mode: "points", points: had ? form.points.filter((p) => !sameGeom(p, ref)) : [...form.points, ref] }));
    return had ? "removed" : "added";
  }

  clearPoints(): void {
    this.change((form) => ({ ...form, points: [] }));
  }

  /** The face the hole is placed on; the body follows the face, and the edges of another face are no longer its edges. */
  setFace(face: BodyFaceRef | null): void {
    this.change((form) => {
      const changed = form.face?.face !== face?.face || form.face?.body !== face?.body;
      return { ...form, mode: "face", face, edge1: changed ? null : form.edge1, edge2: changed ? null : form.edge2, body: face ? face.body : form.body };
    });
  }

  /** An edge of the face: the first free of the two, or the second one's place when both are taken. */
  pickEdge(edge: BodyEdgeRef): void {
    this.change((form) => {
      if (form.edge1 === null) return { ...form, edge1: edge };
      if (form.edge2 === null && form.edge1.edge !== edge.edge) return { ...form, edge2: edge };
      if (form.edge1.edge === edge.edge) return form;
      return { ...form, edge2: edge };
    });
  }

  setEdge(slot: 1 | 2, edge: BodyEdgeRef | null): void {
    this.change((form) => (slot === 1 ? { ...form, edge1: edge } : { ...form, edge2: edge }));
  }

  setBody(body: string): void {
    this.change((form) => ({ ...form, body }));
  }

  // ------------------------------------------------------------------------------------------------ internals

  private sized(form: HoleForm): HoleForm {
    return withSize(form, this.options.settings(), this.options.decimalComma);
  }

  private change(update: (form: HoleForm) => HoleForm, touched?: string): void {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || !s.form) return;
    this.refused = null;
    const form = update(s.form);
    this.set({
      form,
      reading: this.read(form, s.featureId),
      touched: touched && !s.touched.includes(touched) ? [...s.touched, touched] : s.touched,
      failure: null,
    });
    this.send();
    this.refresh();
  }

  private read(form: HoleForm, featureId: string | null): HoleReading {
    const scope = this.options.scope;
    return readForm(form, { settings: this.options.settings(), decimalComma: this.options.decimalComma, ...(scope ? { scope: (field: HoleFieldId) => scope(featureId, field) } : {}) });
  }

  /** Sends the values to the editor when the form reads: otherwise the last valid values stay in the preview. */
  private send(): void {
    const s = this.state;
    const editor = this.editor;
    if (!editor || !s.form || !s.reading || !this.base) return;
    if (s.reading.missing !== null) {
      editor.set({ missing: s.reading.missing });
      return;
    }
    if (!s.reading.numbersOk) return;
    editor.set({ feature: featureFromForm(this.base, s.form, s.reading) });
  }

  private detach(cancelEditor: boolean): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    const editor = this.editor;
    this.editor = null;
    this.base = null;
    if (editor && cancelEditor) editor.cancel();
  }

  /** Takes what the editor knows (pending, the step's outcome, an engine error, why the values are invalid) into the state. */
  private refresh(): void {
    const editor = this.editor;
    if (!editor) return;
    const view: HoleView = editor.getView();
    const s = this.state;
    let failure: HoleFailure | null = this.refused;
    if (!failure) {
      if (view.error) failure = { kind: "engine", error: view.error };
      // A refused preview is shown once the answer to the current values is in (not for the answer to an older value).
      else if (!view.pending && view.step?.state === "error" && view.step.problem && s.reading?.numbersOk && s.reading.missing === null && !view.invalid)
        failure = { kind: "preview", problem: view.step.problem };
    }
    if (sameFailure(failure, s.failure)) failure = s.failure;
    const invalid = view.invalid ?? null;
    if (s.pending !== view.pending || failure !== s.failure || invalid !== s.invalid || s.name !== view.name) {
      this.set({ pending: view.pending, failure, invalid, name: view.name });
    }
  }

  private set(patch: Partial<HoleState>): void {
    this.state = { ...this.state, ...patch };
    // Back to idle (OK, Cancel, dispose): the preview belongs to nobody again, before the listeners hear of it.
    if (this.state.phase === "idle") this.unclaim();
    for (const l of [...this.listeners]) l();
  }

  /** Claims the model preview for this run; false when the workspace refuses it (the input is ignored then). */
  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("hole");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
