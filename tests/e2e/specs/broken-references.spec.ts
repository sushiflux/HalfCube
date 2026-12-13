// The list of broken references in the real program (roadmap 3.2, Konzept E150, mockup 48 variant 1 "Liste im Dialog"): the button "N defekte Bezüge" in the status bar
// (only while a step has a lost or ambiguous reference), the dialog with the table of those steps (step, what it refers to, what is wrong) and the fixed field with the engine's
// whole sentence, "Zeigen" (the step is chosen in the timeline, the control "Zurück zu Defekte Bezüge" leads back to the same row), "Neu wählen" (the step opens as its menu
// entry "Neu wählen" opens it: nothing is chosen for the user, one undo step on OK; a sketch asks for its plane), the refusals, the German texts, nothing moves when the choice or
// the list changes, and the contrast of the button, the dialog and the back control in the seven themes, light and dark. Runs in the Electron program (native engine).
// The two broken references are made the way a user makes them: the join of an earlier step merges away the top face a sketch and a face extrusion stand on.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { readContrast, type ContrastTarget } from "../support/contrast.ts";
import { clientAt, clickAt, committed, faceUnder, openWith, type Hooks } from "../support/faces.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { BREAK_REFERENCES, intactReferencesDocument, MEND_REFERENCES } from "../support/broken-references-document.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

const run = (page: Page, id: string, params: unknown) =>
  page.evaluate(([name, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, params: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(name, p), [id, params] as const);

/** Opens the intact document and breaks it by joining f3 to the box: f5 (the sketch's plane) and f6 (the extrusion's face) are the two broken references. */
async function openBroken(app: AppUnderTest, search = "?screen=main&lang=en"): Promise<Page> {
  const page = await openWith(app, intactReferencesDocument(), search);
  await expect(page.getByTestId("status-broken")).toHaveCount(0);
  expect(await run(page, BREAK_REFERENCES.id, BREAK_REFERENCES.params)).toMatchObject({ ok: true });
  await expect(page.getByTestId("timeline-step-f5")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  await expect(page.getByTestId("timeline-step-f6")).toHaveAttribute("data-state", "error", { timeout: 30_000 });
  return page;
}

const dialogOf = (page: Page) => page.getByRole("dialog");
const list = (page: Page) => page.getByTestId("broken-dialog");
const row = (page: Page, id: string) => page.getByTestId(`broken-row-${id}`);
const back = (page: Page) => page.getByTestId("broken-back");
const documentText = (page: Page): Promise<string> =>
  page.evaluate(() => JSON.stringify(((window as unknown as Hooks).__halfcube!.model as { document: { getSnapshot(): unknown } }).document.getSnapshot()));

async function openList(page: Page): Promise<void> {
  await page.getByTestId("status-broken").click();
  await expect(list(page)).toBeVisible();
}

/** A page point on the top face of the box, found by looking at what the view really picks there (the dialog of the step covers a part of the view). */
async function pointOnTop(page: Page, name: string): Promise<{ x: number; y: number }> {
  const top = (await committed(page)).bbox.max.z;
  const seen: string[] = [];
  // The face is the end of the 5 mm disc around (20, 20): probe inside it, from the middle outwards.
  for (const [x, y] of [[20, 20], [18, 20], [22, 20], [20, 18], [20, 22], [17, 20], [23, 20]] as const) {
    const at = await clientAt(page, [x, y, top]);
    const hit = await faceUnder(page, at);
    if (hit.kind === "face" && hit.name === name) return at;
    const over = await page.evaluate(({ px, py }) => { const e = document.elementFromPoint(px, py); return e ? `${e.tagName}[${e.getAttribute("data-testid") ?? e.className.toString().slice(0, 60)}]` : "none"; }, { px: at.x, py: at.y });
    seen.push(`${over} (${x},${y}) at ${Math.round(at.x)},${Math.round(at.y)}: ${hit.kind} ${hit.name ?? ""}`);
  }
  throw new Error(`no clickable point on ${name}; top ${top}; seen ${seen.join("; ")}`);
}

const facesSelected = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getSelection().filter((s) => s.kind === "face").length);

test("the button counts the broken references, and the dialog lists them with what they refer to and the engine's whole sentence of the chosen row", async ({ app }) => {
  const page = await openBroken(app);
  await expect(page.getByTestId("status-broken")).toHaveText("2 broken references");
  // Nothing but the button changed in the status bar: the problems button still counts the steps with a problem.
  await expect(page.getByTestId("status-problems")).toHaveText("2 problems in the timeline");
  await openList(page);
  await expect(dialogOf(page)).toContainText("Broken references (2)");
  await expect(list(page)).toHaveAttribute("data-count", "2");
  // The rows stand in timeline order: the sketch (its plane) first, the extrusion (its face) after it.
  await expect(page.locator('[data-testid^="broken-row-"]')).toHaveCount(2);
  await expect(page.locator('[data-testid^="broken-row-"]').first()).toHaveAttribute("data-testid", "broken-row-f5");
  await expect(row(page, "f5")).toContainText("Skizze2");
  await expect(row(page, "f5")).toContainText("Sketch plane");
  await expect(row(page, "f5")).toContainText("Reference lost");
  await expect(row(page, "f6")).toContainText("Extrusion3");
  await expect(row(page, "f6")).toContainText("Face");
  // The first row is chosen when the list opens, and its whole sentence is the one the red step says (the timeline's label of the step).
  await expect(row(page, "f5")).toHaveAttribute("data-selected", "true");
  const sentence = (await page.getByTestId("broken-sentence-text").innerText()).trim();
  expect(sentence.length).toBeGreaterThan(60);
  expect(await page.getByTestId("timeline-step-f5").getAttribute("aria-label")).toContain(sentence);
  await expect(page.getByTestId("broken-sentence-head")).toHaveText("Skizze2 · Reference lost");
  await expect(page.getByTestId("broken-footnote")).toContainText("The engine reports the first finding of each step");
  // Another row: its own sentence. Nothing is chosen for the user and nothing is changed by looking.
  const before = await documentText(page);
  await row(page, "f6").click();
  await expect(row(page, "f6")).toHaveAttribute("data-selected", "true");
  await expect(row(page, "f5")).not.toHaveAttribute("data-selected", "true");
  await expect(page.getByTestId("broken-sentence-head")).toHaveText("Extrusion3 · Reference lost");
  expect(await page.getByTestId("timeline-step-f6").getAttribute("aria-label")).toContain((await page.getByTestId("broken-sentence-text").innerText()).trim());
  // The keyboard chooses rows too.
  await row(page, "f6").focus();
  await page.keyboard.press("ArrowUp");
  await expect(row(page, "f5")).toHaveAttribute("data-selected", "true");
  await expect(row(page, "f5")).toBeFocused();
  expect(await documentText(page)).toBe(before);
  await expect(page.getByTestId("undo")).toBeEnabled(); // the join that broke the references is the only step to undo
  // Esc closes it.
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("nothing moves when the choice changes or when the last broken reference is gone while the dialog is open", async ({ app }) => {
  const page = await openBroken(app);
  await openList(page);
  const targets: Targets = {
    dialog: dialogOf(page),
    table: page.getByTestId("broken-table"),
    sentence: page.getByTestId("broken-sentence"),
    footnote: page.getByTestId("broken-footnote"),
    close: page.getByTestId("broken-close"),
  };
  const first = await snapshot(page, targets);
  await row(page, "f6").click();
  expectNothingMoved(first, await snapshot(page, targets), "choosing the other row");
  // The join is undone while the list is open (a command from outside): nothing is broken any more, the list says so and keeps its size.
  expect(await run(page, MEND_REFERENCES.id, MEND_REFERENCES.params)).toMatchObject({ ok: true });
  await expect(page.getByTestId("broken-empty")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("broken-empty")).toContainText("All references are fine.");
  await expect(dialogOf(page)).toContainText("Broken references");
  await expect(dialogOf(page)).not.toContainText("(2)");
  const empty = await snapshot(page, { dialog: targets.dialog!, close: targets.close! });
  expectNothingMoved({ ...first, boxes: { dialog: first.boxes.dialog!, close: first.boxes.close! } }, empty, "the list becoming empty");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("status-broken")).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("'Show' closes the list, chooses the step in the timeline and leaves the way back, which opens the list again with the same row", async ({ app }) => {
  const page = await openBroken(app);
  await openList(page);
  const before = await documentText(page);
  await page.getByTestId("broken-show-f6").click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByTestId("timeline-step-f6")).toHaveAttribute("aria-current", "step");
  await expect(back(page)).toBeVisible();
  await expect(page.getByTestId("broken-back-button")).toHaveText("Back to Broken references");
  await expect(page.getByTestId("broken-back-context")).toHaveText("Extrusion3");
  // Only the chosen step and a control changed: the document is the same and no undo step was made by it.
  expect(await documentText(page)).toBe(before);
  await page.getByTestId("broken-back-button").click();
  await expect(list(page)).toBeVisible();
  await expect(row(page, "f6")).toHaveAttribute("data-selected", "true");
  await expect(back(page)).toHaveCount(0);
  // The control's own close button dismisses it without opening anything.
  await page.getByTestId("broken-show-f5").click();
  await expect(back(page)).toBeVisible();
  await page.getByTestId("broken-back-dismiss").click();
  await expect(back(page)).toHaveCount(0);
  await expect(list(page)).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test("'Choose again' on an extrusion opens it waiting for a click, selects nothing for the user, and a click on the new top face repairs it in one undo step; the list then has one row less", async ({ app }) => {
  const page = await openBroken(app);
  const broken = await documentText(page);
  await openList(page);
  await page.getByTestId("broken-repick-f6").click();
  await expect(list(page)).toHaveCount(0);
  // The step's dialog is open with its face field empty and waiting; OK waits; the old face is still stored; no face is marked in the view.
  const field = page.getByTestId("extrude-face");
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await expect(field).toHaveText("Choose in the view");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  expect(await facesSelected(page)).toBe(0);
  expect(await documentText(page)).toBe(broken);
  // The way back stands over the view, and the dialog of the step opens below it, not over it.
  await expect(back(page)).toBeVisible();
  await expect(page.getByTestId("broken-back-context")).toHaveText("Extrusion3");
  const control = (await back(page).boundingBox())!;
  const panel = (await page.getByTestId("extrude-panel").boundingBox())!;
  expect(panel.y, "the step's dialog starts below the control").toBeGreaterThanOrEqual(control.y + control.height);
  expect(panel.x).toBeLessThan(control.x + control.width);
  // Choose the new top face (the end face of f3 after the join).
  const top = await pointOnTop(page, "f3:end");
  await clickAt(page, top);
  await expect(field).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("extrude-ok")).toBeEnabled({ timeout: 15_000 });
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(page.getByTestId("timeline-step-f6")).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await expect(page.getByTestId("status-broken")).toHaveText("1 broken reference");
  // The way back opens the list: the repaired step is gone from it, the other row is chosen.
  await page.getByTestId("broken-back-button").click();
  await expect(list(page)).toHaveAttribute("data-count", "1");
  await expect(row(page, "f6")).toHaveCount(0);
  await expect(row(page, "f5")).toHaveAttribute("data-selected", "true");
  await expect(dialogOf(page)).toContainText("Broken references (1)");
  await page.keyboard.press("Escape");
  // ONE undo step: the choice is back to the lost face with one click, and the count is 2 again.
  await page.getByTestId("undo").click();
  await expect(page.getByTestId("status-broken")).toHaveText("2 broken references", { timeout: 30_000 });
  expect(await documentText(page)).toBe(broken);
  expect(app.errors).toEqual([]);
});

test("'Choose again' on a sketch asks for its plane in the view, Esc cancels it, and a click on the new top face repairs the sketch", async ({ app }) => {
  const page = await openBroken(app);
  const broken = await documentText(page);
  await openList(page);
  await page.getByTestId("broken-repick-f5").click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByTestId("pick-plane-hint")).toContainText("Choose a new face for Skizze2", { timeout: 15_000 });
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  await expect(back(page)).toBeVisible();
  expect(await documentText(page)).toBe(broken);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  expect(await documentText(page)).toBe(broken);
  await expect(page.getByTestId("status-broken")).toHaveText("2 broken references");
  // Again, and now the face.
  await page.getByTestId("broken-back-button").click();
  await page.getByTestId("broken-repick-f5").click();
  await expect(page.getByTestId("pick-plane-hint")).toBeVisible({ timeout: 15_000 });
  await expect(list(page)).toHaveCount(0);
  await clickAt(page, await pointOnTop(page, "f3:end"));
  await expect(page.getByTestId("pick-plane-hint")).toHaveCount(0);
  await expect(page.getByTestId("timeline-step-f5")).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await expect(page.getByTestId("status-broken")).toHaveText("1 broken reference");
  expect(app.errors).toEqual([]);
});

test("while a sketch is open the buttons that choose again wait and say why; 'Show' still works, and the command opens the list with an empty document too", async ({ app }) => {
  const page = await openBroken(app);
  await run(page, "sketch.create", { plane: "xy" });
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("status-broken").click();
  await expect(list(page)).toBeVisible();
  await expect(page.getByTestId("broken-repick-f6")).toHaveAttribute("aria-disabled", "true");
  // The button is marked disabled for assistive technology only (so it keeps its tooltip and the keyboard reads it), so the click is forced past the actionability check.
  await page.getByTestId("broken-repick-f6").click({ force: true });
  // Nothing happened: the list is still there and no dialog of a step opened.
  await expect(list(page)).toBeVisible();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect(back(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await run(page, "sketch.finish", {});
  await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
  // A document that builds: no button, and the command says it in words, not with an empty table.
  const clean = await openWith(app, faceJoinDocument(5), "?screen=main&lang=en");
  await expect(clean.getByTestId("status-broken")).toHaveCount(0);
  expect(await run(clean, "brokenReferences.open", {})).toMatchObject({ ok: true });
  await expect(clean.getByTestId("broken-empty")).toContainText("All references are fine.");
  await expect(clean.getByTestId("broken-empty")).toContainText("No step has a lost or ambiguous reference.");
  expect(app.errors).toEqual([]);
});

test("German: the button, the dialog and the back control read in full and nothing is cut", async ({ app }) => {
  const page = await openBroken(app, "?screen=main&lang=de");
  await expect(page.getByTestId("status-broken")).toHaveText("2 defekte Bezüge");
  await openList(page);
  await expect(dialogOf(page)).toContainText("Defekte Bezüge (2)");
  await expect(row(page, "f5")).toContainText("Skizzenebene");
  await expect(row(page, "f5")).toContainText("Bezug verloren");
  await expect(page.getByTestId("broken-show-f5")).toHaveText("Zeigen");
  await expect(page.getByTestId("broken-repick-f5")).toHaveText("Neu wählen");
  await expect(page.getByTestId("broken-never")).toContainText("HalfCube wählt nie selbst einen Ersatz");
  // Whole: the sentence field, the footnote and the table do not scroll sideways, and the dialog stays inside the window.
  for (const id of ["broken-sentence-text", "broken-footnote", "broken-never", "broken-name-f5", "broken-name-f6"]) {
    const sizes = await page.getByTestId(id).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(sizes.scroll, `${id} is not cut at the side`).toBeLessThanOrEqual(sizes.client);
  }
  const box = (await dialogOf(page).boundingBox())!;
  const win = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(win.width);
  expect(box.y + box.height).toBeLessThanOrEqual(win.height);
  const field = await page.getByTestId("broken-sentence").locator("div.overflow-y-auto, div[class*='overflow']").first().evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
  expect(field.scroll, "the German sentence fits the field without scrolling").toBeLessThanOrEqual(field.client);
  await page.getByTestId("broken-show-f6").click();
  await expect(page.getByTestId("broken-back-button")).toHaveText("Zurück zu Defekte Bezüge");
  expect(app.errors).toEqual([]);
});

for (const mode of MODES) {
  for (const theme of THEMES) {
    test(`contrast of the button, the list and the back control: theme ${theme}, ${mode}`, async ({ app }, testInfo) => {
      const page = await openBroken(app, `?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
      const need = theme === "kontrast" ? { text: 7, ui: 4.5 } : { text: 4.5, ui: 3 };
      const text = (name: string, selector: string): ContrastTarget => ({ name, selector, need: need.text });
      const border = (name: string, selector: string): ContrastTarget => ({ name, selector, border: true, need: need.ui });
      const settle = () =>
        page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
        });
      await settle();
      const results = await readContrast(page, [text("status button", '[data-testid="status-broken"]')]);
      await openList(page);
      await settle();
      results.push(
        ...(await readContrast(page, [
          text("never sentence", '[data-testid="broken-never"]'),
          text("table heading", '[data-testid="broken-table"] th:nth-child(2)'),
          text("chosen row, step name", '[data-testid="broken-name-f5"]'),
          text("chosen row, what it refers to", '[data-testid="broken-row-f5"] td:nth-child(3)'),
          text("chosen row, state", '[data-testid="broken-state-f5"]'),
          text("other row, step name", '[data-testid="broken-name-f6"]'),
          text("other row, what it refers to", '[data-testid="broken-row-f6"] td:nth-child(3)'),
          text("other row, state", '[data-testid="broken-state-f6"]'),
          text("Show button", '[data-testid="broken-show-f6"]'),
          border("Show button border", '[data-testid="broken-show-f6"]'),
          text("Choose again button", '[data-testid="broken-repick-f6"]'),
          text("sentence head", '[data-testid="broken-sentence-head"]'),
          text("sentence", '[data-testid="broken-sentence-text"]'),
          text("footnote", '[data-testid="broken-footnote"]'),
        ])),
      );
      await page.getByTestId("broken-show-f6").click();
      await expect(back(page)).toBeVisible();
      await settle();
      results.push(
        ...(await readContrast(page, [
          text("back button", '[data-testid="broken-back-button"]'),
          text("back context", '[data-testid="broken-back-context"]'),
          border("back control border", '[data-testid="broken-back"]'),
        ])),
      );
      const failing = results.filter((r) => !r.reportOnly && r.ratio < r.need).map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`);
      testInfo.annotations.push({ type: "contrast", description: `${theme} ${mode}: lowest ${Math.min(...results.map((r) => r.ratio)).toFixed(2)}:1 of ${results.length} pairs` });
      await testInfo.attach("contrast-pairs.txt", { body: results.map((r) => `${r.name}: ${r.foreground} on ${r.background} = ${r.ratio.toFixed(2)}:1 (needs ${r.need}:1)`).join("\n"), contentType: "text/plain" });
      expect(failing, `pairs below the target in ${theme} ${mode}`).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
