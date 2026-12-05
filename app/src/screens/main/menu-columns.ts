// How the menu under a tool group's name is laid out: its families (sections, separated by a thin line) stand in as few columns as the
// window's height asks for, so a menu of 28 entries is a calm block next to its button instead of a list taller than the window. A family
// is never split between two columns, the order is kept (down the first column, then down the next), and the columns are balanced.
// A window so low that even the most columns do not fit leaves the rest to the menu itself: it is limited to its room and scrolls inside.
// Pure, tested in Node.

/** Heights in CSS px of what a menu draws (see MenuItem and MenuSeparator in ui/FloatingMenu.tsx). */
export const MENU_ENTRY_PX = 32;
/** An entry with a second line (the reason a tool cannot be used). */
export const MENU_ENTRY_WITH_HINT_PX = 46;
export const MENU_SEPARATOR_PX = 9;
/** The border and the padding of the menu box, top and bottom together. */
export const MENU_BOX_PX = 10;
/** The width of one column: the longest tool names stand on one line in it. */
export const MENU_COLUMN_PX = 296;
/** No menu is wider than this many columns. */
export const MENU_MAX_COLUMNS = 3;

/** What the layout needs to know of an entry. */
export interface MenuEntryInfo {
  hint: boolean;
}

/** The height of a family: its entries and nothing around it. */
export function sectionHeight(section: readonly MenuEntryInfo[]): number {
  return section.reduce((sum, entry) => sum + (entry.hint ? MENU_ENTRY_WITH_HINT_PX : MENU_ENTRY_PX), 0);
}

/** The height of a column of families, separators included. */
export function columnHeight(sections: readonly (readonly MenuEntryInfo[])[]): number {
  return sections.reduce((sum, section) => sum + sectionHeight(section), 0) + Math.max(0, sections.length - 1) * MENU_SEPARATOR_PX;
}

/** The columns (each a run of whole sections) of the least height at which `count` columns hold all heights; `cap` is that height. */
function pack(heights: readonly number[], count: number): number[] {
  const total = heights.reduce((a, b) => a + b, 0) + Math.max(0, heights.length - 1) * MENU_SEPARATOR_PX;
  let lo = Math.max(...heights, 0);
  let hi = total;
  const columnsAt = (cap: number): number[] => {
    const starts = [0];
    let used = 0;
    heights.forEach((h, i) => {
      const next = used === 0 ? h : used + MENU_SEPARATOR_PX + h;
      if (used > 0 && next > cap) {
        starts.push(i);
        used = h;
      } else {
        used = next;
      }
    });
    return starts;
  };
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (columnsAt(mid).length <= count) hi = mid;
    else lo = mid + 1;
  }
  return columnsAt(lo);
}

/**
 * The families spread over columns. `room` is the height the menu may have (its box included), `maxColumns` the widest it may be: the
 * fewest columns whose tallest column fits in `room`, and when none does the most columns. Every column is a list of whole families.
 */
export function menuColumns<T extends MenuEntryInfo>(sections: readonly (readonly T[])[], room: number, maxColumns: number = MENU_MAX_COLUMNS): T[][][] {
  if (sections.length === 0) return [];
  const heights = sections.map(sectionHeight);
  const most = Math.max(1, Math.min(maxColumns, sections.length));
  let starts: number[] = [0];
  for (let count = 1; count <= most; count++) {
    starts = pack(heights, count);
    if (MENU_BOX_PX + columnsTallest(sections, starts) <= room) break;
  }
  return starts.map((from, i) => sections.slice(from, starts[i + 1] ?? sections.length).map((section) => [...section]));
}

function columnsTallest(sections: readonly (readonly MenuEntryInfo[])[], starts: readonly number[]): number {
  return Math.max(...starts.map((from, i) => columnHeight(sections.slice(from, starts[i + 1] ?? sections.length))));
}
