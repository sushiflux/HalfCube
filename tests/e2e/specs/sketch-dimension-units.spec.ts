// A sketch dimension's value field takes a sum of lengths in mixed units ("2 cm + 5 mm" is 25 mm), typed key by key with the real keyboard: no error
// shows while the text is valid, Enter makes the dimension, the line follows (stored in millimetres), and the field shows the text typed when the dimension is
// opened again. German writes the decimal comma. An unknown unit shows its error in the field and Esc leaves the placed dimension at its measured value. The unit setting of the document is in
// files-units.spec.ts; the formulas with names in expressions.spec.ts.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { at, command, openSketch, click } from "../support/sketch-drive.ts";
import { lineEnds, readSketch, type Lang } from "../support/sketch-modify.ts";

/** A horizontal line of 40 mm; returns its id. */
async function line(page: Page): Promise<string> {
  await command(page, "sketch.line.add", { start: { x: -20, y: 10 }, end: { x: 20, y: 10 } });
  const s = await readSketch(page);
  return s.lines[0]!.id;
}

/** The dimension tool, a click on the line, a click for the label's place; the value box is open afterwards. */
async function openBox(page: Page, lineId: string): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("d");
  await expect(page.getByTestId("tool-dimension")).toHaveAttribute("aria-pressed", "true");
  const [a, b] = lineEnds(await readSketch(page), lineId);
  const middle = await at(page, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  await click(page, middle);
  await click(page, { x: middle.x, y: middle.y - 60 });
  await expect(page.getByTestId("dim-input")).toBeVisible();
}

const length = (s: Awaited<ReturnType<typeof readSketch>>, id: string): number => {
  const [a, b] = lineEnds(s, id);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
};

const CASES: { lang: Lang; text: string; mm: number }[] = [
  { lang: "en", text: "2 cm + 5 mm", mm: 25 },
  { lang: "en", text: "1 in + 1 mm", mm: 26.4 },
  { lang: "en", text: "0.5 cm + 0.25 cm + 10 mm", mm: 17.5 },
  { lang: "de", text: "2 cm + 5 mm", mm: 25 },
  { lang: "de", text: "2,5 cm + 5 mm", mm: 30 },
  { lang: "de", text: "1 in + 1 mm", mm: 26.4 },
];

for (const c of CASES) {
  test(`dimension field: "${c.text}" is ${c.mm} mm, typed key by key (${c.lang})`, async ({ app }) => {
    test.setTimeout(120_000);
    const page = await openSketch(app, `lang=${c.lang}`);
    const id = await line(page);
    await openBox(page, id);
    const input = page.getByTestId("dim-input");
    await input.fill("");
    await input.pressSequentially(c.text);
    // Valid all the way: no message under the field before Enter (the live validation is quiet for a good text).
    await expect(page.getByTestId("dim-error")).toHaveCount(0);
    await expect(input).toHaveValue(c.text);
    await input.press("Enter");
    await expect(page.getByTestId("dim-input")).toHaveCount(0);

    await expect.poll(async () => (await readSketch(page)).dimensions.length).toBe(1);
    const s = await readSketch(page);
    expect(s.dimensions[0]!.value.unit).toBe("mm");
    expect(s.dimensions[0]!.value.value).toBeCloseTo(c.mm, 6);
    expect(length(s, id), "the line follows the dimension").toBeCloseTo(c.mm, 5);
    expect(app.errors).toEqual([]);
  });
}

test("dimension field: an unknown unit in a sum shows its error while typing and Esc leaves the placed dimension at its measured value", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openSketch(app, "lang=en");
  const id = await line(page);
  await openBox(page, id);
  const input = page.getByTestId("dim-input");
  await input.fill("");
  await input.pressSequentially("2 cm + 5 xyz");
  await expect(page.locator("#dim-error")).toBeVisible();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await input.press("Enter");
  // The box stays open with its error (Enter does not accept a text that is not valid); the sketch shows the last valid text while it is open.
  await expect(page.getByTestId("dim-input")).toBeVisible();
  await expect(page.locator("#dim-error")).toBeVisible();
  // Esc drops the typed text: the dimension stays as it was placed (it has its own undo step), with the measured 40 mm and no formula, and the line is back.
  await input.press("Escape");
  await expect(page.getByTestId("dim-input")).toHaveCount(0);
  await expect
    .poll(async () => {
      const s = await readSketch(page);
      return JSON.stringify({ n: s.dimensions.length, value: s.dimensions[0]?.value.value, expression: s.dimensions[0]?.value.expression ?? null, length: Number(length(s, id).toFixed(6)) });
    })
    .toBe(JSON.stringify({ n: 1, value: 40, expression: null, length: 40 }));
  expect(app.errors).toEqual([]);
});
