// A closed spline in the real program, drawn with the mouse: the pointer snaps to the first point, the hint and the preview say what a click does,
// the click closes the spline; it is closed and opened again with the button at the selection; it is extruded, two of them carry a loft, and both
// are there again after saving and opening the project; it is copied and pasted with the keyboard, and so is the body made of it. German and English.
import type { Page } from "@playwright/test";
import { expect, expectOneBodyWithVolume, extrudeWithDialog, fileMenu, openMain as openFresh, readDocument, saveAs, test } from "../support/files.ts";
import { clickWorld, documentBodies, frameRow, hoverWorld, idle, must, openFromMenu, openMain, mm, shown } from "../support/block4.ts";
import { FRONT_RIGHT, lookFrom, modelSettled, setFilters, undoKey } from "../support/block5.ts";
import { chooseModify, onCurve, readSketch } from "../support/sketch-modify.ts";
import { at, chooseTool, clickAt, readView, sessionState, settled } from "../support/sketch-drive.ts";

const LOOP: [number, number][] = [[-30, -18], [24, -22], [34, 12], [2, 28], [-32, 14]];
const prompt = (page: Page) => page.getByTestId("sketch-prompt");
const TEXT = {
  de: { next: "Klick auf den ersten Punkt schließt", closing: "Klick schließt den Spline", close: "Spline schließen", open: "Spline öffnen" },
  en: { next: "Click the first point to close", closing: "Click to close the spline", close: "Close spline", open: "Open spline" },
} as const;

/** Draws the points with a spline tool and closes the curve with a click a few pixels beside the first one. */
async function drawClosed(page: Page, tool: "splineFit" | "splineCtrl", points: readonly [number, number][]): Promise<void> {
  const before = (await readView(page)).splines.length;
  await chooseTool(page, tool);
  await clickAt(page, ...points);
  const first = await at(page, points[0]![0], points[0]![1], 4, -3);
  await page.mouse.move(first.x, first.y, { steps: 6 });
  await expect(prompt(page)).toHaveAttribute("data-prompt", `${tool}Closing`);
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await readView(page)).splines.length).toBe(before + 1);
}

type ClosedSpline = { id: string; periodic?: boolean; poles: string[]; fit?: { point: string }[] };
const splines = async (page: Page) => (await readView(page)).splines as unknown as ClosedSpline[];

for (const lang of ["de", "en"] as const) {
  for (const tool of ["splineFit", "splineCtrl"] as const) {
    test(`${tool}: a click on the first point closes the spline, the button at the selection opens and closes it again (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      await page.getByTestId("tool-sketch").click();
      await page.getByTestId("tree-row-plane:xy").click();
      await expect(page.getByTestId("tool-line")).toBeEnabled({ timeout: 30_000 });
      await settled(page);

      await chooseTool(page, tool);
      await clickAt(page, ...LOOP.slice(0, 2));
      await expect(prompt(page)).toHaveAttribute("data-prompt", `${tool}Next`);
      await clickAt(page, LOOP[2]!);
      await expect(prompt(page)).toHaveAttribute("data-prompt", `${tool}Close`);
      await expect(prompt(page)).toContainText(tool === "splineFit" ? TEXT[lang].next : lang === "de" ? "Klick auf den ersten schließt" : "Click the first one to close");
      await clickAt(page, ...LOOP.slice(3));
      const first = await at(page, ...LOOP[0]!, 4, -3);
      await page.mouse.move(first.x, first.y, { steps: 6 });
      await expect(prompt(page)).toContainText(TEXT[lang].closing);
      // The pointer sits on the first point, not beside it.
      const cursor = (await sessionState(page)).cursor!;
      expect(Math.hypot(cursor.at[0] - LOOP[0]![0], cursor.at[1] - LOOP[0]![1])).toBeLessThan(0.5);
      expect(cursor).toMatchObject({ snapped: true });
      await page.mouse.down();
      await page.mouse.up();
      await expect.poll(async () => (await splines(page)).length).toBe(1);
      const made = (await splines(page))[0]!;
      expect(made).toMatchObject({ periodic: true });
      expect(made.poles).toHaveLength(5);
      const view = await readView(page);
      expect(view.profiles).toHaveLength(1);
      expect(view.constraints).toEqual([]);

      // Esc: the select tool. A click on the curve selects it; the button says what it does.
      await page.keyboard.press("Escape");
      await page.evaluate((id) => (window as unknown as { __halfcube: { session: { select(ids: string[]): void } } }).__halfcube.session.select([id]), made.id);
      const button = page.getByTestId("sketch-spline-close");
      await expect(button).toContainText(TEXT[lang].open);
      await button.click();
      await expect.poll(async () => (await splines(page))[0]!.periodic ?? false).toBe(false);
      expect((await readView(page)).profiles).toHaveLength(0);
      await expect(button).toContainText(TEXT[lang].close);
      await button.click();
      await expect.poll(async () => (await splines(page))[0]!.periodic ?? false).toBe(true);
      await expect.poll(async () => (await readView(page)).profiles.length).toBe(1);
      expect((await splines(page))[0]!.id).toBe(made.id);
      await page.getByTestId("undo").click();
      await expect.poll(async () => (await splines(page))[0]!.periodic ?? false).toBe(false);
      expect(app.errors).toEqual([]);
    });
  }
}

test("dragging a point of a closed spline keeps it closed, and the offset tool makes a closed copy", async ({ app }) => {
  const page = await openMain(app, "en");
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("tool-line")).toBeEnabled({ timeout: 30_000 });
  await settled(page);
  await drawClosed(page, "splineFit", LOOP);
  await page.keyboard.press("Escape");
  const from = await at(page, ...LOOP[2]!);
  const to = await at(page, 42, 18);
  await page.mouse.move(from.x, from.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  const id = (await splines(page))[0]!;
  const dragged = async () => (await readView(page)).points.find((p) => p.id === id.fit![2]!.point)!;
  await expect.poll(async () => Math.hypot((await dragged()).x - 42, (await dragged()).y - 18)).toBeLessThan(1);
  expect((await splines(page))[0]).toMatchObject({ periodic: true });
  expect((await readView(page)).profiles).toHaveLength(1);

  await chooseModify(page, "offset");
  // Between the first two points, on the lower side of the curve.
  const [u, v] = onCurve(await readSketch(page), id.id, 0.1);
  await clickAt(page, [u, v]);
  const out = await at(page, u, v - 8);
  await page.mouse.move(out.x, out.y, { steps: 6 });
  await page.keyboard.type("4");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await splines(page)).length, { timeout: 20_000 }).toBe(2);
  expect((await splines(page)).map((n) => n.periodic)).toEqual([true, true]);
  expect((await readView(page)).profiles).toHaveLength(2);
  expect(app.errors).toEqual([]);
});

test("a closed spline is extruded, and is closed again after saving and opening the project", async ({ app, files }) => {
  const { page } = app;
  await openFresh(app, "en");
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("tool-line")).toBeEnabled({ timeout: 30_000 });
  await settled(page);
  await drawClosed(page, "splineFit", LOOP);
  const { area } = (await readView(page)).profiles[0]!;
  expect(area).toBeGreaterThan(1000);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  await extrudeWithDialog(page, "10");
  await expectOneBodyWithVolume(page, area * 10);
  const target = files.path("closed.hcube");
  await saveAs(page, files, target);
  await fileMenu(page, "new");
  await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
  await files.answerOpen(target);
  await fileMenu(page, "open");
  await expect(page.getByTestId("document-name")).toHaveText("closed.hcube");
  await expectOneBodyWithVolume(page, area * 10);
  await page.getByTestId("timeline-step-f1").dblclick();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await splines(page))[0]).toMatchObject({ periodic: true });
  expect((await readView(page)).profiles[0]!.area).toBeCloseTo(area, 3);
  expect(app.errors).toEqual([]);
});

test("two closed splines carry a loft, its sections clicked in the view", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "en");
  const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(30) });
  await expect(page.getByTestId(`timeline-step-${level.feature as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  const areas: number[] = [];
  for (const [where, points, tool] of [
    [{ plane: "xy" }, LOOP, "splineFit"],
    [{ constructionPlane: level.feature }, LOOP.map(([x, y]): [number, number] => [x * 0.6, y * 0.6]), "splineCtrl"],
  ] as const) {
    await must(page, "sketch.create", where);
    await expect(page.getByTestId("tool-line")).toBeEnabled({ timeout: 30_000 });
    await settled(page);
    await drawClosed(page, tool, points);
    areas.push((await readView(page)).profiles[0]!.area);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 30_000 });
  }
  await openFromMenu(page, "create", "loft");
  await expect(page.getByTestId("loft-dialog")).toBeVisible({ timeout: 15_000 });
  await frameRow(page, [-30, 0, 15], [30, 0, 15]);
  await clickWorld(page, [8, -14, 0], "profile");
  // Beside the Z axis, which wins over an area near it.
  await clickWorld(page, [8, 0, 30], "profile");
  await expect(page.getByTestId("loft-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("loft-ok").click();
  await expect(page.getByTestId("loft-dialog")).toHaveCount(0, { timeout: 30_000 });
  const bodies = await documentBodies(page);
  expect(bodies).toHaveLength(1);
  // Between the two areas over the whole height.
  const volume = (await shown(page)).find((b) => b.id === bodies[0]!.id)!.volume;
  expect(volume).toBeGreaterThan(Math.min(...areas) * 30);
  expect(volume).toBeLessThan(Math.max(...areas) * 30);
  expect(app.errors).toEqual([]);
});

for (const tool of ["splineFit", "splineCtrl"] as const) {
  test(`${tool}: Ctrl+C and Ctrl+V copy a closed spline in its sketch and the body made of it, all of it is there after saving and opening`, async ({ app, files }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await openFresh(app, "en");
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("tool-line")).toBeEnabled({ timeout: 30_000 });
    await settled(page);
    await drawClosed(page, tool, LOOP);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
    const source = (await splines(page))[0]!;
    const { area } = (await readView(page)).profiles[0]!;

    // The spline is clicked, copied, and pasted where the pointer is.
    const drawn = await readSketch(page);
    const points = [...drawn.points.values()];
    // Where no point is near, which would win over the curve.
    const free = Array.from({ length: 40 }, (_, i) => onCurve(drawn, source.id, i / 40)).map((on) => ({ on, gap: Math.min(...points.map((q) => Math.hypot(q.x - on[0], q.y - on[1]))) }));
    await clickAt(page, free.reduce((a, b) => (b.gap > a.gap ? b : a)).on);
    await expect.poll(async () => (await sessionState(page)).selection).toEqual([source.id]);
    await page.keyboard.press("Control+c");
    await expect(page.getByTestId("status-message")).toContainText("1 sketch element copied");
    const there = await at(page, 70, -30);
    await page.mouse.move(there.x, there.y, { steps: 6 });
    await page.keyboard.press("Control+v");
    await expect.poll(async () => (await splines(page)).length, { timeout: 20_000 }).toBe(2);
    const view = await readSketch(page);
    const copy = (await splines(page)).find((n) => n.id !== source.id)!;
    expect(copy.periodic).toBe(true);
    expect(copy.poles).toHaveLength(source.poles.length);
    // The same curve, moved by one vector.
    const shifts = [0, 0.25, 0.5, 0.8, 1].map((f) => {
      const a = onCurve(view, source.id, f);
      const b = onCurve(view, copy.id, f);
      return [b[0] - a[0], b[1] - a[1]] as const;
    });
    expect(Math.hypot(...shifts[0]!)).toBeGreaterThan(40);
    for (const s of shifts) expect(Math.hypot(s[0] - shifts[0]![0], s[1] - shifts[0]![1])).toBeLessThan(1e-6);
    const { profiles } = await readView(page);
    expect(profiles).toHaveLength(2);
    for (const p of profiles) expect(p.area).toBeCloseTo(area, 4);
    // One step back takes the copy away; it is pasted again.
    await undoKey(page);
    await expect.poll(async () => (await splines(page)).length).toBe(1);
    await page.mouse.move(there.x + 2, there.y, { steps: 2 });
    await page.keyboard.press("Control+v");
    await expect.poll(async () => (await splines(page)).length, { timeout: 20_000 }).toBe(2);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
    const sketch = "f1";

    // Another sketch does not take the elements: the program says whose they are and changes nothing.
    await must(page, "sketch.create", { plane: "xy" });
    await expect(page.getByTestId("tool-line")).toBeEnabled({ timeout: 30_000 });
    await settled(page);
    const other = await at(page, 10, 10);
    await page.mouse.move(other.x, other.y, { steps: 4 });
    await page.keyboard.press("Control+v");
    await expect(page.getByTestId("clipboard-notice")).toContainText("They can only be pasted into that sketch");
    expect(await splines(page)).toEqual([]);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });

    // The body made of the spline, copied over free space.
    await must(page, "extrude.create", { sketch, region: source.id, distance: mm(10) });
    await modelSettled(page);
    const body = (await documentBodies(page))[0]!.id;
    await lookFrom(page, [40, 0, 5], FRONT_RIGHT, 260);
    await setFilters(page, ["body"]);
    await clickWorld(page, [0, 0, 10], "body");
    await page.keyboard.press("Control+c");
    await expect(page.getByTestId("status-message")).toContainText("copied");
    await hoverWorld(page, [0, 90, 0]);
    await idle(page);
    await page.keyboard.press("Control+v");
    await expect.poll(async () => (await documentBodies(page)).length, { timeout: 20_000 }).toBe(2);
    await modelSettled(page);
    const check = async () => {
      const volumes = (await shown(page)).map((b) => b.volume);
      expect(volumes).toHaveLength(2);
      for (const v of volumes) expect(v / (area * 10)).toBeCloseTo(1, 6);
    };
    await check();
    expect((await documentBodies(page)).map((b) => b.id)).toContain(body);

    const target = files.path("closed-copy.hcube");
    await saveAs(page, files, target);
    await fileMenu(page, "new");
    await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
    await files.answerOpen(target);
    await fileMenu(page, "open");
    await expect(page.getByTestId("document-name")).toHaveText("closed-copy.hcube");
    await expect.poll(async () => (await shown(page)).length, { timeout: 30_000 }).toBe(2);
    await modelSettled(page);
    await check();
    await page.getByTestId(`timeline-step-${sketch}`).dblclick();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await splines(page)).map((n) => n.periodic)).toEqual([true, true]);
    expect((await readView(page)).profiles).toHaveLength(2);
    expect(app.errors).toEqual([]);
  });
}
