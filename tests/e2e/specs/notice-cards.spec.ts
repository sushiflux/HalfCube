// The notices that can be closed and lie over other content (ui/ErrorNotice.tsx with `close`): a failed export, a failed start of the print program and a
// refused change in "Materialien verwalten", in the real program, light and dark:
//   - one card with one outline: the corner tab with the X lies in its corner, the accent line on its left edge, and no second frame is inside it;
//   - the whole card is in sight inside the dialog, folded and unfolded, also where the dialog scrolls, and the dialog neither moves nor grows;
//   - the headline ends before the tab, the X takes the card away.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { launchElectron, printProgramsFolder, sizeWindow } from "../support/electron-app.ts";
import { expect, extrudeWithDialog, makeSketchWithRectangle, startMain, test } from "../support/files.ts";
import { measureScene, openScene } from "../support/inspect.ts";
import { openTool } from "../support/materials.ts";

const SHOTS = "_build/screens/notice-cards";
const MODES = ["light", "dark"] as const;

/** What of the card is seen (cut by every clipping ancestor), the frames inside it, and where its parts lie. */
const geometry = (page: Page, id: string) =>
  page.getByTestId(id).evaluate((card) => {
    const rect = (el: Element) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const box = rect(card);
    const seen = { ...box };
    for (let up = card.parentElement; up; up = up.parentElement) {
      const s = getComputedStyle(up);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const c = rect(up);
      seen.left = Math.max(seen.left, c.left); seen.top = Math.max(seen.top, c.top); seen.right = Math.min(seen.right, c.right); seen.bottom = Math.min(seen.bottom, c.bottom);
    }
    const tab = card.querySelector("[data-corner-tab]")!;
    const accent = card.querySelector(":scope > span[aria-hidden]")!;
    const headline = card.querySelector(".font-semibold")!;
    // A frame inside the card: an element that is not a button and has a line all the way round.
    const frames = Array.from(card.querySelectorAll<HTMLElement>("*")).filter((el) => {
      if (el.closest("button")) return false;
      const s = getComputedStyle(el);
      return [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].every((w) => parseFloat(w) > 0);
    }).length;
    const border = parseFloat(getComputedStyle(card).borderTopWidth);
    return { box, seen, tab: rect(tab), accent: rect(accent), headline: rect(headline), frames, border, window: { width: innerWidth, height: innerHeight } };
  });

async function checkCard(page: Page, id: string, dialog: string | null, name: string): Promise<void> {
  const card = page.getByTestId(id);
  await expect(card).toBeVisible({ timeout: 60_000 });
  const dialogBox = () => (dialog === null ? Promise.resolve(null) : page.getByRole("dialog").filter({ has: page.getByTestId(dialog) }).boundingBox());
  const before = await dialogBox();
  for (const state of ["folded", "unfolded"] as const) {
    if (state === "unfolded") await card.locator("button[aria-expanded]").evaluate((b: HTMLButtonElement) => b.click());
    await expect(card.locator("button[aria-expanded]")).toHaveAttribute("aria-expanded", String(state === "unfolded"));
    const g = await geometry(page, id);
    for (const side of ["left", "top", "right", "bottom"] as const) expect(Math.abs(g.seen[side] - g.box[side]), `${name} ${state}: the card is whole at its ${side} edge`).toBeLessThan(1);
    expect(g.box.top).toBeGreaterThanOrEqual(0);
    expect(g.box.bottom).toBeLessThanOrEqual(g.window.height);
    expect(g.frames, `${name} ${state}: no frame inside the card`).toBe(0);
    expect(g.tab.top).toBeCloseTo(g.box.top + g.border, 0);
    expect(g.tab.right).toBeCloseTo(g.box.right - g.border, 0);
    expect(g.accent.left).toBeCloseTo(g.box.left + g.border, 0);
    expect(g.accent.bottom - g.accent.top).toBeCloseTo(g.box.bottom - g.box.top - 2 * g.border, 0);
    expect(g.headline.right, "the headline ends before the tab").toBeLessThanOrEqual(g.tab.left);
    await page.screenshot({ path: `${SHOTS}/${name}-${state}.png` });
  }
  expect(await dialogBox(), "the dialog stays where it is").toEqual(before);
}

test.beforeAll(() => { mkdirSync(SHOTS, { recursive: true }); });

for (const mode of MODES) {
  test(`a failed export says so in one card inside the dialog, ${mode}`, async ({ app, files }) => {
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "de", scale: 1, mode });
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-export").click();
    await files.answerSave(files.path("missing folder/part.3mf"));
    await page.getByTestId("export-run").click();
    await checkCard(page, "export-failure", "export-dialog", `export-${mode}`);
    await page.getByTestId("export-failure-close").click();
    await expect(page.getByTestId("export-failure")).toHaveCount(0);
    await expect(page.getByTestId("export-dialog")).toBeVisible();
    expect(app.errors).toEqual([]);
  });

  test(`a refused change says so in one card in "Materialien verwalten", ${mode}`, async ({ app }) => {
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), measureScene(), 2, { lang: "de", scale: 1, mode });
    await openTool(page, "materials");
    await expect(page.getByTestId("materials-dialog")).toBeVisible();
    await page.evaluate(() => {
      const store = (window as unknown as { __halfcube: { model: { document: { group: () => never } } } }).__halfcube.model.document;
      store.group = () => { throw new Error("The document refused the change."); };
    });
    await page.getByTestId("materials-row-lib:brass").click();
    await page.getByTestId("materials-copy").click();
    await checkCard(page, "materials-notice", "materials-dialog", `materials-${mode}`);
    await page.getByTestId("materials-notice-close").click();
    await expect(page.getByTestId("materials-notice")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test(`a print program that is gone says so in one card over the window, ${mode}`, async () => {
    test.setTimeout(180_000);
    const launched = await launchElectron({ language: "de", colorMode: mode });
    try {
      const program = join(printProgramsFolder(launched.userData), "OrcaSlicer", "orca-slicer.exe");
      mkdirSync(join(program, ".."), { recursive: true });
      writeFileSync(program, "not a program");
      const page = await startMain(launched, "de");
      await sizeWindow(launched.app, page, 960, 800);
      await makeSketchWithRectangle(page);
      await extrudeWithDialog(page, "10");
      await page.getByTestId("print-button").click();
      await page.getByTestId("print-first-open").click();
      await page.getByTestId("print-sent-close").click({ timeout: 60_000 });
      rmSync(program);
      await page.getByTestId("print-button").click();
      await checkCard(page, "print-failure", null, `print-${mode}`);
      await page.getByTestId("print-failure-close").click();
      await expect(page.getByTestId("print-failure")).toHaveCount(0);
    } finally {
      await launched.close();
    }
  });
}
