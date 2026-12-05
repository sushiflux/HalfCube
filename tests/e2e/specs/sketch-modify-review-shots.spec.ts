// Screenshots of the modifying tools of the sketch for the design review. NOT part of the standing suite: it runs only when
// HALFCUBE_REVIEW_SHOTS is set to the target folder:
//   HALFCUBE_REVIEW_SHOTS=<folder> npm run test:e2e -- sketch-modify-review-shots
// HALFCUBE_REVIEW_FIGS is a regular expression over the figure names ("01 menu"): only the figures that match run.
// The program is the suite's Electron program (inactive window on the secondary monitor); the pictures are captured through the DevTools protocol
// at 1280 x 800 CSS pixels and device scale 2, theme "Präzision", in German and English, light and dark.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { capture, figureRunner, installSettings, settle, VIEWPORT, type Rect } from "../support/manual-shots.ts";
import { at, clickAt, command, readView, selectIds, sessionState, settled } from "../support/sketch-drive.ts";

const requested = process.env.HALFCUBE_REVIEW_SHOTS;
const outDir = requested ?? "";
const only = process.env.HALFCUBE_REVIEW_FIGS ? new RegExp(process.env.HALFCUBE_REVIEW_FIGS) : null;

type Mode = "light" | "dark";
type Lang = "de" | "en";

async function freshSketch(app: AppUnderTest, cdp: CDPSession, lang: Lang, mode: Mode): Promise<Page> {
  const { page } = app;
  await installSettings(page);
  await app.open(`?screen=main&lang=${lang}&theme=praezision&mode=${mode}&updates-look=windows&e2e-set=${encodeURIComponent("updateCheck:manual")}`);
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await settled(page);
  await page.mouse.move(2, 2);
  await settle(page);
  return page;
}

/** Chooses a tool of the group "Modify" the way the user does: its button or its entry in the group's menu. */
async function pick(page: Page, id: string): Promise<void> {
  // A second click on the running tool would leave it again.
  if ((await sessionState(page)).tool === id) return;
  const button = page.getByTestId(`tool-${id}`);
  if (await button.count()) {
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  } else {
    // The tools that draw a pattern are in the group "Create", the others in "Modify".
    const group = id === "patternRect" || id === "patternCirc" ? "create" : "modify";
    await page.getByTestId(`toolgroup-${group}-menu`).click();
    await page.getByTestId(`toolmenu-${id}`).click();
    await expect(page.getByTestId(`toolgroup-${group}-list`)).toHaveCount(0);
  }
  await expect.poll(async () => (await sessionState(page)).tool).toBe(id);
}

const sleeve = (mode: Mode): string => (mode === "light" ? "hell" : "dunkel");

const whole: Rect = { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height };

async function around(cdp: CDPSession, page: Page, u: number, v: number, w: number, h: number): Promise<Buffer> {
  const centre = await at(page, u, v);
  const palette = (await page.getByTestId("sketch-palette").boundingBox())!;
  let x = centre.x - w / 2;
  if (x + w > palette.x - 4) x = palette.x - 4 - w;
  x = Math.max(0, x);
  return capture(cdp, { x, y: Math.min(Math.max(0, centre.y - h / 2), VIEWPORT.height - h), width: w, height: h });
}

async function hover(page: Page, u: number, v: number): Promise<void> {
  const p = await at(page, u, v);
  await page.mouse.move(p.x, p.y, { steps: 5 });
  await settle(page);
}

test.describe("design review pictures of the modifying tools", () => {
  test.skip(requested === undefined || requested === "", "only when HALFCUBE_REVIEW_SHOTS is set");
  test.setTimeout(1_800_000);

  for (const [lang, mode] of [["de", "light"], ["de", "dark"], ["en", "light"]] as const) {
    test(`pictures (${lang}, ${mode})`, async ({ app }) => {
      const figures = figureRunner();
      const cdp = await app.page.context().newCDPSession(app.page);
      await app.page.emulateMedia({ reducedMotion: "reduce" });
      mkdirSync(outDir, { recursive: true });
      const save = (name: string, body: Buffer) => writeFileSync(join(outDir, `${name}-${lang}-${sleeve(mode)}.png`), body);
      const fresh = () => freshSketch(app, cdp, lang, mode);
      const fig = async (name: string, work: () => Promise<void>) => {
        if (only && !only.test(name)) return;
        await figures.run(name, work);
      };

      // 01: the menu of the group "Modify" with its families, complete (a taller page) and as the window shows it.
      await fig("01 menu", async () => {
        const page = await fresh();
        await page.getByTestId("toolgroup-modify-menu").click();
        await expect(page.getByTestId("toolgroup-modify-list")).toBeVisible();
        await page.mouse.move(2, 2);
        await settle(page);
        save("01a-menue-aendern-im-fenster", await capture(cdp, whole));
        await cdp.send("Emulation.setDeviceMetricsOverride", { width: VIEWPORT.width, height: 1100, deviceScaleFactor: 2, mobile: false });
        await page.keyboard.press("Escape");
        await page.getByTestId("toolgroup-modify-menu").click();
        const list = page.getByTestId("toolgroup-modify-list");
        await expect(list).toBeVisible();
        await page.mouse.move(2, 2);
        await settle(page);
        const box = (await list.boundingBox())!;
        save("01b-menue-aendern-vollstaendig", await capture(cdp, { x: Math.max(0, box.x - 120), y: 0, width: Math.min(VIEWPORT.width - Math.max(0, box.x - 120), box.width + 240), height: Math.min(1100, box.y + box.height + 16) }));
        await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
      });

      // 02: trim: the piece under the pointer, a pattern copy under the pointer (refusal in the hint line only).
      await fig("02 trim", async () => {
        const page = await fresh();
        await command(page, "sketch.line.add", { start: { x: -150, y: 60 }, end: { x: -50, y: 60 } });
        await command(page, "sketch.line.add", { start: { x: -110, y: 20 }, end: { x: -110, y: 100 } });
        await command(page, "sketch.circle.add", { center: { x: -80, y: 60 }, diameter: "40 mm" });
        await pick(page, "trim");
        await hover(page, -135, 60);
        save("02a-stutzen-linienende", await around(cdp, page, -100, 62, 560, 300));
        await hover(page, -80, 80);
        save("02b-stutzen-kreisstueck", await around(cdp, page, -100, 62, 560, 300));
        await hover(page, -110, 40);
        save("02c-stutzen-senkrechte-unten", await around(cdp, page, -100, 62, 560, 300));
      });

      // 03: extend and break.
      await fig("03 extend break", async () => {
        const page = await fresh();
        await command(page, "sketch.line.add", { start: { x: -150, y: 30 }, end: { x: -60, y: 30 } });
        await command(page, "sketch.line.add", { start: { x: -40, y: 10 }, end: { x: -40, y: 90 } });
        await command(page, "sketch.line.add", { start: { x: -150, y: 70 }, end: { x: -100, y: 70 } });
        await pick(page, "extend");
        await hover(page, -64, 30);
        save("03a-dehnen-trefferpunkt", await around(cdp, page, -90, 40, 560, 280));
        await hover(page, -105, 70);
        save("03b-dehnen-ohne-treffer", await around(cdp, page, -90, 40, 560, 280));
        await pick(page, "break");
        await command(page, "sketch.line.add", { start: { x: -150, y: 100 }, end: { x: -20, y: 100 } });
        await hover(page, -100, 30);
        save("03c-unterbrechen-kein-schnitt-fuer-diese-linie", await around(cdp, page, -90, 40, 560, 280));
      });

      // 04: refusals while pointing: a pattern copy, a conic with a formula would be like it (hint line only).
      await fig("04 refusals", async () => {
        const page = await fresh();
        await command(page, "sketch.line.add", { start: { x: -150, y: 40 }, end: { x: -100, y: 46 } });
        const source = (await readView(page)).lines[0]!.id;
        await page.evaluate(async (id) => (window as unknown as { __halfcube: { editor: { addShape(id: string, input: unknown): Promise<unknown> } } }).__halfcube.editor.addShape("pattern", { kind: "rectangular", sources: [id], count1: 3, direction1: { value: 90, unit: "deg" }, spacing1: { value: 20, unit: "mm" } }), source);
        await pick(page, "trim");
        await hover(page, -125, 63);
        await expect(page.getByTestId("sketch-prompt")).toHaveAttribute("data-prompt", "cutRefusedCopy");
        save("04a-stutzen-anordnungskopie", await capture(cdp, whole));
      });

      // 05: fillet: the radius field, a radius that does not fit, a spline next to the corner.
      await fig("05 fillet", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -70, y: 80 } });
        await pick(page, "fillet");
        await clickAt(page, [-70, 80]);
        await hover(page, -40, 10);
        save("05a-abrunden-radiusfeld", await around(cdp, page, -85, 65, 560, 300));
        await page.keyboard.type("90");
        await settle(page);
        save("05b-abrunden-zu-gross", await around(cdp, page, -85, 65, 560, 300));
      });

      // 06: the three chamfers.
      await fig("06 chamfer", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -70, y: 80 } });
        for (const id of ["chamferEqual", "chamferDistAngle", "chamferTwoDist"]) {
          await pick(page, id);
          await clickAt(page, [-70, 80]);
          await hover(page, -40, 10);
          save(`06-fase-${id}`, await around(cdp, page, -85, 65, 560, 300));
          await page.keyboard.press("Escape");
        }
      });

      // 07: offset: the checkbox for the chain, a chain of a rectangle, a circle.
      await fig("07 offset", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -80, y: 80 } });
        await command(page, "sketch.circle.add", { center: { x: -40, y: 50 }, diameter: "30 mm" });
        await pick(page, "offset");
        await page.mouse.move(2, 2);
        await settle(page);
        save("07a-versatz-schalter-kette", await capture(cdp, whole));
        await hover(page, -115, 20);
        await clickAt(page, [-115, 20]);
        await hover(page, -115, 5);
        save("07b-versatz-kette-innen-aussen", await around(cdp, page, -115, 50, 560, 360));
        await page.getByTestId("tool-option-chain").click();
        await settle(page);
        save("07c-versatz-kette-aus", await around(cdp, page, -115, 50, 560, 360));
        await page.keyboard.press("Escape");
        await clickAt(page, [-40, 65]);
        await hover(page, -40, 85);
        save("07d-versatz-kreis", await around(cdp, page, -60, 60, 560, 360));
      });

      // 08: move with the switch "copy", scale with the factor field.
      await fig("08 move scale", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -80, y: 70 } });
        const v = await readView(page);
        await selectIds(page, v.lines.map((l) => l.id));
        await pick(page, "move");
        save("08a-verschieben-schalter-kopie", await capture(cdp, whole));
        await clickAt(page, [-150, 20]);
        await hover(page, -110, 20);
        await page.getByTestId("tool-option-copy").click();
        await settle(page);
        save("08b-verschieben-kopie-an", await capture(cdp, whole));
        await page.keyboard.press("Escape");
        await selectIds(page, v.lines.map((l) => l.id));
        await pick(page, "scale");
        await clickAt(page, [-150, 20]);
        await hover(page, -100, 60);
        save("08c-skalieren-faktorfeld", await around(cdp, page, -115, 45, 560, 320));
        await page.keyboard.type("0");
        await settle(page);
        save("08d-skalieren-faktor-fehler", await around(cdp, page, -115, 45, 560, 320));
      });

      // 09: edit a pattern: the rectangular pattern with its fields and markers, a place switched off, the circular pattern.
      await fig("09 pattern edit", async () => {
        const page = await fresh();
        await command(page, "sketch.circle.add", { center: { x: -130, y: 30 }, diameter: "10 mm" });
        const source = (await readView(page)).circles[0]!.id;
        await page.evaluate(
          async (id) => (window as unknown as { __halfcube: { editor: { addShape(id: string, input: unknown): Promise<unknown> } } }).__halfcube.editor.addShape("pattern", { kind: "rectangular", sources: [id], count1: 4, direction1: { value: 0, unit: "deg" }, spacing1: { value: 22, unit: "mm" }, count2: 3, spacing2: { value: 20, unit: "mm" } }),
          source,
        );
        await selectIds(page, [source]);
        await pick(page, "patternEdit");
        await page.mouse.move(2, 2);
        await settle(page);
        save("09a-anordnung-bearbeiten-geoeffnet", await capture(cdp, whole));
        await page.keyboard.type("5");
        await settle(page);
        save("09b-anordnung-bearbeiten-anzahl-5", await capture(cdp, whole));
        await page.keyboard.press("Escape");
        await clickAt(page, [-130, 30]);
        await clickAt(page, [-86, 30]);
        await settle(page);
        save("09c-anordnung-bearbeiten-stelle-aus", await capture(cdp, whole));
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await page.evaluate(() => (window as unknown as { __halfcube: { session: { setTool(id: string): void } } }).__halfcube.session.setTool("select"));
      });

      // 10: the parameter dialog.
      await fig("10 parameters", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -70, y: 80 } });
        const v = await readView(page);
        await command(page, "sketch.dimension.add", { kind: "distance", refs: [v.lines[0]!.id], value: "80 mm" });
        await command(page, "sketch.dimension.add", { kind: "distance", refs: [v.lines[1]!.id], value: "60 mm" });
        await page.getByTestId("toolgroup-modify-menu").click();
        await page.getByTestId("toolmenu-sketch-parameters").click();
        await expect(page.getByTestId("parameters-dialog")).toBeVisible();
        await page.mouse.move(2, 2);
        await settle(page);
        save("10a-parameter-aendern", await capture(cdp, whole));
        await page.getByTestId("param-add").click();
        await settle(page);
        save("10b-parameter-aendern-neu", await capture(cdp, whole));
      });

      // 11: the offset dimension with its symbol, at the normal zoom and zoomed out; the notice after an approximation.
      await fig("11 offset dimension", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -80, y: 80 } });
        await pick(page, "offset");
        await clickAt(page, [-115, 20]);
        await hover(page, -115, 8);
        await page.keyboard.type("8");
        await page.keyboard.press("Enter");
        await settle(page);
        await page.mouse.move(2, 2);
        await settle(page);
        save("11a-versatzmass-mit-symbol", await around(cdp, page, -115, 50, 560, 400));
        await page.mouse.move(await (async () => (await at(page, -115, 50)).x)(), (await at(page, -115, 50)).y);
        for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100);
        await settle(page);
        await page.mouse.move(2, 2);
        await settle(page);
        save("11b-versatzmass-weit-herausgezoomt", await capture(cdp, whole));
      });
      await fig("12 offset approximation", async () => {
        const page = await fresh();
        await command(page, "sketch.ellipse.add", { center: { x: -100, y: 50 }, majorEnd: { x: -60, y: 50 }, minorRadius: "20 mm" });
        await pick(page, "offset");
        await clickAt(page, [-71.7, 64.1]);
        await hover(page, -60, 80);
        save("12a-versatz-naeherung-hinweis-vor-dem-klick", await capture(cdp, whole));
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await sessionState(page)).notice).toBe("approxNotLinked");
        await settle(page);
        save("12b-versatz-naeherung-hinweis-danach", await capture(cdp, whole));
      });

      // 14: the fields of the rectangular pattern at several directions: none of them lies on a place of the pattern.
      await fig("14 pattern fields", async () => {
        for (const angle of ["0", "90", "30"]) {
          const page = await fresh();
          await command(page, "sketch.circle.add", { center: { x: -130, y: 30 }, diameter: "10 mm" });
          const source = (await readView(page)).circles[0]!.id;
          await selectIds(page, [source]);
          await pick(page, "patternRect");
          const p = await at(page, -60, 60);
          await page.mouse.move(p.x, p.y, { steps: 4 });
          await page.keyboard.type("4");
          await page.keyboard.press("Tab");
          await page.keyboard.type("22");
          await page.keyboard.press("Tab");
          await page.keyboard.type(angle);
          await page.keyboard.press("Tab");
          await page.keyboard.type("3");
          await settle(page);
          save(`14-anordnung-zeichnen-felder-winkel-${angle}`, await capture(cdp, whole));
        }
      });

      // 15: the circular pattern: the fields while drawing, a click into the count field (types into it), the edit with a changed field.
      await fig("15 pattern circular", async () => {
        const page = await fresh();
        await command(page, "sketch.circle.add", { center: { x: -130, y: 50 }, diameter: "10 mm" });
        const source = (await readView(page)).circles[0]!.id;
        await selectIds(page, [source]);
        await pick(page, "patternCirc");
        await clickAt(page, [-100, 50]);
        await page.mouse.move(2, 2);
        await settle(page);
        save("15a-runde-anordnung-felder", await capture(cdp, whole));
        const count = await page.getByTestId("typed-count").boundingBox();
        await page.mouse.click(count!.x + count!.width / 2, count!.y + count!.height / 2);
        await page.keyboard.type("6");
        await settle(page);
        save("15b-runde-anordnung-klick-ins-feld", await capture(cdp, whole));
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
        await selectIds(page, [source]);
        await pick(page, "patternEdit");
        await page.mouse.move(2, 2);
        await settle(page);
        save("15c-runde-anordnung-bearbeiten", await capture(cdp, whole));
        await page.keyboard.type("8");
        await settle(page);
        save("15d-runde-anordnung-bearbeiten-geaendert", await capture(cdp, whole));
      });

      // 16: the longest field message: a source with many values asks for few places.
      await fig("16 pattern values", async () => {
        const page = await fresh();
        const points = Array.from({ length: 24 }, (_, i) => ({ x: -150 + i * 4, y: 40 + (i % 2) * 12 }));
        await command(page, "sketch.spline.add", { kind: "control", points });
        const source = (await readView(page)).splines[0]!.id;
        await selectIds(page, [source]);
        await pick(page, "patternRect");
        const p = await at(page, -60, 70);
        await page.mouse.move(p.x, p.y, { steps: 4 });
        await page.keyboard.type("400");
        await settle(page);
        save("16-anordnung-zu-viele-werte", await capture(cdp, whole));
      });

      // 17: the parameter dialog with a very long model name, and the focus ring in its table.
      await fig("17 parameters long", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -70, y: 80 } });
        const v = await readView(page);
        await command(page, "sketch.dimension.add", { kind: "distance", refs: [v.lines[0]!.id], value: "80 mm" });
        const stepId = await page.evaluate(() => ((window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline[0]!.id));
        await command(page, "timeline.rename", { step: stepId, name: "Halterung der vorderen Linearführung mit sehr langem Namen V7b" });
        await page.getByTestId("toolgroup-modify-menu").click();
        await page.getByTestId("toolmenu-sketch-parameters").click();
        await expect(page.getByTestId("parameters-dialog")).toBeVisible();
        await page.mouse.move(2, 2);
        await settle(page);
        save("17a-parameter-langer-name", await capture(cdp, whole));
        // With the sketch open its values are only shown; closed, the rows are fields, and the keyboard goes through them.
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("parameters-dialog")).toHaveCount(0);
        await page.getByTestId("finish-sketch-palette").click();
        await expect(page.getByTestId("sketch-palette")).toHaveCount(0, { timeout: 30_000 });
        await page.getByTestId("toolgroup-modify-menu").click();
        await page.getByTestId("toolmenu-parameters").click();
        await expect(page.getByTestId("parameters-dialog")).toBeVisible();
        await page.mouse.move(2, 2);
        await settle(page);
        for (const n of [1, 2, 3]) {
          await page.keyboard.press("Tab");
          await settle(page);
          save(`17b-parameter-fokusring-tabelle-tab${n}`, await capture(cdp, whole));
        }
      });

      // 13: where the three fields of the move tool stand (their boxes), with and without a typed turn.
      await fig("13 move fields", async () => {
        const page = await fresh();
        await command(page, "sketch.rectangle.add", { corner1: { x: -150, y: 20 }, corner2: { x: -80, y: 70 } });
        const v = await readView(page);
        await selectIds(page, v.lines.map((l) => l.id));
        await pick(page, "move");
        await clickAt(page, [-150, 20]);
        const boxes: Record<string, unknown> = {};
        for (const [label, u, w] of [["far", -100, 20], ["near", -140, 20], ["still", -150, 20]] as const) {
          await hover(page, u, w);
          for (const id of ["moveLength", "moveDirection", "moveTurn"]) boxes[label + ":" + id] = await page.getByTestId("typed-" + id).boundingBox();
          if (label === "far") save("13a-verschieben-felder-weit", await capture(cdp, whole));
        }
        writeFileSync(join(outDir, "13-verschieben-feldboxen.json"), JSON.stringify(boxes, null, 1));
      });

      figures.finish();
    });
  }
});
