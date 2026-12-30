// What the checks of the room for texts share: the measuring function that runs in the page and the form of the report. Used by text-room.mjs (the pages
// that open in a browser) and by the check of the drawing workspace in the program (tests/e2e/text-room).

export interface CutText {
  reason: string;
  /** Where, not what: it has to be the same in every language. */
  place: string;
  text: string;
  /** Where it lies in the window, for a picture that marks it. */
  box: { x: number; y: number; width: number; height: number };
}

/**
 * Runs in the page: every text that lies outside the box of an ancestor that hides what sticks out. `skip`: a selector of parts that are measured another way.
 * It is sent to the page as it is, so it uses nothing from outside itself.
 */
export function cutTexts(skip?: string): CutText[] {
  const found: CutText[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const SLACK = 1.5;
  // Behind an open dialog stands the main window, which is a page of its own here.
  const modal = [...document.querySelectorAll("dialog[open], [role=dialog][aria-modal=true], [role=alertdialog]")].at(-1);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? "").trim();
    const parent = node.parentElement;
    if (text === "" || !parent || parent.closest("script,style,[aria-hidden=true],.sr-only")) continue;
    if (modal && !modal.contains(parent)) continue;
    if (skip && parent.closest(skip)) continue;
    if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length === 0) continue;
    const box = { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)), top: Math.min(...rects.map((r) => r.top)), bottom: Math.max(...rects.map((r) => r.bottom)) };
    let reason: string | null = null;
    for (let el: HTMLElement | null = parent; el && el !== document.documentElement && !reason; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.display === "inline" || style.display === "contents") continue;
      const r = el.getBoundingClientRect();
      // A 1 px box is the usual way to hide a text from the eye and keep it for a screen reader.
      if (r.width <= 1.5 || r.height <= 1.5) break;
      const hides = (value: string) => value === "hidden" || value === "clip";
      const scrolls = (value: string) => value === "auto" || value === "scroll";
      if (hides(style.overflowX) && (box.right > r.right + SLACK || box.left < r.left - SLACK)) reason = style.textOverflow === "ellipsis" ? "ellipsis" : "cut sideways";
      // Half a line may stick out of a tight box without anything of the letters being lost.
      else if (hides(style.overflowY) && (box.bottom > r.bottom + 5 || box.top < r.top - 5)) reason = "cut below";
      if (scrolls(style.overflowX) && box.right > r.right + SLACK) reason = "needs sideways scrolling";
      // What scrolls out of view in a list is not cut off.
      if (scrolls(style.overflowY) || scrolls(style.overflowX)) break;
      if (style.position === "fixed") {
        if (!reason && (box.right > innerWidth + SLACK || box.left < -SLACK)) reason = "outside the window";
        break;
      }
    }
    if (!reason) continue;
    const path: string[] = [];
    for (let el: HTMLElement | null = parent; el && path.length < 3; el = el.parentElement) if (el.dataset["testid"]) path.push(el.dataset["testid"]);
    // The place, not the words: it has to be the same in both languages.
    const index = [...(parent.parentElement?.children ?? [])].indexOf(parent);
    found.push({ reason, place: `${path.join(" < ") || "?"} ${parent.tagName.toLowerCase()}:${index}`, text: text.slice(0, 90), box: { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top } });
  }
  return found;
}

/** A finding on a page, with the window width and the place of the page in the run. */
export interface PageFinding {
  order: number;
  width: number;
  /** The page or state it was seen on. */
  name: string;
  reason: string;
  place: string;
  text: string;
}

export type Place<T extends PageFinding> = T & { pages: string[] };

/** The same place comes back on many pages (the head of every dialog); it is named once, with the pages it was seen on. */
export function groupPlaces<T extends PageFinding>(results: readonly T[]): Place<T>[] {
  const places = new Map<string, Place<T>>();
  for (const f of [...results].sort((a, b) => a.order - b.order)) {
    const id = `${f.width} ${f.reason} ${f.place} ${f.text}`;
    const same = places.get(id);
    if (!same) places.set(id, { ...f, pages: [f.name] });
    else if (!same.pages.includes(f.name)) same.pages.push(f.name);
  }
  return [...places.values()];
}

export const placeLine = (f: Place<PageFinding>): string =>
  `${f.width} px  ${f.pages[0]}${f.pages.length > 1 ? ` and ${f.pages.length - 1} more` : ""}: ${f.reason}: "${f.text}" [${f.place}]`;
