// The developer and test switch HALFCUBE_RENDERER (desktop/src/renderer-choice.ts, roadmap 1.4): the real program, started the way a user
// starts it (no test address), runs its 3D view on the WebGL 2 fallback when the variable says "webgl2", from the welcome screen to the
// main window, and on WebGPU without it.
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { launchElectron } from "../support/electron-app.ts";

interface Hooks {
  __halfcube?: { viewport?: { backend: { backend: string; requested: string; forcedWebGL2: boolean } } };
}

/** Through the three pages of the welcome screen to a new project, then the backend the main window's 3D view runs on. */
async function backendAfterWelcome(page: Page): Promise<{ backend: string; requested: string }> {
  const welcome = page.getByRole("dialog", { name: "Sketch first, then build." });
  await expect(welcome).toBeVisible({ timeout: 60_000 });
  await welcome.getByRole("button", { name: "Next" }).click();
  await page.getByRole("dialog", { name: "What this pre-release can do" }).getByRole("button", { name: "Next" }).click();
  await page.getByRole("dialog", { name: "How do you want to start?" }).getByRole("button", { name: /New project/ }).click();
  await page.waitForFunction(() => (window as unknown as Hooks).__halfcube?.viewport?.backend !== undefined, undefined, { timeout: 60_000 });
  return page.evaluate(() => {
    const b = (window as unknown as Hooks).__halfcube!.viewport!.backend;
    return { backend: b.backend, requested: b.requested };
  });
}

test("HALFCUBE_RENDERER=webgl2 starts the real program with the 3D view on WebGL 2", async () => {
  test.setTimeout(180_000);
  const program = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_RENDERER: "webgl2" } });
  try {
    expect(new URL(program.page.url()).searchParams.get("renderer")).toBe("webgl2");
    expect(await backendAfterWelcome(program.page)).toEqual({ backend: "WebGL2", requested: "webgl2" });
    // The address keeps the switch past the welcome screen, so a reload (F5) stays on WebGL 2.
    expect(new URL(program.page.url()).searchParams.get("renderer")).toBe("webgl2");
  } finally {
    await program.close();
  }
});

test("without HALFCUBE_RENDERER the real program asks for WebGPU first", async () => {
  test.setTimeout(180_000);
  // Empty, in case the shell that runs the suite has the variable set.
  const program = await launchElectron({ language: "en", colorMode: "light", env: { HALFCUBE_RENDERER: "" } });
  try {
    expect(new URL(program.page.url()).searchParams.get("renderer")).toBeNull();
    const result = await backendAfterWelcome(program.page);
    expect(result.requested).toBe("auto");
    expect(["WebGPU", "WebGL2"]).toContain(result.backend);
  } finally {
    await program.close();
  }
});
