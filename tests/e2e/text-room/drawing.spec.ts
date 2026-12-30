// The states of the drawing workspace, opened one after the other in the real program in one language and one window width, each measured for texts
// without enough room (measure.ts and scripts/i18n/text-room-measure.ts). The languages, widths and scenes come from the environment the runner sets
// (scripts/i18n/text-room-drawing.ts). A scene writes what it saw after every state, so a state that was not reached is known to be missing.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DrawingSheet, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { cutTexts, type CutText } from "../../../scripts/i18n/text-room-measure.ts";
import { slantedBlock } from "../support/drawing-block.ts";
import { plate, sectionWithHoleDistance } from "../support/drawing-fourth.ts";
import { printedSheetsPath } from "../support/electron-app.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, test } from "../support/files.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";
import { openTool } from "../support/tools.ts";
import { looseTexts, sheetTexts, tipProblem, type SheetTexts } from "./measure.ts";
import { OUTPUT, rawName, SCENES, type SceneName } from "./names.ts";

const list = (name: string, fallback: string): string[] => (process.env[name] || fallback).split(",").filter(Boolean);
const LANGS = list("HALFCUBE_TEXT_ROOM_LANGS", "de,pseudo");
const WIDTHS = list("HALFCUBE_TEXT_ROOM_WIDTHS", "960,1280").map(Number);
const WANTED = list("HALFCUBE_TEXT_ROOM_SCENES", SCENES.join(",")) as SceneName[];
const HEIGHTS: Record<number, number> = { 960: 640, 1280: 800, 1440: 900 };
const out = join(repoRoot, ...OUTPUT);

const fixture = (name: string): HalfCubeDocument => (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", `${name}.json`), "utf8")) as { document: HalfCubeDocument }).document;

interface Hooks {
  __halfcube: {
    model: {
      document: { getSnapshot(): HalfCubeDocument; commit(change: (doc: HalfCubeDocument) => HalfCubeDocument): void };
      commands: { run(id: string, params: unknown, options: unknown): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: unknown }> };
    };
  };
}

interface Seen {
  found: CutText[];
  sizes: SheetTexts["sizes"];
  shot?: string;
}
interface Raw {
  lang: string;
  width: number;
  scene: string;
  planned: string[];
  looked: Record<string, Seen>;
  tips: Record<string, number>;
  failed: string | null;
}

const two = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Everything a scene needs: the page, and the looks that are written down. */
function sceneOf(page: Page, raw: Raw) {
  const file = join(out, "raw", rawName(raw.lang, raw.width, raw.scene));
  const save = () => writeFileSync(file, JSON.stringify(raw, null, 1));
  mkdirSync(join(out, "raw"), { recursive: true });
  mkdirSync(join(out, "shots"), { recursive: true });
  save();

  /** A picture of the window with a red frame around every finding. */
  const picture = async (name: string, found: readonly CutText[]): Promise<string> => {
    const shot = `${raw.lang}-${raw.width}-${raw.scene}-${name}.png`;
    await page.evaluate((boxes) => {
      // A dialog lies above everything else, so the frames go into it when one is open.
      const into = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document.body;
      for (const b of boxes) {
        const frame = document.createElement("div");
        frame.dataset["textRoomMark"] = "";
        frame.style.cssText = `position:fixed;left:${b.x - 2}px;top:${b.y - 2}px;width:${b.width + 4}px;height:${b.height + 4}px;outline:2px solid #e00;z-index:2147483647;pointer-events:none;margin:0;padding:0;`;
        into.append(frame);
      }
    }, found.map((f) => f.box));
    await page.screenshot({ path: join(out, "shots", shot) });
    await page.evaluate(() => {
      for (const frame of document.querySelectorAll("[data-text-room-mark]")) frame.remove();
    });
    return `shots/${shot}`;
  };

  const add = async (name: string, found: CutText[], sizes: SheetTexts["sizes"]) => {
    const seen = (raw.looked[name] ??= { found: [], sizes: {} });
    const known = new Set(seen.found.map((f) => `${f.reason} ${f.place} ${f.text}`));
    const fresh = found.filter((f) => !known.has(`${f.reason} ${f.place} ${f.text}`) && known.add(`${f.reason} ${f.place} ${f.text}`));
    seen.found.push(...fresh);
    Object.assign(seen.sizes, sizes);
    // Every state of a translation keeps a picture: what is only set much smaller than in German is found later, by the runner.
    if (raw.lang !== "de" && (fresh.length > 0 || !seen.shot)) seen.shot = await picture(name, seen.found);
    save();
  };

  /** Measures the window as it stands. */
  const look = async (name: string) => {
    await page.evaluate(() => document.fonts.ready);
    await two(page);
    const html = await page.evaluate(cutTexts, 'svg[data-testid="sheet-svg"]');
    const loose = await page.evaluate(looseTexts);
    const sheet = await page.evaluate(sheetTexts);
    await add(name, [...html, ...loose, ...sheet.found], sheet.sizes);
  };

  /** Brings the pointer over every control with a tooltip below these parts and measures the tooltip. */
  const tips = async (name: string, ...scopes: string[]) => {
    await add(name, [], {});
    let count = 0;
    for (const scope of scopes) {
      const controls = page.locator(`${scope} [data-tip]:not([data-tip=""])`);
      for (let i = 0; i < (await controls.count()); i++) {
        const control = controls.nth(i);
        if (!(await control.isVisible())) continue;
        // In a list that scrolls (the tree) it is brought into sight first.
        await control.scrollIntoViewIfNeeded();
        const box = await control.boundingBox();
        if (!box || box.width < 1) continue;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await two(page);
        // What lies behind something else gets no pointer and shows no tooltip.
        if (!(await control.evaluate((el) => el.matches(":hover")))) continue;
        count++;
        const problem = await control.evaluate(tipProblem);
        if (problem) await add(name, [problem], {});
      }
    }
    raw.tips[name] = count;
    await page.mouse.move(2, 2);
    save();
  };

  return { look, tips, save };
}

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 120_000 });
  await expect(page.getByTestId("sheet-svg").first()).toBeAttached();
};

const sheetOf = (page: Page, index = 0): Promise<DrawingSheet> => page.evaluate((i) => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[i]!, index);
const viewOf = async (page: Page, kind: DrawingView["kind"]): Promise<DrawingView> => (await sheetOf(page)).views.find((v) => v.kind === kind)!;

const run = async (page: Page, id: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
  const answer = await page.evaluate(([name, values]) => (window as unknown as Hooks).__halfcube.model.commands.run(name, values, { source: "ui" }), [id, params] as const);
  expect(answer, `${id} ${JSON.stringify(params)}`).toMatchObject({ ok: true });
  return answer.result ?? {};
};

/** Where a place of the paper, in mm, lies on the screen. */
const onPaper = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.getByTestId("drawing-paper").locator("svg").first().evaluate((svg: SVGSVGElement, at) => {
    const box = svg.getBoundingClientRect(), k = box.width / svg.viewBox.baseVal.width;
    return { x: box.x + at.x * k, y: box.y + at.y * k };
  }, { x, y });

const boxOf = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

/** A point on the drawn piece of a cutting line, this far along it. */
const onPiece = (page: Page, testId: string, part: number): Promise<{ x: number; y: number }> =>
  page.getByTestId(testId).locator("path").last().evaluate((path: SVGPathElement, at) => {
    const point = path.getPointAtLength(path.getTotalLength() * at).matrixTransform(path.getScreenCTM()!);
    return { x: point.x, y: point.y };
  }, part);

const edgesOf = (page: Page, view: string): Promise<{ x: number; y: number; width: number; height: number }[]> =>
  page.getByTestId("sheet-edit").evaluate((svg, id) => [...svg.querySelectorAll(`[data-testid="sheet-edge"][data-view="${id}"]`)].map((g) => {
    const box = g.getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
  }), view);

/** Chooses a thing of the sheet with the keyboard, which works wherever it lies. */
const choose = async (page: Page, testId: string) => {
  await page.getByTestId(testId).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-bar")).toBeVisible();
};

const escape = async (page: Page, times = 1) => {
  for (let i = 0; i < times; i++) await page.keyboard.press("Escape");
};

const spoken = (page: Page) => expect(page.getByTestId("status-message")).not.toBeEmpty();

const settingsRow = async (page: Page) => {
  if ((await page.getByTestId("projection-select").count()) === 0) await page.getByTestId("tree-row-settings").click();
  await expect(page.getByTestId("projection-select")).toBeVisible();
};

/** The context menu of the drawing in the tree; a row still scrolling into sight would close it again. */
const drawingMenu = async (page: Page) => {
  if ((await page.getByTestId("drawing-name").count()) === 0) await page.getByTestId("tree-row-drawings").click();
  await page.getByTestId("drawing-name").scrollIntoViewIfNeeded();
  await two(page);
  await page.getByTestId("drawing-name").click({ button: "right" });
  await expect(page.getByTestId("drawing-menu")).toBeVisible();
};

/** To the modelling workspace, where the model can be changed. */
const toDesign = async (page: Page) => {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-design").click();
};

type Look = ReturnType<typeof sceneOf>;
type Files = { path: (name: string) => string; answerSave: (path: string | null) => Promise<void>; answerOpen: (path: string | null) => Promise<void> };
interface Context {
  page: Page;
  look: Look["look"];
  tips: Look["tips"];
  files: Files;
  app: AppUnderTest;
  /** Opens the program with a document made in the test; goes on to the finished sheet. */
  startWith: (document: HalfCubeDocument, bodies: number) => Promise<void>;
  /** Opens the program with this document; `draw` goes on to the finished sheet. */
  start: (document: string, bodies: number, draw?: boolean) => Promise<void>;
}

const toDrawing = async (page: Page) => {
  await page.getByTestId("drawing-button").click();
  await finished(page);
};

const SCENE: Record<SceneName, { looks: string[]; run: (c: Context) => Promise<void> }> = {
  assembly: {
    looks: ["button-tip", "sheet-1", "tips-toolbar", "tips-stage", "tips-tree", "paper-menu", "scale-menu", "views-menu", "way-menu", "group-menus", "workspace-menu", "sheet-2", "sheet-3", "sheet-4", "sheet-5"],
    run: async ({ page, look, tips, start }) => {
      await start("cabinet-corner", 3, false);
      await tips("button-tip", 'div:has(> .hc-tip > [data-testid="drawing-button"])');
      await toDrawing(page);
      await look("sheet-1");
      await tips("tips-toolbar", '[data-testid="tool-row"]');
      await tips("tips-stage", '[data-testid="drawing-stage"]', '[data-testid="sheet-tabs"]');
      await tips("tips-tree", "aside");
      // A menu that does not open is told at the end; the states after it are looked at all the same.
      const shut: string[] = [];
      for (const [menu, group, tool] of [["paper-menu", "sheet", "drawingPaper"], ["scale-menu", "sheet", "drawingScale"], ["views-menu", "sheet", "drawingViews"], ["way-menu", "measures", "drawingAuto"]] as const) {
        await openTool(page, group, tool);
        const open = await page.getByTestId(`drawing-${menu}`).waitFor({ timeout: 5000 }).then(() => true, () => false);
        if (!open) shut.push(`drawing-${menu} does not open from ${(await page.getByTestId(`tool-${tool}`).count()) === 0 ? "the menu of its group (the tool has no button at this width)" : "its button"}`);
        else await look(menu);
        await escape(page);
        await expect(page.getByTestId(`drawing-${menu}`)).toHaveCount(0);
      }
      const groups = page.locator('[data-testid^="toolgroup-"][data-testid$="-menu"]');
      await look("group-menus");
      for (let i = 0; i < (await groups.count()); i++) {
        await groups.nth(i).click();
        await expect(page.getByRole("menu").first()).toBeVisible();
        await look("group-menus");
        await escape(page);
        await expect(page.getByRole("menu")).toHaveCount(0);
      }
      await page.getByTestId("workspace-button").click();
      await look("workspace-menu");
      await escape(page);
      const tabs = page.getByTestId("sheet-tab");
      await expect(tabs).toHaveCount(5);
      for (let i = 1; i < 5; i++) {
        await tabs.nth(i).click();
        await finished(page);
        await look(`sheet-${i + 1}`);
      }
      expect(shut, shut.join("; ")).toEqual([]);
    },
  },

  tabs: {
    looks: ["plus-menu", "tab-menu", "tab-rename", "balloon-bar", "delete-sheet", "row-bar", "left-out"],
    run: async ({ page, look, start }) => {
      await start("cabinet-corner", 3);
      const tabs = page.getByTestId("sheet-tab");
      await page.getByTestId("sheet-add").click();
      await expect(page.getByTestId("sheet-add-menu")).toBeVisible();
      await look("plus-menu");
      await escape(page);
      // Gone before the next step: a menu hands the focus back as it closes.
      await expect(page.getByTestId("sheet-add-menu")).toHaveCount(0);
      await tabs.nth(1).click({ button: "right" });
      await expect(page.getByTestId("sheet-menu")).toBeVisible();
      await look("tab-menu");
      await escape(page);
      // The menu hands the focus back to its tab one frame after it closed; only then may the next tab take it.
      await expect(page.getByTestId("sheet-menu")).toHaveCount(0);
      await expect(tabs.nth(1)).toBeFocused();
      await tabs.nth(0).focus();
      await page.keyboard.press("F2");
      await expect(page.getByTestId("sheet-rename")).toBeVisible();
      await look("tab-rename");
      await escape(page);
      await page.getByTestId("sheet-balloon").first().click();
      await expect(page.getByTestId("sheet-balloon-bar")).toBeVisible();
      await look("balloon-bar");
      await escape(page);
      await tabs.nth(4).focus();
      await page.keyboard.press("Delete");
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await look("delete-sheet");
      await escape(page);
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await tabs.nth(1).click();
      await finished(page);
      await page.getByTestId("sheet-row-hit").first().click();
      await expect(page.getByTestId("sheet-row-bar")).toBeVisible();
      await look("row-bar");
      await page.getByTestId("sheet-row-off").click();
      await expect(page.getByTestId("drawing-left-out")).toBeVisible();
      await look("left-out");
    },
  },

  output: {
    looks: ["output-tips", "pdf", "pdf-all", "pdf-saved", "save-failed", "dxf", "dxf-plain", "outline", "outline-options", "svg", "svg-all", "png", "png-600", "existing", "saved-many", "partly", "stopped"],
    run: async ({ page, look, tips, files, start }) => {
      await start("cabinet-corner", 3);
      await tips("output-tips", '[data-testid="tool-row"]');
      const window_ = page.getByTestId("output-dialog");
      const open = async () => {
        await page.getByTestId("output-button").click();
        await expect(window_).toBeVisible();
      };
      const format = async (of: string) => {
        await page.getByTestId(`output-format-${of}`).click();
        await expect(window_).toHaveAttribute("data-format", of);
        await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 120_000 });
      };
      const close = async () => {
        await page.getByTestId("output-close").click();
        await expect(window_).toHaveCount(0);
      };
      await open();
      await format("pdf");
      await look("pdf");
      await page.getByTestId("output-next").click();
      await look("pdf-all");
      await files.answerSave(files.path("sheets.pdf"));
      await page.getByTestId("output-save").click();
      await expect(page.getByTestId("output-saved")).toBeVisible({ timeout: 90_000 });
      await look("pdf-saved");
      await page.getByTestId("output-done").click();

      await open();
      await files.answerSave(files.path(join("no-such-folder", "sheets.pdf")));
      await expect(page.getByTestId("output-save")).toBeEnabled({ timeout: 120_000 });
      await page.getByTestId("output-save").click();
      await expect(page.getByTestId("output-failure")).toBeVisible({ timeout: 90_000 });
      await look("save-failed");
      await format("dxf");
      await look("dxf");
      await page.getByTestId("output-plain").check();
      await look("dxf-plain");
      await format("outline");
      await look("outline");
      await page.getByTestId("output-hidden").click();
      await page.getByTestId("output-smooth").click();
      const views = window_.locator('[data-testid^="output-view-"]');
      for (let i = 0; i < (await views.count()); i++) {
        await views.nth(i).click();
        await look("outline-options");
      }
      await format("svg");
      await look("svg");
      await page.getByTestId("output-all").check();
      await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 120_000 });
      await look("svg-all");
      await format("png");
      await look("png");
      await page.getByTestId("output-dpi-600").click();
      await look("png-600");

      // Several files: saved once, so that they are there the second time, and then one of them cannot be written.
      const folder = files.path("sheets");
      mkdirSync(folder);
      const severalInto = async () => {
        await format("svg");
        await page.getByTestId("output-all").check();
        await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 120_000 });
        await files.answerOpen(folder);
        await page.getByTestId("output-save").click();
      };
      await severalInto();
      await expect(page.getByTestId("output-saved")).toBeVisible({ timeout: 120_000 });
      await page.getByTestId("output-done").click();
      // A folder takes the place of one file: the program finds something there, and cannot write it. The word for the sheet in the name is the language's own.
      const made = readdirSync(folder).find((file) => file.endsWith(" 2.svg"))!;
      rmSync(join(folder, made));
      mkdirSync(join(folder, made));
      await open();
      await severalInto();
      await expect(page.getByTestId("output-existing")).toBeVisible({ timeout: 120_000 });
      await look("existing");
      await page.getByRole("alertdialog").getByRole("button").last().click();
      await expect(window_).toHaveAttribute("data-stage", "partly", { timeout: 120_000 });
      await look("partly");
      const clean = files.path("clean");
      mkdirSync(clean);
      await files.answerOpen(clean);
      await page.getByTestId("output-save").click();
      await expect(page.getByTestId("output-saved")).toBeVisible({ timeout: 120_000 });
      await look("saved-many");
      await page.getByTestId("output-done").click();

      // Stopped while a large picture is written.
      await open();
      await format("png");
      await page.getByTestId("output-dpi-600").click();
      await page.evaluate(() => {
        const observer = new MutationObserver(() => {
          const bar = document.querySelector('[data-testid="output-dialog"][data-stage="working"] [role="progressbar"]');
          if (!bar || Number(bar.getAttribute("aria-valuenow")) < 1) return;
          observer.disconnect();
          document.querySelector<HTMLButtonElement>('[data-testid="output-cancel"]')!.click();
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true });
      });
      await page.getByTestId("output-save").click();
      await expect(window_).toHaveAttribute("data-stage", "stopped", { timeout: 90_000 });
      await look("stopped");
      await close();
    },
  },

  print: {
    looks: ["print-real", "print-tiled", "print-reduced", "print-failed", "printed"],
    run: async ({ page, look, app, start }) => {
      await start("cabinet-corner", 3);
      const printed = await printedSheetsPath(app.electron);
      const window_ = page.getByTestId("output-dialog");
      await page.getByTestId("output-button").click();
      await page.getByTestId("output-format-print").click();
      await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 120_000 });
      await look("print-real");
      await page.getByTestId("output-layout-tiled").click();
      await page.getByTestId("output-paper-A4").click();
      await look("print-tiled");
      await page.getByTestId("output-layout-reduced").click();
      await look("print-reduced");
      // A folder in the place of what printing writes makes the print job fail.
      rmSync(printed, { recursive: true, force: true });
      mkdirSync(printed);
      try {
        await page.getByTestId("output-save").click();
        await expect(page.getByTestId("output-as-pdf")).toBeVisible({ timeout: 90_000 });
        await look("print-failed");
      } finally {
        rmSync(printed, { recursive: true, force: true });
      }
      await page.getByTestId("output-save").click();
      await expect(window_).toHaveAttribute("data-stage", "printed", { timeout: 90_000 });
      await look("printed");
    },
  },

  views: {
    looks: ["bar-front", "bar-top", "bar-pictorial", "bar-dimension", "bar-dimension-more", "dim-first", "dim-second", "dim-place", "dim-on-pictorial", "sight-hint", "sight-set", "grain", "bar-grain", "note-editor", "note-editor-long", "note-attach", "callout", "bar-callout"],
    run: async ({ page, look, start }) => {
      await start("cabinet-corner", 3);
      const front = await viewOf(page, "front"), top = await viewOf(page, "top");
      const pictorial = (await sheetOf(page)).views.find((v) => v.kind === "pictorial");
      await choose(page, `sheet-view-${front.id}`);
      await look("bar-front");
      await escape(page);
      await choose(page, `sheet-view-${top.id}`);
      await look("bar-top");
      await escape(page);
      if (pictorial) await choose(page, `sheet-view-${pictorial.id}`);
      await look("bar-pictorial");
      await escape(page);
      const dimension = (await sheetOf(page)).dimensions[0]!;
      await choose(page, `sheet-dimension-${dimension.id}`);
      await look("bar-dimension");
      await page.getByTestId("sheet-bar-more").click();
      await expect(page.getByTestId("sheet-bar-texts")).toBeVisible();
      await look("bar-dimension-more");
      await escape(page, 2);

      await openTool(page, "measures", "drawingDimension");
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("dim-first");
      const level = (await edgesOf(page, top.id)).filter((e) => e.height < 2 && e.width > 30).sort((a, b) => a.y - b.y);
      await page.mouse.click(level[0]!.x, level[0]!.y);
      await look("dim-second");
      await page.mouse.click(level.at(-1)!.x, level.at(-1)!.y);
      await look("dim-place");
      await escape(page);
      if (pictorial) {
        const area = await boxOf(page, `sheet-view-${pictorial.id}`);
        await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
        await spoken(page);
      }
      await look("dim-on-pictorial");
      await escape(page, 2);

      await openTool(page, "marks", "drawingSight");
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("sight-hint");
      const edge = (await edgesOf(page, top.id)).filter((e) => e.height < 2 && e.width > 30)[0]!;
      await page.mouse.click(edge.x, edge.y);
      await finished(page);
      await look("sight-set");
      await escape(page);

      await openTool(page, "marks", "drawingGrain");
      await finished(page);
      await look("grain");
      const sign = page.locator('[data-testid="sheet-sign-grain"]').first();
      await sign.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-bar")).toBeVisible();
      await look("bar-grain");
      await escape(page);

      await openTool(page, "marks", "drawingNote");
      await expect(page.getByTestId("sheet-text")).toBeVisible();
      await look("note-editor");
      await page.getByTestId("sheet-text").fill("Alle Kanten brechen und vor dem Verleimen trocken zusammenstecken, dann erst bohren. ".repeat(2).trim());
      await look("note-editor-long");
      await page.getByTestId("sheet-text").fill("Kante brechen");
      await page.getByTestId("sheet-text-attach").click();
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("note-attach");
      await page.getByTestId("sheet-attach-edge").first().focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-callout")).toHaveCount(1);
      await finished(page);
      await look("callout");
      await page.getByTestId("sheet-callout-text").first().focus();
      await page.keyboard.press("Enter");
      await look("bar-callout");
    },
  },

  special: {
    looks: ["outline-hint", "outline-corner", "bar-broken-out", "depth-edge-hint", "break-hint", "bar-breaks", "slanted-hint", "slanted-place", "bar-auxiliary", "half-hint", "bar-half", "bar-half-more", "half-axis-hint", "bar-exploded", "bar-exploded-more"],
    run: async ({ page, look, startWith }) => {
      await startWith(slantedBlock(), 2);
      const front = await viewOf(page, "front"), top = await viewOf(page, "top");
      const at = await boxOf(page, `sheet-view-${front.id}`), over = await boxOf(page, `sheet-view-${top.id}`);
      const pick = async (entry: string) => {
        await openTool(page, "sheet", "drawingViews");
        await page.getByTestId(`drawing-views-${entry}`).click();
      };
      const undoAll = async (steps: number) => {
        await escape(page, 3);
        for (let i = 0; i < steps; i++) await run(page, "edit.undo");
        await finished(page);
      };
      await pick("brokenOut");
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("outline-hint");
      const [cx, cy, r] = [at.x + at.width * 0.26, at.y + at.height * 0.4, at.width * 0.15];
      await page.mouse.click(cx - r, cy - r);
      await page.mouse.click(cx + r, cy - r);
      await page.mouse.click(cx + r, cy + r);
      await look("outline-corner");
      await page.getByTestId("drawing-finish-line").click();
      await expect.poll(async () => (await viewOf(page, "front")).brokenOut?.length).toBe(1);
      await finished(page);
      await expect(page.getByTestId("sheet-bar-depth")).toBeVisible();
      await look("bar-broken-out");
      await page.getByTestId("sheet-bar-depth-edge").click();
      await look("depth-edge-hint");
      await undoAll(1);

      await pick("breaks");
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("break-hint");
      await page.mouse.click(at.x + at.width * 0.55, at.y + at.height * 0.7);
      await page.mouse.click(at.x + at.width * 0.65, at.y + at.height * 0.7);
      await expect.poll(async () => (await viewOf(page, "front")).shorten?.axis).toBe("horizontal");
      await finished(page);
      await expect(page.getByTestId("sheet-bar-breaks")).toBeVisible();
      await look("bar-breaks");
      await undoAll(1);

      await pick("slanted");
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("slanted-hint");
      await page.mouse.move(at.x + at.width * 0.75, at.y + at.height * 0.5, { steps: 3 });
      await page.mouse.click(at.x + at.width * 0.75, at.y + at.height * 0.5);
      const paper = await boxOf(page, "drawing-paper");
      const free = { x: paper.x + paper.width * 0.86, y: paper.y + paper.height * 0.4 };
      await page.mouse.move(free.x, free.y, { steps: 4 });
      await look("slanted-place");
      await page.mouse.click(free.x, free.y);
      await expect.poll(async () => (await viewOf(page, "auxiliary"))?.letter).toBe("A");
      await finished(page);
      if (!(await page.getByTestId("sheet-bar").isVisible())) await choose(page, `sheet-view-${(await viewOf(page, "auxiliary")).id}`);
      await look("bar-auxiliary");
      await undoAll(1);

      await pick("half");
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("half-hint");
      await page.mouse.click(over.x - 14, over.y + over.height * 0.5);
      await page.mouse.click(over.x + over.width + 14, over.y + over.height * 0.5);
      await page.getByTestId("drawing-finish-line").click();
      await page.mouse.click(free.x, free.y);
      await expect.poll(async () => (await viewOf(page, "section"))?.cut?.half?.keep).toBeDefined();
      await finished(page);
      await look("bar-half");
      await page.getByTestId("sheet-bar-more").click();
      await look("bar-half-more");
      await page.getByTestId("sheet-bar-half-axis").click();
      await look("half-axis-hint");
      await undoAll(1);

      await pick("explosion");
      await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets.some((sheet) => sheet.views.some((v) => v.explode))), { timeout: 60_000 }).toBe(true);
      await finished(page);
      await expect(page.getByTestId("sheet-bar-explode")).toBeVisible();
      await look("bar-exploded");
      await page.getByTestId("sheet-bar-more").click();
      await look("bar-exploded-more");
    },
  },

  tolerance: {
    looks: ["card-none", "card-even", "card-even-bad", "card-rounded", "card-deviations", "card-limits", "card-fit-choose", "card-classes", "card-class-bad", "card-fit", "card-partners", "card-fit-pair", "card-more", "copy-bar", "copy-target"],
    run: async ({ page, look, start }) => {
      await start("bracket", 1);
      const sheet = await sheetOf(page);
      const round = sheet.dimensions.find((d) => d.kind === "diameter")!;
      const other = sheet.dimensions.find((d) => d.kind === "distance")!;
      await choose(page, `sheet-dimension-${round.id}`);
      await look("card-none");
      await page.getByTestId("tol-kind-even").click();
      await look("card-even");
      await page.getByTestId("tol-value").fill("abc");
      await page.getByTestId("tol-value").press("Enter");
      await look("card-even-bad");
      await page.getByTestId("tol-value").fill("0,0004");
      await page.getByTestId("tol-value").press("Enter");
      await finished(page);
      await look("card-rounded");
      await page.getByTestId("tol-kind-deviations").click();
      await look("card-deviations");
      await page.getByTestId("tol-kind-limits").click();
      await look("card-limits");
      await page.getByTestId("tol-kind-fit").click();
      await look("card-fit-choose");
      await page.getByTestId("tol-class").click();
      await expect(page.getByTestId("tol-classes")).toBeVisible();
      await look("card-classes");
      await page.getByTestId("tol-class-other").fill("zz9");
      await page.getByTestId("tol-class-other").press("Enter");
      await look("card-class-bad");
      const classes = page.getByTestId("tol-classes").locator('button[data-testid^="tol-class-"]:not([data-testid="tol-class-without"])');
      await classes.first().click();
      await finished(page);
      await look("card-fit");
      await page.getByTestId("tol-partner").click();
      await expect(page.getByTestId("tol-classes")).toBeVisible();
      await look("card-partners");
      await classes.first().click();
      await finished(page);
      await look("card-fit-pair");
      await page.getByTestId("sheet-bar-more").click();
      await expect(page.getByTestId("sheet-bar-texts")).toBeVisible();
      await look("card-more");
      await page.getByTestId("sheet-bar-copy").click();
      await expect(page.getByTestId("tol-copy-done")).toBeVisible();
      await look("copy-bar");
      await page.getByTestId(`sheet-dimension-${other.id}`).focus();
      await page.keyboard.press("Enter");
      await finished(page);
      await look("copy-target");
    },
  },

  setup: {
    looks: ["paper-more", "paper-own-bad", "paper-stamp", "scale-bad", "field-number", "field-mass", "field-revision", "revisions", "revisions-missing", "revisions-row", "tolerance-value-bad", "tolerance-iso"],
    run: async ({ page, look, start }) => {
      await start("bracket", 1);
      await openTool(page, "sheet", "drawingPaper");
      await page.getByTestId("sheet-paper-more").click();
      await look("paper-more");
      await page.getByTestId("sheet-paper-width").fill("9");
      await page.getByTestId("sheet-paper-height").fill("9000000");
      await look("paper-own-bad");
      if (!(await page.getByTestId("sheet-paper-stamp").isChecked())) await page.getByTestId("sheet-paper-stamp").click();
      await finished(page);
      if ((await page.getByTestId("drawing-paper-menu").count()) === 0) await openTool(page, "sheet", "drawingPaper");
      await look("paper-stamp");
      await escape(page);
      await openTool(page, "sheet", "drawingScale");
      await page.getByTestId("sheet-scale-paperSide").fill("0");
      await page.getByTestId("sheet-scale-modelSide").fill("x");
      await look("scale-bad");
      await escape(page);
      await finished(page);
      const field = async (name: string) => {
        await page.getByTestId(`sheet-field-${name}`).focus();
        await page.keyboard.press("Enter");
      };
      /** The focus goes back to the field a frame after its window closed; the next field is taken after that. */
      const back = async (name: string, card: string) => {
        await expect(page.getByTestId(card)).toHaveCount(0);
        await expect(page.getByTestId(`sheet-field-${name}`)).toBeFocused();
      };
      await field("number");
      await expect(page.getByTestId("sheet-card-number")).toBeVisible();
      await look("field-number");
      await escape(page);
      await back("number", "sheet-card-number");
      await field("mass");
      await expect(page.getByTestId("sheet-card-mass")).toBeVisible();
      await page.getByTestId("sheet-mass").click();
      await finished(page);
      await look("field-mass");
      await escape(page);
      await back("mass", "sheet-card-mass");
      await field("revision");
      await expect(page.getByTestId("sheet-card-revision")).toBeVisible();
      await look("field-revision");
      await page.getByTestId("sheet-revision-table").click();
      await expect(page.getByTestId("sheet-revisions")).toBeVisible();
      await look("revisions");
      // Rows are added with the key: where the window stands is the business of the suite (drawing-setup), not of this check.
      await page.getByTestId("sheet-revision-new-text").press("Enter");
      await look("revisions-missing");
      await page.getByTestId("sheet-revision-new-mark").fill("A");
      await page.getByTestId("sheet-revision-new-text").fill("Bohrungen um 2 mm versetzt und Kanten neu gebrochen");
      await page.getByTestId("sheet-revision-new-text").press("Enter");
      await expect(page.getByTestId("sheet-revision-row")).toHaveCount(1);
      await finished(page);
      await look("revisions-row");
      await escape(page);
      await back("revisions", "sheet-revisions");
      await field("tolerance");
      await expect(page.getByTestId("sheet-tolerance")).toBeVisible();
      await page.getByTestId("sheet-tolerance-even").fill("abc");
      await look("tolerance-value-bad");
      await page.getByTestId("sheet-tolerance-grade-m").click();
      await finished(page);
      await back("tolerance", "sheet-tolerance");
      await field("tolerance");
      await look("tolerance-iso");
    },
  },

  byhand: {
    looks: ["hand-menu", "picture-dialog", "picture-failure", "picture-bar", "picture-width-bad", "line-start", "line-end", "shape-bar", "centre-first", "centre-second", "chain-points", "chain-place", "baseline-points"],
    run: async ({ page, look, start }) => {
      await start("worktop", 1);
      const tool = async (entry: string) => {
        await openTool(page, "marks", "drawingByHand");
        await page.getByTestId(`drawing-${entry}`).click();
      };
      await openTool(page, "marks", "drawingByHand");
      await expect(page.getByTestId("drawing-hand-menu")).toBeVisible();
      await look("hand-menu");
      await page.getByTestId("drawing-hand-picture").click();
      await expect(page.getByTestId("sheet-picture-dialog")).toBeVisible();
      await look("picture-dialog");
      await page.getByTestId("sheet-picture-input").setInputFiles({ name: "bild.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
      await expect(page.getByTestId("sheet-picture-failure")).toBeVisible();
      await look("picture-failure");
      const png = Buffer.from(
        await page.evaluate(async () => {
          const canvas = new OffscreenCanvas(400, 240);
          const g = canvas.getContext("2d")!;
          g.fillStyle = "#1f5aa6";
          g.fillRect(20, 20, 360, 200);
          return [...new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer())];
        }),
      );
      await page.getByTestId("sheet-picture-input").setInputFiles({ name: "bild.png", mimeType: "image/png", buffer: png });
      await expect(page.getByTestId("sheet-hand-bar")).toBeVisible();
      await finished(page);
      await look("picture-bar");
      await page.getByTestId("sheet-hand-width").fill("2");
      await look("picture-width-bad");
      await page.getByTestId("sheet-hand-delete").click();

      const paper = await boxOf(page, "drawing-paper");
      const point = (x: number, y: number) => ({ x: paper.x + paper.width * x, y: paper.y + paper.height * y });
      await tool("hand-rectangle");
      await look("line-start");
      await page.mouse.click(point(0.62, 0.6).x, point(0.62, 0.6).y);
      await page.mouse.move(point(0.74, 0.7).x, point(0.74, 0.7).y, { steps: 3 });
      await look("line-end");
      await page.mouse.click(point(0.74, 0.7).x, point(0.74, 0.7).y);
      await expect.poll(async () => (await sheetOf(page)).shapes?.length).toBe(1);
      await finished(page);
      await escape(page, 2);
      await page.getByTestId("sheet-hand-shape").focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-hand-bar")).toBeVisible();
      await look("shape-bar");
      await escape(page);

      await tool("hand-centre");
      await look("centre-first");
      // The first straight edge the arrows find is taken.
      const hint = page.getByTestId("drawing-hand-hint");
      const before = await hint.innerText();
      for (const key of ["ArrowLeft", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "ArrowRight", "ArrowDown"]) {
        await page.keyboard.press(key);
        await page.keyboard.press("Enter");
        if ((await hint.innerText()) !== before) break;
      }
      await look("centre-second");
      await escape(page, 2);

      await tool("hand-chain");
      const picked = page.getByTestId("sheet-hand-picked");
      const ring = page.getByTestId("sheet-hand-snap");
      const keys = ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"];
      for (let tries = 0; (await picked.count()) < 3 && tries < 40; tries++) {
        await page.keyboard.press(keys[(tries % 7) % 4]!);
        if ((await ring.count()) === 0) continue;
        const where = `${await ring.getAttribute("cx")} ${await ring.getAttribute("cy")}`;
        const taken = await picked.evaluateAll((all) => all.map((c) => `${c.getAttribute("cx")} ${c.getAttribute("cy")}`));
        if (!taken.includes(where)) await page.keyboard.press("Enter");
      }
      await look("chain-points");
      for (let i = 0; i < 12 && ((await page.getByTestId("sheet-hand-preview").count()) === 0 || (await ring.count()) > 0); i++) await page.keyboard.press("Shift+ArrowDown");
      await look("chain-place");
      await escape(page, 2);
      await tool("hand-baseline");
      await look("baseline-points");
    },
  },

  symbols: {
    looks: ["edge-hint", "datum-card", "frame-empty", "sign-menu", "frame-hint", "datum-bad", "surface-card", "surface-value-bad", "surface-text", "symbol-lost"],
    run: async ({ page, look, start }) => {
      await start("bracket", 1);
      const front = await viewOf(page, "front");
      const attach = async (kind: string, index: number) => {
        await openTool(page, "marks", "drawingByHand");
        await page.getByTestId(`drawing-symbol-${kind}`).click();
        const edge = page.locator(`[data-testid="sheet-symbol-edge"][data-view="${front.id}"]`).nth(index);
        await edge.focus();
        if (kind === "datum" && index === 0) await look("edge-hint");
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("sheet-symbol-card")).toBeVisible();
      };
      await attach("datum", 0);
      await finished(page);
      await look("datum-card");
      await escape(page);
      await attach("frame", 1);
      await look("frame-empty");
      await page.getByTestId("symbol-sign").click();
      await look("sign-menu");
      await page.getByTestId("symbol-sign-perpendicularity").click();
      await page.getByTestId("symbol-value").fill("0,02");
      await page.getByTestId("symbol-value").press("Enter");
      await finished(page);
      await look("frame-hint");
      await page.getByTestId("symbol-datum-0").fill("7");
      await page.getByTestId("symbol-datum-0").press("Enter");
      await look("datum-bad");
      await escape(page, 2);
      await attach("surface", 2);
      await look("surface-card");
      await page.getByTestId("symbol-roughness").fill("abc");
      await page.getByTestId("symbol-roughness").press("Enter");
      await look("surface-value-bad");
      await page.getByTestId("symbol-text").click();
      await page.getByTestId("symbol-words").fill("geschliffen");
      await page.getByTestId("symbol-words").press("Enter");
      await finished(page);
      await look("surface-text");
      await escape(page, 2);
      // The edge of the first sign is then not there any more.
      await page.evaluate(() => {
        (window as unknown as Hooks).__halfcube.model.document.commit((doc) => ({
          ...doc,
          drawings: doc.drawings!.map((drawing) => ({
            ...drawing,
            sheets: drawing.sheets.map((sheet) => ({ ...sheet, symbols: (sheet.symbols ?? []).map((symbol, i) => (i === 0 && symbol.spot.kind === "edge" ? { ...symbol, spot: { ...symbol.spot, edge: "f999:gone" } } : symbol)) })),
          })),
        }));
      });
      await finished(page);
      const lost = page.locator('[data-testid="sheet-symbol"][data-state="lost"]');
      await lost.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("symbol-lost")).toBeVisible();
      await look("symbol-lost");
    },
  },

  section: {
    looks: ["section-start", "section-refused-no-view", "section-end", "section-more", "section-place", "section-placed", "section-refused-beside", "bar-section-view", "bar-cut-line", "bar-cut-line-more", "section-refused-letter", "section-step-hint", "bar-cut-face", "section-kept-message", "bar-kept", "section-refused-letter-taken"],
    run: async ({ page, look, start }) => {
      await start("cabinet-corner", 3);
      const top = await viewOf(page, "top");
      const box = await boxOf(page, `sheet-view-${top.id}`);
      const level = box.y + box.height * 0.8;
      const hint = page.getByTestId("drawing-hint");
      await openTool(page, "sheet", "drawingSection");
      await expect(hint).toBeVisible();
      await look("section-start");
      // Far from every view, and below the hint, which is taller in the long languages.
      const far = await onPaper(page, 405, 110);
      await page.mouse.click(far.x, far.y);
      await spoken(page);
      await look("section-refused-no-view");
      await page.mouse.click(box.x - 12, level);
      await page.mouse.move(box.x + box.width * 0.6, level);
      await look("section-end");
      await page.mouse.click(box.x + box.width + 12, level);
      await expect(page.getByTestId("drawing-finish-line")).toBeVisible();
      await look("section-more");
      await page.getByTestId("drawing-finish-line").click();
      await look("section-place");
      const free = await onPaper(page, 330, 170);
      await page.mouse.click(free.x, free.y);
      await expect.poll(async () => (await viewOf(page, "section"))?.letter).toBe("A");
      await finished(page);
      await look("section-placed");

      // A line beside the part.
      await openTool(page, "sheet", "drawingSection");
      await page.mouse.click(box.x - 10, box.y + box.height * 0.2);
      await page.mouse.click(box.x - 10, box.y + box.height * 0.6);
      if (await page.getByTestId("drawing-finish-line").isVisible()) await page.getByTestId("drawing-finish-line").click();
      await spoken(page);
      await look("section-refused-beside");
      await escape(page, 3);

      const section = await viewOf(page, "section");
      await choose(page, `sheet-view-${section.id}`);
      await look("bar-section-view");
      await escape(page);
      const grab = await onPiece(page, `sheet-cut-${section.id}-0`, 0.7);
      await page.mouse.click(grab.x, grab.y);
      await expect(page.getByTestId("sheet-bar-flip")).toBeVisible();
      await look("bar-cut-line");
      await page.getByTestId("sheet-bar-more").click();
      await look("bar-cut-line-more");
      await page.getByTestId("sheet-bar-letter").fill("7");
      await page.getByTestId("sheet-bar-letter").press("Enter");
      await spoken(page);
      await look("section-refused-letter");
      await page.getByTestId("sheet-bar-step").click();
      await expect(hint).toBeVisible();
      await look("section-step-hint");
      await escape(page, 2);

      const face = page.locator(`[data-testid^="sheet-hatch-${section.id}-"]`).first();
      await face.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-bar-keep")).toBeVisible();
      await look("bar-cut-face");
      await page.getByTestId("sheet-bar-keep").click();
      await spoken(page);
      await finished(page);
      await look("section-kept-message");
      await choose(page, `sheet-view-${section.id}`);
      await page.getByTestId("sheet-bar-kept").click();
      await expect(page.getByTestId("sheet-bar-kept-panel")).toBeVisible();
      await look("bar-kept");
      await escape(page, 3);

      // A second section, given the letter of the first.
      const front = await viewOf(page, "front");
      await run(page, "drawing.view.section", { id: (await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.id)), view: front.id, points: [{ u: -20, v: 30 }, { u: 420, v: 30 }] });
      await finished(page);
      const second = (await sheetOf(page)).views.filter((v) => v.kind === "section").at(-1)!;
      const line = await onPiece(page, `sheet-cut-${second.id}-0`, 0.7);
      await page.mouse.click(line.x, line.y);
      await page.getByTestId("sheet-bar-more").click();
      await page.getByTestId("sheet-bar-letter").fill("A");
      await page.getByTestId("sheet-bar-letter").press("Enter");
      await spoken(page);
      await look("section-refused-letter-taken");
    },
  },

  detail: {
    looks: ["detail-centre", "detail-refused", "detail-radius", "detail-place", "detail-placed", "bar-detail-view", "detail-scales", "bar-detail-circle", "bar-detail-circle-more", "shorten-front", "bar-shortened", "shorten-left"],
    run: async ({ page, look, start }) => {
      await start("cabinet-corner", 3);
      const front = await viewOf(page, "front");
      const box = await boxOf(page, `sheet-view-${front.id}`);
      const hint = page.getByTestId("drawing-hint");
      await openTool(page, "sheet", "drawingDetail");
      await expect(hint).toBeVisible();
      await look("detail-centre");
      // Far from every view, and below the hint, which is taller in the long languages.
      const far = await onPaper(page, 405, 110);
      await page.mouse.click(far.x, far.y);
      await spoken(page);
      await look("detail-refused");
      await page.mouse.move(box.x + 30, box.y + box.height - 14);
      await page.mouse.down();
      await page.mouse.move(box.x + 56, box.y + box.height - 14, { steps: 4 });
      await look("detail-radius");
      await page.mouse.up();
      await look("detail-place");
      const place = await onPaper(page, 60, 210);
      await page.mouse.click(place.x, place.y);
      await expect.poll(async () => (await viewOf(page, "detail"))?.letter).toBeTruthy();
      await finished(page);
      await look("detail-placed");
      const detail = await viewOf(page, "detail");
      await choose(page, `sheet-view-${detail.id}`);
      await look("bar-detail-view");
      await page.getByTestId("sheet-bar-scale").click();
      await expect(page.getByTestId("sheet-bar-scales")).toBeVisible();
      await look("detail-scales");
      await escape(page, 2);
      await choose(page, `sheet-circle-${detail.id}`);
      await look("bar-detail-circle");
      await page.getByTestId("sheet-bar-more").click();
      await look("bar-detail-circle-more");
      await escape(page, 3);
      await choose(page, `sheet-view-${front.id}`);
      await page.getByTestId("sheet-bar-shorten").click();
      await two(page);
      await finished(page);
      await look("shorten-front");
      if (!(await page.getByTestId("sheet-bar").isVisible())) await choose(page, `sheet-view-${front.id}`);
      await look("bar-shortened");
      await escape(page, 2);
      const side = (await sheetOf(page)).views.find((v) => v.kind === "left" || v.kind === "right")!;
      await choose(page, `sheet-view-${side.id}`);
      await page.getByTestId("sheet-bar-shorten").click();
      await two(page);
      await finished(page);
      await look("shorten-left");
    },
  },

  changed: {
    looks: ["changed-sheet", "notices", "dimension-lost", "bar-lost", "reattach-hint", "dimension-changed", "bar-changed", "changed-list", "row-changed", "row-new", "row-lost", "output-missing", "output-missing-pages"],
    run: async ({ page, look, start }) => {
      await start("cabinet-corner", 3);
      // The drawing exists; now one dowel less, no side any more and a new board, changed where the model is modelled.
      await toDesign(page);
      await run(page, "occurrence.delete", { occurrence: "i4" });
      await run(page, "component.delete", { component: "h1" });
      const sketch = (await run(page, "sketch.create", { plane: "xy" }))["sketch"] as string;
      await run(page, "sketch.rectangle.add", { corner1: { x: 600, y: 0 }, corner2: { x: 900, y: 120 } });
      await run(page, "sketch.finish");
      await run(page, "extrude.create", { sketch, distance: "18" });
      await toDrawing(page);
      await look("changed-sheet");
      const toggle = page.getByTestId("drawing-notices-toggle");
      if (await toggle.isVisible()) {
        if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
        await expect(page.getByTestId("drawing-notices")).toBeVisible();
      }
      await look("notices");
      // Closed again, or the list lies over the sheet.
      if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();

      // A lost dimension: one set between two edges, one of which is then not there any more.
      const top = await viewOf(page, "top");
      const had = (await sheetOf(page)).dimensions.length;
      // The edges can be picked only while the tool is on.
      await openTool(page, "measures", "drawingDimension");
      await expect(page.locator(`[data-testid="sheet-edge"][data-view="${top.id}"]`).first()).toBeAttached();
      const level = (await edgesOf(page, top.id)).filter((e) => e.height < 2 && e.width > 20).sort((a, b) => a.y - b.y);
      // Both edges of the widest part, so that the place beside them holds no balloon.
      const widest = [...level].sort((a, b) => b.width - a.width)[0]!;
      const pair = level.filter((e) => Math.abs(e.x - widest.x) < 2 && Math.abs(e.width - widest.width) < 2);
      const first = pair[0]!, second = pair.at(-1)!;
      // The hint changes with every step (compared with itself, so this works in every language), and the next click waits for it.
      const hint = page.getByTestId("drawing-hint");
      for (const edge of [first, second]) {
        const before = await hint.innerText();
        await page.mouse.click(edge.x, edge.y);
        await expect(hint).not.toHaveText(before, { useInnerText: true });
      }
      const at = { x: first.x - first.width / 2 - 24, y: (first.y + second.y) / 2 };
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await two(page);
      await page.mouse.click(at.x, at.y);
      await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBeGreaterThan(had);
      const added = (await sheetOf(page)).dimensions.at(-1)!.id;
      // Deselected as well: see the test of the bar after a placed dimension (specs/drawing-bar.spec.ts).
      await escape(page, 2);
      await page.evaluate((id) => {
        (window as unknown as Hooks).__halfcube.model.document.commit((doc) => ({
          ...doc,
          drawings: doc.drawings!.map((drawing) => ({
            ...drawing,
            sheets: drawing.sheets.map((sheet) => ({ ...sheet, dimensions: sheet.dimensions.map((d) => (d.id === id && d.a.kind === "edge" ? { ...d, a: { ...d.a, edge: "f999:gone" } } : d)) })),
          })),
        }));
      }, added);
      await finished(page);
      const lost = page.getByTestId(`sheet-dimension-${added}`);
      await expect(lost).toHaveAttribute("data-state", "lost");
      await look("dimension-lost");
      await lost.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-bar")).toBeVisible();
      await look("bar-lost");
      await page.getByTestId("sheet-bar-reattach").click();
      await expect(page.getByTestId("drawing-hint")).toBeVisible();
      await look("reattach-hint");
      await escape(page, 2);
      const changed = page.locator('[data-testid^="sheet-dimension-"][data-state="changed"]').first();
      await expect(changed).toBeAttached();
      await look("dimension-changed");
      await changed.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-bar")).toBeVisible();
      await look("bar-changed");
      await escape(page);

      await page.getByTestId("sheet-tab").nth(1).click();
      await finished(page);
      await look("changed-list");
      for (const state of ["changed", "new", "lost"] as const) {
        const row = page.locator(`[data-testid="sheet-row"][data-state="${state}"]`);
        await expect(row.first()).toBeAttached();
        // With the keyboard, since an open list of notices lies over the first rows.
        const hit = row.first().getByTestId("sheet-row-hit");
        await ((await hit.count()) > 0 ? hit : row.first()).focus();
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("sheet-row-bar")).toBeVisible();
        await look(`row-${state}`);
        await escape(page);
      }
      await page.getByTestId("output-button").click();
      await expect(page.getByTestId("output-save")).toBeEnabled({ timeout: 120_000 });
      await expect(page.getByTestId("output-notes")).toBeVisible();
      await look("output-missing");
      const next = page.getByTestId("output-next");
      while ((await next.count()) > 0 && (await next.isEnabled())) {
        await next.click();
        await look("output-missing-pages");
      }
      await look("output-missing-pages");
    },
  },

  title: {
    looks: ["worktop-sheet", "opening-table", "title-editor", "title-editor-cut", "title-editor-hidden", "title-own", "material-editor", "tolerance-editor", "tree-menu", "logo-dialog", "logo-failure", "tree-rename", "projection-row", "projection-tip", "projection-menu", "projection-third", "settings-drawings", "settings-drawings-error"],
    run: async ({ page, look, tips, start }) => {
      await start("worktop", 1);
      await look("worktop-sheet");
      // The dimensions as a table: the openings stand in a table of their own, with column heads.
      const drawing = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.id);
      await run(page, "drawing.setWay", { id: drawing, way: "table" });
      await finished(page);
      await expect(page.locator('[data-testid="sheet-svg"] g[data-owner="table"]').first()).toBeAttached();
      await look("opening-table");
      await run(page, "drawing.setWay", { id: drawing, way: "base" });
      await finished(page);
      const text = page.getByTestId("sheet-text");
      const open = async (field: string) => {
        await page.getByTestId(`sheet-field-${field}`).focus();
        await page.keyboard.press("Enter");
        await expect(text).toBeFocused();
      };
      await open("title");
      await look("title-editor");
      await text.fill("Arbeitsplatte für die Küchenzeile an der Fensterseite, zweite Fassung mit Ausschnitt für Spüle und Kochfeld");
      await look("title-editor-cut");
      await text.fill("Platte\u200b");
      await look("title-editor-hidden");
      await text.fill("Arbeitsplatte Küchenzeile Fensterseite");
      await text.press("Enter");
      await finished(page);
      await open("title");
      await look("title-own");
      await escape(page);
      await open("material");
      await look("material-editor");
      await escape(page);
      // The tolerance field opens with its choices; the own text is one of them.
      await page.getByTestId("sheet-field-tolerance").focus();
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("sheet-tolerance")).toBeVisible();
      await text.fill("± 1 mm, Ausschnitte nach Vorlage des Herstellers");
      await look("tolerance-editor");
      await text.press("Enter");
      await finished(page);

      await drawingMenu(page);
      await look("tree-menu");
      await page.getByTestId("drawing-menu-logo").click();
      await expect(page.getByTestId("drawing-logo-dialog")).toBeVisible();
      await look("logo-dialog");
      await page.getByTestId("drawing-logo-file").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
      await expect(page.getByTestId("drawing-logo-failure")).toBeVisible();
      await look("logo-failure");
      await page.getByTestId("drawing-logo-done").click();
      await drawingMenu(page);
      await page.getByTestId("drawing-menu-rename").click();
      await expect(page.getByTestId("drawing-rename")).toBeVisible();
      await look("tree-rename");
      await escape(page);

      await settingsRow(page);
      await look("projection-row");
      await tips("projection-tip", '[data-testid="tree-row-projection"], [data-testid^="tree-row-"]:has([data-testid="projection-select"])');
      await page.getByTestId("projection-select").click();
      await expect(page.getByTestId("projection-list")).toBeVisible();
      await look("projection-menu");
      await page.getByTestId("projection-option-third").click();
      await finished(page);
      await look("projection-third");

      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-tab-drawings").click();
      await expect(page.getByTestId("drawing-own-name")).toBeVisible();
      await look("settings-drawings");
      await page.getByTestId("drawing-own-name").locator("input").fill("A. Muster\u200b");
      await page.getByTestId("drawing-own-tolerance").locator("input").fill("x".repeat(260));
      await look("settings-drawings-error");
    },
  },

  angle: {
    looks: ["refused-last-sheet", "refused-grain", "angle-first", "angle-second", "angle-place", "angle", "bar-angle", "thickness-faces", "thickness", "bar-thickness", "delete-drawing", "drawing-deleted", "empty-card"],
    run: async ({ page, look, start }) => {
      await start("worktop", 1);
      const tabs = page.getByTestId("sheet-tab");
      await tabs.first().focus();
      await page.keyboard.press("Delete");
      await spoken(page);
      await look("refused-last-sheet");
      const id = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.id);
      // An empty sheet has no view the grain could be shown in.
      const blank = (await run(page, "drawing.sheet.add", { id }))["sheet"] as string;
      await page.locator(`[data-testid="sheet-tab"][data-sheet="${blank}"]`).click();
      await finished(page);
      await openTool(page, "marks", "drawingGrain");
      await spoken(page);
      await look("refused-grain");

      // A triangle beside the worktop, for a slanted side.
      await toDesign(page);
      const sketch = (await run(page, "sketch.create", { plane: "xy" }))["sketch"] as string;
      const corners = [{ x: 2000, y: 0 }, { x: 2600, y: 0 }, { x: 2600, y: 300 }];
      for (let i = 0; i < 3; i++) await run(page, "sketch.line.add", { start: corners[i]!, end: corners[(i + 1) % 3]! });
      await run(page, "sketch.finish");
      const body = (await run(page, "extrude.create", { sketch, distance: "20" }))["body"] as string;
      await toDrawing(page);
      const sheet = (await run(page, "drawing.sheet.add", { id, body }))["sheet"] as string;
      await page.locator(`[data-testid="sheet-tab"][data-sheet="${sheet}"]`).click();
      await finished(page);
      const angles = async () => (await page.evaluate((s) => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets.find((x) => x.id === s)!.dimensions.filter((d) => d.kind === "angle").map((d) => d.id), sheet));
      const thicknesses = async () => (await page.evaluate((s) => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets.find((x) => x.id === s)!.dimensions.filter((d) => d.kind === "thickness").map((d) => d.id), sheet));
      const had = (await angles()).length;
      await openTool(page, "measures", "drawingDimension");
      await look("angle-first");
      const edges = await page.getByTestId("sheet-edit").evaluate((svg) => [...svg.querySelectorAll('[data-testid="sheet-edge"]')].map((g) => {
        const box = g.getBoundingClientRect();
        return { view: g.getAttribute("data-view")!, x: box.x, y: box.y, width: box.width, height: box.height };
      }));
      const slanted = edges.find((e) => e.width > 12 && e.height > 12)!;
      const flat = edges.find((e) => e.view === slanted.view && e.height < 2 && e.width > 12)!;
      await page.mouse.click(slanted.x + slanted.width / 2, slanted.y + slanted.height / 2);
      await look("angle-second");
      await page.mouse.click(flat.x + flat.width / 3, flat.y + flat.height / 2);
      const inside = { x: slanted.x + slanted.width * 0.45, y: flat.y - 14 };
      await page.mouse.move(inside.x, inside.y);
      await look("angle-place");
      await page.mouse.click(inside.x, inside.y);
      await expect.poll(async () => (await angles()).length).toBeGreaterThan(had);
      await finished(page);
      await look("angle");
      await escape(page, 2);
      await choose(page, `sheet-dimension-${(await angles()).at(-1)!}`);
      await look("bar-angle");
      await escape(page);

      await openTool(page, "measures", "drawingDimension");
      await look("thickness-faces");
      const before = (await thicknesses()).length;
      await page.getByTestId("sheet-face").first().focus();
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await thicknesses()).length).toBeGreaterThan(before);
      await finished(page);
      await look("thickness");
      await escape(page, 2);
      await choose(page, `sheet-dimension-${(await thicknesses()).at(-1)!}`);
      await look("bar-thickness");
      await escape(page);

      await drawingMenu(page);
      await page.getByTestId("drawing-menu-delete").click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await look("delete-drawing");
      await page.getByRole("alertdialog").getByRole("button").last().click();
      await expect(page.getByTestId("drawing-empty")).toBeVisible();
      await spoken(page);
      await look("drawing-deleted");
      await look("empty-card");
    },
  },
  fourth: {
    looks: ["hand-menu-fourth", "pitch-hint", "pitch-refused", "ordinate-first", "ordinate-holes", "ordinate-card", "row-card", "mark-no-row", "mark-hint", "mark-rows", "mark-card", "bar-shaded", "shade-failed", "bend-hint", "not-shown-card", "not-shown-output", "dxf-shading", "paper-keep", "paper-forget", "settings-template", "template-damaged"],
    run: async ({ page, look, app, startWith }) => {
      await startWith(plate(), 1);
      const first = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!);
      if (!(await viewOf(page, "pictorial"))) await run(page, "drawing.view.add", { id: first.id, sheet: first.sheets[0]!.id, kind: "pictorial" });
      await finished(page);
      const hint = page.getByTestId("drawing-hand-hint");
      const tool = async (entry: string) => {
        await openTool(page, "marks", "drawingByHand");
        await page.getByTestId(`drawing-hand-${entry}`).click();
        await expect(hint).toBeVisible();
      };
      const spots = async (testId: string) => {
        await expect(page.getByTestId(testId).first()).toBeAttached();
        const found = await page.getByTestId(testId).evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })));
        return found.sort((a, b) => a.x - b.x || a.y - b.y);
      };
      await openTool(page, "marks", "drawingByHand");
      await expect(page.getByTestId("drawing-hand-menu")).toBeVisible();
      await look("hand-menu-fourth");
      await escape(page);

      await tool("pitch");
      await look("pitch-hint");
      const dots = await spots("sheet-coordinate-hole");
      for (const i of [0, 1, 2, dots.length - 1]) await page.mouse.click(dots[i]!.x, dots[i]!.y);
      await expect(page.getByTestId("drawing-hand-refusal")).toBeVisible();
      await look("pitch-refused");
      await escape(page, 2);

      await tool("ordinate");
      await look("ordinate-first");
      const corners = await spots("sheet-coordinate-corner");
      // The lower left corner of the view from above, the lower one of the two at the left.
      const origin = corners.filter((c) => c.x < corners[0]!.x + 2).at(-1)!;
      await page.mouse.click(origin.x, origin.y);
      for (const dot of await spots("sheet-coordinate-hole")) await page.mouse.click(dot.x, dot.y);
      await page.getByTestId("drawing-hand-table").click();
      await look("ordinate-holes");
      await page.getByTestId("drawing-hand-done").click();
      await expect.poll(async () => (await sheetOf(page)).holeTables?.length).toBe(1);
      await finished(page);
      const ordinate = (await sheetOf(page)).dimensions.find((d) => d.ordinate)!;
      await choose(page, `sheet-dimension-${ordinate.id}`);
      await page.getByTestId("sheet-bar-more").click();
      await look("ordinate-card");
      await escape(page, 2);
      const row = (await spots("sheet-hand-holeRow"))[0]!;
      await page.mouse.click(row.x, row.y);
      await expect(page.getByTestId("sheet-hand-bar")).toBeVisible();
      await look("row-card");
      await escape(page);

      await tool("mark");
      await look("mark-no-row");
      await escape(page, 2);
      const drawing = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.id);
      for (let i = 0; i < 10; i++) await run(page, "drawing.revision.add", { id: drawing, mark: String.fromCharCode(65 + i), text: "M6" });
      await finished(page);
      await tool("mark");
      await look("mark-hint");
      await page.getByTestId("sheet-mark-rows").click();
      await expect(page.getByTestId("sheet-mark-row-menu")).toBeVisible();
      await look("mark-rows");
      await page.getByTestId("sheet-mark-row-2").click();
      const paper = await boxOf(page, "drawing-paper");
      await page.mouse.click(paper.x + paper.width * 0.6, paper.y + paper.height * 0.45);
      await expect.poll(async () => (await sheetOf(page)).revisionMarks?.length).toBe(1);
      await finished(page);
      await expect(page.getByTestId("sheet-hand-bar")).toBeVisible();
      await look("mark-card");
      await escape(page, 3);

      // A filling that is given up: the worker of the fillings does not start.
      await page.evaluate(() => {
        const Real = window.Worker;
        (window as unknown as { __restoreWorker(): void }).__restoreWorker = () => {
          window.Worker = Real;
        };
        window.Worker = class extends Real {
          constructor(url: string | URL, options?: WorkerOptions) {
            if (options?.name === "shade") throw new Error("no filling in this check");
            super(url, options);
          }
        };
      });
      await choose(page, `sheet-view-${(await viewOf(page, "pictorial")).id}`);
      await look("bar-shaded");
      await page.getByTestId("sheet-bar-shaded").click();
      await escape(page);
      await page.getByTestId("drawing-notices-toggle").click();
      await expect(page.getByTestId("drawing-shade-retry")).toBeVisible();
      await look("shade-failed");
      await page.evaluate(() => (window as unknown as { __restoreWorker(): void }).__restoreWorker());
      await page.getByTestId("drawing-shade-retry").click();
      await expect(page.getByTestId("drawing-shade-retry")).toHaveCount(0, { timeout: 60_000 });
      await finished(page);

      await openTool(page, "sheet", "drawingSection");
      await page.getByTestId("drawing-bend").click();
      await look("bend-hint");
      await escape(page, 2);

      const { view, dimension } = await sectionWithHoleDistance(page);
      await run(page, "drawing.view.editSection", { id: drawing, view, move: { leg: 0, at: -15 } });
      await finished(page);
      await choose(page, `sheet-dimension-${dimension}`);
      await look("not-shown-card");
      await escape(page);
      await page.getByTestId("output-button").click();
      await page.getByTestId("output-format-pdf").click();
      await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 120_000 });
      await look("not-shown-output");
      await page.getByTestId("output-format-dxf").click();
      await expect(page.getByTestId("output-calculating")).toHaveCount(0, { timeout: 120_000 });
      await look("dxf-shading");
      await page.getByTestId("output-close").click();

      await openTool(page, "sheet", "drawingPaper");
      await page.getByTestId("sheet-template-keep").scrollIntoViewIfNeeded();
      await look("paper-keep");
      await page.getByTestId("sheet-template-keep").click();
      await page.getByTestId("sheet-template-forget").scrollIntoViewIfNeeded();
      await look("paper-forget");
      await escape(page);
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-tab-drawings").click();
      await page.getByTestId("drawing-own-template").scrollIntoViewIfNeeded();
      await look("settings-template");
      await escape(page);

      app.settings.write({ "drawing.template": "damaged" });
      await page.reload();
      // The program may come back in the workspace of the sheet or in that of the model.
      await expect(page.getByTestId("drawing-button").or(page.getByTestId("drawing-stage")).first()).toBeVisible({ timeout: 60_000 });
      if ((await page.getByTestId("drawing-stage").count()) === 0) await page.getByTestId("drawing-button").click();
      await finished(page);
      await expect(page.getByTestId("drawing-template-damaged")).toBeVisible();
      await look("template-damaged");
    },
  },
};

for (const lang of LANGS) {
  for (const width of WIDTHS) {
    for (const name of SCENES.filter((s) => WANTED.includes(s))) {
      test(`${name} in ${lang} at ${width}`, async ({ app, files }) => {
        const { page } = app;
        const raw: Raw = { lang, width, scene: name, planned: SCENE[name].looks, looked: {}, tips: {}, failed: null };
        const { look, tips, save } = sceneOf(page, raw);
        const openWith = async (document: HalfCubeDocument, bodies: number, draw: boolean) => {
          await openScene(app, await page.context().newCDPSession(page), document, bodies, { lang: lang as "de", mode: "light", scale: 1, size: { width, height: name === "fourth" && width === 960 ? 600 : (HEIGHTS[width] ?? 800) } });
          if (draw) await toDrawing(page);
        };
        const start = (document: string, bodies: number, draw = true) => openWith(fixture(document), bodies, draw);
        const startWith = (document: HalfCubeDocument, bodies: number) => openWith(document, bodies, true);
        try {
          await SCENE[name].run({ page, look, tips, files, app, start, startWith });
        } catch (error) {
          raw.failed = String((error as Error).message).split("\n").slice(0, 6).join(" | ");
          save();
          await page.screenshot({ path: join(out, "shots", `${lang}-${width}-${name}-FAILED.png`) }).catch(() => undefined);
          throw error;
        }
      });
    }
  }
}
