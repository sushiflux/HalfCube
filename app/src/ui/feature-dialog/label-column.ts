// The column of the row names of a function dialog. It is 78 px (LABEL_WIDTH), and a name made of one word that cannot break and is wider than that
// ("Werkzeugkörper" is 93 px in German) would run out of its column into the control beside it. The frame therefore measures the names once they are
// drawn, with the real font, and widens the column of that one dialog to the widest of them (up to MAX_LABEL_WIDTH: a pair of number fields still has
// to fit beside it). Names that can break (at a space, a hyphen or a soft hyphen) never ask for more than 78 px, so they change nothing.
//
// The column only ever grows while the dialog is open: a name that comes and goes with a mode of the function (a row that is not drawn in the other
// mode) must not make the controls jump back and forth, and a message never changes a name, so nothing else moves either way.
import { useLayoutEffect, type RefObject } from "react";
import { LABEL_COLUMN_VAR, LABEL_WIDTH } from "./fields.tsx";

/** The widest the column of the names may become, in px: the 112 px fields of a pair, the gap between the columns and the padding of the window leave this much. */
export const MAX_LABEL_WIDTH = 104;

/** The column that holds every name: the widest name (px, as measured), rounded up, between the least and the most the window allows; never narrower than before. */
export function labelColumnWidth(measured: readonly number[], current: number = LABEL_WIDTH): number {
  const widest = measured.reduce((a, b) => Math.max(a, b), 0);
  const have = Math.max(LABEL_WIDTH, current);
  // A name that fits the column it has changes nothing. A hair of room for one that does not: a measured width is a fraction, and a box of exactly that
  // width clips the last pixel of the glyph on some screens.
  return widest <= have ? have : Math.min(MAX_LABEL_WIDTH, Math.ceil(widest + 0.5));
}

/** The width of the text of one name as drawn (the widest line of it, so a name that broke at a hyphen reports its longest piece). */
function textWidth(label: HTMLElement): number {
  const range = label.ownerDocument.createRange();
  range.selectNodeContents(label);
  return range.getBoundingClientRect().width;
}

/**
 * Widens the column of the names of the dialog under `host` when a name needs it. `key` changes when the names change (another mode, another
 * language); the measure also runs again when the fonts have finished loading, because the width of a word depends on them.
 */
export function useLabelColumn(host: RefObject<HTMLElement | null>, key: string): void {
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => {
      const current = Number.parseFloat(el.style.getPropertyValue(LABEL_COLUMN_VAR)) || LABEL_WIDTH;
      const names = [...el.querySelectorAll<HTMLElement>("[data-row-label]")];
      const next = labelColumnWidth(names.map(textWidth), current);
      if (next !== current) el.style.setProperty(LABEL_COLUMN_VAR, `${next}px`);
    };
    measure();
    let alive = true;
    void document.fonts?.ready.then(() => alive && measure());
    return () => {
      alive = false;
    };
  }, [host, key]);
}
