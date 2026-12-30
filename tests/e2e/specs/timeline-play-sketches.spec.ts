// The playback of the rollback marker shows what is drawn on the way: a sketch whose eye is closed appears when the marker has passed it and stays until the
// first step that uses it is built; a construction step that no step uses stays for itself and the next step. It is display only: after a pause, Esc, the end or
// a single step the eyes and the document are as they were, and there is no extra undo step. Real window, real engine.
import type { Page } from "@playwright/test";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openWithDocument, timelineDocument } from "../support/timeline-document.ts";
import { closeWindowWithEsc, openWindowWithoutFocus } from "../support/window-on-top.ts";

interface Hooks {
  __halfcube: {
    drawn?: { sketches: string[]; construction: string[] };
    model: { document: { getSnapshot(): { timeline: Record<string, unknown>[]; rollbackBefore?: string }; canUndo: boolean } };
  };
}

/** The timeline document with every eye closed: f1 Skizze1, f2 Extrusion1, [P], f5 Skizze2, f6 Extrusion3, f7 Skizze3, f8 Extrusion4. */
function closedEyes(withPlane: boolean): HalfCubeDocument {
  const doc = timelineDocument();
  const timeline: Feature[] = doc.timeline.map((f) => (f.type === "sketch" ? { ...f, visible: false } : f));
  if (withPlane) {
    const at = timeline.findIndex((f) => f.id === "f5");
    const plane = { id: "f9", type: "constructionPlane", name: "Ebene1", component: "root", visible: false, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } } } as unknown as Feature;
    timeline.splice(at, 0, plane);
  }
  return { ...doc, timeline };
}

const drawn = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.drawn ?? { sketches: [], construction: [] });
const sketches = async (page: Page) => (await drawn(page)).sketches;
const construction = async (page: Page) => (await drawn(page)).construction;
const eyes = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as Hooks).__halfcube.model.document
      .getSnapshot()
      .timeline.filter((f) => "visible" in f)
      .map((f) => [f["id"], f["visible"]]),
  );
const canUndo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.canUndo);
const marker = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().rollbackBefore ?? null);
const press = (page: Page, id: string) => page.getByTestId(`timeline-play-${id}`).click();

test("stepping: the sketch the marker has passed is drawn although its eye is closed, until the step that uses it is built", async ({ app }) => {
  const page = await openWithDocument(app, closedEyes(false));
  const eyesBefore = await eyes(page);
  expect(eyesBefore.every(([, visible]) => visible === false)).toBe(true);
  expect(await sketches(page)).toEqual([]);

  // To the start, then one step on at a time: f1 (a sketch) built, f2 (its extrusion) not yet -> the sketch is drawn.
  await press(page, "first");
  await expect.poll(() => marker(page)).toBe("f1");
  await expect.poll(() => sketches(page)).toEqual([]);
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f2");
  await expect.poll(() => sketches(page)).toEqual(["f1"]);
  // The extrusion is built: the sketch has been used and goes.
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f5");
  await expect.poll(() => sketches(page)).toEqual([]);
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f6");
  await expect.poll(() => sketches(page)).toEqual(["f5"]);
  // One step back shows what that place shows, too.
  await press(page, "back");
  await expect.poll(() => marker(page)).toBe("f5");
  await expect.poll(() => sketches(page)).toEqual([]);

  // Esc ends the display: what is drawn is what is stored (no sketch, the marker where it is).
  await press(page, "forward");
  await expect.poll(() => sketches(page)).toEqual(["f5"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => sketches(page)).toEqual([]);

  // To the end: nothing extra, the eyes as before, and each button was one undo step (seven of them: first, four on, one back, last) and nothing else.
  await press(page, "last");
  await expect.poll(() => marker(page)).toBeNull();
  await expect.poll(() => sketches(page)).toEqual([]);
  expect(await eyes(page)).toEqual(eyesBefore);
  for (let i = 0; i < 7; i++) await page.keyboard.press("Control+z");
  await expect.poll(() => canUndo(page)).toBe(false);
  expect(await eyes(page)).toEqual(eyesBefore);
  expect(app.errors).toEqual([]);
});

test("stepping: a construction step that no step uses stays for itself and the next step", async ({ app }) => {
  const page = await openWithDocument(app, closedEyes(true));
  await press(page, "first");
  await expect.poll(() => marker(page)).toBe("f1");
  // f1, f2 built -> the plane (f9) is next: the marker stands in front of it.
  await press(page, "forward");
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f9");
  expect(await construction(page)).toEqual([]);
  // The plane built: drawn, and still drawn with the step after it, gone with the second one.
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f5");
  await expect.poll(() => construction(page)).toEqual(["f9"]);
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f6");
  await expect.poll(() => construction(page)).toEqual(["f9"]);
  await press(page, "forward");
  await expect.poll(() => marker(page)).toBe("f7");
  await expect.poll(() => construction(page)).toEqual([]);
  expect(app.errors).toEqual([]);
});

test("playing: the sketches show on the way, the run leaves the eyes and the undo history as they were, Esc brings the stored state back", async ({ app }) => {
  const page = await openWithDocument(app, closedEyes(false));
  const eyesBefore = await eyes(page);
  // Record every set of sketches the view is given while the run goes on.
  await page.evaluate(() => {
    const seen: string[][] = [];
    (window as unknown as { __seen: string[][] }).__seen = seen;
    const timer = setInterval(() => {
      const now = (window as unknown as Hooks).__halfcube.drawn?.sketches ?? [];
      if (JSON.stringify(seen[seen.length - 1]) !== JSON.stringify(now)) seen.push([...now]);
    }, 20);
    (window as unknown as { __seenTimer: ReturnType<typeof setInterval> }).__seenTimer = timer;
  });
  // The fastest tempo: two clicks (1x -> 2x).
  await page.getByTestId("timeline-play-speed").click();
  await press(page, "toggle");
  await expect(page.getByTestId("timeline-transport")).not.toHaveAttribute("data-playing", "", { timeout: 60_000 });
  await expect.poll(() => marker(page), { timeout: 60_000 }).toBeNull();
  const seen = await page.evaluate(() => (window as unknown as { __seen: string[][] }).__seen);
  // Each of the three sketches was there at some time, one at a time, and at the end none is drawn.
  expect(seen).toContainEqual(["f1"]);
  expect(seen).toContainEqual(["f5"]);
  expect(seen).toContainEqual(["f7"]);
  expect(seen.every((s) => s.length <= 1)).toBe(true);
  expect(await sketches(page)).toEqual([]);
  expect(await eyes(page)).toEqual(eyesBefore);
  // A run from the end to the end is no undo step.
  expect(await canUndo(page)).toBe(false);

  // Esc during a run: the marker goes back where it began, no sketch stays, no undo step.
  await page.evaluate(() => ((window as unknown as { __seen: string[][] }).__seen.length = 0));
  await press(page, "toggle");
  await page.waitForFunction(() => (window as unknown as { __seen: string[][] }).__seen.some((s) => s.length > 0), undefined, { timeout: 30_000 });
  // With a window on top the first Esc closes only the window.
  await openWindowWithoutFocus(page);
  await closeWindowWithEsc(page);
  await expect(page.getByTestId("timeline-transport")).toHaveAttribute("data-playing");
  await page.keyboard.press("Escape");
  await expect.poll(() => marker(page)).toBeNull();
  await expect.poll(() => sketches(page)).toEqual([]);
  expect(await eyes(page)).toEqual(eyesBefore);
  expect(await canUndo(page)).toBe(false);
  expect(app.errors).toEqual([]);
});
