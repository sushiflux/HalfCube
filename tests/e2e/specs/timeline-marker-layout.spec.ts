// The rollback marker takes no room in the timeline: it lies over the space between two steps, so no step changes its place or width whichever position the
// marker has (also at the very start and end, while it is dragged, with an unfolded sketch, with groups and with names), and in a long timeline it stays in
// view while it plays, paging on instead of following every step. Real window, real engine.
import type { Page } from "@playwright/test";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { dialogSettings } from "../support/settings.ts";
import { openWithDocument, timelineDocument } from "../support/timeline-document.ts";

interface Box {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The place and size of everything in the track that is not the marker: the steps, the expand buttons, the group strips. */
const layout = (page: Page): Promise<Box[]> =>
  page.evaluate(() => {
    const track = document.querySelector("[data-testid=timeline-track]") as HTMLElement;
    const origin = track.getBoundingClientRect();
    return Array.from(track.querySelectorAll<HTMLElement>("[data-testid^='timeline-step-'], [data-testid^='timeline-expand-'], [data-testid^='timeline-group-']"))
      .filter((el) => !el.getAttribute("data-testid")!.startsWith("timeline-group-rename"))
      .map((el) => {
        const r = el.getBoundingClientRect();
        // In the track's own content coordinates, so a scrolled track gives the same numbers.
        return { id: el.getAttribute("data-testid")!, x: r.x - origin.x + track.scrollLeft, y: r.y - origin.y, width: r.width, height: r.height };
      });
  });

/**
 * The same boxes in the same places. At a fractional scale of the screen (175 %) the layout is rounded to device pixels and lengths read back with noise of a
 * millionth of a pixel, so the numbers are compared to a hundredth of a pixel: a step that really moved is off by a whole pixel at least.
 */
function expectSameLayout(actual: Box[], reference: Box[], message: string): void {
  expect(actual.map((b) => b.id), message).toEqual(reference.map((b) => b.id));
  for (const [i, box] of actual.entries()) {
    const was = reference[i]!;
    for (const key of ["x", "y", "width", "height"] as const) expect(Math.abs(box[key] - was[key]), `${message}: ${box.id} ${key}`).toBeLessThan(0.01);
  }
}

const press = (page: Page, id: string) => page.getByTestId(`timeline-play-${id}`).click();
const markerAt = (page: Page) => page.getByTestId("timeline-marker").getAttribute("data-position");

/** Moves the marker through every position with the transport buttons and checks the layout after each move against the layout at the end. */
async function expectSameLayoutEverywhere(page: Page, count: number): Promise<void> {
  const reference = await layout(page);
  expect(reference.length).toBeGreaterThan(count - 1);
  await press(page, "first");
  await expect.poll(() => markerAt(page)).toBe("0");
  expectSameLayout(await layout(page), reference, "the layout");
  for (let position = 1; position <= count; position++) {
    await press(page, "forward");
    await expect.poll(() => markerAt(page)).toBe(String(position));
    expectSameLayout(await layout(page), reference, `the layout with the marker at ${position}`);
  }
}

test("the steps stay where they are at every position of the marker, also at the start and at the end", async ({ app }) => {
  const doc = timelineDocument();
  const page = await openWithDocument(app, doc);
  await expectSameLayoutEverywhere(page, doc.timeline.length);
  expect(app.errors).toEqual([]);
});

test("the steps stay where they are with names, an unfolded sketch and an unfolded group", async ({ app }) => {
  const doc = timelineDocument();
  const page = await openWithDocument(app, doc, "?screen=main&lang=en", 2, dialogSettings({ timelineLabels: "names", timelineGroups: "on" }));
  await page.getByTestId("timeline-expand-f1").click();
  await expect(page.getByTestId("timeline-sub-steps-f1")).toBeVisible();
  expect((await page.evaluate(() => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run("timeline.group", { steps: ["f7", "f8"], name: "Blech" }))).ok).toBe(true);
  await expect(page.locator("[data-testid^='timeline-group-expand-']")).toHaveCount(1);
  await expectSameLayoutEverywhere(page, doc.timeline.length);
  expect(app.errors).toEqual([]);
});

test("the steps stay where they are while the marker is dragged, and the ghost bar lies in the space between two steps", async ({ app }) => {
  const doc = timelineDocument();
  const page = await openWithDocument(app, doc);
  const reference = await layout(page);
  const marker = page.getByTestId("timeline-marker");
  const box = (await marker.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  // Across the whole row, from the end to the start and back.
  for (const target of ["f1", "f2", "f5", "f6", "f7", "f8"]) {
    const step = (await page.getByTestId(`timeline-step-${target}`).boundingBox())!;
    await page.mouse.move(step.x + 4, y, { steps: 6 });
    await expect(page.getByTestId("timeline-marker-ghost")).toBeVisible();
    expectSameLayout(await layout(page), reference, "the layout");
    // The ghost bar lies in the space in front of the step (between it and the step before it), never over a step.
    const ghost = (await page.getByTestId("timeline-marker-ghost").boundingBox())!;
    expect(ghost.x + ghost.width).toBeLessThanOrEqual(step.x + 0.5);
  }
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expectSameLayout(await layout(page), reference, "the layout");
  expect(app.errors).toEqual([]);
});

test("the marker's grab area is as wide as before and takes nothing from the steps next to it", async ({ app }) => {
  const doc = timelineDocument();
  const page = await openWithDocument(app, doc);
  await press(page, "back");
  await expect.poll(() => markerAt(page)).toBe("5");
  const marker = (await page.getByTestId("timeline-marker").boundingBox())!;
  // The step left of the bar is a sketch: its plus button is what touches the space.
  const before = (await page.getByTestId("timeline-expand-f7").boundingBox())!;
  const after = (await page.getByTestId("timeline-step-f8").boundingBox())!;
  // The bar sits in the space between f7 and f8 and does not overlap either step.
  expect(marker.x).toBeGreaterThanOrEqual(before.x + before.width);
  expect(marker.x + marker.width).toBeLessThanOrEqual(after.x);
  // The grab area is 15 px wide as before (the bar is 3 px); it reaches 1.5 px over each neighbour, which is all it takes from them. Two pixels in, a press is the step's.
  expect(marker.width).toBe(3);
  // It is centred in the space between the two.
  expect(Math.abs(marker.x + marker.width / 2 - (before.x + before.width + after.x) / 2)).toBeLessThanOrEqual(0.5);
  const hit = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px!, py!)?.closest("[data-testid]")?.getAttribute("data-testid"), [x, y]);
  const y = before.y + before.height / 2;
  expect(await hit(before.x + before.width - 2, y)).toBe("timeline-expand-f7");
  expect(await hit(after.x + 2, y)).toBe("timeline-step-f8");
  expect(await hit(marker.x + marker.width / 2, y)).toBe("timeline-marker");
  // The grab area: seven pixels either side of the bar's middle still takes the bar.
  expect(await hit(marker.x + marker.width / 2 - 7, y)).toBe("timeline-marker");
  expect(await hit(marker.x + marker.width / 2 + 7, y)).toBe("timeline-marker");
  expect(app.errors).toEqual([]);
});

/** The timeline document with many construction steps behind it, so the row is much wider than the track. */
function longDocument(extra: number): HalfCubeDocument {
  const doc = timelineDocument();
  const planes: Feature[] = Array.from({ length: extra }, (_, i) => ({ id: `f${100 + i}`, type: "constructionPlane", name: `Ebene${i + 1}`, component: "root", visible: false, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: i + 1, unit: "mm" } } }) as unknown as Feature);
  return { ...doc, nextId: 1000, timeline: [...doc.timeline, ...planes] };
}

test("in a long timeline the marker stays in view while it plays: the track pages on, and does not follow every step", async ({ app }) => {
  const doc = longDocument(160);
  const page = await openWithDocument(app, doc);
  const track = page.getByTestId("timeline-track");
  expect(await track.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeGreaterThan(2000);
  await press(page, "first");
  await expect.poll(() => markerAt(page)).toBe("0");
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBe(0);
  // Sample the marker's place and the track's scroll position while a run goes at the fast tempo.
  await page.getByTestId("timeline-play-speed").click();
  await page.evaluate(() => {
    const samples: { left: number; right: number; marker: number; scroll: number; position: string }[] = [];
    (window as unknown as { __samples: typeof samples }).__samples = samples;
    const timer = setInterval(() => {
      const trackBox = document.querySelector("[data-testid=timeline-track]") as HTMLElement;
      const m = document.querySelector("[data-testid=timeline-marker]") as HTMLElement;
      const t = trackBox.getBoundingClientRect();
      const r = m.getBoundingClientRect();
      samples.push({ left: t.left, right: t.right, marker: r.left + r.width / 2, scroll: trackBox.scrollLeft, position: m.getAttribute("data-position") ?? "" });
    }, 40);
    (window as unknown as { __timer: ReturnType<typeof setInterval> }).__timer = timer;
  });
  await press(page, "toggle");
  await expect.poll(async () => Number(await markerAt(page)), { timeout: 60_000 }).toBeGreaterThan(40);
  await press(page, "toggle");
  const samples = await page.evaluate(() => {
    clearInterval((window as unknown as { __timer: ReturnType<typeof setInterval> }).__timer);
    return (window as unknown as { __samples: { left: number; right: number; marker: number; scroll: number; position: string }[] }).__samples;
  });
  expect(samples.length).toBeGreaterThan(20);
  // The marker never left the visible part of the track while it played ...
  for (const s of samples) expect(s.marker, `the marker at position ${s.position}`).toBeGreaterThanOrEqual(s.left - 1);
  for (const s of samples) expect(s.marker, `the marker at position ${s.position}`).toBeLessThanOrEqual(s.right + 1);
  // ... and the track moved in pages: a handful of jumps for more than forty steps, not one per step.
  const jumps = samples.filter((s, i) => i > 0 && s.scroll !== samples[i - 1]!.scroll).length;
  expect(jumps).toBeGreaterThan(0);
  expect(jumps).toBeLessThan(12);

  // Scrolled by the user while the run stands: nothing jumps back.
  await track.evaluate((el) => (el.scrollLeft = 0));
  await page.waitForTimeout(600);
  expect(await track.evaluate((el) => el.scrollLeft)).toBe(0);
  expect(app.errors).toEqual([]);
});
