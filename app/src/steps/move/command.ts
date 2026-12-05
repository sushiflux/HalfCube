// The dialog command of the move step: the state machine of command-base.ts with what a move adds to it, the four kinds of motion and the texts of the
// number fields. Independent of React and of the 3D view.
//
// The texts of the number fields live here (form.ts); every change reads them again, and when the fields of the chosen kind read, the numbers go to the
// editor, which previews them through the engine. A field never scolds before it was used (`touched`).
//
// THE SEAM FOR THE HANDLES IN THE VIEW: the arrows and rings of the view do not own any values. While a drag runs or when it ends they
// call setTranslation, setRotation or setFree with numbers (mm, degrees, a 3 x 4 matrix); the command writes them into the same fields the user types
// in, switches the kind of motion, and previews. So the dialog's fields and the handles always show the same motion, and OK commits exactly what the
// preview showed. What the handles read: getState() (objects, kind, the numbers as texts and as the editor's draft through `draft`).
import type { DialogOwner } from "../../commands/workspace.ts";
import type { NameScope } from "../../document/expression-input.ts";
import type { DocumentSettings, GeomRef, MoveFeature } from "../../document/types.ts";
import { MotionCommandBase, type CommittedStep, type MotionBaseState } from "./command-base.ts";
import { defaultDraft, IDENTITY_MATRIX, type MoveDraft } from "./draft.ts";
import type { MotionEditor } from "./editor.ts";
import { moveStep } from "./feature.ts";
import { defaultForm, formOfTransform, readAngle, readVector, withNumbers, type FieldError, type MoveField, type MoveForm } from "./form.ts";
import type { PickTarget } from "./pick.ts";
import type { MoveKind } from "./spec.ts";
import { editMove, startMove, type MotionHost } from "./start.ts";

export type { CommandFailure, CommittedStep } from "./command-base.ts";

export interface MoveState extends MotionBaseState {
  kind: MoveKind;
  /** What the four number fields show. */
  form: MoveForm;
  axis: GeomRef | null;
  from: GeomRef | null;
  to: GeomRef | null;
  /** A free motion: the matrix (3 rows of 4); the identity until one was made. */
  matrix: readonly number[];
  /** The field the user aimed the next click at (its button); null: the first thing still missing. */
  active: PickTarget | null;
  /** The fields that do not read, once the user has typed or tried OK (a field never scolds before it was used). */
  errors: readonly FieldError[];
  touched: boolean;
}

export interface MoveCommandOptions {
  decimalComma: boolean;
  settings: () => DocumentSettings;
  /** The names a formula in a field may use (the document's, this step's own slot as the one being edited). */
  scope?: (featureId: string | null, field: MoveField) => NameScope | undefined;
  onCommitted?: (step: CommittedStep) => void;
}

/** What captureHandleForm keeps of the dialog. */
export interface HandleFormSnapshot {
  kind: MoveKind;
  form: MoveForm;
  matrix: readonly number[];
  active: PickTarget | null;
  errors: readonly FieldError[];
  touched: boolean;
}

/** The numbers a handle writes: a vector in mm and an angle in degrees; absent entries stay as they are. */
export interface HandleNumbers {
  x?: number;
  y?: number;
  z?: number;
  angle?: number;
}

export class MoveCommand extends MotionCommandBase<MoveState, MoveDraft, MoveFeature> {
  private readonly host: MotionHost;
  private options: MoveCommandOptions;

  constructor(host: MotionHost, options: MoveCommandOptions, dialogs?: DialogOwner) {
    super(dialogs, "move");
    this.host = host;
    this.options = options;
    this.state = this.idle();
  }

  protected override idle(): MoveState {
    return {
      phase: "idle",
      mode: "create",
      featureId: null,
      name: null,
      objects: [],
      copy: false,
      kind: "translate",
      form: { texts: { x: "", y: "", z: "", angle: "" }, written: {} },
      axis: null,
      from: null,
      to: null,
      matrix: IDENTITY_MATRIX,
      active: null,
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
  }

  configure(options: MoveCommandOptions): void {
    this.options = options;
  }

  // ------------------------------------------------------------------------------------------------ start

  /** Starts a new step; with bodies selected beforehand the dialog opens with them chosen. */
  begin(seed: { objects?: readonly string[]; copy?: boolean } = {}): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    this.attachDraft(startMove(this.host, defaultDraft(seed.objects ?? [], seed.copy ?? false)), defaultForm(this.fmt()), "create");
  }

  edit(featureId: string): void {
    if (this.state.phase !== "idle" || !this.claim()) return;
    try {
      const feature = moveStep(this.host.store.getSnapshot(), featureId);
      if (!feature) throw new Error(`The document has no move step "${featureId}".`);
      this.attachDraft(editMove(this.host, featureId), formOfTransform(feature.transform, this.fmt()), "edit");
    } catch (error) {
      this.unclaim();
      throw error;
    }
  }

  // ------------------------------------------------------------------------------------------------ changes

  setKind(kind: MoveKind): void {
    if (!this.open() || kind === this.state.kind) return;
    this.change({ kind, active: null, errors: [] });
  }

  setText(key: MoveField, text: string): void {
    if (!this.open()) return;
    this.change({ form: { ...this.state.form, texts: { ...this.state.form.texts, [key]: text } }, touched: true });
  }

  setAxis(axis: GeomRef | null): void {
    if (!this.open()) return;
    this.change({ axis, active: null });
  }

  setFrom(from: GeomRef | null): void {
    if (!this.open()) return;
    this.change({ from, active: null });
  }

  setTo(to: GeomRef | null): void {
    if (!this.open()) return;
    this.change({ to, active: null });
  }

  /** The user aimed the next click at a field (its button); null gives the choice back to "the first thing still missing". */
  activate(target: PickTarget | null): void {
    if (!this.open()) return;
    this.set({ active: target });
  }

  // ------------------------------------------------------------------------------------------------ the seam for the handles in the view

  /**
   * What the handles read: the motion the dialog stands for right now, as numbers (the editor's draft, not the texts: a field that does not read keeps the
   * last value that did). Null without a dialog. The handles show a translation and a free motion; the other kinds are made by references.
   */
  handleMotion(): { kind: MoveKind; vector: readonly [number, number, number]; matrix: readonly number[] } | null {
    const d = this.editor?.getView().draft;
    if (!d) return null;
    return { kind: d.kind, vector: [d.vector.x.value, d.vector.y.value, d.vector.z.value], matrix: d.matrix };
  }

  /**
   * Everything a drag of the handles can change, to give back when the drag is cancelled: the kind, the fields with the texts and formulas the user or the
   * step had in them, the matrix, and the state of the field marks. Null without a dialog.
   */
  captureHandleForm(): HandleFormSnapshot | null {
    if (!this.open()) return null;
    const { kind, form, matrix, active, errors, touched } = this.state;
    return { kind, form, matrix, active, errors, touched };
  }

  /** Puts a captured state back (the same dialog, the preview follows); a snapshot of nothing, or a closed dialog, changes nothing. */
  restoreHandleForm(snapshot: unknown): void {
    if (!this.open() || snapshot === null || typeof snapshot !== "object") return;
    this.change({ ...(snapshot as HandleFormSnapshot) });
  }

  /**
   * The handles moved the bodies along the axes: the kind becomes "translate" and the fields of the directions given show these lengths (mm). A direction
   * that is left out keeps its text, a formula included.
   */
  setTranslation(v: { x?: number; y?: number; z?: number }): void {
    if (!this.open()) return;
    this.change({ kind: "translate", form: withNumbers(this.state.form, v, this.fmt()), active: null, touched: true });
  }

  /** The handles turned the bodies about an axis (null: the one chosen so far stays): the kind becomes "rotate", the field shows the angle (degrees). */
  setRotation(axis: GeomRef | null, angleDeg: number): void {
    if (!this.open()) return;
    this.change({ kind: "rotate", ...(axis ? { axis } : {}), form: withNumbers(this.state.form, { angle: angleDeg }, this.fmt()), active: null, touched: true });
  }

  /** The handles made a motion that is both (a drag and a turn): the kind becomes "free"; the matrix is a rigid motion in rows, translation in mm. */
  setFree(matrix: readonly number[]): void {
    if (!this.open()) return;
    this.change({ kind: "free", matrix: [...matrix], active: null, errors: [] });
  }

  // ------------------------------------------------------------------------------------------------ internals

  protected override committed(step: CommittedStep): void {
    this.options.onCommitted?.(step);
  }

  protected override onConfirmAttempt(): void {
    this.set({ touched: true });
  }

  protected override ready(): boolean {
    const s = this.state;
    if (s.errors.length > 0 || s.objects.length === 0) return false;
    if (s.kind === "rotate") return s.axis !== null;
    if (s.kind === "pointToPoint") return s.from !== null && s.to !== null;
    return true;
  }

  private fmt() {
    return { settings: this.options.settings(), decimalComma: this.options.decimalComma };
  }

  private attachDraft(editor: MotionEditor<MoveDraft, MoveFeature>, form: MoveForm, mode: "create" | "edit"): void {
    const view = editor.getView();
    const d = view.draft;
    this.attach(editor, {
      ...this.idle(),
      phase: "dialog",
      mode,
      featureId: view.featureId,
      name: view.name,
      objects: d.objects,
      copy: d.copy,
      kind: d.kind,
      form,
      axis: d.axis,
      from: d.from,
      to: d.to,
      matrix: d.matrix,
    });
  }

  /** Reads the texts again; when the fields of the chosen kind read, the numbers go to the editor (which previews), otherwise the preview pauses. */
  protected override apply(): void {
    const s = this.state;
    if (!this.editor || s.phase === "idle") return;
    const read = { ...this.fmt(), ...(this.options.scope ? { scope: (field: MoveField) => this.options.scope?.(s.featureId, field) } : {}) };
    const draft = this.editor.getView().draft;
    let { vector, angle } = draft;
    if (s.kind === "translate") {
      const r = readVector(s.form, read);
      if (!r.ok) {
        this.set({ errors: r.errors });
        this.editor.pause();
        return;
      }
      vector = r.vector;
    } else if (s.kind === "rotate") {
      const r = readAngle(s.form, read);
      if (!r.ok) {
        this.set({ errors: r.errors });
        this.editor.pause();
        return;
      }
      angle = r.angle;
    }
    this.set({ errors: [] });
    this.editor.set({ objects: s.objects, copy: s.copy, kind: s.kind, vector, angle, axis: s.axis, from: s.from, to: s.to, matrix: s.matrix });
  }
}

