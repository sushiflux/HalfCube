// Keeps the tools of the body tab in one row: where the words of a language need more than the width of the window, buttons move into the menu of their group
// until the row fits. The group "Baugruppe" gives first, then the others from the last to the first; in a group the button with the highest rank goes first, and
// a group always keeps one button. With room enough nothing moves. The widths are measured once, with every button in the row, and only the arithmetic runs again
// when the window changes its width, so the result depends on the width alone and not on where it came from. Pure; Toolbar.tsx measures and draws.
import type { GroupLayout, ToolbarGroupId, ToolView } from "./toolbar-types.ts";

/** The measured widths in CSS px: every button by the id of its tool, and the bare name of every group. */
export interface RowWidths {
  readonly buttons: ReadonlyMap<string, number>;
  readonly names: ReadonlyMap<string, number>;
}

/** What a group is made of besides its buttons and its name (the classes of Group and GroupMenu in Toolbar.tsx). */
export const BUTTON_GAP_PX = 1;
/** The room on the right of a group. */
export const GROUP_PADDING_PX = 8;
/** The divider and the room after it, between two groups. */
export const GROUP_DIVIDER_PX = 9;
/** The gap and the chevron after the name of a group with a menu. */
export const MENU_CHEVRON_PX = 14;

/** The group that gives its buttons first. */
const FIRST: ToolbarGroupId = "assembly";

function groupWidth(group: GroupLayout, widths: RowWidths): number {
  const buttons = group.buttons.reduce((sum, view) => sum + (widths.buttons.get(view.id) ?? 0), 0) + (group.buttons.length - 1) * BUTTON_GAP_PX;
  return Math.max(buttons, (widths.names.get(group.id) ?? 0) + (group.menu.length > 0 ? MENU_CHEVRON_PX : 0)) + GROUP_PADDING_PX;
}

/** How wide the groups are side by side. */
export function rowWidth(groups: readonly GroupLayout[], widths: RowWidths): number {
  return groups.reduce((sum, group) => sum + groupWidth(group, widths), 0) + Math.max(0, groups.length - 1) * GROUP_DIVIDER_PX;
}

const byRank = (a: ToolView, b: ToolView): number => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The groups as they fit into a row of this width. Where even one button per group is too much, the row has to wrap. */
export function fitGroups(groups: readonly GroupLayout[], widths: RowWidths, room: number): readonly GroupLayout[] {
  const out = [...groups];
  const giving = [...groups.keys()].reverse().sort((a, b) => Number(groups[b]!.id === FIRST) - Number(groups[a]!.id === FIRST));
  for (const i of giving) {
    while (rowWidth(out, widths) > room && out[i]!.buttons.length > 1) {
      const group = out[i]!;
      const last = group.buttons.at(-1)!;
      out[i] = { ...group, buttons: group.buttons.slice(0, -1), menu: [...group.menu, last].sort(byRank) };
    }
  }
  return out;
}
