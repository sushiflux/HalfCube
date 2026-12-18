// Where the help card of a tool stands. Pure: the host measures the tool, its row or menu, the entries of the menu and the window, and gets the numbers back.
//   - a tool of the toolbar row: under the row, from the tool's left edge;
//   - an entry of a group menu, in this order of preference:
//       1. beside the whole menu (right of it, else left of it) at the height of the entry, with the little arrow on the entry;
//       2. above or below the whole menu, if the window has that much room, without an arrow;
//       3. no room anywhere (a menu of three columns in the smallest window): over the menu where it covers the fewest entries, never the hovered entry itself, without an arrow
//          (the card's title names the tool, and an arrow that points at some other entry would be wrong).
//     In every case the card stands entirely inside the window.

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where the card is seen from the tool: below the row, right or left of the menu; "free" is above, below or over the menu, with no arrow. */
export type CardSide = "below" | "right" | "left" | "free";

/** Where the card stands; the arrow sits on the edge that faces the tool. */
export interface CardPlace {
  left: number;
  top: number;
  /** Where the little arrow stands, from the card's top edge (right and left of a menu) or its left edge (below); null: no arrow (side "free"). */
  arrow: number | null;
  side: CardSide;
}

export const CARD_WIDTH = 280;
/** The tallest the card gets (its text and the clip unfolded); a card beside a menu is kept this far above the window's lower edge. */
export const CARD_HEIGHT_MAX = 330;
export const WINDOW_MARGIN = 8;
/** The room between a menu and the card beside it. */
export const MENU_GAP = 8;
const ARROW_EDGE = 14;

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));

/** Under the toolbar row of the tool, from the tool's left edge, kept inside the window. */
export function placeBelowRow(tool: Rect, row: Rect, window: { width: number }): CardPlace {
  const left = clamp(tool.left, WINDOW_MARGIN, window.width - CARD_WIDTH - WINDOW_MARGIN);
  const middle = (tool.left + tool.right) / 2 - left;
  return { left, top: row.bottom + 6, arrow: Math.round(clamp(middle, ARROW_EDGE, CARD_WIDTH - ARROW_EDGE)), side: "below" };
}

const intersects = (a: Rect, b: Rect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The card of an entry of a menu (see the top of the file). `entries` are all entries of the menu, for the fallback over the menu; without them the whole menu counts as one. */
export function placeBesideMenu(entry: Rect, menu: Rect, window: { width: number; height: number }, entries: readonly Rect[] = [menu]): CardPlace {
  const maxLeft = Math.max(WINDOW_MARGIN, window.width - CARD_WIDTH - WINDOW_MARGIN);
  const maxTop = Math.max(WINDOW_MARGIN, window.height - CARD_HEIGHT_MAX - WINDOW_MARGIN);
  const roomRight = window.width - WINDOW_MARGIN - (menu.right + MENU_GAP);
  const roomLeft = menu.left - MENU_GAP - WINDOW_MARGIN;

  // 1. Beside the menu, at the entry's height; the arrow points at the entry.
  if (roomRight >= CARD_WIDTH || roomLeft >= CARD_WIDTH) {
    const side: CardSide = roomRight >= CARD_WIDTH ? "right" : "left";
    const left = clamp(side === "right" ? menu.right + MENU_GAP : menu.left - MENU_GAP - CARD_WIDTH, WINDOW_MARGIN, maxLeft);
    const top = clamp(entry.top - 6, WINDOW_MARGIN, maxTop);
    const middle = (entry.top + entry.bottom) / 2 - top;
    // An arrow that cannot reach the entry (a window lower than the card) is left out rather than pointing elsewhere.
    const reaches = middle >= ARROW_EDGE && middle <= CARD_HEIGHT_MAX - ARROW_EDGE && top + middle >= entry.top && top + middle <= entry.bottom;
    return { left, top, arrow: reaches ? Math.round(middle) : null, side: reaches ? side : "free" };
  }

  // 2. Above or below the whole menu, if the tallest card fits there.
  const left = clamp(entry.left, WINDOW_MARGIN, maxLeft);
  const above = menu.top - MENU_GAP - CARD_HEIGHT_MAX;
  if (above >= WINDOW_MARGIN) return { left, top: above, arrow: null, side: "free" };
  const below = menu.bottom + MENU_GAP;
  if (below + CARD_HEIGHT_MAX + WINDOW_MARGIN <= window.height) return { left, top: below, arrow: null, side: "free" };

  // 3. Over the menu: the position inside the window that covers the fewest entries (then the least area, then nearest to the entry), never the hovered entry.
  const lefts = new Set<number>([WINDOW_MARGIN, maxLeft, clamp(entry.right + MENU_GAP, WINDOW_MARGIN, maxLeft), clamp(entry.left - MENU_GAP - CARD_WIDTH, WINDOW_MARGIN, maxLeft)]);
  for (let x = WINDOW_MARGIN; x <= maxLeft; x += 8) lefts.add(x);
  const tops = new Set<number>([WINDOW_MARGIN, maxTop, clamp(entry.top - 6, WINDOW_MARGIN, maxTop), clamp(entry.bottom + MENU_GAP, WINDOW_MARGIN, maxTop), clamp(entry.top - MENU_GAP - CARD_HEIGHT_MAX, WINDOW_MARGIN, maxTop)]);
  for (let y = WINDOW_MARGIN; y <= maxTop; y += 8) tops.add(y);
  const hovered: Rect = { left: entry.left - 2, top: entry.top - 2, right: entry.right + 2, bottom: entry.bottom + 2 };
  const near = { x: (entry.left + entry.right) / 2, y: (entry.top + entry.bottom) / 2 };
  let best: { left: number; top: number; cost: number } | null = null;
  for (const l of lefts) {
    for (const t of tops) {
      const card: Rect = { left: l, top: t, right: l + CARD_WIDTH, bottom: t + CARD_HEIGHT_MAX };
      let cost = intersects(card, hovered) ? 1e12 : 0;
      for (const e of entries) {
        const area = overlapArea(card, e);
        if (area > 0) cost += 1e6 + area;
      }
      cost += Math.hypot(l + CARD_WIDTH / 2 - near.x, t + CARD_HEIGHT_MAX / 2 - near.y) / 1000;
      if (best === null || cost < best.cost) best = { left: l, top: t, cost };
    }
  }
  return { left: best!.left, top: best!.top, arrow: null, side: "free" };
}

/** Whether the card stands clear of the menu (the normal case, and above or below it). */
export function clearsMenu(place: CardPlace, menu: Rect): boolean {
  return place.left + CARD_WIDTH <= menu.left || place.left >= menu.right || place.top + CARD_HEIGHT_MAX <= menu.top || place.top >= menu.bottom;
}
