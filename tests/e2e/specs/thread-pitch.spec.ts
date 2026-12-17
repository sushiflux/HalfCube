// The pitch of a thread in the real program, chosen in the dialog: a fine pitch from the list, a pitch of one's own in the field that comes with it
// (checked on every keystroke, also as a formula), cosmetic and modelled; the step shows and keeps it when it is opened again, also after saving and
// opening the project. And the fine pitch of a hole for a thread. German and English.
import type { Page } from "@playwright/test";
import { expect, fileMenu, readDocument, saveAs, test } from "../support/files.ts";
import { clickWorld, lookAt, mm, must, openFromMenu, openMain, snapshot, step } from "../support/block4.ts";

type Lang = "de" | "en";
const number = (lang: Lang, text: string) => (lang === "de" ? text.replace(".", ",") : text);

async function shaft(page: Page): Promise<void> {
  await must(page, "cylinder.create", { plane: "xy", diameter: mm(12), height: mm(20), centerX: 0, centerY: 0 });
  await lookAt(page, [0, 0, 10], 90);
}

async function choose(page: Page, field: string, option: string): Promise<void> {
  await page.getByTestId(field).click();
  await page.getByTestId(option).click();
}

const lastStep = async (page: Page) => (await snapshot(page)).timeline.at(-1)! as { id: string; type: string; size: string; pitch: { value: number; expression?: string }; modelled: boolean };
const confirm = async (page: Page) => {
  await expect(page.getByTestId("thread-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("thread-ok").click();
  await expect(page.getByTestId("thread-dialog")).toHaveCount(0, { timeout: 30_000 });
};

for (const lang of ["de", "en"] as const) {
  test(`a fine pitch and a pitch of one's own, OK, saved and opened again (${lang})`, async ({ app, files }) => {
    test.setTimeout(120_000);
    const page = await openMain(app, lang);
    await shaft(page);
    await openFromMenu(page, "create", "thread");
    await expect(page.getByTestId("thread-dialog")).toBeVisible();
    await clickWorld(page, [2.6, -5.4, 10], "face");
    await expect(page.getByTestId("thread-size")).toContainText("M12");
    const designation = page.getByTestId("thread-designation");
    await expect(designation).toHaveText("M12");
    await expect(page.getByTestId("thread-pitch")).toContainText(`${number(lang, "1.75")} mm`);
    await expect(page.getByTestId("thread-pitch-value")).toHaveCount(0);
    await choose(page, "thread-pitch", "thread-pitch-1.25");
    await expect(designation).toHaveText(`M12 × ${number(lang, "1.25")}`);
    await expect(page.getByTestId("thread-standard")).toContainText(lang === "de" ? "Feingewinde" : "fine");
    await confirm(page);
    const made = await lastStep(page);
    expect(made).toMatchObject({ type: "thread", size: "M12", pitch: { value: 1.25 }, modelled: false });

    // Opened again: the fine pitch is chosen. A pitch of one's own starts with it.
    await page.getByTestId(`timeline-step-${made.id}`).dblclick();
    await expect(page.getByTestId("thread-pitch")).toContainText(`${number(lang, "1.25")} mm`);
    await choose(page, "thread-pitch", "thread-pitch-own");
    const value = page.getByTestId("thread-pitch-value");
    await expect(value).toHaveValue(number(lang, "1.25"));
    const ok = page.getByTestId("thread-ok");
    const place = async () => (await ok.boundingBox())!;
    const before = await place();
    for (const wrong of ["0", "", "11", "abc"]) {
      await value.fill(wrong);
      await expect(ok, `the pitch "${wrong}"`).toBeDisabled();
      expect(await place(), `the dialog keeps its size with the pitch "${wrong}"`).toEqual(before);
    }
    await value.fill("11");
    await expect(page.getByTestId("thread-dialog")).toContainText(lang === "de" ? "Möglich sind höchstens 9,97 mm" : "At most 9.97 mm are possible");
    await value.fill(number(lang, "1.3"));
    await expect(designation).toHaveText(`M12 × ${number(lang, "1.3")}`);
    await confirm(page);
    expect(await step(page, made.id)).toMatchObject({ size: "M12", pitch: { value: 1.3 } });

    const target = files.path("thread.hcube");
    await saveAs(page, files, target);
    await fileMenu(page, "new");
    await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
    await files.answerOpen(target);
    await fileMenu(page, "open");
    await expect(page.getByTestId("document-name")).toHaveText("thread.hcube");
    await page.getByTestId(`timeline-step-${made.id}`).dblclick();
    await expect(value).toHaveValue(number(lang, "1.3"), { timeout: 30_000 });
    await expect(page.getByTestId("thread-size")).toContainText("M12");
    expect(app.errors).toEqual([]);
  });
}

test("a modelled thread with a pitch of one's own that is a formula: too many turns are said, then it is cut and keeps the formula", async ({ app }) => {
  test.setTimeout(120_000);
  const page = await openMain(app, "en");
  await shaft(page);
  await openFromMenu(page, "create", "thread");
  await clickWorld(page, [2.6, -5.4, 10], "face");
  await expect(page.getByTestId("thread-size")).toContainText("M12");
  await page.getByTestId("thread-modelled").click();
  await choose(page, "thread-pitch", "thread-pitch-own");
  const value = page.getByTestId("thread-pitch-value");
  await value.fill("0.1");
  await expect(page.getByTestId("thread-dialog")).toContainText("at most 96 turns", { timeout: 30_000 });
  await value.fill("1 mm + 0.4 mm");
  await expect(page.getByTestId("thread-designation")).toHaveText("M12 × 1.4");
  await confirm(page);
  const made = await lastStep(page);
  expect(made).toMatchObject({ modelled: true, pitch: { value: 1.4, expression: "1 mm + 0.4 mm" } });
  await expect(page.getByTestId(`timeline-step-${made.id}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
  await page.getByTestId(`timeline-step-${made.id}`).dblclick();
  await expect(value).toHaveValue("1 mm + 0.4 mm");
  expect(app.errors).toEqual([]);
});

test("a hole for a thread takes a fine pitch: the thread hole follows it", async ({ app }) => {
  const page = await openMain(app, "en");
  await page.getByTestId("tool-hole").click();
  await expect(page.getByTestId("hole-dialog")).toBeVisible();
  await page.getByTestId("hole-size").fill("M12");
  await expect(page.getByTestId("hole-pitch")).toHaveCount(0);
  await page.getByTestId("hole-threaded").click();
  await expect(page.getByTestId("hole-diameter")).toHaveValue("10.25");
  await choose(page, "hole-pitch", "hole-pitch-1.25");
  await expect(page.getByTestId("hole-diameter")).toHaveValue("10.75");
  await page.getByTestId("hole-size").fill("M14");
  await expect(page.getByTestId("hole-pitch")).toContainText("2 mm");
  await expect(page.getByTestId("hole-diameter")).toHaveValue("12");
  expect(app.errors).toEqual([]);
});
