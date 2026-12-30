// The pictures of the manual in the program's panel. The build writes the PNG screenshots again as lossless WebP (scripts/docs-html/shrink-png.mjs), so what
// is checked here is what a reader gets: every picture loads, has the pixel size of its source, and is drawn larger when the panel is made wider.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openMain } from "../support/files.ts";
import { expect, test } from "../support/fixtures.ts";
import "../support/manual-folder.ts";
import { repoRoot } from "../support/paths.ts";

interface Shown {
  src: string;
  natural: [number, number];
  width: number;
}

/** Width and height as the header of the source PNG says them. */
function sourceSize(language: string, src: string): [number, number] {
  const png = readFileSync(join(repoRoot, "docs", "handbuch", language, src.replace(/\.webp$/, ".png")));
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
}

for (const language of ["de", "en"] as const) {
  test(`every picture of the manual shows in the panel, at its own pixel size, and grows with the panel (${language})`, async ({ app }) => {
    test.setTimeout(120_000);
    await openMain(app, language);
    const { page } = app;
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toBeVisible();
    const frame = await (await page.getByTestId("help-frame").elementHandle()).contentFrame();
    await frame!.waitForLoadState("load");

    const pictures = (): Promise<Shown[]> =>
      frame!.evaluate(() =>
        Promise.all(
          [...document.querySelectorAll<HTMLImageElement>(".content .figure img")].map(async (img) => {
            img.loading = "eager";
            await img.decode().catch(() => undefined);
            return { src: img.getAttribute("src")!, natural: [img.naturalWidth, img.naturalHeight] as [number, number], width: img.getBoundingClientRect().width };
          }),
        ),
      );

    const narrow = await pictures();
    expect(narrow.length).toBeGreaterThan(50);
    expect(narrow.filter((p) => p.natural[0] === 0 || p.width === 0).map((p) => p.src)).toEqual([]);
    expect(narrow.filter((p) => p.src.endsWith(".webp")).length).toBeGreaterThan(50);
    const wrong = narrow.filter((p) => String(p.natural) !== String(sourceSize(language, p.src)));
    expect(wrong.map((p) => p.src)).toEqual([]);

    const panel = page.getByTestId("help-panel");
    const before = (await panel.boundingBox())!.width;
    await page.getByTestId("help-divider").focus();
    for (let i = 0; i < 6; i += 1) await page.keyboard.press("Shift+ArrowLeft");
    await expect.poll(async () => (await panel.boundingBox())!.width).toBeGreaterThan(before + 100);
    // Only a picture that the narrow panel had made smaller can grow.
    const limited = narrow.filter((p) => p.width < p.natural[0] / 2 - 1).map((p) => p.src);
    expect(limited.length).toBeGreaterThan(0);
    await expect
      .poll(async () => (await pictures()).filter((p) => limited.includes(p.src) && p.width <= narrow.find((n) => n.src === p.src)!.width + 1).map((p) => p.src))
      .toEqual([]);
  });
}
