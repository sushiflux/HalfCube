// What a spec for a translated interface looks at on the page by script, in the language the page shows:
//   - no raw key (main.title.settings) and no unfilled placeholder ({name}) in a text, a label or a tooltip,
//   - no words of another language left over (the German or English text of a key the language has translated, shown where its own text belongs),
//   - no text cut off by the box it stands in without a tooltip that gives it whole,
//   - no text that lies over another text,
//   - no text covered by something else that is not part of its own control.
// A state of the window is audited as a whole, or only its dialog, card or panel (`scope`): what lies behind a dialog is not looked at there.
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { textsOf, type LanguageId } from "./catalogues.ts";

interface Seen {
  /** Every text the user can read: text nodes, labels, tooltips, placeholders, with the box of the element it belongs to. */
  texts: { text: string; where: string }[];
  /** A text whose box reaches beyond a clipping ancestor, and what the tooltip of it says (null: none). */
  cut: { text: string; where: string; tip: string | null; x: number; y: number }[];
  /** Two texts whose lines lie over each other. */
  overlaps: { a: string; b: string; where: string }[];
  /** A text whose box has no width left at all: a neighbour that does not give way took the room (the name of a row beside a long tag). */
  noRoom: { text: string; where: string }[];
  /** A text that is broken into pieces of one or two letters per line: a box too narrow for its words. */
  squeezed: { text: string; where: string; lines: number }[];
  /** A text another element lies over (not one of its own ancestors or children). */
  covered: { text: string; by: string; where: string }[];
}

/** Everything the page shows inside the scope, read in the page. */
async function look(page: Page, scope: string | null): Promise<Seen> {
  return page.evaluate((scopeSelector) => {
    const root: Element = scopeSelector ? (document.querySelector(scopeSelector) ?? document.body) : document.body;
    const norm = (s: string): string => s.replace(/\s+/g, " ").trim();
    const describe = (el: Element): string => {
      const id = el.closest("[data-testid]")?.getAttribute("data-testid");
      return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ""}`;
    };
    const shown = (el: Element): boolean => {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    // The manual lives in a frame of its own (English in every language), the 3D view is a picture.
    const skip = (el: Element): boolean => el.closest("iframe, canvas, svg, [data-language-audit='skip']") !== null;

    type Rect = { left: number; top: number; right: number; bottom: number };
    /** The part of a rectangle that the boxes of the ancestors of `from` (itself included) leave: they clip along an axis unless it is overflow: visible. Null: nothing is left. */
    const clipped = (rect: Rect, from: Element | null): Rect | null => {
      let { left, top, right, bottom } = rect;
      for (let a: Element | null = from; a; a = a.parentElement) {
        const style = getComputedStyle(a);
        const x = style.overflowX !== "visible";
        const y = style.overflowY !== "visible";
        if (!x && !y) continue;
        const box = a.getBoundingClientRect();
        if (x) {
          left = Math.max(left, box.left + a.clientLeft);
          right = Math.min(right, box.left + a.clientLeft + a.clientWidth);
        }
        if (y) {
          top = Math.max(top, box.top + a.clientTop);
          bottom = Math.min(bottom, box.top + a.clientTop + a.clientHeight);
        }
      }
      return right > left && bottom > top ? { left, top, right, bottom } : null;
    };
    /** Whether at least half of a box can be seen: not scrolled away, not under the clip of an outer box, inside the window. */
    const inView = (box: DOMRect, from: Element | null, noWidth = false): boolean => {
      if (noWidth) {
        // A box without width is looked at through the first box around it that has some: that one has to be in sight.
        let wide: Element | null = from;
        while (wide && wide.getBoundingClientRect().width <= 2) wide = wide.parentElement;
        return wide !== null && inView(wide.getBoundingClientRect(), wide);
      }
      const seen = clipped({ left: Math.max(box.left, 0), top: Math.max(box.top, 0), right: Math.min(box.right, window.innerWidth), bottom: Math.min(box.bottom, window.innerHeight) }, from);
      return seen !== null && (seen.right - seen.left) * (seen.bottom - seen.top) >= 0.5 * box.width * box.height;
    };
    const texts: Seen["texts"] = [];
    const cut: Seen["cut"] = [];
    const lines: { rect: { left: number; top: number; right: number; bottom: number; width: number; height: number }; text: string; el: Element }[] = [];
    const covered: Seen["covered"] = [];
    const squeezed: Seen["squeezed"] = [];
    const noRoom: Seen["noRoom"] = [];

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = norm(node.nodeValue ?? "");
      const el = node.parentElement;
      if (text === "" || !el || skip(el) || el.closest("script, style, noscript")) continue;
      {
        // A box without width that is not there for a screen reader (those are absolute and one pixel) and not hidden on purpose.
        const style = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        if (box.width <= 2 && box.height > 0 && text.length >= 2 && style.position !== "absolute" && style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) !== 0 && inView(box, el, true)) noRoom.push({ text, where: describe(el) });
      }
      if (!shown(el)) continue;
      texts.push({ text, where: describe(el) });
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
      if (rects.length === 0) continue;
      if (rects.length >= 6 && text.length / rects.length < 3) squeezed.push({ text, where: describe(el), lines: rects.length });
      // What of each line can be seen: the line cut by every ancestor that clips (a scroll area shows only its window). A line mostly out of sight is not looked at.
      const visible = rects.flatMap((r) => {
        const seen = clipped(r, el);
        return seen !== null && (seen.right - seen.left) * (seen.bottom - seen.top) >= 0.5 * r.width * r.height ? [{ ...seen, width: seen.right - seen.left, height: seen.bottom - seen.top }] : [];
      });
      for (const r of visible) lines.push({ rect: r, text, el });

      // Cut off: the text goes beyond the box of an ancestor that clips (hidden, clip), more than a pixel on one side and with part of it still in.
      const union = range.getBoundingClientRect();
      for (let a: Element | null = el; a && a !== root.parentElement; a = a.parentElement) {
        const style = getComputedStyle(a);
        const clipX = style.overflowX === "hidden" || style.overflowX === "clip";
        if (!clipX) continue;
        // A box of a pixel or two is a text that is only there for a screen reader.
        if (a.clientWidth <= 2 || a.clientHeight <= 2) {
          // No width and not a screen reader text (those are absolute): the text has no room, the box beside it took it all.
          if (style.position !== "absolute" && a.clientWidth <= 2 && a.clientHeight > 2 && inView(a.getBoundingClientRect(), a, true) && !noRoom.some((n) => n.text === text && n.where === describe(el))) noRoom.push({ text, where: describe(el) });
          break;
        }
        const box = a.getBoundingClientRect();
        // The padding box: a border does not clip.
        const left = box.left + a.clientLeft;
        const top = box.top + a.clientTop;
        const right = left + a.clientWidth;
        const bottom = top + a.clientHeight;
        const inside = union.right > left && union.left < right && union.bottom > top && union.top < bottom;
        // A box of a pixel or two is a text that is only there for a screen reader. Cut at the side only: what is cut at the top or bottom of a box is scrolled.
        const over = union.left < left - 1 || union.right > right + 1;
        // What the person sees of this line: its middle part, the height that the boxes around leave (a row at the edge of a scrolled list is only half there).
        const middle = (Math.max(left, union.left) + Math.min(union.right, right)) / 2;
        const column = clipped({ left: middle - 0.5, right: middle + 0.5, top: union.top, bottom: union.bottom }, a);
        const upright = column !== null && column.bottom - column.top >= 0.5 * union.height;
        if (inside && over && upright && inView(box, a.parentElement)) {
          const holder = el.closest("[data-tip]") ?? a.closest("[data-tip]");
          const title = el.closest("[title]")?.getAttribute("title") ?? null;
          cut.push({ text, where: `${describe(el)} in ${describe(a)} [text ${Math.round(union.left)}..${Math.round(union.right)} x ${Math.round(union.top)}..${Math.round(union.bottom)}, box ${Math.round(left)}..${Math.round(right)} x ${Math.round(top)}..${Math.round(bottom)}, overflow ${style.overflowX}/${style.overflowY}]`, tip: holder?.getAttribute("data-tip") ?? title, x: (Math.max(left, union.left) + Math.min(union.right, right)) / 2, y: (union.top + union.bottom) / 2 });
          break;
        }
        // A box that scrolls sideways ends the question: what is scrolled out of sight is not cut off.
        if (style.overflowX === "auto" || style.overflowX === "scroll") break;
      }

      // Covered: the topmost element at the middle of the first line is not the text's element, a child or an ancestor of it.
      const first = visible[0];
      const x = first ? first.left + first.width / 2 : -1;
      const y = first ? first.top + first.height / 2 : -1;
      if (first && getComputedStyle(el).pointerEvents !== "none" && x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight) {
        const top = document.elementFromPoint(x, y);
        if (top && !el.contains(top) && !top.contains(el) && !(top.closest("button, label, a, [role]") && top.closest("button, label, a, [role]")?.contains(el))) {
          covered.push({ text, by: describe(top), where: describe(el) });
        }
      }
    }

    // Attributes the user reads: labels, tooltips, placeholders.
    for (const el of Array.from(root.querySelectorAll("[aria-label], [title], [data-tip], [placeholder]"))) {
      if (skip(el) || !shown(el)) continue;
      for (const name of ["aria-label", "title", "data-tip", "placeholder"]) {
        const value = el.getAttribute(name);
        if (value) texts.push({ text: norm(value), where: `${describe(el)}@${name}` });
      }
    }

    const overlaps: Seen["overlaps"] = [];
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const a = lines[i]!;
        const b = lines[j]!;
        if (a.el === b.el || (a.el.contains(b.el) && a.el.childNodes.length === 1)) continue;
        // A heading that sticks lies over the rows that scroll under it, by design.
        const sticky = (el: Element): boolean => el.closest("[data-sticky]") !== null || (() => { for (let e: Element | null = el; e; e = e.parentElement) if (getComputedStyle(e).position === "sticky") return true; return false; })();
        if (sticky(a.el) !== sticky(b.el)) continue;
        const w = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const h = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        // A third of the lower line: lines of text at normal spacing touch by a pixel or two, never by this much.
        if (w > 2 && h > Math.min(a.rect.height, b.rect.height) / 3) overlaps.push({ a: a.text, b: b.text, where: `${describe(a.el)} / ${describe(b.el)}` });
      }
    }
    return { texts, cut, overlaps, covered, squeezed, noRoom };
  }, scope);
}

/** The first-level names of the catalogue: a text that starts with one of these and a dot, and is nothing else, is a key that was shown instead of its text. */
const KEY_ROOTS = ["about", "app", "commands", "common", "credit", "dialog", "engineProblem", "engineWatch", "error", "expression", "featureDialog", "features", "files", "library", "loading", "main", "model", "rules", "settingsFile", "sketch", "steps", "theme", "updates", "viewport", "welcome"];
const RAW_KEY = new RegExp(`(^|[\\s("'])(${KEY_ROOTS.join("|")})\\.[a-zA-Z]+(\\.[a-zA-Z]+)*([\\s)"',.:;]|$)`);
const PLACEHOLDER = /\{[a-zA-Z]+\}|\bundefined\b|\[object Object\]|\bNaN\b/;

/** The words of the key of other languages that stand in the page where the language's own text belongs. */
async function foreign(language: LanguageId, texts: readonly string[]): Promise<string[]> {
  const own = await textsOf(language);
  const ownValues = new Set(Array.from(own.values()).map((v) => v.replace(/\s+/g, " ").trim()));
  const found: string[] = [];
  for (const other of ["de", "en"] as const) {
    const map = await textsOf(other);
    const differing = new Map<string, string>();
    for (const [key, value] of map) {
      const mine = own.get(key);
      const text = value.replace(/\s+/g, " ").trim();
      // A text with a placeholder, a very short one, one without letters, and one the language spells the same way (or lists as its own) are not evidence.
      if (mine === undefined || mine.replace(/\s+/g, " ").trim() === text || /\{\w+\}/.test(text) || text.length < 4 || !/\p{L}{3}/u.test(text) || ownValues.has(text)) continue;
      differing.set(text, key);
    }
    for (const seen of new Set(texts)) {
      const key = differing.get(seen);
      if (key !== undefined) found.push(`"${seen}" is the ${other.toUpperCase()} text of ${key}`);
    }
  }
  return found;
}

export interface AuditOptions {
  language: LanguageId;
  /** What the state is, for the message. */
  what: string;
  /** A selector for the dialog, card or panel that is looked at alone; the whole page when absent. */
  scope?: string;
  /** Texts the user wrote (names of parts, files, ...) that are allowed to stand in any language. */
  own?: readonly string[];
  /** Places (test ids) where a text may lie over another one or be covered by design. */
  except?: readonly string[];
}

/** Looks at the state of the page: every problem found (not just the first) and the texts seen. */
export async function findProblems(page: Page, options: AuditOptions): Promise<{ problems: string[]; texts: string[] }> {
  const seen = await look(page, options.scope ?? null);
  const own = new Set(options.own ?? []);
  const except = (where: string): boolean => (options.except ?? []).some((id) => where.includes(`[${id}]`));
  const problems: string[] = [];
  const texts = seen.texts.filter((t) => !own.has(t.text));
  for (const t of texts) {
    if (RAW_KEY.test(t.text)) problems.push(`raw key: "${t.text}" (${t.where})`);
    if (PLACEHOLDER.test(t.text)) problems.push(`unfilled placeholder: "${t.text}" (${t.where})`);
  }
  for (const f of await foreign(options.language, texts.map((t) => t.text))) problems.push(`other language: ${f}`);
  for (const c of seen.cut) {
    const whole = (tip: string | null): boolean => tip !== null && tip.replace(/\s+/g, " ").includes(c.text.replace(/\s+/g, " ").slice(0, 60));
    if (whole(c.tip)) continue;
    // A tip that is made when the pointer arrives (the text is measured then): look again with the pointer on the text.
    await page.mouse.move(c.x, c.y);
    let seen = "";
    const given = await expect(async () => {
      const found = await page.evaluate(([x, y]) => {
        const at = document.elementFromPoint(x, y);
        return { tip: at?.closest("[data-tip]")?.getAttribute("data-tip") ?? null, at: at ? `${at.tagName.toLowerCase()}.${String(at.className).slice(0, 30)}` : "nothing" };
      }, [c.x, c.y] as const);
      seen = `${found.at} at ${Math.round(c.x)},${Math.round(c.y)}`;
      expect(whole(found.tip)).toBe(true);
    })
      .toPass({ timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (!given) problems.push(`cut off without a tooltip that gives it: "${c.text}" (${c.where}; tooltip: ${c.tip === null ? "none" : `"${c.tip}"`}; pointer on ${seen})`);
  }
  if (seen.cut.length > 0) await page.mouse.move(2, 2);
  for (const o of seen.overlaps) if (!except(o.where)) problems.push(`texts overlap: "${o.a}" / "${o.b}" (${o.where})`);
  for (const n of seen.noRoom) problems.push(`no room at all: "${n.text}" (${n.where})`);
  for (const q of seen.squeezed) problems.push(`broken into single letters (${q.lines} lines): "${q.text}" (${q.where})`);
  for (const c of seen.covered) if (!except(c.where) && !except(c.by)) problems.push(`covered: "${c.text}" (${c.where}) by ${c.by}`);
  return { problems, texts: seen.texts.map((t) => t.text) };
}

/** findProblems, and the test fails with all of them. Answers the texts seen, for a spec that wants more. */
export async function auditLanguage(page: Page, options: AuditOptions): Promise<string[]> {
  const { problems, texts } = await findProblems(page, options);
  expect(problems, `${options.language}, ${options.what}: ${problems.length} problem(s)`).toEqual([]);
  return texts;
}

