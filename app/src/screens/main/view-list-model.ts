// The decisions behind the node "Ansichten" in the browser tree, as plain functions: which digit key holds which view, what the key
// picker says about a key, which entries the context menu of a view has, how arrow keys move over a grid of keys, and what is wrong
// with a name typed for a view. The components only draw what these return.
import type { NamedView } from "../../document/types.ts";
import { MAX_VIEW_NAME_LENGTH, viewNameIssue, type ViewKey } from "../../document/views.ts";
import type { RuleIssue } from "../../ui/rules.ts";

/** The digit keys in the order of the keyboard's digit row (1 to 9, then 0): the order of the strip and of the picker. */
export const STRIP_KEYS: readonly ViewKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

export interface KeySlot {
  key: ViewKey;
  /** The view that sits on the key, or null when the key is free. */
  view: NamedView | null;
  /** The camera stands on that view. */
  current: boolean;
}

/** One slot per digit key, in strip order. */
export function keySlots(views: readonly NamedView[], current: ReadonlySet<string>): KeySlot[] {
  return STRIP_KEYS.map((key) => {
    const view = views.find((v) => v.key === key) ?? null;
    return { key, view, current: view !== null && current.has(view.id) };
  });
}

export const usedKeyCount = (views: readonly NamedView[]): number => views.filter((v) => v.key !== null).length;

/** What the key picker says about the key under the pointer or the focus (a view that is being given a key is `viewId`). */
export type PickerNote =
  | { kind: "hint" }
  | { kind: "free"; key: ViewKey }
  | { kind: "own"; key: ViewKey }
  | { kind: "taken"; key: ViewKey; other: NamedView };

export function pickerNote(views: readonly NamedView[], viewId: string, key: ViewKey | null): PickerNote {
  if (key === null) return { kind: "hint" };
  const holder = views.find((v) => v.key === key);
  if (!holder) return { kind: "free", key };
  return holder.id === viewId ? { kind: "own", key } : { kind: "taken", key, other: holder };
}

export type ViewMenuAction = "jump" | "update" | "rename" | "assignKey" | "removeKey" | "delete";

export interface ViewMenuEntry {
  action: ViewMenuAction;
  /** Another entry group starts here: a separator is drawn above. */
  separatorAbove: boolean;
  /** Not available now; `reason` says why (the entry stays visible, greyed out, and the reason is its tooltip). */
  enabled: boolean;
  danger: boolean;
}

/** The entries of the context menu of one view. Jumping and updating need the 3D view; removing a key needs a key to remove. */
export function viewMenuEntries(view: NamedView, state: { hasCamera: boolean }): ViewMenuEntry[] {
  const entry = (action: ViewMenuAction, enabled = true, separatorAbove = false): ViewMenuEntry => ({ action, enabled, separatorAbove, danger: action === "delete" });
  return [
    entry("jump", state.hasCamera),
    entry("update", state.hasCamera),
    entry("rename", true, true),
    entry("assignKey"),
    entry("removeKey", view.key !== null),
    entry("delete", true, true),
  ];
}

/**
 * Where an arrow key moves on a grid of `count` cells laid out in rows of `columns` (the strip is one row, the picker has two of five).
 * Left and right step by one and stop at the ends, up and down jump a whole row, Home and End go to the first and the last cell.
 * Returns the same index when the key does not move anywhere.
 */
export function moveOnGrid(index: number, key: string, columns: number, count: number): number {
  const last = count - 1;
  switch (key) {
    case "ArrowLeft":
      return Math.max(0, index - 1);
    case "ArrowRight":
      return Math.min(last, index + 1);
    case "ArrowUp":
      return index - columns >= 0 ? index - columns : index;
    case "ArrowDown":
      return index + columns <= last ? index + columns : index;
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return index;
  }
}

/** The rule for a name typed into the inline rename, as a catalogue key plus parameters for the message (null: the name is fine). */
export function nameRuleIssue(name: string): RuleIssue | null {
  const issue = viewNameIssue(name);
  if (issue === "empty") return { key: "rules.required" };
  if (issue === "too_long") return { key: "rules.tooLong", params: { current: name.length, max: MAX_VIEW_NAME_LENGTH } };
  return null;
}

export interface Placement {
  left: number;
  top: number;
}

/**
 * Where a popover of the given size goes so that it lies inside the window: its top-left corner at `at` (the pointer of a context
 * menu, the lower left of the row a picker belongs to), pushed left when it would stick out on the right, and above `flipAbove` (the
 * upper edge of that row) when there is no room below.
 */
export function placePopover(at: { x: number; y: number }, flipAbove: number, size: { width: number; height: number }, win: { width: number; height: number }, margin = 8): Placement {
  const left = Math.max(margin, Math.min(at.x, win.width - size.width - margin));
  const fitsBelow = at.y + size.height + margin <= win.height;
  const top = fitsBelow ? at.y : Math.max(margin, flipAbove - size.height);
  return { left, top };
}
