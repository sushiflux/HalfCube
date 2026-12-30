// What the drawing workspace needs measured besides the shared function (scripts/i18n/text-room-measure.ts), which sees only HTML text that an ancestor
// hides: text that sticks out of its button or field without being hidden, two texts on top of each other, a placeholder or a chosen entry that its field
// cannot show, the tooltips (drawn by CSS, no text node) and the sheet, an SVG whose lines are shortened by the program itself. Every function here is sent
// to the page as it is, so it uses nothing from outside itself.
import type { CutText } from "../../../scripts/i18n/text-room-measure.ts";

/** Runs in the page: everything outside the sheet. */
export function looseTexts(): CutText[] {
  const found: CutText[] = [];
  const modal = [...document.querySelectorAll("dialog[open], [role=dialog][aria-modal=true], [role=alertdialog]")].at(-1);
  const seen = (el: Element): boolean => !el.closest("script,style,svg,[aria-hidden=true],.sr-only") && (!modal || modal.contains(el)) && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const placeOf = (el: Element): string => {
    const path: string[] = [];
    for (let up: Element | null = el; up && path.length < 3; up = up.parentElement) {
      const id = up.getAttribute("data-testid");
      if (id) path.push(id);
    }
    const index = [...(el.parentElement?.children ?? [])].indexOf(el);
    return `${path.join(" < ") || "?"} ${el.tagName.toLowerCase()}:${index}`;
  };
  const add = (reason: string, el: Element, text: string, r: DOMRect | { left: number; top: number; width: number; height: number }) =>
    found.push({ reason, place: placeOf(el), text: text.slice(0, 90), box: { x: r.left, y: r.top, width: r.width, height: r.height } });

  const boxed = (el: Element, style: CSSStyleDeclaration): boolean => {
    if (el.matches("button,input,select,textarea,[role=option],[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=tab]")) return true;
    if (parseFloat(style.borderLeftWidth) > 0 && parseFloat(style.borderRightWidth) > 0) return true;
    return style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
  };

  interface Seen {
    el: Element;
    text: string;
    layer: Element;
    rects: { left: number; top: number; right: number; bottom: number }[];
  }
  const texts: Seen[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.textContent ?? "").trim();
    const parent = node.parentElement;
    if (text === "" || !parent || !seen(parent)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    if (rects.length === 0) continue;
    const left = Math.min(...rects.map((r) => r.left)), right = Math.max(...rects.map((r) => r.right));
    const top = Math.min(...rects.map((r) => r.top)), bottom = Math.max(...rects.map((r) => r.bottom));

    // Sticking out of the nearest thing that is drawn as a box.
    for (let el: Element | null = parent; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.display === "inline" || style.display === "contents") continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 1.5 || r.height <= 1.5) break;
      if (boxed(el, style)) {
        // A box that scrolls or hides is the business of the shared function.
        if (style.overflowX === "visible" && (right > r.right + 1.5 || left < r.left - 1.5)) add("sticks out sideways", parent, text, { left, top, width: right - left, height: bottom - top });
        else if (style.overflowY === "visible" && (bottom > r.bottom + 5 || top < r.top - 5)) add("sticks out above or below", parent, text, { left, top, width: right - left, height: bottom - top });
        break;
      }
      if (style.overflowX !== "visible" || style.overflowY !== "visible") break;
      if (style.position === "fixed" || style.position === "absolute") break;
    }

    // What is really seen of it, for the comparison with other texts: nothing that is scrolled out of sight.
    let layer: Element = document.body;
    let visible = rects.map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
    for (let el: Element | null = parent; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.overflowX !== "visible" || style.overflowY !== "visible") {
        const r = el.getBoundingClientRect();
        visible = visible.map((v) => ({ left: Math.max(v.left, r.left), top: Math.max(v.top, r.top), right: Math.min(v.right, r.right), bottom: Math.min(v.bottom, r.bottom) })).filter((v) => v.right > v.left && v.bottom > v.top);
      }
      if (layer === document.body && (style.position === "fixed" || style.position === "absolute" || el.matches("dialog,[role=dialog],[role=menu]"))) layer = el;
    }
    texts.push({ el: parent, text, layer, rects: visible });
  }

  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i]!, b = texts[j]!;
      if (a.layer !== b.layer || a.el === b.el) continue;
      const hit = a.rects.some((p) => b.rects.some((q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 5));
      const p = a.rects[0];
      if (hit && p) add("written over another text", a.el, `${a.text} / ${b.text}`, { left: p.left, top: p.top, width: p.right - p.left, height: p.bottom - p.top });
    }
  }

  const canvas = document.createElement("canvas").getContext("2d")!;
  for (const field of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select")) {
    if (!seen(field) || (field instanceof HTMLInputElement && !["text", "number", "search", ""].includes(field.type))) continue;
    const style = getComputedStyle(field);
    const words = field instanceof HTMLSelectElement ? (field.selectedOptions[0]?.text ?? "") : field.value || field.placeholder;
    // A textarea wraps its value, and what someone typed into a field may be longer than the field (it scrolls): only texts of the program count.
    const typed = field instanceof HTMLInputElement && field.value !== "" && !field.readOnly;
    if (!words || typed || field instanceof HTMLTextAreaElement) continue;
    canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const room = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (field instanceof HTMLSelectElement ? 16 : 0);
    const value = field instanceof HTMLInputElement && field.value !== "";
    if (canvas.measureText(words).width > room + 1.5) add(value ? "value longer than its field" : "longer than its field", field, words, field.getBoundingClientRect());
  }

  const page = document.documentElement;
  if (page.scrollWidth > page.clientWidth + 1) add("window wider than the screen", document.body, `${page.scrollWidth} px`, { left: page.clientWidth - 4, top: 0, width: 4, height: page.clientHeight });
  return found;
}

/** Runs in the page: the tooltip of one element (ui/tip.css), after the pointer came over it. */
export function tipProblem(element: Element): CutText | null {
  const host = element as HTMLElement;
  const text = host.dataset["tip"] ?? "";
  if (text === "") return null;
  const style = getComputedStyle(host, "::after");
  if (style.display === "none" || style.content === "none") return null;
  const r = host.getBoundingClientRect();
  const frame = style.boxSizing === "border-box";
  const extraX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
  const extraY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
  const width = parseFloat(style.width) + (frame ? 0 : extraX);
  const height = parseFloat(style.height) + (frame ? 0 : extraY);
  const own = getComputedStyle(host);
  const fixed = style.position === "fixed";
  const moved = style.transform === "none" ? { m41: 0, m42: 0 } : new DOMMatrixReadOnly(style.transform);
  const x = parseFloat(style.left) + moved.m41 + (fixed ? 0 : r.left + parseFloat(own.borderLeftWidth));
  const y = parseFloat(style.top) + moved.m42 + (fixed ? 0 : r.top + parseFloat(own.borderTopWidth));
  if (![x, y, width, height].every(Number.isFinite)) return null;

  let reason: string | null = null;
  if (x < -1 || y < -1 || x + width > innerWidth + 1 || y + height > innerHeight + 1) reason = "tooltip outside the window";
  if (!reason && !fixed) {
    for (let el: Element | null = host.parentElement; el && el !== document.documentElement && !reason; el = el.parentElement) {
      const s = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if ((s.overflowX !== "visible" && (x < box.left - 1 || x + width > box.right + 1)) || (s.overflowY !== "visible" && (y < box.top - 1 || y + height > box.bottom + 1))) reason = "tooltip cut off";
      if (s.position === "fixed") break;
    }
  }
  if (!reason) {
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = `${style.fontWeight} ${style.fontSize} ${own.fontFamily}`;
    // A line breaks between words only, so one long word can be wider than the box.
    if (text.split(/\s+/).some((word) => canvas.measureText(word).width > width - extraX + 1.5)) reason = "word wider than the tooltip";
  }
  if (!reason) return null;
  const path: string[] = [];
  for (let up: Element | null = host.firstElementChild ?? host; up && path.length < 3; up = up.parentElement) {
    const id = up.getAttribute("data-testid");
    if (id) path.push(id);
  }
  return { reason, place: `${path.join(" < ") || "?"} tooltip`, text: text.slice(0, 90), box: { x: Math.max(0, x), y: Math.max(0, y), width, height } };
}

export interface SheetTexts {
  found: CutText[];
  /** The size of every text of the sheets by its place, to compare with the German sheet. */
  sizes: Record<string, { size: number; text: string }>;
}

/** Runs in the page: the sheets (also the pages of a parts list and the preview of the PDF). Measured in the millimetres of the paper, whatever the zoom. */
export function sheetTexts(): SheetTexts {
  const found: CutText[] = [];
  const sizes: SheetTexts["sizes"] = {};
  const modal = [...document.querySelectorAll("dialog[open], [role=dialog][aria-modal=true], [role=alertdialog]")].at(-1);
  const sheets = [...document.querySelectorAll<SVGSVGElement>('svg[data-testid="sheet-svg"]')].filter((svg) => !modal || modal.contains(svg));
  const seenContainers = new Map<string, number>();
  for (const svg of sheets) {
    const holder = svg.parentElement?.closest("[data-testid]")?.getAttribute("data-testid") ?? "?";
    const nth = seenContainers.get(holder) ?? 0;
    seenContainers.set(holder, nth + 1);
    const container = nth === 0 ? holder : `${holder} ${nth + 1}`;
    const matrix = svg.getScreenCTM();
    if (!matrix) continue;
    const back = matrix.inverse();
    const paper = svg.viewBox.baseVal;

    interface Line {
      x: number;
      from: number;
      to: number;
    }
    const uprights: Line[] = [];
    interface Written {
      place: string;
      text: string;
      x0: number;
      x1: number;
      y0: number;
      y1: number;
      client: DOMRect;
    }
    const written: Written[] = [];
    const counts = new Map<string, number>();
    for (const group of svg.querySelectorAll("g[data-owner]")) {
      const owner = group.getAttribute("data-owner")!;
      const id = group.getAttribute("data-id") ?? "";
      const name = `${owner}${id ? `:${id}` : ""}`;
      if (owner === "title" || owner === "table" || owner === "frame") {
        for (const path of group.querySelectorAll(":scope > path")) {
          const commands = (path.getAttribute("d") ?? "").match(/[MLCZ][^MLCZ]*/g) ?? [];
          let at: number[] = [0, 0];
          for (const command of commands) {
            const numbers = command.slice(1).trim().split(/[\s,]+/).map(Number);
            const next = numbers.slice(-2);
            if (command[0] === "L" && Math.abs(next[0]! - at[0]!) < 0.05) uprights.push({ x: next[0]!, from: Math.min(at[1]!, next[1]!), to: Math.max(at[1]!, next[1]!) });
            if (command[0] !== "Z") at = next;
          }
        }
      }
      for (const mark of group.querySelectorAll(":scope > g[transform]")) {
        const runs = [...mark.querySelectorAll("text")];
        if (runs.length === 0) continue;
        const i = counts.get(name) ?? 0;
        counts.set(name, i + 1);
        const place = `sheet ${container} ${name} #${i}`;
        const text = runs.map((run) => run.textContent ?? "").join(" ");
        const client = mark.getBoundingClientRect();
        const a = new DOMPoint(client.left, client.top).matrixTransform(back), b = new DOMPoint(client.right, client.bottom).matrixTransform(back);
        // The box of a letter is much higher than the letter: only its middle counts.
        const inset = (b.y - a.y) * 0.25;
        written.push({ place, text, x0: a.x, x1: b.x, y0: a.y + inset, y1: b.y - inset, client });
        sizes[place] = { size: parseFloat(runs[0]!.getAttribute("font-size") ?? "0"), text: text.slice(0, 90) };
      }
    }
    const add = (reason: string, w: Written, text = w.text) =>
      found.push({ reason, place: w.place, text: text.slice(0, 90), box: { x: w.client.left, y: w.client.top, width: w.client.width, height: w.client.height } });
    for (const w of written) {
      if (w.text.includes("…")) add("shortened on the sheet", w);
      const middle = (w.y0 + w.y1) / 2;
      if (uprights.some((l) => l.x > w.x0 + 0.4 && l.x < w.x1 - 0.4 && middle > l.from && middle < l.to)) add("runs out of its cell", w);
      if (w.x0 < -0.3 || w.x1 > paper.width + 0.3) add("runs off the paper", w);
    }
    for (let i = 0; i < written.length; i++) {
      for (let j = i + 1; j < written.length; j++) {
        const a = written[i]!, b = written[j]!;
        if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.6 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.6) add("written over another text on the sheet", a, `${a.text} / ${b.text}`);
      }
    }
  }
  return { found, sizes };
}
