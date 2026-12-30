// Fixtures of the suite. Every spec runs against the real Electron program (the native engine process behind the preload
// bridge): window inactive, own user data folder, one program per worker.
// `app` is the page under test plus a few helpers around the program.
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test as base, type CDPSession, type ElectronApplication, type Page } from "@playwright/test";
import { engineChildren, HELP_ALL_SEEN, launchElectron, resizeWindow, sizeWindow, type LaunchedElectron } from "./electron-app.ts";
import { e2eBuild } from "./paths.ts";
import { clearSettings, readSetting, removeSetting, settingsFileOf, writeSettings } from "./settings.ts";

export interface AppUnderTest {
  page: Page;
  /** The Electron program itself (main process), for tests that stub what it opens outside the window. */
  electron: ElectronApplication;
  /** What the program is, for the report: "electron 45.x (chrome 140.x)". */
  description: string;
  /** Console errors and uncaught page errors since the test began. */
  errors: string[];
  /**
   * The program's settings file (SQLite in its own temporary data folder), read and written from the test process (support/settings.ts).
   * `write` takes full keys ("theme.mode", "settings.updateCheck") and counts from the next page load; `read` sees what the page stored
   * shortly after it stored it, so a check polls.
   */
  settings: { file: string; read(key: string): string | null; write(values: Record<string, string>): void; remove(key: string): void; clear(): void };
  /**
   * Opens the app. `search` is the query string with its "?", e.g. "?demo=gallery&lang=de". Starts with nothing stored (settings file and page
   * storage) except "help.seen" (everything seen: no introduction, no hints), `settings` (full keys, e.g. { "settings.updateCheck": "manual" }) and `session` (session storage entries, e.g. the
   * working document), which are stored before the page loads.
   */
  open(search?: string, settings?: Record<string, string>, session?: Record<string, string>): Promise<void>;
  /**
   * Ends the page that is open and everything it still computes, with the storage kept: afterwards nothing but the test writes to it. A test that
   * puts something into the storage of the next page calls it first.
   */
  leave(): Promise<void>;
  /** The URL of a file of the build (the harness page), for page.goto. */
  url(path: string): string;
  /** Sets the width of the page (window) in CSS pixels; returns the width the page really has. */
  setWidth(width: number): Promise<number>;
  readClipboard(): Promise<string>;
  /**
   * Ends the native engine process on purpose, from outside, the way a crash does (the session then restarts it). Resolves
   * with whether an engine process was found and ended.
   */
  crashEngine(): Promise<boolean>;
}

/**
 * The Electron programs of the parallel workers share the one operating-system clipboard. A test tagged @clipboard holds this
 * cross-process lock for its whole run, so no other worker overwrites the clipboard between its copy and its read.
 */
const clipboardLock = join(e2eBuild, "clipboard.lock");
async function withClipboardLock(testInfo: { tags: string[] }, run: () => Promise<void>): Promise<void> {
  if (!testInfo.tags.includes("@clipboard")) return run();
  mkdirSync(e2eBuild, { recursive: true });
  const deadline = Date.now() + 120_000;
  for (;;) {
    try {
      mkdirSync(clipboardLock);
      break;
    } catch {
      if (Date.now() > deadline) throw new Error("The clipboard lock of the Electron tests was not released within 120 s: " + clipboardLock);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    await run();
  } finally {
    rmSync(clipboardLock, { recursive: true, force: true });
  }
}

export const test = base.extend<{ app: AppUnderTest }, { electronHandle: LaunchedElectron }>({
  electronHandle: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, provide) => {
      const launched = await launchElectron({ language: "en", colorMode: "light" });
      await provide(launched);
      await launched.close();
    },
    { scope: "worker" },
  ],

  app: async ({ electronHandle }, provide, testInfo) => {
    const errors: string[] = [];
    const watch = (page: Page) => {
      page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(`console.error: ${m.text()}`);
      });
    };
    const attachScreenshot = async (page: Page) => {
      if (testInfo.status === testInfo.expectedStatus) return;
      const body = await page.screenshot().catch(() => undefined);
      if (body) await testInfo.attach("failure-screenshot", { body, contentType: "image/png" });
      await testInfo.attach("program-log", { body: electronHandle.output(), contentType: "text/plain" });
    };

    const { app: electron, page } = electronHandle;
    const description = await electron.evaluate(() => `electron ${process.versions.electron} (chrome ${process.versions.chrome})`);
    testInfo.annotations.push({ type: "target", description });
    watch(page);
    // The page and its window are shared by all tests of a worker. Playwright's own page.setViewportSize would leave a viewport
    // override behind (its size and device scale 1, also when the suite runs at another scale), which makes the layout of every
    // later test different. So the call becomes an override held by a session of this test only;
    // detaching that session at the end of the test removes it, and the page keeps the window's real size and scale for the next one.
    let emulation: CDPSession | undefined;
    page.setViewportSize = async ({ width, height }) => {
      emulation ??= await page.context().newCDPSession(page);
      await emulation.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 0, mobile: false });
    };
    // A test (or helper) that opens its own DevTools session and sets a device-metrics override there (the inspect and screenshot specs: 1280 x 800 at scale 2)
    // would otherwise leave that override behind for the next test of this worker: the page keeps reporting 1280 px however narrow the window is made, so a
    // later "960 px" test sees innerWidth 1280. Every session the test opens is therefore ended with the test, which removes what it overrode.
    const context = page.context();
    const opened: CDPSession[] = [];
    const originalNewSession = context.newCDPSession.bind(context);
    context.newCDPSession = async (target) => {
      const session = await originalNewSession(target);
      opened.push(session);
      return session;
    };
    // page.emulateMedia is a page-wide override that outlives the test (and every navigation): a test that asked for reduced motion would make the
    // camera of every later test of this worker turn at once. It is cleared before a test starts and after it ended.
    const clearMediaOverrides = () => page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
    await clearMediaOverrides();
    const origin = "app://halfcube";
    const settingsFile = settingsFileOf(electronHandle.userData);
    const recoveryFolder = join(electronHandle.userData, "data", "recovery");
    /**
     * Discards the automatic backups the tests before this one left behind. They leave their documents by loading the page again, never by closing
     * them, so one program would collect a backup per test and refuse the next one at its limit; its notice then lies over the timeline.
     */
    const discardOldBackups = async () => {
      const ids = existsSync(recoveryFolder) ? readdirSync(recoveryFolder).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -".json".length)) : [];
      if (ids.length === 0) return;
      await page.evaluate(async (all) => {
        // A test may have put a stand-in bridge into the pages of this program: without recovery there are no backups to collect either.
        const recovery = (window as unknown as { desktopBridge?: { recovery?: { discard(id: string): Promise<unknown> } } }).desktopBridge?.recovery;
        if (recovery) for (const id of all) await recovery.discard(id);
      }, ids);
    };
    let openedOnce = false;
    const handle: AppUnderTest = {
      page,
      electron,
      description,
      errors,
      settings: {
        file: settingsFile,
        read: (key) => readSetting(settingsFile, key),
        write: (values) => writeSettings(settingsFile, values),
        remove: (key) => removeSetting(settingsFile, key),
        clear: () => clearSettings(settingsFile),
      },
      // A plain text file of the build: a page of the same origin (the same storage) that runs no code.
      leave: async () => {
        await page.goto(`${origin}/licenses/halfcube-license.txt`);
      },
      open: async (search = "", settings = {}, session = {}) => {
        // The window is shared by the tests of this worker: every test starts with nothing stored and the default size. The page of the test before
        // is left first. It may still be computing an edit, and the program stores the working document with every edit: stored after the
        // clearing, the document of that test would come back in this one, with another camera, so clicks would miss the view.
        await handle.leave();
        await page.evaluate((entries) => {
          localStorage.clear();
          sessionStorage.clear();
          for (const [key, value] of Object.entries(entries)) sessionStorage.setItem(key, value);
        }, session);
        // One turn of the main process first, so a write the page before still had on its way is stored before the file is emptied.
        await electron.evaluate(() => undefined);
        if (!openedOnce) await discardOldBackups();
        openedOnce = true;
        clearSettings(settingsFile);
        // The introduction and the hints stay closed unless the test brings its own "help.seen".
        writeSettings(settingsFile, { "help.seen": HELP_ALL_SEEN, ...settings });
        await resizeWindow(electron, 1440, 900);
        await page.goto(`${origin}/index.html${search}`);
      },
      url: (path) => `${origin}${path}`,
      setWidth: (width) => sizeWindow(electron, page, width, 900),
      readClipboard: () => electron.evaluate(({ clipboard }) => clipboard.readText()),
      crashEngine: async () => {
        const engines = engineChildren(electronHandle.pid);
        for (const pid of engines) process.kill(pid);
        return engines.length > 0;
      },
    };
    await withClipboardLock(testInfo, async () => {
      try {
        await provide(handle);
        await attachScreenshot(page);
      } finally {
        await clearMediaOverrides();
        await emulation?.detach().catch(() => undefined);
        for (const session of opened) await session.detach().catch(() => undefined);
        // Back to the context's own method for the next test of the worker (it patches again).
        delete (context as { newCDPSession?: unknown }).newCDPSession;
      }
    });
  },
});

export { expect };
