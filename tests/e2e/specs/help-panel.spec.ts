// The manual panel beside the 3D view and the help cards at the tools, in the real program:
//   - F1 in a sketch with the line tool running opens the panel at the line's section; the view gets narrower, nothing lies over it;
//   - the panel does not follow the context by itself, F1 again jumps, the corner tab X closes it, and the book of the title bar does the same as F1;
//   - a tool shows its card after a moment, and nothing else moves; Esc closes it.
// The manual the program shows is built by support/manual-folder.ts.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { makeSketchWithRectangle, openMain } from "../support/files.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import "../support/manual-folder.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";
import { chooseTool } from "../support/sketch-drive.ts";

const workWidth = (page: Page): Promise<number> => page.getByTestId("work-area").evaluate((el) => el.getBoundingClientRect().width);

/** Where the manual in the frame is: the address hash of its page and whether the heading of that section is on screen inside the frame. */
async function shownInFrame(page: Page): Promise<{ hash: string; headingTop: number | null; frameHeight: number }> {
  const handle = await page.getByTestId("help-frame").elementHandle();
  const frame = await handle?.contentFrame();
  if (!frame) throw new Error("the manual frame has no page");
  return frame.evaluate(() => {
    const id = decodeURIComponent(location.hash.slice(1));
    const heading = id === "" ? null : document.getElementById(id);
    return { hash: location.hash, headingTop: heading ? heading.getBoundingClientRect().top : null, frameHeight: window.innerHeight };
  });
}

test.describe("the manual panel", () => {
  test.beforeEach(async ({ app }) => {
    await openMain(app, "en");
    await openSketchOnPlane(app.page, "xy");
    await chooseTool(app.page, "line");
  });

  test("F1 opens it at the line's section and narrows the view; it does not follow the tool, F1 again jumps; X closes it", async ({ app }) => {
    const { page } = app;
    const before = await workWidth(page);
    const book = page.getByTestId("help-button");
    await expect(book).toHaveAttribute("aria-pressed", "false");

    await page.keyboard.press("F1");
    const panel = page.getByTestId("help-panel");
    await expect(panel).toBeVisible();
    await expect(book).toHaveAttribute("aria-pressed", "true");
    await expect(panel).toHaveAttribute("data-section", "s-4-6");
    // The manual page itself is at the section: its address and its heading at the top of the frame.
    await expect.poll(async () => (await shownInFrame(page)).hash).toBe("#s-4-6");
    await expect
      .poll(async () => {
        const s = await shownInFrame(page);
        return s.headingTop !== null && s.headingTop >= -2 && s.headingTop < s.frameHeight / 2;
      })
      .toBe(true);

    // The view got narrower by the panel, and the panel does not lie over the view.
    const slot = await page.getByTestId("help-slot").boundingBox();
    const box = await panel.boundingBox();
    const view = await page.getByTestId("work-area").boundingBox();
    expect(slot).not.toBeNull();
    expect(box).not.toBeNull();
    expect(view).not.toBeNull();
    const narrower = before - (await workWidth(page));
    expect(narrower).toBeGreaterThanOrEqual(320);
    expect(Math.abs(narrower - box!.width)).toBeLessThanOrEqual(1);
    expect(box!.x).toBeGreaterThanOrEqual(view!.x + view!.width - 1);
    expect(Math.abs(box!.x - slot!.x)).toBeLessThanOrEqual(1);

    // Another tool does not move the manual by itself; F1 jumps to the new tool's section.
    await chooseTool(page, "rectangle");
    await expect(panel).toHaveAttribute("data-section", "s-4-6");
    await page.keyboard.press("F1");
    await expect(panel).toHaveAttribute("data-section", "s-4-7");
    await expect.poll(async () => (await shownInFrame(page)).hash).toBe("#s-4-7");
    // At the section of the moment, the key closes it.
    await page.keyboard.press("F1");
    await expect(panel).toHaveCount(0);

    // The book does the same as the key, and the corner tab X closes the panel; the view has its width back.
    await book.click();
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute("data-section", "s-4-7");
    await page.getByTestId("help-close").click();
    await expect(panel).toHaveCount(0);
    await expect(book).toHaveAttribute("aria-pressed", "false");
    expect(Math.abs((await workWidth(page)) - before)).toBeLessThanOrEqual(1);
  });

  test("the width is dragged at the left edge and kept after a reload", async ({ app }) => {
    const { page } = app;
    await page.keyboard.press("F1");
    const panel = page.getByTestId("help-panel");
    await expect(panel).toBeVisible();
    const start = (await panel.boundingBox())!.width;
    const divider = page.getByTestId("help-divider");
    await divider.focus();
    await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(async () => (await panel.boundingBox())!.width).toBe(start + 32);
    await expect.poll(() => app.settings.read("help.width")).toBe(String(start + 32));
    // An open panel is part of the address: a reload shows it again, at the same section and width.
    await page.reload();
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await expect(page.getByTestId("help-panel")).toBeVisible();
    await expect.poll(async () => (await page.getByTestId("help-panel").boundingBox())!.width).toBe(start + 32);
  });
});

test.describe("the help card at a tool", () => {
  test("comes after a moment under the toolbar, takes no room, moves nothing and goes with Esc", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await openSketchOnPlane(page, "xy");
    const targets: Targets = {
      titlebar: page.getByTestId("titlebar"),
      toolRow: page.getByTestId("tool-row"),
      line: page.getByTestId("tool-line"),
      rectangle: page.getByTestId("tool-rectangle"),
      circle: page.getByTestId("tool-circle"),
      work: page.getByTestId("work-area"),
    };
    const before = await snapshot(page, targets);

    const button = page.getByTestId("tool-rectangle");
    const at = (await button.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    const card = page.getByTestId("tool-help-card");
    await expect(card).toBeVisible({ timeout: 5_000 });
    await expect(card).toHaveAttribute("data-tool", "sketch:rectangle");
    await expect(card.getByTestId("tool-help-text")).not.toHaveText("");
    await expect(card.getByTestId("tool-help-more")).toBeVisible();
    // The card is under the toolbar row, from the tool's left edge, and does not cover the tool.
    const c = (await card.boundingBox())!;
    const row = (await page.getByTestId("tool-row").boundingBox())!;
    expect(c.y).toBeGreaterThanOrEqual(row.y + row.height);
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.x + c.width).toBeLessThanOrEqual(await page.evaluate(() => document.documentElement.clientWidth));
    // The small tooltip of the tool is replaced by the card.
    await expect(button.locator("xpath=..")).toHaveAttribute("data-tip", "");
    expectNothingMoved(before, await snapshot(page, targets), "a help card shows");

    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    expectNothingMoved(before, await snapshot(page, targets), "the help card goes");
    // It does not come back while the pointer stays on the tool.
    await page.waitForTimeout(1_000);
    await expect(card).toHaveCount(0);

    // Leaving and coming back shows it again; "More in the manual" opens the panel at the tool's section and closes the card.
    await page.mouse.move(at.x + at.width / 2, at.y + at.height + 200);
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await expect(card).toBeVisible({ timeout: 5_000 });
    await card.getByTestId("tool-help-more").click();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("help-panel")).toHaveAttribute("data-section", "s-4-7");
  });
});

/** The state of a video element: whether it really plays (frames decoded, time moving). */
const playing = (video: Locator) =>
  video.evaluate(async (v: HTMLVideoElement) => {
    const first = v.currentTime;
    await new Promise((done) => setTimeout(done, 700));
    return { ready: v.readyState >= 3, paused: v.paused, moved: v.currentTime > first, width: v.videoWidth, error: v.error?.message ?? null, file: v.currentSrc.split("/").pop() };
  });

test.describe("the clips play", () => {
  test("a sketch tool's card unfolds its clip after the text and the clip plays; the sketch fillet has its own file", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await openSketchOnPlane(page, "xy");
    const card = page.getByTestId("tool-help-card");

    for (const [tool, file] of [["line", "line.webm"], ["fillet", "sketch-fillet.webm"]] as const) {
      const button = page.getByTestId(`tool-${tool}`);
      const at = (await button.boundingBox())!;
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await expect(card).toBeVisible({ timeout: 5_000 });
      // Text first: the clip area is folded away until the card has stood for a moment.
      await expect(card).toHaveAttribute("data-phase", "text");
      await expect(card.getByTestId("tool-help-clip-area")).not.toHaveAttribute("data-open", "");
      await expect(card).toHaveAttribute("data-phase", "clip", { timeout: 5_000 });
      await expect(card.getByTestId("tool-help-clip-area")).toHaveAttribute("data-open", "");
      const video = card.getByTestId("tool-help-clip");
      await expect.poll(async () => (await playing(video)).moved, { timeout: 10_000 }).toBe(true);
      expect(await playing(video)).toMatchObject({ ready: true, paused: false, width: 640, error: null, file });
      await page.mouse.move(900, 600);
      await expect(card).toHaveCount(0);
    }
  });

  test("every clip of both languages loads from the program's own address, the large ones too", async ({ app }) => {
    await openMain(app, "en");
    const results = await app.page.evaluate(async () => {
      const all: { file: string; width: number; error: string | null }[] = [];
      for (const language of ["de", "en"]) {
        const names = (await (await fetch(`/handbuch/${language}/clips/index.json`)).json()) as string[];
        for (const name of names) {
          const video = document.createElement("video");
          video.muted = true;
          video.preload = "auto";
          const error = await new Promise<string | null>((done) => {
            video.onloadeddata = () => done(null);
            video.onerror = () => done(video.error?.message ?? "error");
            setTimeout(() => done("timeout"), 5_000);
            video.src = `/handbuch/${language}/clips/${name}.webm`;
          });
          all.push({ file: `${language}/${name}`, width: video.videoWidth, error });
        }
      }
      return all;
    });
    expect(results.length).toBeGreaterThanOrEqual(36);
    expect(results.filter((r) => r.error !== null || r.width !== 640)).toEqual([]);
  });

  test("a body tool's card plays the body tool's clip", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    // Extrude can be used once a sketch is finished; a tool that cannot be used keeps its tooltip with the reason.
    await makeSketchWithRectangle(page);
    const button = page.getByTestId("tool-extrude");
    const at = (await button.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    const card = page.getByTestId("tool-help-card");
    await expect(card).toHaveAttribute("data-phase", "clip", { timeout: 10_000 });
    await expect.poll(async () => (await playing(card.getByTestId("tool-help-clip"))).moved, { timeout: 10_000 }).toBe(true);
    expect((await playing(card.getByTestId("tool-help-clip"))).file).toBe("extrude.webm");
  });

  test("with the clips off the card stays at the text; with the cards off there is only the small tooltip", async ({ app }) => {
    const { page } = app;
    await app.open("?screen=main&lang=en", { "settings.helpClips": "off" });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await makeSketchWithRectangle(page);
    const at = (await page.getByTestId("tool-extrude").boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    const card = page.getByTestId("tool-help-card");
    await expect(card).toBeVisible({ timeout: 5_000 });
    await page.waitForTimeout(2_500);
    await expect(card).toHaveAttribute("data-phase", "text");
    await expect(card.getByTestId("tool-help-clip-area")).toHaveCount(0);

    await app.open("?screen=main&lang=en", { "settings.helpCards": "off" });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await makeSketchWithRectangle(page);
    const at2 = (await page.getByTestId("tool-extrude").boundingBox())!;
    await page.mouse.move(at2.x + at2.width / 2, at2.y + at2.height / 2);
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
    await expect(page.getByTestId("tool-extrude").locator("xpath=ancestor::span[@data-tip][1]")).toHaveAttribute("data-tip", /^Extrude/);
  });

  test("the manual panel's page plays a clip of its own folder (the page's policy allows it)", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toBeVisible();
    const handle = await page.getByTestId("help-frame").elementHandle();
    const frame = (await handle?.contentFrame())!;
    await expect.poll(() => frame.evaluate(() => document.getElementById("content") !== null)).toBe(true);
    const result = await frame.evaluate(async () => {
      const v = document.createElement("video");
      v.muted = true;
      v.loop = true;
      v.setAttribute("playsinline", "");
      v.src = "clips/line.webm";
      document.body.appendChild(v);
      try {
        await v.play();
      } catch (e) {
        return { ok: false, error: String(e), media: v.error?.message ?? null };
      }
      const first = v.currentTime;
      await new Promise((done) => setTimeout(done, 800));
      return { ok: true, moved: v.currentTime > first, width: v.videoWidth, media: v.error?.message ?? null };
    });
    expect(result).toMatchObject({ ok: true, moved: true, width: 640 });
  });
});

test.describe("a help card never costs a second key", () => {
  test("with the pointer resting on the tool: the typed key starts the command, the card is gone, and one Esc closes the dialog", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    await page.getByTestId("tree-row-sketch:f1").click();
    const at = (await page.getByTestId("tool-extrude").boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    const card = page.getByTestId("tool-help-card");
    await expect(card).toBeVisible({ timeout: 5_000 });
    // The key is typed with the pointer still on the tool: the command starts and the card goes at once.
    await page.keyboard.press("e");
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    await expect(card).toHaveCount(0);
    await page.waitForTimeout(1_200);
    await expect(card).toHaveCount(0);
    // One Esc closes the dialog; the card did not take it.
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  });

  test("a card that waits to go (the pointer just left) does not take the Esc of the dialog either", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    await page.getByTestId("tree-row-sketch:f1").click();
    await page.getByTestId("tool-extrude").click();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
    // The dialog gave the focus back to the tool: that is no reason for a card.
    await page.waitForTimeout(1_200);
    await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
  });

  test("a click elsewhere dismisses the card; Esc with the pointer on the tool closes the card and nothing else", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    const at = (await page.getByTestId("tool-extrude").boundingBox())!;
    const card = page.getByTestId("tool-help-card");
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await expect(card).toBeVisible({ timeout: 5_000 });
    await page.mouse.down();
    await page.mouse.up();
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  });

  test("a card follows the keyboard focus that Tab brought to a tool", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await page.getByTestId("tool-sketch").focus();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("tool-help-card")).toHaveCount(1, { timeout: 5_000 });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tool-help-card")).toHaveCount(0);
  });
});
