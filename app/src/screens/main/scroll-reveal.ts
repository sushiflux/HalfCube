// Where to scroll a list so a row that lies outside its visible part shows up with some of the rows around it, instead of sitting flush at one edge
// (a new row at the end of a long group would otherwise show alone under the group's sticky head, its neighbours scrolled out of sight). Pure numbers.

export interface RevealInput {
  /** The top of the row inside the scrolled content. */
  rowTop: number;
  rowHeight: number;
  /** The list's current scroll position and the height of its visible part. */
  scrollTop: number;
  viewHeight: number;
  /** The height at the top that sticky heads cover. */
  headHeight: number;
}

/** The scroll position that puts the row in the middle of the part the heads leave free; null when the row is wholly visible already. */
export function scrollToReveal({ rowTop, rowHeight, scrollTop, viewHeight, headHeight }: RevealInput): number | null {
  const visibleTop = scrollTop + headHeight;
  const visibleBottom = scrollTop + viewHeight;
  if (rowTop >= visibleTop && rowTop + rowHeight <= visibleBottom) return null;
  const free = Math.max(0, viewHeight - headHeight);
  return Math.max(0, Math.round(rowTop + rowHeight / 2 - headHeight - free / 2));
}

/** Scrolls the nearest scrolling ancestor of `row` (the list) so the row shows with its neighbours; nothing when it is visible already. */
export function revealRow(row: HTMLElement): void {
  let list: HTMLElement | null = row.parentElement;
  while (list && !(list.scrollHeight > list.clientHeight && /auto|scroll/.test(getComputedStyle(list).overflowY))) list = list.parentElement;
  if (!list) return;
  const box = list.getBoundingClientRect();
  const to = scrollToReveal({
    rowTop: row.getBoundingClientRect().top - box.top + list.scrollTop,
    rowHeight: row.offsetHeight,
    scrollTop: list.scrollTop,
    viewHeight: list.clientHeight,
    headHeight: Number.parseFloat(getComputedStyle(row).scrollMarginTop) || 0,
  });
  if (to !== null) list.scrollTop = to;
}
