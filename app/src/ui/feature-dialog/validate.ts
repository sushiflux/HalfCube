// The rules a list of fields has to keep to be a dialog. They are mistakes in the code of a step kind, not user errors, so the frame throws
// at the first render and says which dialog and which rule, instead of drawing something half right.
import type { FieldSpec, NumberFieldSpec, PairCell, PairNode, SetsFieldSpec, TextFieldSpec } from "./types.ts";

/** The second column of a pair that is a node and no number field. */
export const isPairNode = (cell: PairCell | PairNode): cell is PairNode => cell.type === "node";

export const isNumberField = (field: FieldSpec): field is NumberFieldSpec => field.type === "length" || field.type === "angle" || field.type === "number";

export const isTextField = (field: FieldSpec): field is TextFieldSpec => field.type === "text";

/**
 * A row hidden on purpose that takes no room (`hidden` with `collapse`): it is not drawn at all. The bodies a join, cut or intersect works on are
 * always such a row while they are hidden: they belong to the choice of the result, which the user makes with one click on a bar, and a new
 * body (the start value) needs none, so the dialog is not left with an empty row above its buttons.
 */
export const isCollapsed = (field: FieldSpec): boolean => field.hidden === true && (field.collapse === true || field.type === "targets");

export const isSetsField = (field: FieldSpec): field is SetsFieldSpec => field.type === "sets";

/** Every field of the dialog in the order it is drawn, the rows inside the sets of a `sets` field included (each after its list). */
export function flattenFields(fields: readonly FieldSpec[]): FieldSpec[] {
  return fields.flatMap((field) => (isSetsField(field) ? [field, ...flattenFields(field.sets.flatMap((set) => set.fields))] : [field]));
}

/**
 * The fields that are there to be seen: like flattenFields, but the rows of a list of sets that is collapsed or hidden are left out with it (a hidden
 * list keeps its room unseen, and what it holds does not count while it is not shown).
 */
export function shownFields(fields: readonly FieldSpec[]): FieldSpec[] {
  return fields.flatMap((field) => {
    if (isCollapsed(field)) return [];
    return isSetsField(field) && field.hidden !== true ? [field, ...shownFields(field.sets.flatMap((set) => set.fields))] : [field];
  });
}

/** The number fields of a row: the field itself, or the two cells of a pair. */
const numberCells = (field: FieldSpec): readonly (NumberFieldSpec | PairCell)[] =>
  isNumberField(field) ? [field] : field.type === "pair" ? [field.first, ...(isPairNode(field.second) ? [] : [field.second])] : [];

/**
 * The id of the field the message of the dialog sits under: the one the step names (the last field when it names none), or, when that row is
 * collapsed and not drawn, the nearest drawn row above it, so the message never disappears with its row. Undefined when no row is drawn.
 */
export function messageHost(fields: readonly FieldSpec[], messageAfter?: string): string | undefined {
  const named = messageAfter === undefined ? fields.length - 1 : fields.findIndex((field) => field.id === messageAfter);
  for (let i = Math.min(named, fields.length - 1); i >= 0; i--) {
    const field = fields[i];
    if (field && !isCollapsed(field)) return field.id;
  }
  return undefined;
}

/** The id of the row "as a new component" stands under: the row of the result, else the last row; undefined in a dialog without rows. */
export const newComponentHost = (fields: readonly FieldSpec[]): string | undefined => (fields.find((field) => field.type === "operation") ?? fields.at(-1))?.id;

/** The one number field that takes the keyboard (primary), or undefined. */
export function primaryField(fields: readonly FieldSpec[]): NumberFieldSpec | undefined {
  return flattenFields(fields).filter(isNumberField).find((field) => field.primary === true);
}

/**
 * Throws for a field id used twice (the rows inside the sets count), a set id used twice in a list of sets, an option value used twice in a select,
 * more than one primary field, or a message placed under a field that is not there (it stands under a row of the dialog, not under one inside a set).
 */
export function checkFields(dialog: string, fields: readonly FieldSpec[], messageAfter?: string): void {
  const all = flattenFields(fields);
  const seen = new Set<string>();
  for (const field of all) {
    if (seen.has(field.id)) throw new Error(`The dialog "${dialog}" has the field "${field.id}" twice.`);
    seen.add(field.id);
  }
  for (const field of all) {
    if (!isSetsField(field)) continue;
    const sets = new Set<string>();
    for (const set of field.sets) {
      if (sets.has(set.id)) throw new Error(`The dialog "${dialog}" has the set "${set.id}" twice in the list "${field.id}".`);
      sets.add(set.id);
    }
  }
  for (const field of all) {
    if (field.type !== "select") continue;
    // An option value twice would make two entries of the list the same choice (and two rows of the list the same key).
    const values = new Set<string>();
    for (const option of field.options) {
      if (values.has(option.value)) throw new Error(`The dialog "${dialog}" has the option "${option.value}" twice in the select "${field.id}".`);
      values.add(option.value);
    }
  }
  const primaries = all.filter(isTextField).filter((field) => field.primary === true).length + all.flatMap(numberCells).filter((cell) => cell.primary === true).length;
  if (primaries > 1) throw new Error(`The dialog "${dialog}" has more than one primary field.`);
  if (messageAfter !== undefined && !fields.some((field) => field.id === messageAfter)) throw new Error(`The message of the dialog "${dialog}" is to stand under the field "${messageAfter}", which is not there.`);
}
