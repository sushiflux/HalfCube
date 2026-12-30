// Photographs a project in the 3D view of the running program, from a given place and with a transparent ground: the other half of the picture on the first
// page of the welcome screen (welcome-picture.ts). The program runs from a built bundle; its window is inactive on the secondary monitor and never takes the
// focus.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron, type CDPSession, type Page } from "@playwright/test";
import { branding } from "../../app/src/branding.ts";
import { defaultThemeKey } from "../../app/src/theme/themes.ts";
import { DEFAULT_FOV_Y } from "../../app/src/viewport/camera.ts";
import { graphicsForQuality } from "../../app/src/viewport/graphics.ts";
import { styleFromTheme, type ViewportStyle } from "../../app/src/viewport/style.ts";
import type { CameraPose, Viewport } from "../../app/src/viewport/types.ts";
import { makeHarness } from "../../tests/e2e/support/files.ts";

interface Hooks {
  viewport: Viewport & { restInfo(): { pipeline: boolean; samplesDone: number; moving: boolean; waiting: boolean } };
  model: {
    getModelView(): { pending: boolean; revision: number; steps: { state: string }[] };
    document: { getSnapshot(): { timeline: unknown[] } };
  };
}
type Program = { __halfcube: Hooks };

export interface ViewJob {
  /** Folder with desktop/ and web/, built with the test hooks. */
  bundle: string;
  engine: string;
  file: string;
  look: "light" | "dark";
  pose: CameraPose;
  /** The vertical angle of the picture; the view has a wider one, so its middle is taken. */
  fovY: number;
  /** Pixels of the picture; the view is shown at half of it on a screen with two pixels for one, like it is on the welcome screen. */
  size: { width: number; height: number };
}

/** The same view on a black and on a white ground (PNG); together they tell how much of the ground shows through. */
export interface GroundPair { black: Buffer; white: Buffer }
/** `bare`: without the grid and the shadow, so what is not empty is the model. */
export interface ViewPhotos { whole: GroundPair; bare: GroundPair }

const DENSITY = 2;

/** Holds the program's "ready" until Playwright is attached: without it a start hangs now and then (the file says why). */
const attachFirst = fileURLToPath(new URL("../../tests/e2e/support/attach-first-main.cjs", import.meta.url));

export async function photographView(job: ViewJob): Promise<ViewPhotos> {
  const userData = mkdtempSync(join(tmpdir(), `${branding.slug}-welcome-picture-`));
  const choices = join(userData, "setup-choices.json");
  writeFileSync(choices, JSON.stringify({ version: 1, language: "en", colorMode: job.look }));
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && e[0] !== "ELECTRON_RUN_AS_NODE"));
  Object.assign(env, {
    HALFCUBE_WINDOW: "inactive", HALFCUBE_WINDOW_DISPLAY: "secondary", HALFCUBE_USER_DATA: join(userData, "data"),
    HALFCUBE_ENGINE_EXE: job.engine, HALFCUBE_SETUP_CHOICES_FILE: choices,
  });
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)("electron") as string,
    args: ["--force-device-scale-factor=1", "-r", attachFirst, join(job.bundle, "desktop", "main.cjs")], env, timeout: 60_000,
  });
  try {
    const page = await app.firstWindow({ timeout: 60_000 });
    if (await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isFocusable()))) throw new Error("The window could take the focus.");
    const dialogs = await makeHarness(app, userData);
    await page.goto(`app://${branding.slug}/index.html?screen=main&lang=en&mode=${job.look}`);
    await page.getByTestId("tool-sketch").waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForFunction(() => Boolean((window as unknown as Partial<Program>).__halfcube?.viewport), undefined, { timeout: 60_000 });
    await dialogs.answerOpen(job.file);
    await page.keyboard.press("Control+o");
    await page.waitForFunction((name) => document.querySelector('[data-testid="document-name"]')?.textContent?.includes(name), basename(job.file), { timeout: 240_000 });
    await page.waitForFunction(() => {
      const { model } = (window as unknown as Program).__halfcube;
      const view = model.getModelView();
      return !view.pending && view.revision > 0 && view.steps.length === model.document.getSnapshot().timeline.length;
    }, undefined, { timeout: 600_000, polling: 300 });

    const cdp = await page.context().newCDPSession(page);
    const clip = await framePicture(page, cdp, job);
    await page.evaluate(([graphics, pose]) => {
      const { viewport } = (window as unknown as Program).__halfcube;
      viewport.setDisplayStyle("shadedEdges");
      viewport.setGraphics(graphics);
      viewport.setOriginVisible(false);
      viewport.setCameraPose(pose, false);
      // Only the 3D view itself: what floats above it is not part of the picture.
      for (const el of document.body.querySelectorAll<HTMLElement>("*")) if (!el.querySelector("canvas") && el.tagName !== "CANVAS") el.style.visibility = "hidden";
    }, [graphicsForQuality("maximum"), job.pose] as const);
    await page.mouse.move(2, 2);

    const style = styleFromTheme(defaultThemeKey, job.look);
    const photo = async (background: string): Promise<Buffer> => {
      await page.evaluate((s) => (window as unknown as Program).__halfcube.viewport.setStyle(s), { ...style, background } satisfies ViewportStyle);
      await atRest(page);
      const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { ...clip, scale: 1 } });
      return Buffer.from(data, "base64");
    };
    const pair = async (): Promise<GroundPair> => ({ black: await photo("#000000"), white: await photo("#ffffff") });
    const whole = await pair();
    await page.evaluate(() => {
      const { viewport } = (window as unknown as Program).__halfcube;
      viewport.setGridVisible(false);
      viewport.setGraphics({ groundShadow: false });
    });
    return { whole, bare: await pair() };
  } finally {
    await app.close().catch(() => undefined);
    rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Gives the window the size at which the middle of the view is the picture, and says where that is on the page. */
async function framePicture(page: Page, cdp: CDPSession, { size, fovY }: ViewJob): Promise<{ x: number; y: number; width: number; height: number }> {
  const width = size.width / DENSITY, height = size.height / DENSITY;
  const viewHeight = Math.round((height * Math.tan(DEFAULT_FOV_Y / 2)) / Math.tan(fovY / 2));
  const view = page.getByTestId("viewport");
  const window = { width: 1400, height: 900 };
  for (let i = 0; i < 4; i++) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { ...window, deviceScaleFactor: DENSITY, mobile: false });
    await page.waitForTimeout(400);
    const box = (await view.boundingBox())!;
    if (Math.abs(box.height - viewHeight) < 0.01) return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
    window.height += viewHeight - box.height;
  }
  throw new Error(`The 3D view does not get ${viewHeight} pixels high.`);
}

async function atRest(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Program).__halfcube.viewport.whenIdle());
  await page.waitForFunction(() => {
    const rest = (window as unknown as Program).__halfcube.viewport.restInfo();
    return !rest.moving && !rest.waiting && (!rest.pipeline || rest.samplesDone >= 32);
  }, undefined, { timeout: 60_000, polling: 200 });
  await page.waitForTimeout(300);
}
