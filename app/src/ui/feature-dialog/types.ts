// What a step kind hands to the shared dialog frame: its fields as plain data. The frame draws them in the one look every function dialog
// has (a row per field: its name on the left, the control on the right), and the kind never writes the markup of a row. All values and
// callbacks are built from the command's state at every render, so a field that changes with the state (a label that follows "symmetric",
// a row that only a join needs) is just a different value of the same entry.
import type { ReactNode } from "react";
import type { GlyphName } from "../glyph-data.ts";
import type { ValueNames } from "../value-field-model.ts";

/** What a selection field takes: the things a function can be told to work on. */
export type PickKind = "profile" | "face" | "edge" | "body" | "axis" | "plane" | "point" | "vertex" | "curve";

export const PICK_KINDS: readonly PickKind[] = ["profile", "face", "edge", "body", "axis", "plane", "point", "vertex", "curve"];

/**
 * What a step does with the body it makes. A kind says which of these it offers (`available`); the others are values the frame knows and a
 * later kind can switch on without a change here.
 */
export type FeatureOperation = "newBody" | "join" | "cut" | "intersect";

/** The operations in the order the dialog lists them. */
export const FEATURE_OPERATIONS: readonly FeatureOperation[] = ["newBody", "join", "cut", "intersect"];

/** The operations that work on bodies that already exist: newBody makes one and has no target. A step that makes no body (a combine) offers only these. */
export type TargetOperation = Exclude<FeatureOperation, "newBody">;

interface FieldBase {
  /** Unique in the dialog: the key of the row. */
  id: string;
  /** The name of the row, left of the control. */
  label: string;
  /**
   * Present: the row keeps its room in every state. True hides it (invisible, out of the tab order and the reading order), so the rows below
   * never move when the row comes and goes. Absent: the row is always shown.
   */
  hidden?: boolean;
  /**
   * With `hidden`: the row is not drawn at all and takes no room, so the rows below move up. Only for a deliberate change of the dialog's
   * content (the layout or the mode of the function was switched and other rows belong to it), never for something that comes and goes while
   * the user types (a message, a hint, a problem): those keep `hidden` alone and so their room. Without `hidden` it does nothing.
   */
  collapse?: boolean;
}

/** What a field with a button next to its control may add: the button gets a way to hand the keyboard back to the number field. */
export interface FieldApi {
  /** Moves the keyboard to the primary number field with its text selected. */
  focusPrimary: () => void;
}

/**
 * The props of the value field (ui/ValueField.tsx) that the frame does not decide itself, passed on to it as they are: the namespace of expressions,
 * data attributes. Typed loosely here because the types of a .tsx component cannot be named from a module the node tests compile; the frame
 * hands them to the field typed as the field's own props (fields.tsx).
 */
export type NumberFieldExtras = Readonly<Record<string, unknown>>;

/** One option of a choice: the same shape as the options of the segmented bar. */
export interface ChoiceOption<T extends string = string> {
  value: T;
  label: ReactNode;
  testId?: string;
  /** Shown but not choosable; `hint` says why. */
  disabled?: boolean;
  hint?: string;
  /** A hint on hover and keyboard focus of this one option (what it does, in a sentence); a disabled option says `hint` instead. Absent: none. */
  tip?: string;
}

/** One entry of a select field: a choice option whose name is plain text (it is also the name in the list of the select). */
export type SelectOption = Omit<ChoiceOption, "label"> & { label: string };

/** A length, an angle or a plain number, typed at the dialog: a value field with its unit behind the value. */
export interface NumberFieldSpec extends FieldBase {
  type: "length" | "angle" | "number";
  /** The text in the field. */
  value: string;
  onChange: (text: string) => void;
  /** The unit drawn behind the value ("mm", "°"); empty for a plain number. */
  unit: string;
  /** The accessible name of the input (the row's name is only visible text). */
  ariaLabel: string;
  /** The text does not read as a value: red, together with the message under the fields. */
  invalid?: boolean;
  /**
   * The field shows a value the program measured, not one the user typed: the number stands in the muted, slanted type of a suggestion (what
   * an empty field means), is selected whole when the field takes the keyboard (typing replaces it) and carries `data-prefilled`. The text
   * the step stores stays what the user typed (empty): the value shown here is never written back.
   */
  prefilled?: boolean;
  /** A hint on hover and keyboard focus (the tooltip of the control); absent: none. */
  tip?: string;
  /**
   * This field takes the keyboard when the dialog opens and whenever `focusKey` of the frame changes, with its text selected (so typing
   * replaces the start value at once). At most one field of the dialog is primary (a text field counts too).
   */
  primary?: boolean;
  /**
   * The field takes formulas with the names of the document: the rules and the names it reads its text with. The kind of the value comes from
   * `type` (length, angle, a plain number), so the step says only the sign rule, the settings, the decimal comma and the scope of names (the
   * document's, with this field's own slot as the one being edited, so a formula that would use itself is refused). Without it the field is a
   * plain number field. The words of a refusal are the frame's: see fieldProblem (number.ts).
   */
  names?: Omit<ValueNames, "kind">;
  /** What the empty field says (muted, cut to the width of the field): a short word; the longer sentence belongs to `tip`. Absent: nothing. */
  placeholder?: string;
  testId?: string;
  /** How the language writes the decimal separator ("comma" | "point"), for the tests and the reader of the DOM. */
  decimal?: "comma" | "point";
  extras?: NumberFieldExtras;
}

/** The two cells of a `pair`: the number field's own data, without what the row owns (its id, its name, whether it is hidden). */
export type PairCell = Omit<NumberFieldSpec, "id" | "label" | "hidden" | "collapse">;

/**
 * Two number fields side by side in one row (a "Start | Ende" row of a table): the name of the row on the left, the two fields in the two
 * columns of a `columns` row above. Every cell is a number field of its own: its own text, its own formula names, its own `invalid` (red
 * together with the message the command puts under the fields, and linked to it for screen readers), its own placeholder. Together with
 * `heading` and `columns` they make a small table inside the dialog.
 */
export interface PairFieldSpec extends FieldBase {
  type: "pair";
  first: PairCell;
  second: PairCell | PairNode;
  /**
   * The second column is there for another state of the dialog and not for this one: it keeps its room, invisible and out of the tab order and
   * the reading order (the same rule as `hidden` for a whole row), so the row is the same in every state.
   */
  secondHidden?: boolean;
}

/**
 * The second column of a `pair` that holds something other than a number field for now (the button that reverses the direction where a second
 * length is not asked for): drawn in the place of the second field, at the height of a field, so the row is the same in both states.
 */
export interface PairNode {
  type: "node";
  node: ReactNode | ((api: FieldApi) => ReactNode);
}

/** The captions of the two columns of the `pair` rows below it ("Start", "Ende"), in the places of the fields. */
export interface ColumnsSpec extends FieldBase {
  type: "columns";
  /** The captions of the first and of the second column. */
  captions: readonly [string, string];
}

/** The heading of a section of the dialog (a band over the full width with the accent line, like the headings of the manual): `label` is its text. */
export interface HeadingSpec extends FieldBase {
  type: "heading";
}

/** A line of text typed at the dialog (the text of a sketch text): a plain text input, left-aligned, as wide as the row. */
export interface TextFieldSpec extends FieldBase {
  type: "text";
  /** The text in the field. */
  value: string;
  onChange: (text: string) => void;
  /** The accessible name of the input (the row's name is only visible text). */
  ariaLabel: string;
  /** The text is not acceptable: red, together with the message under the fields. */
  invalid?: boolean;
  /** This field takes the keyboard when the dialog opens and whenever `focusKey` of the frame changes. At most one field of the dialog is primary. */
  primary?: boolean;
  /** What the empty field says. */
  placeholder?: string;
  testId?: string;
}

/**
 * A selection field: what the user has chosen in the view for this input (profiles, faces, edges, bodies, axes, planes, points). It shows
 * the chosen thing (or how many), says what is missing while nothing is chosen, and can be cleared. The pick itself (which entities the
 * view offers, what a click does) is the command's business; `accepts` is the filter it tells the view.
 */
export interface PickFieldSpec extends FieldBase {
  type: "pick";
  kind: PickKind;
  /** The kinds of entity the view offers for this field; absent: only `kind`. */
  accepts?: readonly PickKind[];
  /** More than one thing can be chosen: the field then says "3 gewählt" and offers "Leeren". */
  multiple?: boolean;
  /** The names of what is chosen, in the order of the choice. */
  chosen: readonly string[];
  /** What the field says while nothing is chosen ("Keine Fläche gewählt"). */
  emptyText: string;
  glyph?: GlyphName;
  /** A hint under the field on hover ("Eine andere Fläche anklicken wechselt das Profil"); empty or absent: none. */
  tip?: string;
  testId?: string;
  /** The button "Leeren" next to the field, shown while something is chosen. */
  onClear?: () => void;
  /** Something right of the field and its button (the button that reverses the direction): a node, or a function of the dialog's api. */
  trailing?: ReactNode | ((api: FieldApi) => ReactNode);
  /**
   * The field is the one that receives the next click in the view (a function with several selection fields, where the order of the clicks
   * is the user's choice): it carries the focus ring of the dialog's fields, in the primary colour, laid over the field so nothing moves.
   * Only drawn here; which field is active and what a click does is the command's business.
   */
  active?: boolean;
  /**
   * Present: the field is a button that makes itself the active one (a click, Enter or Space on it), so the user can aim the next click in the
   * view at it. Absent: the field is only a display, as before.
   */
  onActivate?: () => void;
  /**
   * The state "reference lost": what was chosen is gone from the model (or cannot be told from its pieces). The field turns red with the
   * broken-link symbol and the short words "Bezug verloren" (or "Mehrdeutig"), and offers "Neu wählen". Only drawn here; which entries are lost and
   * what choosing again does is the command's business. `text` is the full sentence (what is gone, what to do): the frame puts it, once, into the
   * message line of the dialog, where it goes before every other message (the first lost field in the order of the fields wins; once that one is
   * chosen again the next follows), and the field points at the line with aria-describedby. `label` replaces the short words in the field (a kind
   * that says it in a few words of its own: "Mehrdeutig: 3 Stücke"), `tip` the tooltip (what was stored, why it is gone), and `kind` tells the two
   * cases apart for the reader of the DOM (`data-lost-kind`); absent: "lost". A kind lists every such sentence in its `messageReserve`.
   */
  lost?: { onRepick: () => void; text?: string; label?: string; tip?: string; kind?: "lost" | "ambiguous" };
}

/** A choice from a short list as one connected bar (direction, side, kind of end). */
export interface ChoiceFieldSpec extends FieldBase {
  type: "choice";
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly ChoiceOption[];
  /** Shown instead of the bar while there are no options (no body to choose from); its test id. */
  empty?: { text: string; testId?: string };
  /** Something right of the bar (a small button): a node, or a function of the dialog's api. */
  trailing?: ReactNode | ((api: FieldApi) => ReactNode);
  /** A tighter bar (see Segmented `dense`): for a bar that has to fit in the full width of the dialog together with its `trailing` button. */
  dense?: boolean;
  /**
   * A connected vertical list in the style of the bar (accent line on the left edge) instead of a row, for words too long for one row at full length.
   * The choices are never cut, hidden or scrolled; the name stands beside the top of the list and the row is as tall as the list in every state.
   */
  vertical?: boolean;
}

/**
 * A choice from a list that is too long (or too wordy) for a bar: a field that shows the chosen entry and opens a list under it. The same row,
 * height and live validation as the other fields; the field never grows with the chosen text (it is cut), so no row moves.
 */
export interface SelectFieldSpec extends FieldBase {
  type: "select";
  ariaLabel: string;
  /** The value of the chosen option; a value that is none of the options shows `placeholder` (nothing chosen yet). */
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  /** What the field says while nothing is chosen. */
  placeholder?: string;
  /** Shown instead of the field while there are no options; its test id. */
  empty?: { text: string; testId?: string };
  /** The choice is not acceptable: red, together with the message under the fields. */
  invalid?: boolean;
  /** A hint on hover and keyboard focus of the field; absent: none. */
  tip?: string;
  /** The entries are names the user typed: a long one is cut in the field (the list shows it whole) instead of making the field taller. */
  typed?: boolean;
  testId?: string;
}

/** One of the two buttons of a browse bar: its accessible name and what it does; without `onPress` it is there but disabled. */
export interface BrowseStep {
  label: string;
  onPress?: () => void;
}

/**
 * A bar to page through a few numbered things (the crossings of two curves): a button back, the position as words ("3 von 10") and a button
 * forward. The bar never changes its size: the middle takes the room of the longest text it can show (`reserve`) from the start. The kind decides
 * where each button goes (paging in a circle is its rule) and whether a button works at all; the frame only draws, announces the middle to a
 * screen reader and lets the arrow keys press the buttons.
 */
export interface BrowseFieldSpec extends FieldBase {
  type: "browse";
  /** The name of the bar for screen readers ("Schnittpunkt wählen"). */
  ariaLabel: string;
  /** The words in the middle ("3 von 10", "Kein Schnittpunkt"). */
  text: string;
  /** What a screen reader says when the middle changes, a whole sentence ("Schnittpunkt 3 von 10"). */
  announce: string;
  /** Every text the middle can show, for its room; the shown text is always counted too. */
  reserve: readonly string[];
  prev: BrowseStep;
  next: BrowseStep;
  /** The choice is not acceptable: red, together with the message under the fields, and linked to it for screen readers. */
  invalid?: boolean;
  /** A hint on hover and keyboard focus of the bar; absent: none. */
  tip?: string;
  testId?: string;
}

/**
 * A value the dialog shows and the user cannot change (a derived size such as the minor diameter, the length of a path): a row of the same
 * height and place as an input, drawn quiet, so the user sees it is read, not typed. The text comes ready (with its unit).
 */
export interface ValueRowSpec extends FieldBase {
  type: "value";
  text: string;
  /** Digits line up in a monospaced face. */
  mono?: boolean;
  /** A hint on hover and keyboard focus (where the value comes from); absent: none. */
  tip?: string;
  testId?: string;
}

/** The slider of a `limit` row: from `min` to `max` (the largest value the geometry allows), in the unit of the field above it. */
export interface LimitSlider {
  value: number;
  min: number;
  max: number;
  /** The step of the arrow keys and of the values the pointer lands on (one digit of the shown precision). */
  step: number;
  /** The accessible name of the knob ("Radius"). */
  ariaLabel: string;
  /** The value as words for a screen reader ("17,07 mm"). */
  valueText: string;
  /** Every move of the knob (pointer or keys): the field above takes the value, the preview follows. */
  onChange: (value: number) => void;
  /** The track waits (dashed, no knob): the end is not known yet, or not at all. */
  disabled?: boolean;
  /** The warning-coloured stop at the right end marks the largest possible value; absent where the end is only a sensible bound. */
  maxStop?: boolean;
}

/** A value of a `limit` row the user can take with a click ("max. 17,07 mm"): its words, its tooltip and what the click does. */
export interface LimitValue {
  text: string;
  tip: string;
  onTake: () => void;
  testId?: string;
}

/** The words of one text row of a `limit` row, in the order they stand. */
export interface LimitLineTexts {
  lead?: string;
  min?: string;
  max?: string;
  note?: string;
  detail?: string;
}

/**
 * The two rows under a value field that tell how far the value can go: the slider row and the text row with "max. 17,07 mm ·
 * Kante 3 begrenzt", both in the column of the fields (the column of the names stays empty). The rows keep the same room in every state (the
 * maximum being computed, known, not determined), so nothing moves when the answer comes. Without `slider` only the text row is drawn (a pair of
 * fields shares one maximum and gets no slider).
 */
export interface LimitFieldSpec extends FieldBase {
  type: "limit";
  slider?: LimitSlider;
  /** The largest value (a button that takes it), the smallest where the value can go below zero ("min. −6,20 mm"). */
  max?: LimitValue;
  min?: LimitValue;
  /** Muted words at the start of the text row that say which of several values of the field above the row is about ("Seite 2"). */
  lead?: string;
  /** Muted words in place of the values ("Maximum wird berechnet …", "max. nicht ermittelt"). */
  note?: string;
  /** After the values or the note, behind a dot: the place that sets the limit ("Kante 3 begrenzt") or why there is none ("Zeitgrenze erreicht"). */
  detail?: string;
  /** The detail is the place that sets the limit: hovering it marks the place in the view. */
  onDetailHover?: (hover: boolean) => void;
  /** The detail stands out (the place is marked in the view right now). */
  detailHot?: boolean;
  /** The longest lines the row can show, in the active language: the text row is as tall as the tallest of them from the start (invisible copies). */
  reserve?: readonly LimitLineTexts[];
  testId?: string;
}

/** A check box with its text, in its own row. */
export interface CheckFieldSpec extends FieldBase {
  type: "check";
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  testId?: string;
  /** Shown but not changeable (the choice does not apply to the function in its present kind): dimmed, and `tip` says why. */
  disabled?: boolean;
  /** A hint on hover and keyboard focus of the check box; absent: none. */
  tip?: string;
}

/**
 * What the step does with its result: new body, join, and the values a kind may switch on (cut, intersect). A step that makes no body of its
 * own (a combine) types the field with `TargetOperation` (OperationFieldSpec<TargetOperation>): its `value` and the argument of its `onChange`
 * then cannot be newBody, and it offers only join, cut and intersect.
 */
export interface OperationFieldSpec<O extends FeatureOperation = FeatureOperation> extends Omit<FieldBase, "label"> {
  type: "operation";
  /** The name of the row; absent: the frame's own word. */
  label?: string;
  value: O;
  // A method, not a property of function type, so a field typed with fewer operations is also a field of the dialog (the list of fields is typed with all of them).
  onChange(operation: O): void;
  /** The operations this kind offers; the others are not shown. */
  available: readonly O[];
  /** Words of the kind where it says it differently; the frame's own words otherwise. */
  labels?: Partial<Record<O, string>>;
  /** A tooltip for an operation. */
  tips?: Partial<Record<O, string>>;
  /** The test ids are `<prefix>-new-body`, `-join`, `-cut`, `-intersect`. */
  testIdPrefix: string;
  /**
   * The bar stands under the name (stacked) and not beside it. Absent: from four operations on, as the bar of four is wider than the column beside a
   * name; a kind whose words are long says true, one whose words are short enough says false.
   */
  stacked?: boolean;
}

/**
 * The bodies a join, cut or intersect works on: a join takes one (a bar to choose from), a cut and an intersect take one or more (a check box
 * per body). The rules of the choice are in targets.ts; the step stores the first body as `body` and the others as `moreTargets`.
 */
export interface TargetsFieldSpec extends FieldBase {
  type: "targets";
  /** What the step does; it decides whether one or several bodies can be chosen. */
  operation: Exclude<FeatureOperation, "newBody">;
  ariaLabel: string;
  /** The bodies on offer: those earlier steps make. */
  options: readonly { id: string; name: string }[];
  /** The ids of the chosen bodies, in the order of the choice. */
  chosen: readonly string[];
  onChange: (ids: readonly string[]) => void;
  /** Shown while there is no body to choose from; its test id. */
  empty: { text: string; testId?: string };
  /** The test ids are `<prefix>-<body id>`. */
  testIdPrefix: string;
}

/**
 * One set of a `sets` field: a band of the dialog with its own rows (its edges, its value) under a name. The rows are the same fields every dialog
 * has, so the kind builds a set from the standard rows and the frame draws it with the standard look; only a set inside a set is not possible.
 */
export interface SetSpec {
  /** Unique among the sets of the field; the test id of the band is `<field test id>-set-<id>`. */
  id: string;
  /** The name of the band ("Satz 1"). */
  title: string;
  /** The rows of the set in the order they are drawn. Their ids are unique in the whole dialog, the sets' rows included. */
  fields: readonly SetRowSpec[];
  /** Present: the band offers a button to take the set out (the kind leaves it out for the last set, which stays). */
  onRemove?: () => void;
  /**
   * Present: the title is a button that makes this set the one the next click in the view picks for, as `PickFieldSpec.onActivate` does for a
   * single field; `active` marks it. Only drawn here, which set is active and what a click does is the command's business.
   */
  onActivate?: () => void;
  active?: boolean;
}

/**
 * A list of sets, each with its own rows (the edges of a fillet and their radius, the edges of a chamfer with their kind and distances), and a
 * button to add one more. It is a row of its own kind: the whole width of the dialog, no name on the left (`label` names the group for screen
 * readers). The kind owns what the sets mean and what the buttons do; the frame draws the bands and keeps every row's room.
 */
export interface SetsFieldSpec extends FieldBase {
  type: "sets";
  sets: readonly SetSpec[];
  /** The button under the last set. `label` absent: the frame's own word. */
  add: { onAdd: () => void; label?: string; disabled?: boolean; tip?: string };
  /** The words of the button that takes a set out; absent: the frame's own word. */
  removeLabel?: string;
  testId?: string;
}

/** The fields a set may hold: every kind of field but a list of sets. */
export type SetRowSpec = Exclude<FieldSpec, SetsFieldSpec>;

export type FieldSpec = SetsFieldSpec | LimitFieldSpec | NumberFieldSpec | PairFieldSpec | ColumnsSpec | HeadingSpec | TextFieldSpec | PickFieldSpec | ChoiceFieldSpec | SelectFieldSpec | BrowseFieldSpec | ValueRowSpec | CheckFieldSpec | OperationFieldSpec | TargetsFieldSpec;

/**
 * "As a new component": the body the step makes gets a component of its own. The frame draws it at the same place in every dialog, directly under the
 * row of the result, or as the last row where the dialog has none; the name beside the check box keeps its room while it is not shown.
 */
export interface NewComponentSpec {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The result of the step makes no new body, or the step is not new: the check box is dimmed, unticked, and `tip` says why. */
  disabled: boolean;
  tip: string;
  name: string;
  onName: (name: string) => void;
  /** What is wrong with the name, in the message line of the dialog; OK waits until it is right. Null: nothing. */
  problem: string | null;
  /** What the message line says while the box is ticked and nothing is wrong: where the component is made. */
  hint: string;
  /** Every text of the two above, for the room of the message (FeatureDialog, messageReserve). */
  reserve: readonly string[];
}

/** The message of the dialog: it has two lines of room from the start, so a hint, a problem or nothing never moves a row. */
export interface DialogMessage {
  text: string;
  /** A problem: red text and `data-invalid`. */
  problem: boolean;
}
