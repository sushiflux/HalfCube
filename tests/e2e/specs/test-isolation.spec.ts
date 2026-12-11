// The window is shared by the tests of a worker: what a test leaves running must not reach the next one. The program stores the working document with
// every edit, so an edit that is made while the next test starts is the case that matters.
import { expect, test } from "../support/fixtures.ts";
import { at, click, command, openMain, openSketch, readView, sessionState, timelineLength } from "../support/sketch-drive.ts";

test("a page that is still editing when the next one opens leaves no document behind, and a click in the new sketch hits what it is aimed at", async ({ app }) => {
  await openSketch(app);
  // Edits that never stop: one of them is always on its way when the storage is cleared.
  await app.page.evaluate(() => {
    const { commands } = (window as unknown as { __halfcube: { model: { commands: { run(id: string, params: unknown): Promise<unknown> } } } }).__halfcube.model;
    const edit = (n: number): void => void commands.run("sketch.line.add", { start: { x: n % 50, y: 0 }, end: { x: n % 50, y: 5 } }).finally(() => edit(n + 1));
    edit(0);
  });
  await expect.poll(async () => (await readView(app.page)).lines.length).toBeGreaterThan(2);

  await openMain(app, "lang=en");
  expect(await timelineLength(app.page), "a new page starts with an empty document").toBe(0);

  const page = await openSketch(app);
  await command(page, "sketch.line.add", { start: { x: -60, y: 20 }, end: { x: -20, y: 32 } });
  const line = (await readView(page)).lines[0]!.id;
  await click(page, await at(page, -40, 26));
  await expect.poll(async () => (await sessionState(page)).selection).toEqual([line]);
  expect(app.errors).toEqual([]);
});
