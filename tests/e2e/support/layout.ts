// "Nothing moves" helpers: position and size of named elements, page width, and the comparison of two snapshots.
import { expect, type Locator, type Page } from "@playwright/test";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutSnapshot {
  /** Position and size of every named element (content coordinates: scrolling does not change them). */
  boxes: Record<string, Box>;
  /** Width of the whole page content: a message must never widen the page or add a horizontal scrollbar. */
  scrollWidth: number;
  clientWidth: number;
}

export type Targets = Record<string, Locator>;

async function readOnce(page: Page, targets: Targets): Promise<LayoutSnapshot> {
  const boxes: Record<string, Box> = {};
  for (const [name, locator] of Object.entries(targets)) {
    const box = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // Content coordinates: add what every scrolled ancestor (the window, the gallery's own scroll area) has scrolled,
      // so scrolling an element into view is not mistaken for the layout moving.
      let x = r.x + window.scrollX;
      let y = r.y + window.scrollY;
      for (let p = el.parentElement; p; p = p.parentElement) {
        x += p.scrollLeft;
        y += p.scrollTop;
      }
      return { x, y, width: r.width, height: r.height };
    });
    boxes[name] = box;
  }
  const widths = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  return { boxes, ...widths };
}

/**
 * Waits until nothing on the page moves or fades any more: fonts loaded, CSS and Web animations finished, and the inline
 * opacity and transform values (Motion animates through them, opacity also with reduced motion) the same twice in a row.
 * For pictures: two dialogs that cross-fade must never be captured half way.
 */
export async function settleMotion(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });
  const read = () =>
    page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("[style]"), (el) => `${el.style.opacity}|${el.style.transform}`).join(";"),
    );
  let previous = await read();
  await expect
    .poll(
      async () => {
        const next = await read();
        const same = next === previous;
        previous = next;
        return same;
      },
      { message: "the page never stopped animating", intervals: [120, 120, 250], timeout: 10_000 },
    )
    .toBe(true);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/** Waits for fonts and running animations to finish, then reads the layout once it is the same two reads in a row. */
export async function snapshot(page: Page, targets: Targets): Promise<LayoutSnapshot> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });
  let previous = await readOnce(page, targets);
  let stable = previous;
  await expect
    .poll(
      async () => {
        const next = await readOnce(page, targets);
        const same = JSON.stringify(next) === JSON.stringify(previous);
        previous = next;
        if (same) stable = next;
        return same;
      },
      { message: "the layout never settled (elements kept moving by themselves)", intervals: [50, 100, 100, 250], timeout: 8000 },
    )
    .toBe(true);
  return stable;
}

/** Describes every difference between two snapshots, for the assertion message. Exact comparison: not a pixel moves. */
export function differences(before: LayoutSnapshot, after: LayoutSnapshot, ignore: { height?: readonly string[]; width?: readonly string[]; all?: readonly string[] } = {}): string[] {
  const out: string[] = [];
  for (const name of Object.keys(before.boxes)) {
    if (ignore.all?.includes(name)) continue;
    const a = before.boxes[name];
    const b = after.boxes[name];
    if (!a || !b) {
      out.push(`${name}: missing`);
      continue;
    }
    for (const key of ["x", "y", "width", "height"] as const) {
      if (key === "height" && ignore.height?.includes(name)) continue;
      if (key === "width" && ignore.width?.includes(name)) continue;
      if (a[key] !== b[key]) out.push(`${name}.${key}: ${a[key]} -> ${b[key]}`);
    }
  }
  if (before.scrollWidth !== after.scrollWidth) out.push(`page scrollWidth: ${before.scrollWidth} -> ${after.scrollWidth}`);
  if (before.clientWidth !== after.clientWidth) out.push(`page clientWidth: ${before.clientWidth} -> ${after.clientWidth}`);
  return out;
}

/** Asserts that nothing named in `before` moved or changed its size (except what `ignore` allows). */
export function expectNothingMoved(before: LayoutSnapshot, after: LayoutSnapshot, what: string, ignore: { height?: readonly string[]; width?: readonly string[]; all?: readonly string[] } = {}): void {
  expect(differences(before, after, ignore), `${what}: elements moved or changed size`).toEqual([]);
}

/**
 * The page has no horizontal scrollbar and no element sticks out to the right. After a change of the window width the 3D view places the letters of its axes
 * with its next picture (until then they stand where they were, clipped by the view), so the view comes to rest before anything is measured.
 */
export async function expectNoHorizontalOverflow(page: Page, what: string): Promise<void> {
  await page.evaluate(async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    await frame();
    await frame();
    await (window as unknown as { __halfcube?: { viewport?: { whenIdle(): Promise<void> } | null } }).__halfcube?.viewport?.whenIdle();
    await frame();
  });
  const overflow = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll("body *"))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.right > width + 0.5 && getComputedStyle(el).position !== "fixed") {
        out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(r.right)} > ${width}`);
      }
    }
    return { scrollWidth: document.documentElement.scrollWidth, width, out: out.slice(0, 5) };
  });
  expect(overflow.scrollWidth, `${what}: horizontal scrollbar (scrollWidth ${overflow.scrollWidth} > ${overflow.width})`).toBeLessThanOrEqual(overflow.width);
  expect(overflow.out, `${what}: elements stick out to the right`).toEqual([]);
}

/** A text that is shown completely: not cut by overflow, ellipsis or a line clamp. */
export async function expectNotTruncated(locator: Locator, what: string): Promise<void> {
  const info = await locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      clipX: el.scrollWidth - el.clientWidth,
      clipY: el.scrollHeight - el.clientHeight,
      ellipsis: cs.textOverflow === "ellipsis",
      clamp: cs.getPropertyValue("-webkit-line-clamp") !== "none" && cs.getPropertyValue("-webkit-line-clamp") !== "",
    };
  });
  expect(info.ellipsis, `${what}: text-overflow ellipsis`).toBe(false);
  expect(info.clamp, `${what}: line clamp`).toBe(false);
  expect(info.clipX, `${what}: cut off horizontally`).toBeLessThanOrEqual(1);
  expect(info.clipY, `${what}: cut off vertically`).toBeLessThanOrEqual(1);
}

/**
 * The box a tooltip of `locator` (inside a Tip, class hc-tip) takes, read from the computed style of its ::after: its text, and its left,
 * top, right and bottom edges in window pixels. Meaningful for a Tip with `fixed`, which is placed against the window (position: fixed).
 *
 * A fixed box is positioned against the window only while no ancestor (or the Tip itself) forms a containing block for fixed
 * descendants: a transform, translate, scale, rotate, perspective, filter, backdrop-filter, contain (layout, paint, strict, content),
 * content-visibility: auto, container-type (size, inline-size) or a will-change naming one of them. When the nearest such ancestor
 * exists, the box lies in its padding box, so that box's corner is added. This is only computed for a pure translation of that ancestor
 * (or no geometry-changing transform at all); anything else (scale, rotate, skew) fails with a clear message instead of a wrong number.
 */
export async function tipBoxOf(locator: Locator): Promise<{ text: string; left: number; top: number; right: number; bottom: number }> {
  return locator.evaluate((el) => {
    const tip = el.closest(".hc-tip") ?? el;
    const cs = getComputedStyle(tip, "::after");
    const m = new DOMMatrixReadOnly(cs.transform === "none" ? undefined : cs.transform);
    let left = parseFloat(cs.left) + m.m41;
    let top = parseFloat(cs.top) + m.m42;
    if (cs.position === "fixed") {
      for (let a: Element | null = tip; a; a = a.parentElement) {
        const s = getComputedStyle(a);
        const none = (v: string) => v === "" || v === "none";
        const willChange = s.willChange.split(",").map((w) => w.trim());
        const reasons: string[] = [];
        if (!none(s.transform)) reasons.push(`transform: ${s.transform}`);
        if (!none(s.translate)) reasons.push(`translate: ${s.translate}`);
        if (!none(s.scale)) reasons.push(`scale: ${s.scale}`);
        if (!none(s.rotate)) reasons.push(`rotate: ${s.rotate}`);
        if (!none(s.perspective)) reasons.push(`perspective: ${s.perspective}`);
        if (!none(s.filter)) reasons.push(`filter: ${s.filter}`);
        if (!none(s.backdropFilter)) reasons.push(`backdrop-filter: ${s.backdropFilter}`);
        if (/\b(layout|paint|strict|content)\b/.test(s.contain)) reasons.push(`contain: ${s.contain}`);
        if (s.contentVisibility === "auto") reasons.push("content-visibility: auto");
        if (/size|inline-size/.test(s.containerType)) reasons.push(`container-type: ${s.containerType}`);
        const wc = willChange.filter((w) => /^(transform|translate|scale|rotate|perspective|filter|backdrop-filter|contain|layout|paint)$/.test(w));
        if (wc.length > 0) reasons.push(`will-change: ${wc.join(", ")}`);
        if (reasons.length === 0) continue;
        const label = `${a.tagName.toLowerCase()}${a.getAttribute("data-testid") ? `[data-testid=${a.getAttribute("data-testid")}]` : ""}`;
        // Only a pure translation keeps the bounding rect's corner equal to the corner of the padding box.
        const t = new DOMMatrixReadOnly(none(s.transform) ? undefined : s.transform);
        const pure = t.a === 1 && t.b === 0 && t.c === 0 && t.d === 1 && none(s.scale) && none(s.rotate);
        if (!pure) throw new Error(`tipBoxOf: ${label} (an ancestor of the tooltip) scales, rotates or skews (${reasons.join("; ")}) and forms the containing block of the fixed tooltip; its position cannot be computed reliably`);
        const r = a.getBoundingClientRect();
        left += r.left + (a as HTMLElement).clientLeft;
        top += r.top + (a as HTMLElement).clientTop;
        break;
      }
    }
    return { text: tip.getAttribute("data-tip") ?? "", left, top, right: left + parseFloat(cs.width), bottom: top + parseFloat(cs.height) };
  });
}

/** The tooltip of `locator` lies fully inside the window (of `size`), and says `text` when that is given. */
export async function expectTipInsideWindow(locator: Locator, size: { width: number; height: number }, what: string, text?: string | RegExp): Promise<void> {
  const box = await tipBoxOf(locator);
  if (typeof text === "string") expect(box.text, `${what}: the text of the tooltip`).toContain(text);
  else if (text) expect(box.text, `${what}: the text of the tooltip`).toMatch(text);
  expect(box.right - box.left, `${what}: the tooltip has a width`).toBeGreaterThan(20);
  expect(box.left, `${what}: left edge of the tooltip`).toBeGreaterThanOrEqual(0);
  expect(box.top, `${what}: top edge of the tooltip`).toBeGreaterThanOrEqual(0);
  expect(box.right, `${what}: right edge of the tooltip`).toBeLessThanOrEqual(size.width);
  expect(box.bottom, `${what}: bottom edge of the tooltip`).toBeLessThanOrEqual(size.height);
}
