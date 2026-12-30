// Ordinate dimensions with a table of holes, a pitch circle, a sign at a changed place and the template for new drawings, in the program.
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/files.ts";
import { SESSION_KEY } from "../support/manual-shots.ts";
import { boxOn, cylinderOn, documentWith, openScene } from "../support/inspect.ts";
import { openTool } from "../support/tools.ts";

/** A plate of 160 x 100 x 10 with four holes on a circle and one beside it. */
const plate = (): HalfCubeDocument => {
  const holes: readonly (readonly [number, number])[] = [[30, 0], [0, 30], [-30, 0], [0, -30], [55, 28]];
  return documentWith(
    [
      boxOn("f1", "Platte", [0, 0], [160, 100, 10], { body: "b1" }),
      ...holes.map(([x, y], i) => cylinderOn(`f${i + 2}`, `Loch ${i + 1}`, [x, y], 8, 30, { body: "b1", operation: "cut" })),
    ],
    [{ id: "b1", name: "Platte", createdBy: "f1" }],
  );
};

interface Hooks {
  __halfcube: {
    model: {
      document: { getSnapshot(): HalfCubeDocument };
      commands: { run(id: string, params?: object): Promise<{ ok: boolean; error?: { message: string } }> };
    };
  };
}
const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const sheetOf = async (page: Page): Promise<DrawingSheet> => (await documentOf(page)).drawings![0]!.sheets[0]!;
const run = async (page: Page, id: string, params: object = {}): Promise<void> => {
  const answer = await page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values), [id, params] as const);
  expect(answer.ok, `${id}: ${answer.error?.message}`).toBe(true);
};
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
};
const open = async (app: Parameters<typeof openScene>[0], mode: "light" | "dark", size = { width: 1440, height: 900 }): Promise<void> => {
  await openScene(app, await app.page.context().newCDPSession(app.page), plate(), 1, { lang: "de", mode, scale: 1, size });
  await app.page.getByTestId("drawing-button").click();
  await ready(app.page);
};
const tool = async (page: Page, name: string): Promise<void> => {
  await page.getByTestId("tool-drawingByHand").click();
  await page.getByTestId(`drawing-hand-${name}`).click();
  await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
};
/** The places on the screen of all things with this test id, left to right, then top to bottom. */
const places = async (page: Page, testId: string): Promise<{ x: number; y: number; r: number }[]> => {
  await expect(page.getByTestId(testId).first()).toBeAttached();
  const found = await page.getByTestId(testId).evaluateAll((all) => all.map((el) => {
    const box = el.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, r: box.width / 2 };
  }));
  return found.sort((a, b) => a.x - b.x || a.y - b.y);
};
const click = (page: Page, p: { x: number; y: number }): Promise<void> => page.mouse.click(p.x, p.y);
const shot = (page: Page, name: string, mode: string): Promise<Buffer> => page.screenshot({ path: `_build/drawing-coordinates/${name}-${mode}.png` });

/** The dots of the holes that can be picked, in the view that shows all five of them as circles. */
const holeDots = async (page: Page): Promise<{ x: number; y: number }[]> => places(page, "sheet-coordinate-hole");

for (const mode of ["light", "dark"] as const) {
  test(`ordinate dimensions with their table, a pitch circle and a sign, ${mode}`, async ({ app }) => {
    test.setTimeout(400_000);
    await open(app, mode);
    const { page } = app;
    const before = await sheetOf(page);
    const hint = page.getByTestId("drawing-hand-hint");

    // Ordinate dimensions: a corner, the holes, the table, Enter.
    await page.getByTestId("tool-drawingByHand").click();
    await expect(page.getByTestId("drawing-hand-ordinate")).toBeVisible();
    await shot(page, "menu", mode);
    await page.getByTestId("drawing-hand-ordinate").click();
    const corners = await places(page, "sheet-coordinate-corner");
    await shot(page, "ordinate-start", mode);
    // The lower left corner of the leftmost view.
    const left = corners.filter((c) => c.x < corners[0]!.x + 2);
    const origin = left.at(-1)!;
    await click(page, origin);
    await expect(page.getByTestId("sheet-coordinate-origin")).toHaveCount(1);
    await expect(page.getByTestId("drawing-hand-done")).toBeDisabled();
    const dots = await holeDots(page);
    expect(dots).toHaveLength(5);
    for (const dot of dots) await click(page, dot);
    await expect(page.getByTestId("drawing-hand-count")).toHaveText("5 gewählt");
    await page.getByTestId("drawing-hand-table").click();
    // The automatic dimensions that would say the same are left out unless this is switched off.
    await expect(page.getByTestId("drawing-hand-replace")).toBeChecked();
    await page.mouse.move(dots[4]!.x, dots[4]!.y + 40);
    await shot(page, "ordinate-picked", mode);
    await page.keyboard.press("Enter");
    await expect(hint).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("status-bar")).toContainText(/\d+ doppelte Maße weggelassen/);
    await ready(page);
    const made = await sheetOf(page);
    const ordinates = made.dimensions.filter((d) => d.ordinate);
    expect(ordinates.length).toBeGreaterThan(0);
    expect(made.dimensions.length - ordinates.length).toBeLessThan(before.dimensions.length);
    expect(made.holeTables).toHaveLength(1);
    await shot(page, "ordinate-done", mode);
    // One undo step, right after Enter.
    await page.keyboard.press("Control+z");
    await expect.poll(async () => await sheetOf(page)).toEqual(before);
    await page.keyboard.press("Control+y");
    await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
    await ready(page);

    // The card of one of them: the Delete key takes that one, the entry behind the dots all from this origin.
    const count = async (): Promise<number> => (await sheetOf(page)).dimensions.filter((d) => d.ordinate).length;
    const choose = async (): Promise<void> => {
      await page.getByTestId(`sheet-dimension-${ordinates[1]!.id}`).focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-bar")).toBeVisible();
    };
    await choose();
    await page.keyboard.press("Delete");
    await expect.poll(count).toBe(ordinates.length - 1);
    await page.keyboard.press("Control+z");
    await expect.poll(count).toBe(ordinates.length);
    await ready(page);
    await choose();
    await page.getByTestId("sheet-bar-more").click();
    await shot(page, "ordinate-card", mode);
    await page.getByTestId("sheet-bar-delete-set").click();
    await expect.poll(count).toBe(0);
    expect((await sheetOf(page)).holeTables).toHaveLength(1);
    await expect(page.getByTestId("drawing-table")).toBeFocused();
    await page.keyboard.press("Control+z");
    await expect.poll(count).toBe(ordinates.length);
    await ready(page);

    // The table: a row is chosen by a click, moved by a drag, and a row taken out.
    const rows = await places(page, "sheet-hand-holeRow");
    await click(page, rows[0]!);
    const bar = page.getByTestId("sheet-hand-bar");
    await expect(bar).toContainText("Lochtabelle");
    await expect(bar).toContainText("Zeile 1");
    await shot(page, "table-row", mode);
    const place = (await sheetOf(page)).holeTables![0]!.place;
    await page.mouse.move(rows[0]!.x, rows[0]!.y);
    await page.mouse.down();
    await page.mouse.move(rows[0]!.x + 60, rows[0]!.y + 40, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await sheetOf(page)).holeTables![0]!.place.x).toBeGreaterThan(place.x + 1);
    await ready(page);
    await click(page, (await places(page, "sheet-hand-holeRow"))[0]!);
    await page.getByTestId("sheet-hole-remove").click();
    await expect.poll(async () => (await sheetOf(page)).holeTables![0]!.holes.length).toBe(made.holeTables![0]!.holes.length - 1);
    await ready(page);
    await page.getByTestId("sheet-hand-delete").click();
    await expect.poll(async () => (await sheetOf(page)).holeTables?.length ?? 0).toBe(0);
    await ready(page);

    // The pitch circle: a hole off the circle says why at once, four on it make the circle.
    const centres = (await sheetOf(page)).centres?.length ?? 0;
    await tool(page, "pitch");
    const all = await holeDots(page);
    const rightmost = all.at(-1)!;
    for (const dot of [all[0]!, all[1]!, all[2]!, rightmost]) await click(page, dot);
    await expect(page.getByTestId("drawing-hand-refusal")).toContainText("nicht auf einem gemeinsamen Kreis");
    await expect(page.getByTestId("drawing-hand-done")).toBeDisabled();
    await shot(page, "pitch-refused", mode);
    await click(page, rightmost);
    await click(page, all[3]!);
    await expect(page.getByTestId("sheet-pitch-preview")).toBeVisible();
    await expect(page.getByTestId("drawing-hand-refusal")).toHaveCount(0);
    await shot(page, "pitch-picked", mode);
    await page.getByTestId("drawing-hand-done").click();
    await expect.poll(async () => (await sheetOf(page)).centres?.length ?? 0).toBe(centres + 1);
    await expect(hint).toHaveCount(0);
    await ready(page);

    // A sign without any row asks for the first one; closing without one ends the tool.
    await tool(page, "mark");
    await expect(page.getByTestId("sheet-revisions")).toBeVisible();
    await shot(page, "mark-no-row", mode);
    await page.keyboard.press("Escape");
    await expect(hint).toHaveCount(0);
    const drawing = (await documentOf(page)).drawings![0]!;
    await run(page, "drawing.revision.add", { id: drawing.id, mark: "A", text: "Bohrung versetzt" });
    await run(page, "drawing.revision.add", { id: drawing.id, mark: "B", text: "Ecke gefast" });
    await ready(page);
    await tool(page, "mark");
    const at = { x: rightmost.x + 30, y: rightmost.y - 30 };
    await page.mouse.move(at.x, at.y);
    await expect(page.getByTestId("sheet-mark-preview")).toBeVisible();
    await shot(page, "mark-set", mode);
    await click(page, at);
    await expect.poll(async () => (await sheetOf(page)).revisionMarks?.length).toBe(1);
    await ready(page);
    await expect(bar).toContainText("Änderungsmarke");
    await shot(page, "mark-chosen", mode);
    const sign = (await sheetOf(page)).revisionMarks![0]!;
    await bar.getByTestId("sheet-mark-row-0").click();
    await expect.poll(async () => (await sheetOf(page)).revisionMarks![0]!.revision).not.toBe(sign.revision);
    await ready(page);
    const stood = JSON.stringify((await sheetOf(page)).revisionMarks![0]);
    const handle = (await page.getByTestId("sheet-hand-revisionMark").boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + 50, handle.y - 30, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => JSON.stringify((await sheetOf(page)).revisionMarks![0])).not.toBe(stood);
    await ready(page);
    await page.getByTestId("sheet-hand-revisionMark").focus();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await sheetOf(page)).revisionMarks?.length ?? 0).toBe(0);

    // The sheet as template for new drawings, and forgetting it.
    await page.getByTestId("tool-drawingPaper").click();
    await page.getByTestId("sheet-template-keep").click();
    await expect(page.getByTestId("sheet-template-holds")).toContainText("Gemerkt: A");
    await shot(page, "template-paper", mode);
    await page.keyboard.press("Escape");
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-drawings").click();
    await expect(page.getByTestId("drawing-own-template-holds")).toContainText("Gemerkt: A");
    await page.getByTestId("drawing-own-template").scrollIntoViewIfNeeded();
    await shot(page, "template-settings", mode);
    await page.keyboard.press("Escape");
    await page.getByTestId("tool-drawingPaper").click();
    await page.getByTestId("sheet-template-forget").click();
    await expect(page.getByTestId("sheet-template-forget")).toHaveCount(0);
    await expect(page.getByTestId("sheet-template-keep")).toBeFocused();
    expect(app.errors).toEqual([]);
  });
}

for (const mode of ["light", "dark"] as const) {
  test(`a damaged template is named on the sheet and can be forgotten, ${mode}`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    // Stored before the page loads, as a file that was damaged while the program was closed.
    await app.open(`?screen=main&lang=de&theme=praezision&mode=${mode}`, { "settings.updateCheck": "manual", "drawing.template": "kaputt" }, { [SESSION_KEY]: serializeDocument(plate()) });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    const notice = page.getByTestId("drawing-template-damaged");
    await expect(notice).toContainText("beschädigt");
    await shot(page, "template-damaged", mode);
    await page.getByTestId("drawing-template-forget").click();
    await expect(notice).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

for (const mode of ["light", "dark"] as const) {
  test(`ordinate dimensions with the keyboard, and a row whose hole is gone, ${mode}`, async ({ app }) => {
    test.setTimeout(300_000);
    await open(app, mode);
    const { page } = app;
    const canvas = page.getByTestId("sheet-hand");
    await tool(page, "ordinate");
    await canvas.focus();
    const ways = ["ArrowLeft", "ArrowDown", "ArrowUp", "ArrowRight"] as const;
    // The arrows go from thing to thing; Space takes what they stand on until the origin is there.
    for (let i = 0; i < 40 && (await page.getByTestId("drawing-hand-count").count()) === 0; i++) {
      await page.keyboard.press(ways[i % 7 % 4]!);
      await page.keyboard.press("Space");
    }
    await expect(page.getByTestId("drawing-hand-count")).toHaveText("0 gewählt");
    const picked = page.getByTestId("sheet-coordinate-picked");
    for (let i = 0; i < 60 && (await picked.count()) < 3; i++) {
      await page.keyboard.press(ways[i % 7 % 4]!);
      const count = await picked.count();
      await page.keyboard.press("Space");
      // Space on a hole that is taken gives it back; take it again.
      if ((await picked.count()) < count) await page.keyboard.press("Space");
    }
    await expect.poll(() => picked.count()).toBeGreaterThanOrEqual(3);
    // Esc drops what was picked and keeps the tool; then it is done with the mouse for the table.
    await page.keyboard.press("Escape");
    await expect(picked).toHaveCount(0);
    await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
    const corners = await places(page, "sheet-coordinate-corner");
    await click(page, corners.filter((c) => c.x < corners[0]!.x + 2).at(-1)!);
    for (const dot of await holeDots(page)) await click(page, dot);
    await page.getByTestId("drawing-hand-table").click();
    await page.getByTestId("drawing-hand-done").click();
    await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
    await ready(page);
    expect((await sheetOf(page)).dimensions.filter((d) => d.ordinate).length).toBeGreaterThan(0);

    // The step of one hole is switched off: its row is red and can be taken out.
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
    await run(page, "timeline.setSuppressed", { steps: ["f3"], suppressed: true });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    const lost = page.locator('[data-testid="sheet-hole-row-state"][data-state="lost"]');
    await expect(lost).toHaveCount(1);
    const box = (await lost.boundingBox())!;
    await click(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect(page.getByTestId("sheet-hand-bar")).toContainText("Bohrung fehlt");
    await shot(page, "table-lost", mode);
    await page.keyboard.press("Delete");
    await expect(lost).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
}

/** The four corners of the view from above, on the screen: the lower of the two views at the left. */
const topCorners = async (page: Page): Promise<{ left: number; top: number; right: number; bottom: number }> => {
  const corners = await places(page, "sheet-coordinate-corner");
  const left = corners[0]!.x;
  const [, , upper, lower] = corners.filter((c) => c.x < left + 2).sort((a, b) => a.y - b.y);
  const right = Math.max(...corners.filter((c) => Math.abs(c.y - lower!.y) < 2).map((c) => c.x));
  return { left, top: upper!.y, right, bottom: lower!.y };
};

for (const mode of ["light", "dark"] as const) {
  test(`an origin of two edges, and a changed row of the table that is accepted, ${mode}`, async ({ app }) => {
    test.setTimeout(300_000);
    await open(app, mode);
    const { page } = app;
    await tool(page, "ordinate");
    const view = await topCorners(page);
    // The left edge first, then the lower one.
    await click(page, { x: view.left, y: (view.top + view.bottom) / 2 });
    await expect(page.getByTestId("drawing-hand-hint")).toContainText("waagerechte Kante");
    await click(page, { x: (view.left + view.right) / 2, y: view.bottom });
    await expect(page.getByTestId("drawing-hand-count")).toHaveText("0 gewählt");
    for (const dot of await holeDots(page)) await click(page, dot);
    await page.getByTestId("drawing-hand-table").click();
    await shot(page, "ordinate-edges", mode);
    await page.getByTestId("drawing-hand-done").click();
    await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
    await ready(page);
    expect((await sheetOf(page)).dimensions.filter((d) => d.ordinate).map((d) => d.was)).toContain(50);

    // The part comes back with one hole two millimetres further to the right.
    const document = await documentOf(page);
    const moved = { ...document, timeline: document.timeline.map((step) => (step.id === "f2" && step.type === "cylinder" ? { ...step, center: { ...step.center, x: step.center.x + 2 } } : step)) };
    await app.open(`?screen=main&lang=de&theme=praezision&mode=${mode}`, { "settings.updateCheck": "manual" }, { [SESSION_KEY]: serializeDocument(moved) });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    const changed = page.locator('[data-testid="sheet-hole-row-state"][data-state="changed"]');
    await expect(changed).toHaveCount(1);
    const box = (await changed.boundingBox())!;
    await click(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect(page.getByTestId("sheet-hand-bar")).toContainText("geändert");
    await shot(page, "table-changed", mode);
    await page.getByTestId("sheet-hole-accept").click();
    await expect(changed).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test(`a sign of a long table of changes takes its row from a list, ${mode}`, async ({ app }) => {
    test.setTimeout(240_000);
    await open(app, mode);
    const { page } = app;
    const drawing = (await documentOf(page)).drawings![0]!;
    for (let i = 0; i < 10; i++) await run(page, "drawing.revision.add", { id: drawing.id, mark: String.fromCharCode(65 + i), text: `Änderung ${i + 1}` });
    await ready(page);
    await tool(page, "mark");
    const rows = page.getByTestId("sheet-mark-rows");
    await expect(rows).toHaveText("J");
    await rows.click();
    await expect(page.getByTestId("sheet-mark-row-menu")).toBeVisible();
    await shot(page, "mark-rows", mode);
    await page.getByTestId("sheet-mark-row-2").click();
    await expect(rows).toHaveText("C");
    await expect(rows).toBeFocused();
    const sheet = (await page.getByTestId("drawing-stage").getByTestId("sheet-svg").boundingBox())!;
    await click(page, { x: sheet.x + sheet.width * 0.6, y: sheet.y + sheet.height * 0.45 });
    await expect.poll(async () => (await sheetOf(page)).revisionMarks?.length).toBe(1);
    await ready(page);
    const revisions = (await documentOf(page)).drawings![0]!.revisions!;
    expect((await sheetOf(page)).revisionMarks![0]!.revision).toBe(revisions[2]!.id);
    await expect(rows).toHaveText("C");
    await rows.click();
    await page.getByTestId("sheet-mark-row-0").click();
    // A row gets its id when the first sign names it.
    await expect.poll(async () => {
      const now = await documentOf(page);
      const first = now.drawings![0]!.revisions![0]!.id;
      return first !== undefined && now.drawings![0]!.sheets[0]!.revisionMarks![0]!.revision === first;
    }).toBe(true);
    expect(app.errors).toEqual([]);
  });
}

for (const mode of ["light", "dark"] as const) {
  test(`at the narrowest window nothing in the hint moves while holes are picked, ${mode}`, async ({ app }) => {
    test.setTimeout(240_000);
    await open(app, mode, { width: 960, height: 600 });
    const { page } = app;
    // This narrow, the button for drawing by hand stands in the list of its group.
    await openTool(page, "marks", "drawingByHand");
    await page.getByTestId("drawing-hand-ordinate").click();
    await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
    const view = await topCorners(page);
    await click(page, { x: view.left, y: view.bottom });
    const boxes = async () => Promise.all(["drawing-hand-table", "drawing-hand-replace", "drawing-hand-done", "drawing-hand-hint"].map((id) => page.getByTestId(id).boundingBox()));
    const before = await boxes();
    for (const dot of await holeDots(page)) await click(page, dot);
    await page.getByTestId("drawing-hand-table").click();
    await page.getByTestId("drawing-hand-replace").click();
    await expect(page.getByTestId("drawing-hand-replace")).not.toBeChecked();
    expect(await boxes()).toEqual(before);
    await shot(page, "ordinate-narrow", mode);
    // Switched off, every automatic dimension stays.
    const automatic = async () => (await sheetOf(page)).dimensions.filter((d) => !d.ordinate).length;
    const kept = await automatic();
    await page.getByTestId("drawing-hand-done").click();
    await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
    expect(await automatic()).toBe(kept);
    expect(app.errors).toEqual([]);
  });
}
