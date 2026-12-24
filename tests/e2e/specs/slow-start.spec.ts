// A start in which the engine answers late, as after a restart of the PC or an update, when Windows checks its files first. The program must wait
// for it, say so, and come up by itself; it used to give up after 15 s with "The engine stopped responding".
import { expect, test } from "@playwright/test";
import { launchElectron, sizeWindow } from "../support/electron-app.ts";

/** The longest sentences of the six languages, by a word of each. */
const longest = { de: "prüft Windows", fr: "Windows vérifie", ru: "Windows часто" } as const;

test("an engine that needs 20 s to answer: the loading screen says why it takes long, then the program comes up by itself", async () => {
  const program = await launchElectron({ env: { HALFCUBE_ENGINE_SLOW_START_MS: "20000" } });
  try {
    const { page } = program;
    const screen = page.getByTestId("loading-screen");
    await expect(screen).toContainText("Windows often checks", { timeout: 12_000 });
    await expect(screen).toHaveCount(0, { timeout: 35_000 });
    expect(program.output()).not.toContain("engine 2 started");
    const log = program.output();
    expect(log).toMatch(/start: first drawing of the page done after \d+ ms/);
    expect(log).toContain("start: still waiting for engine start and handshake (5 s)");
    expect(log).toMatch(/engine 1 answered the handshake after 2\d{4} ms/);
    expect(log).toMatch(/start: solver self-test done after \d+ ms/);
    await expect.poll(() => program.output()).toMatch(/start: hand-over from the loading screen to the main window done after \d+ ms/);
    expect(program.errors).toEqual([]);
  } finally {
    await program.close();
  }
});

test("the sentence about the slow start has room in the smallest window, also in the languages with the longest one", async () => {
  const program = await launchElectron({ env: { HALFCUBE_ENGINE_SLOW_START_MS: "30000" } });
  try {
    const { app, page } = program;
    await sizeWindow(app, page, 960, 600);
    for (const [language, words] of Object.entries(longest)) {
      await page.goto(`app://halfcube/index.html?lang=${language}`);
      const line = page.locator(".hc-stepsub");
      await expect(line, language).toContainText(words, { timeout: 12_000 });
      const room = await line.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const version = document.querySelector(".hc-vers")!.getBoundingClientRect();
        return { bottom: window.innerHeight - box.bottom, left: box.left, right: window.innerWidth - box.right, cut: el.scrollWidth > el.clientWidth, meets: box.bottom > version.top && box.right > version.left };
      });
      expect(room, language).toMatchObject({ cut: false, meets: false });
      expect(Math.min(room.bottom, room.left, room.right), language).toBeGreaterThanOrEqual(0);
    }
  } finally {
    await program.close();
  }
});
