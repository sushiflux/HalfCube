// The four translated interface languages (Spanish, French, Italian, Russian) in the real program, not in static pages:
//   - the language is chosen in the settings, the window changes at once and the choice survives a restart; a first start follows the language of the setup
//     and the language of the system, and a system language the program does not offer gives English;
//   - with a real model (parameter, sketch, extrusion, hole, fillet, pattern, a mesh body, a component with long names) the browser tree, the timeline, the
//     toolbar, the sketch mode, the feature dialog, the failure notice, "Report a bug", the manual panel (English in every language, opens without error),
//     the help card, the menus and the settings are looked at by script: no raw key, no leftover word of German or English, no text cut off without a
//     tooltip that gives it whole, no text over another one or under something else;
//   - a decimal number is read with the comma and with the point;
//   - a project saved in one language opens in another with the same names and the same geometry;
//   - pictures (960 x 640, 1280 and 1920 wide, light; dark as a spot check) go to _build/qa-shots/sprachen/ for a person to look at.
// The words the program shows are read from the program's own catalogue (support/catalogues.ts), never copied here.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { stlText, boxTriangles, writeMesh } from "../support/inspect.ts";
import { textOf, type LanguageId } from "../support/catalogues.ts";
import { launchElectron, sizeWindow, type LaunchedElectron } from "../support/electron-app.ts";
import { expect, test as base, fileMenu, openMain, readDocument, saveAs } from "../support/files.ts";
import { auditLanguage, findProblems } from "../support/language-audit.ts";
import { bodyShown, must, shown } from "../support/block4.ts";
import { importFile } from "../support/import.ts";
import { settleMotion } from "../support/layout.ts";
import "../support/manual-folder.ts";
import { readSetting, settingsFileOf } from "../support/settings.ts";
import { repoRoot } from "../support/paths.ts";

const test = base;
const LANGUAGES = ["ru", "es", "fr", "it"] as const satisfies readonly LanguageId[];
type Language = (typeof LANGUAGES)[number];
const SHOTS = join(repoRoot, "_build", "qa-shots", "sprachen");
const SIZES = [
  [960, 640],
  [1280, 800],
  [1920, 1080],
] as const;

/** Long names of the user's own, with the letters of the language: the tree and the timeline have to carry them. */
const NAMES: Record<Language, { component: string; body: string; sketch: string; extrude: string; parameter: string }> = {
  ru: {
    component: "Монтажная пластина с продолговатыми отверстиями",
    body: "Основание кронштейна крепления двигателя",
    sketch: "Эскиз основания кронштейна крепления",
    extrude: "Выдавливание основания кронштейна с рёбрами",
    parameter: "Толщина",
  },
  es: {
    component: "Placa de montaje con ranuras alargadas y roscas",
    body: "Base del soporte de fijación del motor eléctrico",
    sketch: "Boceto de la base del soporte de fijación",
    extrude: "Extrusión de la base del soporte con nervaduras",
    parameter: "Grosor",
  },
  fr: {
    component: "Plaque de fixation avec trous oblongs et filetages",
    body: "Embase du support de fixation du moteur électrique",
    sketch: "Esquisse de l’embase du support de fixation",
    extrude: "Extrusion de l’embase du support avec nervures",
    parameter: "Épaisseur",
  },
  it: {
    component: "Piastra di montaggio con asole allungate e filettature",
    body: "Base della staffa di fissaggio del motore elettrico",
    sketch: "Schizzo della base della staffa di fissaggio",
    extrude: "Estrusione della base della staffa con nervature",
    parameter: "Spessore",
  },
};

const shot = async (page: Page, language: Language, name: string, width: number, mode = "light"): Promise<void> => {
  mkdirSync(SHOTS, { recursive: true });
  // Two dialogs that cross-fade are never taken half way.
  await settleMotion(page);
  await page.screenshot({ path: join(SHOTS, `${language}-${name}-${width}${mode === "light" ? "" : `-${mode}`}.png`) });
};

// ---- the language: chosen, kept, first start ------------------------------------------------------------------------------------------------------

let folder: string;
let running: LaunchedElectron | undefined;

test.describe("the language of the program", () => {
  test.describe.configure({ timeout: 240_000 });

  test.beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "halfcube-e2e-language-"));
  });
  test.afterEach(async () => {
    const program = running;
    running = undefined;
    await program?.close();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  /** The main window of a program that has not been told a language by the address (the language the program itself chose). */
  async function mainWindow(options: Parameters<typeof launchElectron>[0]): Promise<LaunchedElectron> {
    running = await launchElectron({ colorMode: "light", userDataFolder: folder, ...options });
    const { page } = running;
    await page.goto("app://halfcube/index.html?screen=main");
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    return running;
  }
  const stop = async (): Promise<void> => {
    const program = running;
    running = undefined;
    await program?.close();
  };

  for (const language of LANGUAGES) {
    test(`${language}: chosen in the settings the whole window changes at once, and the choice survives a restart`, async () => {
      const first = await mainWindow({ language: "en" });
      const { page } = first;
      const body = page.getByTestId("tab-body");
      await expect(body).toHaveText(await textOf("en", "main.toolbar.tabBody"));
      await page.getByTestId("settings-button").click();
      await expect(page.getByTestId("settings-dialog")).toBeVisible();
      await page.getByTestId("settings-tab-display").click();
      // Every offered language is in the choice, under its own name.
      for (const id of ["de", "en", "es", "fr", "it", "ru"]) await expect(page.getByTestId(`language-${id}`)).toBeVisible();
      await page.getByTestId(`language-${language}`).click();
      await expect(page.getByTestId(`language-${language}`)).toHaveAttribute("aria-checked", "true");
      // At once: the toolbar behind the dialog and the dialog itself, with no reload.
      await expect(body).toHaveText(await textOf(language, "main.toolbar.tabBody"));
      await expect(page.getByTestId("about-button")).toHaveAttribute("aria-label", await textOf(language, "main.title.about"));
      await expect(page.getByTestId("settings-button")).toHaveAttribute("aria-label", await textOf(language, "main.title.settings"));
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await auditLanguage(page, { language, what: "the settings dialog right after the choice", scope: '[data-testid="settings-dialog"]' });
      const file = settingsFileOf(first.userData);
      await expect.poll(() => readSetting(file, "language")).toBe(language);
      expect(first.errors).toEqual([]);
      await stop();

      // The setup of this program says English again; what the person chose in the program counts.
      const second = await mainWindow({ language: "en" });
      await expect(second.page.getByTestId("tab-body")).toHaveText(await textOf(language, "main.toolbar.tabBody"));
      await expect(second.page.locator("html")).toHaveAttribute("lang", language);
      expect(second.errors).toEqual([]);
    });

    test(`${language}: a first start follows the language of the setup, and the language of the system when there is no setup file`, async () => {
      const handed = await mainWindow({ language });
      await expect(handed.page.getByTestId("tab-body")).toHaveText(await textOf(language, "main.toolbar.tabBody"));
      await expect(handed.page.locator("html")).toHaveAttribute("lang", language);
      await expect.poll(() => readSetting(settingsFileOf(handed.userData), "language")).toBe(language);
      await stop();
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

      // No file of the setup: the language of the system (the switch gives Chromium the language the operating system would).
      const system = await mainWindow({ setupChoices: false, args: [`--lang=${language}`] });
      await expect.poll(() => system.page.evaluate(() => navigator.languages[0])).toMatch(new RegExp(`^${language}`));
      await expect(system.page.getByTestId("tab-body")).toHaveText(await textOf(language, "main.toolbar.tabBody"));
      await expect.poll(() => readSetting(settingsFileOf(system.userData), "language")).toBe(language);
    });
  }

  test("a system language the program does not offer gives English", async () => {
    const program = await mainWindow({ setupChoices: false, args: ["--lang=pt-BR"] });
    await expect.poll(() => program.page.evaluate(() => navigator.languages[0])).toMatch(/^pt/);
    await expect(program.page.getByTestId("tab-body")).toHaveText(await textOf("en", "main.toolbar.tabBody"));
    await expect.poll(() => readSetting(settingsFileOf(program.userData), "language")).toBe("en");
  });
});

// ---- the look itself: it has to find what it is made to find ------------------------------------------------------------------------------------

test("the audit finds a raw key, an unfilled placeholder, a word of another language, a cut text without a tooltip, two texts over each other and a text broken into letters", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");
  const open = await textOf("en", "main.toolbar.tabBody");
  // The English window looked at as if it were Russian: its words are the English ones of keys that Russian has translated.
  const asRussian = await findProblems(page, { language: "ru", what: "English as Russian" });
  expect(asRussian.problems.filter((p) => p.startsWith("other language")).length, `${open} and the others stand in a window that is looked at as Russian`).toBeGreaterThan(10);
  // Made-up elements, each with one fault.
  await page.evaluate(() => {
    const host = document.createElement("div");
    host.id = "audit-probe";
    host.style.cssText = "position:fixed;left:20px;top:20px;z-index:99999;background:white;color:black;width:300px;font:13px sans-serif";
    // The window refuses style attributes in markup: the boxes get their style through the object model.
    const add = (parent: HTMLElement, text: string, css = ""): HTMLElement => {
      const el = document.createElement("div");
      el.style.cssText = css;
      el.textContent = text;
      parent.append(el);
      return el;
    };
    add(host, "main.title.settings");
    add(host, "Hello {name}");
    add(host, "A text that is much longer than its box", "width:60px;overflow:hidden;white-space:nowrap");
    const lap = add(host, "", "position:relative;height:16px");
    add(lap, "Overlapping words", "position:absolute;left:0");
    add(lap, "Other overlapping words", "position:absolute;left:30px");
    add(host, "Squeezed into letters", "width:12px;overflow-wrap:anywhere");
    const row = add(host, "", "display:flex;width:100px");
    add(row, "Name of a row", "flex:1;min-width:0;overflow:hidden");
    add(row, "A long tag beside it", "flex:none;white-space:nowrap");
    document.body.append(host);
  });
  const probe = await findProblems(page, { language: "en", what: "made-up faults", scope: "#audit-probe" });
  const kinds = (start: string): number => probe.problems.filter((p) => p.startsWith(start)).length;
  expect(kinds("raw key"), probe.problems.join("\n")).toBe(1);
  expect(kinds("unfilled placeholder")).toBe(1);
  expect(kinds("cut off without a tooltip"), probe.problems.join("\n")).toBe(1);
  expect(kinds("texts overlap")).toBeGreaterThanOrEqual(1);
  expect(kinds("broken into single letters")).toBe(1);
  expect(kinds("no room at all"), probe.problems.join("\n")).toBe(1);
  // A tooltip that gives the whole text settles the cut text.
  await page.evaluate(() => {
    const cut = Array.from(document.querySelectorAll<HTMLElement>("#audit-probe div")).find((d) => d.style.overflow === "hidden");
    cut?.setAttribute("data-tip", cut.textContent ?? "");
  });
  const tipped = await findProblems(page, { language: "en", what: "made-up faults with a tooltip", scope: "#audit-probe" });
  expect(tipped.problems.filter((p) => p.startsWith("cut off"))).toEqual([]);
});

// ---- the program with a real model, in each language ----------------------------------------------------------------------------------------------

/** What of a document has to come back unchanged: the names of steps, bodies, components and the volumes the engine computed. */
async function facts(page: Page): Promise<{ steps: string[]; components: string[]; bodies: string[]; volumes: number[] }> {
  const doc = await page.evaluate(
    () =>
      (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { type: string; name: string }[]; components: { name: string; bodies: { name: string }[] }[]; parameters: { name: string; expression?: string }[] } } } } }).__halfcube.model.document.getSnapshot(),
  );
  const built = await readDocument(page);
  return {
    steps: doc.timeline.map((f) => `${f.type}:${f.name}`),
    components: doc.components.map((c) => c.name),
    bodies: doc.components.flatMap((c) => c.bodies.map((b) => b.name)).sort(),
    volumes: built.volumes.map((v) => Math.round(v * 1000) / 1000).sort((a, b) => a - b),
  };
}

const setLanguage = async (page: Page, language: LanguageId): Promise<void> => {
  await page.getByTestId("settings-button").click();
  await page.getByTestId("settings-tab-display").click();
  await page.getByTestId(`language-${language}`).click();
  await expect(page.locator("html")).toHaveAttribute("lang", language);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
};

/** The first edge of a body, by the name the commands know it under. */
const firstEdge = (page: Page, body: string): Promise<string> =>
  page.evaluate((id) => {
    const view = (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; preview: boolean; edges: { name: string; refName?: string }[] }[] } } } }).__halfcube.model.getModelView();
    const edge = view.bodies.find((b) => b.id === id && !b.preview)?.edges[0];
    if (!edge) throw new Error(`body ${id} has no edge`);
    return edge.refName ?? edge.name;
  }, body);

for (const language of LANGUAGES) {
  test(`${language}: a real model in the whole window`, async ({ app, files }, testInfo) => {
    test.setTimeout(600_000);
    const { page } = app;
    const names = NAMES[language];
    const own = [...Object.values(names)];
    // The states are all looked at, and the test fails at its end with every problem of every state (a person fixes them in one go).
    const problems: string[] = [];
    const audit = async (what: string, scope?: string, except?: string[]): Promise<void> => {
      await settleMotion(page);
      const found = await findProblems(page, { language, what, own, ...(scope ? { scope } : {}), ...(except ? { except } : {}) });
      problems.push(...found.problems.map((p) => `${what}: ${p}`));
    };

    // No fading: a picture or a look at a dialog is taken when it stands still.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await app.open("?screen=main", { language, "theme.mode": "light", "settings.startProjection": "perspective", "settings.timelineLabels": "names", "settings.timelineGroups": "on" });
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);

    // -- the model: parameter, sketch, extrusion, hole, fillet, pattern, mesh body, component
    const wall = (await must(page, "parameter.add", { name: names.parameter, value: "10 mm" })) as { parameter: { id: string } };
    await must(page, "sketch.create", { plane: "xy" });
    await must(page, "sketch.rectangle.add", { corner1: { x: 0, y: 0 }, corner2: { x: 60, y: 40 } });
    const sketch = await must(page, "sketch.finish", {});
    const plate = await must(page, "extrude.create", { sketch: sketch.sketch, distance: names.parameter });
    const body = plate.body as string;
    await bodyShown(page, body);
    await must(page, "timeline.rename", { step: sketch.sketch, name: names.sketch });
    await must(page, "timeline.rename", { step: plate.feature, name: names.extrude });
    await must(page, "body.rename", { body, name: names.body });

    await must(page, "sketch.create", { face: { body, face: `${plate.feature as string}:end` } });
    const ring = (await must(page, "sketch.circle.add", { center: { x: 30, y: 20 }, diameter: "8 mm" })) as { added: { points: string[] } };
    const holeSketch = await must(page, "sketch.finish", {});
    await must(page, "hole.create", { points: [{ sketch: holeSketch.sketch, point: ring.added.points[0] }], body, diameter: "5 mm" });
    await must(page, "fillet.create", { sets: [{ edges: [{ body, edge: await firstEdge(page, body) }], radius: { value: 2, unit: "mm" } }] });
    await must(page, "pattern.create", { source: "bodies", objects: [body], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: 2, spacing1: "90 mm" });
    await must(page, "component.create", { name: names.component, parent: "root", bodies: [body] });

    const meshFile = writeMesh(files.path(`mesh-${language}.stl`), stlText(boxTriangles([0, 100, 0], [20, 130, 15])));
    await importFile(page, files, meshFile);
    await expect.poll(async () => (await shown(page)).filter((b) => !b.preview).length, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(0);

    const built = await facts(page);
    expect(built.steps.length, `the model has its steps: ${built.steps.join(", ")}`).toBeGreaterThanOrEqual(7);
    expect(built.steps).toContain(`sketch:${names.sketch}`);
    expect(built.components).toContain(names.component);

    // -- the overview in three sizes: the tree, the timeline and the toolbar with long names
    for (const [width, height] of SIZES) {
      await sizeWindow(app.electron, page, width, height);
      await shot(page, language, "model", width);
      await audit(`the main window with the model at ${width} x ${height}`);
    }
    await sizeWindow(app.electron, page, 960, 640);

    // -- menus
    await page.getByTestId("toolgroup-create-menu").click();
    await expect(page.getByTestId("toolgroup-create-list")).toBeVisible();
    await shot(page, language, "menu-create", 960);
    await audit("the menu Create at 960", '[data-testid="toolgroup-create-list"]');
    await page.keyboard.press("Escape");
    await page.getByTestId("file-menu-button").click();
    await expect(page.getByTestId("file-menu-save")).toBeVisible();
    await audit("the file menu at 960", '[data-testid="file-menu-list"]');
    await page.keyboard.press("Escape");

    // -- the sketch mode
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xz").click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
    await shot(page, language, "sketch", 960);
    await audit("the sketch mode with its tools at 960");
    await sizeWindow(app.electron, page, 1280, 800);
    await shot(page, language, "sketch", 1280);
    await audit("the sketch mode at 1280");
    await sizeWindow(app.electron, page, 960, 640);
    // A rectangle to extrude afterwards, drawn through the program's own function.
    const drawn = await page.evaluate(() => (window as unknown as { __halfcube: { editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> } } }).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: 25, y: 15 }));
    expect(drawn.ok).toBe(true);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);

    // -- the feature dialog, and a decimal number with the comma and with the point
    await page.getByTestId("tool-extrude").click();
    const dialog = page.getByTestId("extrude-dialog");
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await shot(page, language, "dialog-extrude", 960);
    await audit("the extrude dialog at 960", '[data-testid="extrude-dialog"]');
    const distance = page.getByTestId("extrude-distance");
    await distance.fill("");
    await distance.pressSequentially("12,5");
    await expect(distance).toHaveValue("12,5");
    await page.getByTestId("extrude-ok").click();
    await expect(dialog).toHaveCount(0);
    let steps = (await readDocument(page)).timeline.filter((f) => f.type === "extrude");
    expect(steps.at(-1)?.distance, "12,5 is read as 12.5").toBe(12.5);
    const made = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string; type: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.filter((f) => f.type === "extrude").at(-1)!.id);
    await page.getByTestId(`timeline-step-${made}`).dblclick();
    await expect(dialog).toBeVisible();
    // The field writes the number the way the language does, and the point is read all the same.
    await expect(distance).toHaveValue(/^12,5(\s|$)/);
    await distance.fill("");
    await distance.pressSequentially("7.25");
    await page.getByTestId("extrude-ok").click();
    await expect(dialog).toHaveCount(0);
    steps = (await readDocument(page)).timeline.filter((f) => f.type === "extrude");
    expect(steps.at(-1)?.distance, "7.25 is read as 7.25").toBe(7.25);

    // -- the parameters, the settings, the information
    await page.getByTestId("toolgroup-modify-menu").click();
    await page.getByTestId("toolmenu-parameters").click();
    await expect(page.getByTestId("parameters-dialog")).toBeVisible();
    await page.getByTestId("param-add").click();
    await page.getByTestId("param-new-name").fill("Diameter2");
    await page.getByTestId("param-new-expression").pressSequentially("2,5 mm");
    await shot(page, language, "parameters", 960);
    await audit("the parameters dialog with a new row at 960", '[data-testid="parameters-dialog"]');
    await page.getByTestId("param-create").click();
    await expect(page.getByTestId("param-new")).toHaveCount(0);
    const added = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { parameters: { name: string; expression?: string; value?: unknown }[] } } } } }).__halfcube.model.document.getSnapshot().parameters.find((p) => p.name === "Diameter2"));
    expect(JSON.stringify(added), "2,5 mm is read as 2.5 mm").toMatch(/2\.5/);
    await page.getByTestId("param-close").click();
    await expect(page.getByTestId("parameters-dialog")).toHaveCount(0);

    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("settings-dialog")).toBeVisible();
    for (const tab of ["display", "sketch"]) {
      await page.getByTestId(`settings-tab-${tab}`).click();
      await shot(page, language, `settings-${tab}`, 960);
      await audit(`the settings, ${tab}, at 960`, '[data-testid="settings-dialog"]');
    }
    await page.keyboard.press("Escape");

    await page.getByTestId("about-button").click();
    await expect(page.getByRole("dialog").first()).toBeVisible();
    await shot(page, language, "about", 960);
    await audit("the information at 960", '[role="dialog"]');
    // "Report a bug": its own window.
    await page.getByTestId("about-report").click();
    await expect(page.getByTestId("report-window")).toBeVisible();
    await shot(page, language, "report", 960);
    await audit("the report window at 960", '[data-testid="report-window"]');
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("report-window")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // -- the help card at a tool, and the manual panel (English everywhere)
    const tool = page.getByTestId("tool-extrude");
    const at = (await tool.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    const card = page.getByTestId("tool-help-card");
    await expect(card).toBeVisible({ timeout: 5_000 });
    await shot(page, language, "card", 960);
    await audit("the help card at 960", '[data-testid="tool-help-card"]');
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
    await page.mouse.move(2, 2);

    await page.keyboard.press("F1");
    const panel = page.getByTestId("help-panel");
    await expect(panel).toBeVisible();
    const frame = await (await page.getByTestId("help-frame").elementHandle())?.contentFrame();
    expect(frame, "the manual frame has a page").toBeTruthy();
    await expect.poll(() => frame!.evaluate(() => document.readyState)).toBe("complete");
    const manual = await frame!.evaluate(() => ({ lang: document.documentElement.lang, title: document.title, headings: document.querySelectorAll("h1, h2").length, text: document.body.innerText.slice(0, 400) }));
    expect(manual.lang, "the manual of a translated language is the English one").toBe("en");
    expect(manual.headings, "the manual has its sections").toBeGreaterThan(3);
    expect(manual.text).not.toMatch(/404|not found|could not be loaded|ERR_/i);
    await shot(page, language, "manual", 960);
    await audit("the manual panel at 960 (its own page is not looked at)", '[data-testid="help-panel"]');
    await page.keyboard.press("F1");
    await expect(panel).toHaveCount(0);

    // -- a project saved in this language opens in the others with the same names and the same geometry
    const path = files.path(`model-${language}.hcube`);
    await expect.poll(async () => (await shown(page)).filter((b) => b.preview).length).toBe(0);
    const before = await facts(page);
    await saveAs(page, files, path);
    for (const other of ["en", "de", language] as const) {
      await setLanguage(page, other);
      await fileMenu(page, "new");
      // A new part: the prompt of unsaved changes does not appear, the document is saved.
      await expect(page.getByTestId("document-name")).not.toHaveText(`model-${language}.hcube`);
      await files.answerOpen(path);
      await fileMenu(page, "open");
      await expect(page.getByTestId("document-name")).toHaveText(`model-${language}.hcube`, { timeout: 30_000 });
      await expect.poll(async () => (await shown(page)).filter((b) => !b.preview).map((b) => `${b.id}:${Math.round(b.volume)}`), { timeout: 60_000, message: `bodies of the opened project in ${other}; before ${JSON.stringify(before.volumes)}` }).toHaveLength(before.volumes.length);
      await expect.poll(async () => (await facts(page)).volumes).toEqual(before.volumes);
      expect(await facts(page), `the project in ${other}`).toEqual(before);
    }

    // -- dark: a spot check of the whole window and of a dialog
    app.settings.write({ "theme.mode": "dark" });
    await page.reload();
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await expect(page.locator("html")).toHaveAttribute("data-mode", "dark");
    await expect.poll(async () => (await shown(page)).filter((b) => !b.preview).length, { timeout: 60_000 }).toBe(before.volumes.length);
    await sizeWindow(app.electron, page, 1280, 800);
    await shot(page, language, "model", 1280, "dark");
    await audit("the main window, dark, at 1280");
    const lastExtrude = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { timeline: { id: string; type: string }[] } } } } }).__halfcube.model.document.getSnapshot().timeline.filter((f) => f.type === "extrude").at(-1)!.id);
    await page.getByTestId(`timeline-step-${lastExtrude}`).dblclick();
    await expect(page.getByTestId("extrude-dialog")).toBeVisible();
    await shot(page, language, "dialog-extrude", 1280, "dark");
    await audit("the extrude dialog, dark, at 1280", '[data-testid="extrude-dialog"]');
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
    app.settings.write({ "theme.mode": "light" });
    await page.reload();
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await expect.poll(async () => (await shown(page)).filter((b) => !b.preview).length, { timeout: 60_000 }).toBe(before.volumes.length);
    await sizeWindow(app.electron, page, 960, 640);

    // -- a failed step: the notice, whole and copyable (the texts of the step are the ones of the language)
    await must(page, "parameter.set", { id: wall.parameter.id, value: "-5 mm" });
    await expect(page.locator('[data-testid^="timeline-step-"][data-state="error"]').first()).toBeVisible({ timeout: 60_000 });
    const failed = page.locator('[data-testid^="timeline-step-"][data-state="error"]').first();
    await expect(async () => {
      // The model may still be computing and draws the timeline again: the menu is opened until it stays open.
      await failed.click({ button: "right" });
      await page.getByTestId("edit-menu-showError").click({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    const notice = page.getByTestId("failure-dialog");
    await expect(notice).toBeVisible();
    await shot(page, language, "failure", 960);
    await audit("the failure notice at 960", '[data-testid="failure-dialog"]');
    await page.keyboard.press("Escape");
    await expect(notice).toHaveCount(0);

    expect(app.errors, "the page wrote no error").toEqual([]);
    expect(problems, `${language}: what the audit of the states found`).toEqual([]);
    testInfo.annotations.push({ type: "language", description: language });
  });
}

