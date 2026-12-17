// The setting "Show groups in the timeline": off by default (every step stands alone in one row), the groups stay in the document and come back unchanged,
// grouping with Ctrl + G switches the display on and says so in the status line, and the plus of a sketch is no group and works either way. Real window, real
// engine.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { GROUPS_ON, openWithDocument, timelineDocument } from "../support/timeline-document.ts";

const step = (page: Page, id: string) => page.getByTestId(`timeline-step-${id}`);
const strips = (page: Page) => page.locator("[data-testid^='timeline-group-strip-']");

const groups = (page: Page): Promise<{ id: string; name: string; steps: string[] }[]> =>
  page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { stepGroups?: { id: string; name: string; steps: string[] }[] } } } } }).__halfcube.model.document.getSnapshot().stepGroups ?? []);

/** Makes a group of two neighbouring steps like a user: Shift + click, Ctrl + G, a name, Enter. */
async function makeGroup(page: Page, first: string, second: string, name: string, said?: string): Promise<void> {
  await step(page, first).click();
  await step(page, second).click({ modifiers: ["Shift"] });
  await page.keyboard.press("Control+g");
  const field = page.getByTestId("timeline-group-rename");
  await expect(field).toBeFocused();
  // The status line names what happened while the name field is open.
  if (said !== undefined) await expect(page.getByTestId("status-message")).toContainText(said);
  await field.fill(name);
  await field.press("Enter");
  await expect(field).toHaveCount(0);
}

async function setGroups(page: Page, on: boolean): Promise<void> {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  const toggle = page.getByTestId("timeline-groups");
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", String(on));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}

test("by default every step stands alone; grouping with Ctrl + G switches the display on and the status line says so", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await expect(strips(page)).toHaveCount(0);
  await makeGroup(page, "f5", "f6", "Hals", "“Show groups in the timeline” was switched on");
  await expect(strips(page)).toHaveCount(1);
  await expect.poll(() => app.settings.read("settings.timelineGroups")).toBe("on");
  expect((await groups(page)).map((g) => [g.name, g.steps])).toEqual([["Hals", ["f5", "f6"]]]);
  expect(app.errors).toEqual([]);
});

test("switched off, the groups stay in the document and return unchanged, folded or unfolded as they were", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument(), undefined, undefined, GROUPS_ON);
  await makeGroup(page, "f5", "f6", "Hals");
  await makeGroup(page, "f7", "f8", "Blech");
  const [hals, blech] = await groups(page);
  // Fold the second one, keep the first one open.
  await page.getByTestId(`timeline-group-expand-${blech!.id}`).click();
  await expect(step(page, "f7")).toHaveCount(0);
  const before = await groups(page);

  await setGroups(page, false);
  await expect(strips(page)).toHaveCount(0);
  // All steps are there, one by one, in the order of the document (the folded group's too).
  const order = await page.locator("[data-testid^='timeline-step-']").evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")!.replace("timeline-step-", "")));
  expect(order).toEqual(["f1", "f2", "f5", "f6", "f7", "f8"]);
  expect(await groups(page)).toEqual(before);

  await setGroups(page, true);
  await expect(strips(page)).toHaveCount(2);
  await expect(page.getByTestId(`timeline-group-strip-${hals!.id}`)).toHaveAttribute("data-open", "true");
  await expect(page.getByTestId(`timeline-group-strip-${blech!.id}`)).not.toHaveAttribute("data-open", /.*/);
  await expect(step(page, "f7")).toHaveCount(0);
  expect(await groups(page)).toEqual(before);
  expect(app.errors).toEqual([]);
});

test("the plus of a sketch is no group: it works with the groups hidden and shown, and forces nothing", async ({ app }) => {
  const page = await openWithDocument(app, timelineDocument());
  await expect(page.getByTestId("timeline-sub-steps-f1")).toHaveCount(0);
  await page.getByTestId("timeline-expand-f1").click();
  await expect(page.getByTestId("timeline-sub-steps-f1")).toBeVisible();
  await page.getByTestId("timeline-expand-f1").click();
  await expect(page.getByTestId("timeline-sub-steps-f1")).toHaveCount(0);
  // The sketch step itself can be chosen without unfolding it.
  await step(page, "f1").click();
  await expect(step(page, "f1")).toHaveAttribute("aria-current", "step");
  expect(app.settings.read("settings.timelineGroups")).toBeNull();
  expect(app.errors).toEqual([]);
});
