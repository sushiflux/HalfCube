// The command "Drücken/Ziehen" as a small state machine, independent of React and of the 3D view:
//
//   idle --begin(seed)--> pick    (nothing usable selected: the command waits for a click on a face or an area)
//   idle --begin(seed)--> dialog  (faces selected: an offset face step of these faces, 10 mm out of the material)
//   idle --begin(seed)--> idle    (a hand-off: the extrusion for selected areas, the fillet step of one selected fillet face)
//   pick --pick(target)--> dialog | idle (hand-off) | pick (a click on nothing the command works on)
//   dialog --confirm--> idle, ONE undo step        dialog / pick --cancel--> idle, nothing changed
//
// What a target is decides target.ts. The step this command writes is an ordinary offset face step with `tool: "pressPull"`: the dialog half is the
// offset face command itself (steps/offsetFace/command.ts, started with that tool), so the preview is exactly what OK produces, and the engine's
// checks before the kernel (a face through the body, a smooth neighbour that stays) answer for both commands alike. This class adds what only
// "Drücken/Ziehen" has: the wait for a click, the hand-offs, and the plane of the chosen faces for the drag arrow. While the command runs (also while
// it waits for its click) it holds the model preview, claimed from the command workspace under its own name, so scripted commands answer busy; the
// inner command runs without a claim of its own.
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { BodyFaceRef, DocumentSettings } from "../../document/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { requestFilletEdit, type FilletFaceTarget } from "../fillet/describe.ts";
import { OffsetFaceCommand, type FaceToggle, type OffsetFaceState } from "../offsetFace/command.ts";
import type { OffsetFaceHost } from "../offsetFace/start.ts";
import type { ChosenFace, FacePlane, PressPullSeed, PressPullTarget } from "./target.ts";

export type { CommandFailure, FaceToggle } from "../offsetFace/command.ts";

/** The dialog kind the command claims from the command workspace. */
export const PRESS_PULL_DIALOG = "pressPull";

/** The state of the dialog half (steps/offsetFace/command.ts) with the phase of this command and the drag arrow. */
export interface PressPullState extends Omit<OffsetFaceState, "phase"> {
  phase: "idle" | "pick" | "dialog";
  /** Where the drag arrow stands: the plane of the first chosen face that is flat, as it was when it was chosen (null: no arrow). */
  arrow: FacePlane | null;
}

/** What a start or a click did; the window says it in the status line or starts the extrusion. */
export type PressPullOutcome =
  /** The dialog is open (with these faces). */
  | { kind: "dialog" }
  /** The command waits for a click. */
  | { kind: "pick" }
  /** The extrusion is to start: with this area, or (null) from what is selected. The command itself is idle. */
  | { kind: "extrude"; area: Extract<EntityRef, { kind: "profile" }> | null }
  /** The fillet step that made the face was asked to open (steps/fillet/describe.ts). The command itself is idle. */
  | { kind: "fillet"; featureId: string; corner: boolean }
  /** The click was on a face of a preview body, which has no name yet; the command goes on waiting. */
  | { kind: "notNamed" }
  /** The click was on nothing the command works on; it goes on waiting. */
  | { kind: "ignored" }
  /** Another dialog, a sketch or a command holds the model: nothing started. */
  | { kind: "busy" };

export interface CommittedStep {
  featureId: string;
  bodyId: string | null;
}

export interface PressPullCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in the distance may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

const keyOf = (f: BodyFaceRef): string => `${f.body}\u0000${f.face}`;

export class PressPullCommand {
  /** The dialog half: the offset face command, which writes the step with the tool "pressPull". The panel of the window is bound to it. */
  readonly dialog: OffsetFaceCommand;
  private state: PressPullState;
  private readonly listeners = new Set<() => void>();
  private releaseDialog: (() => void) | null = null;
  /** True while the command waits for the click that chooses its target. */
  private picking = false;
  /** The planes of the chosen faces as they were when chosen (the arrow stands on the first flat one). */
  private planes = new Map<string, FacePlane>();
  private options: PressPullCommandOptions;
  private readonly dialogs: DialogOwner | undefined;

  constructor(host: OffsetFaceHost, options: PressPullCommandOptions, dialogs?: DialogOwner) {
    this.options = options;
    this.dialogs = dialogs;
    // No claim of its own: this command holds the model for the whole run, from the wait for a click to OK.
    this.dialog = new OffsetFaceCommand(host, this.dialogOptions());
    this.dialog.subscribe(() => this.fromDialog());
    this.state = this.compose();
  }

  private dialogOptions() {
    const { decimalComma, settings, scope } = this.options;
    return {
      decimalComma,
      settings,
      ...(scope ? { scope } : {}),
      onCommitted: (step: { featureId: string; bodyId: string | null }) => this.options.onCommitted?.({ featureId: step.featureId, bodyId: step.bodyId }),
    };
  }

  configure(options: PressPullCommandOptions): void {
    this.options = options;
    this.dialog.configure(this.dialogOptions());
  }

  getState = (): PressPullState => this.state;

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

  /** Starts the command from what was selected (target.ts seedOfSelection). */
  begin(seed: PressPullSeed): PressPullOutcome {
    if (this.state.phase !== "idle") return { kind: "busy" };
    switch (seed.kind) {
      case "extrude":
        return { kind: "extrude", area: null };
      case "fillet":
        return this.openFillet(seed.fillet, seed.corner);
      case "faces":
        if (!this.claim()) return { kind: "busy" };
        this.openDialog(seed.chosen);
        return { kind: "dialog" };
      case "pick":
        if (!this.claim()) return { kind: "busy" };
        this.picking = true;
        this.refresh();
        return { kind: "pick" };
    }
  }

  /** A click in the view while the command waits for its target (target.ts targetOfPick). In the dialog a face click is toggleFace. */
  pick(target: PressPullTarget): PressPullOutcome {
    if (this.state.phase !== "pick") return { kind: "ignored" };
    switch (target.kind) {
      case "area":
        // The extrusion takes over: this command lets go of the model first, so the extrusion can claim it.
        this.detach();
        return { kind: "extrude", area: target.area };
      case "fillet":
        this.detach();
        return this.openFillet(target.fillet, target.corner);
      case "face":
        this.openDialog([target.chosen]);
        return { kind: "dialog" };
      case "notNamed":
        return { kind: "notNamed" };
      case "none":
        return { kind: "ignored" };
    }
  }

  cancel(): void {
    if (this.state.phase === "idle") return;
    this.dialog.cancel();
    this.detach();
  }

  dispose(): void {
    this.cancel();
    this.dialog.dispose();
    this.listeners.clear();
  }

  /** After an engine restart a preview that did not come is asked for again. */
  engineReady(): void {
    this.dialog.engineReady();
  }

  // ------------------------------------------------------------------------------------------------ changes in the dialog

  setText(text: string): void {
    this.dialog.setText(text);
  }

  /** The drag arrow was moved: its signed distance becomes the field's text (rounded like a typed value; a 0 there is a 0 the field refuses). */
  dragHandle(signedMm: number): void {
    this.dialog.setDistance(signedMm);
  }

  /** A face of the view was clicked in the dialog: a chosen one leaves the choice, another of the same body joins it (also a fillet face: a smooth group moves together). */
  toggleFace(chosen: ChosenFace): FaceToggle | null {
    const result = this.dialog.toggleFace(chosen.face);
    if (result === "removed") this.planes.delete(keyOf(chosen.face));
    else if (result === "added" && chosen.plane) this.planes.set(keyOf(chosen.face), chosen.plane);
    this.refresh();
    return result;
  }

  setFaces(faces: readonly BodyFaceRef[]): void {
    for (const key of [...this.planes.keys()]) if (!faces.some((f) => keyOf(f) === key)) this.planes.delete(key);
    this.dialog.setFaces(faces);
    this.refresh();
  }

  async confirm(): Promise<void> {
    // The dialog half commits and goes idle; fromDialog() then lets go of the model.
    await this.dialog.confirm();
  }

  // ------------------------------------------------------------------------------------------------ internals

  /** Asks the fillet step that made the face to open (its module opens it when no command runs, so this command is idle by now). */
  private openFillet(fillet: FilletFaceTarget, corner: boolean): PressPullOutcome {
    requestFilletEdit({ featureId: fillet.featureId, set: fillet.set, edge: fillet.edge });
    return { kind: "fillet", featureId: fillet.featureId, corner };
  }

  /** A new offset face step with the tool "pressPull" for these faces, 10 mm out of the material (E106), previewed at once. */
  private openDialog(chosen: readonly ChosenFace[]): void {
    this.picking = false;
    this.planes = new Map(chosen.flatMap((c) => (c.plane ? [[keyOf(c.face), c.plane] as const] : [])));
    this.dialog.begin(
      chosen.map((c) => c.face),
      "pressPull",
    );
    this.refresh();
  }

  private arrowOf(faces: readonly BodyFaceRef[]): FacePlane | null {
    for (const f of faces) {
      const plane = this.planes.get(keyOf(f));
      if (plane) return plane;
    }
    return null;
  }

  private detach(): void {
    this.picking = false;
    this.planes = new Map();
    this.unclaim();
    this.refresh();
  }

  /** What the dialog half says; when it went idle on its own (after OK) this command lets go of the model too. */
  private fromDialog(): void {
    if (!this.picking && this.dialog.getState().phase === "idle" && this.releaseDialog) {
      this.picking = false;
      this.planes = new Map();
      this.unclaim();
    }
    this.refresh();
  }

  private compose(): PressPullState {
    const inner = this.dialog.getState();
    const phase = this.picking ? "pick" : inner.phase;
    return { ...inner, phase, arrow: phase === "dialog" ? this.arrowOf(inner.faces) : null };
  }

  private refresh(): void {
    this.state = this.compose();
    for (const l of [...this.listeners]) l();
  }

  private claim(): boolean {
    if (!this.dialogs) return true;
    this.releaseDialog ??= this.dialogs.claimDialog(PRESS_PULL_DIALOG);
    return this.releaseDialog !== null;
  }

  private unclaim(): void {
    const release = this.releaseDialog;
    this.releaseDialog = null;
    release?.();
  }
}
