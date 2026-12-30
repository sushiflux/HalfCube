// A sheet with a filled pictorial view, coordinate dimensions and their table of holes, a pitch circle, a sign of a change and a section with a bend: it goes out
// through the output window as PDF, SVG, PNG and DXF, and a lost dimension is announced and left out. It is still all there after saving, closing and opening
// again, and every step of it is undone and redone.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { checkSheetSvg } from "../../../app/src/drawing/svg/check.ts";
import { readPages } from "../../unit/drawing/pdf/read.ts";
import { buildFourth, documentOf, drawingOf, openDrawing, ready, run, sheetOf } from "../support/drawing-fourth.ts";
import { expect, test, type FilesHarness } from "../support/files.ts";
import { repoRoot } from "../support/paths.ts";

const out = join(repoRoot, "_build", "drawing-fourth");

const choose = async (page: Page, format: string): Promise<void> => {
  await page.getByTestId(`output-format-${format}`).click();
  await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-format", format);
  await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("output-preview")).toBeVisible();
};

const saveAs = async (page: Page, files: FilesHarness, name: string): Promise<Buffer> => {
  const path = files.path(name);
  await files.answerSave(path);
  await page.getByTestId("output-save").click();
  await expect(page.getByTestId("output-saved")).toContainText(name, { timeout: 90_000 });
  const data = readFileSync(path);
  writeFileSync(join(out, name), data);
  return data;
};

const dimensions = (dxf: string): number => dxf.match(/\r?\nDIMENSION\r?\n/g)?.length ?? 0;
const runsOf = (pdf: Buffer): string[] => readPages(new Uint8Array(pdf))[0]!.runs.map((r) => r.text);

test("the sheet goes out as PDF, SVG, PNG and DXF, and a lost dimension is announced and left out", async ({ app, files }) => {
  test.setTimeout(500_000);
  mkdirSync(out, { recursive: true });
  const { page } = app;
  await openDrawing(app);
  await buildFourth(page);
  await page.screenshot({ path: join(out, "sheet.png") });

  await page.getByTestId("output-button").click();
  const window_ = page.getByTestId("output-dialog");
  await choose(page, "pdf");
  await expect(window_).not.toContainText("verloren");
  await page.screenshot({ path: join(out, "output-pdf.png") });
  const pdf = await saveAs(page, files, "vier.pdf");
  const [first] = readPages(new Uint8Array(pdf));
  // The filling is a picture, and the lines are painted over it.
  expect(first!.images.length).toBeGreaterThan(0);
  const filling = first!.content.indexOf(`/${first!.images[0]!.name} Do`);
  expect(filling).toBeGreaterThanOrEqual(0);
  expect(first!.content.lastIndexOf("\nS\n")).toBeGreaterThan(filling);
  expect(runsOf(pdf).join("|")).toContain("Bohrung versetzt");

  await choose(page, "svg");
  const svg = await saveAs(page, files, "vier.svg");
  checkSheetSvg(new Uint8Array(svg));
  expect(svg.toString("utf8")).toContain("<image ");
  expect(svg.toString("utf8").lastIndexOf("<path")).toBeGreaterThan(svg.toString("utf8").indexOf("<image "));

  await choose(page, "png");
  await page.getByTestId("output-dpi-150").click();
  const png = await saveAs(page, files, "vier.png");
  expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  expect(png.readUInt32BE(16)).toBeGreaterThan(1000);

  await choose(page, "dxf");
  await expect(page.getByTestId("output-notes")).toContainText("Die Schattierung ist im DXF nicht enthalten.");
  await page.screenshot({ path: join(out, "output-dxf.png") });
  const whole = (await saveAs(page, files, "vier.dxf")).toString("latin1");
  await expect(page.getByTestId("output-messages")).toContainText("Die Schattierung ist im DXF nicht enthalten.");
  expect(whole.trimEnd().endsWith("EOF")).toBe(true);
  expect(whole).toContain("Bohrung versetzt");
  const before = dimensions(whole);
  expect(before).toBeGreaterThan(0);
  await page.getByTestId("output-done").click();

  // The hole beside the circle is switched off: its coordinate dimensions and its row are lost.
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-design").click();
  await run(page, "timeline.setSuppressed", { steps: ["f6"], suppressed: true });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(page.locator('[data-testid="sheet-hole-row-state"][data-state="lost"]')).toHaveCount(1);
  await page.screenshot({ path: join(out, "sheet-lost.png") });

  await page.getByTestId("output-button").click();
  await choose(page, "dxf");
  const notes = page.getByTestId("output-notes");
  await expect(notes).toContainText(/(hat seine|haben ihre) Kante verloren und fehl/);
  // The two coordinates of that hole, and the size said for all five holes.
  await expect(notes).toContainText("3 Maße haben ihre Kante verloren und fehlen in der Ausgabe.");
  await expect(notes).toContainText("Bohrung 5 gibt es nicht mehr. Sie fehlt auf dem Papier.");
  await page.screenshot({ path: join(out, "output-lost.png") });
  const after = (await saveAs(page, files, "verloren.dxf")).toString("latin1");
  // Coordinate dimensions are lines and texts in the file; of the three only the size of the holes is a dimension entity.
  expect(dimensions(after)).toBe(before - 1);
  await choose(page, "pdf");
  await expect(notes).toContainText("verloren");
  const gone = runsOf(await saveAs(page, files, "verloren.pdf"));
  // The coordinates 135 and 78 and the row of the table are not on the paper; the others are.
  for (const value of ["135", "78"]) {
    expect(runsOf(pdf)).toContain(value);
    expect(gone).not.toContain(value);
  }
  expect(gone).toContain("110");
  await page.getByTestId("output-done").click();
  expect(app.errors).toEqual([]);
});

test("saved, closed and opened again the sheet holds everything, and every step is undone and redone", async ({ app, files }) => {
  test.setTimeout(500_000);
  const { page } = app;
  await openDrawing(app);
  const states = await buildFourth(page);
  const drawings = async (): Promise<string> => JSON.stringify((await documentOf(page)).drawings);
  const sheet = await sheetOf(page);
  expect(sheet.holeTables).toHaveLength(1);
  expect(sheet.centres?.length).toBeGreaterThan(0);
  expect(sheet.revisionMarks).toHaveLength(1);
  expect(sheet.views.find((v) => v.kind === "pictorial")!.shaded).toBe(true);
  expect(sheet.views.find((v) => v.kind === "section")!.cut!.bend).toBeDefined();
  expect(sheet.dimensions.some((d) => d.ordinate)).toBe(true);
  expect((await drawingOf(page)).revisions).toHaveLength(1);

  // Back step by step to the sheet as it was made, and forward again.
  for (let i = states.length - 2; i >= 0; i--) {
    await page.keyboard.press("Control+z");
    await expect.poll(drawings, { message: `undone to state ${i}` }).toBe(states[i]);
    await ready(page);
  }
  for (let i = 1; i < states.length; i++) {
    await page.keyboard.press("Control+y");
    await expect.poll(drawings, { message: `redone to state ${i}` }).toBe(states[i]);
    await ready(page);
  }
  await expect(page.getByTestId("drawing-paper").locator("svg image").first()).toBeAttached({ timeout: 60_000 });

  const target = files.path("vier.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect.poll(async () => (await documentOf(page)).drawings ?? []).toHaveLength(0);
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect.poll(async () => (await documentOf(page)).drawings?.length).toBe(1);
  expect(JSON.parse(await drawings())).toEqual(JSON.parse(states.at(-1)!));
  if ((await page.getByTestId("drawing-stage").count()) === 0) await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(page.getByTestId("drawing-paper").locator("svg image").first()).toBeAttached({ timeout: 60_000 });
  await expect(page.getByTestId("drawing-notices-toggle")).toHaveCount(0);
  await expect(page.getByTestId("sheet-hole-row-state")).toHaveCount(0);
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, "reopened.png") });
  expect(app.errors).toEqual([]);
});
