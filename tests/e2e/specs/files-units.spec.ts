// The document unit (E86): chosen in the browser tree under "Document settings > Units", it decides what a typed number means and
// what the labels show, while everything stored stays millimetres. Checked through the real window and engine: switch to inches,
// type a length into the extrude dialog and into a sketch dimension, the stored value is mm, the labels (extrude field, dimension
// chip and its tooltip, status bar, collapsed tree row) show inches, German says "Zoll", and the unit is part of the document.
import type { Page } from "@playwright/test";
import { chooseUnit, expect, expectOneBodyWithVolume, openMain, readDocument, sketchWithWidth, storedDimensions, test } from "../support/files.ts";

const MM_PER_INCH = 25.4;

for (const lang of ["en", "de"] as const) {
  const inch = lang === "de" ? "Zoll" : "in";
  const unitWord = lang === "de" ? "Einheit" : "Unit";
  test(`inches: typed numbers are inches, stored values are mm, labels say "${inch}" (${lang === "de" ? "German" : "English"})`, async ({ app }) => {
    const { page } = app;
    await openMain(app, lang);

    // The row "Document settings" is the first of the tree; opened, it has the select field for the unit (E86).
    await expect(page.getByTestId("tree-row-settings")).toContainText(lang === "de" ? "Dokumenteinstellungen" : "Document settings");
    await expect(page.getByTestId("status-unit")).toHaveText(`${unitWord} mm`);
    await chooseUnit(page, "in");
    await expect(page.getByTestId("units-select")).toContainText(inch);
    await expect(page.getByTestId("status-unit")).toHaveText(`${unitWord} ${inch}`);
    expect((await readDocument(page)).lengthUnit).toBe("in");
    // Folded again, the row keeps the unit as a small label.
    await page.getByTestId("tree-row-settings").click();
    await expect(page.getByTestId("units-select")).toHaveCount(0);
    await expect(page.getByTestId("units-chip")).toHaveAccessibleName(lang === "de" ? "Einheit Zoll" : "Unit Inch");
    await expect(page.getByTestId("units-chip")).toContainText(inch);

    // A sketch dimension: stored 50.8 mm shows as 2 inches; the tooltip names the unit by its symbol ("in" in both languages).
    const dimId = await sketchWithWidth(page, 2 * MM_PER_INCH);
    const chip = page.getByTestId(`dim-${dimId}`);
    await expect(chip).toHaveText("2");
    await expect(chip.locator("xpath=ancestor::span[@data-tip][1]")).toHaveAttribute("data-tip", /2 in$/);

    // Typing 3 into the dimension means 3 inches: 76.2 mm are stored. An explicit unit wins: 25.4 mm is 1 inch.
    await chip.dblclick();
    await page.getByTestId("dim-input").fill("3");
    await page.getByTestId("dim-input").press("Enter");
    // 3 in = 76.2 mm exactly (the conversion is rounded to 12 digits, so no 76.19999999999999).
    await expect.poll(() => storedDimensions(page)).toEqual([76.2]);
    await expect(chip).toHaveText("3");
    await chip.dblclick();
    await page.getByTestId("dim-input").fill("25.4 mm");
    await page.getByTestId("dim-input").press("Enter");
    await expect.poll(() => storedDimensions(page)).toEqual([MM_PER_INCH]);
    await expect(chip).toHaveText("1");
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);

    // The extrude dialog: the unit behind the field is the document's; "1" means one inch, 25.4 mm, and that is what is stored.
    await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId("tool-extrude").click();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
    const field = page.getByTestId("extrude-distance");
    await expect(field.locator("xpath=..")).toHaveText("in");
    await field.fill("1");
    // 25.4 x 25 (the width was set to one inch, the height is free) x 25.4 mm of distance.
    const sketchHeight = 25;
    await expectPreviewVolume(page, MM_PER_INCH * sketchHeight * MM_PER_INCH);
    await page.getByTestId("extrude-ok").click();
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
    await expectOneBodyWithVolume(page, MM_PER_INCH * sketchHeight * MM_PER_INCH);
    const doc = await readDocument(page);
    expect(doc.timeline.at(-1)).toMatchObject({ type: "extrude", distance: MM_PER_INCH });
    expect(doc.lengthUnit).toBe("in");

    // Back to millimetres: the stored value is untouched by the change of the display unit.
    await chooseUnit(page, "mm");
    await expect(page.getByTestId("status-unit")).toHaveText(`${unitWord} mm`);
    expect((await readDocument(page)).timeline.at(-1)).toMatchObject({ distance: MM_PER_INCH });
    expect(app.errors).toEqual([]);
  });
}

/** The preview body of an open extrude dialog has this volume. */
async function expectPreviewVolume(page: Page, volume: number): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          type Model = { getModelView(): { bodies: { preview: boolean; volume: number }[] } };
          const model = (window as unknown as { __halfcube: { model: Model } }).__halfcube.model;
          return model.getModelView().bodies.find((b) => b.preview)?.volume ?? -1;
        }),
      { message: `the preview body has the volume ${volume}`, timeout: 20_000 },
    )
    .toBeCloseTo(volume, 3);
}

test("the unit is a choice of the document: every unit shows the same stored length in its own number", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  const dimId = await sketchWithWidth(page, 1000);
  const chip = page.getByTestId(`dim-${dimId}`);
  const expected: Record<"mm" | "cm" | "m" | "in" | "ft", string> = { mm: "1000", cm: "100", m: "1", in: "39.37", ft: "3.281" };
  for (const unit of ["mm", "cm", "m", "in", "ft"] as const) {
    await page.getByTestId("finish-sketch").click();
    await chooseUnit(page, unit);
    await page.getByTestId("timeline-step-f1").dblclick();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    await expect(chip).toHaveText(expected[unit]);
    expect(await storedDimensions(page)).toEqual([1000]);
  }
  expect(app.errors).toEqual([]);
});

test("choosing the unit is a change of the document: the tab shows the dot, undo brings the old unit back", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  await chooseUnit(page, "ft");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "true");
  expect((await readDocument(page)).lengthUnit).toBe("ft");
  await page.getByTestId("undo").click();
  await expect.poll(async () => (await readDocument(page)).lengthUnit).toBe("mm");
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
  expect(app.errors).toEqual([]);
});
