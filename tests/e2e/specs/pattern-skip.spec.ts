// The pattern dialog and the places left out of a pattern ("Kopien auslassen"): a click on a copy in the preview leaves its place out
// (the copy goes, a dotted outline stands in its place, the dialog says how many), a click on the outline copies it again, the hover marks the
// whole copy, the last copy cannot be left out, OK and Esc, one undo step, the places keep their meaning over a change of the count, the layouts
// (rows, second direction, around an axis), the headers of the count row and the dialog's height with 999 places left out.
// Runs in the Electron program with the real engine; the part is a box of 10 mm copied along the X axis, 15 mm apart.
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { box, clickWorld, frameRow, hoverWorld, idle, mm, must, openFromMenu, openMain, pickAt, previewState, shown, snapshot, step, type V3 } from "../support/block4.ts";
import type { Lang } from "../support/paths.ts";
import { clientNow } from "../support/faces.ts";

const words = {
  en: { none: "None", left: (n: number) => `${n} left out`, clear: "Copy all again", last: "At least one copy has to stay.", copies: (n: number) => (n === 1 ? "1 copy" : `${n} copies`), noObject: "No body chosen", count: "Count", angle: "Angle", angleTotal: "Total angle", spacing: "Spacing", total: "Total length", count2: "Count 2", invalidTitle: "This pattern is not possible" },
  de: { none: "Keine", left: (n: number) => `${n} ausgelassen`, clear: "Alle wieder kopieren", last: "Mindestens eine Kopie muss bleiben.", copies: (n: number) => (n === 1 ? "1 Kopie" : `${n} Kopien`), noObject: "Kein Körper gewählt", count: "Anzahl", angle: "Winkel", angleTotal: "Gesamtwinkel", spacing: "Abstand", total: "Gesamtlänge", count2: "Anzahl 2", invalidTitle: "Dieses Muster ist nicht möglich" },
} as const;
/** The words of one language; the strings are widened so both languages fit one type. */
type Words = { [K in keyof (typeof words)["en"]]: (typeof words)["en"][K] extends string ? string : (typeof words)["en"][K] };

const AXIS_X = { kind: "originAxis", axis: "x" } as const;

/** The top face of the copy at place `i` of a row of 10 mm boxes `spacing` apart (a point on it, clear of the origin axes). */
const topOf = (i: number, spacing = 15, y = 0): V3 => [i * spacing + 3, y - 3, 10];

interface Rig {
  page: Page;
  w: Words;
  spacing: number;
}

/** A box, the pattern dialog opened on it with the body chosen, the X axis as the direction, `count` places `spacing` apart; the preview is shown. */
async function rows(app: AppUnderTest, lang: Lang, o: { count?: number; spacing?: number } = {}): Promise<Rig> {
  const count = o.count ?? 4;
  const spacing = o.spacing ?? 15;
  const page = await openMain(app, lang);
  await box(page);
  await frameRow(page, [-6, 0, 0], [(count - 1) * spacing + 6, 0, 0]);
  await openFromMenu(page, "create", "pattern");
  await expect(page.getByTestId("pattern-dialog")).toBeVisible();
  await clickWorld(page, [3, -3, 10], "face");
  await clickWorld(page, [9, 0, 0], "construction");
  await page.getByTestId("pattern-count1").fill(String(count));
  await page.getByTestId("pattern-spacing1").fill(String(spacing));
  await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(count - 1);
  await idle(page);
  return { page, w: words[lang], spacing };
}

/**
 * The X centres of the copies drawn with faces, and of the outlines, from the shown model. The view and the model are read one after the other, so a
 * read where a body of the view is not yet in the model is repeated.
 */
async function places(page: Page): Promise<{ copies: number[]; outlines: number[]; copiesY: number[]; outlinesY: number[] }> {
  type Places = { copies: number[]; outlines: number[]; copiesY: number[]; outlinesY: number[] };
  let found: Places | undefined;
  await expect
    .poll(async () => {
      const state = await previewState(page);
      const model = await shown(page);
      const ids = [...state.bodies.map((b) => b.id), ...state.outline];
      if (!ids.every((id) => model.some((m) => m.id === id))) return false;
      const centre = (id: string) => {
        const b = model.find((m) => m.id === id)!;
        return [(b.bbox.min.x! + b.bbox.max.x!) / 2, (b.bbox.min.y! + b.bbox.max.y!) / 2] as const;
      };
      const faces = state.bodies.filter((b) => b.faces).map((b) => centre(b.id));
      const outlines = state.outline.map(centre);
      const sort = (n: readonly (readonly [number, number])[], k: 0 | 1) => n.map((c) => Math.round(c[k] * 10) / 10 + 0).sort((x, y) => x - y);
      found = { copies: sort(faces, 0), outlines: sort(outlines, 0), copiesY: sort(faces, 1), outlinesY: sort(outlines, 1) };
      return true;
    })
    .toBe(true);
  return found!;
}

const skippedText = (page: Page) => page.getByTestId("pattern-skipped");
const dialogBox = (page: Page) => page.getByTestId("pattern-dialog").boundingBox();

test.describe("pattern: places left out", () => {
  test("01 a click on a copy leaves it out: the copy goes, an outline stands there, the line and the button come, the dialog stays as tall", async ({ app }) => {
    const { page, w } = await rows(app, "en");
    await expect(skippedText(page)).toContainText(w.none);
    await expect(page.getByTestId("pattern-skipped-clear")).toHaveCount(0);
    expect((await places(page)).copies).toEqual([15, 30, 45]);
    const before = await dialogBox(page);
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(w.left(1));
    await expect(page.getByTestId("pattern-skipped-clear")).toBeVisible();
    await expect(page.getByTestId("pattern-hint")).toContainText(w.copies(2));
    await idle(page);
    expect(await places(page)).toMatchObject({ copies: [15, 45], outlines: [30] });
    expect(await dialogBox(page)).toEqual(before);
  });

  test("02 a click on the outline copies it again", async ({ app }) => {
    const { page, w } = await rows(app, "en");
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(w.left(1));
    await idle(page);
    // The outline has no faces drawn; the click reaches it through the preview.
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(w.none);
    await expect(page.getByTestId("pattern-skipped-clear")).toHaveCount(0);
    await idle(page);
    expect(await places(page)).toMatchObject({ copies: [15, 30, 45], outlines: [] });
  });

  test("03 the hover marks every face of a copy, and the outline of a left-out copy", async ({ app }) => {
    const { page, w } = await rows(app, "en");
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(w.left(1));
    await page.mouse.move(2, 2);
    await idle(page);
    const rest = (await previewState(page)).highlights;
    await hoverWorld(page, topOf(3));
    await expect.poll(async () => (await previewState(page)).highlights).toBe(rest + 6);
    const hovered = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getHover(): { bodyId?: string } | null } } }).__halfcube.viewport.getHover()?.bodyId);
    const state = await previewState(page);
    expect(state.bodies.find((b) => b.id === hovered)?.faces).toBe(true);
    await hoverWorld(page, topOf(2));
    await expect.poll(async () => (await previewState(page)).highlights).toBe(rest + 6);
    const outlineHover = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getHover(): { bodyId?: string } | null } } }).__halfcube.viewport.getHover()?.bodyId);
    expect(state.outline).toContain(outlineHover);
    await page.mouse.move(2, 2);
    await expect.poll(async () => (await previewState(page)).highlights).toBe(rest);
  });

  test("04 a click on the original leaves nothing out and takes the object off, as before", async ({ app }) => {
    const { page, w } = await rows(app, "en");
    await clickWorld(page, [3, -3, 10], "face");
    await expect(page.getByTestId("pattern-objects")).toContainText(w.noObject);
    await expect(skippedText(page)).toContainText(w.none);
  });

  test("05 the last copy cannot be left out: the click is refused and the count stays", async ({ app }) => {
    const { page, w } = await rows(app, "en", { count: 2 });
    await expect(page.getByTestId("pattern-hint")).toContainText(w.copies(1));
    await clickWorld(page, topOf(1), "face");
    await expect(page.getByTestId("status-message")).toContainText(w.last);
    await expect(skippedText(page)).toContainText(w.none);
    await expect(page.getByTestId("pattern-hint")).toContainText(w.copies(1));
    expect((await places(page)).copies).toEqual([15]);
    expect((await snapshot(page)).timeline.filter((f) => f.type === "pattern")).toHaveLength(0);
  });

  test("05b the same in German", async ({ app }) => {
    const { page, w } = await rows(app, "de", { count: 2 });
    await clickWorld(page, topOf(1), "face");
    await expect(page.getByTestId("status-message")).toContainText(w.last);
    await expect(skippedText(page)).toContainText(w.none);
  });

  test("07 Cancel and Esc after leaving a place out: the document is unchanged, the outlines are gone and the preview can no longer be picked", async ({ app }) => {
    for (const how of ["cancel", "escape"] as const) {
      const { page, w } = await rows(app, "en");
      const before = await snapshot(page);
      await clickWorld(page, topOf(2), "face");
      await expect(skippedText(page)).toContainText(w.left(1));
      if (how === "cancel") await page.getByTestId("pattern-cancel").click();
      else await page.keyboard.press("Escape");
      await expect(page.getByTestId("pattern-dialog")).toHaveCount(0);
      await idle(page);
      expect(await snapshot(page)).toEqual(before);
      const state = await previewState(page);
      expect(state).toMatchObject({ bodies: [], outline: [], pickable: false });
      // 16: the preview is gone, so a click where the copy stood picks nothing of it, and the hover is not widened.
      const at = await clientNow(page, topOf(2));
      expect(await pickAt(page, at)).toBeNull();
      await page.mouse.move(at.x, at.y);
      await idle(page);
      expect((await previewState(page)).highlights).toBeLessThanOrEqual(1);
    }
  });

  test("08 OK keeps the places left out, and one undo takes the whole pattern back", async ({ app }) => {
    const { page, w } = await rows(app, "en");
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(w.left(1));
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    const patternStep = (await snapshot(page)).timeline.find((f) => f.type === "pattern")!;
    expect(patternStep.skipped).toEqual([{ index1: 2 }]);
    await expect.poll(async () => (await shown(page)).filter((b) => !b.preview).length).toBe(3);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await snapshot(page)).timeline.filter((f) => f.type === "pattern").length).toBe(0);
    await expect.poll(async () => (await shown(page)).filter((b) => !b.preview).length).toBe(1);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(async () => (await snapshot(page)).timeline.find((f) => f.type === "pattern")?.skipped).toEqual([{ index1: 2 }]);
  });

  test("09 an existing pattern opens with its places as outlines, and Copy all again copies them all", async ({ app }) => {
    const page = await openMain(app, "en");
    const { body } = await box(page);
    const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 4, spacing1: mm(15), skipped: [{ index1: 2 }] });
    const id = made.feature as string;
    await frameRow(page, [-6, 0, 0], [51, 0, 0]);
    await page.getByTestId(`timeline-step-${id}`).dblclick();
    await expect(page.getByTestId("pattern-dialog")).toBeVisible();
    await expect(skippedText(page)).toContainText(words.en.left(1));
    await expect.poll(async () => (await places(page)).outlines).toEqual([30]);
    expect((await places(page)).copies).toEqual([15, 45]);
    await page.getByTestId("pattern-skipped-clear").click();
    await expect(skippedText(page)).toContainText(words.en.none);
    await expect(page.getByTestId("pattern-skipped-clear")).toHaveCount(0);
    await expect.poll(async () => (await places(page)).copies).toEqual([15, 30, 45]);
    expect((await places(page)).outlines).toEqual([]);
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    const edited = await step(page, id);
    expect(edited?.skipped ?? []).toEqual([]);
  });

  test("10 a smaller count drops the place that no longer exists, a larger one brings it back", async ({ app }) => {
    const { page, w } = await rows(app, "en", { count: 6 });
    await clickWorld(page, topOf(5), "face");
    await expect(skippedText(page)).toContainText(w.left(1));
    await page.getByTestId("pattern-count1").fill("4");
    await expect(skippedText(page)).toContainText(w.none);
    await expect(page.getByTestId("pattern-skipped-clear")).toHaveCount(0);
    await expect.poll(async () => (await places(page)).outlines).toEqual([]);
    await page.getByTestId("pattern-count1").fill("6");
    await expect(skippedText(page)).toContainText(w.left(1));
    await expect.poll(async () => (await places(page)).outlines).toEqual([75]);
  });

  test("12 a change of the layout empties the list of places left out", async ({ app }) => {
    const { page, w } = await rows(app, "en");
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(w.left(1));
    await page.getByTestId("pattern-layout-circular").click();
    await expect(skippedText(page)).toContainText(w.none);
    await expect(page.getByTestId("pattern-skipped-clear")).toHaveCount(0);
    expect((await previewState(page)).outline).toEqual([]);
    // Back to rows: nothing comes back.
    await page.getByTestId("pattern-layout-rectangular").click();
    await expect(skippedText(page)).toContainText(w.none);
  });

  test("15 with several objects, one place left out takes all copies of that place away together", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await box(page, { y: 20 });
    await frameRow(page, [-6, -6, 0], [51, 26, 0]);
    await openFromMenu(page, "create", "pattern");
    await clickWorld(page, [3, -3, 10], "face");
    await clickWorld(page, [3, 17, 10], "face");
    await clickWorld(page, [9, 0, 0], "construction");
    await page.getByTestId("pattern-count1").fill("4");
    await page.getByTestId("pattern-spacing1").fill("15");
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(6);
    await idle(page);
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(words.en.left(1));
    await expect.poll(async () => (await places(page)).outlines).toEqual([30, 30]);
    expect(await places(page)).toMatchObject({ copies: [15, 15, 45, 45], outlinesY: [0, 20] });
    // The hint counts the copies of one object: two places remain per object (four bodies are drawn).
    await expect(page.getByTestId("pattern-hint")).toContainText(words.en.copies(2));
  });

  for (const lang of ["en", "de"] as const) {
    test(`19 999 places left out keep the row 28 px tall, the button beside the text, and the dialog as tall (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      const { body } = await box(page);
      const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 1000, spacing1: mm(15), skipped: Array.from({ length: 998 }, (_, i) => ({ index1: i + 2 })) });
      await page.getByTestId(`timeline-step-${made.feature as string}`).dblclick();
      await expect(page.getByTestId("pattern-dialog")).toBeVisible();
      await expect(skippedText(page)).toContainText(words[lang].left(998));
      const clear = page.getByTestId("pattern-skipped-clear");
      await expect(clear).toBeVisible();
      const withMany = { dialog: await dialogBox(page), field: await skippedText(page).boundingBox(), clear: await clear.boundingBox() };
      expect(withMany.field!.height).toBe(28);
      // The button stands beside the text, on the same line, inside the dialog.
      expect(withMany.clear!.x).toBeGreaterThanOrEqual(withMany.field!.x + withMany.field!.width - 1);
      expect(Math.abs(withMany.clear!.y + withMany.clear!.height / 2 - (withMany.field!.y + withMany.field!.height / 2))).toBeLessThan(2);
      expect(withMany.clear!.x + withMany.clear!.width).toBeLessThanOrEqual(withMany.dialog!.x + withMany.dialog!.width);
      await clear.click();
      await expect(page.getByTestId("pattern-skipped-clear")).toHaveCount(0);
      const without = { dialog: await dialogBox(page), field: await skippedText(page).boundingBox() };
      expect(without.dialog).toEqual(withMany.dialog);
      expect(without.field!.height).toBe(28);
    });
  }
});

test.describe("pattern: layouts and headers", () => {
  test("11a rows in two directions: the outline stands at the right place of the grid", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await frameRow(page, [-6, -12, 0], [36, 30, 0]);
    await openFromMenu(page, "create", "pattern");
    await clickWorld(page, [3, -3, 10], "face");
    await clickWorld(page, [9, 0, 0], "construction");
    await clickWorld(page, [0, -9, 0], "construction");
    await page.getByTestId("pattern-count1").fill("3");
    await page.getByTestId("pattern-spacing1").fill("15");
    await page.getByTestId("pattern-count2").fill("2");
    await page.getByTestId("pattern-spacing2").fill("15");
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(5);
    await idle(page);
    // The place (1, 1): 15 mm along X and 15 mm along Y.
    await clickWorld(page, [18, 12, 10], "face");
    await expect(skippedText(page)).toContainText(words.en.left(1));
    await expect.poll(async () => (await places(page)).outlines).toEqual([15]);
    expect((await places(page)).outlinesY).toEqual([15]);
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    expect((await snapshot(page)).timeline.find((f) => f.type === "pattern")?.skipped).toEqual([{ index1: 1, index2: 1 }]);
  });

  test("11b around an axis: the outline stands where the copy would be", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page, { x: 30 });
    await frameRow(page, [-36, -36, 0], [36, 36, 0]);
    await openFromMenu(page, "create", "pattern");
    await clickWorld(page, [33, -3, 10], "face");
    await page.getByTestId("pattern-layout-circular").click();
    await clickWorld(page, [0, 0, 6], "construction");
    await expect(page.getByTestId("pattern-direction1")).toBeHidden();
    await page.getByTestId("pattern-count1").fill("4");
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(3);
    await idle(page);
    // 360 degrees over four places: the places stand 90 degrees apart, the copy at 270 degrees is the one in front of the origin.
    await clickWorld(page, [3, -33, 10], "face");
    await expect(skippedText(page)).toContainText(words.en.left(1));
    await expect.poll(async () => (await places(page)).outlines).toEqual([0]);
    expect((await places(page)).outlinesY).toEqual([-30]);
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    expect((await snapshot(page)).timeline.find((f) => f.type === "pattern")?.skipped).toEqual([{ index1: 3 }]);
  });

  for (const lang of ["en", "de"] as const) {
    test(`13 around an axis the count row is headed Count | Angle, a total says Total angle (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      await box(page);
      await openFromMenu(page, "create", "pattern");
      const w = words[lang];
      const head = page.getByTestId("columns-countColumns");
      await page.getByTestId("pattern-layout-circular").click();
      // Circular starts as a total of 360 degrees spread all around.
      await expect(head).toContainText(w.count);
      await expect(head).toContainText(w.angleTotal);
      await page.getByTestId("pattern-distribution-spacing").click();
      await expect(head).toContainText(w.angle);
      await expect(head).not.toContainText(w.angleTotal);
      await page.getByTestId("pattern-distribution-extent").click();
      await expect(head).toContainText(w.angleTotal);
    });

    test(`17 the count row is headed Count | Spacing, a total says Total length, along a path too (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      await box(page);
      await openFromMenu(page, "create", "pattern");
      const w = words[lang];
      const head = page.getByTestId("columns-countColumns");
      // Rows: the first spacing sits in the progression table, so with "between two" the count row has no header, with a total it has.
      await page.getByTestId("pattern-distribution-extent").click();
      await expect(head).toContainText(w.count);
      await expect(head).toContainText(w.total);
      await page.getByTestId("pattern-distribution-spacing").click();
      await expect(head).toBeHidden();
      // A path starts with the distance between two places; a total changes the second header.
      await page.getByTestId("pattern-layout-path").click();
      await expect(head).toContainText(w.count);
      await expect(head).toContainText(w.spacing);
      await page.getByTestId("pattern-distribution-extent").click();
      await expect(head).toContainText(w.total);
      await expect(head).not.toContainText(w.spacing);
    });
  }

  test("18 rows with a second direction and a spacing between two: the header stands over Count 2", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await frameRow(page, [-6, -12, 0], [24, 6, 0]);
    await openFromMenu(page, "create", "pattern");
    await clickWorld(page, [9, 0, 0], "construction");
    await clickWorld(page, [0, -9, 0], "construction");
    const second = page.getByTestId("columns-count2Columns");
    await expect(second).toBeVisible();
    await expect(second).toContainText(words.en.count);
    await expect(second).toContainText(words.en.spacing);
    const header = await second.boundingBox();
    const row = await page.getByTestId("pattern-count2").boundingBox();
    expect(header!.y + header!.height).toBeLessThanOrEqual(row!.y);
    // The header of the first direction is the table's own (Start | End): the first count row has none of its own.
    await expect(page.getByTestId("columns-countColumns")).toBeHidden();
    // With a total there is one header per count row and none above the second.
    await page.getByTestId("pattern-distribution-extent").click();
    await expect(page.getByTestId("columns-countColumns")).toBeVisible();
    await expect(page.getByTestId("columns-count2Columns")).toBeHidden();
  });
});

test.describe("pattern: join and cut with places left out", () => {
  test("06a join: the result has no geometry at the place left out", async ({ app }) => {
    const page = await openMain(app, "en");
    const plate = await box(page, { w: 60, d: 10, h: 5, x: 22 });
    const { body } = await box(page, { x: 0 });
    const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 4, spacing1: mm(15), operation: "join", targets: [plate.body] });
    const id = made.feature as string;
    await frameRow(page, [-6, 0, 0], [51, 0, 0]);
    await page.getByTestId(`timeline-step-${id}`).dblclick();
    await expect(page.getByTestId("pattern-dialog")).toBeVisible();
    await expect.poll(async () => (await shown(page)).find((b) => b.id === plate.body)?.volume).toBeCloseTo(3000 + 3 * 500, 0);
    await clickWorld(page, topOf(2), "face");
    await expect(skippedText(page)).toContainText(words.en.left(1));
    await expect.poll(async () => (await shown(page)).find((b) => b.id === plate.body && b.preview)?.volume).toBeCloseTo(3000 + 2 * 500, 0);
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    expect((await step(page, id))?.skipped).toEqual([{ index1: 2 }]);
    await expect.poll(async () => (await shown(page)).find((b) => b.id === plate.body && !b.preview)?.volume).toBeCloseTo(4000, 0);
  });

  test("06b cut: the place left out is not cut", async ({ app }) => {
    const page = await openMain(app, "en");
    const { body } = await box(page, { x: 0 });
    const block = await box(page, { w: 60, d: 20, h: 10, x: 22 });
    const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 4, spacing1: mm(15), operation: "cut", targets: [block.body] });
    const id = made.feature as string;
    await frameRow(page, [-6, 0, 0], [51, 0, 0]);
    await page.getByTestId(`timeline-step-${id}`).dblclick();
    await expect(page.getByTestId("pattern-dialog")).toBeVisible();
    await expect.poll(async () => (await shown(page)).find((b) => b.id === block.body && b.preview)?.volume).toBeCloseTo(12000 - 3 * 1000, 0);
    // The far wall of the pocket of the copy at place 2 faces the camera.
    await clickWorld(page, [30, 5, 8], "face");
    await expect(skippedText(page)).toContainText(words.en.left(1));
    await expect.poll(async () => (await shown(page)).find((b) => b.id === block.body && b.preview)?.volume).toBeCloseTo(12000 - 2 * 1000, 0);
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    expect((await step(page, id))?.skipped).toEqual([{ index1: 2 }]);
    await expect.poll(async () => (await shown(page)).find((b) => b.id === block.body && !b.preview)?.volume).toBeCloseTo(10000, 0);
  });
});
