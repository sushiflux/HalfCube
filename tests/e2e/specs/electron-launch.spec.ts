// How the suite starts the program (support/electron-app.ts): Playwright is attached before the program's first window exists
// (support/attach-first-main.cjs). Without that, _electron.launch now and then hung until its time limit with the program completely up,
// because a window that did its first navigation while Playwright attached lost the event Playwright waits for.
import { expect, test } from "@playwright/test";
import { launchElectron } from "../support/electron-app.ts";

test("the program gets ready only once the test tool is attached: no window exists before", async () => {
  const program = await launchElectron();
  try {
    // Set by attach-first-main.cjs when Playwright released "ready"; missing if the file is not loaded.
    expect(await program.app.evaluate(() => (globalThis as { __halfcubeAttachedFirst?: { windows: number } }).__halfcubeAttachedFirst)).toEqual({ windows: 0 });
  } finally {
    await program.close();
  }
});
