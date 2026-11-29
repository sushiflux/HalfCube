// The extrude command as a small state machine, independent of React and of the 3D view (so it can be tested with a made-up
// model):
//
//   idle --begin--> pick (asks for an area; the view highlights areas under the pointer) --pick--> dialog
//   idle --begin with a chosen area--------------------------------------------------------------> dialog
//   idle --edit(step)----------------------------------------------------------------------------> dialog (an existing step)
//   dialog --confirm (OK)--> idle, ONE undo step     dialog --cancel--> idle, nothing changed
//
// The dialog's values go to the model layer's ExtrudeEditor, which previews them through the engine (latest value wins) and
// commits them as one undo step. This class adds what the dialog needs around it: the form (field text, direction, extent), live
// validation of the typed value, the failure to show (a refused preview, a refused OK, an engine that did not answer) and the
// area that is picked.
//
// While the command runs (pick or dialog) it holds the model preview: it claims it from the command workspace (DialogOwner),
// so the commands answer busy instead of replacing the preview or committing under the open dialog, and it does not start
// while the workspace refuses the claim (a sketch is open, a command waits for the engine).
import type { DialogOwner } from "../../commands/workspace.ts";
import type { FacePlane, Problem } from "../../engine/generated/protocol.ts";
import type { QuantityParse } from "../../document/quantity.ts";
import type { BodyFaceRef, DocumentSettings } from "../../document/types.ts";
import type { EditOutcome, ExtrudeEditor, ExtrudeExtent, ExtrudeOperation, ExtrudeParams, ExtrudeView } from "../../model/index.ts";
import { checkDistance, distanceText, formFromHandle, formFromParams, signedDistance, type DistanceBaseline, type ExtrudeForm } from "./extrude-form.ts";
import { sameProfile, type ProfileRef } from "./profile-catalogue.ts";

export interface ExtrudeModelApi {
  startExtrude(init: { sketch: string; region?: string; extent?: ExtrudeExtent; distance?: ExtrudeParams["distance"] }): ExtrudeEditor;
  startFaceExtrude(init: { face: BodyFaceRef; operation?: ExtrudeOperation; target?: string; extent?: ExtrudeExtent; distance?: ExtrudeParams["distance"] }): ExtrudeEditor;
  editExtrude(featureId: string): ExtrudeEditor;
}

/** What the command starts from: an area of a sketch or a planar face of a body (the places a start can come from; see extrude-key.ts). */
export type ExtrudeStart = { kind: "profile"; profile: ProfileRef } | { kind: "face"; face: BodyFaceRef };

/** Why the dialog shows a message instead of (or next to) the preview. */
export type CommandFailure =
  /** The engine computed the preview and the step failed (no closed area, kernel refused, invalid result ...). */
  | { kind: "preview"; problem: Problem }
  /** OK was pressed and the engine refused the step; nothing was committed. */
  | { kind: "rejected"; problem: Problem }
  /** The engine did not answer (crash, restart, time limit). The values are kept and the preview is asked again. */
  | { kind: "engine"; error: Error }
  /** The command itself cannot do this (a programming error of the caller). */
  | { kind: "invalid"; message: string };

export interface ExtrudeState {
  phase: "idle" | "pick" | "dialog";
  /** A new step or an existing one being edited. */
  mode: "create" | "edit";
  featureId: string | null;
  /** The step's name ("Extrusion1"), for the timeline's draft step and the status line. */
  name: string | null;
  bodyId: string | null;
  /** The sketch the editor works on (null before an area is picked). */
  sketchId: string | null;
  /** The area being extruded (null while the user has to pick one, and for a face input). */
  profile: ProfileRef | null;
  /** The planar body face being extruded (a face input); null for a sketch area. */
  face: BodyFaceRef | null;
  /** What the step does with its result, and the body it joins (join only; null while none is chosen). */
  operation: ExtrudeOperation;
  target: string | null;
  /** Where the input face lies (point on it, outward normal) as the engine last said, also for an existing step whose face the step itself consumed; null while unknown. */
  facePlane: FacePlane | null;
  /** Why the current values cannot become a step at all (a join without a body, a body later steps need): OK stays off, the dialog says why. */
  invalid: string | null;
  form: ExtrudeForm;
  /** The field text read as a length: the field is red and says why while it is not ok (once distanceTouched). */
  distance: QuantityParse;
  /**
   * The user has typed in the field, dragged the arrow or tried OK since the command started. A length that is not valid (0 typed or
   * dragged to, an empty or wrong text) only shows red and says why once this is true, so the field never scolds before it was used.
   */
  distanceTouched: boolean;
  /** A preview is being computed. */
  pending: boolean;
  /** OK was pressed and the answer has not come yet. */
  confirming: boolean;
  failure: CommandFailure | null;
  /** The area of the step is gone from its sketch (the sketch changed since): the user has to pick it again. */
  profileGone: boolean;
}

export interface CommittedStep {
  featureId: string;
  bodyId: string;
  mode: "create" | "edit";
}

export interface ExtrudeCommandOptions {
  /** The decimal comma of the language: the field's text is written with it. */
  decimalComma: boolean;
  /** The document settings now (read at every use): the unit the number in the field is in, and its decimals; absent: mm. */
  settings?: () => DocumentSettings | undefined;
  /** The extrusion was committed (one undo step). */
  onCommitted?: (step: CommittedStep) => void;
}

/** A new extrusion starts at 10 mm (owner, 2026-11-29, replaces the 0 mm start): it is previewed as soon as an input is chosen, and typing a number replaces it. */
const START_MM = 10;

function sameFailure(a: CommandFailure | null, b: CommandFailure | null): boolean {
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

const idle = (form: ExtrudeForm, distance: QuantityParse): ExtrudeState => ({
  phase: "idle",
  mode: "create",
  featureId: null,
  name: null,
  bodyId: null,
  sketchId: null,
  profile: null,
  face: null,
  operation: "newBody",
  target: null,
  invalid: null,
  facePlane: null,
  form,
  distance,
  distanceTouched: false,
  pending: false,
  confirming: false,
  failure: null,
  profileGone: false,
});

export class ExtrudeCommand {
  private state: ExtrudeState;
  private editor: ExtrudeEditor | null = null;
  private unsubscribe: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly model: ExtrudeModelApi;
  private options: ExtrudeCommandOptions;
  /** The failure of the last OK, kept until the user changes something. */
  private refused: CommandFailure | null = null;
  private refreshing = false;
  private again = false;
  /** The text the field was filled with from a value (the default, an existing step, the handle) and that value. */
  private baseline: DistanceBaseline | undefined;
  private readonly dialogs: DialogOwner | null;
  /** Gives the claimed model preview back; set while the command is not idle. */
  private releaseDialog: (() => void) | null = null;

  /** dialogs: where the command claims the model preview while it runs (absent: it claims nothing, for tests of the form alone). */
  constructor(model: ExtrudeModelApi, options: ExtrudeCommandOptions, dialogs?: DialogOwner) {
    this.model = model;
    this.options = options;
    this.dialogs = dialogs ?? null;
    const form = this.defaultForm();
    this.state = idle(form, this.distanceOf(form.text));
  }

  /** The typed text as a length in the document unit; text the program wrote itself keeps its exact value. */
  private distanceOf(text: string): QuantityParse {
    return checkDistance(text, this.options.settings?.(), this.baseline);
  }

  /** Replaces the options (the language changed, or the owner of the command has a new handler). */
  configure(options: ExtrudeCommandOptions): void {
    this.options = options;
  }

  getState = (): ExtrudeState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The command is running (it asks for an area, or its dialog is open). */
  get active(): boolean {
    return this.state.phase !== "idle";
  }

  // ------------------------------------------------------------------------------------------------ start and end

  /** Starts a new extrusion: with an area or a face chosen beforehand the dialog opens at once, otherwise the command asks for one. */
  begin(start: ExtrudeStart | ProfileRef | null): void {
    if (this.state.phase !== "idle") return;
    if (!this.claim()) return;
    this.refused = null;
    const form = this.defaultForm();
    this.set({ ...idle(form, this.distanceOf(form.text)), phase: "pick" });
    if (start === null) return;
    // A bare area (an older caller) is a start from an area.
    if (!("kind" in start)) this.pick(start);
    else if (start.kind === "profile") this.pick(start.profile);
    else this.pickFace(start.face);
  }

  /** Opens an existing extrusion for editing, with the values it has. */
  edit(featureId: string): void {
    if (this.state.phase !== "idle") return;
    if (!this.claim()) return;
    this.refused = null;
    let editor: ExtrudeEditor;
    try {
      editor = this.model.editExtrude(featureId);
    } catch (error) {
      this.unclaim();
      throw error;
    }
    const view = editor.getView();
    const form = formFromParams(view.params, this.options.decimalComma, this.options.settings?.());
    this.baseline = { text: form.text, mm: Math.abs(view.params.distance.value) };
    this.attach(editor);
    const region = view.params.region;
    this.set({
      ...idle(form, this.distanceOf(form.text)),
      phase: "dialog",
      mode: "edit",
      featureId: view.featureId,
      name: view.name,
      bodyId: view.bodyId,
      sketchId: view.sketch,
      profile: view.face || region === null ? null : { sketchId: view.sketch, regionId: region },
      face: view.face ?? null,
      operation: view.params.operation ?? "newBody",
      target: view.params.target ?? null,
      invalid: view.invalid ?? null,
      facePlane: view.facePlane ?? null,
    });
    this.refresh();
  }

  /** An area was picked: it starts the extrusion (asking phase) or replaces the area of the running one. */
  pick(ref: ProfileRef): void {
    const s = this.state;
    if (s.phase === "idle" || s.confirming) return;
    if (sameProfile(s.profile, ref)) return;
    this.refused = null;
    if (s.phase === "dialog" && this.editor && this.editor.getView().sketch === ref.sketchId) {
      this.editor.set({ region: ref.regionId });
      this.set({ profile: ref, profileGone: false, failure: null });
      this.refresh();
      return;
    }
    if (s.phase === "dialog" && s.mode === "edit") return; // an existing step keeps its sketch
    // A new editor for the area of another sketch (or the first one): the typed values go with it.
    this.detach(true);
    const distance = this.distanceOf(s.form.text);
    const mm = distance.ok ? distance.value : { value: START_MM, unit: "mm" as const };
    const editor = this.model.startExtrude({
      sketch: ref.sketchId,
      region: ref.regionId,
      extent: s.form.extent,
      distance: signedDistance(s.form, mm),
    });
    this.attach(editor);
    const view = editor.getView();
    this.set({
      phase: "dialog",
      mode: "create",
      featureId: view.featureId,
      name: view.name,
      bodyId: view.bodyId,
      sketchId: view.sketch,
      profile: ref,
      face: null,
      operation: view.params.operation ?? "newBody",
      target: view.params.target ?? null,
      invalid: view.invalid ?? null,
      facePlane: view.facePlane ?? null,
      profileGone: false,
      failure: null,
    });
    this.refresh();
  }

  /**
   * A planar face of a body was picked: it starts the extrusion (asking phase) or replaces the input of the running one. An existing
   * step that starts from a face takes the other face into the same editor (so OK is still one undo step and the step keeps its place
   * and its values); this is how a step whose face an earlier change took away is repaired. An existing step that starts from a sketch
   * area keeps its sketch. The operation of a new step starts as the rule says: a face of body B is joined to B.
   */
  pickFace(face: BodyFaceRef): void {
    const s = this.state;
    if (s.phase === "idle" || s.confirming) return;
    if (s.face && s.face.body === face.body && s.face.face === face.face) return;
    if (s.phase === "dialog" && s.mode === "edit") {
      if (!s.face || !this.editor) return;
      this.refused = null;
      this.editor.set({ face });
      // The refusal and the plane belong to the old face; the next preview answer brings the ones of the new face.
      this.set({ face, facePlane: null, failure: null });
      this.refresh();
      return;
    }
    this.refused = null;
    this.detach(true);
    const distance = this.distanceOf(s.form.text);
    const mm = distance.ok ? distance.value : { value: START_MM, unit: "mm" as const };
    const editor = this.model.startFaceExtrude({ face, extent: s.form.extent, distance: signedDistance(s.form, mm) });
    this.attach(editor);
    const view = editor.getView();
    this.set({
      phase: "dialog",
      mode: "create",
      featureId: view.featureId,
      name: view.name,
      bodyId: view.bodyId,
      sketchId: null,
      profile: null,
      face,
      operation: view.params.operation ?? "newBody",
      target: view.params.target ?? null,
      invalid: view.invalid ?? null,
      facePlane: view.facePlane ?? null,
      profileGone: false,
      failure: null,
    });
    this.refresh();
  }

  /** The choice "new body | join". Changing it never changes the input; the preview follows. */
  setOperation(operation: ExtrudeOperation): void {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || s.operation === operation) return;
    this.refused = null;
    this.editor?.set({ operation });
    this.refresh();
  }

  /** The body a join fuses into (only the bodies made before the step are offered, see document/extrude-input.ts). */
  setTarget(target: string): void {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming || s.target === target) return;
    this.refused = null;
    this.editor?.set({ target });
    this.refresh();
  }

  /** OK. Does nothing while the field or the area is not valid; otherwise commits one undo step or shows why not. */
  async confirm(): Promise<EditOutcome | null> {
    const s = this.state;
    const editor = this.editor;
    // An attempt with a length that is not valid (0 at the start) shows the field's message: nothing is committed.
    if (s.phase === "dialog" && !s.distance.ok && !s.distanceTouched) this.set({ distanceTouched: true });
    if (s.phase !== "dialog" || !editor || s.confirming || (s.profile === null && s.face === null) || s.invalid !== null || !s.distance.ok) return null;
    this.set({ confirming: true });
    const outcome = await editor.commit();
    if (this.editor !== editor) return outcome; // cancelled while waiting
    if (outcome.ok) {
      const view = editor.getView();
      const done: CommittedStep = { featureId: view.featureId, bodyId: view.bodyId, mode: this.state.mode };
      this.detach(false);
      this.set({ ...idle(this.state.form, this.distanceOf(this.state.form.text)) });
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
    this.set({ ...idle(this.state.form, this.distanceOf(this.state.form.text)) });
  }

  // ------------------------------------------------------------------------------------------------ the form

  /** The user typed in the distance field (every keystroke). A valid value is previewed, the last valid one stays shown otherwise. */
  setText(text: string): void {
    const s = this.state;
    if (s.phase === "idle" || s.confirming) return;
    this.refused = null;
    const form: ExtrudeForm = { ...s.form, text };
    this.set({ form, distance: this.distanceOf(text), distanceTouched: true });
    this.send(form);
    this.refresh();
  }

  setExtent(extent: ExtrudeExtent): void {
    const s = this.state;
    if (s.phase === "idle" || s.confirming || s.form.extent === extent) return;
    this.refused = null;
    const form: ExtrudeForm = { ...s.form, extent };
    this.set({ form });
    this.send(form);
    this.refresh();
  }

  /** The opposite direction (one side only). */
  flip(): void {
    const s = this.state;
    if (s.phase === "idle" || s.confirming || s.form.extent !== "oneSide") return;
    this.refused = null;
    const form: ExtrudeForm = { ...s.form, reversed: !s.form.reversed };
    this.set({ form });
    this.send(form);
    this.refresh();
  }

  /** The handle in the 3D view moved: signed distance along the sketch normal. */
  dragHandle(signed: number): void {
    const s = this.state;
    if (s.phase !== "dialog" || s.confirming) return;
    this.refused = null;
    const form = formFromHandle(s.form, signed, this.options.decimalComma, this.options.settings?.());
    this.baseline = { text: form.text, mm: Math.abs(signed) };
    this.set({ form, distance: this.distanceOf(form.text), distanceTouched: true });
    this.send(form);
    this.refresh();
  }

  /** The engine is ready again (after a restart): a preview that did not come is asked for once more. */
  engineReady(): void {
    const editor = this.editor;
    if (editor?.getView().error) {
      editor.set({});
      this.refresh();
    }
  }

  /** The window goes away (or the model is replaced): a running command is cancelled. The command can be used again afterwards. */
  dispose(): void {
    if (this.state.phase === "idle") return;
    this.cancel();
  }

  // ------------------------------------------------------------------------------------------------ internals

  private defaultForm(): ExtrudeForm {
    const text = distanceText(START_MM, this.options.decimalComma, this.options.settings?.());
    this.baseline = { text, mm: START_MM };
    return { text, reversed: false, extent: "oneSide" };
  }

  /** Sends the values to the editor: the extent when it changed, the distance only when the typed text is a valid length. */
  private send(form: ExtrudeForm): void {
    const editor = this.editor;
    if (!editor) return;
    const params: Partial<ExtrudeParams> = {};
    if (editor.getView().params.extent !== form.extent) params.extent = form.extent;
    const distance = this.distanceOf(form.text);
    if (distance.ok) params.distance = signedDistance(form, distance.value);
    if (Object.keys(params).length > 0) editor.set(params);
  }

  private attach(editor: ExtrudeEditor): void {
    this.editor = editor;
    this.unsubscribe = editor.subscribe(() => this.refresh());
  }

  private detach(cancelEditor: boolean): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    const editor = this.editor;
    this.editor = null;
    if (editor && cancelEditor) editor.cancel();
  }

  /**
   * Takes what the editor knows (pending, the step's outcome, an engine error, the areas) into the state. The editor reports
   * changes while this runs (it does when the area is dropped below), so a change that arrives meanwhile is taken in another pass.
   */
  private refresh(): void {
    if (this.refreshing) {
      this.again = true;
      return;
    }
    this.refreshing = true;
    try {
      do {
        this.again = false;
        this.refreshOnce();
      } while (this.again);
    } finally {
      this.refreshing = false;
    }
  }

  private refreshOnce(): void {
    const editor = this.editor;
    if (!editor) return;
    const view: ExtrudeView = editor.getView();
    const s = this.state;
    let profileGone = s.profileGone;
    let profile = s.profile;
    const dropArea = view.profiles !== null && profile !== null && !view.profiles.some((p) => p.key === profile?.regionId);
    if (dropArea) {
      // The area of this step is not in the sketch any more: ask again instead of guessing (the engine never guesses either).
      profile = null;
      profileGone = true;
    }
    let failure: CommandFailure | null = this.refused;
    if (!failure) {
      if (view.error) failure = { kind: "engine", error: view.error };
      // A refused preview is shown once the answer to the current values is in (not for the answer to an older value).
      else if (!view.pending && view.step?.state === "error" && view.step.problem && s.distance.ok && (profile !== null || s.face !== null) && !view.invalid) {
        failure = { kind: "preview", problem: view.step.problem };
      }
    }
    if (sameFailure(failure, s.failure)) failure = s.failure;
    const operation = view.params.operation ?? "newBody";
    const target = view.params.target ?? null;
    const invalid = view.invalid ?? null;
    const facePlane = view.facePlane ?? null;
    if (facePlane !== s.facePlane) this.set({ facePlane });
    if (s.pending !== view.pending || failure !== s.failure || profile !== s.profile || profileGone !== s.profileGone || operation !== s.operation || target !== s.target || invalid !== s.invalid) {
      this.set({ pending: view.pending, failure, profile, profileGone, operation, target, invalid });
    }
    if (dropArea) editor.set({ region: null });
  }

  private set(patch: Partial<ExtrudeState>): void {
    this.state = { ...this.state, ...patch };
    // Back to idle (OK, Cancel, dispose): the preview belongs to nobody again, before the listeners hear of it.
    if (this.state.phase === "idle") this.unclaim();
    for (const l of [...this.listeners]) l();
  }

  /** Claims the model preview for this run; false when the workspace refuses it (the input is ignored then). */
  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog("extrude");
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
