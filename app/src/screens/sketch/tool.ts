// What every sketch tool is: a small state machine that reads pointer events and the sketch view and calls the sketch
// editor. Tools are plain TypeScript (no React, no DOM), so each one is unit-tested with a fake layer and a fake editor.
// The tool never solves anything: it hands points and values to the editor and shows what the editor answers.
import type { NameScope } from "../../document/expression-input.ts";
import type { UndoGroup } from "../../document/store.ts";
import type { DimensionKind, DocumentSettings, Quantity, Vec2 } from "../../document/types.ts";
import type { CurveCuts, CurveOp, CurveOpCuts, CurveOpOffsetApprox, OffsetSpline } from "../../engine/generated/protocol.ts";
import type { CurveOpsOutcome, EditOutcome, ModifyId, ModifyInputs, PointInput, SketchEditor, SketchView } from "../../model/index.ts";
import type { LargestFillet } from "../../model/fillet-math.ts";
import type { ModifyNote } from "../../model/sketch-modify.ts";
import type { Invalid, InvalidCode } from "../../model/sketch-shape.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { ToolbarGroupId } from "../main/toolbar-types.ts";
import type { CornerSnap, FractionSnap, LiveDimension, SketchHit, SketchPreview } from "../../viewport/sketch/types.ts";
import type { P } from "./geometry.ts";
import type { BodyPicker } from "./project/body-pick.ts";
import type { TypedFields } from "./typed-fields.ts";

/** The one tool the session builds in itself: selecting. Every other tool is a module of the registry (draw-registry.ts). */
export type BuiltinToolId = "select";

/**
 * The ids of the tools that come from the registry (draw-registry.ts): the drawing tools and the dimension tool. Empty here; each
 * module under draw/ adds its own id from its own file, so the list is never edited in one place.
 */
export interface DrawToolIds {}
export type DrawToolId = keyof DrawToolIds;

/**
 * The ids of the constraint tools (the toolbar group "constraints"), added the same way by each module under constraints/. The id of a
 * constraint tool is the kind of constraint it creates (document/types.ts ConstraintKind).
 */
export interface ConstraintToolIds {}
export type RegisteredConstraintToolId = keyof ConstraintToolIds;

/** Every id a module of the registry can have: a drawing, modifying or dimension tool, or a constraint tool. */
export type RegistryToolId = DrawToolId | RegisteredConstraintToolId;

export type ToolId = BuiltinToolId | RegistryToolId;

/** One pointer position, already looked at: the sketch coordinates and what lies under it. */
export interface Pointer {
  /** CSS px inside the viewport element. */
  x: number;
  y: number;
  /** Sketch coordinates in mm. */
  at: P;
  hit: SketchHit | null;
  /** The snap points of the curve near the pointer (25, 50, 75 %, quarter points), only asked for while a drawing tool is active. */
  fraction?: FractionSnap | null;
  /** The imagined sharp corner of a rounded corner near the pointer (only asked for with a drawing tool); at most one of it and `fraction.active` is active. */
  corner?: CornerSnap | null;
  shift: boolean;
  /** Ctrl is held: the snapping of a dragged dimension is off. Absent: not held. */
  ctrl?: boolean;
}

/** What the user was doing when the editor refused, for the message. */
export type EditAction =
  | { kind: Exclude<DrawToolId, "dimension"> | "constraint" | "delete" | "drag" }
  /** A constraint the user asked for: what it is and what it is on, so a refusal can name the constraint that already says the same. */
  | { kind: "constraint"; constraint: { kind: string; refs: readonly string[] } }
  | { kind: "dimension"; dimension: PendingDimension };

/** A dimension the editor did not take; the dialog offers it as a reference dimension. */
export interface PendingDimension {
  dimKind: DimensionKind;
  refs: string[];
  label: Vec2;
  /** The value that was refused (null: the measured one). */
  value: Quantity | null;
  /** The dimension is already in the sketch and only its new value was refused. */
  existingId?: string;
  /**
   * The user switched the existing reference dimension (existingId) to a driving one and the sketch refused it: it contradicts or repeats what
   * is there. The dialog then does not offer a reference dimension, the dimension is one already.
   */
  switchToDriving?: boolean;
}

export interface ToolContext {
  view(): SketchView;
  /**
   * The editor of the open sketch. The modifying tools change it with modify and ask the engine with curveOps through the helpers
   * modifyThrough and curveOpsThrough below.
   */
  editor: SketchEditor;
  /**
   * Runs one editor call. A refusal opens the message (for dimensions) unless silent is set and the editor refused
   * on the sketch itself; every other failure is always shown. Resolves with the editor's outcome.
   */
  run(action: EditAction, call: () => Promise<EditOutcome>, opts?: { silent?: boolean }): Promise<EditOutcome>;
  /** The tool is finished with its element (a rectangle, a circle): the select tool takes over. */
  done(): void;
  selection(): readonly string[];
  setSelection(ids: readonly string[]): void;
  /** Opens the value box of a dimension that was just placed or is edited (the session shows it). */
  editDimension(edit: DimensionEdit): void;
  /** The state the tool shows changed by itself (an answer of the engine arrived): the session draws the preview and the fields again. */
  refresh?(): void;
  /**
   * Tells the user something short and calm in the hint bar (replaces the prompt until the next click or key): one of the fixed notices, or several
   * lines at once (NoticeLines: the notes a modification handed back, with its fixed notices). Call it AFTER ctx.done(), which clears the notice.
   */
  notify(notice: Notice): void;
  pxPerMm(): number;
  /** The document settings (the unit a typed length means); absent where a tool runs without a document, then mm. */
  settings?(): DocumentSettings | undefined;
  /** The names of the document a typed formula may use (parameters, dimensions); absent: typed values are plain numbers. */
  scope?(): NameScope | undefined;
  /** The bodies of the 3D view under the pointer, for the projection tools (project/); absent where there is no 3D view. */
  bodies?: BodyPicker;
}

/** A dimension whose value the user is about to type. */
export interface DimensionEdit {
  /** In the sketch already (then typing previews it), or null while it was not applied yet. */
  id: string | null;
  dimKind: DimensionKind;
  refs: string[];
  label: Vec2;
  /** The value shown first (measured), in mm or deg. */
  initial: number;
  /**
   * The undo group the placing opened (placing, typing and Enter are ONE undo step). The session owns it from
   * here on and closes it when the box ends, however it ends (Enter, Esc, another click, undo).
   */
  group?: UndoGroup;
}

/**
 * The prompts of the draw modules ("lineStart" ...), added by each module from its own file like DrawToolIds. Every one needs its
 * text in the language files under sketch.prompt.
 */
export interface DrawPromptIds {}

/** The text the status line shows for the tool's next step (i18n key below sketch.prompt). */
export type PromptId =
  | "select"
  | "horizontal"
  | "vertical"
  | "parallel"
  | "perpendicular"
  | "typing"
  /** Tab chose a value field; the next character, also a letter, goes into it. */
  | "fieldPicked"
  | "dimensionValue"
  | "dragBlocked"
  | "dragLabel"
  | keyof DrawPromptIds;

/** One value of the shape being drawn (a length, an angle, a diameter) and where its field belongs. */
export interface LiveField {
  /** The id of the typed field it belongs to. */
  id: string;
  /** The value now, in mm or degrees, as the rubber band shows it. */
  value: number;
  /** What the value measures, as the graphics of a dimension (extension lines, dimension line with arrowheads, arc). */
  dim: LiveDimension;
  /** The point (sketch coordinates) the label of the "Etikett" look is attached to. */
  at: P;
  /** A direction in the sketch plane that points away from the geometry: that label sits beyond `at` that way. */
  away: P;
  /** `away` may be turned by 180 degrees (it is only the normal of a line): the overlay takes the upper or right side. */
  either?: boolean;
}

/** Where the centre of the square pointer belongs, in sketch coordinates (mm). */
export interface CursorSpot {
  at: P;
  /** The point is a snap target (origin, point, curve, a direction): the centre sits exactly on it and not on the pointer. */
  snapped: boolean;
}

export interface Ghost {
  /** Sketch coordinates where the label would sit. */
  at: P;
  dimKind: DimensionKind;
  /** The measured value (mm or deg), for display only. */
  value: number;
  /** What it would measure, in the order the dimension would store them, and for an angle the rays. */
  refs: string[];
  reverse?: boolean[];
}

/**
 * A short message the session shows in place of the prompt until the next click or key (id below sketch.notice). A tool that sets one after
 * a step it made (ctx.notify) calls it AFTER ctx.done(): done() goes back to selecting, which clears the notice.
 */
export type NoticeId =
  | "alreadyFixed"
  | "noDistance"
  | "fixedReference"
  | "fixedConstraint"
  | "noTangentCurve"
  | "tangentCurveTaken"
  /** A modification made a fixed approximation that is not linked to its source (the offset of an ellipse, a spline or a conic). */
  | "approxNotLinked"
  /** The shape of another part was taken over as a copy, or a whole body of it was asked for, which is not possible (project/projection-tool.ts). */
  | "foreignCopied"
  | "foreignNoBody"
  /** A letter was typed over a value field that waits: a formula begins with "=". */
  | "formulaKey"
  | keyof ConstraintNoticeIds;

/**
 * The notices of the constraint tools (why a pick does not fit, what a toggling tool did), added from constraint-tool.ts like DrawPromptIds. Every
 * one needs its text in the language files under sketch.notice.
 */
export interface ConstraintNoticeIds {}

/** What "set constraints automatically" did: how many constraints it made (its words are sketch.notice.autoSetOne, autoSetMany or autoNone). */
export interface AutoNote {
  readonly kind: "autoSet";
  readonly count: number;
}

/** One line of a notice that has several: a fixed notice, or a note that carries numbers or names (what a modification took away, what the automatic constraints made). */
export type NoticeLine = NoticeId | ModifyNote | AutoNote;

/** A notice of several lines, each on a line of its own in the hint bar and none cut (what a modification took away, an open offset contour ...). */
export interface NoticeLines {
  readonly id: "lines";
  readonly lines: readonly NoticeLine[];
}

export type Notice = NoticeId | NoticeLines;

/**
 * Tells the user what a modification that was made wants them to know (ctx.notify): its notes (EditOutcome.notes) and, first, the fixed notices the
 * tool adds itself. Nothing is said when there is nothing to say; a single fixed notice stays a plain NoticeId. Only for an outcome that was made.
 * Call it AFTER ctx.done(), which clears the notice.
 */
export function notifyOutcome(ctx: Pick<ToolContext, "notify">, outcome: EditOutcome, fixed: readonly NoticeId[] = []): void {
  const notes = outcome.ok ? (outcome.notes ?? []) : [];
  if (notes.length === 0) {
    if (fixed.length === 1) ctx.notify(fixed[0]!);
    else if (fixed.length > 1) ctx.notify({ id: "lines", lines: [...fixed] });
    return;
  }
  ctx.notify({ id: "lines", lines: [...fixed, ...notes] });
}

/**
 * Why the value of a typed field cannot be used although its text reads fine (the offset does not fit, the radius is too large): a refusal code of
 * sketch.reject.invalidCode.* with the numbers its text names. The field shows it at once, in red with the text, while the value is typed.
 */
export interface FieldNote {
  code: InvalidCode;
  params?: Readonly<Record<string, string | number>>;
}

/** The note of a refusal a tool worked out for a value (it throws Invalid with a code); null for a refusal without a code (no text of the language). */
export function fieldNoteOf(e: Invalid): FieldNote | null {
  return e.code === undefined ? null : { code: e.code, ...(e.params ? { params: e.params } : {}) };
}

/** The switches a tool offers while it is active (a checkbox each in the box under the sketch palette): the switch "copy" of the move tool, "chain" of the offset, "wholeBody" of the projection tools. */
export type ToolOptionId = "copy" | "chain" | "wholeBody";

export interface ToolOption {
  id: ToolOptionId;
  checked: boolean;
  set(on: boolean): void;
}

/** The largest value of a tool's number for what is chosen (Tool.limit). */
export interface ToolLimit {
  /** The typed field the slider and "max." write into. */
  readonly field: string;
  readonly largest: LargestFillet;
  /** The value the field has now (mm), typed or its start value. */
  readonly value: number;
  /** How many corners are chosen: the limiting one is named only when there are several. */
  readonly corners: number;
  /** The place that sets the limit is lit up in the view now (the pointer is on its name). */
  readonly hot: boolean;
}

export interface Tool {
  readonly id: ToolId;
  /** Typed values (length, angle ...) or null for tools that have none. */
  readonly typed: TypedFields | null;
  /** The tool has begun something (first point set, first thing picked): Esc ends that first. */
  inProgress(): boolean;
  prompt(): PromptId;
  /**
   * Whether the tool would take this hit as its next pick (the constraint tools): the view lights up under the pointer only what it takes, so a
   * thing that does not fit stays quiet. Absent: every hit is shown.
   */
  canTake?(hit: SketchHit): boolean;
  /**
   * The tool acts on the place of a curve that is clicked, not on the curve (trim, extend, break). A click that had to wait for the edit before it
   * is then looked up again: the piece it was on may be gone while the curve is still there, and the click must not hit another piece of it.
   */
  readonly picksPlaces?: boolean;
  /** Rubber band and hints the layer draws. */
  preview(): SketchPreview | null;
  /** Ids the layer shows as selected while the tool collects its references. */
  highlight(): string[];
  /** Dimension tool: the label that follows the pointer. */
  ghost(): Ghost | null;
  /**
   * The values of the shape being drawn, in the order of the typed fields, each with the place it belongs to. Empty while
   * nothing is in progress. The fields are shown from the first point on and follow the pointer.
   */
  liveFields(): LiveField[];
  /**
   * The one switch for the square pointer: a tool that draws by pointing returns where its centre belongs (null before
   * the first pointer move); every other tool returns null and the system pointer stays.
   */
  cursorAt(): CursorSpot | null;
  /**
   * The tool's own check of a value that reads correctly (a value that fits the text but not the geometry). Asked for every shown field at
   * every state of the view, so the message follows each keystroke and the pointer. A note makes the field red with aria-invalid and the text of its
   * code; while one is shown Enter (and a click that stands for Enter) does nothing and the tool is not asked to commit. A field whose text does not
   * read as a value shows that error instead. Absent or null: nothing to say. The preview is the tool's own and stays wherever it can be worked out.
   */
  fieldNote?(id: string): FieldNote | null;
  /** The switches of the tool: shown as checkboxes in the options card under the hint line while the tool is active. Absent: none. */
  options?(): readonly ToolOption[];
  /**
   * How far the tool's number can go for what is chosen (the fillet's radius): shown as a slider and "max. 17,07 mm" in a card under the hint
   * line. Null while nothing is chosen. Absent: the tool has none.
   */
  limit?(): ToolLimit | null;
  /** The pointer is on the words that name the limiting place ("Ecke 2 begrenzt"): the tool lights that place up while it is (see `highlight`). */
  hoverLimit?(on: boolean): void;
  /** Typed values changed: the rubber band follows. */
  typedChanged(): void;
  hover(pointer: Pointer): void;
  down(pointer: Pointer): Promise<void>;
  up(pointer: Pointer): Promise<void>;
  /** Back to the start of the tool (undo, redo, the end of the tool). */
  reset(): void;
  /**
   * Esc and the right mouse button while the tool is in progress: takes back what is not confirmed yet but keeps what the tool was given (the set
   * of the move and scale tools, which came from the selection). Absent: reset does it. Never leaves the tool and never clears the selection.
   */
  cancelStep?(): void;
  /**
   * Whether Esc and the right button have something to take back. Absent: inProgress() says. A tool whose chosen set counts as in progress (it
   * shows live fields for it) but is final, answers false until a step after the set is open, so cancelOpen changes nothing and returns false.
   */
  hasOpenStep?(): boolean;
  /**
   * The session calls it once, right after the tool became the active one: a tool that is a command more than a mode (the automatic constraints)
   * does its work here and ends itself with ctx.done(). Absent: nothing happens until the user clicks.
   */
  launch?(): Promise<void>;
  /** Enter while values are typed. */
  commitTyped(): Promise<void>;
  /**
   * Enter while no field is open: ends a shape that has no fixed number of points (a spline) and makes it. A tool with a fixed number of
   * clicks has none. The session calls it only while the tool is in progress, and publishes the state when it is done.
   */
  finish?(): Promise<void>;
}

export abstract class BaseTool implements Tool {
  abstract readonly id: ToolId;
  readonly typed: TypedFields | null = null;
  protected readonly ctx: ToolContext;
  constructor(ctx: ToolContext) {
    this.ctx = ctx;
  }
  abstract inProgress(): boolean;
  abstract prompt(): PromptId;
  preview(): SketchPreview | null {
    return null;
  }
  highlight(): string[] {
    return [];
  }
  ghost(): Ghost | null {
    return null;
  }
  liveFields(): LiveField[] {
    return [];
  }
  cursorAt(): CursorSpot | null {
    return null;
  }
  fieldNote(_id: string): FieldNote | null {
    return null;
  }
  options(): readonly ToolOption[] {
    return [];
  }
  typedChanged(): void {
    /* tools without typed values */
  }
  hover(_pointer: Pointer): void {
    /* tools that only react to clicks */
  }
  down(_pointer: Pointer): Promise<void> {
    return Promise.resolve();
  }
  up(_pointer: Pointer): Promise<void> {
    return Promise.resolve();
  }
  abstract reset(): void;
  commitTyped(): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * What a module under draw/, modify/ or constraints/ default-exports to be a tool of the sketch toolbar: its id, icon and factory (its key is the key
 * map's, keys/presets.ts). The
 * registry (draw-registry.ts) finds it; nothing else has to be edited. A constraint tool says the group "constraints" and `draws: false`.
 */
export interface DrawToolModule<K extends RegistryToolId = RegistryToolId> {
  readonly id: K;
  /** The toolbar icon; for a tool that draws also the symbol next to the pointer. */
  readonly glyph: GlyphName;
  /**
   * The tool draws geometry: it gets the square pointer with its symbol, snaps to the automatic snap points of curves, and shows a
   * projected arc as a target. A tool that only measures or selects says false.
   */
  readonly draws: boolean;
  /** Where the tool comes in the toolbar and menus: the lower number first (ties by id). */
  readonly order: number;
  /**
   * Where the tool stands in the sketch tab: its group, and whether it is one of the group's most used tools (a button of its own; the others are
   * entries of the menu under the group's name). Its rank in the group is `order`. family: the family the tool belongs to in the group's menu
   * ("line", "rectangle", "circle", "arc", "slot" ...): the menu separates the families, so the tools of one family stand together (keep their
   * `order` numbers in one run, e.g. 20 to 29 for the rectangles). Absent: no family; neighbours without a family are not separated.
   */
  readonly toolbar: { readonly group: ToolbarGroupId; readonly button?: boolean; readonly family?: string };
  /**
   * Whether the repeat key (Space) starts the tool again once it was the last one the user started in the sketch. Every module says it, so
   * none is repeatable by accident: the drawing tools and the dimension tool are.
   */
  readonly repeatable: boolean;
  create(ctx: ToolContext): Tool;
}

/**
 * SketchEditor.modify for a tool: one modification as one undo step (model/sketch-modify.ts). Run it through `ctx.run(action, () => modifyThrough(...))`
 * like every other edit, so a refusal opens the message.
 */
export function modifyThrough<K extends ModifyId>(ctx: ToolContext, id: K, input: ModifyInputs[K]): Promise<EditOutcome> {
  return ctx.editor.modify(id, input);
}

/**
 * SketchEditor.curveOps for a tool: what the engine says about the sketch as it is now (the cuts of the curves, the approximation of an offset).
 * Asked while the pointer moves or before the click, never inside the edit: the tool hands the answer to modify as part of its input.
 */
export function curveOpsThrough(ctx: ToolContext, op: CurveOpCuts): Promise<CurveOpsOutcome<CurveCuts[]>>;
export function curveOpsThrough(ctx: ToolContext, op: CurveOpOffsetApprox): Promise<CurveOpsOutcome<OffsetSpline>>;
export function curveOpsThrough(ctx: ToolContext, op: CurveOp): Promise<CurveOpsOutcome<CurveCuts[] | OffsetSpline>> {
  const { editor } = ctx;
  // The overloads of the editor cannot take the union of both, so it is called through the one signature the implementation has.
  return (editor.curveOps as (op: CurveOp) => Promise<CurveOpsOutcome<CurveCuts[] | OffsetSpline>>).call(editor, op);
}

export type { PointInput };
