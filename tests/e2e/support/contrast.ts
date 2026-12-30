// Real contrast of what is painted: the colour of an element's text (or border) composited over the real backgrounds behind it, read with
// getComputedStyle in the page, as ratios by the WCAG formula. Used by the contrast specs of the sketch tools.
import type { Page } from "@playwright/test";

export interface ContrastTarget {
  /** What is measured, for the message. */
  name: string;
  /** CSS selector of the element whose text colour is measured. */
  selector: string;
  /** Measure the element's border colour instead of its text colour. */
  border?: boolean;
  /** Measure the outline (the ring of the focus) against what lies behind the element, because it is drawn outside of it. */
  outline?: boolean;
  /** The ratio the pair needs: 4.5 for text, 3 for parts of the interface; the high-contrast theme asks for more (see needed). */
  need: number;
  /** Take the pair into the report only (disabled controls are exempt from WCAG 1.4.3), it is not asserted. */
  reportOnly?: boolean;
}

export interface ContrastResult {
  name: string;
  ratio: number;
  need: number;
  foreground: string;
  background: string;
  reportOnly: boolean;
}

/** Reads the pairs in the page. A target that is not on the page is an error of the test, never skipped. */
export function readContrast(page: Page, targets: ContrastTarget[]): Promise<ContrastResult[]> {
  return page.evaluate((list): ContrastResult[] => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d canvas");
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    const backgroundOf = (el: Element): Rgba => {
      let acc: Rgba = [0, 0, 0, 0];
      for (let node: Element | null = el; node; node = node.parentElement) {
        acc = over(acc, parse(getComputedStyle(node).backgroundColor));
        if (acc[3] >= 0.999) return acc;
      }
      return over(acc, [255, 255, 255, 1]);
    };
    const opacityOf = (el: Element): number => {
      let o = 1;
      for (let node: Element | null = el; node; node = node.parentElement) o *= Number(getComputedStyle(node).opacity);
      return o;
    };
    const lum = (c: Rgba): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: Rgba, b: Rgba): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    return list.map((t) => {
      const el = document.querySelector(t.selector);
      if (!el) throw new Error(`contrast target missing: ${t.name} (${t.selector})`);
      // Behind the element: its own background if it has one, else what lies behind it (the ancestors).
      const bg = backgroundOf(t.outline ? (el.parentElement ?? el) : el);
      const style = getComputedStyle(el);
      if (t.outline && (style.outlineStyle === "none" || parseFloat(style.outlineWidth) < 2)) throw new Error(`no outline: ${t.name} (${t.selector})`);
      const fgCss = t.outline ? style.outlineColor : t.border ? style.borderTopColor : style.color;
      const fg = parse(fgCss);
      // The element's own opacity (a disabled control is dimmed that way) lowers the ink, not the ground.
      fg[3] *= opacityOf(el);
      const top = over(fg, bg);
      return { name: t.name, ratio: ratio(top, bg), need: t.need, foreground: hex(top), background: hex(bg), reportOnly: t.reportOnly === true };
    });
  }, targets);
}
