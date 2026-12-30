// The output window of a drawing in the program: one sheet is saved as PDF, DXF (whole sheet and outline), SVG and PNG and handed to the printer, and every file
// is read back. Several files go into one folder, also when one of them cannot be written; writing can be stopped; a failed print offers a PDF. Printing runs in
// the background: what would be printed is written into a file, no dialog opens. Seen in light and dark, German and English.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { checkSheetSvg } from "../../../app/src/drawing/svg/check.ts";
import { readPages } from "../../unit/drawing/pdf/read.ts";
import { printedSheetsPath } from "../support/electron-app.ts";
import { expect, test } from "../support/files.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const worktop = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;
const out = join(repoRoot, "_build", "drawing-output");

type Hooks = {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument }; commands: { run(id: string, params: unknown, options: unknown): Promise<{ ok: boolean }> } } };
};
const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const run = (page: Page, id: string, params: unknown) => page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values, { source: "ui" }), [id, params] as const);

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

/** The size of the paper in mm. */
const paperOf = async (page: Page): Promise<[number, number]> => {
  const sheet = (await documentOf(page)).drawings![0]!.sheets[0]!;
  const [short, long] = { A2: [420, 594], A3: [297, 420], A4: [210, 297] }[sheet.paper as "A2" | "A3" | "A4"];
  return sheet.landscape ? [long!, short!] : [short!, long!];
};

/** The pages of the file the printing wrote (made by the browser, not by our writer): width and height of each in points. */
const printedPages = (printed: string): [number, number][] =>
  [...readFileSync(printed, "latin1").matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)].map((m) => [Number(m[1]), Number(m[2])]);

const choose = async (page: Page, format: string): Promise<void> => {
  await page.getByTestId(`output-format-${format}`).click();
  await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-format", format);
  await expect(page.getByTestId("output-preview")).toBeVisible();
};

const saveAs = async (page: Page, files: { path(name: string): string; answerSave(path: string): Promise<void> }, name: string): Promise<Buffer> => {
  const path = files.path(name);
  await files.answerSave(path);
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-saved")).toContainText(name, { timeout: 90_000 });
  return readFileSync(path);
};

test("one sheet goes out in every format", async ({ app, files }) => {
  test.setTimeout(400_000);
  mkdirSync(out, { recursive: true });
  const printed = await printedSheetsPath(app.electron);
  rmSync(printed, { force: true });
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await finished(page);
  const [width, height] = await paperOf(page);

  await page.getByTestId("output-button").click();
  await choose(page, "pdf");
  const pdf = readPages(new Uint8Array(await saveAs(page, files, "blatt.pdf")));
  expect(pdf).toHaveLength(1);
  expect(pdf[0]!.media[2]).toBeCloseTo((width * 72) / 25.4, 0);

  await choose(page, "dxf");
  const dxf = (await saveAs(page, files, "blatt.dxf")).toString("latin1");
  expect(dxf).toContain("AC1015");
  expect(dxf).toMatch(/\r?\nDIMENSION\r?\n/);
  expect(dxf.trimEnd().endsWith("EOF")).toBe(true);
  await page.getByTestId("output-plain").check();
  const plain = (await saveAs(page, files, "linien.dxf")).toString("latin1");
  expect(plain).not.toMatch(/\r?\nDIMENSION\r?\n/);

  await choose(page, "outline");
  const outline = (await saveAs(page, files, "kontur.dxf")).toString("latin1");
  expect(outline).toContain("AC1009");
  expect(outline).toMatch(/\r?\n(LINE|POLYLINE|CIRCLE|ARC)\r?\n/);

  await choose(page, "svg");
  const svg = new Uint8Array(await saveAs(page, files, "blatt.svg"));
  expect(checkSheetSvg(svg)).toMatchObject({ width, height });

  await choose(page, "png");
  await expect(page.getByTestId("output-info").first()).toContainText(`${Math.round((width / 25.4) * 300)} × ${Math.round((height / 25.4) * 300)}`);
  await page.getByTestId("output-dpi-150").click();
  const png = await saveAs(page, files, "blatt.png");
  expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Math.round((width / 25.4) * 150), Math.round((height / 25.4) * 150)]);

  await choose(page, "print");
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-saved")).toContainText("Drucker", { timeout: 90_000 });
  const paper = printedPages(printed);
  expect(paper).toHaveLength(1);
  expect(Math.abs(paper[0]![0] - (width * 72) / 25.4)).toBeLessThan(2);

  if (width > 297 || height > 210) {
    rmSync(printed, { force: true });
    await page.getByTestId("output-layout-tiled").click();
    await page.getByTestId("output-paper-A4").click();
    await page.getByTestId("output-save").click();
    await expect(page.getByTestId("output-saved")).toContainText("Drucker", { timeout: 90_000 });
    const tiles = printedPages(printed);
    expect(tiles.length).toBeGreaterThan(1);
    for (const tile of tiles) expect(Math.abs(Math.max(...tile) - (297 * 72) / 25.4)).toBeLessThan(2);
    // The whole sheet made smaller, on one page.
    rmSync(printed, { force: true });
    await page.getByTestId("output-layout-reduced").click();
    await page.getByTestId("output-save").click();
    await expect(page.getByTestId("output-saved")).toContainText("Drucker", { timeout: 90_000 });
    const reduced = printedPages(printed);
    expect(reduced).toHaveLength(1);
    expect(Math.abs(Math.max(...reduced[0]!) - (297 * 72) / 25.4)).toBeLessThan(2);
  }
  await page.getByTestId("output-done").click();
  expect(app.errors).toEqual([]);
});

test("several sheets go into one folder, and files that are there are asked about once", async ({ app, files }) => {
  test.setTimeout(300_000);
  mkdirSync(out, { recursive: true });
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await finished(page);
  const id = (await documentOf(page)).drawings![0]!.id;
  for (let i = 0; i < 2; i++) expect((await run(page, "drawing.sheet.add", { id })).ok).toBe(true);
  await finished(page);
  await page.getByTestId("output-button").click();
  await choose(page, "svg");
  await page.getByTestId("output-all").check();
  await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 90_000 });
  const folder = files.path("Zeichnungen");
  mkdirSync(folder);
  await files.answerOpen(folder);
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-saved")).toBeVisible({ timeout: 90_000 });
  const made = readdirSync(folder).sort();
  expect(made).toHaveLength(3);
  for (const name of made) expect(checkSheetSvg(new Uint8Array(readFileSync(join(folder, name))))).toMatchObject({ width: expect.any(Number) as unknown as number });
  // One question for the place, none for each file.
  expect((await files.calls()).filter((c) => c.kind === "open")).toHaveLength(1);
  expect((await files.calls()).filter((c) => c.kind === "save")).toHaveLength(0);

  // The same place again: what is there is asked about once, and a no leaves every file as it was.
  writeFileSync(join(folder, made[0]!), "mine");
  rmSync(join(folder, made[1]!));
  await page.getByTestId("output-done").click();
  await page.getByTestId("output-button").click();
  await choose(page, "svg");
  await page.getByTestId("output-all").check();
  await files.answerOpen(folder);
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-existing")).toContainText(made[0]!, { timeout: 90_000 });
  await expect(page.getByTestId("output-existing")).toContainText(made[2]!);
  await expect(page.getByTestId("output-existing")).not.toContainText(made[1]!);
  await page.screenshot({ path: join(out, "existing-de-light.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("output-existing")).toHaveCount(0);
  expect(readFileSync(join(folder, made[0]!), "utf8")).toBe("mine");
  expect(readdirSync(folder)).toHaveLength(2);
  await files.answerOpen(folder);
  await page.getByTestId("output-save").click();
  await page.getByRole("button", { name: "Ersetzen" }).click();
  await expect(page.getByTestId("output-saved")).toBeVisible({ timeout: 90_000 });
  expect(readdirSync(folder)).toHaveLength(3);
  expect(readFileSync(join(folder, made[0]!), "utf8")).not.toBe("mine");
  expect(app.errors).toEqual([]);
});

/**
 * Presses "Stoppen" from inside the page as soon as the window says it is writing and `when` holds: the next part of the work cannot be over before that, as
 * it would be for a click from the test.
 */
const stopWhileWriting = (page: Page, when: { readonly least: number; readonly of: number }) =>
  page.evaluate((wanted) => {
    const observer = new MutationObserver(() => {
      const bar = document.querySelector('[data-testid="output-dialog"][data-stage="working"] [data-testid="output-status"] [role="progressbar"]');
      if (!bar || Number(bar.getAttribute("aria-valuenow")) < wanted.least || Number(bar.getAttribute("aria-valuemax")) !== wanted.of) return;
      observer.disconnect();
      document.querySelector<HTMLButtonElement>('[data-testid="output-cancel"]')!.click();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true });
  }, when);

/** Three A3 sheets of the worktop, the output window open on "PNG" or "SVG" with all sheets. */
const threeSheets = async (app: AppUnderTest, format: "svg" | "png"): Promise<string> => {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await finished(page);
  const drawing = (await documentOf(page)).drawings![0]!;
  for (let i = 0; i < 2; i++) expect((await run(page, "drawing.sheet.add", { id: drawing.id })).ok).toBe(true);
  await finished(page);
  await page.getByTestId("output-button").click();
  await choose(page, format);
  await page.getByTestId("output-all").check();
  await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 90_000 });
  return drawing.name;
};

test("writing stops at the stop button: nothing is saved after it, and saving works afterwards", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await finished(page);
  await page.getByTestId("output-button").click();
  await choose(page, "png");
  await page.getByTestId("output-dpi-600").click();
  // An A3 sheet at 600 dpi is written in 18 bands; the first one done, the button is pressed.
  const [width, height] = await paperOf(page);
  expect([width, height]).toEqual([420, 297]);
  await stopWhileWriting(page, { least: 1, of: 18 });
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-status")).toHaveText("Gestoppt. Es wurde nichts weiter gespeichert.");
  await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-stage", "stopped");
  await expect(page.getByTestId("output-failure")).toHaveCount(0);
  expect((await files.calls()).filter((c) => c.kind === "save")).toHaveLength(0);
  await page.getByTestId("output-dpi-150").click();
  await saveAs(page, files, "nach-stopp.png");
  expect(app.errors).toEqual([]);
});

test("stopped between two files, the window says how many are saved, and those are in the folder", async ({ app, files }) => {
  test.setTimeout(300_000);
  await threeSheets(app, "png");
  const { page } = app;
  const folder = files.path("stopp");
  mkdirSync(folder);
  await files.answerOpen(folder);
  // Three A3 sheets at 300 dpi are five bands each: at the sixth the first file is written.
  await stopWhileWriting(page, { least: 6, of: 15 });
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-stage", "partly", { timeout: 90_000 });
  const saved = readdirSync(folder);
  expect(saved.length).toBeGreaterThan(0);
  expect(saved.length).toBeLessThan(3);
  await expect(page.getByTestId("output-status")).toContainText(`Gestoppt. ${saved.length} von 3 Dateien gespeichert.`);
  // Stopping is no failure of a file.
  await expect(page.getByTestId("output-failure")).toHaveCount(0);
  for (const name of saved) expect([...readFileSync(join(folder, name)).subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  expect(app.errors).toEqual([]);
});

test("while one picture is written, the window does not count pages it has not got", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await finished(page);
  await page.getByTestId("output-button").click();
  await choose(page, "png");
  await page.evaluate(() => {
    const said = new Set<string>();
    (window as unknown as { __said: Set<string> }).__said = said;
    new MutationObserver(() => {
      const status = document.querySelector('[data-testid="output-dialog"][data-stage="working"] [data-testid="output-status"]')?.textContent;
      if (status) said.add(status);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await saveAs(page, files, "ein-blatt.png");
  const said = await page.evaluate(() => [...(window as unknown as { __said: Set<string> }).__said]);
  expect(said.length).toBeGreaterThan(0);
  // One sheet makes one file of one page.
  expect(said.filter((text) => /Seite \d+ von ([2-9]|\d\d)/.test(text))).toEqual([]);
});

test("a file that cannot be written is named with its reason, the others are saved, and it can be tried again", async ({ app, files }) => {
  test.setTimeout(300_000);
  const drawing = await threeSheets(app, "svg");
  const { page } = app;
  const folder = files.path("teilweise");
  const names = [1, 2, 3].map((n) => `${drawing} Blatt ${n}.svg`);
  // A folder stands where the second file belongs: it cannot be written.
  mkdirSync(join(folder, names[1]!), { recursive: true });
  await files.answerOpen(folder);
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-existing")).toHaveText(names[1]!);
  await page.getByRole("button", { name: "Ersetzen" }).click();
  await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-stage", "partly", { timeout: 90_000 });
  await expect(page.getByTestId("output-status")).toContainText("2 von 3 Dateien gespeichert.");
  const failure = page.getByTestId("output-failure");
  await expect(failure).toContainText("1 Datei wurde nicht gespeichert.");
  await expect(failure).toContainText(names[1]!);
  await expect(failure).toContainText(/Die Datei wurde nicht gespeichert|Dort darfst du nicht schreiben/);
  await expect(failure).toContainText(/HC-EXPORT-00\d/);
  await expect(failure.getByRole("button", { name: /kopieren/i })).toBeVisible();
  // Nothing else is left in the folder, no half written file either.
  expect(readdirSync(folder).sort()).toEqual(names);
  for (const name of [names[0]!, names[2]!]) expect(checkSheetSvg(new Uint8Array(readFileSync(join(folder, name))))).toMatchObject({ width: 420, height: 297 });

  rmSync(join(folder, names[1]!), { recursive: true });
  await expect(page.getByTestId("output-save")).toHaveText("Erneut versuchen");
  await files.answerOpen(folder);
  await page.getByTestId("output-save").click();
  await page.getByRole("button", { name: "Ersetzen" }).click();
  await expect(page.getByTestId("output-saved")).toContainText("3 von 3 Dateien gespeichert.", { timeout: 90_000 });
  expect(checkSheetSvg(new Uint8Array(readFileSync(join(folder, names[1]!))))).toMatchObject({ width: 420, height: 297 });
  // The refused write of the second file is written down by the program.
  expect(app.errors).toEqual([]);
});

test("printing that fails says so and offers the same pages as a PDF", async ({ app, files }) => {
  test.setTimeout(300_000);
  mkdirSync(out, { recursive: true });
  const printed = await printedSheetsPath(app.electron);
  const { page } = app;
  await app.electron.evaluate(({ shell }) => {
    const g = globalThis as unknown as { __opened: string[] };
    g.__opened = [];
    shell.openPath = (path: string) => {
      g.__opened.push(path);
      return Promise.resolve("");
    };
  });
  // A folder in the place of what printing writes: the print job fails.
  rmSync(printed, { recursive: true, force: true });
  mkdirSync(printed);
  try {
    await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
    await page.getByTestId("drawing-button").click();
    await finished(page);
    await page.getByTestId("output-button").click();
    await choose(page, "print");
    await page.getByTestId("output-layout-reduced").click();
    await page.getByTestId("output-paper-A4").click();
    await page.getByTestId("output-save").click();
    const failure = page.getByTestId("output-failure");
    await expect(failure).toContainText("Drucken hat nicht geklappt. Du kannst die Seiten als PDF speichern und daraus drucken.");
    await expect(failure).toContainText("HC-DRAWING-PRINT");
    await expect(failure.getByRole("button", { name: /kopieren/i })).toBeVisible();
    await page.screenshot({ path: join(out, "print-failed-de-light.png"), animations: "disabled" });
    const path = files.path("statt-druck.pdf");
    await files.answerSave(path);
    await page.getByTestId("output-as-pdf").click();
    await expect(page.getByTestId("output-saved")).toContainText("statt-druck.pdf", { timeout: 90_000 });
    // The pages as they would have been printed: reduced onto A4.
    const pages = readPages(new Uint8Array(readFileSync(path)));
    expect(pages).toHaveLength(1);
    expect(pages[0]!.media[2]).toBeCloseTo((297 * 72) / 25.4, 0);
    expect(pages[0]!.media[3]).toBeCloseTo((210 * 72) / 25.4, 0);
    await expect.poll(() => app.electron.evaluate(() => (globalThis as unknown as { __opened: string[] }).__opened)).toEqual([path]);
  } finally {
    rmSync(printed, { recursive: true, force: true });
  }
  expect(app.errors).toEqual([]);
});

for (const [lang, mode, size] of [
  ["de", "light", { width: 1280, height: 720 }],
  ["de", "dark", { width: 1440, height: 900 }],
  ["en", "light", { width: 1440, height: 900 }],
  ["en", "dark", { width: 1280, height: 720 }],
] as const) {
  test(`the window in every format (${lang}, ${mode}, ${size.width})`, async ({ app }) => {
    test.setTimeout(300_000);
    mkdirSync(out, { recursive: true });
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang, mode, scale: 1, size });
    await page.getByTestId("drawing-button").click();
    await finished(page);
    const id = (await documentOf(page)).drawings![0]!.id;
    expect((await run(page, "drawing.sheet.add", { id })).ok).toBe(true);
    await page.getByTestId("sheet-tab").first().click();
    expect((await run(page, "drawing.setPaper", { id, paper: "A2", landscape: true })).ok).toBe(true);
    await finished(page);
    const shot = (name: string) => page.screenshot({ path: join(out, `window-${lang}-${mode}-${size.width}-${name}.png`), animations: "disabled" });
    await page.getByTestId("output-button").click();
    for (const format of ["pdf", "dxf", "outline", "svg", "png", "print"]) {
      await choose(page, format);
      await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 90_000 });
      // Nothing of the window leaves the screen, and saving stays in reach.
      const button = (await page.getByTestId("output-save").boundingBox())!;
      expect(button.y + button.height).toBeLessThanOrEqual(size.height);
      await shot(format);
    }
    await page.getByTestId("output-layout-tiled").click();
    await page.getByTestId("output-paper-A4").click();
    await expect(page.getByTestId("output-tiles")).toBeVisible();
    await shot("tiles");
    await page.getByTestId("output-layout-reduced").click();
    await expect(page.getByTestId("output-tiles")).toHaveCount(0);
    await shot("reduced");
    await page.getByTestId("output-close").click();
    expect(app.errors).toEqual([]);
  });
}
