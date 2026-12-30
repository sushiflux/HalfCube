// The sketch session: everything about one open sketch that is not drawing. It owns the active tool, the selection, the
// typed values and the dimension value box, turns pointer and key events into tool calls, hands the layer what to draw and
// reports refused edits. Plain TypeScript with the editor and the layer injected, so the whole flow runs in unit tests.
import { angleNumberText, isPlainValueText, lengthNumberText, parseValueInput, type NameScope, type QuantityKind, type QuantityParse } from "../../document/index.ts";
import { curveElements } from "../../document/sketch-elements.ts";
import { isProjectedId, type DimensionKind, type DocumentSettings, type Quantity } from "../../document/types.ts";
import { isUserCancelled } from "../../engine/errors.ts";
import type { EditOutcome, SketchEditor, SketchView } from "../../model/index.ts";
import type { LiveDimension, LiveDimensionItem, SketchHit, SketchLayer, SketchLayerOptions, SketchPreview } from "../../viewport/sketch/types.ts";
import type { ValueNames } from "../../ui/value-field-model.ts";
import { applyConstraint, constraintMadeFromSelection, constraintSpecs } from "./constraint-tool.ts";
import { switchableDimension } from "./dimension-mode.ts";
import { formatNumber, type P } from "./geometry.ts";
import { createTool, hoverHit, isConstraintTool, isSketchKey, sketchToolOfKey, snapsToFractions } from "./tools.ts";
import type { BodyPicker } from "./project/body-pick.ts";
import { deleteSelection, removeProjectedSelection } from "./project/remove.ts";
import { unlinkSelection } from "./project/unlink.ts";
import { lockedReason } from "../../platform-limits.ts";
import { splineCloseChoice } from "../../model/sketch-modify/spline-close.ts";
import { notifyOutcome } from "./tool.ts";
import type { DimensionEdit, EditAction, FieldNote, Ghost, Notice, PendingDimension, Pointer, PromptId, Tool, ToolContext, ToolId, ToolLimit, ToolOptionId } from "./tool.ts";
import { FORMULA_KEY, startsFormula, startsTyping, type FieldFailure, type FieldKind } from "./typed-fields.ts";

/** A refused edit, handed to whoever shows the message. */
export interface Rejection {
  action: EditAction;
  outcome: Exclude<EditOutcome, { ok: true }>;
  /** The sketch as shown when the edit was refused (for naming the elements involved). */
  view: SketchView;
}

/** "reference": the user chose "Als Referenzmaß anlegen" (only offered for dimensions). */
export type RejectChoice = "reference" | "cancel";

export interface SessionDeps {
  editor: SketchEditor;
  layer: SketchLayer;
  options: SketchLayerOptions;
  reject: (rejection: Rejection) => Promise<RejectChoice>;
  /** German decimal comma in the value boxes. */
  decimalComma: boolean;
  /** The document settings now (read at every use, so a changed unit applies at once); absent: mm. */
  settings?: () => DocumentSettings;
  /**
   * The names of the document a formula typed into a value may use (parameters and dimensions). editing: the dimension being edited, so a
   * name that would make it depend on itself is refused. Absent: values are plain numbers.
   */
  scope?: (editing?: string) => NameScope | undefined;
  /**
   * The user chose a tool (a click on its button, its key, or the repeat key; also "select", which every tool ends in): the window remembers
   * the last tool of the sketch for the repeat key. Not called for the tool the session starts with.
   */
  onTool?: (id: ToolId) => void;
  /** A tool was asked for (by its key) that this build does not have: the reason, for the status line. */
  onLocked?: (reason: string) => void;
  /** The bodies of the 3D view for the projection tools (project/body-pick.ts); absent: they cannot pick. */
  bodies?: BodyPicker;
  /** The tools this sketch has; absent: all. Another one is never started. */
  offers?: (id: ToolId) => boolean;
  /** A tool was asked for (by its key) that this sketch does not have. */
  onNotOffered?: () => void;
  /** False: values are numbers only, so nothing is said about how a formula begins and a letter never begins one. */
  formulas?: boolean;
}

export interface TypedFieldState {
  id: string;
  /** A length, an angle or a count (a whole number: no unit, no conversion). */
  kind: FieldKind;
  /** What the user typed into the field (empty while the field follows the pointer). */
  text: string;
  /** The user typed into this field: it keeps its value and no longer follows the pointer. */
  locked: boolean;
  /** The value of the shape now, in mm or degrees (what an untouched field shows). */
  live: number;
  /** The field holds another text than the one it was filled with (editing a pattern): it is marked. */
  changed: boolean;
  /** What the value measures, drawn as a dimension (see LiveField). */
  dim: LiveDimension;
  /** Where the field of the "Etikett" look belongs (see LiveField). */
  at: P;
  away: P;
  either: boolean;
  /** Set only when the text does not read as a value. */
  error: FieldFailure | null;
  /** Set only when the text reads as a value the tool cannot use (Tool.fieldNote); never together with `error`. */
  note: FieldNote | null;
}

export interface DimEditState {
  id: string | null;
  dimKind: DimensionKind;
  text: string;
  unit: "mm" | "deg";
  quantity: QuantityKind;
  error: Extract<QuantityParse, { ok: false }> | null;
  /** Sketch coordinates of the label the box belongs to. */
  at: P;
}

/** The square pointer over the bare sketch view while a tool that draws is active: where its centre belongs. */
export interface CursorState {
  /** Sketch coordinates, mm. */
  at: P;
  snapped: boolean;
}

export interface SessionState {
  tool: ToolId;
  prompt: PromptId;
  /** What the tool asks for, also while a value is being typed (the hint line keeps room for it). */
  waiting: PromptId;
  selection: readonly string[];
  /** The tool has begun something; also true while a drag runs. */
  inProgress: boolean;
  /**
   * The value fields of the shape being drawn: there from the first point on (they follow the pointer), null while no
   * draw tool has begun a shape. `typing` is true once a character was typed; `active` is the field the next one goes to.
   */
  typed: { fields: TypedFieldState[]; active: string; typing: boolean } | null;
  dimEdit: DimEditState | null;
  ghost: Ghost | null;
  /** A short message that replaces the prompt in the hint bar until the next click or key, or null. */
  notice: Notice | null;
  /** A point the user tried to drag is fully determined and does not move. */
  dragBlocked: boolean;
  /**
   * The pointer is over the bare view and the active tool draws: where its square pointer belongs. Null for the other tools, over
   * the palette, bars and fields, and after the pointer left.
   */
  cursor: CursorState | null;
  /** The switches of the active tool and how they stand (the checkboxes of the options card under the hint line); empty for a tool without any. */
  toolOptions: readonly { id: ToolOptionId; checked: boolean }[];
  /** How far the active tool's number can go for what is chosen: the card with the slider and "max." under the hint line; null for a tool without. */
  limit: ToolLimit | null;
  /**
   * The constraints and dimensions that already fix what the last edit added (it was kept, the sketch still solves): the note under the palette names
   * them. Empty until the next click, key, tool change or edit.
   */
  explained: readonly string[];
}

interface DimEdit extends DimensionEdit {
  text: string;
  /** The user has typed in the box: the text counts then, also when it reads like the rounded number the box opened with. Untouched, the value stays the original. */
  typed: boolean;
  /** The value in the sketch when editing started (null: the dimension is not in the sketch yet). */
  original: number | null;
  /** The whole stored value then, formula included (null together with original). */
  originalQuantity: Quantity | null;
}

const dimQuantity = (kind: DimensionKind): QuantityKind => (kind === "angle" ? "angle" : "length");
/** A key press as the key map reads it. */
const keyInputOf = (event: { key: string; code?: string; ctrl: boolean; alt: boolean; meta: boolean; shift: boolean }) => ({
  key: event.key,
  code: event.code,
  ctrlKey: event.ctrl,
  altKey: event.alt,
  metaKey: event.meta,
  shiftKey: event.shift,
});

/** The keys that only change what the next key or click means (KeyboardEvent.key values); they do not clear the hint line's notice. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "OS", "CapsLock", "NumLock", "ScrollLock", "Fn", "FnLock"]);
const dimSign =(kind: DimensionKind): "positive" | "any" => (kind === "distanceX" || kind === "distanceY" || kind === "angle" ? "any" : "positive");

/** What the active tool is doing. Choosing another tool starts fresh ones: the new tool never waits for an edit of the old one. */
interface Turns {
  /** How many steps run now (a step that sends an edit runs until the engine has answered). */
  running: number;
  /** Presses and releases made while a step ran, oldest first; each is carried out once the one before it is done. */
  waiting: { work: () => Promise<void>; done: () => void }[];
}

/** The ids of everything a selection can hold. */
const elementIds = (view: SketchView): Set<string> =>
  new Set<string>([
    ...view.points.map((p) => p.id),
    ...curveElements(view).map((c) => c.id),
    ...view.patterns.map((p) => p.id),
    ...view.dimensions.map((d) => d.id),
    ...view.constraints.map((c) => c.id),
  ]);

export class SketchSession {
  private tool: Tool;
  private selected: readonly string[] = [];
  private edit: DimEdit | null = null;
  private state: SessionState;
  private readonly listeners = new Set<() => void>();
  private readonly off: () => void;
  private options: SketchLayerOptions;
  private disposed = false;
  private blocked = false;
  private notice: Notice | null = null;
  /** What already fixes the constraint or dimension the last edit added (EditOutcome.explained); cleared by the next action. */
  private explained: readonly string[] = [];
  /** The pointer is over the bare view (it moved there and has not left or moved onto an overlay since). */
  private hovering = false;
  /** The last pointer position over the bare view: a tool chosen while the pointer rests there takes it over at once. */
  private lastPointer: Pointer | null = null;
  /** Elements the palette's "what is still missing" entry under the pointer lights up. */
  private factHighlight: readonly string[] = [];
  private turns: Turns = { running: 0, waiting: [] };

  private readonly context: ToolContext;

  private readonly deps: SessionDeps;

  /** The id of the sketch step this session works on (the window tells a session of an earlier sketch from the one of the sketch it just opened). */
  get sketchId(): string {
    return this.deps.editor.sketchId;
  }

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.options = deps.options;
    this.context = {
      view: () => deps.editor.getView(),
      editor: deps.editor,
      run: (action, call, opts) => this.run(action, call, opts),
      editDimension: (edit) => this.beginDimEdit(edit),
      refresh: () => this.publish(),
      notify: (notice) => {
        this.notice = notice;
      },
      done: () => this.changeTool("select"),
      selection: () => this.selected,
      setSelection: (ids) => this.select(ids),
      pxPerMm: () => deps.layer.pxPerMm(),
      settings: () => deps.settings?.(),
      scope: () => deps.scope?.(),
      ...(deps.bodies ? { bodies: deps.bodies } : {}),
    };
    this.tool = createTool("select", this.context);
    this.off = deps.editor.subscribe(() => this.onView());
    deps.layer.setSketch(deps.editor.getView(), this.options);
    this.state = this.snapshot();
    this.publish();
  }

  // ------------------------------------------------------------------------------------------------ state

  getState = (): SessionState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  get view(): SketchView {
    return this.deps.editor.getView();
  }

  /** The tool that is active now: a tool that has a dialog of its own (the text tool) is read through this by the window that shows it. */
  get activeTool(): Tool {
    return this.tool;
  }

  /** Draws the preview of the tool and tells the listeners again: its state changed from the outside (the typing in its dialog). */
  refresh(): void {
    this.publish();
  }

  private snapshot(): SessionState {
    const tool = this.tool;
    const typed = tool.typed;
    const live = typed && tool.inProgress() ? tool.liveFields() : [];
    const dimEdit = this.edit;
    const quantity = dimEdit ? dimQuantity(dimEdit.dimKind) : "length";
    const dimError = dimEdit ? this.parseDim(dimEdit) : null;
    return {
      tool: tool.id,
      waiting: tool.prompt(),
      prompt: dimEdit ? "dimensionValue" : typed?.isOpen ? "typing" : typed?.picked && live.length > 0 ? "fieldPicked" : this.blocked ? "dragBlocked" : tool.prompt(),
      selection: this.selected,
      inProgress: tool.inProgress(),
      typed:
        typed && live.length > 0
          ? {
              fields: live.flatMap((l) => {
                const def = typed.defs.find((d) => d.id === l.id);
                if (!def) return [];
                const parse = typed.parse(def.id);
                return [
                  {
                    id: def.id,
                    kind: def.kind,
                    text: typed.text(def.id),
                    locked: typed.isLocked(def.id),
                    live: l.value,
                    changed: typed.isChanged(def.id),
                    dim: l.dim,
                    at: l.at,
                    away: l.away,
                    either: l.either ?? false,
                    error: parse && !parse.ok ? parse : null,
                    note: parse && !parse.ok ? null : (tool.fieldNote?.(def.id) ?? null),
                  },
                ];
              }),
              active: typed.active ?? typed.selected,
              typing: typed.isOpen,
            }
          : null,
      dimEdit: dimEdit
        ? {
            id: dimEdit.id,
            dimKind: dimEdit.dimKind,
            text: dimEdit.text,
            unit: quantity === "angle" ? "deg" : "mm",
            quantity,
            error: dimError && !dimError.ok ? dimError : null,
            at: [dimEdit.label.x, dimEdit.label.y],
          }
        : null,
      ghost: this.tool.ghost(),
      notice: this.notice,
      dragBlocked: this.blocked,
      cursor: this.cursorState(),
      toolOptions: (tool.options?.() ?? []).map((o) => ({ id: o.id, checked: o.checked })),
      limit: tool.inProgress() ? (tool.limit?.() ?? null) : null,
      explained: this.explained,
    };
  }

  /**
   * The tool says of a shown value that it cannot be used (Tool.fieldNote): what is red on the screen does not commit, by Enter, by a click that
   * stands for Enter, or by Enter with no field open.
   */
  private hasNote(): boolean {
    const tool = this.tool;
    if (!tool.fieldNote || !tool.typed || !tool.inProgress()) return false;
    return tool.typed.defs.some((d) => tool.fieldNote!(d.id) !== null);
  }

  private cursorState(): CursorState | null {
    if (!this.hovering) return null;
    const spot = this.tool.cursorAt();
    return spot ? { at: spot.at, snapped: spot.snapped } : null;
  }

  private parseDim(edit: DimEdit): QuantityParse | null {
    if (edit.text.trim() === "") return null;
    // Untouched text is not read again: a value shown rounded (40 mm as 1.575 in) must not change by pressing Enter, and a formula
    // stays the formula it was.
    if (edit.id && edit.original !== null && !edit.typed) {
      return { ok: true, value: edit.originalQuantity ?? { value: edit.original, unit: dimQuantity(edit.dimKind) === "angle" ? "deg" : "mm" } };
    }
    const settings = this.deps.settings?.();
    const scope = isPlainValueText(edit.text) ? undefined : this.deps.scope?.(edit.id ?? undefined);
    return parseValueInput(edit.text, { kind: dimQuantity(edit.dimKind), sign: dimSign(edit.dimKind), ...(settings ? { settings } : {}), ...(scope ? { scope } : {}), decimalComma: this.deps.decimalComma });
  }

  private publish(): void {
    if (this.disposed) return;
    const { layer } = this.deps;
    this.state = this.snapshot();
    layer.setPreview(this.previewWithMarks(this.previewWithValues(this.tool.preview(), this.state.typed)));
    layer.setSelection([...this.selected, ...this.tool.highlight(), ...this.factHighlight]);
    for (const l of [...this.listeners]) l();
  }

  /**
   * The tool's preview plus the measuring graphics of its values: the field that has the keyboard is drawn in the accent
   * colour, a value that does not read as a number in red, the others quiet.
   */
  private previewWithValues(preview: SketchPreview | null, typed: SessionState["typed"]): SketchPreview | null {
    if (!typed) return preview;
    const live: LiveDimensionItem[] = typed.fields.map((f) => ({ id: f.id, dim: f.dim, tone: f.error || f.note ? "invalid" : f.id === typed.active ? "active" : "quiet" }));
    return { ...(preview ?? {}), live };
  }

  /**
   * The snap points of the curve the pointer is near, while a drawing tool is active and the pointer is over the bare view: quiet dots on
   * that curve only, the one a click would take larger. Nothing is added otherwise.
   */
  private previewWithMarks(preview: SketchPreview | null): SketchPreview | null {
    const showing = this.hovering && snapsToFractions(this.tool.id);
    const fraction = showing ? this.lastPointer?.fraction : null;
    const corner = showing ? this.lastPointer?.corner : null;
    if (!fraction && !corner) return preview;
    const marks = (fraction?.marks ?? []).map((m) => ({ at: [m.u, m.v] as [number, number], active: m === fraction?.active }));
    // The imagined sharp corner of a rounded corner: a mark like the others; the dashed extension hints show only while a click would take it.
    if (corner) marks.push({ at: [corner.u, corner.v], active: corner.active });
    const extensions = corner?.active ? corner.hints.map((h) => ({ a: [h[0], h[1]] as [number, number], b: [corner.u, corner.v] as [number, number] })) : [];
    return { ...(preview ?? {}), marks, ...(extensions.length > 0 ? { extensions } : {}) };
  }

  /** A click on an entry of "what is still missing": its elements are selected and brought into sight (pan, zoom only when needed). */
  focusFact(ids: readonly string[]): void {
    this.select(ids);
    this.deps.layer.focusOn(ids);
  }

  /** The pointer or the focus is on an entry of "what is still missing" (null: left it): its elements light up in the view. */
  highlightFact(ids: readonly string[] | null): void {
    const next = ids ?? [];
    if (next.length === this.factHighlight.length && next.every((id, i) => id === this.factHighlight[i])) return;
    this.factHighlight = next;
    this.publish();
  }

  setOptions(options: SketchLayerOptions): void {
    this.options = options;
    this.deps.layer.setSketch(this.deps.editor.getView(), options);
    // What a display checkbox just hid is no longer selected (the selection is session state, the document stays as it is).
    const hidden = this.deps.layer.hiddenIds?.();
    if (hidden && hidden.size > 0) {
      const kept = this.selected.filter((id) => !hidden.has(id));
      if (kept.length !== this.selected.length) this.select(kept);
    }
  }

  private onView(): void {
    if (this.disposed) return;
    const view = this.deps.editor.getView();
    this.deps.layer.setSketch(view, this.options);
    const exists = elementIds(view);
    const kept = this.selected.filter((id) => exists.has(id));
    if (kept.length !== this.selected.length) this.selected = kept;
    this.blocked = view.drag?.points.some((p) => !p.moved && p.error > 0) ?? false;
    this.refreshPointer();
    this.publish();
  }

  dispose(): void {
    if (this.disposed) return;
    this.edit?.group?.close();
    this.dropWaiting();
    this.tool.reset();
    this.disposed = true;
    this.off();
    const { layer } = this.deps;
    layer.setPreview(null);
    layer.setSelection([]);
    layer.setHover(null);
    layer.setSketch(null, this.options);
    this.listeners.clear();
  }

  // ------------------------------------------------------------------------------------------------ edits

  private async run(action: EditAction, call: () => Promise<EditOutcome>, opts?: { silent?: boolean }): Promise<EditOutcome> {
    this.explained = [];
    const outcome = await call();
    if (outcome.ok) {
      if (outcome.explained && outcome.explained.length > 0) this.explained = outcome.explained;
      this.publish();
      return outcome;
    }
    // What waited was clicked for a sketch with this edit in it.
    this.dropWaiting();
    if (outcome.reason === "rejected" && opts?.silent) return outcome;
    // The user cancelled the solve through the "still computing" notice: the edit is not made, and that is all he asked for.
    if (outcome.reason === "engine" && isUserCancelled(outcome.error)) return outcome;
    await this.report(action, outcome);
    return outcome;
  }

  /** Shows a refused edit and, when the user asks for it, adds the refused dimension as a reference dimension. */
  private async report(action: EditAction, outcome: Exclude<EditOutcome, { ok: true }>): Promise<void> {
    const choice = await this.deps.reject({ action, outcome, view: this.deps.editor.getView() });
    if (choice !== "reference" || action.kind !== "dimension") return;
    const d = action.dimension;
    // A reference dimension that was refused as a driving one is a reference dimension already: nothing to make.
    if (d.switchToDriving) return;
    const made = await (d.existingId !== undefined
      ? this.deps.editor.setDriving(d.existingId, false)
      : this.deps.editor.addDimension(d.dimKind, d.refs, null, d.label, { driving: false }));
    if (!made.ok) await this.deps.reject({ action: { kind: "constraint" }, outcome: made, view: this.deps.editor.getView() });
    this.publish();
  }

  // ------------------------------------------------------------------------------------------------ tools

  /**
   * "Verknüpfung lösen" for the selected projected elements (project/unlink.ts): what their projections brought in becomes own geometry of
   * the sketch, as ONE undo step; a refusal opens the message like any edit.
   */
  async unlinkSelected(): Promise<void> {
    await this.inTurn(async () => {
      const outcome = await this.run({ kind: "project" }, () => unlinkSelection(this.deps.editor, this.selected));
      if (outcome.ok) this.select([]);
    });
  }

  /**
   * "Als Referenzmaß" / "Als treibendes Maß" for the selected dimension (dimension-mode.ts): the dimension keeps its number, its name and its place.
   * A reference dimension that becomes a driving one takes the measured value, so nothing moves; when the sketch cannot take it (it repeats or
   * contradicts what is there) the same message as for any refused dimension opens and nothing changes. ONE undo step, nothing silent.
   */
  async setSelectedDimensionDriving(driving: boolean): Promise<void> {
    await this.inTurn(async () => {
      const d = switchableDimension(this.deps.editor.getView(), this.selected);
      if (!d || d.driving === driving) return;
      const pending: PendingDimension = { dimKind: d.kind, refs: [...d.refs], label: d.label, value: null, existingId: d.id, ...(driving ? { switchToDriving: true } : {}) };
      await this.run({ kind: "dimension", dimension: pending }, () => this.deps.editor.setDriving(d.id, driving));
    });
  }

  /**
   * "Spline schließen" / "Spline öffnen" for the selected spline (model/sketch-modify/spline-close.ts): it stays selected, so the same card takes it
   * back. ONE undo step; what went with the ends (a tangent that held one) is named in the hint line.
   */
  async changeSelectedSplineEnds(): Promise<void> {
    await this.inTurn(async () => {
      const view = this.deps.editor.getView();
      const choice = splineCloseChoice(view, this.selected);
      if (!choice) return;
      const kind = view.splines.find((n) => n.id === choice.id)?.fit ? "splineFit" : "splineCtrl";
      const outcome = await this.run({ kind }, () => this.deps.editor.modify("spline-close", choice));
      notifyOutcome(this.context, outcome);
      this.publish();
    });
  }

  /** The user chooses a tool: clicks that still wait were meant for the one before and are given up. */
  setTool(id: ToolId): void {
    const locked = lockedReason("sketchTool", id);
    if (locked !== undefined) {
      this.deps.onLocked?.(locked);
      return;
    }
    if (this.deps.offers?.(id) === false) {
      this.deps.onNotOffered?.();
      return;
    }
    this.dropWaiting();
    this.turns = { running: 0, waiting: [] };
    this.changeTool(id);
  }

  private changeTool(id: ToolId): void {
    this.deps.onTool?.(id);
    this.notice = null;
    this.explained = [];
    this.cancelDimEdit();
    this.tool.reset();
    this.blocked = false;
    // A tool of the group "constraints" that makes no constraint of its own kind from picks (the automatic constraints) has no spec.
    if (isConstraintTool(id) && id in constraintSpecs) {
      // Something that fits is selected already: apply the constraint to it and stay in the select tool.
      const made = constraintMadeFromSelection(id, this.selected, this.deps.editor.getView());
      if (made) {
        this.tool = createTool("select", this.context);
        this.publish();
        // A step of the select tool: a click made before the answer selects after it, so the clearing never takes that selection away.
        void this.step(async () => {
          await this.run({ kind: "constraint", constraint: made }, () => applyConstraint(this.deps.editor, made, (notice) => this.context.notify(notice)));
          this.select([]);
        });
        return;
      }
    }
    this.tool = createTool(id, this.context);
    this.refreshPointer();
    if (this.hovering && this.lastPointer) {
      this.deps.layer.setHover(this.hoverOf(this.lastPointer.hit));
      this.tool.hover(this.lastPointer);
    }
    this.select([]);
    // A tool that is a command (Tool.launch) does its work now and ends itself.
    const launched = this.tool.launch?.();
    if (launched) void this.step(() => launched);
  }

  /** A switch of the active tool was clicked in the options card under the hint line (the tool's own rules decide what it changes). */
  setToolOption(id: ToolOptionId, on: boolean): void {
    this.tool.options?.().find((o) => o.id === id)?.set(on);
    this.publish();
  }

  /** The pointer is on (or left) the name of the place that sets the limit of the tool's number: the tool lights that place up in the view. */
  hoverLimit(on: boolean): void {
    this.tool.hoverLimit?.(on);
    this.publish();
  }

  /** The toolbar buttons: a second click on the running tool goes back to selecting. */
  toggleTool(id: ToolId): void {
    this.setTool(this.tool.id === id ? "select" : id);
  }

  select(ids: readonly string[]): void {
    this.selected = ids;
    this.publish();
  }

  /** The pointer left the view or the sketch closed: nothing is hovered. */
  clearHover(): void {
    this.deps.layer.setHover(null);
    if (!this.hovering) return;
    this.hovering = false;
    this.publish();
  }

  private pointer(x: number, y: number, shift: boolean, ctrl = false): Pointer | null {
    const at = this.deps.layer.toSketch(x, y);
    if (!at) return null;
    const drawing = snapsToFractions(this.tool.id);
    let fraction = drawing ? this.deps.layer.snapFractions(x, y) : null;
    let corner = drawing ? this.deps.layer.snapCorner?.(x, y) ?? null : null;
    // One automatic snap point at a time: where a mark of a curve and an imagined corner both reach the pointer, the nearer one is taken.
    if (fraction?.active && corner?.active) {
      const to = (u: number, v: number): number => {
        const s = this.deps.layer.toScreen(u, v);
        return Math.hypot(s.x - x, s.y - y);
      };
      if (to(corner.u, corner.v) <= to(fraction.active.u, fraction.active.v)) fraction = { ...fraction, active: null };
      else corner = { ...corner, active: false };
    }
    return { x, y, at: [at.u, at.v], hit: this.deps.layer.pick(x, y), fraction, corner, shift, ctrl };
  }

  /** The pointer at its last position looked at again: the sketch or the tool changed under a resting pointer (its snap points and hit are stale). */
  private refreshPointer(): void {
    const last = this.lastPointer;
    if (!this.hovering || !last || !snapsToFractions(this.tool.id)) return;
    const fresh = this.pointer(last.x, last.y, last.shift, last.ctrl ?? false);
    if (fresh) this.lastPointer = fresh;
  }

  pointerMove(x: number, y: number, shift = false, ctrl = false): void {
    const p = this.pointer(x, y, shift, ctrl);
    if (!p) return;
    this.hovering = true;
    this.lastPointer = p;
    this.deps.layer.setHover(this.hoverOf(p.hit));
    this.tool.hover(p);
    this.publish();
  }

  /** What the view lights up under the pointer: the hit, unless the tool says it would not take it as its next pick (the constraint tools). */
  private hoverOf(hit: SketchHit | null): SketchHit | null {
    const shown = hoverHit(hit, this.tool.id, this.view);
    return shown && this.tool.canTake && !this.tool.canTake(shown) ? null : shown;
  }

  // Presses and releases are carried out one after the other. The engine may still be computing the edit of the last click when the next one
  // comes: that click waits for the answer and then does what it would have done had the answer been there at once. What it is on is
  // looked up when it is made, so it counts for what the user saw.

  /** Runs a step of the tool, then what waited for it. */
  private async step(work: () => Promise<void>): Promise<void> {
    const turns = this.turns;
    turns.running += 1;
    try {
      await work();
    } finally {
      turns.running -= 1;
      const next = turns.running === 0 ? turns.waiting.shift() : undefined;
      if (next) void this.step(next.work).finally(next.done);
    }
  }

  /** Carries out a press or release now, or after the steps that run; `late` tells it that it had to wait. Resolves when it is done or given up. */
  private inTurn(work: (late: boolean) => Promise<void>): Promise<void> {
    const { turns } = this;
    if (turns.running === 0) return this.step(() => work(false));
    return new Promise((done) => {
      turns.waiting.push({
        done,
        work: async () => {
          await work(true);
          if (turns.waiting.length === 0) this.catchUp();
        },
      });
    });
  }

  private dropWaiting(): void {
    for (const w of this.turns.waiting.splice(0)) w.done();
  }

  /** After clicks that waited: the pointer has moved on meanwhile, so the hover and the rubber band go to where it is now. */
  private catchUp(): void {
    const last = this.lastPointer;
    if (this.disposed || !this.hovering || !last) return;
    this.pointerMove(last.x, last.y, last.shift, last.ctrl ?? false);
  }

  /**
   * The Ctrl key went down or up (the window passes the key itself, not a pointer event): a tool that reads the key while the pointer works (the
   * snapping of a dragged dimension) sees the change at once, without waiting for the next movement of the pointer.
   */
  setCtrl(ctrl: boolean): void {
    const last = this.lastPointer;
    if (this.disposed || !last || (last.ctrl ?? false) === ctrl) return;
    this.lastPointer = { ...last, ctrl };
    if (!this.tool.inProgress()) return;
    this.tool.hover(this.lastPointer);
    this.publish();
  }

  /**
   * A pointer that waited: the element it is on stays, also when the edit before it moved that element away from the place. Looked up again at the
   * same place of the sketch is what the edit took away, and everything for a tool that acts on the place (Tool.picksPlaces).
   */
  private stillThere(p: Pointer): Pointer {
    const kept = !p.hit || !("id" in p.hit) || isProjectedId(p.hit.id) || elementIds(this.deps.editor.getView()).has(p.hit.id);
    if (kept && !this.tool.picksPlaces) return p;
    const at = this.deps.layer.toScreen(p.at[0], p.at[1]);
    return this.pointer(at.x, at.y, p.shift, p.ctrl ?? false) ?? { ...p, hit: null, fraction: null, corner: null };
  }

  /** Whether a point of the sketch or the origin is under the pixel: what a click there means also where the number of a dimension covers it. */
  smallTargetAt(x: number, y: number): boolean {
    const kind = this.deps.layer.pick(x, y)?.kind;
    return kind === "point" || kind === "origin";
  }

  /**
   * `on` names what the press is on when the view cannot tell (the number of a dimension is HTML over the view: the element under the press is
   * that dimension, whatever lies beneath it).
   */
  async pointerDown(x: number, y: number, shift = false, ctrl = false, on?: SketchHit): Promise<void> {
    const found = this.pointer(x, y, shift, ctrl);
    const p = found && on ? { ...found, hit: on } : found;
    if (p) await this.inTurn((late) => this.press(late && !on ? this.stillThere(p) : p));
  }

  private async press(p: Pointer): Promise<void> {
    this.notice = null;
    this.explained = [];
    if (this.edit) this.cancelDimEdit();
    this.blocked = false;
    const typed = this.tool.typed;
    if (typed?.isOpen && this.tool.inProgress()) {
      // A click while values are typed is Enter at the click position: the typed values win, and a value that was not typed (the
      // angle of a line whose length was typed) follows the click. Wrong text refuses the click as it refuses Enter; its message
      // stays at the field. Text that was typed and cleared again is no typing: the click is a plain click.
      if (typed.hasError() || this.hasNote()) {
        this.publish();
        return;
      }
      if (typed.hasValues) {
        this.lastPointer = p;
        this.tool.hover(p);
        await this.tool.commitTyped();
        this.publish();
        return;
      }
      typed.close();
    }
    await this.tool.down(p);
    // A pick changes what the next one may be: the hit under the resting pointer is judged again.
    if (this.tool.canTake) this.deps.layer.setHover(this.hoverOf(p.hit));
    this.publish();
  }

  async pointerUp(x: number, y: number, shift = false, ctrl = false): Promise<void> {
    const p = this.pointer(x, y, shift, ctrl);
    if (!p) return;
    await this.inTurn(async (late) => {
      const at = late ? this.stillThere(p) : p;
      // The moves between a press and a release that both waited did not reach the tool: a drag gets its way here.
      if (late) this.tool.hover(at);
      await this.tool.up(at);
      this.publish();
    });
  }

  // ------------------------------------------------------------------------------------------------ typed values

  /**
   * The first typed character while a tool waits for its next point opens the value box. "=" opens it without a character of its own: from then on
   * every letter belongs to the field, so a formula can begin with a name or with "if(" (a letter alone starts a tool, unless Tab chose the field).
   */
  private typeStart(key: string): boolean {
    const typed = this.tool.typed;
    if (!typed || !this.tool.inProgress() || this.edit) return false;
    if (key === FORMULA_KEY && typed.isOpen) return false;
    typed.open(key === FORMULA_KEY ? "" : key);
    this.tool.typedChanged();
    this.publish();
    return true;
  }

  /** Tab before anything was typed: the next live field gets the keyboard, so the first digit goes there. */
  private selectNextField(): boolean {
    const typed = this.tool.typed;
    if (!typed || typed.defs.length < 2 || typed.isOpen || !this.tool.inProgress() || this.edit) return false;
    typed.next();
    this.publish();
    return true;
  }

  setTyped(id: string, text: string): void {
    const typed = this.tool.typed;
    if (!typed) return;
    typed.setText(id, text);
    this.tool.typedChanged();
    this.publish();
  }

  focusTyped(id: string): void {
    this.tool.typed?.focus(id);
    this.publish();
  }

  nextTyped(): void {
    this.tool.typed?.next();
    this.publish();
  }

  async commitTyped(): Promise<void> {
    const typed = this.tool.typed;
    if (!typed || !typed.isOpen) return;
    if (typed.hasError() || !typed.hasValues || this.hasNote()) return;
    await this.step(() => this.tool.commitTyped());
    this.publish();
  }

  cancelTyped(): void {
    this.tool.typed?.close();
    this.publish();
  }

  // ------------------------------------------------------------------------------------------------ dimension value box

  private beginDimEdit(edit: DimensionEdit): void {
    this.cancelDimEdit();
    const view = this.deps.editor.getView();
    const existing = edit.id ? view.dimensions.find((d) => d.id === edit.id) : undefined;
    const settings = this.deps.settings?.();
    const number = !settings ? formatNumber(edit.initial, this.deps.decimalComma) : edit.dimKind === "angle" ? angleNumberText(edit.initial, settings, this.deps.decimalComma) : lengthNumberText(edit.initial, settings, this.deps.decimalComma);
    // A dimension that has a formula opens with the formula, not with its number.
    const shown = existing?.value.expression ?? number;
    this.edit = {
      ...edit,
      text: shown,
      typed: false,
      original: existing ? existing.value.value : null,
      originalQuantity: existing ? existing.value : null,
    };
    this.publish();
  }

  /** Double-click on the value of a dimension in the sketch. */
  editDimension(id: string): void {
    const d = this.deps.editor.getView().dimensions.find((x) => x.id === id);
    if (!d || !d.driving) return;
    this.tool.reset();
    this.beginDimEdit({ id, dimKind: d.kind, refs: d.refs, label: d.label, initial: d.value.value });
  }

  /**
   * What the box of the dimension being edited reads its text with: the names of the document for formulas, the unit, the rule of its
   * kind. Undefined while no box is open or when the session has no names (then the box is a plain number field).
   */
  dimNames(): ValueNames | undefined {
    const edit = this.edit;
    const scope = edit ? this.deps.scope?.(edit.id ?? undefined) : undefined;
    if (!edit || !scope) return undefined;
    const settings = this.deps.settings?.();
    return { kind: dimQuantity(edit.dimKind), scope, sign: dimSign(edit.dimKind), decimalComma: this.deps.decimalComma, ...(settings ? { settings } : {}) };
  }

  setDimText(text: string): void {
    const edit = this.edit;
    if (!edit) return;
    edit.text = text;
    edit.typed = true;
    const parse = this.parseDim(edit);
    if (parse?.ok && edit.id) this.deps.editor.previewDimension(edit.id, parse.value);
    this.publish();
  }

  async commitDimEdit(): Promise<void> {
    const edit = this.edit;
    if (!edit) return;
    const parse = this.parseDim(edit);
    if (!parse || !parse.ok) return;
    const q = parse.value;
    const pending: PendingDimension = {
      dimKind: edit.dimKind,
      refs: edit.refs,
      label: edit.label,
      value: q,
      ...(edit.id ? { existingId: edit.id } : {}),
    };
    const action: EditAction = { kind: "dimension", dimension: pending };
    // The same number and the same formula (or still none): nothing to commit. A new formula with the old number is a change.
    if (edit.id && edit.original !== null && Math.abs(edit.original - q.value) < 1e-9 && (edit.originalQuantity?.expression ?? "") === (q.expression ?? "")) {
      this.cancelDimEdit();
      return;
    }
    this.edit = null;
    try {
      if (edit.id) {
        // For a dimension that was just placed this commit joins the undo step of the placing (edit.group); the
        // group stays open through a refusal, so "Als Referenzmaß anlegen" joins it too.
        await this.run(action, () => this.deps.editor.setDimension(edit.id!, q));
        // A refused value leaves the preview of the typed value behind: the sketch goes back to the committed state.
        this.deps.editor.cancelPreview();
      } else {
        await this.run(action, () => this.deps.editor.addDimension(edit.dimKind, edit.refs, q, edit.label));
      }
    } finally {
      edit.group?.close();
    }
    this.publish();
  }

  cancelDimEdit(): void {
    const edit = this.edit;
    if (!edit) return;
    this.edit = null;
    // Esc, a click elsewhere, a tool change or undo: a dimension that was placed keeps its measured value and its one
    // undo step (it is in the sketch already); only the typed value is dropped.
    edit.group?.close();
    if (edit.id) this.deps.editor.cancelPreview();
    this.publish();
  }

  // ------------------------------------------------------------------------------------------------ keys

  /**
   * Cancels what is open but not confirmed yet, the innermost thing first: a dimension value being edited, an open length or
   * angle entry, a shape in progress (a line after its first click, a rectangle, a circle). The tool stays active and the
   * selection stays. Returns false, and changes nothing, when nothing is open. This is the right mouse button; Esc does the same
   * and then goes on to the tool and the selection.
   */
  cancelOpen(): boolean {
    this.dropWaiting();
    if (this.edit) {
      this.cancelDimEdit();
      return true;
    }
    if (this.tool.typed?.isOpen) {
      this.cancelTyped();
      return true;
    }
    if (this.tool.hasOpenStep ? this.tool.hasOpenStep() : this.tool.inProgress()) {
      // A tool that keeps what it was given (a chosen set) takes back only the open step.
      if (this.tool.cancelStep) this.tool.cancelStep();
      else this.tool.reset();
      this.publish();
      return true;
    }
    return false;
  }

  /** Esc: ends the innermost thing that is open, step by step. */
  escape(): boolean {
    if (this.cancelOpen()) return true;
    if (this.tool.id !== "select") {
      this.setTool("select");
      return true;
    }
    if (this.selected.length > 0) {
      this.select([]);
      return true;
    }
    return false;
  }

  /** Deletes what is selected. It takes its turn behind clicks that still wait, so it deletes what they select. */
  async removeSelection(): Promise<void> {
    await this.inTurn(async () => {
      const ids = [...this.selected];
      if (ids.length === 0) return;
      // Projected geometry goes with the projection source it came from, in the same undo step as the sketch's own elements.
      // A refusal of the projection part is worded as one of the projections ("Projektion nicht geändert"); the plain removal has no title of its own.
      const action: EditAction = ids.some(isProjectedId) ? { kind: "project" } : { kind: "delete" };
      const outcome = await this.run(action, () => deleteSelection(this.deps.editor, ids));
      if (outcome.ok) this.select([]);
    });
  }

  /**
   * "Projektion entfernen" for the selected projected elements (project/remove.ts): the projection sources they came from leave the sketch
   * with everything they brought in, as ONE undo step; a refusal opens the message like any edit.
   */
  async removeSelectedProjections(): Promise<void> {
    await this.inTurn(async () => {
      const outcome = await this.run({ kind: "project" }, () => removeProjectedSelection(this.deps.editor, this.selected));
      if (outcome.ok) this.select([]);
    });
  }

  /**
   * Keys that reach the session from the page. Returns true when the key was used. Which key starts which tool is the key map's (keys/: L, R, C, D, A, P, B, T, O, M, F
   * and J in both presets, any chord the user gave a tool); `code` is the key's place, which names letters of layouts
   * that type no Latin letter (keys/chord.ts).
   */
  key(event: { key: string; code?: string; ctrl: boolean; alt: boolean; meta: boolean; shift: boolean }): boolean {
    // Any real key takes the notice away, also one that nothing else uses (the keys below return false for it, so nothing would publish
    // the change). A pure modifier does not: Shift, Alt and Ctrl are held while the pointer works (constrain, cycle hits, undo), and
    // pressing one must not wipe a message the user is still reading.
    if ((this.notice || this.explained.length > 0) && !MODIFIER_KEYS.has(event.key)) {
      this.notice = null;
      this.explained = [];
      this.publish();
    }
    if (event.key === "Escape") return this.escape();
    if (event.ctrl || event.meta || event.alt) return this.toolKey(event);
    if (event.key === "Delete" || event.key === "Backspace") {
      if (this.edit || this.tool.typed?.isOpen) return false;
      // Nothing is selected, but a click that still waits may select something.
      if (this.selected.length === 0 && this.turns.waiting.length === 0) return false;
      void this.removeSelection();
      return true;
    }
    // Enter with no field open ends a shape of variable length (a spline); with a field open, the field takes the key (SketchOverlay).
    if (event.key === "Enter") return this.finishTool();
    if (startsTyping(event.key) && this.typeStart(event.key)) return true;
    if (event.key === "Tab" && !event.shift && this.selectNextField()) return true;
    const formula = this.deps.formulas !== false && startsFormula(event.key);
    if (formula && this.tool.typed?.picked && this.typeStart(event.key)) return true;
    if (this.toolKey(event)) return true;
    // A letter that does nothing here was surely meant for the value field: say how a formula begins instead of dropping it without a word.
    if (formula && this.state.typed && !this.state.typed.typing && !this.edit && !isSketchKey(keyInputOf(event))) {
      this.notice = "formulaKey";
      this.publish();
      return true;
    }
    return false;
  }

  /** The tool the key map gives the key in a sketch, started like its button starts it; never while a value is being typed or edited. */
  private toolKey(event: { key: string; code?: string; ctrl: boolean; alt: boolean; meta: boolean; shift: boolean }): boolean {
    const tool = sketchToolOfKey(keyInputOf(event));
    if (tool === null || this.edit || this.tool.typed?.isOpen) return false;
    this.setTool(tool);
    return true;
  }

  /**
   * Enter: the tool finishes what it has in progress (Tool.finish), and the state is published when it is done. False, and nothing done,
   * when the tool has no finish, has nothing in progress, or a value box or an open field has the key.
   */
  private finishTool(): boolean {
    const tool = this.tool;
    if (!tool.finish || this.edit || tool.typed?.isOpen || !tool.inProgress()) return false;
    // A value that is red on the screen is not made: the key is used up and nothing happens.
    if (this.hasNote()) return true;
    void this.step(() => tool.finish!()).finally(() => {
      // The tool may have been replaced while it worked (the editor change switches to select); the state is the session's either way.
      this.publish();
    });
    return true;
  }

  /** Back to a calm state after undo or redo changed the sketch under the tools. */
  resetTool(): void {
    this.dropWaiting();
    this.tool.reset();
    this.cancelDimEdit();
    this.tool.typed?.close();
    this.blocked = false;
    this.publish();
  }
}
