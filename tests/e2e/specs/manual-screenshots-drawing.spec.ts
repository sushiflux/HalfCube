// Captures the figures of the user manual about the drawing workspace (chapter "Zeichnungen" / "Drawings", folder "bilder" of docs/handbuch/de and en):
// the button, the window, the finished sheet, the menus of the tab, the things on a sheet that can be changed, the title block and the table of changes, a
// changed part, the settings page, the projection method in the browser, the sections and special views, dimensions in a chain, lines drawn by hand, the signs
// for a shaded pictorial view, a section with a bend, ordinate dimensions with their table, a pitch circle, a revision mark and the template, those
// for form, datum and surface, the tabs of an assembly, its cut list and numbers, and the window "Ausgeben" with an outline and with a print on several pages.
// Runs only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder):
//   HALFCUBE_MANUAL_SHOTS=1 npm run test:e2e -- manual-screenshots-drawing
// HALFCUBE_MANUAL_ONLY may name the figures wanted, separated by commas.
// Same look as the other figure specs: 1280 x 800 CSS pixels at scale 2, theme "Präzision", light, the program in the language of the manual. The part is a
// made-up kitchen worktop with two cut-outs (tests/fixtures/drawing/worktop.json); the pictures of an assembly use the made-up corner of a cabinet
// (tests/fixtures/drawing/cabinet-corner.json), those of the special views a block with a slanted side and a pin, those of the newest tools a round flange
// and a plate with five holes. The name and the logo are made up.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { slantedBlock } from "../support/drawing-block.ts";
import { expect, test } from "../support/fixtures.ts";
import { boxOn, cylinderOn, documentWith } from "../support/inspect.ts";
import { aroundAll, badge, capture, clearMarks, compose, figureRunner, languages, manualDisabled, openMain, padded, pointerAway, saver, type Lang } from "../support/manual-shots.ts";
import { repoRoot } from "../support/paths.ts";

const WORDS = {
  de: {
    part: "Arbeitsplatte", name: "Alex Muster", sketch: "Skizze", material: "Eiche, 38 mm", note: "Kanten nach dem Zuschnitt brechen", after: "nach Zuschnitt", logo: "Muster",
    flange: "Flansch", plate: "Platte", hole: "Loch", moved: "Bohrung versetzt",
    tolerance: "0,5", block: "Klotz", pin: "Stift", form: "0,1", changes: ["Ausschnitt versetzt", "Kanten gebrochen"],
  },
  en: {
    part: "Worktop", name: "Alex Sample", sketch: "Sketch", material: "Oak, 38 mm", note: "Ease the edges after cutting", after: "after cutting", logo: "Sample",
    flange: "Flange", plate: "Plate", hole: "Hole", moved: "Hole moved",
    tolerance: "0.5", block: "Block", pin: "Pin", form: "0.1", changes: ["Cut-out moved", "Edges eased"],
  },
} as const;

/** The worktop of the test fixtures, under its name in the language of the manual. */
function worktop(lang: Lang): HalfCubeDocument {
  const doc = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;
  for (const component of doc.components) {
    component.name = WORDS[lang].part;
    for (const body of component.bodies) body.name = WORDS[lang].part;
  }
  // The fixture names its steps after their ids; the browser tree shows the names of the sketches.
  let sketches = 0;
  for (const step of doc.timeline) if (step.type === "sketch") step.name = `${WORDS[lang].sketch}${++sketches}`;
  return doc;
}

/** Names of the corner of a cabinet in English; the fixture is written in German. */
const ENGLISH: Readonly<Record<string, string>> = { Schrankecke: "Cabinet corner", Seite: "Side", Boden: "Bottom", Dübel: "Dowel" };

/** The corner of a cabinet of the test fixtures, under its names in the language of the manual. */
function cabinet(lang: Lang): HalfCubeDocument {
  const doc = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "cabinet-corner.json"), "utf8")) as { document: HalfCubeDocument }).document;
  if (lang === "de") return doc;
  const english = (name: string): string => ENGLISH[name] ?? name;
  for (const component of doc.components) {
    component.name = english(component.name);
    for (const body of component.bodies) body.name = english(body.name);
  }
  return doc;
}

/** A round flange with a hole in the middle and six round it, and a plate with four holes on a circle and one beside it. */
function flange(lang: Lang): HalfCubeDocument {
  const { flange: name, hole } = WORDS[lang];
  return documentWith(
    [
      cylinderOn("f1", name, [0, 0], 160, 20, { body: "b1" }),
      cylinderOn("f2", `${hole} 0`, [0, 0], 40, 20, { body: "b1", operation: "cut" }),
      ...[90, 30, -30, -90, -150, 150].map((angle, i) =>
        cylinderOn(`f${i + 3}`, `${hole} ${i + 1}`, [60 * Math.cos((angle * Math.PI) / 180), 60 * Math.sin((angle * Math.PI) / 180)], 18, 20, { body: "b1", operation: "cut" }),
      ),
    ],
    [{ id: "b1", name, createdBy: "f1" }],
  );
}

function plate(lang: Lang): HalfCubeDocument {
  const { plate: name, hole } = WORDS[lang];
  const holes: readonly (readonly [number, number])[] = [[30, 0], [0, 30], [-30, 0], [0, -30], [55, 28]];
  return documentWith(
    [
      boxOn("f1", name, [0, 0], [160, 100, 10], { body: "b1" }),
      ...holes.map(([x, y], i) => cylinderOn(`f${i + 2}`, `${hole} ${i + 1}`, [x, y], 8, 30, { body: "b1", operation: "cut" })),
    ],
    [{ id: "b1", name, createdBy: "f1" }],
  );
}

interface Hooks {
  __halfcube: {
    model: {
      document: { getSnapshot(): HalfCubeDocument; commit(change: (doc: HalfCubeDocument) => HalfCubeDocument): void };
      commands: { run(id: string, params: unknown, ctx: unknown): Promise<{ ok: boolean; error?: { message: string } }> };
    };
  };
}

/** The block with the slanted side and its pin, under its names in the language of the manual. */
function block(lang: Lang): HalfCubeDocument {
  const doc = slantedBlock();
  const name = (given: string): string => (given === "Block" ? WORDS[lang].block : given === "Stift" ? WORDS[lang].pin : given);
  for (const component of doc.components) {
    component.name = WORDS[lang].block;
    for (const body of component.bodies) body.name = name(body.name);
  }
  return doc;
}

const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const drawingId = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.id);

async function command(page: Page, id: string, params: Record<string, unknown>): Promise<void> {
  const answer = await page.evaluate(([name, given]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, given, { source: "ui" }), [id, params] as const);
  expect(answer.ok, answer.error?.message).toBe(true);
}

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage").getByTestId("sheet-svg").locator('[data-owner="dimension"]').first()).toBeAttached();
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

/** A made-up logo, drawn in the page. */
const logoFile = async (page: Page, word: string): Promise<Buffer> =>
  Buffer.from(
    await page.evaluate(async (text) => {
      const canvas = new OffscreenCanvas(600, 220);
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#1f5aa6";
      g.fillRect(20, 30, 160, 160);
      g.fillStyle = "#4cc3d6";
      g.fillRect(60, 70, 80, 80);
      g.fillStyle = "#1f5aa6";
      g.font = "bold 100px sans-serif";
      g.fillText(text, 220, 145);
      const blob = await canvas.convertToBlob({ type: "image/png" });
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, word),
  );

/** A point on the screen on the last line of an element, this far along it (0 to 1). */
const onLine = (page: Page, testId: string, part: number): Promise<{ x: number; y: number }> =>
  page
    .getByTestId(testId)
    .locator("path")
    .last()
    .evaluate((path: SVGPathElement, at) => {
      const point = path.getPointAtLength(path.getTotalLength() * at).matrixTransform(path.getScreenCTM()!);
      return { x: point.x, y: point.y };
    }, part);

/** The straight edge of a view that a sign can be attached to and that lies lowest, or furthest to the left among the upright ones. */
const outerEdge = async (page: Page, view: string, which: "bottom" | "left"): Promise<number> => {
  const edges = page.locator(`[data-testid="sheet-symbol-edge"][data-view="${view}"]`);
  await expect(edges.first()).toBeAttached();
  return edges.evaluateAll((all, side) => {
    const boxes = all.map((g, i) => ({ i, box: g.getBoundingClientRect() }));
    const level = boxes.filter(({ box }) => (side === "bottom" ? box.height < 2 && box.width > 30 : box.width < 2 && box.height > 30));
    level.sort((a, b) => (side === "bottom" ? b.box.y - a.box.y || b.box.width - a.box.width : a.box.x - b.box.x || b.box.height - a.box.height));
    return level[0]!.i;
  }, which);
};

/** The level edges of one view that can be picked, from the top down. */
const levelEdges = (page: Page, view: string): Promise<{ x: number; y: number; width: number }[]> =>
  page.getByTestId("sheet-edit").evaluate(
    (svg, id) =>
      [...svg.querySelectorAll(`[data-testid="sheet-edge"][data-view="${id}"]`)]
        .map((g) => g.getBoundingClientRect())
        .filter((box) => box.height < 2 && box.width > 40)
        .map((box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width }))
        .sort((a, b) => a.y - b.y),
    view,
  );

test.describe("manual figures: drawings", () => {
  test.skip(manualDisabled, "only when HALFCUBE_MANUAL_SHOTS is set");
  test.setTimeout(900_000);

  for (const lang of languages) {
    test(`figures of the drawing workspace (${lang})`, async ({ app }) => {
      const { page } = app;
      const words = WORDS[lang];
      const save = saver(lang);
      const runner = figureRunner();
      const only = process.env.HALFCUBE_MANUAL_ONLY?.split(",").filter((s) => s !== "");
      const run = (name: string, work: () => Promise<void>) => (only && !only.includes(name) ? Promise.resolve() : runner.run(name, work));
      const cdp = await page.context().newCDPSession(page);
      await page.emulateMedia({ reducedMotion: "reduce" });

      const start = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(worktop(lang)), rest: true });
      };
      /** The own name and logo, set as a user sets them; the finished sheet, with material and title as a user would type them. */
      const sheetReady = async (): Promise<void> => {
        await start();
        await page.getByTestId("settings-button").click();
        await page.getByTestId("settings-tab-drawings").click();
        await page.getByTestId("drawing-own-name").locator("input").fill(words.name);
        await page.getByTestId("drawing-own-tolerance").locator("input").fill("± 1 mm");
        await page.getByTestId("drawing-own-logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await logoFile(page, words.logo) });
        await expect(page.getByTestId("drawing-own-logo-preview").locator("img")).toBeVisible();
        await page.keyboard.press("Escape");
        await page.getByTestId("drawing-button").click();
        await finished(page);
        await command(page, "drawing.setTitle", { id: await drawingId(page), material: words.material });
        await finished(page);
        await pointerAway(page);
      };
      const window_ = (): Promise<Buffer> => capture(cdp, { x: 0, y: 0, width: 1280, height: 800 });
      const paper = () => page.getByTestId("drawing-paper");
      const sheetShot = async (): Promise<Buffer> => {
        const box = (await paper().boundingBox())!;
        return capture(cdp, padded(box, 6));
      };
      const viewOf = async (kind: string): Promise<string> => (await sheetOf(page)).views.find((v) => v.kind === kind)!.id;

      await run("zeichnung-knopf", async () => {
        await start();
        await badge(page, page.getByTestId("drawing-button"), 1, "l");
        const button = (await page.getByTestId("drawing-button").boundingBox())!;
        save("zeichnung-knopf", await capture(cdp, { x: button.x + button.width + 24 - 560, y: 0, width: 560, height: button.y + button.height + 44 }));
        await clearMarks(page);
      });

      await run("zeichnung-einstellungen", async () => {
        await sheetReady();
        await page.getByTestId("settings-button").click();
        await page.getByTestId("settings-tab-drawings").click();
        await expect(page.getByTestId("drawing-own-logo-preview").locator("img")).toBeVisible();
        await pointerAway(page);
        save("zeichnung-einstellungen", await aroundAll(cdp, [page.getByRole("dialog")], 4));
        await page.keyboard.press("Escape");
      });

      await run("zeichnung-fenster", async () => {
        await sheetReady();
        await badge(page, page.getByTestId("tool-drawingPaper"), 1, "b");
        await badge(page, page.getByTestId("output-button"), 2, "b");
        await badge(page, page.getByTestId("drawings-count"), 3, "r");
        await badge(page, page.getByTestId("sheet-navbar"), 4, "l");
        save("zeichnung-fenster", await window_());
        await clearMarks(page);
        save("zeichnung-blatt", await sheetShot());
      });

      await run("zeichnung-papier-massstab", async () => {
        await sheetReady();
        const shots: Buffer[] = [];
        for (const [tool, menu] of [["tool-drawingPaper", "drawing-paper-menu"], ["tool-drawingScale", "drawing-scale-menu"]] as const) {
          await page.getByTestId(tool).click();
          await expect(page.getByTestId(menu)).toBeVisible();
          await pointerAway(page);
          shots.push(await aroundAll(cdp, [page.getByTestId(tool), page.getByTestId(menu)], 10));
          await page.keyboard.press("Escape");
        }
        save("zeichnung-papier-massstab", await compose(page, cdp, shots, "row", 24));
      });

      for (const [name, tool, menu] of [
        ["zeichnung-anordnung", "tool-drawingAuto", "drawing-way-menu"],
        ["zeichnung-ansichten", "tool-drawingViews", "drawing-views-menu"],
      ] as const)
        await run(name, async () => {
          await sheetReady();
          await page.getByTestId(tool).click();
          await expect(page.getByTestId(menu)).toBeVisible();
          await pointerAway(page);
          save(name, await aroundAll(cdp, [page.getByTestId(tool), page.getByTestId(menu)], 12));
          await page.keyboard.press("Escape");
        });

      await run("zeichnung-ansicht-leiste", async () => {
        await sheetReady();
        const front = await viewOf("front");
        await page.getByTestId(`sheet-view-${front}`).focus();
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("sheet-bar")).toBeVisible();
        await pointerAway(page);
        save("zeichnung-ansicht-leiste", await aroundAll(cdp, [page.getByTestId("sheet-bar"), page.getByTestId(`sheet-view-${front}`)], 40));
      });

      await run("zeichnung-mass-setzen", async () => {
        await sheetReady();
        const top = await viewOf("top");
        await page.getByTestId("tool-drawingDimension").click();
        const edges = await levelEdges(page, top);
        const first = edges[0]!;
        const second = edges[edges.length - 1]!;
        await page.mouse.click(first.x, first.y);
        await page.mouse.click(second.x, second.y);
        await expect(page.getByTestId("sheet-draft")).toBeAttached();
        await page.mouse.move(Math.min(first.x - first.width / 2, second.x - second.width / 2) + 90, (first.y + second.y) / 2, { steps: 4 });
        // The view with the edges that were picked and the line that hangs on the pointer.
        const left = first.x - first.width / 2 - 70;
        const upper = first.y - 70;
        save("zeichnung-mass-setzen", await capture(cdp, { x: left, y: upper, width: first.width + 140, height: second.y - first.y + 140 }));
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
      });

      await run("zeichnung-mass-leiste", async () => {
        await sheetReady();
        const top = await viewOf("top");
        const chosen = (await sheetOf(page)).dimensions.find((d) => d.view === top && d.place.kind === "row")!;
        const grab = await onLine(page, `sheet-dimension-${chosen.id}`, 0.1);
        await page.mouse.click(grab.x, grab.y);
        await expect(page.getByTestId("sheet-bar")).toBeVisible();
        await page.getByTestId("tol-kind-even").click();
        await page.getByTestId("tol-value").fill(words.tolerance);
        await page.getByTestId("tol-value").press("Enter");
        await finished(page);
        await page.getByTestId("sheet-bar-after").fill(words.after);
        await page.getByTestId("sheet-bar-after").press("Enter");
        await finished(page);
        await pointerAway(page);
        // The card alone: the window behind "…" would cover the tolerance.
        save("zeichnung-mass-leiste", await aroundAll(cdp, [page.getByTestId("sheet-bar"), page.getByTestId(`sheet-dimension-${chosen.id}`)], 24));
      });

      await run("zeichnung-zeichen", async () => {
        await sheetReady();
        const top = await viewOf("top");
        await page.getByTestId("tool-drawingSight").click();
        const edges = await levelEdges(page, top);
        const lowest = edges[edges.length - 1]!;
        await page.mouse.click(lowest.x, lowest.y);
        await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === top)!.sight.length).toBe(1);
        await page.keyboard.press("Escape");
        await page.getByTestId("tool-drawingGrain").click();
        await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === top)!.grain).toBe("horizontal");
        await command(page, "drawing.setTitle", { id: await drawingId(page), notes: [words.note] });
        await finished(page);
        await pointerAway(page);
        save("zeichnung-zeichen", await sheetShot());
      });

      await run("zeichnung-schriftfeld", async () => {
        await sheetReady();
        await page.getByTestId("sheet-field-material").focus();
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("sheet-text")).toBeFocused();
        const fields = ["title", "name", "date", "logo"].map((f) => page.getByTestId(`sheet-field-${f}`));
        await pointerAway(page);
        save("zeichnung-schriftfeld", await aroundAll(cdp, [...fields, page.getByTestId("sheet-text"), page.getByTestId("sheet-text-about")], 30));
        await page.keyboard.press("Escape");
      });

      await run("zeichnung-geaendert", async () => {
        await sheetReady();
        const top = await viewOf("top");
        // The worktop becomes longer, and one dimension loses its edge.
        const lost = (await sheetOf(page)).dimensions.find((d) => d.view === top && d.a.kind === "edge" && d.place.kind === "row")!.id;
        await page.evaluate((id) => {
          (window as unknown as Hooks).__halfcube.model.document.commit((doc) => ({
            ...doc,
            timeline: doc.timeline.map((step) =>
              step.id === "f1" && step.type === "sketch" ? { ...step, sketch: { ...step.sketch, points: step.sketch.points.map((p) => (p.x === 2460 ? { ...p, x: 2600 } : p)) } } : step,
            ),
            drawings: doc.drawings!.map((drawing) => ({
              ...drawing,
              sheets: drawing.sheets.map((sheet) => ({ ...sheet, dimensions: sheet.dimensions.map((d) => (d.id === id && d.a.kind === "edge" ? { ...d, a: { ...d.a, edge: "f999:gone" } } : d)) })),
            })),
          }));
        }, lost);
        await expect(page.getByTestId("drawing-confirm")).toBeVisible({ timeout: 90_000 });
        await finished(page);
        await pointerAway(page);
        await badge(page, page.getByTestId("drawing-badge"), 1, "r");
        save("zeichnung-geaendert", await capture(cdp, padded((await page.getByTestId("drawing-stage").boundingBox())!, 0)));
        await clearMarks(page);
      });

      await run("zeichnung-projektion", async () => {
        await sheetReady();
        if ((await page.getByTestId("projection-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
        await page.getByTestId("projection-select").click();
        await expect(page.getByTestId("projection-list")).toBeVisible();
        await pointerAway(page);
        save("zeichnung-projektion", await aroundAll(cdp, [page.getByTestId("tree-row-settings"), page.getByTestId("projection-select"), page.getByTestId("projection-list")], 12));
        await page.keyboard.press("Escape");
      });

      /** The sheet is shown and nothing is calculated any more; a sheet of the cut list has no dimensions to wait for. */
      const settled = async (): Promise<void> => {
        await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
        await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
      };
      /** The set of sheets one click makes for an assembly. */
      const assemblyReady = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(cabinet(lang)), rest: true });
        await page.getByTestId("drawing-button").click();
        await settled();
        await expect(page.getByTestId("sheet-tab").nth(1)).toBeVisible();
        await pointerAway(page);
      };

      /**
       * The corner of the cabinet on an A3 sheet at 1:2 with its top view, and a section through the axis of the front dowel beside it; the dowel is left whole.
       * The side reaches from -19 to 0 along x, the bottom from 0 to 200; the axis of the dowel lies at y 40, 9.5 above the ground. The automatic dimensions are taken off: the figure is about the section.
       */
      const dowelSection = async (): Promise<{ top: string; section: string }> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(cabinet(lang)), rest: true });
        await command(page, "drawing.create", {});
        await page.getByTestId("drawing-button").click();
        await finished(page);
        const id = await drawingId(page);
        for (const view of (await sheetOf(page)).views.filter((v) => v.kind !== "top")) await command(page, "drawing.view.remove", { id, view: view.id });
        await command(page, "drawing.setPaper", { id, paper: "A3", landscape: true });
        await command(page, "drawing.setScale", { id, scale: { paper: 1, model: 2 } });
        await finished(page);
        for (const dimension of (await sheetOf(page)).dimensions) await command(page, "drawing.dimension.delete", { id, dimension: dimension.id });
        const top = await viewOf("top");
        await command(page, "drawing.view.move", { id, view: top, place: { x: 85, y: 95 } });
        await command(page, "drawing.view.section", { id, view: top, points: [{ u: -35, v: 40 }, { u: 215, v: 40 }], place: { x: 230, y: 95 } });
        await command(page, "drawing.whole", { id, body: { body: "b3", path: ["i3"] }, whole: true });
        await settled();
        await pointerAway(page);
        return { top, section: await viewOf("section") };
      };

      await run("zeichnung-schnitt", async () => {
        const { top, section } = await dowelSection();
        save("zeichnung-schnitt", await aroundAll(cdp, [page.getByTestId(`sheet-view-${top}`), page.getByTestId(`sheet-view-${section}`)], 14));
      });

      await run("zeichnung-einzelheit", async () => {
        const { section } = await dowelSection();
        await command(page, "drawing.view.detail", { id: await drawingId(page), view: section, centre: { u: 0, v: 9.5 }, radius: 20, scale: { paper: 2, model: 1 }, place: { x: 345, y: 95 } });
        await settled();
        const detail = await viewOf("detail");
        await pointerAway(page);
        save("zeichnung-einzelheit", await aroundAll(cdp, [page.getByTestId(`sheet-view-${section}`), page.getByTestId(`sheet-view-${detail}`)], 24));
      });

      await run("zeichnung-blaetter", async () => {
        await assemblyReady();
        await page.getByTestId("sheet-add").click();
        await expect(page.getByTestId("sheet-add-menu")).toBeVisible();
        await pointerAway(page);
        save("zeichnung-blaetter", await aroundAll(cdp, [page.getByTestId("sheet-tab").first(), page.getByTestId("sheet-add"), page.getByTestId("sheet-add-menu")], 2));
        await page.keyboard.press("Escape");
      });

      await run("zeichnung-nummern", async () => {
        await assemblyReady();
        await expect(page.getByTestId("sheet-balloon").first()).toBeAttached();
        save("zeichnung-nummern", await sheetShot());
      });

      await run("zeichnung-stueckliste", async () => {
        await assemblyReady();
        await page.getByTestId("sheet-tab").nth(1).click();
        await settled();
        await expect(page.getByTestId("sheet-row").first()).toBeAttached();
        await pointerAway(page);
        save("zeichnung-stueckliste", await sheetShot());
      });

      // ------------------------------------------------------------ the special views, on the block with the slanted side
      const blockReady = async (): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(block(lang)), rest: true });
        await page.getByTestId("drawing-button").click();
        await finished(page);
        // The numbers of the two parts have nothing to do with what these figures show.
        const id = await drawingId(page);
        for (const balloon of (await sheetOf(page)).balloons ?? []) await command(page, "drawing.balloon.delete", { id, balloon: balloon.id });
        await settled();
        await pointerAway(page);
      };
      /** Takes a view off the sheet, so that it does not stand in the picture of another one. */
      const without = async (kind: string): Promise<void> => {
        await command(page, "drawing.view.remove", { id: await drawingId(page), view: await viewOf(kind) });
        await settled();
      };
      const pick = async (entry: string): Promise<void> => {
        await page.getByTestId("tool-drawingViews").click();
        await page.getByTestId(`drawing-views-${entry}`).click();
      };
      const boxOfId = async (testId: string) => (await page.getByTestId(testId).boundingBox())!;
      const unchosen = async (): Promise<void> => {
        for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");
        await expect(page.getByTestId("sheet-bar")).toHaveCount(0);
        await pointerAway(page);
      };
      const withBar = (view: string, pad: number) => aroundAll(cdp, [page.getByTestId(`sheet-view-${view}`), page.getByTestId("sheet-bar")], pad);

      await run("zeichnung-halbschnitt", async () => {
        await blockReady();
        const top = await boxOfId(`sheet-view-${await viewOf("top")}`), sheet = await boxOfId("drawing-paper");
        await pick("half");
        await page.mouse.click(top.x - 14, top.y + top.height * 0.5);
        await page.mouse.click(top.x + top.width + 14, top.y + top.height * 0.5);
        await page.getByTestId("drawing-finish-line").click();
        await page.mouse.click(sheet.x + sheet.width * 0.84, sheet.y + sheet.height * 0.36);
        await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.kind === "section")?.cut?.half?.keep).toBeDefined();
        await finished(page);
        await pointerAway(page);
        await expect(page.getByTestId("sheet-bar-half")).toBeChecked();
        save("zeichnung-halbschnitt", await withBar(await viewOf("section"), 24));
      });

      await run("zeichnung-ausbruch", async () => {
        await blockReady();
        const front = await viewOf("front");
        const at = await boxOfId(`sheet-view-${front}`);
        await pick("brokenOut");
        // Around the hole and the pin, a quarter in from the left.
        const [x, y, r] = [at.x + at.width * 0.26, at.y + at.height * 0.45, at.width * 0.17];
        const corners = Array.from({ length: 9 }, (_, i) => ({ x: x + Math.cos((i / 9) * 2 * Math.PI) * r * (i % 2 ? 0.85 : 1), y: y + Math.sin((i / 9) * 2 * Math.PI) * r * 1.25 }));
        for (const corner of corners) await page.mouse.click(corner.x, corner.y);
        await page.getByTestId("drawing-finish-line").click();
        await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === front)!.brokenOut?.length).toBe(1);
        await finished(page);
        await pointerAway(page);
        await expect(page.getByTestId("sheet-bar-depth")).toBeVisible();
        save("zeichnung-ausbruch", await withBar(front, 24));
      });

      await run("zeichnung-schraege", async () => {
        await blockReady();
        const front = await viewOf("front");
        const at = await boxOfId(`sheet-view-${front}`), sheet = await boxOfId("drawing-paper");
        await pick("slanted");
        await page.mouse.move(at.x + at.width * 0.75, at.y + at.height * 0.5, { steps: 3 });
        await page.mouse.click(at.x + at.width * 0.75, at.y + at.height * 0.5);
        await page.mouse.click(sheet.x + sheet.width * 0.84, sheet.y + sheet.height * 0.36);
        await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.kind === "auxiliary")?.letter).toBe("A");
        await finished(page);
        await unchosen();
        save("zeichnung-schraege", await aroundAll(cdp, [page.getByTestId(`sheet-view-${front}`), page.getByTestId(`sheet-view-${await viewOf("auxiliary")}`)], 34));
      });

      await run("zeichnung-explosion", async () => {
        await assemblyReady();
        await pick("explosion");
        await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets.some((sheet) => sheet.views.some((v) => v.explode))), { timeout: 60_000 }).toBe(true);
        await settled();
        await expect(page.getByTestId("sheet-balloon").first()).toBeAttached();
        await unchosen();
        save("zeichnung-explosion", await sheetShot());
      });

      // ------------------------------------------------------------ dimensions in a row, lines by hand, signs, the table of changes
      const byHand = async (entry: string): Promise<void> => {
        await page.getByTestId("tool-drawingByHand").click();
        await page.getByTestId(`drawing-${entry}`).click();
      };

      /** The level edges of a view; they can be picked, and so be found, only while a tool is on. */
      const edgesWithTool = async (view: string) => {
        await page.getByTestId("tool-drawingDimension").click();
        await expect(page.locator(`[data-testid="sheet-edge"][data-view="${view}"]`).first()).toBeAttached();
        const edges = await levelEdges(page, view);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("sheet-edge")).toHaveCount(0);
        return edges;
      };

      await run("zeichnung-masskette", async () => {
        await sheetReady();
        const top = await viewOf("top");
        // Only the outer sizes are in the way of the figure.
        const id = await drawingId(page);
        for (const dimension of (await sheetOf(page)).dimensions.filter((d) => d.view === top)) await command(page, "drawing.dimension.delete", { id, dimension: dimension.id });
        await settled();
        // Closer to the view, so that the rows stand clear of each other.
        await page.getByTestId(`sheet-view-${top}`).hover();
        for (let i = 0; i < 2; i++) await page.mouse.wheel(0, -240);
        await settled();
        const edges = await edgesWithTool(top);
        const lowest = edges[edges.length - 1]!;
        await byHand("hand-baseline");
        const inner = edges.filter((e) => e.width < lowest.width - 20);
        const points = [
          { x: lowest.x - lowest.width / 2, y: lowest.y },
          { x: inner[0]!.x - inner[0]!.width / 2, y: inner[0]!.y },
          { x: inner[inner.length - 1]!.x + inner[inner.length - 1]!.width / 2, y: inner[inner.length - 1]!.y },
          { x: lowest.x + lowest.width / 2, y: lowest.y },
        ];
        for (const point of points) await page.mouse.click(point.x, point.y);
        await expect(page.getByTestId("sheet-hand-picked")).toHaveCount(4);
        await page.mouse.move(lowest.x + lowest.width * 0.3, lowest.y + 56, { steps: 4 });
        await expect(page.getByTestId("sheet-hand-preview")).not.toHaveCount(0);
        const view = (await page.getByTestId(`sheet-view-${top}`).boundingBox())!;
        save("zeichnung-masskette", await capture(cdp, padded({ x: view.x, y: view.y, width: view.width, height: lowest.y - view.y + 100 }, 14)));
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
      });

      await run("zeichnung-von-hand", async () => {
        await sheetReady();
        const top = await viewOf("top");
        const id = await drawingId(page);
        for (const dimension of (await sheetOf(page)).dimensions.filter((d) => d.view === top)) await command(page, "drawing.dimension.delete", { id, dimension: dimension.id });
        await settled();
        const edges = await edgesWithTool(top);
        const upper = edges[0]!, lower = edges[edges.length - 1]!;
        await byHand("hand-centre");
        await page.mouse.click(upper.x - upper.width * 0.3, upper.y);
        await page.mouse.click(lower.x - lower.width * 0.3, lower.y);
        await expect.poll(async () => (await sheetOf(page)).centres?.length).toBe(1);
        await finished(page);
        // A frame beside the view and a line to it, drawn freely.
        const right = lower.x + lower.width / 2;
        await byHand("hand-rectangle");
        await page.mouse.click(right + 34, upper.y + 4);
        await page.mouse.click(right + 84, lower.y - 4);
        await expect.poll(async () => (await sheetOf(page)).shapes?.length).toBe(1);
        await finished(page);
        await byHand("hand-line");
        await page.mouse.click(right, upper.y);
        await page.mouse.click(right + 34, (upper.y + lower.y) / 2);
        await expect.poll(async () => (await sheetOf(page)).shapes?.length).toBe(2);
        await finished(page);
        await unchosen();
        save("zeichnung-von-hand", await capture(cdp, padded({ x: lower.x - lower.width / 2, y: upper.y - 14, width: lower.width + 90, height: lower.y - upper.y + 14 }, 30)));
      });

      await run("zeichnung-form-lage", async () => {
        await blockReady();
        await without("top");
        await without("left");
        const front = await viewOf("front");
        const id = await drawingId(page);
        for (const dimension of (await sheetOf(page)).dimensions.filter((d) => d.view === front)) await command(page, "drawing.dimension.delete", { id, dimension: dimension.id });
        await settled();
        const attach = async (kind: "datum" | "frame", side: "bottom" | "left"): Promise<void> => {
          await byHand(`symbol-${kind}`);
          const index = await outerEdge(page, front, side);
          await page.locator(`[data-testid="sheet-symbol-edge"][data-view="${front}"]`).nth(index).focus();
          await page.keyboard.press("Enter");
          await expect(page.getByTestId("sheet-symbol-card")).toBeVisible();
        };
        await attach("datum", "bottom");
        await settled();
        await page.keyboard.press("Escape");
        await attach("frame", "left");
        await page.getByTestId("symbol-sign").click();
        await page.getByTestId("symbol-sign-perpendicularity").click();
        await page.getByTestId("symbol-value").fill(words.form);
        await page.getByTestId("symbol-value").press("Enter");
        await page.getByTestId("symbol-datum-0").fill("A");
        await page.getByTestId("symbol-datum-0").press("Enter");
        await settled();
        for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
        await expect(page.getByTestId("sheet-symbol-card")).toHaveCount(0);
        await pointerAway(page);
        await expect(page.getByTestId("sheet-symbol")).toHaveCount(2);
        save("zeichnung-form-lage", await aroundAll(cdp, [page.getByTestId(`sheet-view-${front}`), page.getByTestId("sheet-symbol").first(), page.getByTestId("sheet-symbol").last()], 24));
      });

      await run("zeichnung-aenderungen", async () => {
        await sheetReady();
        // The row with number, mass and state, as the check mark at the paper switches it on.
        await command(page, "drawing.setTitle", { id: await drawingId(page), number: "" });
        await finished(page);
        await page.getByTestId("sheet-field-revision").focus();
        await page.keyboard.press("Enter");
        await page.getByTestId("sheet-revision-table").click();
        for (const [i, text] of words.changes.entries()) {
          await expect(page.getByTestId("sheet-revision-new-mark")).toHaveValue("AB"[i]!);
          await page.getByTestId("sheet-revision-new-text").fill(text);
          await page.getByTestId("sheet-revision-new-text").press("Enter");
          await expect(page.getByTestId("sheet-revision-row")).toHaveCount(i + 1);
          await finished(page);
        }
        await pointerAway(page);
        save("zeichnung-aenderungen", await aroundAll(cdp, [page.getByTestId("sheet-revisions"), page.getByTestId("sheet-field-revision")], 16));
        await page.keyboard.press("Escape");
      });

      // ------------------------------------------------------------ the newest tools, on the flange and the plate
      const sheetFor = async (doc: HalfCubeDocument): Promise<void> => {
        await openMain(app, cdp, lang, "", { doc: serializeDocument(doc), rest: true });
        await page.getByTestId("drawing-button").click();
        await finished(page);
        await pointerAway(page);
      };
      /** Takes the automatic dimensions of a view away, so that only what the figure is about stands there. */
      const bare = async (view: string): Promise<void> => {
        const id = await drawingId(page);
        for (const dimension of (await sheetOf(page)).dimensions.filter((d) => d.view === view)) await command(page, "drawing.dimension.delete", { id, dimension: dimension.id });
        await settled();
      };
      /** Lets go of whatever is chosen or switched on. */
      const letGo = async (): Promise<void> => {
        for (let i = 0; i < 3; i++) await page.keyboard.press("Escape");
        await expect(page.getByTestId("sheet-bar")).toHaveCount(0);
        await pointerAway(page);
      };
      const handTool = async (name: string): Promise<void> => {
        await page.getByTestId("tool-drawingByHand").click();
        await page.getByTestId(`drawing-hand-${name}`).click();
        await expect(page.getByTestId("drawing-hand-hint")).toBeVisible();
      };
      /** The middles of all things with this test id on the screen, left to right, then top to bottom. */
      const spots = async (testId: string): Promise<{ x: number; y: number }[]> => {
        await expect(page.getByTestId(testId).first()).toBeAttached();
        const found = await page.getByTestId(testId).evaluateAll((all) => all.map((el) => {
          const box = el.getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        }));
        return found.sort((a, b) => a.x - b.x || a.y - b.y);
      };

      await run("zeichnung-schattiert", async () => {
        await sheetFor(flange(lang));
        if (!(await sheetOf(page)).views.some((v) => v.kind === "pictorial")) {
          const sheet = (await sheetOf(page)).id;
          await command(page, "drawing.view.add", { id: await drawingId(page), sheet, kind: "pictorial" });
          await settled();
        }
        const pictorial = await viewOf("pictorial");
        await page.getByTestId(`sheet-view-${pictorial}`).focus();
        await page.keyboard.press("Enter");
        await page.getByTestId("sheet-bar-shaded").click();
        await expect(page.getByTestId("drawing-paper").locator("svg image").first()).toBeAttached({ timeout: 60_000 });
        await settled();
        await pointerAway(page);
        save("zeichnung-schattiert", await aroundAll(cdp, [page.getByTestId(`sheet-view-${pictorial}`), page.getByTestId("sheet-bar")], 24));
      });

      await run("zeichnung-knick", async () => {
        await sheetFor(flange(lang));
        // A paper with room for the section beside the view it comes from.
        await command(page, "drawing.setPaper", { id: await drawingId(page), paper: "A2", landscape: true });
        await settled();
        const top = await viewOf("top");
        await bare(top);
        const box = (await page.getByTestId(`sheet-view-${top}`).boundingBox())!;
        const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }, circle = (box.width / 2) * (60 / 80);
        await page.getByTestId("tool-drawingSection").click();
        await page.getByTestId("drawing-bend").click();
        await page.mouse.click(middle.x, box.y - 6);
        await page.mouse.click(middle.x, middle.y);
        await page.mouse.click(middle.x + circle * Math.cos(Math.PI / 6), middle.y + circle * Math.sin(Math.PI / 6));
        const paper_ = (await paper().boundingBox())!;
        await page.mouse.click(paper_.x + paper_.width * 0.75, paper_.y + paper_.height * 0.6);
        await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.kind === "section")?.cut?.bend !== undefined).toBe(true);
        await settled();
        await letGo();
        const section = await viewOf("section");
        // Below the view it comes from, so that neither covers the other.
        const mother = (await page.getByTestId(`sheet-view-${top}`).boundingBox())!;
        const at = (await page.getByTestId(`sheet-view-${section}`).boundingBox())!;
        const whole = (await paper().boundingBox())!;
        const k = whole.width / Number((await paper().locator("svg").first().getAttribute("viewBox"))!.split(" ")[2]);
        const place = { x: (mother.x + mother.width / 2 - whole.x) / k, y: (mother.y + mother.height + 24 + at.height / 2 - whole.y) / k };
        await command(page, "drawing.view.move", { id: await drawingId(page), view: section, place });
        await settled();
        await letGo();
        save("zeichnung-knick", await aroundAll(cdp, [page.getByTestId(`sheet-view-${top}`), page.getByTestId(`sheet-view-${section}`)], 30));
      });

      /** The ordinate dimensions of the plate with their table, set as a user sets them: the lower left corner, the five holes. */
      const ordinates = async (): Promise<string> => {
        await sheetFor(plate(lang));
        const top = await viewOf("top");
        await handTool("ordinate");
        const corners = await spots("sheet-coordinate-corner");
        await page.mouse.click(corners.filter((c) => c.x < corners[0]!.x + 2).at(-1)!.x, corners.filter((c) => c.x < corners[0]!.x + 2).at(-1)!.y);
        for (const hole of await spots("sheet-coordinate-hole")) await page.mouse.click(hole.x, hole.y);
        await page.getByTestId("drawing-hand-table").click();
        await page.getByTestId("drawing-hand-done").click();
        await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
        await settled();
        await letGo();
        return top;
      };

      await run("zeichnung-koordinaten", async () => {
        const top = await ordinates();
        const made = (await sheetOf(page)).dimensions.filter((d) => d.ordinate).map((d) => page.getByTestId(`sheet-dimension-${d.id}`));
        save("zeichnung-koordinaten", await aroundAll(cdp, [page.getByTestId(`sheet-view-${top}`), page.getByTestId("sheet-hand-holeTable"), ...made], 26));
      });

      await run("zeichnung-lochkreis", async () => {
        await sheetFor(plate(lang));
        const top = await viewOf("top");
        await bare(top);
        await handTool("pitch");
        const holes = await spots("sheet-coordinate-hole");
        // The hole at the far right lies beside the circle.
        for (const hole of holes.slice(0, 4)) await page.mouse.click(hole.x, hole.y);
        await page.getByTestId("drawing-hand-done").click();
        await expect.poll(async () => (await sheetOf(page)).centres?.length ?? 0).toBeGreaterThan(0);
        await settled();
        await letGo();
        save("zeichnung-lochkreis", await aroundAll(cdp, [page.getByTestId(`sheet-view-${top}`)], 30));
      });

      await run("zeichnung-aenderungsmarke", async () => {
        await sheetFor(plate(lang));
        const top = await viewOf("top");
        await bare(top);
        await command(page, "drawing.revision.add", { id: await drawingId(page), mark: "A", text: words.moved });
        await settled();
        await handTool("pitch");
        const beside = (await spots("sheet-coordinate-hole")).at(-1)!;
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await handTool("mark");
        await page.mouse.click(beside.x + 30, beside.y - 24);
        await expect.poll(async () => (await sheetOf(page)).revisionMarks?.length).toBe(1);
        await settled();
        await letGo();
        save("zeichnung-aenderungsmarke", await aroundAll(cdp, [page.getByTestId(`sheet-view-${top}`)], 30));
      });

      await run("zeichnung-vorlage", async () => {
        await sheetReady();
        await page.getByTestId("tool-drawingPaper").click();
        await page.getByTestId("sheet-template-keep").click();
        await expect(page.getByTestId("sheet-template-holds")).toBeVisible();
        await pointerAway(page);
        await badge(page, page.getByTestId("sheet-template-keep"), 1, "l");
        save("zeichnung-vorlage", await aroundAll(cdp, [page.getByTestId("tool-drawingPaper"), page.getByTestId("drawing-paper-menu")], 12));
        await clearMarks(page);
        // The template lies in the program's settings, not in the drawing of the next figure.
        await page.getByTestId("sheet-template-forget").click();
        await page.keyboard.press("Escape");
      });

      // ------------------------------------------------------------ the window "Ausgeben"
      const output = async (format: "pdf" | "outline" | "print"): Promise<void> => {
        await page.getByTestId("output-button").click();
        await page.getByTestId(`output-format-${format}`).click();
        await expect(page.getByTestId("output-dialog")).toHaveAttribute("data-format", format);
        await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 90_000 });
      };
      const outputShot = async (name: string): Promise<void> => {
        await expect(page.getByTestId("output-save")).toBeEnabled({ timeout: 90_000 });
        await pointerAway(page);
        save(name, await aroundAll(cdp, [page.getByRole("dialog")], 4));
        await page.getByTestId("output-close").click();
        await expect(page.getByTestId("output-dialog")).toHaveCount(0);
      };

      await run("zeichnung-ausgeben", async () => {
        await sheetReady();
        await output("pdf");
        await expect(page.getByTestId("output-dialog").getByTestId("sheet-svg").locator("image")).toHaveCount(1);
        await outputShot("zeichnung-ausgeben");
      });

      await run("zeichnung-kontur", async () => {
        await sheetReady();
        await output("outline");
        await page.getByTestId(`output-view-${await viewOf("top")}`).click();
        await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 90_000 });
        await outputShot("zeichnung-kontur");
      });

      await run("zeichnung-drucken", async () => {
        await sheetReady();
        await command(page, "drawing.setPaper", { id: await drawingId(page), paper: "A2", landscape: true });
        await finished(page);
        await output("print");
        await page.getByTestId("output-layout-tiled").click();
        await page.getByTestId("output-paper-A4").click();
        await expect(page.getByTestId("output-tiles")).toBeVisible();
        await outputShot("zeichnung-drucken");
      });

      // The own logo lies in the program's data folder, not in the settings of the next test.
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-tab-drawings").click();
      if (await page.getByTestId("drawing-own-logo-remove").isEnabled()) await page.getByTestId("drawing-own-logo-remove").click();
      await page.keyboard.press("Escape");
      runner.finish();
    });
  }
});
