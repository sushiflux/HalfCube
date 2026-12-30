// The output of a drawing in the program: the own name, logo and tolerance from the settings stand in a new drawing, "Ausgeben" shows the page and saves it to a
// test path, the file has the page of the sheet and its texts, and the projection method is changed in the document settings. In light and in dark.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { readPages } from "../../unit/drawing/pdf/read.ts";
import { expect, test } from "../support/files.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const worktop = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;
const out = join(repoRoot, "_build", "drawing-output");

const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument } } } }).__halfcube.model.document.getSnapshot());

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage").getByTestId("sheet-svg").locator('[data-owner="dimension"]').first()).toBeAttached();
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

/** A made-up logo, drawn in the page. */
const logoFile = async (page: Page): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(600, 200);
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#1f5aa6";
      g.fillRect(20, 20, 160, 160);
      g.font = "bold 90px sans-serif";
      g.fillText("Muster", 220, 130);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      return [...new Uint8Array(await blob.arrayBuffer())];
    }),
  );

for (const mode of ["light", "dark"] as const) {
  test(`own name and logo go into a new drawing, and it is saved as PDF (${mode})`, async ({ app, files }) => {
    test.setTimeout(300_000);
    mkdirSync(out, { recursive: true });
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode, scale: 1, size: { width: 1440, height: 900 } });
    // Opening a file or a folder is only written down: nothing of the system comes up.
    await app.electron.evaluate(({ shell }) => {
      const g = globalThis as unknown as { __opened: string[] };
      g.__opened = [];
      shell.openPath = (path: string) => {
        g.__opened.push(`file ${path}`);
        return Promise.resolve("");
      };
      shell.showItemInFolder = (path: string) => void g.__opened.push(`folder ${path}`);
    });

    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-drawings").click();
    await page.getByTestId("drawing-own-name").locator("input").fill("A. Muster");
    await page.getByTestId("drawing-own-tolerance").locator("input").fill("± 1 mm");
    await page.getByTestId("drawing-own-logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await logoFile(page) });
    await expect(page.getByTestId("drawing-own-logo-preview").locator("img")).toBeVisible();
    await page.screenshot({ path: join(out, `settings-${mode}.png`) });
    await page.keyboard.press("Escape");

    await page.getByTestId("drawing-button").click();
    await finished(page);
    const title = (await documentOf(page)).drawings![0]!.sheets[0]!.title;
    expect(title.name).toBe("A. Muster");
    expect(title.tolerance).toBe("± 1 mm");
    expect(title.date).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
    // Title and material are not stored when a drawing is made: they follow the part.
    expect([title.title, title.material]).toEqual([undefined, undefined]);
    const part = (await documentOf(page)).components[0]!.name;
    expect(title.logo).toBeTruthy();
    await page.mouse.move(2, 2);
    await page.screenshot({ path: join(out, `sheet-${mode}.png`) });

    await page.getByTestId("output-button").click();
    const dialog = page.getByTestId("output-dialog");
    await expect(dialog.getByTestId("sheet-svg")).toBeVisible();
    await expect(dialog.getByTestId("sheet-svg").locator("image")).toHaveCount(1);
    await expect(dialog.getByTestId("output-paper")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await page.screenshot({ path: join(out, `dialog-${mode}.png`), animations: "disabled" });

    const path = files.path("platte.pdf");
    await files.answerSave(path);
    await page.getByTestId("output-save").click();
    await expect(page.getByTestId("output-saved")).toContainText("platte.pdf", { timeout: 60_000 });
    await page.screenshot({ path: join(out, `saved-${mode}.png`) });
    copyFileSync(path, join(out, `sheet-${mode}.pdf`));

    const sheet = (await documentOf(page)).drawings![0]!.sheets[0]!;
    const size = { A4: [210, 297], A3: [297, 420] }[sheet.paper as "A3" | "A4"];
    const [width, height] = sheet.landscape ? [size[1]!, size[0]!] : size;
    const pages = readPages(new Uint8Array(readFileSync(path)));
    expect(pages).toHaveLength(1);
    expect(pages[0]!.media[2]).toBeCloseTo((width! * 72) / 25.4, 0);
    expect(pages[0]!.media[3]).toBeCloseTo((height! * 72) / 25.4, 0);
    const text = pages[0]!.runs.map((r) => r.text).join("\n");
    for (const written of ["A. Muster", "± 1 mm", part, title.date!, "50 mm"]) expect(text).toContain(written);
    // The file is named in its properties after the title the sheet shows, not after the drawing.
    const hex = Buffer.from(part, "utf16le").swap16().toString("hex");
    expect(readFileSync(path, "latin1")).toContain(`/Title <feff${hex}>`);
    expect(pages[0]!.images).toHaveLength(1);

    await page.getByTestId("output-open").click();
    await page.getByTestId("output-folder").click();
    await expect.poll(() => app.electron.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)).toEqual([`file ${path}`, `folder ${path}`]);
    await page.getByTestId("output-done").click();
    await expect(page.getByTestId("output-dialog")).toHaveCount(0);

    // The projection method stands among the document settings and changes the drawing.
    if ((await page.getByTestId("projection-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
    // One row like the units next to it: same field, same right edge, one line.
    const unit = (await page.getByTestId("units-select").boundingBox())!;
    const field = (await page.getByTestId("projection-select").boundingBox())!;
    expect([field.width, field.height, field.x]).toEqual([unit.width, unit.height, unit.x]);
    await expect(page.getByTestId("projection-select")).toHaveText("Europa");
    await page.screenshot({ path: join(out, `projection-${mode}.png`) });
    await page.getByTestId("projection-select").hover();
    await expect(page.locator(".hc-tip", { has: page.getByTestId("projection-select") })).toHaveAttribute("data-tip", /Methode 1/);
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(out, `projection-tip-${mode}.png`), animations: "disabled" });
    await page.getByTestId("projection-select").click();
    await expect(page.getByTestId("projection-option-third")).toContainText("Methode 3");
    await page.screenshot({ path: join(out, `projection-menu-${mode}.png`), animations: "disabled" });
    await page.getByTestId("projection-option-third").click();
    await expect(page.getByTestId("projection-select")).toHaveText("USA");
    await finished(page);

    // The logo of this one drawing: from its context menu.
    await page.getByTestId("drawing-name").click({ button: "right" });
    await page.getByTestId("drawing-menu-logo").click();
    await expect(page.getByTestId("drawing-logo-dialog")).toBeVisible();
    await page.screenshot({ path: join(out, `logo-dialog-${mode}.png`), animations: "disabled" });
    await page.getByTestId("drawing-logo-remove").click();
    await expect.poll(async () => (await documentOf(page)).drawings![0]!.sheets[0]!.title.logo).toBeUndefined();
    await page.getByTestId("drawing-logo-done").click();
    expect(app.errors).toEqual([]);
  });
}
