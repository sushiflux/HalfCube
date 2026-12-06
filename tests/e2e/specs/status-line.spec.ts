// The message line of the status bar, through the real window: a message is laid over the whole left side of the bar, so nothing of the window moves when it
// comes or goes; a text longer than the side wraps and grows upward over the view and is never cut; a warning carries "Copy" (the whole text goes to the
// clipboard, the label changes without anything moving) and stays while the pointer is on it; a confirmation has no "Copy" and runs out by itself. The
// contrast of the warning, its "Copy" button and its ground in every theme, light and dark. German and English, at the narrowest supported width. Runs in
// the Electron program (native engine).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { bodyShown, box, clickWorld, frameRow, openMain } from "../support/block4.ts";
import { modelSettled, openModify } from "../support/block5.ts";
import { readContrast, type ContrastTarget } from "../support/contrast.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";
import { openWithDocument, timelineDocument } from "../support/timeline-document.ts";

const LANGS = ["en", "de"] as const satisfies readonly Lang[];
const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;
/** How long the program shows a warning when nobody is on it (app/src/screens/main/use-status-line.ts: WARNING_MS). */
const WARNING_MS = 6000;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The parts of the window that must not move when a message comes: the bar and its fixed parts, the view, the timeline, the tree. */
const STILL = ["status-bar", "status-left", "status-editing", "status-selection", "status-unit", "version", "status-early", "status-problems", "viewport", "timeline", "browser-tree"] as const;

async function boxesOf(page: Page, ids: readonly string[]): Promise<Record<string, Box | null>> {
  const out: Record<string, Box | null> = {};
  for (const id of ids) {
    const target = page.getByTestId(id);
    const b = (await target.count()) > 0 ? await target.first().boundingBox() : null;
    out[id] = b ? { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 } : null;
  }
  return out;
}

/**
 * A long warning, the way a user meets it: a sketch is open, the delete key on a step of the timeline is refused and the bar says why. The sketch is open
 * before the baseline is taken, so only the message is the difference.
 */
async function openWithSketchAndStep(app: AppUnderTest, lang: Lang): Promise<Page> {
  const page = await openWithDocument(app, timelineDocument(), `?screen=main&lang=${lang}`);
  await page.getByTestId("tree-row-sketch:f7").dblclick();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  return page;
}

/**
 * The longest refusal the program says in the bar: two bodies, "Align" with a face of the one as the start and a construction plane far from the other as the
 * target, which the engine refuses with a sentence about the two planes. The window is then made narrow by the caller, before the line runs out.
 */
async function alignRefusal(page: Page): Promise<void> {
  const a = await box(page, { w: 20, d: 20, h: 10 });
  const b = await box(page, { w: 10, d: 10, h: 30, x: 40 });
  await bodyShown(page, a.body);
  await bodyShown(page, b.body);
  await frameRow(page, [-10, 0, 0], [45, 0, 0]);
  await modelSettled(page);
  await openModify(page, "align");
  await clickWorld(page, [-5, 3, 10], "face");
  await page.getByTestId("align-from").click();
  await clickWorld(page, [-5, 3, 10], "face");
  await page.getByTestId("align-to").click();
  await clickWorld(page, [25, 0, 0], "construction");
  await expect(page.getByTestId("status-message")).not.toHaveText("");
}

async function refuse(page: Page): Promise<void> {
  await page.getByTestId("timeline-step-f8").focus();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("status-message")).not.toHaveText("");
}

for (const lang of LANGS) {
  test(`a long warning wraps upward over the view at the narrowest window, is shown whole, and nothing else moves (${lang})`, async ({ app }) => {
    const page = await openMain(app, lang);
    await alignRefusal(page);
    const innerWidth = await app.setWidth(NARROWEST_WIDTH);
    test.info().annotations.push({ type: "width", description: `window ${NARROWEST_WIDTH} px, page ${innerWidth} px` });
    const notice = page.getByTestId("status-notice");
    const message = page.getByTestId("status-message");
    await expect(notice).toHaveAttribute("data-open", "true");
    await expect(message).toHaveAttribute("data-tone", "warning");
    // The pointer rests on the line while it is measured (a warning stays then); it leaves at the end.
    const at = (await notice.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 3 });
    // The parts of the window as they are with the message; once it has gone they must be exactly the same (the message took no room from anything).
    const before = await boxesOf(page, STILL);
    expect(before["status-bar"]?.height, "the bar keeps its 22 px").toBe(22);

    // The notice sits over the left side, its bottom edge on the bar's, and it grows upward when the text is long.
    const bar = before["status-bar"]!;
    const left = before["status-left"]!;
    const n = (await notice.boundingBox())!;
    expect(n.y + n.height, "the notice ends where the bar ends").toBeCloseTo(bar.y + bar.height, 0);
    expect(n.x, "the notice starts at the left window edge").toBeLessThanOrEqual(left.x + 0.5);
    expect(n.x + n.width, "the notice covers the left side, not the unit and the version").toBeLessThanOrEqual(before["status-unit"]!.x + 0.5);
    expect(n.x + n.width).toBeGreaterThanOrEqual(left.x + left.width - 0.5);
    // At 960 px the German sentence needs more than one line and grows upward over the view; the English one still fits one line and stays in the bar.
    if (lang === "de") {
      expect(n.height, "the German refusal is longer than one line at this width").toBeGreaterThan(bar.height + 8);
      expect(n.y, "the notice grows upward over the view").toBeLessThan(bar.y);
    } else {
      expect(n.height, "the English refusal fits one line at this width").toBeLessThanOrEqual(bar.height + 2);
    }
    // Shown whole: no clipped line, no scrolling box, and the text is inside the window.
    const room = await message.evaluate((el) => ({ needW: el.scrollWidth, haveW: el.clientWidth, needH: el.scrollHeight, haveH: el.clientHeight }));
    expect(room.needW, "no line is cut").toBeLessThanOrEqual(room.haveW + 1);
    expect(room.needH, "no line is hidden").toBeLessThanOrEqual(room.haveH + 1);
    const m = (await message.boundingBox())!;
    expect(m.x).toBeGreaterThanOrEqual(0);
    expect(m.x + m.width).toBeLessThanOrEqual(innerWidth);

    // "Copy" stands beside the text, inside the notice, and does not touch it.
    const copy = page.getByTestId("status-message-copy");
    await expect(copy).toBeVisible();
    const c = (await copy.boundingBox())!;
    expect(c.x, "Copy is right of the text").toBeGreaterThanOrEqual(m.x + m.width - 0.5);
    expect(c.x + c.width).toBeLessThanOrEqual(n.x + n.width + 0.5);
    expect(c.y).toBeGreaterThanOrEqual(n.y - 0.5);
    expect(c.y + c.height).toBeLessThanOrEqual(n.y + n.height + 0.5);

    // The line goes by itself after a while when nobody is on it, and the window is as it was.
    await page.mouse.move(2, 2);
    await expect(notice).toHaveAttribute("data-open", "false", { timeout: WARNING_MS + 6_000 });
    expect(await boxesOf(page, STILL), "nothing moved when the message went").toEqual(before);
    expect(app.errors).toEqual([]);
  });

  test(`Copy puts the whole warning on the clipboard and its label changes without anything moving (${lang})`, { tag: "@clipboard" }, async ({ app }) => {
    const page = await openWithSketchAndStep(app, lang);
    await app.setWidth(NARROWEST_WIDTH);
    await refuse(page);
    const copy = page.getByTestId("status-message-copy");
    await expect(copy).toBeVisible();
    const text = (await page.getByTestId("status-message").innerText()).trim();
    expect(text.length, "a refusal has a sentence").toBeGreaterThan(20);
    const before = await boxesOf(page, ["status-notice", "status-message", "status-message-copy", ...STILL]);
    await expect(copy).toHaveAttribute("data-copy-state", "idle");
    await copy.click();
    await expect(copy).toHaveAttribute("data-copy-state", "copied");
    expect((await app.readClipboard()).trim()).toBe(text);
    // The three labels of the button share one cell: the confirmation moves nothing.
    expect(await boxesOf(page, ["status-notice", "status-message", "status-message-copy", ...STILL])).toEqual(before);
    expect(app.errors).toEqual([]);
  });

  test(`a warning stays while the pointer is on it and runs out once the pointer leaves (${lang})`, async ({ app }) => {
    const page = await openWithSketchAndStep(app, lang);
    await refuse(page);
    const notice = page.getByTestId("status-notice");
    await expect(notice).toHaveAttribute("data-open", "true");
    // The pointer goes onto the line at once. The clock below counts from the moment the line was there; the line must outlast its own time.
    const shownAt = Date.now();
    const box = (await notice.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    // A wait for a condition that never changes by itself (not a pause): the elapsed time must pass the line's own time while it stays.
    await expect.poll(() => Date.now() - shownAt, { message: "the line's own time passes", timeout: WARNING_MS + 10_000, intervals: [250] }).toBeGreaterThan(WARNING_MS + 1500);
    await expect(notice).toHaveAttribute("data-open", "true");
    await expect(page.getByTestId("status-message")).not.toHaveText("");
    // The pointer leaves: the line runs out its time again.
    await page.mouse.move(2, 2, { steps: 3 });
    await expect(notice).toHaveAttribute("data-open", "false", { timeout: WARNING_MS + 6_000 });
    expect(app.errors).toEqual([]);
  });

  test(`a confirmation has no Copy button, stays on one line and moves nothing (${lang})`, async ({ app }) => {
    const page = await openWithDocument(app, timelineDocument(), `?screen=main&lang=${lang}`);
    await page.mouse.move(2, 2);
    const before = await boxesOf(page, STILL);
    await page.keyboard.press("Control+3");
    const message = page.getByTestId("status-message");
    await expect(message).toHaveAttribute("data-tone", "info");
    await expect(message).not.toHaveText("");
    await expect(page.getByTestId("status-message-copy")).toHaveCount(0);
    expect(await boxesOf(page, STILL)).toEqual(before);
    const n = (await page.getByTestId("status-notice").boundingBox())!;
    expect(n.height, "a short confirmation is one line of the bar").toBeLessThanOrEqual(before["status-bar"]!.height + 2);
    await expect(page.getByTestId("status-notice")).toHaveAttribute("data-open", "false", { timeout: 15_000 });
    expect(app.errors).toEqual([]);
  });
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the warning line, its Copy button and its ground: ${theme} ${mode}`, async ({ app }) => {
      const page = await openWithDocument(app, timelineDocument(), `?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await page.getByTestId("tree-row-sketch:f7").dblclick();
      await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
      await refuse(page);
      await expect(page.getByTestId("status-message-copy")).toBeVisible();
      // The pointer rests on the line, so it stays while it is read.
      const at = (await page.getByTestId("status-notice").boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 3 });
      const need = theme === "kontrast" ? 7 : 4.5;
      const ui = 3;
      const targets: ContrastTarget[] = [
        { name: "warning text", selector: "[data-testid='status-message']", need },
        { name: "Copy label", selector: "[data-testid='status-message-copy'] span:not(.invisible)", need },
        { name: "Copy border", selector: "[data-testid='status-message-copy']", border: true, need: ui },
      ];
      const results = await readContrast(page, targets);
      const failures = results.filter((r) => !r.reportOnly && r.ratio < r.need).map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`);
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${results.map((r) => `${r.ratio.toFixed(2)} ${r.name}`).join(" | ")}`);
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
