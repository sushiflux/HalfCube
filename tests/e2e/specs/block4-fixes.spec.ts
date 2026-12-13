// The fixes of the second round, in the real program: a lost or unsuitable reference says its sentence once, in the dialog's
// message line, and the field only says "Reference lost"; the texts of reference fields show names, never ids; a mirror of a body
// whose step failed says so at its objects; the hint card of a pick keeps clear of the dialog; the fields scroll area holds its content
// without a scrollbar where it fits, and a tooltip of a pick field is fully on screen; the tooltips of the segmented choices outside the dialogs.
// The 1131 bodies of a pattern of a pattern are covered by block4-review.spec.ts. German and English; runs in the Electron program.
import type { Locator, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { bodyShown, box, clickWorld, dialogLayout, frameRow, must, occurrences, openFromMenu, openMain, reloadChanged, run, snapshot, tipOf, type TipRect } from "../support/block4.ts";
import { settleMotion } from "../support/layout.ts";
import { NARROWEST_WIDTH, type Lang } from "../support/paths.ts";

type Words = Record<Lang, string>;

const REFERENCE_LOST: Words = { en: "Reference lost", de: "Bezug verloren" };
const REPICK: Words = { en: "Choose again", de: "Neu wählen" };
const AXIS_LOST: Words = { en: "The chosen axis is no longer in the model. Choose the axis again.", de: "Die gewählte Achse gibt es im Modell nicht mehr. Wähle die Achse neu." };
/** An axis turned out of the plane of the areas (reason revolve_axis_tilted); an axis beside the plane and parallel to it is fine since 3.1. */
const AXIS_TILTED = (angle: string): Words => ({
  en: `The axis is turned ${angle}° out of the plane of the areas. An axis of revolution lies in that plane or runs parallel to it. Choose another axis.`,
  de: `Die Achse ist um ${angle}° aus der Ebene der Flächen herausgedreht. Eine Drehachse liegt in dieser Ebene oder verläuft parallel zu ihr. Wähle eine andere Achse.`,
});
const DIRECTION_LOST: Words = { en: "The chosen direction no longer exists. Choose it again.", de: "Die gewählte Richtung gibt es nicht mehr. Wähle sie neu." };
const OBJECTS_LOST: Words = {
  en: "A chosen object does not exist at this point of the timeline because its step failed. Choose the objects again.",
  de: "Ein gewähltes Objekt gibt es an dieser Stelle der Zeitleiste nicht, weil sein Schritt fehlgeschlagen ist. Wähle die Objekte neu.",
};
const PLANE_LOST: Words = { en: "The chosen plane no longer exists at this point of the timeline. Choose it again.", de: "Die gewählte Ebene gibt es an dieser Stelle der Zeitleiste nicht mehr. Wähle sie neu." };
const ORIGIN_PLANE_YZ: Words = { en: "Right (YZ)", de: "Rechts (YZ)" };

/** An internal id in a text a user reads: one to three lowercase letters and a number ("l25", "c24", "f2"). */
const ID_IN_TEXT = /\b[a-z]{1,3}\d+\b/;

/** A box of 10 mm on the XY plane, a circle of 8 mm at (30, 10) on the XY plane, and a revolve of that circle around the front bottom edge of the box. */
async function revolveDocument(page: Page): Promise<{ revolve: string }> {
  const b = await box(page, { w: 40, d: 10, h: 10 });
  await bodyShown(page, b.body);
  await must(page, "sketch.create", { plane: "xy" });
  const circle = await must(page, "sketch.circle.add", { center: { x: 30, y: 10 }, diameter: "8 mm" });
  const sketch = await must(page, "sketch.finish", {});
  const made = await must(page, "revolve.create", {
    profiles: [{ sketch: sketch.sketch, region: (circle.added as { circles: string[] }).circles[0] }],
    axis: { kind: "bodyEdge", edge: { body: b.body, edge: `${b.feature}:edge:bottom-front` } },
  });
  return { revolve: made.feature as string };
}

type Axis = { kind: string; [key: string]: unknown };
type EdgeOf = (feature: string, body: string) => Axis;
/** Reloads the window with the axis of the revolve step set to `axis` (an edge that is not there, an axis across the plane, an edge beside it). */
const withAxis = (app: AppUnderTest, lang: Lang, axis: EdgeOf) =>
  reloadChanged(app, lang, (doc) => {
    const step = doc.timeline.find((f) => f.type === "revolve") as unknown as { axis: Axis };
    const made = doc.timeline.find((f) => f.type === "box")!;
    step.axis = axis(made.id as string, made.body as string);
  });

const openStep = async (page: Page, type: string, dialog: string): Promise<void> => {
  const id = (await snapshot(page)).timeline.find((f) => f.type === type)!.id as string;
  await page.getByTestId(`timeline-step-${id}`).dblclick();
  await expect(page.getByTestId(`${dialog}-dialog`)).toBeVisible({ timeout: 30_000 });
};

test.describe("a lost axis of a revolution, and an axis that does not fit", () => {
  for (const lang of ["en", "de"] as const) {
    test(`the field says it in a few words, the line says the sentence once, choosing again moves nothing (${lang})`, async ({ app }) => {
      test.setTimeout(120_000);
      await revolveDocument(await openMain(app, lang));
      const page = await withAxis(app, lang, (feature, body) => ({ kind: "bodyEdge", edge: { body, edge: `${feature}:edge:gone` } }));
      await openStep(page, "revolve", "revolve");
      const axis = page.getByTestId("revolve-axis");
      const hint = page.getByTestId("revolve-hint");
      await expect(axis).toHaveAttribute("data-lost", "true");
      await expect(axis).toContainText(REFERENCE_LOST[lang]);
      await expect(axis).not.toContainText(AXIS_LOST[lang]);
      await expect(page.getByTestId("revolve-axis-repick")).toHaveText(REPICK[lang]);
      await expect(hint).toHaveText(AXIS_LOST[lang]);
      await expect(hint).toHaveAttribute("data-source", "lost");
      await expect(hint).toHaveAttribute("data-invalid", "true");
      // The sentence stands once in everything the window shows of the dialog.
      expect(occurrences(await page.getByTestId("revolve-panel").innerText(), AXIS_LOST[lang])).toBe(1);

      // Nothing moves: the window and everything in it keep their places while the field goes from lost to empty to chosen.
      const lostLayout = await dialogLayout(page, "revolve-panel", /^revolve-axis/);
      await page.getByTestId("revolve-axis-repick").click();
      await expect(axis).not.toHaveAttribute("data-lost", "true");
      await expect(hint).not.toHaveAttribute("data-source", "lost");
      expect(await dialogLayout(page, "revolve-panel", /^revolve-axis/)).toEqual(lostLayout);
      await frameRow(page, [-20, -5, 0], [35, 10, 0]);
      await clickWorld(page, [15, -5, 0], "edge");
      await expect(axis).toHaveAttribute("data-chosen", "true");
      await expect(axis).not.toHaveAttribute("data-lost", "true");
      await expect(hint).not.toHaveAttribute("data-source", "lost");
      await expect(page.getByTestId("revolve-ok")).toBeEnabled({ timeout: 30_000 });
      expect(await dialogLayout(page, "revolve-panel", /^revolve-axis/)).toEqual(lostLayout);
    });

    test(`an axis across the plane of the areas gets its own sentence once, one beside it is accepted, and the field stays as it is (${lang})`, async ({ app }) => {
      test.setTimeout(150_000);
      await revolveDocument(await openMain(app, lang));
      const lostPage = await withAxis(app, lang, (feature, body) => ({ kind: "bodyEdge", edge: { body, edge: `${feature}:edge:gone` } }));
      await openStep(lostPage, "revolve", "revolve");
      await expect(lostPage.getByTestId("revolve-hint")).toHaveText(AXIS_LOST[lang]);
      const reference = await dialogLayout(lostPage, "revolve-panel", /^revolve-axis/);

      const cases: { name: string; axis: EdgeOf; fits: boolean }[] = [
        // The Z axis stands across the plane of the areas (the XY plane): turned 90 degrees out of it.
        { name: "across", axis: () => ({ kind: "originAxis", axis: "z" }), fits: false },
        // The top front edge of the box is parallel to that plane, 10 mm above it: an axis of revolution beside the plane is allowed.
        { name: "beside", axis: (feature, body) => ({ kind: "bodyEdge", edge: { body, edge: `${feature}:edge:top-front` } }), fits: true },
      ];
      for (const c of cases) {
        const page = await withAxis(app, lang, c.axis);
        await openStep(page, "revolve", "revolve");
        const hint = page.getByTestId("revolve-hint");
        const axis = page.getByTestId("revolve-axis");
        if (c.fits) {
          // Nothing to say: the axis is chosen, the line is the dialog's own hint (no problem), the step can be confirmed.
          await expect(axis, c.name).toHaveAttribute("data-chosen", "true", { timeout: 30_000 });
          await expect(page.getByTestId("revolve-ok"), c.name).toBeEnabled({ timeout: 30_000 });
          await expect(hint, c.name).not.toHaveAttribute("data-invalid", "true");
          expect(await page.getByTestId("revolve-panel").innerText(), c.name).not.toMatch(/out of the plane|aus der Ebene/);
        } else {
          await expect(hint, c.name).toHaveText(AXIS_TILTED("90")[lang], { timeout: 30_000 });
          await expect(hint, c.name).toHaveAttribute("data-invalid", "true");
          expect(occurrences(await page.getByTestId("revolve-panel").innerText(), AXIS_TILTED("90")[lang]), c.name).toBe(1);
        }
        // Not "lost": the line is not the lost line and the field keeps its normal look.
        await expect(hint, c.name).not.toHaveAttribute("data-source", "lost");
        await expect(axis, c.name).not.toHaveAttribute("data-lost", "true");
        await expect(axis, c.name).toHaveAttribute("data-chosen", "true");
        await expect(axis, c.name).not.toContainText(REFERENCE_LOST[lang]);
        await expect(page.getByTestId("revolve-axis-repick"), c.name).toHaveCount(0);
        expect(await dialogLayout(page, "revolve-panel", /^revolve-axis/), `${c.name}: nothing moves against the lost state`).toEqual(reference);
      }
    });
  }
});

test.describe("two lost fields: one sentence at a time, the next one after the first is chosen again", () => {
  for (const lang of ["en", "de"] as const) {
    test(`pattern with two directions that are gone (${lang})`, async ({ app }) => {
      test.setTimeout(120_000);
      const first = await openMain(app, lang);
      const b = await box(first);
      await bodyShown(first, b.body);
      await must(first, "pattern.create", {
        source: "bodies",
        objects: [b.body],
        layout: "rectangular",
        direction1: { kind: "bodyEdge", edge: { body: b.body, edge: `${b.feature}:edge:top-front` } },
        count1: 3,
        spacing1: "15 mm",
        direction2: { kind: "bodyEdge", edge: { body: b.body, edge: `${b.feature}:edge:top-left` } },
        count2: 2,
        spacing2: "15 mm",
      });
      const page = await reloadChanged(app, lang, (doc) => {
        const step = doc.timeline.find((f) => f.type === "pattern") as unknown as { direction1: { edge: { edge: string } }; direction2: { edge: { edge: string } } };
        step.direction1.edge.edge = `${b.feature}:edge:gone1`;
        step.direction2.edge.edge = `${b.feature}:edge:gone2`;
      });
      await openStep(page, "pattern", "pattern");
      const hint = page.getByTestId("pattern-hint");
      const d1 = page.getByTestId("pattern-direction1");
      const d2 = page.getByTestId("pattern-direction2");
      // The first lost field in the order of the fields is the one the line names.
      await expect(d1).toHaveAttribute("data-lost", "true");
      await expect(d1).toContainText(REFERENCE_LOST[lang]);
      await expect(hint).toHaveText(DIRECTION_LOST[lang]);
      await expect(hint).toHaveAttribute("data-source", "lost");
      const layout = await dialogLayout(page, "pattern-panel", /^pattern-direction/);
      await frameRow(page, [-5, -5, 10], [5, -5, 10]);
      await page.getByTestId("pattern-direction1-repick").click();
      await expect(d1).not.toHaveAttribute("data-lost", "true");
      await clickWorld(page, [0, -5, 10], "edge");
      // The first is chosen again: now the second one is named, once.
      await expect(d1).toHaveAttribute("data-chosen", "true");
      await expect(d1).not.toHaveAttribute("data-lost", "true");
      await expect(d2).toHaveAttribute("data-lost", "true");
      await expect(d2).toContainText(REFERENCE_LOST[lang]);
      await expect(hint).toHaveText(DIRECTION_LOST[lang]);
      await expect(hint).toHaveAttribute("data-source", "lost");
      expect(occurrences(await page.getByTestId("pattern-panel").innerText(), DIRECTION_LOST[lang])).toBe(1);
      await page.getByTestId("pattern-direction2-repick").click();
      await clickWorld(page, [-5, 0, 10], "edge");
      // Both chosen again: the usual line is back and OK is on.
      await expect(d2).toHaveAttribute("data-chosen", "true");
      await expect(d2).not.toHaveAttribute("data-lost", "true");
      await expect(hint).not.toHaveAttribute("data-source", "lost");
      await expect(hint).not.toHaveAttribute("data-invalid", "true");
      await expect(page.getByTestId("pattern-ok")).toBeEnabled({ timeout: 30_000 });
      expect(await dialogLayout(page, "pattern-panel", /^pattern-direction/)).toEqual(layout);
    });
  }
});

/** A plate of 60 x 40 x 10 mm and a sketch on its top face with a circle (8 mm at 30, 20) and a line (5, 35) to (55, 35). */
async function plateWithSketch(page: Page): Promise<{ body: string; feature: string; sketch: string; circle: string; line: string }> {
  const b = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, b.body);
  await must(page, "sketch.create", { face: { body: b.body, face: `${b.feature}:top` } });
  const circle = await must(page, "sketch.circle.add", { center: { x: 30, y: 20 }, diameter: "8 mm" });
  const line = await must(page, "sketch.line.add", { start: { x: 5, y: 35 }, end: { x: 55, y: 35 } });
  const sketch = await must(page, "sketch.finish", {});
  return { ...b, sketch: sketch.sketch as string, circle: (circle.added as { circles: string[] }).circles[0]!, line: (line.added as { lines: string[] }).lines[0]! };
}

test.describe("the texts of reference fields show names, never ids", () => {
  const expected: Record<Lang, { hole: RegExp; pipe: RegExp; rib: RegExp }> = {
    en: { hole: /^Centre of Circle \d+ · Sketch\d+$/, pipe: /^\d+ · Sketch\d+ · Line \d+$/, rib: /Sketch\d+ · Line \d+/ },
    de: { hole: /^Mitte von Kreis \d+ · Skizze\d+$/, pipe: /^\d+ · Skizze\d+ · Linie \d+$/, rib: /Skizze\d+ · Linie \d+/ },
  };
  for (const lang of ["en", "de"] as const) {
    test(`hole on a sketch circle, pipe on a sketch line, rib on a sketch line (${lang})`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, lang);
      const p = await plateWithSketch(page);
      const hole = await must(page, "hole.create", { points: [{ sketch: p.sketch, curve: p.circle }], body: p.body, diameter: "5 mm" });
      const pipe = await must(page, "pipe.create", { path: [{ kind: "sketchCurve", sketch: p.sketch, curve: p.line }], sectionSize: "4 mm" });
      const rib = await must(page, "rib.create", { sketch: p.sketch, curves: [p.line], thickness: "2 mm", direction: "normal", depth: "5 mm" });
      for (const [type, step, field, words] of [
        ["hole", hole.feature, "hole-points", expected[lang].hole],
        ["pipe", pipe.feature, "pipe-path", expected[lang].pipe],
        ["rib", rib.feature, "rib-curves", expected[lang].rib],
      ] as const) {
        await page.getByTestId(`timeline-step-${step as string}`).dblclick();
        await expect(page.getByTestId(`${type}-dialog`)).toBeVisible({ timeout: 30_000 });
        const text = ((await page.getByTestId(field).textContent()) ?? "").trim();
        expect(text, `${type}: ${text}`).toMatch(words);
        expect(text, `${type}: no id in "${text}"`).not.toMatch(ID_IN_TEXT);
        await page.getByTestId(`${type}-cancel`).click();
        await expect(page.getByTestId(`${type}-dialog`)).toHaveCount(0);
      }
    });
  }
});

test.describe("a mirror or a pattern of a body whose step failed says so at its objects", () => {
  for (const lang of ["en", "de"] as const) {
    test(`the extrusion fails through its parameter; mirror and pattern keep their plane and direction as they are (${lang})`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, lang);
      const parameter = await must(page, "parameter.add", { name: "Tiefe", value: "2 mm" });
      await must(page, "sketch.create", { plane: "xy" });
      const circle = await must(page, "sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "10 mm" });
      const sketch = await must(page, "sketch.finish", {});
      // A taper of 30 degrees closes a disc of 10 mm after about 8.7 mm: 2 mm is fine, 20 mm is not.
      const made = await must(page, "extrude.create", { sketch: sketch.sketch, region: (circle.added as { circles: string[] }).circles[0], distance: "Tiefe", taper: "30 deg" });
      await bodyShown(page, made.body as string);
      const mirror = await must(page, "mirror.create", { source: "bodies", objects: [made.body], plane: { kind: "originPlane", plane: "yz" } });
      const pattern = await must(page, "pattern.create", { source: "bodies", objects: [made.body], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: 3, spacing1: "20 mm" });
      const set = await run(page, "parameter.set", { id: (parameter as { parameter: { id: string } }).parameter.id, value: "20 mm" });
      expect(set.ok, JSON.stringify(set)).toBe(true);
      await expect(page.locator(`[data-testid="timeline-step-${made.feature as string}"][data-state="error"]`)).toHaveCount(1, { timeout: 30_000 });

      await page.getByTestId(`timeline-step-${mirror.feature as string}`).dblclick();
      await expect(page.getByTestId("mirror-dialog")).toBeVisible();
      const mirrorHint = page.getByTestId("mirror-hint");
      await expect(mirrorHint).toHaveText(OBJECTS_LOST[lang], { timeout: 30_000 });
      await expect(mirrorHint).toHaveAttribute("data-source", "lost");
      await expect(page.getByTestId("mirror-objects")).toHaveAttribute("data-lost", "true");
      await expect(page.getByTestId("mirror-objects")).toContainText(REFERENCE_LOST[lang]);
      // The plane is fine: not marked, not said, and named as in the browser tree.
      await expect(page.getByTestId("mirror-plane")).not.toHaveAttribute("data-lost", "true");
      await expect(page.getByTestId("mirror-plane")).toContainText(ORIGIN_PLANE_YZ[lang]);
      expect(await page.getByTestId("mirror-panel").innerText()).not.toContain(PLANE_LOST[lang]);
      expect(occurrences(await page.getByTestId("mirror-panel").innerText(), OBJECTS_LOST[lang])).toBe(1);
      await page.getByTestId("mirror-cancel").click();
      await expect(page.getByTestId("mirror-dialog")).toHaveCount(0);

      await page.getByTestId(`timeline-step-${pattern.feature as string}`).dblclick();
      await expect(page.getByTestId("pattern-dialog")).toBeVisible();
      await expect(page.getByTestId("pattern-hint")).toHaveText(OBJECTS_LOST[lang], { timeout: 30_000 });
      await expect(page.getByTestId("pattern-objects")).toHaveAttribute("data-lost", "true");
      await expect(page.getByTestId("pattern-direction1")).not.toHaveAttribute("data-lost", "true");
      expect(await page.getByTestId("pattern-panel").innerText()).not.toContain(DIRECTION_LOST[lang]);
    });
  }
});

/** A plate with a sketch on it (the document of the reference-name tests), so rib, emboss and pipe can be opened from the menu. */
async function openTool(page: Page, tool: string): Promise<void> {
  // Revolve and hole have a button of their own in the toolbar; the other functions are in the menu of the group "Create".
  if (tool === "revolve" || tool === "hole") await page.getByTestId(`tool-${tool}`).click();
  else await openFromMenu(page, "create", tool);
  await expect(page.getByTestId(`${tool}-dialog`)).toBeVisible({ timeout: 30_000 });
}

const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe("the hint card keeps clear of the dialog", () => {
  const tools = ["box", "pipe", "rib", "emboss"] as const;
  for (const lang of ["en", "de"] as const) {
    for (const tool of tools) {
      test(`${tool}: at 960, 1280 and 1440 px wide the card neither touches the dialog nor the controls of the view (${lang})`, async ({ app }) => {
        test.setTimeout(120_000);
        const page = await openMain(app, lang);
        if (tool !== "box") await plateWithSketch(page);
        await openTool(page, tool);
        const card = page.getByTestId(`${tool}-pick-hint`);
        await expect(card).toBeVisible();
        for (const width of [NARROWEST_WIDTH, 1280, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await settleMotion(page);
          const cardBox = (await card.boundingBox())!;
          const dialogBox = (await page.getByTestId(`${tool}-dialog`).boundingBox())!;
          const panelBox = (await page.getByTestId(`${tool}-panel`).boundingBox())!;
          expect(overlap(cardBox, dialogBox), `${width} px: card ${JSON.stringify(cardBox)} against the dialog ${JSON.stringify(dialogBox)}`).toBe(false);
          expect(overlap(cardBox, panelBox), `${width} px: card against the panel of the dialog`).toBe(false);
          // The card stays inside the window and does not cover the navigator and the home button.
          expect(cardBox.x + cardBox.width, `${width} px: the card's right edge`).toBeLessThanOrEqual(width + 0.5);
          expect(cardBox.x).toBeGreaterThanOrEqual(0);
          for (const controls of await page.locator('[data-testid^="view-controls-"]').all()) {
            const c = await controls.boundingBox();
            if (c) expect(overlap(cardBox, c), `${width} px: card against the controls`).toBe(false);
          }
          await expect(card.locator("xpath=..")).toHaveAttribute("data-hint-place", /beside|below/);
        }
      });
    }
  }
});

/** The scroll area of a dialog: its content height, the height it shows and the scroll thumbs drawn. */
const scrollFacts = (dialog: Locator) =>
  dialog.evaluate((root) => {
    const viewport = [...root.querySelectorAll<HTMLElement>("*")].find((el) => getComputedStyle(el).overflowY === "auto");
    return { content: viewport?.scrollHeight ?? 0, visible: viewport?.clientHeight ?? 0, thumbs: root.querySelectorAll("[data-scroll-thumb]").length };
  });

test.describe("the scroll area of a dialog holds its content, and a tooltip of a pick field is fully shown", () => {
  const dialogs = [
    { tool: "emboss", field: "emboss-profiles" },
    { tool: "rib", field: "rib-curves" },
    { tool: "revolve", field: "revolve-profiles" },
  ] as const;
  for (const lang of ["en", "de"] as const) {
    for (const d of dialogs) {
      test(`${d.tool}: no scrollbar at 1440 x 900 where the content fits, the tooltip of its first field stays inside the window and moves nothing (${lang})`, async ({ app }) => {
        test.setTimeout(120_000);
        const page = await openMain(app, lang);
        await plateWithSketch(page);
        await openTool(page, d.tool);
        const dialog = page.getByTestId(`${d.tool}-dialog`);
        await page.setViewportSize({ width: 1440, height: 900 });
        await settleMotion(page);
        await expect.poll(async () => (await scrollFacts(dialog)).thumbs).toBe(0);
        const facts = await scrollFacts(dialog);
        expect(facts.content, `${d.tool}: content against the visible area`).toBe(facts.visible);

        const before = await dialogLayout(page, `${d.tool}-panel`, /^$/);
        const tip: TipRect = await tipOf(page.getByTestId(d.field));
        expect(tip.text.length, "the field has a tooltip text").toBeGreaterThan(0);
        // Fully inside the window, and next to the field: just below it or, when there is no room, just above it.
        expect(tip.tip.x).toBeGreaterThanOrEqual(0);
        expect(tip.tip.y).toBeGreaterThanOrEqual(0);
        expect(tip.tip.x + tip.tip.width).toBeLessThanOrEqual(tip.window.width + 0.5);
        expect(tip.tip.y + tip.tip.height).toBeLessThanOrEqual(tip.window.height + 0.5);
        const below = tip.tip.y - (tip.host.y + tip.host.height);
        const above = tip.host.y - (tip.tip.y + tip.tip.height);
        expect(Math.min(Math.abs(below), Math.abs(above)), `the tooltip lies at the field (below ${below}, above ${above})`).toBeLessThanOrEqual(12);
        // Showing it does not grow the scroll area (the old tooltip made the area scroll) and moves nothing.
        expect(await scrollFacts(dialog)).toEqual(facts);
        expect(await dialogLayout(page, `${d.tool}-panel`, /^$/)).toEqual(before);
      });
    }
  }
});

test.describe("the tooltips of the segmented choices outside the dialogs", () => {
  const hint: Words = { en: "Only with the ground shadow switched on", de: "Nur mit eingeschaltetem Bodenschatten" };
  for (const lang of ["en", "de"] as const) {
    test(`a choice of the graphics settings that is not available says why, fully inside the window, and nothing moves (${lang})`, async ({ app }) => {
      test.setTimeout(120_000);
      const page = await openMain(app, lang);
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-tab-graphics").click();
      const toggle = page.getByTestId("graphics-individual-toggle");
      if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
      await expect(page.getByTestId("graphics-individual")).toBeVisible();
      const groundShadow = page.getByTestId("graphics-groundShadow");
      if ((await groundShadow.getAttribute("aria-checked")) === "true") await groundShadow.click();
      await expect(groundShadow).toHaveAttribute("aria-checked", "false");
      const choice = page.getByTestId("graphics-shadowMapSize-1024");
      await expect(choice).toBeVisible();
      // The page of the fixed-size settings dialog scrolls inside; bring the choice into view first, so that hovering it
      // (which scrolls an unseen target into view) is not mistaken for the layout moving.
      await choice.scrollIntoViewIfNeeded();
      await settleMotion(page);
      const before = await page.getByTestId("settings-dialog").evaluate((root) =>
        [...root.querySelectorAll("[data-testid]")].map((el) => {
          const r = el.getBoundingClientRect();
          return [el.getAttribute("data-testid"), Math.round(r.x * 100) / 100, Math.round(r.y * 100) / 100, Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100];
        }),
      );
      const tip = await tipOf(choice);
      expect(tip.text).toBe(hint[lang]);
      expect(tip.tip.x).toBeGreaterThanOrEqual(0);
      expect(tip.tip.y).toBeGreaterThanOrEqual(0);
      expect(tip.tip.x + tip.tip.width).toBeLessThanOrEqual(tip.window.width + 0.5);
      expect(tip.tip.y + tip.tip.height).toBeLessThanOrEqual(tip.window.height + 0.5);
      // The text is not cut: a line of it is as wide as the box allows, and the box grows in height instead.
      expect(tip.tip.width).toBeGreaterThan(60);
      const below = tip.tip.y - (tip.host.y + tip.host.height);
      const above = tip.host.y - (tip.tip.y + tip.tip.height);
      expect(Math.min(Math.abs(below), Math.abs(above)), `the tooltip lies at the choice (below ${below}, above ${above})`).toBeLessThanOrEqual(12);
      const after = await page.getByTestId("settings-dialog").evaluate((root) =>
        [...root.querySelectorAll("[data-testid]")].map((el) => {
          const r = el.getBoundingClientRect();
          return [el.getAttribute("data-testid"), Math.round(r.x * 100) / 100, Math.round(r.y * 100) / 100, Math.round(r.width * 100) / 100, Math.round(r.height * 100) / 100];
        }),
      );
      expect(after).toEqual(before);
    });
  }
});
