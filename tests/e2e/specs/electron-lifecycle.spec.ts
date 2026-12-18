// The Electron program as a whole: window title, a window that never takes the focus, one native engine process per
// window, and no engine process left when the program ends. Each test starts its own program with its own user data folder.
import { spawnSync } from "node:child_process";
import { test as base, expect } from "@playwright/test";
import { engineChildren, launchElectron, processAlive, sandboxLaunchers, type LaunchedElectron } from "../support/electron-app.ts";
import { readSetting, settingsFileOf } from "../support/settings.ts";
import { expectedVersionDisplay } from "../support/version.ts";

const test = base.extend<{ program: LaunchedElectron }>({
  // Playwright reads the fixture dependencies from the destructuring pattern; this fixture has none.
  // oxlint-disable-next-line no-empty-pattern
  program: async ({}, provide) => {
    const program = await launchElectron({ language: "en", colorMode: "light" });
    await provide(program);
    await program.close();
  },
});

test("the program starts inactive, shows its version in the title, runs one engine and leaves nothing behind", async ({ program }) => {
  const { app, page, pid } = program;

  // The engine is ready when the welcome screen follows the loading screen.
  await expect(page.getByRole("dialog", { name: "Sketch first, then build." })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("version")).toHaveText(`HalfCube ${expectedVersionDisplay()}`);

  const window = await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) throw new Error("no window");
    return { title: win.getTitle(), visible: win.isVisible(), focused: win.isFocused(), minimized: win.isMinimized(), count: BrowserWindow.getAllWindows().length };
  });
  // The title follows the document: its name, then the product with the version ("Untitled – HalfCube v..."); a dot marks unsaved changes.
  expect(window.title).toBe(`Untitled – HalfCube ${expectedVersionDisplay()}`);
  expect(window.count).toBe(1);
  expect(window.visible, "shown (inactive), so the page renders").toBe(true);
  expect(window.focused, "HALFCUBE_WINDOW=inactive: the window must not take the focus").toBe(false);

  // Exactly one native engine process, child of the program.
  const engines = engineChildren(pid);
  expect(engines, "one engine process belongs to the program").toHaveLength(1);
  const [engine] = engines;
  expect(engine).toBeDefined();
  expect(processAlive(engine ?? 0)).toBe(true);
  expect(program.errors, "no console errors").toEqual([]);

  // Closing the program ends the engine too (checked again by the fixture's close).
  await app.close();
  await expect.poll(() => processAlive(engine ?? 0), { message: "the engine process must end with the program", timeout: 10_000 }).toBe(false);
  expect(processAlive(pid)).toBe(false);
});

test("a second program with its own user data folder starts next to the first and keeps its own settings", async ({ program }) => {
  const first = program.page.getByRole("dialog", { name: "Sketch first, then build." });
  await expect(first).toBeVisible({ timeout: 60_000 });
  await first.getByText("Don’t show this at the next start").click();
  await expect(first.getByRole("checkbox")).toBeChecked();
  await expect.poll(() => readSetting(settingsFileOf(program.userData), "welcome.hidden")).toBe("1");

  const other = await launchElectron({ language: "de", colorMode: "dark" });
  try {
    // Its own first-start file: German, and nothing of the first program's stored preferences.
    await expect(other.page.getByRole("dialog", { name: "Sketch first, then build." })).toBeVisible({ timeout: 60_000 });
    expect(readSetting(settingsFileOf(other.userData), "welcome.hidden")).toBeNull();
    expect(other.userData).not.toBe(program.userData);
    expect(engineChildren(other.pid)).toHaveLength(1);
    expect(engineChildren(program.pid)).toHaveLength(1);
  } finally {
    await other.close();
  }
});

interface SessionHook {
  __halfcubeSession?: { client: { request(command: unknown): { reply: Promise<unknown> } } };
}

// The program ended from outside without a chance to clean up (its main process alone, not its children): Windows ends the launcher with it and the launcher's
// job ends the engine, whatever the engine is doing. "frozen" needs an engine built with test commands (HALFCUBE_E2E_ENGINE_EXE=...windows-release-testing...).
for (const state of ["idle", "frozen"] as const) {
  test(`the main process killed alone takes the engine with it (engine ${state})`, async ({ program }) => {
    const { page, pid } = program;
    await page.goto("app://halfcube/index.html?screen=main&lang=en");
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    let engines: number[] = [];
    await expect.poll(() => (engines = engineChildren(pid)).length, { timeout: 15_000 }).toBe(1);
    const launchers = sandboxLaunchers(pid);
    if (state === "frozen") {
      const refused = await page.evaluate(async () => {
        const { client } = (window as unknown as SessionHook).__halfcubeSession!;
        const { reply } = client.request({ type: "diagnostics.hang", mode: "frozen" });
        // An engine without test commands answers at once with an error; a frozen one never answers.
        return Promise.race([reply.then(() => true, () => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000))]);
      });
      test.skip(refused, "the engine of this run has no test commands");
      expect(processAlive(engines[0]!), "the frozen engine is still the one that was started").toBe(true);
    }
    spawnSync("taskkill", ["/PID", String(pid), "/F"], { windowsHide: true });
    for (const process of [...launchers, ...engines]) await expect.poll(() => processAlive(process), { message: `process ${process} ends with the program`, timeout: 10_000 }).toBe(false);
  });
}
