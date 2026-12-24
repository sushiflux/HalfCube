// A saved project comes into the open document as a component, in the real program with the real engine: through Datei → Importieren… and dropped on the window,
// twice, with its history, one step of undo each; the name and the component it lies in are asked; its parameters get free names and still drive it; a project of
// a newer version and a damaged file say so and change nothing. The inserted project is one of the published parts. Pictures lie in _build/screens/insert-project/.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { dialogCount, expect, fileMenu, newerFormatFile, openMain, readDocument, saveAs, test, truncated } from "../support/files.ts";
import { importDialog, openImport, runImport } from "../support/import.ts";
import { bodiesBuilt } from "../support/inspect.ts";
import { expectNotTruncated, expectNothingMoved, snapshot } from "../support/layout.ts";
import { documentOf, run, undoDepth } from "../support/materials.ts";
import { repoRoot } from "../support/paths.ts";

const SHOTS = "_build/screens/insert-project";
/** A round side table: 4 bodies, 19 steps, the parameters Durchmesser and Höhe. */
const PART = join(repoRoot, "website", "assets", "parts", "beistelltisch.hcube");
const BODIES = 4;
const STEPS = 19;

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

const sorted = async (page: Page): Promise<number[]> => (await readDocument(page)).volumes.sort((a, b) => a - b);
function expectVolumes(have: readonly number[], want: readonly number[]): void {
  expect(have).toHaveLength(want.length);
  for (const [i, v] of want.entries()) expect(Math.abs(have[i]! - v)).toBeLessThan(Math.abs(v) * 1e-9 + 1e-6);
}
const twice = (volumes: readonly number[]): number[] => [...volumes, ...volumes].sort((a, b) => a - b);

test("a project is inserted twice as a component, each time as one step of undo, and stays parametric", async ({ app, files }) => {
  test.setTimeout(240_000);
  const { page } = app;
  mkdirSync(SHOTS, { recursive: true });
  // What the project is when it is opened itself.
  await openMain(app, "de");
  await files.answerOpen(PART);
  await page.keyboard.press("Control+o");
  await bodiesBuilt(page, BODIES);
  const original = await sorted(page);
  await fileMenu(page, "new");
  await bodiesBuilt(page, 0);

  const depth = await undoDepth(page);
  await openImport(page, files, PART);
  expect((await files.calls()).at(-1)!.extensions).toEqual(expect.arrayContaining(["hcube", "step", "stl"]));
  await expect(page.getByTestId("import-target-insert")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("import-target-new")).toHaveCount(0);
  await expect(page.getByTestId("import-component-name")).toHaveValue("beistelltisch");
  await expect(page.getByTestId("import-body")).toHaveCount(BODIES);
  for (const id of ["import-note", "import-project-open"]) await expectNotTruncated(page.getByTestId(id), id);
  await page.screenshot({ path: `${SHOTS}/first.png` });
  // A name that cannot be used says so in its own line; nothing moves and nothing can be started.
  const targets = { dialog: importDialog(page), parent: page.getByTestId("import-component-parent"), content: page.getByTestId("import-content"), run: page.getByTestId("import-run") };
  const before = await snapshot(page, targets);
  await page.getByTestId("import-component-name").fill("");
  await expect(page.getByTestId("import-component-message")).not.toBeEmpty();
  await expect(page.getByTestId("import-run")).toBeDisabled();
  expectNothingMoved(before, await snapshot(page, targets), "an empty name");
  await page.getByTestId("import-component-name").fill("Tisch");
  await runImport(page);
  await bodiesBuilt(page, BODIES);
  expect(await undoDepth(page)).toBe(depth + 1);
  expectVolumes(await sorted(page), original);

  // A second time, into the first one: the parameters get free names, and the dialog says so.
  await openImport(page, files, PART);
  await expect(page.getByTestId("import-report-line").first()).toContainText("Durchmesser wird Durchmesser_2");
  // The list lies above the dialog; Escape closes the list and leaves the dialog.
  await page.getByTestId("import-component-parent").click();
  await expect(page.getByTestId("component-list")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("component-list")).toHaveCount(0);
  await expect(importDialog(page)).toBeVisible();
  await page.getByTestId("import-component-parent").click();
  await page.getByRole("menuitemradio", { name: "Tisch" }).click();
  await expect(page.getByTestId("import-component-parent")).toContainText("Tisch");
  await page.screenshot({ path: `${SHOTS}/second.png` });
  await runImport(page);
  await bodiesBuilt(page, 2 * BODIES);
  expectVolumes(await sorted(page), twice(original));
  const doc = await documentOf(page);
  const [first, second] = ["Tisch", "beistelltisch"].map((name) => doc.components.find((c) => c.name === name)!);
  expect(second!.parent).toBe(first!.id);
  expect([first!, second!].map((c) => c.bodies.length)).toEqual([BODIES, BODIES]);
  expect(doc.timeline).toHaveLength(2 * STEPS);
  expect(doc.parameters.map((p) => p.name)).toEqual(["Durchmesser", "Höhe", "Durchmesser_2", "Höhe_2"]);

  // Undo takes the whole part out, redo brings it back.
  await page.keyboard.press("Control+z");
  await bodiesBuilt(page, BODIES);
  expect((await documentOf(page)).components.map((c) => c.name)).not.toContain("beistelltisch");
  await page.keyboard.press("Control+y");
  await bodiesBuilt(page, 2 * BODIES);

  // Its own parameter drives the second part only.
  const height = doc.parameters.find((p) => p.name === "Höhe_2")!;
  await run(page, "parameter.set", { id: height.id, value: "600 mm" });
  await expect.poll(async () => (await sorted(page)).reduce((a, b) => a + b, 0), { timeout: 60_000 }).toBeGreaterThan(2 * original.reduce((a, b) => a + b, 0) + 1);
  await bodiesBuilt(page, 2 * BODIES);
  const changed = await sorted(page);
  for (const v of original) expect(changed.some((w) => Math.abs(w - v) < v * 1e-9 + 1e-6)).toBe(true);

  // The document with both parts is a project like any other, and can be inserted into itself.
  const path = files.path("Beide.hcube");
  await saveAs(page, files, path);
  await openImport(page, files, path);
  await runImport(page);
  await bodiesBuilt(page, 4 * BODIES);
  expectVolumes(await sorted(page), twice(changed));
});

test("a project dropped on the window opens the same dialog; a newer and a damaged one change nothing", async ({ app, files }) => {
  test.setTimeout(150_000);
  const { page } = app;
  await openMain(app, "de");
  await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], "Tisch rund.hcube"));
    for (const type of ["dragenter", "dragover", "drop"]) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
  }, readFileSync(PART).toString("base64"));
  await expect(page.getByTestId("import-content")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("import-component-name")).toHaveValue("Tisch rund");
  await page.getByTestId("import-cancel").click();
  await expect(importDialog(page)).toHaveCount(0);

  const before = await documentOf(page);
  const asked = await dialogCount(files, "open");
  const newer = files.path("Neuer.hcube");
  writeFileSync(newer, newerFormatFile(999, "v2099.1.1.1.1"));
  const damaged = files.path("Kaputt.hcube");
  writeFileSync(damaged, truncated(readFileSync(PART)));
  for (const [path, code] of [
    [newer, "HC-FILE-005"],
    [damaged, "HC-FILE-004"],
  ] as const) {
    await openImport(page, files, path);
    await expect(page.getByTestId("import-error")).toContainText(code);
    await expect(page.getByTestId("import-run")).toBeDisabled();
    await page.screenshot({ path: `${SHOTS}/${code}.png` });
    await page.getByTestId("import-cancel").click();
    await expect(importDialog(page)).toHaveCount(0);
  }
  expect(await dialogCount(files, "open")).toBe(asked + 2);
  expect(await documentOf(page)).toEqual(before);
});
