// The review fixes, as user journeys in the Electron program with the real engine:
// copies keep name, eye and transparency when a place is left out or the grid grows, the model row of the parameter dialog changes a pattern's
// count, a count bound to a parameter says in the parameter dialog, while typing, why a value does not fit, a pattern with no copy left says
// so in the dialog's language, a formula error typed into a number field moves nothing below it in any dialog, the error notice (headline and
// code folded, the reason first behind the arrow, the whole text copyable, a time of its own per failure), the symbol of the pattern in the
// timeline follows the layout, mirror images keep their names when an object is taken away, a second click on a sketch area takes it out
// again, a pattern of a pattern beyond 1000 bodies is refused with its reason and the program stays responsive.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { box, clickWorld, frameRow, mm, must, openFromMenu, openMain, run, shown, snapshot, step, type V3 } from "../support/block4.ts";
import { cameraSettled, clientNow, clickAt } from "../support/faces.ts";
import { settleMotion } from "../support/layout.ts";
import { buildPartA, drawBoss, openSketchOnTop } from "../support/manual-parts.ts";

const AXIS_X = { kind: "originAxis", axis: "x" } as const;
const AXIS_Y = { kind: "originAxis", axis: "y" } as const;
const PLANE_YZ = { kind: "originPlane", plane: "yz" } as const;

/** The top face of the copy at place `i` of a row of 10 mm boxes 15 mm apart. */
const topOf = (i: number, y = 0): V3 => [i * 15 + 3, y - 3, 10];

interface Doc {
  components: { bodies: { id: string; name: string; visible: boolean; transparency?: number; createdBy: string }[] }[];
  timeline: Record<string, unknown>[];
  parameters: { id: string; name: string }[];
}
const doc = (page: Page) => snapshot(page) as unknown as Promise<Doc>;
const bodiesOf = async (page: Page, feature: string) => (await doc(page)).components.flatMap((c) => c.bodies).filter((b) => b.createdBy === feature);

/** The x centre of a committed body in the shown model. */
const centreOf = async (page: Page, id: string) => {
  const b = (await shown(page)).find((m) => m.id === id && !m.preview);
  return b ? [(b.bbox.min.x! + b.bbox.max.x!) / 2, (b.bbox.min.y! + b.bbox.max.y!) / 2] : null;
};

/**
 * Hides a body. The browser tree has no eye for bodies yet, so the flag a later eye would set is set through the document, as
 * opening a file that has it would.
 */
async function hide(page: Page, id: string): Promise<void> {
  await page.evaluate((body) => {
    type Doc = { components: { bodies: { id: string; visible: boolean }[] }[] };
    const store = (window as unknown as { __halfcube: { model: { document: { commit(f: (d: Doc) => Doc): unknown } } } }).__halfcube.model.document;
    store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.id === body ? { ...b, visible: false } : b)) })) }));
  }, id);
  await expect.poll(async () => (await doc(page)).components.flatMap((c) => c.bodies).find((b) => b.id === id)?.visible).toBe(false);
}

test.describe("the copies keep what the user gave them", () => {
  test("a place left out does not move name, eye and transparency of the copies behind it", async ({ app }) => {
    const page = await openMain(app, "en");
    const { body } = await box(page);
    const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 4, spacing1: mm(15) });
    const [b1, b2, b3] = made.bodies as string[];
    await must(page, "body.rename", { body: b3, name: "Third copy" });
    await must(page, "body.setTransparency", { value: 25, bodies: [b3] });
    await hide(page, b3!);
    await frameRow(page, [-6, 0, 0], [51, 0, 0]);
    await page.getByTestId(`timeline-step-${made.feature as string}`).dblclick();
    await expect(page.getByTestId("pattern-dialog")).toBeVisible();
    await clickWorld(page, topOf(2), "face");
    await expect(page.getByTestId("pattern-skipped")).toContainText("1 left out");
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    const mine = await bodiesOf(page, made.feature as string);
    expect(mine.map((b) => b.id)).toEqual([b1, b3]);
    expect(mine.find((b) => b.id === b3)).toMatchObject({ name: "Third copy", visible: false, transparency: 25 });
    expect(mine.find((b) => b.id === b1)).toMatchObject({ visible: true });
    expect(mine.find((b) => b.id === b2)).toBeUndefined();
    // The body that was made for place 3 still stands at place 3 (45 mm), the first at place 1 (15 mm).
    await expect.poll(() => centreOf(page, b1!)).toEqual([15, 0]);
  });

  test("a larger count in a grid of 3 x 2 keeps the copies where they stand", async ({ app }) => {
    const page = await openMain(app, "en");
    const { body } = await box(page);
    const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, direction2: AXIS_Y, count1: 3, count2: 2, spacing1: mm(15), spacing2: mm(15) });
    const bodies = made.bodies as string[];
    // First direction fastest: (1,0) (2,0) (0,1) (1,1) (2,1).
    expect(bodies).toHaveLength(5);
    const keep = bodies[3]!;
    await expect.poll(() => centreOf(page, keep)).toEqual([15, 15]);
    await must(page, "body.rename", { body: keep, name: "Kept" });
    await must(page, "body.setTransparency", { value: 50, bodies: [keep] });
    await hide(page, keep);
    await must(page, "pattern.edit", { feature: made.feature, count1: 4 });
    const mine = await bodiesOf(page, made.feature as string);
    expect(mine).toHaveLength(7);
    expect(mine.find((b) => b.id === keep)).toMatchObject({ name: "Kept", visible: false, transparency: 50 });
    await expect.poll(() => centreOf(page, keep)).toEqual([15, 15]);
    // The other bodies that were there keep their places as well.
    await expect.poll(() => centreOf(page, bodies[2]!)).toEqual([0, 15]);
    await expect.poll(() => centreOf(page, bodies[4]!)).toEqual([30, 15]);
  });
});

test.describe("the parameter dialog and a pattern's count", () => {
  test("the model row changes the count of a pattern that makes new bodies, and the bodies follow", async ({ app }) => {
    const page = await openMain(app, "en");
    const { body } = await box(page);
    const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 3, spacing1: mm(15) });
    const feature = made.feature as string;
    // A count typed in the dialog keeps its text, so the parameter dialog lists it among the values of the model.
    await frameRow(page, [-6, 0, 0], [51, 0, 0]);
    await page.getByTestId(`timeline-step-${feature}`).dblclick();
    await page.getByTestId("pattern-count1").fill("2 + 2");
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    expect(await run(page, "parameters.open", {})).toMatchObject({ ok: true });
    await expect(page.getByTestId("parameters-dialog")).toBeVisible();
    await page.getByTestId("param-filter-model").click();
    await expect.poll(async () => (await bodiesOf(page, feature)).length).toBe(3);
    const cell = page.getByTestId(`param-expression-model:field:${feature}/count1`);
    await expect(cell).toBeVisible();
    await cell.click();
    await cell.fill("");
    await cell.pressSequentially("5");
    await expect(cell).toHaveAttribute("aria-invalid", "false");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await bodiesOf(page, feature)).length).toBe(4);
    expect((await step(page, feature))?.count1).toMatchObject({ value: 5 });
    await expect(page.getByTestId("param-message")).not.toHaveAttribute("data-kind", "error");
    await cell.click();
    await cell.fill("");
    await cell.pressSequentially("2");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await bodiesOf(page, feature)).length).toBe(1);
  });

  for (const [lang, comma] of [["de", true], ["en", false]] as const) {
    test(`a parameter behind the count says while typing why 0, 2${comma ? "," : "."}5 or a value without a copy left does not fit, and takes 1 (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      const { body } = await box(page);
      await must(page, "parameter.add", { name: "n", value: "4" });
      const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 4, spacing1: mm(15), skipped: [{ index1: 1 }, { index1: 3 }] });
      const feature = made.feature as string;
      await frameRow(page, [-6, 0, 0], [51, 0, 0]);
      await page.getByTestId(`timeline-step-${feature}`).dblclick();
      await expect(page.getByTestId("pattern-dialog")).toBeVisible();
      await page.getByTestId("pattern-count1").fill("n / 1 mm");
      await page.getByTestId("pattern-ok").click();
      await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
      expect((await step(page, feature))?.count1).toMatchObject({ expression: "n / 1 mm" });
      await run(page, "parameters.open", {});
      const id = (await doc(page)).parameters[0]!.id;
      const field = page.getByTestId(`param-expression-${id}`);
      const message = page.getByTestId("param-message-text");
      await settleMotion(page);
      const before = (await page.getByTestId("parameters-dialog").boundingBox())!;
      const cases: { typed: string; says: RegExp }[] =
        lang === "de"
          ? [
              { typed: "0", says: /Anzahl.*Muster1.*Die Formel ergibt 0\. Hier ist mindestens 1 nötig\./s },
              { typed: comma ? "2,5" : "2.5", says: /Anzahl.*Muster1.*Eine Anzahl muss eine ganze Zahl sein, die Formel ergibt 2,5\./s },
              { typed: "2", says: /^Mit diesem Wert bliebe von „Muster1“ keine Kopie übrig/ },
            ]
          : [
              { typed: "0", says: /Count.*Pattern1.*The formula gives 0\. At least 1 is needed here\./s },
              { typed: "2.5", says: /Count.*Pattern1.*A count must be a whole number, the formula gives 2\.5\./s },
              { typed: "2", says: /^With this value no copy of “Pattern1” would be left/ },
            ];
      for (const c of cases) {
        await field.click();
        await field.fill("");
        // The message is there while the value is being typed, before any blur or click.
        await field.pressSequentially(c.typed);
        await expect(field).toHaveAttribute("aria-invalid", "true");
        await expect(message).toHaveText(c.says);
        await expect(message).not.toContainText(/internal/i);
        await expect(message).not.toContainText(/document\./);
        await page.keyboard.press("Escape");
        await expect(field).toHaveAttribute("aria-invalid", "false");
      }
      // One place is an ordinary result of a rule: the pattern then copies nothing.
      await field.click();
      await field.fill("1");
      await expect(field).toHaveAttribute("aria-invalid", "false");
      await page.keyboard.press("Escape");
      // Nothing moved in the dialog while the messages came and went, and the stored value did not change.
      expect(await page.getByTestId("parameters-dialog").boundingBox()).toEqual(before);
      expect((await doc(page)).parameters[0]).toMatchObject({ id });
    });
  }
});

test.describe("no copy left", () => {
  for (const lang of ["de", "en"] as const) {
    test(`a count that leaves no copy says so in the dialog's language and keeps OK off (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      const { body } = await box(page);
      const made = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 4, spacing1: mm(15), skipped: [{ index1: 1 }, { index1: 2 }] });
      await frameRow(page, [-6, 0, 0], [51, 0, 0]);
      await page.getByTestId(`timeline-step-${made.feature as string}`).dblclick();
      await expect(page.getByTestId("pattern-dialog")).toBeVisible();
      const hint = page.getByTestId("pattern-hint");
      await expect(hint).toContainText(lang === "de" ? "1 Kopie" : "1 copy");
      const before = await page.getByTestId("pattern-dialog").boundingBox();
      await page.getByTestId("pattern-count1").fill("");
      await page.getByTestId("pattern-count1").pressSequentially("3");
      const words = lang === "de" ? /Mit dieser Anzahl bleibt keine Kopie übrig/ : /With this count no copy is left/;
      await expect(hint).toHaveText(words);
      await expect(hint).toHaveAttribute("data-invalid", "true");
      await expect(page.getByTestId("pattern-ok")).toBeDisabled();
      // The sentences of the document check are English and name paths of the document: they never stand in the dialog.
      await expect(hint).not.toContainText(/document\./);
      expect(await page.getByTestId("pattern-dialog").boundingBox()).toEqual(before);
      // A count that leaves a copy brings the normal line back.
      await page.getByTestId("pattern-count1").fill("");
      await page.getByTestId("pattern-count1").pressSequentially("4");
      await expect(hint).not.toHaveAttribute("data-invalid", "true");
      await expect(page.getByTestId("pattern-ok")).toBeEnabled();
    });
  }
});

/** Every box of the dialog that has a test id, by test id: what the "nothing moves" checks compare. */
async function layoutOf(page: Page, panel: string): Promise<Record<string, { x: number; y: number; width: number; height: number }>> {
  return page.getByTestId(panel).evaluate((root) => {
    const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
    for (const el of root.querySelectorAll("[data-testid]")) {
      const id = el.getAttribute("data-testid")!;
      if (id.endsWith("-failure")) continue;
      const r = el.getBoundingClientRect();
      out[id] = { x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, width: Math.round(r.width * 100) / 100, height: Math.round(r.height * 100) / 100 };
    }
    return out;
  });
}

test.describe("a formula error moves nothing", () => {
  // The dialogs that show their number fields when they open, and the field to type into.
  const dialogs: { tool: string; panel: string; field: string }[] = [
    { tool: "box", panel: "box-panel", field: "box-width" },
    { tool: "cylinder", panel: "cylinder-panel", field: "cylinder-diameter" },
    { tool: "sphere", panel: "sphere-panel", field: "sphere-diameter" },
    { tool: "torus", panel: "torus-panel", field: "torus-majorDiameter" },
    { tool: "coil", panel: "coil-panel", field: "coil-diameter" },
    { tool: "pipe", panel: "pipe-panel", field: "pipe-sectionSize" },
    { tool: "pattern", panel: "pattern-panel", field: "pattern-count1" },
    { tool: "rib", panel: "rib-panel", field: "rib-thickness" },
    { tool: "web", panel: "web-panel", field: "web-thickness" },
    { tool: "thicken", panel: "thicken-panel", field: "thicken-thickness" },
  ];
  for (const lang of ["en", "de"] as const) {
    for (const d of dialogs) {
      test(`${d.tool}: "5 mm +" typed into the number field (${lang})`, async ({ app }) => {
        const page = await openMain(app, lang);
        await box(page);
        await openFromMenu(page, "create", d.tool);
        await expect(page.getByTestId(d.panel)).toBeVisible();
        const field = page.getByTestId(d.field);
        await field.click();
        const before = await layoutOf(page, d.panel);
        await field.fill("");
        await field.pressSequentially(d.tool === "pattern" ? "3 +" : "5 mm +");
        // The message shows before any blur or click, and nothing below the field moved.
        await expect(field).toHaveAttribute("aria-invalid", "true");
        const hint = page.getByTestId(`${d.tool}-hint`);
        await expect(hint).toHaveAttribute("data-invalid", "true");
        const after = await layoutOf(page, d.panel);
        expect(after).toEqual(before);
      });
    }
  }
});

test.describe("the error notice of a function dialog", () => {
  for (const lang of ["de", "en"] as const) {
    test(`headline and code folded, the reason first behind the arrow, the whole text copied, a time of its own per failure (${lang})`, { tag: "@clipboard" }, async ({ app }) => {
      const page = await openMain(app, lang);
      await box(page);
      await box(page, { x: 200 });
      await frameRow(page, [-6, 0, 0], [36, 0, 0]);
      await openFromMenu(page, "create", "pattern");
      await clickWorld(page, [3, -3, 10], "face");
      // Two directions that run the same way: X axis and the front edge of the box.
      await clickWorld(page, [9, 0, 0], "construction");
      await clickWorld(page, [0, -5, 10], "edge");
      const notice = page.getByTestId("pattern-failure");
      await expect(notice).toBeVisible();
      await expect(notice).toHaveAttribute("data-code", "HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL");
      const w = lang === "de" ? { show: "Details anzeigen", hide: "Details ausblenden", title: "Vorschau nicht möglich", reason: "Die beiden Richtungen des Musters sind parallel.", lead: "Mit diesen Werten gibt es kein Muster." } : { show: "Show details", hide: "Hide details", title: "No preview possible", reason: "The two directions of the pattern are parallel.", lead: "These values give no pattern." };
      // Folded: the headline and the code are there, the reason is not.
      await expect(notice).toContainText(w.title);
      await expect(notice).toContainText("(HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL)");
      await expect(notice).not.toContainText(w.reason);
      const dialogBefore = await page.getByTestId("pattern-dialog").boundingBox();
      const toggle = notice.locator("button[aria-expanded]");
      await expect(toggle).toHaveAccessibleName(w.show);
      await toggle.click();
      await expect(toggle).toHaveAccessibleName(w.hide);
      // The reason is the first paragraph, the lead the second.
      const paragraphs = notice.locator("p");
      await expect(paragraphs.first()).toContainText(w.reason);
      await expect(paragraphs.nth(1)).toContainText(w.lead);
      // Opening the details moves nothing of the dialog.
      expect(await page.getByTestId("pattern-dialog").boundingBox()).toEqual(dialogBefore);
      await toggle.click();
      await expect(notice).not.toContainText(w.reason);
      expect(await page.getByTestId("pattern-dialog").boundingBox()).toEqual(dialogBefore);
      // Copy, folded: the whole text is on the clipboard.
      const copy = notice.locator("button[data-copy-state]");
      await copy.click();
      await expect.poll(() => app.readClipboard()).toContain(w.reason);
      const first = await app.readClipboard();
      for (const part of [w.title, "HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL", w.reason, w.lead]) expect(first).toContain(part);
      // The engine's own (English) sentence is in the copied text only.
      expect(first).toMatch(/direction/i);
      const time = (text: string) => /(\d{2}[.:]\d{2}[.:]\d{4}|\d{4}-\d{2}-\d{2})[ ,T]+\d{2}:\d{2}:\d{2}/.exec(text)?.[0] ?? "";
      const firstTime = time(first);
      expect(firstTime).not.toBe("");
      // A second failure on the same notice: other cause (a join with a body that no copy touches), a time of its own.
      await page.waitForTimeout(1_200);
      await page.getByTestId("pattern-direction2-clear").click();
      await expect(notice).toHaveCount(0);
      await page.getByTestId("pattern-join").click();
      await page.getByTestId(`pattern-target-b4`).click();
      await expect(notice).toBeVisible({ timeout: 20_000 });
      const code = await notice.getAttribute("data-code");
      expect(code).not.toBe("HC-PATTERN-PATTERN_DIRECTIONS_PARALLEL");
      await notice.locator("button[data-copy-state]").click();
      await expect.poll(async () => (await app.readClipboard()) !== first).toBe(true);
      const second = await app.readClipboard();
      expect(second).toContain(code!);
      expect(time(second)).not.toBe(firstTime);
      expect(time(second) > firstTime || time(second).slice(-8) > firstTime.slice(-8)).toBe(true);
    });
  }

  test("an engine failure keeps its text in one piece: no reason of its own, the engine text first", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await frameRow(page, [-6, 0, 0], [36, 0, 0]);
    await openFromMenu(page, "create", "pattern");
    await clickWorld(page, [3, -3, 10], "face");
    await clickWorld(page, [9, 0, 0], "construction");
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(2);
    expect(await app.crashEngine()).toBe(true);
    await page.getByTestId("pattern-count1").fill("4");
    // The notice of an engine failure stays only until the engine is back: unfold it the moment it shows (a click from inside the page, as the
    // veil of the restart covers the dialog for a moment) and read its first paragraph.
    const first = await page.evaluate(
      () =>
        new Promise<string>((resolve, reject) => {
          const started = Date.now();
          const look = () => {
            const notice = document.querySelector('[data-testid="pattern-failure"][data-code="HC-PATTERN-ENGINE"]');
            const toggle = notice?.querySelector<HTMLButtonElement>("button[aria-expanded]");
            if (!notice || !toggle) {
              if (Date.now() - started > 30_000) reject(new Error("no engine failure notice"));
              else requestAnimationFrame(look);
              return;
            }
            toggle.click();
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(notice.querySelector("p")?.textContent ?? "")));
          };
          look();
        }),
    );
    // The first paragraph is the engine text, not a reason sentence cut out of it.
    expect(first).toContain("The engine crashed or did not answer");
    const notice = page.getByTestId("pattern-failure");
    // It comes back by itself: the preview is there again and the notice is gone.
    await expect(notice).toHaveCount(0, { timeout: 60_000 });
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length, { timeout: 30_000 }).toBe(3);
  });
});

/** The drawing of a symbol: the outlines of its parts (the order of the attributes in the markup is not part of it). */
const shapeOf = (svg: Element): string => [...svg.querySelectorAll("path")].map((p) => p.getAttribute("d")).join("|");

test.describe("the symbol of the pattern in the timeline", () => {
  test("the draft shows the symbol of the layout that is chosen, and the finished step the same", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await openFromMenu(page, "create", "pattern");
    const draft = page.locator("[data-testid^='timeline-step-'][data-draft]");
    await expect(draft).toHaveCount(1);
    const symbol = () => draft.locator("svg").first().evaluate(shapeOf);
    await page.getByTestId("pattern-layout-rectangular").click();
    const rows = await symbol();
    await page.getByTestId("pattern-layout-circular").click();
    await expect.poll(symbol).not.toBe(rows);
    const circular = await symbol();
    await page.getByTestId("pattern-layout-path").click();
    await expect.poll(symbol).not.toBe(circular);
    const path = await symbol();
    expect(new Set([rows, circular, path]).size).toBe(3);
    await page.getByTestId("pattern-layout-rectangular").click();
    await expect.poll(symbol).toBe(rows);
    // The finished step of a circular pattern carries the circular symbol.
    await frameRow(page, [-6, -6, 0], [20, 6, 0]);
    await page.getByTestId("pattern-layout-circular").click();
    await clickWorld(page, [3, -3, 10], "face");
    await clickWorld(page, [0, 0, 14], "construction");
    await expect(page.getByTestId("pattern-ok")).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId("pattern-ok").click();
    await expect(page.getByTestId("pattern-dialog")).toHaveCount(0, { timeout: 30_000 });
    const feature = ((await doc(page)).timeline.find((f) => f.type === "pattern") as { id: string }).id;
    expect(await page.getByTestId(`timeline-step-${feature}`).locator("svg").first().evaluate(shapeOf)).toBe(circular);
  });
});

test.describe("mirror images keep their names", () => {
  test("taking the middle object away leaves the other images with name, eye and transparency", async ({ app }) => {
    const page = await openMain(app, "en");
    const a = await box(page, { x: 20 });
    const b = await box(page, { x: 40 });
    const c = await box(page, { x: 60 });
    const made = await must(page, "mirror.create", { objects: [a.body, b.body, c.body], plane: PLANE_YZ });
    const feature = made.feature as string;
    const images = made.bodies as string[];
    expect(images).toHaveLength(3);
    await must(page, "body.rename", { body: images[0]!, name: "Image A" });
    await must(page, "body.rename", { body: images[2]!, name: "Image C" });
    await must(page, "body.setTransparency", { value: 25, bodies: [images[0]!] });
    await hide(page, images[2]!);
    await frameRow(page, [-6, 0, 0], [66, 0, 0]);
    await page.getByTestId(`timeline-step-${feature}`).dblclick();
    await expect(page.getByTestId("mirror-dialog")).toBeVisible();
    // The middle original is clicked off.
    await clickWorld(page, [43, -3, 10], "face");
    await expect(page.getByTestId("mirror-ok")).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId("mirror-ok").click();
    await expect(page.getByTestId("mirror-dialog")).toHaveCount(0, { timeout: 30_000 });
    const mine = await bodiesOf(page, feature);
    expect(mine.map((m) => m.id)).toEqual([images[0], images[2]]);
    expect(mine.find((m) => m.id === images[0])).toMatchObject({ name: "Image A", visible: true, transparency: 25 });
    expect(mine.find((m) => m.id === images[2])).toMatchObject({ name: "Image C", visible: false });
    await expect.poll(() => centreOf(page, images[0]!)).toEqual([-20, 0]);
  });
});

test.describe("a second click takes a sketch area out again", () => {
  for (const tool of ["revolve", "emboss", "sweep"] as const) {
    test(`${tool}: the same area clicked twice is chosen once and then not at all`, async ({ app }) => {
      const page = await openMain(app, "en");
      await buildPartA(page);
      await openSketchOnTop(page);
      await drawBoss(page, 24);
      await page.getByTestId("finish-sketch").click();
      await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
      await cameraSettled(page);
      if (tool === "revolve") await page.getByTestId("tool-revolve").click();
      else await openFromMenu(page, "create", tool);
      await expect(page.getByTestId(`${tool}-dialog`)).toBeVisible();
      const field = page.getByTestId(`${tool}-profiles`);
      const empty = (await field.innerText()).trim();
      const disc = await clientNow(page, [30, 20, 10]);
      await expect.poll(async () => (await page.evaluate(({ x, y }) => (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: { kind: string } } | null } } }).__halfcube.viewport.pick(x, y)?.ref.kind, disc))).toBe("profile");
      await clickAt(page, disc);
      await expect.poll(async () => (await field.innerText()).trim()).not.toBe(empty);
      const one = (await field.innerText()).trim();
      await clickAt(page, disc);
      await expect.poll(async () => (await field.innerText()).trim()).toBe(empty);
      // And once more: chosen again, still once.
      await clickAt(page, disc);
      await expect.poll(async () => (await field.innerText()).trim()).toBe(one);
    });
  }
});

test.describe("a pattern of a pattern beyond 1000 bodies", () => {
  for (const lang of ["de", "en"] as const) {
    test(`is refused with its reason and the program stays responsive (${lang})`, async ({ app }) => {
      const page = await openMain(app, lang);
      const { body } = await box(page);
      const first = await must(page, "pattern.create", { objects: [body], layout: "rectangular", direction1: AXIS_X, count1: 40, spacing1: mm(15) });
      // As a command: the refusal names the number of bodies and the limit.
      const refused = await run(page, "pattern.create", { source: "steps", objects: [first.feature], layout: "rectangular", direction1: AXIS_Y, count1: 30, spacing1: mm(15) });
      expect(refused.ok).toBe(false);
      expect(JSON.stringify(refused.error)).toMatch(/1131/);
      expect(JSON.stringify(refused.error)).toMatch(/1000/);
      // In the dialog: a count typed that is too large is said in the line at once, with the number and the limit, before the engine is asked
      // (no failure notice, no waiting), and OK stays off; the document does not change.
      const second = await must(page, "pattern.create", { source: "steps", objects: [first.feature], layout: "rectangular", direction1: AXIS_Y, count1: 3, spacing1: mm(15) });
      await frameRow(page, [-6, 0, 0], [51, 0, 0]);
      await page.getByTestId(`timeline-step-${second.feature as string}`).dblclick();
      await expect(page.getByTestId("pattern-dialog")).toBeVisible();
      const timelineBefore = (await snapshot(page)).timeline.length;
      const count = page.getByTestId("pattern-count1");
      await count.fill("30");
      const hint = page.getByTestId("pattern-hint");
      await expect(hint).toHaveAttribute("data-invalid", "true");
      await expect(hint).toContainText("1131");
      await expect(hint).toContainText("1000");
      await expect(hint).toContainText(lang === "de" ? /Körper/ : /bodies/);
      await expect(page.getByTestId("pattern-failure")).toHaveCount(0);
      await expect(page.getByTestId("pattern-ok")).toBeDisabled();
      expect((await snapshot(page)).timeline.length).toBe(timelineBefore);
      // Back to a count that fits: the line is the usual one again and the dialog is as usable as before.
      await count.fill("4");
      await expect(hint).not.toHaveAttribute("data-invalid", "true");
      await expect(page.getByTestId("pattern-ok")).toBeEnabled();
    });
  }
});
