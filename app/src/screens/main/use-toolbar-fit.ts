// Measures the tool row of the body tab and gives its groups as they fit (toolbar-fit.ts). The row is drawn once with every button, measured and drawn again as it
// fits, all before the browser paints, so nothing flickers; a new width of the window is taken in the same way, without measuring again.
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { fitGroups, type RowWidths } from "./toolbar-fit.ts";
import type { GroupLayout } from "./toolbar-types.ts";

interface Measured {
  /** The words of the row that were measured. */
  readonly key: string;
  /** The scale of the screen: glyphs are not exactly as wide at another one. */
  readonly scale: number;
  readonly widths: RowWidths;
}

function measure(row: HTMLElement): RowWidths {
  const widthsOf = (attribute: string): Map<string, number> =>
    new Map(Array.from(row.querySelectorAll<HTMLElement>(`[${attribute}]`), (el) => [el.getAttribute(attribute)!, el.getBoundingClientRect().width]));
  return { buttons: widthsOf("data-row-tool"), names: widthsOf("data-row-name") };
}

function roomOf(row: HTMLElement): number {
  const style = getComputedStyle(row);
  // What stands in the row besides the groups (the workspace button) keeps its width; the groups share the rest.
  const fixed = Array.from(row.querySelectorAll<HTMLElement>(":scope > [data-row-fixed]"), (el) => {
    const own = getComputedStyle(el);
    return el.getBoundingClientRect().width + parseFloat(own.marginLeft) + parseFloat(own.marginRight);
  }).reduce((sum, width) => sum + width, 0);
  return row.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - fixed;
}

/** Whether what the row shows now is as wide as it was measured (a font that arrives late changes that). */
const stillRight = (row: HTMLElement, { widths }: Measured): boolean => {
  const now = measure(row);
  return (["buttons", "names"] as const).every((k) => [...now[k]].every(([id, width]) => Math.abs(width - (widths[k].get(id) ?? 0)) < 0.1));
};

/** `groups` with every button in the row; null while the row holds something else (a sketch). */
export function useToolbarFit(row: RefObject<HTMLElement | null>, groups: readonly GroupLayout[] | null, wordsOf: (group: GroupLayout) => string): readonly GroupLayout[] | null {
  const [room, setRoom] = useState(Infinity);
  const [measured, setMeasured] = useState<Measured | null>(null);
  const last = useRef<Measured | null>(null);
  const on = groups !== null;
  const key = groups ? JSON.stringify(groups.map((g) => [g.id, wordsOf(g), g.buttons.map((b) => [b.id, b.label])])) : "";
  const known = measured?.key === key ? measured.widths : null;

  // The observer answers in the frame it starts in and in every frame with another width, after the layout and before the picture is painted.
  useLayoutEffect(() => {
    const el = row.current;
    if (!on || !el) return;
    // The full row, its widths and the row as it fits, in one go: nothing between them is ever painted.
    const measureAgain = (): void => {
      flushSync(() => setMeasured(null));
      last.current = { key, scale: window.devicePixelRatio, widths: measure(el) };
      flushSync(() => {
        setMeasured(last.current);
        setRoom(roomOf(el));
      });
    };
    const observer = new ResizeObserver(() => {
      if (last.current?.key !== key || last.current.scale !== window.devicePixelRatio) measureAgain();
      else flushSync(() => setRoom(roomOf(el)));
    });
    const onFonts = (): void => {
      if (last.current?.key === key && !stillRight(el, last.current)) measureAgain();
    };
    observer.observe(el);
    document.fonts.addEventListener("loadingdone", onFonts);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", onFonts);
    };
  }, [on, key, row]);

  return useMemo(() => (groups && known ? fitGroups(groups, known, room) : groups), [groups, known, room]);
}
