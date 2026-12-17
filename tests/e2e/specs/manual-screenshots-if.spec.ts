// Captures the figures of the manual chapter on "if" in formulas (docs/handbuch/de and docs/handbuch/en, folder "bilder") and builds the models of its
// examples in the real program: a shelf whose compartments follow its width (100, 200 and 300 mm), a lid whose screws follow its length, a flange whose
// holes follow its diameter, and the legs of a table whose thickness follows its length. Every model is checked by the volume of its body, worked out by
// hand, so a picture is only taken of a model that is right. The formulas and the messages are the ones of tests/unit/document/manual-if-formulas.test.ts.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=<folder> npm run test:e2e -- manual-screenshots-if
// HALFCUBE_FIGURES=name,name limits the run to those figures (the file names without ".png"). The program is the suite's Electron program (inactive window
// on the secondary monitor); the figures are captured through the DevTools protocol at 1280 x 800 CSS pixels and scale 2, theme "Präzision", light, in the
// language of the manual, made-up demo parts only. A figure that fails does not stop the others; the test names every failed one at the end.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { inLang, SHELF_REFUSAL } from "../../fixtures/manual-if/names.ts";
import { expect, test } from "../support/fixtures.ts";
import { committedBodies } from "../support/faces.ts";
import {
  badge, cameraPoseOf, capture, clearMarks, composeGrid, figureRunner, languages, manualDisabled, openMain, padded, pointerAway, restImageDone, saver, setCamera, settle, sketchAt,
  standardView, targetDir, union, zoomSketchAt, type Piece, type Point, type Rect,
} from "../support/manual-shots.ts";
import { openSketchOnPlane } from "../support/manual-parts.ts";
import { at, chooseTool, click, pxPerMm, readView, selectIds } from "../support/sketch-drive.ts";
import { lineBetween, pointIdAt, readSketch } from "../support/sketch-modify.ts";

const only = (process.env.HALFCUBE_FIGURES ?? "").split(",").filter((n) => n !== "");

interface Answer {
  ok: boolean;
  result?: Record<string, unknown>;
  error?: { code?: string; message?: string };
}
/** Runs a command of the window like a script would. */
const answer = (page: Page, id: string, params: unknown): Promise<Answer> =>
  page.evaluate(([name, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<unknown> } } } }).__halfcube.model.commands.run(name, p), [id, params] as const) as Promise<Answer>;
/** Runs a command that must succeed and gives its result. */
async function ok(page: Page, id: string, params: unknown): Promise<Record<string, unknown>> {
  const a = await answer(page, id, params);
  expect(a.ok, `${id} ${JSON.stringify(params)}: ${JSON.stringify(a)}`).toBe(true);
  return a.result ?? {};
}

interface Stored {
  parameters: { id: string; name: string; expression?: string; value: { value: number; unit: string } }[];
}
const stored = (page: Page): Promise<Stored> =>
  page.evaluate(() => JSON.parse(JSON.stringify((window as unknown as { __halfcube: { model: { document: { getSnapshot(): unknown } } } }).__halfcube.model.document.getSnapshot())) as Stored);

const volumeOf = async (page: Page): Promise<number> => {
  const bodies = await committedBodies(page);
  return bodies.reduce((sum, b) => sum + b.volume, 0);
};

/** Zooms the open sketch with the wheel around a sketch point until it shows at least `target` pixels per millimetre. */
async function zoomTo(page: Page, uv: [number, number], target: number): Promise<void> {
  for (let i = 0; i < 14 && (await pxPerMm(page)) < target; i++) await zoomSketchAt(page, await sketchAt(page, uv[0], uv[1]), 1);
}

test.describe("manual figures: if in formulas", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`models and figures (${lang})`, async ({ app }) => {
      const { page } = app;
      const save = saver(lang);
      const runner = figureRunner();
      const figures = { run: (name: string, work: () => Promise<void>) => (only.length === 0 || only.includes(name) ? runner.run(name, work) : Promise.resolve()) };
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      const T = (text: string): string => inLang(lang, text);
      const de = lang === "de";
      const facts: Record<string, unknown> = {};
      const field = (id: string): Locator => page.getByTestId(`typed-${id}`);
      const alert = page.locator("#typed-error");

      const fresh = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", {});
        await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
        await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
      };
      const parameter = (name: string, value: string): Promise<Record<string, unknown>> => ok(page, "parameter.add", { name: T(name), value: T(value) });
      const setParameter = async (name: string, value: string): Promise<void> => {
        const id = (await stored(page)).parameters.find((p) => p.name.toLowerCase() === T(name).toLowerCase())!.id;
        await ok(page, "parameter.set", { id, value });
      };
      const dimension = (kind: string, refs: string[], value: string) => ok(page, "sketch.dimension.add", { kind, refs, value: T(value) });
      /** Replaces what a count or length field holds by typing: "=" opens the chosen field of the shape that follows the pointer, Tab goes on. */
      const typeInto = async (id: string, text: string): Promise<void> => {
        const focused = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? null);
        if (!((await focused()) ?? "").startsWith("typed-")) await page.keyboard.press("=");
        await expect.poll(focused).toMatch(/^typed-/);
        for (let k = 0; k < 5 && (await focused()) !== `typed-${id}`; k += 1) {
          await page.keyboard.press("Tab");
          await page.waitForTimeout(50);
        }
        await expect(field(id)).toBeFocused();
        await page.keyboard.press("Control+A");
        await page.keyboard.type(text);
        await expect(field(id)).toHaveValue(text);
      };
      /** A rectangle like the manual says: a click on the first corner, the pointer to the opposite one, "=", the width, Tab, the height, Enter. */
      const typedRectangle = async (u0: number, v0: number, u1: number, v1: number, width: string, height: string): Promise<void> => {
        const before = (await readView(page)).lines.length;
        await chooseTool(page, "rectangle");
        await click(page, await at(page, u0, v0));
        const q = await at(page, u1, v1);
        await page.mouse.move(q.x, q.y, { steps: 3 });
        await page.keyboard.press("=");
        await page.keyboard.type(T(width));
        await page.keyboard.press("Tab");
        await page.keyboard.type(T(height));
        await expect(alert).toHaveCount(0);
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await readView(page)).lines.length).toBe(before + 4);
      };
      /** Moves the view of the open sketch by a vector of the world (the sketch follows). */
      const panSketch = async (shift: [number, number, number]): Promise<void> => {
        const pose = await cameraPoseOf(page);
        const move = (v: readonly number[]): [number, number, number] => [v[0]! + shift[0], v[1]! + shift[1], v[2]! + shift[2]];
        await setCamera(page, { ...pose, target: move(pose.target), eye: move(pose.eye) });
      };
      /** The sketch is finished; the id of the sketch. */
      const finish = async (): Promise<string> => String((await ok(page, "sketch.finish", {}))["sketch"]);
      /** The camera of the view, fixed for a set of pictures: a standard view, orthographic, with the centre in the middle and `pixelsPerMm` as the size. */
      const fixCamera = async (name: "front" | "top", centre: [number, number, number], pixelsPerMm: number): Promise<void> => {
        await standardView(page, name);
        const pose = await cameraPoseOf(page);
        const shift = [centre[0] - pose.target[0], centre[1] - pose.target[1], centre[2] - pose.target[2]] as const;
        const host = (await page.getByTestId("viewport-host").boundingBox())!;
        await setCamera(page, {
          ...pose,
          projection: "orthographic",
          target: centre,
          eye: [pose.eye[0] + shift[0], pose.eye[1] + shift[1], pose.eye[2] + shift[2]],
          orthoHeight: host.height / pixelsPerMm,
        });
      };
      /** A picture of the 3D view: the rectangle `size` centred on the middle of the view. */
      const modelCrop = async (width: number, height: number, dx = 0, dy = 0): Promise<Buffer> => {
        const box = (await page.getByTestId("viewport-host").boundingBox())!;
        await pointerAway(page);
        return capture(cdp, { x: box.x + box.width / 2 - width / 2 + dx, y: box.y + box.height / 2 - height / 2 + dy, width, height });
      };

      /** The picture of what the given fields and sketch points span, with a margin; the right side stays clear of the floating sketch palette. */
      const fieldsCrop = async (targets: Locator[], points: Point[]): Promise<Buffer> => {
        const rects: Rect[] = points.map((q) => ({ x: q.x, y: q.y, width: 0, height: 0 }));
        for (const target of targets) {
          const box = await target.boundingBox();
          if (box) rects.push(box);
        }
        await pointerAway(page);
        const crop = padded(union(rects), { x: 36, y: 40 });
        const palette = await page.getByTestId("sketch-palette").boundingBox();
        if (palette && crop.x + crop.width > palette.x - 8) crop.width = Math.max(100, palette.x - 8 - crop.x);
        return capture(cdp, crop);
      };

      try {
        // ------------------------------------------------------------------------------------------------------------------------------
        // The shelf: the compartments are a pattern of the sketch; its count is the parameter Fächer, its distance Fachbreite + Steg.
        await figures.run("if-regal", async () => {
          await fresh();
          await parameter("Breite", "100 mm");
          await parameter("Höhe", "100 mm");
          await parameter("Rand", "10 mm");
          await parameter("Steg", "5 mm");
          await parameter("Fächer", "if(Breite >= 300 mm; 3; if(Breite >= 200 mm; 2; 1))");
          await parameter("Fachbreite", "(Breite - 2 * Rand - (Fächer - 1) * Steg) / Fächer");
          const made = (await stored(page)).parameters;
          // The parameter dialog makes a plain number of Fächer by itself: the formula gives a number without a unit.
          expect(made.find((p) => p.name === T("Fächer"))!.value).toEqual({ value: 1, unit: "number" });
          facts["shelf.parameters"] = made.map((p) => ({ name: p.name, expression: p.expression, value: p.value }));

          await openSketchOnPlane(page, "xz");
          await page.getByTestId("show-constraints").uncheck();
          await zoomTo(page, [50, 50], 2.8);
          // The floating sketch palette would cover the typed fields at the right: the sketch is moved to the left by the camera.
          await panSketch([55, 0, 0]);
          await expect.poll(async () => (await at(page, 0, 0)).x).toBeLessThan(600);
          // The rectangles as the manual says: a click on the first corner, the pointer to the opposite one, the size typed as formulas.
          await typedRectangle(0, 0, 100, 100, "Breite", "Höhe");
          let s = await readSketch(page);
          const outer = new Set(s.lines.map((l) => l.id));
          await typedRectangle(10, 10, 90, 90, "Fachbreite", "Höhe - 2 * Rand");
          s = await readSketch(page);
          const inner = s.lines.filter((l) => !outer.has(l.id)).map((l) => l.id);
          expect(inner).toHaveLength(4);
          const corner = pointIdAt(s, 10, 10);
          await dimension("distanceX", ["@origin", corner], "Rand");
          await dimension("distanceY", ["@origin", corner], "Rand");
          await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });

          // The pattern, typed as the manual says: the count and the distance are formulas.
          await selectIds(page, inner);
          await chooseTool(page, "patternRect");
          const pointer = await at(page, 64, 50);
          await page.mouse.move(pointer.x, pointer.y, { steps: 4 });
          await expect(field("count")).toBeVisible();
          // A mistake first: the German word. The field is red and says what to write.
          await typeInto("count", T("wenn(Breite >= 200 mm; 2; 1)"));
          await expect(alert).toBeVisible();
          facts["message.wenn"] = await alert.innerText();
          // The field is narrow: the caret goes to the start, so the figure shows how the text begins.
          await page.keyboard.press("Home");
          await settle(page);
          await badge(page, field("count"), 1, "t");
          save("if-feld-wenn", await fieldsCrop([field("count"), alert], [await at(page, 10, 10), await at(page, 90, 40)]));
          await clearMarks(page);
          await typeInto("count", T("Fächer"));
          await expect(alert).toHaveCount(0);
          await typeInto("spacing", T("Fachbreite + Steg"));
          await expect(alert).toHaveCount(0);
          await page.keyboard.press("Home");
          await settle(page);
          await badge(page, field("count"), 1, "t");
          await badge(page, field("spacing"), 2, "b");
          save("if-regal-felder", await fieldsCrop([field("count"), field("spacing")], [await at(page, 10, 10), await at(page, 90, 40)]));
          await clearMarks(page);
          await page.keyboard.press("Enter");
          await expect.poll(async () => (await readView(page)).patterns.length).toBe(1);
          s = await readSketch(page);
          expect(s.patterns[0]).toMatchObject({ kind: "rectangular", count1: 1 });
          expect(s.patterns[0]!.spacing1).toMatchObject({ value: 85, expression: T("Fachbreite + Steg") });
          const frameKey = s.profiles.find((p) => p.holes === 1)!.key;
          const sketchId = await finish();
          await ok(page, "extrude.create", { sketch: sketchId, region: frameKey, distance: "30 mm", operation: "newBody" });

          // The volume of the shelf at every width, worked out by hand: the block without its compartments.
          const frameWidth = 10;
          const divider = 5;
          const volume = (width: number, n: number): number => (width * 100 - (width - 2 * frameWidth - (n - 1) * divider) * (100 - 2 * frameWidth)) * 30;
          const widths = [100, 200, 300] as const;
          const count = (w: number): number => (w >= 300 ? 3 : w >= 200 ? 2 : 1);
          for (const w of [...widths, 250, 199, 100]) {
            await setParameter("Breite", `${w} mm`);
            await expect.poll(() => volumeOf(page), { message: `the shelf at ${w} mm`, timeout: 30_000 }).toBeCloseTo(volume(w, count(w)), 2);
            expect(await committedBodies(page)).toHaveLength(1);
          }
          facts["shelf.volumes"] = Object.fromEntries(widths.map((w) => [w, volume(w, count(w))]));

          // The three widths in the same view.
          await setParameter("Breite", "300 mm");
          await expect.poll(() => volumeOf(page), { timeout: 30_000 }).toBeCloseTo(volume(300, 3), 2);
          await ok(page, "origin.setHidden", { part: "origin", hidden: true });
          await fixCamera("front", [150, 0, 50], 1.5);
          const pieces: Piece[] = [];
          for (const w of widths) {
            await setParameter("Breite", `${w} mm`);
            await expect.poll(() => volumeOf(page), { timeout: 30_000 }).toBeCloseTo(volume(w, count(w)), 2);
            await restImageDone(page);
            const n = count(w);
            const caption = de ? `Breite ${w} mm: ${n} ${n === 1 ? "Fach" : "Fächer"}` : `Width ${w} mm: ${n} ${n === 1 ? "compartment" : "compartments"}`;
            pieces.push({ image: await modelCrop(600, 166), caption });
          }
          save("if-regal-breiten", await composeGrid(page, cdp, pieces, { columns: 1, gap: 10 }));
          await setParameter("Breite", "100 mm");

          // The change that would give a count of 0: refused, and the model stays as it was. Typed in the window like a user would.
          await answer(page, "parameters.open", {});
          await expect(page.getByTestId("parameters-dialog")).toBeVisible();
          const ids = (await stored(page)).parameters;
          const countRow = ids.find((p) => p.name === T("Fächer"))!;
          const cell = page.getByTestId(`param-expression-${countRow.id}`);
          await cell.click();
          await page.keyboard.press("Control+A");
          await page.keyboard.type(T("if(Breite >= 400 mm; 0; 1)"));
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("param-message")).not.toHaveAttribute("data-kind", "error");
          const width = page.getByTestId(`param-expression-${ids.find((p) => p.name === T("Breite"))!.id}`);
          await width.click();
          await page.keyboard.press("Control+A");
          await page.keyboard.type("400 mm");
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("param-message")).toHaveAttribute("data-kind", "error");
          facts["message.countZero"] = await page.getByTestId("param-message-text").innerText();
          expect(facts["message.countZero"]).toContain(SHELF_REFUSAL[lang]);
          facts["message.countZero.title"] = (await page.getByTestId("param-message").innerText()).split("\n")[0];
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          // Nothing changed.
          expect((await stored(page)).parameters.find((p) => p.name === T("Breite"))!.value.value).toBe(100);
        });

        // ------------------------------------------------------------------------------------------------------------------------------
        // The lid: the screws are a pattern in the sketch; their count is a parameter, their distance divides the length by the count minus 1.
        await figures.run("if-deckel", async () => {
          await fresh();
          await parameter("Länge", "100 mm");
          await parameter("Rand", "10 mm");
          await parameter("Schrauben", "if(Länge >= 200 mm; 4; if(Länge >= 120 mm; 3; 2))");
          await parameter("Schraubenabstand", "(Länge - 2 * Rand) / (Schrauben - 1)");
          expect((await stored(page)).parameters.find((p) => p.name === T("Schrauben"))!.value).toEqual({ value: 2, unit: "number" });
          await openSketchOnPlane(page, "xy");
          await zoomTo(page, [50, 30], 3);
          await ok(page, "sketch.rectangle.add", { corner1: { snap: "@origin" }, corner2: { x: 100, y: 60 } });
          let s = await readSketch(page);
          await dimension("distance", [lineBetween(s, [0, 0], [100, 0])], "Länge");
          await dimension("distance", [lineBetween(s, [0, 0], [0, 60])], "60 mm");
          await ok(page, "sketch.circle.add", { center: { x: 10, y: 30 }, diameter: "5 mm" });
          s = await readSketch(page);
          const hole = s.circles[0]!;
          await dimension("distanceX", ["@origin", hole.center], "Rand");
          await dimension("distanceY", ["@origin", hole.center], "30 mm");
          await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
          await selectIds(page, [hole.id]);
          await chooseTool(page, "patternRect");
          const pointer = await at(page, 40, 30);
          await page.mouse.move(pointer.x, pointer.y, { steps: 4 });
          await expect(field("count")).toBeVisible();
          await typeInto("count", T("Schrauben"));
          await typeInto("spacing", T("Schraubenabstand"));
          await page.keyboard.press("Enter");
          await expect.poll(async () => (await readView(page)).patterns.length).toBe(1);
          s = await readSketch(page);
          const region = s.profiles.find((p) => p.holes === 2)!.key;
          const sketchId = await finish();
          await ok(page, "extrude.create", { sketch: sketchId, region, distance: "3 mm", operation: "newBody" });
          const volume = (length: number, n: number): number => (length * 60 - n * Math.PI * 2.5 ** 2) * 3;
          const screws = (l: number): number => (l >= 200 ? 4 : l >= 120 ? 3 : 2);
          const lengths = [100, 120, 160, 200, 230] as const;
          for (const l of lengths) {
            await setParameter("Länge", `${l} mm`);
            await expect.poll(() => volumeOf(page), { message: `the lid at ${l} mm`, timeout: 30_000 }).toBeCloseTo(volume(l, screws(l)), 1);
          }
          await setParameter("Länge", "230 mm");
          await ok(page, "origin.setHidden", { part: "origin", hidden: true });
          await fixCamera("top", [115, 30, 0], 2.2);
          const pieces: Piece[] = [];
          for (const l of [100, 160, 230] as const) {
            await setParameter("Länge", `${l} mm`);
            await expect.poll(() => volumeOf(page), { timeout: 30_000 }).toBeCloseTo(volume(l, screws(l)), 1);
            await restImageDone(page);
            const n = screws(l);
            pieces.push({ image: await modelCrop(600, 200), caption: de ? `Länge ${l} mm: ${n} Schrauben` : `Length ${l} mm: ${n} screws` });
          }
          save("if-deckel-laengen", await composeGrid(page, cdp, pieces, { columns: 1, gap: 10 }));
        });

        // ------------------------------------------------------------------------------------------------------------------------------
        // The flange: the holes of the circle are a circular pattern; their count is a parameter that follows the diameter.
        await figures.run("if-flansch", async () => {
          await fresh();
          await parameter("Durchmesser", "100 mm");
          await parameter("Löcher", "if(Durchmesser >= 150 mm; 8; if(Durchmesser >= 80 mm; 6; 4))");
          expect((await stored(page)).parameters.find((p) => p.name === T("Löcher"))!.value).toEqual({ value: 6, unit: "number" });
          await openSketchOnPlane(page, "xy");
          await zoomTo(page, [0, 0], 2.5);
          // A circle has its diameter as a dimension from the start; the formula is typed into it.
          await ok(page, "sketch.circle.add", { center: { snap: "@origin" }, diameter: T("Durchmesser") });
          let s = await readSketch(page);
          const disc = s.circles[0]!;
          await ok(page, "sketch.circle.add", { center: { x: 38, y: 0 }, diameter: "6 mm" });
          s = await readSketch(page);
          const hole = s.circles.find((c) => c.id !== disc.id)!;
          await dimension("distanceX", ["@origin", hole.center], "Durchmesser / 2 - 12 mm");
          await ok(page, "sketch.constraint.add", { kind: "pointOnCurve", refs: [hole.center, "@axisU"] });
          await expect(page.getByTestId("sketch-status")).toHaveAttribute("data-status", "full", { timeout: 15_000 });
          // The round pattern: the pointer chooses nothing, the centre is the origin; the count is typed (a formula, the parameter).
          await selectIds(page, [hole.id]);
          await chooseTool(page, "patternCirc");
          const origin = await at(page, 0, 0);
          await page.mouse.move(origin.x, origin.y, { steps: 4 });
          await page.mouse.click(origin.x, origin.y);
          await expect(field("count")).toBeVisible();
          await typeInto("count", T("Löcher"));
          await expect(alert).toHaveCount(0);
          await settle(page);
          await badge(page, field("count"), 1, "t");
          save("if-flansch-feld", await fieldsCrop([field("count")], [await at(page, -50, -50), await at(page, 50, 50)]));
          await clearMarks(page);
          await page.keyboard.press("Enter");
          await expect.poll(async () => (await readView(page)).patterns.length).toBe(1);
          s = await readSketch(page);
          expect(s.patterns[0]).toMatchObject({ kind: "circular", count1: 6 });
          const region = s.profiles.find((p) => p.holes === 6)!.key;
          const sketchId = await finish();
          await ok(page, "extrude.create", { sketch: sketchId, region, distance: "10 mm", operation: "newBody" });
          const volume = (d: number, n: number): number => ((Math.PI * d * d) / 4 - n * Math.PI * 3 ** 2) * 10;
          const holes = (d: number): number => (d >= 150 ? 8 : d >= 80 ? 6 : 4);
          for (const d of [100, 60, 79, 80, 149, 150, 200]) {
            await setParameter("Durchmesser", `${d} mm`);
            await expect.poll(() => volumeOf(page), { message: `the flange at ${d} mm`, timeout: 30_000 }).toBeCloseTo(volume(d, holes(d)), 1);
          }
          await setParameter("Durchmesser", "200 mm");
          await ok(page, "origin.setHidden", { part: "origin", hidden: true });
          await fixCamera("top", [0, 0, 5], 1.3);
          const pieces: Piece[] = [];
          for (const d of [60, 100, 200] as const) {
            await setParameter("Durchmesser", `${d} mm`);
            await expect.poll(() => volumeOf(page), { timeout: 30_000 }).toBeCloseTo(volume(d, holes(d)), 1);
            await restImageDone(page);
            pieces.push({ image: await modelCrop(300, 300), caption: de ? `Durchmesser ${d} mm: ${holes(d)} Löcher` : `Diameter ${d} mm: ${holes(d)} holes` });
          }
          save("if-flansch-durchmesser", await composeGrid(page, cdp, pieces, { columns: 3, gap: 10 }));
        });

        // ------------------------------------------------------------------------------------------------------------------------------
        // The table: a length as the result; the leg is a square whose side follows the length of the table. No figure; the model is proven by its volume.
        await figures.run("if-tisch", async () => {
          await fresh();
          await parameter("Länge", "800 mm");
          await parameter("Beindicke", "if(Länge > 1500 mm; 60 mm; if(Länge > 1000 mm; 45 mm; 30 mm))");
          expect((await stored(page)).parameters.find((p) => p.name === T("Beindicke"))!.value).toEqual({ value: 30, unit: "mm" });
          await openSketchOnPlane(page, "xy");
          await ok(page, "sketch.rectangle.add", { corner1: { snap: "@origin" }, corner2: { x: 30, y: 30 } });
          const s = await readSketch(page);
          await dimension("distance", [lineBetween(s, [0, 0], [30, 0])], "Beindicke");
          await dimension("distance", [lineBetween(s, [0, 0], [0, 30])], "Beindicke");
          const legRegion = s.profiles[0]!.key;
          const sketchId = await finish();
          await ok(page, "extrude.create", { sketch: sketchId, region: legRegion, distance: "700 mm", operation: "newBody" });
          const side = (l: number): number => (l > 1500 ? 60 : l > 1000 ? 45 : 30);
          for (const l of [800, 1000, 1200, 1500, 1800, 800]) {
            await setParameter("Länge", `${l} mm`);
            await expect.poll(() => volumeOf(page), { message: `the leg at ${l} mm`, timeout: 30_000 }).toBeCloseTo(side(l) ** 2 * 700, 1);
          }
        });

        // ------------------------------------------------------------------------------------------------------------------------------
        // A new parameter typed in the window like a user does: the name and the formula; nobody chooses the unit, the program makes a number of it.
        await figures.run("if-parameter-neu", async () => {
          await fresh();
          await parameter("Breite", "100 mm");
          await answer(page, "parameters.open", {});
          await expect(page.getByTestId("parameters-dialog")).toBeVisible();
          await page.getByTestId("param-add").click();
          await page.getByTestId("param-new-name").click();
          await page.keyboard.type(T("Fächer"));
          await page.getByTestId("param-new-expression").click();
          await page.keyboard.type(T("if(Breite >= 300 mm; 3; if(Breite >= 200 mm; 2; 1))"));
          await expect(page.getByTestId("param-create")).toBeEnabled();
          facts["new.unit.pressed"] = await page.getByTestId("param-new-number").getAttribute("aria-checked");
          facts["new.message"] = await page.getByTestId("param-message-text").innerText();
          await pointerAway(page);
          await settle(page);
          await badge(page, page.getByTestId("param-new-name"), 1, "t");
          await badge(page, page.getByTestId("param-new-number"), 2, "t");
          await badge(page, page.getByTestId("param-new-expression"), 3, "b");
          const row = (await page.getByTestId("param-new").boundingBox())!;
          save("if-parameter-neu", await capture(cdp, { x: row.x - 14, y: row.y - 34, width: row.width + 28, height: row.height + 62 }));
          await clearMarks(page);
          await page.getByTestId("param-create").click();
          await expect(page.getByTestId("param-new")).toHaveCount(0);
          expect((await stored(page)).parameters.find((p) => p.name === T("Fächer"))!.value).toEqual({ value: 1, unit: "number" });
        });
      } finally {
        await clearMarks(page).catch(() => undefined);
        await cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
        await cdp.detach().catch(() => undefined);
        await page.emulateMedia({ reducedMotion: null }).catch(() => undefined);
        // The messages that were read from the program go next to the pictures only when the target is a work folder (not the folders of the manual).
        const dir = targetDir(lang);
        mkdirSync(dir, { recursive: true });
        if (process.env["HALFCUBE_MANUAL_SHOTS"] !== "1") writeFileSync(join(dir, `if-fakten${only.length > 0 ? `-${only.join("+")}` : ""}.json`), JSON.stringify(facts, null, 2));
      }
      runner.finish();
    });
  }
});
