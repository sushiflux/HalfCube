// The lights in the render workspace as a user works with them, in the real program with a shelf: every kind of lamp put down by a click, aimed and moved by pulling, the
// list with its sliders and boxes, groups, a lamp that lost its place, the browser tree, a part that is there several times, the project saved and opened again.
// With HALFCUBE_LAMP_SHOTS=<folder> it saves pictures of all of it, and compares pictures of the real render program with and without the signs on the model.
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { GLOW_COLOURS, kelvinColor } from "../../../app/src/materials/glow.ts";
import { themeKeys } from "../../../app/src/theme/themes.ts";
import { clickWorld, hoverWorld } from "../support/block4.ts";
import { readContrast } from "../support/contrast.ts";
import { engineExecutable } from "../support/electron-app.ts";
import { expect, extrudeWithDialog, fileMenu, makeSketchWithRectangle, openMain, saveAs, test } from "../support/files.ts";
import { openImport, runImport } from "../support/import.ts";
import { bodiesBuilt, boxOn, documentWith, idle, openScene, type V3 } from "../support/inspect.ts";
import { chooseTheme, documentOf, redoByKey, run, undoByKey, undoDepth } from "../support/materials.ts";
import { parts } from "../support/parts.ts";
import { decodePng } from "../support/png.ts";
import { diodes, FRONT, namesAt, SHELF, shelfDocument } from "../support/shelf.ts";
import { closeWindowWithEsc, openWindowWithoutFocus } from "../support/window-on-top.ts";

type App = Parameters<typeof openScene>[0];
type Made = { id: string };
const SHOTS = process.env.HALFCUBE_LAMP_SHOTS;
/** On the wall, on the front of the ball and on the front of the block, all in sight. */
const WALL: V3 = [120, 145, 420], WALL_2: V3 = [-420, 145, 420], BALL: V3 = [-270, -80, 80], BLOCK: V3 = [270, -60, 90];

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(SHOTS, `oberflaeche-${name}.png`) });
}

interface Options {
  doc?: HalfCubeDocument;
  bodies?: number;
  mode?: "light" | "dark";
  lang?: "de" | "en" | "es" | "fr" | "it" | "ru";
  width?: number;
  height?: number;
}
async function open(app: App, o: Options = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), o.doc ?? shelfDocument(), o.bodies ?? 5, { lang: o.lang ?? "de", mode: o.mode ?? "light", scale: 1, size: { width: o.width ?? 1440, height: o.height ?? 900 } });
  // Upright from the front, a little from the side and from above.
  await page.evaluate(() => {
    const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
    vp.setCameraPose({ ...vp.getCameraPose(), target: [0, 0, 400], eye: [520, -2200, 760], up: [0, 0, 1], orthoHeight: 1500 }, false);
  });
  await openRender(page);
  return page;
}
async function openRender(page: Page): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await expect(page.getByTestId("lights")).toBeVisible();
  await idle(page);
}
const lampsOf = async (page: Page) => (await documentOf(page)).lamps ?? [];
const groupsOf = async (page: Page) => (await documentOf(page)).lightGroups ?? [];
const hint = (page: Page) => page.getByTestId("lamp-hint");
const ring = (page: Page) => page.getByTestId("lamp-ring");
const row = (page: Page, key: string) => page.getByTestId(`light-name-${key}`);
/** A menu closes when anything scrolls, so the row is brought into sight first. */
async function rowMenu(page: Page, key: string): Promise<void> {
  await row(page, key).scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await row(page, key).click({ button: "right" });
  await expect(page.getByTestId("light-menu")).toBeVisible();
}
const box = (page: Page, key: string) => page.getByTestId(`light-on-${key}`);
const nothingDragged = (page: Page): Promise<boolean> =>
  page.evaluate(() => (window as unknown as { __halfcube: { model: { lightEditor: { getState(): { current: unknown; waiting: unknown[] } } } } }).__halfcube.model.lightEditor.getState()).then((s) => s.current === null && s.waiting.length === 0);

async function startPlacing(page: Page, kind: "spot" | "bulb" | "panel" | "strip"): Promise<void> {
  await page.getByTestId("lights-add").click();
  await page.getByTestId(`lights-add-${kind}`).click();
  await expect(hint(page)).toBeVisible();
}
/** Puts a lamp down with the mouse and gives its id. */
async function put(page: Page, kind: "spot" | "bulb" | "panel" | "strip", at: V3): Promise<string> {
  const had = (await lampsOf(page)).length;
  await startPlacing(page, kind);
  await hoverWorld(page, at);
  await clickWorld(page, at, kind === "strip" ? "edge" : "face");
  await expect.poll(async () => (await lampsOf(page)).length).toBe(had + 1);
  return (await lampsOf(page)).at(-1)!.id;
}
const centre = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const b = (await page.getByTestId(id).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
async function clientOf(page: Page, p: V3): Promise<{ x: number; y: number }> {
  return page.evaluate((at) => (window as unknown as { __halfcube: { viewport: { worldToClient(p: V3): { x: number; y: number } } } }).__halfcube.viewport.worldToClient(at), p);
}
/** Pulls a handle to a point of the model. */
async function pull(page: Page, id: string, to: V3, end = true): Promise<void> {
  const from = await centre(page, id), at = await clientOf(page, to);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + at.x) / 2, (from.y + at.y) / 2, { steps: 4 });
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.waitForTimeout(80);
  if (end) await page.mouse.up();
}
const near = (p: { x: number; y: number; z: number }, q: V3): number => Math.hypot(p.x - q[0], p.y - q[1], p.z - q[2]);

test.describe("the lights in the render workspace", () => {
  test.beforeEach(() => test.setTimeout(240_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  test("every kind is put down with one click and is one step; saved and opened again they are all there", async ({ app, files }) => {
    const page = await open(app), steps = await undoDepth(page);
    await expect(page.getByTestId("lights-empty")).toBeVisible();
    await expect(page.getByTestId("tree-row-lamps")).toHaveCount(0);
    await shot(page, "01-leer");
    await page.getByTestId("lights-add").click();
    await shot(page, "02-menue");
    await page.keyboard.press("Escape");

    // Esc puts nothing down.
    await startPlacing(page, "spot");
    await hoverWorld(page, WALL);
    await expect(page.locator("[data-testid^=lamp-sign-z]")).toHaveCount(1);
    await expect(page.locator("[data-testid^=light-row-]")).toHaveCount(0);
    await shot(page, "03-setzen");
    // With a window on top, Esc closes the window and the lamp still hangs on the pointer.
    await openWindowWithoutFocus(page);
    await closeWindowWithEsc(page);
    await expect(hint(page)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(hint(page)).toHaveCount(0);
    expect([await lampsOf(page), await undoDepth(page), await nothingDragged(page)]).toEqual([[], steps, true]);

    const spot = await put(page, "spot", WALL);
    expect(await undoDepth(page)).toBe(steps + 1);
    expect(near((await lampsOf(page))[0]!.kind === "spot" ? ((await lampsOf(page))[0] as { seat: { at: { x: number; y: number; z: number } } }).seat.at : { x: 0, y: 0, z: 0 }, WALL)).toBeLessThan(5);
    await expect(row(page, `lamp:${spot}`)).toContainText("Strahler");
    await expect(row(page, `lamp:${spot}`)).toContainText("sitzt auf: Wand");
    await expect(hint(page)).toContainText("Zieh den Ring");
    await expect(ring(page)).toBeVisible();
    await shot(page, "04-gesetzt");
    await put(page, "bulb", WALL_2);
    await expect(ring(page)).toHaveCount(0);
    await put(page, "panel", [420, 145, 420]);
    await shot(page, "05-leuchtflaeche");
    await put(page, "strip", FRONT);
    await shot(page, "06-streifen");
    const lamps = await lampsOf(page);
    expect([lamps.map((l) => l.kind), await undoDepth(page)]).toEqual([["spot", "bulb", "panel", "strip"], steps + 4]);
    await expect(page.getByTestId("lamps-count")).toHaveText("4");

    const path = files.path("Regal.hcube");
    await files.answerSave(path);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText(basename(path));
    await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
    await run(page, "document.new", {});
    await expect.poll(() => lampsOf(page)).toEqual([]);
    await files.answerOpen(path);
    await run(page, "document.open", {});
    await bodiesBuilt(page, 5);
    expect(await lampsOf(page)).toEqual(lamps);
    // A document opens in the design workspace; its tree has the lamps there too.
    await expect(page.locator("[data-testid^='tree-row-lamp:']")).toHaveCount(4);
    await openRender(page);
    await expect(page.locator("[data-testid^=light-row-lamp]")).toHaveCount(4);
  });

  test("the ring is pulled onto the target and the lamp somewhere else: live, one step each, Esc takes it back", async ({ app }) => {
    const page = await open(app), id = await put(page, "spot", WALL), steps = await undoDepth(page);
    const lamp = async () => (await lampsOf(page))[0] as Extract<Awaited<ReturnType<typeof lampsOf>>[number], { kind: "spot" }>;
    await pull(page, "lamp-ring", BALL, false);
    expect((await lamp()).target).toBeUndefined();
    expect(await nothingDragged(page)).toBe(false);
    await shot(page, "07-ausrichten");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect([(await lamp()).target, await undoDepth(page), await nothingDragged(page)]).toEqual([undefined, steps, true]);

    await pull(page, "lamp-ring", BALL);
    await expect.poll(async () => (await lamp()).target?.body).toBe(SHELF.ball);
    expect(near((await lamp()).target!.at, BALL)).toBeLessThan(8);
    expect(await undoDepth(page)).toBe(steps + 1);
    await expect(hint(page)).toHaveCount(0);
    const at = await clientOf(page, BALL), shown = await centre(page, "lamp-ring");
    expect(Math.hypot(at.x - shown.x, at.y - shown.y)).toBeLessThan(4);
    await shot(page, "08-ausgerichtet");

    await pull(page, `lamp-sign-${id}`, WALL_2);
    await expect.poll(async () => near((await lamp()).seat.at, WALL_2)).toBeLessThan(8);
    expect([(await lamp()).target?.body, await undoDepth(page)]).toEqual([SHELF.ball, steps + 2]);
    await undoByKey(page);
    await undoByKey(page);
    expect((await lamp()).target).toBeUndefined();
    await redoByKey(page);
    expect((await lamp()).target?.body).toBe(SHELF.ball);

    // Beside the model the ring is a point in the air.
    const free = await clientOf(page, [900, 0, 300]), from = await centre(page, "lamp-ring");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(free.x, free.y, { steps: 6 });
    await page.waitForTimeout(80);
    await page.mouse.up();
    await expect(ring(page)).toHaveAttribute("data-fixed", "true");
    // Straight ahead again, from the menu of the row.
    await rowMenu(page, `lamp:${id}`);
    await shot(page, "09-zeilenmenue");
    await page.getByTestId("light-menu-straight").click();
    await expect.poll(async () => (await lamp()).target).toBeUndefined();
    // A click into the empty view lets go of it.
    await page.mouse.click(free.x, free.y);
    await expect(ring(page)).toHaveCount(0);
  });

  test("the sliders, the coloured light and the sizes; a box switches, the name is typed in the row", async ({ app }) => {
    const page = await open(app), id = await put(page, "spot", WALL), key = `lamp:${id}`, steps = await undoDepth(page);
    const first = async () => (await lampsOf(page)).find((l) => l.id === id)! as unknown as Record<string, unknown>;
    await page.getByTestId("light-strength").focus();
    await page.keyboard.press("End");
    await expect.poll(async () => (await first())["strength"]).toBe(100);
    await page.getByTestId("light-kelvin").focus();
    await page.keyboard.press("Home");
    await expect.poll(async () => (await first())["color"]).toBe(kelvinColor(1900));
    const cone = (await page.getByTestId("light-cone").boundingBox())!;
    await page.mouse.move(cone.x + cone.width * 0.3, cone.y + 12);
    await page.mouse.down();
    await page.mouse.move(cone.x + cone.width * 0.6, cone.y + 12, { steps: 5 });
    expect((await first())["cone"]).toBe(45);
    await page.mouse.up();
    await expect.poll(async () => (await first())["cone"]).toBeGreaterThan(80);
    expect(await undoDepth(page)).toBe(steps + 3);
    await page.getByTestId("light-coloured").click();
    await page.getByTestId("light-colour-turquoise").click();
    await expect.poll(async () => (await first())["color"]).toBe(GLOW_COLOURS[3].color);
    await shot(page, "10-bunt");

    const lift = page.getByTestId("light-lift");
    await lift.fill("-3");
    await expect(page.getByTestId("light-message")).toContainText("Abstand: 0");
    await expect(lift).toHaveAttribute("aria-invalid", "true");
    await lift.press("Escape");
    expect((await first())["lift"]).toBeUndefined();
    await lift.fill("25");
    await lift.press("Enter");
    await expect.poll(async () => (await first())["lift"]).toBe(25);

    await box(page, key).uncheck();
    await expect.poll(async () => (await first())["off"]).toBe(true);
    await expect(page.getByTestId(`light-row-${key}`)).toHaveAttribute("data-shines", "false");
    await row(page, key).focus();
    await page.keyboard.press("F2");
    await page.getByTestId("light-rename").fill("Leselampe");
    await page.keyboard.press("Enter");
    await expect(row(page, key)).toContainText("Leselampe");
    await expect(page.getByTestId(`tree-row-${key}`)).toContainText("Leselampe");

    // The browser tree: its eye is the same switch, and it takes the lamp away.
    await page.getByTestId(`tree-eye-${key}`).click();
    await expect(box(page, key)).toBeChecked();
    await page.getByTestId(`tree-row-${key}`).click({ button: "right" });
    await page.getByTestId("lamp-menu-delete").click();
    await expect.poll(async () => (await lampsOf(page)).length).toBe(0);
    await undoByKey(page);
    await expect(row(page, key)).toBeVisible();
  });

  test("what is held when it goes away leaves nothing behind: undo takes the lamp, the tab is changed", async ({ app }) => {
    const page = await open(app), id = await put(page, "spot", WALL);
    const hold = async (slider: string): Promise<void> => {
      await page.getByTestId(slider).scrollIntoViewIfNeeded();
      const at = (await page.getByTestId(slider).boundingBox())!;
      await page.mouse.move(at.x + at.width * 0.4, at.y + at.height / 2);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width * 0.8, at.y + at.height / 2, { steps: 5 });
    };
    const cone = async () => ((await lampsOf(page)).find((l) => l.id === id) as unknown as { cone: number } | undefined)?.cone;
    await hold("light-cone");
    expect(await nothingDragged(page)).toBe(false);
    await undoByKey(page);
    await expect.poll(cone).toBeUndefined();
    await expect.poll(() => nothingDragged(page)).toBe(true);
    await page.mouse.up();
    await redoByKey(page);
    await expect.poll(cone).toBe(45);
    // The lamp itself, and its ring; it stays the chosen one.
    for (const handle of [`lamp-sign-${id}`, "lamp-ring"]) {
      await pull(page, handle, BALL, false);
      expect(await nothingDragged(page)).toBe(false);
      await undoByKey(page);
      await expect.poll(cone).toBeUndefined();
      await expect.poll(() => nothingDragged(page)).toBe(true);
      await page.mouse.up();
      await redoByKey(page);
      await expect.poll(cone).toBe(45);
      expect(await nothingDragged(page)).toBe(true);
    }
    // The light of the picture, which has a preview of its own.
    await page.getByTestId("render-finer").click();
    const direction = page.getByTestId("render-direction"), was = await direction.getAttribute("data-value");
    await hold("render-direction");
    await expect(direction).not.toHaveAttribute("data-value", was!);
    const steps = await undoDepth(page);
    await page.getByTestId("render-tab-surfaces").dispatchEvent("click");
    await expect(direction).toHaveCount(0);
    await page.mouse.up();
    await page.getByTestId("render-tab-light").click();
    await expect(direction).toHaveAttribute("data-value", was!);
    expect(await undoDepth(page)).toBe(steps);
  });

  test("Delete takes the lamp of the row with the keyboard, not the chosen one; a refused click in the tree says why in plain words", async ({ app }) => {
    const page = await open(app), a = await put(page, "bulb", WALL), b = await put(page, "bulb", WALL_2);
    await row(page, `lamp:${a}`).click();
    await expect(row(page, `lamp:${a}`)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowDown");
    await expect(row(page, `lamp:${b}`)).toBeFocused();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await lampsOf(page)).map((l) => l.id)).toEqual([a]);

    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
    await page.evaluate(() => {
      const { workspace } = (window as unknown as { __halfcube: { model: { commands: { workspace: { claimDialog(kind: string): (() => void) | null } } } } }).__halfcube.model.commands;
      (window as unknown as { release: (() => void) | null }).release = workspace.claimDialog("extrude");
    });
    await page.getByTestId(`tree-eye-lamp:${a}`).click();
    await expect(page.getByTestId("status-bar")).toContainText("Ein Dialog ist offen. Bestätige oder schließe ihn zuerst.");
    await page.evaluate(() => (window as unknown as { release: () => void }).release());
    expect((await lampsOf(page))[0]!.off).toBeUndefined();
  });

  test("a group of many: made from the chosen rows, one colour for all, off and on, brighter, dissolved", async ({ app }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await run(page, "body.setGlow", { bodies: diodes, on: true, strength: 20 });
    const id = (((await run(page, "lamp.create", { kind: "bulb", name: "Birne", seat: { body: SHELF.wall, face: (await namesAt(page, SHELF.wall, WALL)).face, point: { x: WALL[0], y: WALL[1], z: WALL[2] } } })) as Made)).id;
    await expect(page.locator("[data-testid^=light-row-body]")).toHaveCount(diodes.length);
    await row(page, `body:${diodes[0]}`).click();
    await row(page, `body:${diodes.at(-1)}`).click({ modifiers: ["Shift"] });
    await row(page, `lamp:${id}`).click({ modifiers: ["Control"] });
    await expect(page.getByTestId("lights-title")).toHaveText(`${diodes.length + 1} ausgewählt`);
    await shot(page, "11-mehrere");
    const steps = await undoDepth(page);
    await page.getByTestId("lights-group").click();
    await expect(page.getByTestId("light-rename")).toBeFocused();
    await page.getByTestId("light-rename").fill("Regal");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await groupsOf(page)).map((g) => [g.name, g.members.length])).toEqual([["Regal", diodes.length + 1]]);
    expect(await undoDepth(page)).toBe(steps + 2);
    const group = (await groupsOf(page))[0]!, key = `group:${group.id}`;
    // Folded, the long list is one row.
    await expect(page.locator("[data-testid^=light-row-]")).toHaveCount(1);
    await expect(row(page, key)).toContainText(`${diodes.length + 1} Leuchten`);

    await page.getByTestId("group-coloured").click();
    await page.getByTestId("group-colour-violet").click();
    const violet = GLOW_COLOURS[5].color;
    await expect.poll(async () => [...new Set([(await lampsOf(page))[0]!.color, ...((await documentOf(page)).appearances ?? []).flatMap((a) => (a.glow ? [a.glow.color] : []))])]).toEqual([violet]);
    await page.getByTestId("group-brightness").focus();
    await page.keyboard.press("PageDown");
    await expect.poll(async () => (await groupsOf(page))[0]!.brightness).toBe(0.7);
    await shot(page, "12-gruppe");
    await box(page, key).uncheck();
    await expect.poll(async () => (await groupsOf(page))[0]!.off).toBe(true);
    await page.getByTestId(`light-fold-${group.id}`).click();
    await expect(page.locator("[data-testid^=light-row-]")).toHaveCount(diodes.length + 2);
    await expect(page.locator("[data-testid^=light-row-body][data-shines=true]")).toHaveCount(0);
    await shot(page, "13-gruppe-offen");
    // Each keeps its own switch.
    await expect(box(page, `body:${diodes[0]}`)).toBeChecked();
    await rowMenu(page, `lamp:${id}`);
    await page.getByTestId("light-menu-leave").click();
    await expect.poll(async () => (await groupsOf(page))[0]!.members.length).toBe(diodes.length);
    await rowMenu(page, `lamp:${id}`);
    await page.getByTestId(`light-menu-into-${group.id}`).click();
    await expect.poll(async () => (await groupsOf(page))[0]!.members.length).toBe(diodes.length + 1);
    await rowMenu(page, key);
    await page.getByTestId("light-menu-dissolve").click();
    await expect.poll(async () => (await groupsOf(page)).length).toBe(0);
    expect(await lampsOf(page)).toHaveLength(1);
  });

  /** The colour a body glows with in the 3D view. */
  const glowOf = (page: Page, body: string): Promise<string | undefined> =>
    page.evaluate((id) => (window as unknown as { __halfcube: { viewport: { getBodyLook(id: string): { body: { glow?: { color: string } } | null } | null } } }).__halfcube.viewport.getBodyLook(id)?.body?.glow?.color, body);
  const ends = async (page: Page) => [await glowOf(page, diodes[0]!), await glowOf(page, diodes.at(-1)!)];

  test("a still gradient over a group: chosen, its colours, reversed, one step each, nothing above moves, by keyboard, saved and opened again", async ({ app, files }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    const [, orange, , , blue, violet] = GLOW_COLOURS.map((c) => c.color) as [string, string, string, string, string, string];
    const red = GLOW_COLOURS[0].color, white = "#ffffff";
    await run(page, "body.setGlow", { bodies: diodes, on: true, color: white, strength: 20 });
    const { id } = (await run(page, "lightGroup.create", { name: "Regal", members: diodes.map((body) => ({ kind: "body", body })) })) as Made;
    await row(page, `group:${id}`).click();
    const gradient = async () => (await groupsOf(page))[0]!.gradient;
    const none = page.getByTestId("group-gradient-none"), on = page.getByTestId("group-gradient-on"), swatch = (name: string) => page.getByTestId(`group-gradient-colour-${name}`);
    await expect(none).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("group-coloured")).toBeVisible();
    await shot(page, "30-verlauf-ohne");
    /** Where the tiles stand under the slider of the brightness, however the panel is scrolled. */
    const places = async () => {
      const [top, a, b] = await Promise.all([page.getByTestId("group-brightness"), none, on].map(async (l) => (await l.boundingBox())!));
      return [a, b].map((at) => [at!.x, at!.y - top!.y, at!.width, at!.height].map(Math.round));
    };
    const before = await places(), steps = await undoDepth(page);

    await on.click();
    await expect.poll(gradient).toEqual({ colors: [orange, violet, blue] });
    expect(await undoDepth(page)).toBe(steps + 1);
    await expect.poll(() => ends(page)).toEqual([orange, blue]);
    // Nothing else gives a colour while the gradient does.
    await expect(page.getByTestId("group-coloured")).toHaveCount(0);
    await expect(page.getByTestId("group-kelvin")).toHaveCount(0);
    await expect(page.getByTestId("group-gradient-note")).toBeVisible();
    expect(await places()).toEqual(before);
    await shot(page, "31-verlauf-an");

    await swatch("red").click();
    await expect.poll(gradient).toEqual({ colors: [orange, violet, blue, red] });
    await expect.poll(() => ends(page)).toEqual([orange, red]);
    await swatch("red").click();
    await swatch("violet").click();
    await expect.poll(gradient).toEqual({ colors: [orange, blue] });
    // Two stay.
    await expect(swatch("blue")).toHaveAttribute("aria-disabled", "true");
    await swatch("blue").click({ force: true });
    await expect.poll(gradient).toEqual({ colors: [orange, blue] });
    await page.getByTestId("group-gradient-reverse").click();
    await expect.poll(gradient).toEqual({ colors: [orange, blue], reversed: true });
    await expect.poll(() => ends(page)).toEqual([blue, orange]);
    expect(await places()).toEqual(before);
    await shot(page, "32-verlauf-umgekehrt");
    expect(await undoDepth(page)).toBe(steps + 5);
    await undoByKey(page);
    await expect.poll(() => ends(page)).toEqual([orange, blue]);
    await redoByKey(page);
    await expect.poll(() => ends(page)).toEqual([blue, orange]);

    // A hidden light keeps its step: the others do not jump.
    const inner = await Promise.all([1, 5, 10].map((i) => glowOf(page, diodes[i]!)));
    // Written directly: the eye of a part belongs to the design workspace.
    await page.evaluate((hidden) => (window as unknown as { __halfcube: { model: { document: { commit(next: (doc: HalfCubeDocument) => HalfCubeDocument): object } } } }).__halfcube.model.document.commit((doc) => ({ ...doc, components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (hidden.includes(b.id) ? { ...b, visible: false } : b)) })) })), [diodes[0]!, diodes[3]!]);
    await expect.poll(() => Promise.all([1, 5, 10].map((i) => glowOf(page, diodes[i]!)))).toEqual(inner);
    await undoByKey(page);

    // Their own colour is still theirs.
    await none.click();
    await expect.poll(gradient).toBeUndefined();
    await expect.poll(() => ends(page)).toEqual([white, white]);
    expect(await places()).toEqual(before);
    // By keyboard: the arrows choose the tile, Tab and Space work the rest; back on, it is what it was.
    await none.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(gradient).toEqual({ colors: [orange, blue], reversed: true });
    await expect(on).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("group-gradient-reverse")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(gradient).toEqual({ colors: [orange, blue] });
    await page.keyboard.press("Tab");
    await expect(swatch("red")).toBeFocused();
    await page.keyboard.press("Space");
    await expect.poll(gradient).toEqual({ colors: [orange, blue, red] });
    await shot(page, "33-verlauf-tastatur");

    // One light of the group has no colour of its own to set while the gradient is on.
    await page.getByTestId(`light-fold-${id}`).click();
    await row(page, `body:${diodes[0]}`).click();
    await expect(page.getByTestId("light-colour-by")).toBeVisible();
    await expect(page.getByTestId("light-kelvin")).toHaveCount(0);
    await expect(page.getByTestId("light-strength")).toBeVisible();
    await shot(page, "34-verlauf-einzeln");

    const stored = await gradient(), path = files.path("Verlauf.hcube");
    await saveAs(page, files, path);
    await run(page, "document.new", {});
    await expect.poll(() => groupsOf(page)).toEqual([]);
    await files.answerOpen(path);
    await run(page, "document.open", {});
    await bodiesBuilt(page, 5 + diodes.length);
    expect(await gradient()).toEqual(stored);
    await expect.poll(() => ends(page)).toEqual([orange, red]);
  });

  test("the gradient is readable in every theme, light and dark", async ({ app }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length, width: 1200, height: 860 });
    await run(page, "body.setGlow", { bodies: diodes, on: true, strength: 20 });
    const { id } = (await run(page, "lightGroup.create", { name: "Regal", members: diodes.map((body) => ({ kind: "body", body })) })) as Made;
    await run(page, "lightGroup.setGradient", { group: id, gradient: { colors: [GLOW_COLOURS[1].color, GLOW_COLOURS[4].color] } });
    await row(page, `group:${id}`).click();
    for (const mode of ["light", "dark"] as const) {
      for (const theme of themeKeys) {
        await chooseTheme(page, theme, mode);
        await page.getByTestId("group-gradient-on").focus();
        const found = await readContrast(page, [
          { name: "note", selector: "[data-testid=group-gradient-note]", need: 4.5 },
          { name: "chosen tile", selector: "[data-testid=group-gradient-on] > span:nth-of-type(2)", need: 4.5 },
          { name: "other tile", selector: "[data-testid=group-gradient-none] > span:nth-of-type(2)", need: 4.5 },
          { name: "reverse", selector: "[data-testid=group-gradient-reverse]", need: 4.5 },
        ]);
        for (const f of found) expect(f.ratio, `${theme} ${mode}: ${f.name}`).toBeGreaterThanOrEqual(f.need);
        if (theme === themeKeys[0]) {
          await page.getByTestId("group-gradient-colour-blue").scrollIntoViewIfNeeded();
          await shot(page, `35-verlauf-${mode}`);
        }
      }
    }
  });

  for (const lang of ["en", "es", "fr", "it", "ru"] as const) {
    test(`nothing of the gradient is cut (${lang})`, async ({ app }) => {
      const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length, lang, width: 1200, height: 860 });
      await run(page, "body.setGlow", { bodies: diodes, on: true, strength: 20 });
      const { id } = (await run(page, "lightGroup.create", { name: "Regal", members: diodes.map((body) => ({ kind: "body", body })) })) as Made;
      await run(page, "lightGroup.setGradient", { group: id, gradient: { colors: [GLOW_COLOURS[1].color, GLOW_COLOURS[4].color] } });
      await row(page, `group:${id}`).click();
      await expect(page.getByTestId("group-gradient-note")).toBeVisible();
      const cut = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-testid=group-colour] *")].filter((el) => el.children.length === 0 && (el.textContent ?? "").trim() !== "" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
      expect(cut).toEqual([]);
      await page.getByTestId("group-gradient-colour-blue").scrollIntoViewIfNeeded();
      await shot(page, `36-verlauf-${lang}`);
    });
  }

  test("300 lights: the list comes in portions, a folded group is one row, and one colour for all follows the pointer", async ({ app }) => {
    const ids = Array.from({ length: 300 }, (_, i) => `b${i + 1}`);
    const doc = documentWith(ids.map((body, i) => boxOn(`f${i + 1}`, `D${i + 1}`, [40 * (i % 25) - 480, 60 * Math.floor(i / 25)], [20, 20, 20], { body })), ids.map((id, i) => ({ id, name: `Diode ${i + 1}`, createdBy: `f${i + 1}` })));
    const page = await open(app, { doc, bodies: 300 });
    await run(page, "body.setGlow", { bodies: ids, on: true, strength: 20 });
    const rows = page.locator("[data-testid^=light-row-]");
    await expect(rows).toHaveCount(60);
    await page.getByTestId("lights-more:").click();
    await expect(rows).toHaveCount(300);
    await row(page, `body:${ids[0]}`).click();
    await page.keyboard.press("Control+a");
    await expect(page.getByTestId("lights-title")).toHaveText("300 ausgewählt");
    await page.getByTestId("lights-group").click();
    await page.getByTestId("light-rename").press("Enter");
    await expect(rows).toHaveCount(1);
    await page.getByTestId("group-coloured").click();
    const hue = (await page.getByTestId("group-hue").boundingBox())!, steps = await undoDepth(page);
    await page.mouse.move(hue.x + 20, hue.y + 10);
    await page.mouse.down();
    const times: number[] = [];
    for (let i = 1; i <= 12; i++) {
      const from = Date.now();
      await page.mouse.move(hue.x + 20 + 18 * i, hue.y + 10);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      times.push(Date.now() - from);
    }
    await page.mouse.up();
    times.sort((a, b) => a - b);
    console.info(`one colour for 300 lights while the slider is pulled: ${times[6]} ms per step in the middle, ${times.at(-1)} ms at most (two frames included)`);
    expect(times[6]).toBeLessThan(250);
    await expect.poll(() => undoDepth(page)).toBe(steps + 1);
  });

  test("a part that is there three times: the lamp comes to every place, or only to the one that is clicked; more lamps than the view draws are named", async ({ app }) => {
    const page = await open(app, { doc: parts(), bodies: parts().components.flatMap((c) => c.bodies).length });
    await page.evaluate(() => {
      const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): object; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
      vp.setCameraPose({ ...vp.getCameraPose(), target: [0, 30, 5], eye: [60, -250, 220], up: [0, 0, 1], orthoHeight: 170 }, false);
    });
    await idle(page);
    const signs = page.locator("[data-testid^=lamp-sign-z]");
    const spots = await page.evaluate(() => {
      const { model } = (window as unknown as { __halfcube: { model: { commands: { workspace: { renderPlaces(): { body: string; path: string }[] } } } } }).__halfcube;
      return model.commands.workspace.renderPlaces();
    });
    const body = spots.find((p) => spots.filter((q) => q.body === p.body).length === 3)!.body;
    // The first point of the window that shows this part.
    const at = await page.evaluate((id) => {
      const { viewport } = (window as unknown as { __halfcube: { viewport: { surfaceAt(x: number, y: number): { bodyId: string } | null } } }).__halfcube;
      const view = document.querySelector("[data-testid=viewport]")!.getBoundingClientRect();
      for (let y = view.top + 110; y < view.bottom - 90; y += 6) for (let x = view.left + 40; x < view.right - 40; x += 6) if (viewport.surfaceAt(x, y)?.bodyId.includes(id) && viewport.surfaceAt(x + 4, y + 4)?.bodyId.includes(id)) return { x: x + 2, y: y + 2 };
      return null;
    }, body);
    expect(at).not.toBeNull();
    for (const [only, places] of [[false, 3], [true, 1]] as const) {
      await startPlacing(page, "bulb");
      if (only) await page.getByTestId("lamp-only-here").check();
      await page.mouse.move(at!.x, at!.y, { steps: 3 });
      await expect(signs).toHaveCount(only ? 4 : places);
      if (only) await shot(page, "18-nur-hier");
      await page.mouse.click(at!.x, at!.y);
      await expect(hint(page)).toHaveCount(0);
      await expect(signs).toHaveCount(only ? 4 : places);
    }
    await expect(page.getByTestId("lights-left")).toHaveCount(0);

    // Pulled onto the same part at another place, the lamp stays with the part.
    const [first] = await lampsOf(page), other = await page.evaluate(([id, x0, y0]) => {
      const { viewport } = (window as unknown as { __halfcube: { viewport: { surfaceAt(x: number, y: number): { bodyId: string } | null } } }).__halfcube;
      const view = document.querySelector("[data-testid=viewport]")!.getBoundingClientRect(), own = viewport.surfaceAt(x0, y0)!.bodyId;
      for (let y = view.top + 110; y < view.bottom - 90; y += 6) for (let x = view.left + 40; x < view.right - 40; x += 6) {
        const hit = [viewport.surfaceAt(x, y), viewport.surfaceAt(x + 4, y + 4)];
        if (hit.every((h) => h !== null && h.bodyId.includes(id) && h.bodyId !== own)) return { x: x + 2, y: y + 2 };
      }
      return null;
    }, [body, at!.x, at!.y] as const);
    expect(other).not.toBeNull();
    const steps = await undoDepth(page);
    await page.mouse.move(at!.x, at!.y);
    await page.getByTestId(`lamp-sign-${first!.id}`).evaluateAll((all, p) => {
      const near = all.map((e) => ({ e, r: e.getBoundingClientRect() })).find(({ r }) => Math.hypot(r.x + r.width / 2 - p.x, r.y + r.height / 2 - p.y) < 30)!;
      near.e.setAttribute("data-pulled", "");
    }, at!);
    const from = (await page.locator("[data-pulled]").boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(other!.x, other!.y, { steps: 6 });
    await page.waitForTimeout(80);
    await page.mouse.up();
    await expect.poll(() => undoDepth(page)).toBe(steps + 1);
    expect((await lampsOf(page))[0]!.in).toBe(first!.in);
    await expect(page.getByTestId(`lamp-sign-${first!.id}`)).toHaveCount(3);
    await undoByKey(page);

    // A spotlight at all three places, pulled onto the plate, which is no part of the bracket: its target is a fixed point, and the status bar says so.
    await startPlacing(page, "spot");
    await page.mouse.move(at!.x, at!.y, { steps: 3 });
    await page.mouse.click(at!.x, at!.y);
    await expect(ring(page)).toBeVisible();
    await pull(page, "lamp-ring", [0, 62, 3]);
    await expect(page.getByTestId("status-bar")).toContainText("Diese Leuchte gibt es mehrmals. Ihr Ziel folgt deshalb dem angeklickten Teil nicht, wenn du es verschiebst.");
    const spot = (await lampsOf(page)).at(-1) as unknown as { target: { body?: string; at: object } };
    expect([spot.target.body, typeof spot.target.at]).toEqual([undefined, "object"]);
    await shot(page, "22-festes-ziel");
    await undoByKey(page);
    await undoByKey(page);
    await expect.poll(async () => (await lampsOf(page)).length).toBe(2);
    const { seat } = (await lampsOf(page))[0] as unknown as { seat: { body: string; face: string; at: unknown } };
    for (let i = 0; i < 10; i++) await run(page, "lamp.create", { kind: "bulb", seat: { body: seat.body, face: seat.face, point: seat.at } });
    await expect(page.getByTestId("lights-left")).toBeVisible();
    await page.getByTestId("lights-left").scrollIntoViewIfNeeded();
    await shot(page, "19-nur-die-hellsten");
  });

  test("a lamp of a part from a file is locked and says why, and still goes into a group", async ({ app, files }) => {
    const { page } = app, part = files.path("Lampe.hcube"), host = files.path("Zimmer.hcube");
    await openMain(app, "de");
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "10");
    await bodiesBuilt(page, 1);
    /** A place on the one body that is there. */
    const place = async () => {
      const body = (await documentOf(page)).components.flatMap((c) => c.bodies)[0]!.id;
      const { face, ...point } = await page.evaluate(() => {
        const view = (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { faces: { name: string; triangleStart: number }[]; mesh: { positions: ArrayLike<number>; indices: ArrayLike<number> } }[] } } } }).__halfcube.model.getModelView().bodies[0]!;
        const { name, triangleStart } = view.faces[0]!, k = view.mesh.indices[3 * triangleStart]!, p = view.mesh.positions;
        return { face: name, x: p[3 * k]!, y: p[3 * k + 1]!, z: p[3 * k + 2]! };
      });
      return { body, face, point };
    };
    const inFile = await place();
    for (const name of ["Birne", "Zweite"]) await run(page, "lamp.create", { kind: "bulb", name, seat: inFile });
    await saveAs(page, files, part);
    await fileMenu(page, "new");
    await bodiesBuilt(page, 0);
    // A body and a lamp of this project itself.
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "10");
    await bodiesBuilt(page, 1);
    const own = ((await run(page, "lamp.create", { kind: "bulb", name: "Eigene", seat: await place() })) as Made).id;
    await openImport(page, files, part);
    await page.getByTestId("import-target-linked").click();
    await runImport(page);
    await bodiesBuilt(page, 2);
    await saveAs(page, files, host);
    await openRender(page);
    const guests = (await lampsOf(page)).filter((l) => l.id !== own), { id } = guests[0]!, key = `lamp:${id}`;
    await expect(box(page, key)).toBeDisabled();
    await row(page, key).click();
    await expect(page.getByTestId("light-locked")).toContainText("„Lampe“ kommt aus einer Datei");
    await expect(page.getByTestId("light-details")).toHaveCount(0);
    await shot(page, "20-aus-datei");
    await rowMenu(page, key);
    await expect(page.getByTestId("light-menu-remove")).toHaveCount(0);
    await page.getByTestId("light-menu-group").click();
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await groupsOf(page)).map((g) => g.members)).toEqual([[{ kind: "lamp", lamp: id }]]);
    await box(page, `group:${(await groupsOf(page))[0]!.id}`).uncheck();
    await expect(page.locator(`[data-testid="light-fold-${(await groupsOf(page))[0]!.id}"]`)).toBeVisible();
    expect((await groupsOf(page))[0]!.off).toBe(true);

    // One colour for the group: the lamps of the file keep theirs, and the status bar says how many, also when there is nothing else in the group.
    const group = (await groupsOf(page))[0]!.id, before = guests.map((l) => l.color);
    const colour = async (name: string) => {
      const coloured = page.getByTestId("group-coloured");
      if ((await page.getByTestId("group-details").count()) === 0) await row(page, `group:${group}`).click();
      if ((await page.getByTestId(`group-colour-${name}`).count()) === 0) await coloured.click();
      await page.getByTestId(`group-colour-${name}`).click();
    };
    await colour("violet");
    await expect(page.getByTestId("status-bar")).toContainText("1 Leuchte kommt aus einer anderen Datei und behält ihre Farbe.");
    await run(page, "lightGroup.add", { group, members: [{ kind: "lamp", lamp: guests[1]!.id }, { kind: "lamp", lamp: own }] });
    await colour("green");
    await expect(page.getByTestId("status-bar")).toContainText("2 Leuchten kommen aus einer anderen Datei und behalten ihre Farbe.");
    await shot(page, "21-behalten-farbe");
    const now = await lampsOf(page);
    expect(guests.map((g) => now.find((l) => l.id === g.id)?.color)).toEqual(before);
    expect(now.find((l) => l.id === own)?.color).toBe(GLOW_COLOURS[2].color);
  });

  test("a lamp that lost its place says so, and is put on again", async ({ app }) => {
    const page = await open(app), id = await put(page, "bulb", BLOCK), key = `lamp:${id}`;
    await page.getByTestId("workspace-button").click();
    await page.getByTestId("workspace-design").click();
    await run(page, "timeline.delete", { steps: ["f7"] });
    await bodiesBuilt(page, 4);
    await expect(page.getByTestId(`tree-row-${key}`).getByTestId("lamp-row-missing")).toBeVisible();
    // From the tree straight to it.
    await page.getByTestId(`tree-row-${key}`).dblclick();
    await expect(page.getByTestId("light-missing")).toContainText("gibt es nicht mehr");
    await expect(row(page, key)).toContainText("Ihr Teil fehlt");
    await expect(page.locator("[data-testid^=lamp-sign-z]")).toHaveCount(0);
    await shot(page, "14-verloren");
    await idle(page);
    await page.getByTestId("light-move").click();
    await expect(hint(page)).toBeVisible();
    await hoverWorld(page, WALL);
    await clickWorld(page, WALL, "face");
    await expect.poll(async () => ((await lampsOf(page))[0] as { seat: { body: string } }).seat.body).toBe(SHELF.wall);
    await expect(page.getByTestId("light-missing")).toHaveCount(0);
    await expect(page.locator("[data-testid^=lamp-sign-z]")).toHaveCount(1);
  });

  test("the signs are on the page only: not in the view's own picture, and gone under a rendered one", async ({ app }) => {
    const page = await open(app);
    const capture = async () => {
      await page.mouse.move(5, 5);
      await idle(page);
      return decodePng(Buffer.from(await page.evaluate(async () => Array.from((await (window as unknown as { __halfcube: { viewport: { capture(side: number): Promise<Uint8Array> } } }).__halfcube.viewport.capture(900))))));
    };
    const without = await capture(), id = await put(page, "spot", WALL);
    await pull(page, "lamp-ring", BALL);
    await box(page, `lamp:${id}`).uncheck();
    await expect(ring(page)).toBeVisible();
    const after = await capture();
    expect(after.data.reduce((n, v, i) => (Math.abs(v - without.data[i]!) > 3 ? n + 1 : n), 0) / after.data.length).toBeLessThan(0.0005);

    const real = join(dirname(engineExecutable()), "halfcube-render.exe"), withReal = SHOTS !== undefined && existsSync(real);
    if (withReal) {
      await app.electron.evaluate((_, exe) => void (process.env.HALFCUBE_RENDER_EXE = exe), real);
      test.setTimeout(900_000);
    }
    const picture = async () => {
      type Model = { __halfcube: { model: { render: { getState(): { last: { job: number; kind: string; checksum: string } | null } }; pictures: { byChecksum(c: string): { bytes: Uint8Array } } } } };
      const { job } = (await run(page, "render.start", { quality: "draft", size: "small" })) as { job: number };
      await expect.poll(() => page.evaluate(() => (window as unknown as Model).__halfcube.model.render.getState().last?.job), { timeout: 300_000 }).toBe(job);
      await expect(page.getByTestId("lamp-signs")).toHaveCount(0);
      return decodePng(Buffer.from(await page.evaluate(() => {
        const { render, pictures } = (window as unknown as Model).__halfcube.model;
        return Array.from(pictures.byChecksum(render.getState().last!.checksum).bytes);
      })));
    };
    const signed = await picture();
    await shot(page, "15-bild");
    // A click in the list brings the model back, with the signs.
    await box(page, `lamp:${id}`).check();
    await expect(page.getByTestId("lamp-signs")).toBeVisible();
    if (!withReal) return;
    await run(page, "lamp.delete", { lamps: [id] });
    const plain = await picture();
    const off = signed.data.reduce((n, v, i) => (Math.abs(v - plain.data[i]!) > 12 ? n + 1 : n), 0) / plain.data.length;
    console.info(`a rendered picture with a lamp that is off and its signs shown, against one without the lamp: ${(100 * off).toFixed(3)} % of the values differ by more than 12 of 255`);
    expect(off).toBeLessThan(0.002);
  });

  test("the focus of a slider is a ring round its knob that touches no word, at both ends and without a value", async ({ app }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await page.getByTestId("render-finer").click();
    /** The words the ring of the focused slider overlaps, and how far it stands out of the panel. */
    const ringOf = (id: string) =>
      page.evaluate((testId) => {
        const slider = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!, knob = slider.querySelector<HTMLElement>("[data-slider-knob]")!, style = getComputedStyle(knob), k = knob.getBoundingClientRect();
        const by = style.outlineStyle === "none" ? 0 : parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const panel = document.querySelector("[data-testid=render-panel]")!, box = panel.getBoundingClientRect(), hit: string[] = [];
        const texts = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) if (r.left < k.right + by && r.right > k.left - by && r.top < k.bottom + by && r.bottom > k.top - by) hit.push(node.textContent ?? "");
        }
        return { ring: by, own: getComputedStyle(slider).outlineStyle, hit, inside: k.left - by >= box.left && k.right + by <= box.right };
      }, id);
    const good = { ring: 3, own: "none", hit: [], inside: true };
    const check = async (ids: readonly string[]) => {
      for (const id of ids) {
        const slider = page.getByTestId(id);
        await slider.focus();
        for (const key of ["Home", "End"]) {
          await slider.press(key);
          expect(await ringOf(id), `${id} ${key}`).toEqual(good);
        }
      }
    };
    await check(["render-direction", "render-brightness", "render-shadow", "render-warmth"]);
    await page.getByTestId("render-finer").click();
    await put(page, "spot", WALL);
    await check(["light-strength", "light-kelvin", "light-cone"]);
    await page.getByTestId("light-coloured").click();
    await check(["light-hue", "light-saturation"]);
    // Two lights of different colour in a group: no knob, the ring stands where a key begins.
    await run(page, "body.setGlow", { bodies: [diodes[0]], on: true, color: "#ff0000" });
    await run(page, "body.setGlow", { bodies: [diodes[1]], on: true, color: "#00ff00" });
    const { id } = (await run(page, "lightGroup.create", { name: "Paar", members: [{ kind: "body", body: diodes[0] }, { kind: "body", body: diodes[1] }] })) as Made;
    await row(page, `group:${id}`).click();
    await page.getByTestId("group-hue").focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("group-hue")).toHaveAttribute("data-value", "");
    expect(await ringOf("group-hue")).toEqual(good);
    await check(["group-brightness"]);
    await shot(page, "12b-fokus");
  });

  test("only the heading of the section in sight stays at the top", async ({ app }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await run(page, "body.setGlow", { bodies: diodes, on: true, strength: 20 });
    const top = async (to: "top" | "lights" | "end") => {
      await page.evaluate((where) => {
        const lights = document.querySelector<HTMLElement>("[data-testid=lights]")!;
        let view = lights.parentElement!;
        while (view.scrollHeight <= view.clientHeight + 1 || getComputedStyle(view).overflowY === "visible") view = view.parentElement!;
        view.scrollTop = where === "top" ? 0 : where === "end" ? view.scrollHeight : view.scrollTop + lights.getBoundingClientRect().top - view.getBoundingClientRect().top + 60;
      }, to);
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      return page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>("[data-testid=render-light]")!, box = panel.getBoundingClientRect();
        const seen = [...panel.querySelectorAll("h3")].filter((h) => {
          const r = h.getBoundingClientRect();
          return r.top >= box.top - 1 && r.bottom <= box.top + 80;
        });
        return seen.map((h) => h.textContent);
      });
    };
    expect(await top("top")).toEqual(["Stimmung"]);
    expect(await top("lights")).toEqual(["Leuchten"]);
    await shot(page, "23-ueberschrift");
    // At no place of the scrolling does a whole heading stand over nothing: the last row of its section is still under it.
    const bare = await page.evaluate(() => {
      const lights = document.querySelector<HTMLElement>("[data-testid=lights]")!, sections = [document.querySelector<HTMLElement>("[data-testid=render-moods]")!, lights], found: string[] = [];
      let view = lights.parentElement!;
      while (view.scrollHeight <= view.clientHeight + 1 || getComputedStyle(view).overflowY === "visible") view = view.parentElement!;
      const end = view.scrollHeight - view.clientHeight;
      for (let at = 0; at <= end; at += 2) {
        view.scrollTop = at;
        const top = view.getBoundingClientRect().top;
        for (const section of sections) {
          const heading = section.querySelector("h3")!.parentElement!.getBoundingClientRect();
          if (heading.top >= top - 1 && heading.top < top + 2 && section.getBoundingClientRect().bottom - heading.bottom < 30) found.push(`${section.dataset["testid"]} at ${at}`);
        }
      }
      return { found, end };
    });
    expect(bare.end).toBeGreaterThan(300);
    expect(bare.found).toEqual([]);
    // By keyboard back to the moods: the focused tile is not under a heading.
    await page.getByTestId("render-mood-studio").focus();
    const [tile, heading] = [(await page.getByTestId("render-mood-studio").boundingBox())!, (await page.getByTestId("render-moods").locator("h3").boundingBox())!];
    expect(tile.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    expect(await top("top")).toEqual(["Stimmung"]);
  });

  test("readable and with a visible tick in every theme, light and dark, and every language fits", async ({ app }) => {
    const page = await open(app, { doc: shelfDocument({ withDiodes: true }), bodies: 5 + diodes.length });
    await run(page, "body.setGlow", { bodies: diodes.slice(0, 3), on: true, strength: 20 });
    const id = await put(page, "spot", WALL), key = `lamp:${id}`;
    await box(page, `body:${diodes[0]}`).uncheck();
    await page.getByTestId("render-finer").click();
    for (const mode of ["light", "dark"] as const) {
      for (const theme of themeKeys) {
        await chooseTheme(page, theme, mode);
        const found = await readContrast(page, [
          { name: "row", selector: `[data-testid="light-name-${key}"] > span:nth-of-type(2) > span:first-child`, need: 4.5 },
          { name: "second line", selector: `[data-testid="light-name-${key}"] > span:nth-of-type(2) > span:last-child`, need: 4.5 },
          { name: "add", selector: "[data-testid=lights-add]", need: 4.5 },
          { name: "word of a slider", selector: "[data-testid=light-details] h4, [data-testid=light-details] label", need: 4.5 },
          { name: "move", selector: "[data-testid=light-move]", need: 4.5 },
          { name: "remove", selector: "[data-testid=light-remove]", need: 4.5 },
        ]);
        // The ring of the focus, on the tint of the chosen light and on the plain panel.
        await page.getByTestId("light-cone").focus();
        await page.keyboard.press("ArrowRight");
        found.push(...(await readContrast(page, [{ name: "focus of a slider on the tint", selector: "[data-testid=light-cone] [data-slider-knob]", outline: true, need: 3 }])));
        if (theme === themeKeys[0]) await shot(page, `24-fokus-${mode}`);
        await page.getByTestId("render-direction").focus();
        await page.keyboard.press("ArrowRight");
        found.push(...(await readContrast(page, [{ name: "focus of a slider on the panel", selector: "[data-testid=render-direction] [data-slider-knob]", outline: true, need: 3 }])));
        for (const f of found) expect(f.ratio, `${theme} ${mode}: ${f.name}`).toBeGreaterThanOrEqual(f.need);
        // The tick shows when it is ticked and only then.
        const ticks = await page.evaluate((boxes) => boxes.map((b) => getComputedStyle(document.querySelector(`[data-testid="${b}"]`)!.closest("label")!.querySelector("svg")!).opacity), [`light-on-${key}`, `light-on-body:${diodes[0]}`]);
        expect(ticks, `${theme} ${mode}`).toEqual(["1", "0"]);
        if (theme === themeKeys[0] || mode === "dark") await shot(page, `16-${theme}-${mode}`);
      }
    }
  });

  for (const lang of ["en", "es", "fr", "it", "ru"] as const) {
    test(`nothing is cut in the list and in the prompts (${lang})`, async ({ app }) => {
      const page = await open(app, { lang, width: 1200, height: 860 });
      await startPlacing(page, "strip");
      const cut = () =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>("[data-testid=lights] *, [data-testid=lamp-hint] *")].filter((el) => el.children.length === 0 && el.tagName !== "INPUT" && (el.textContent ?? "").trim() !== "" && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
        );
      const inside = async () => {
        const [view, at] = [(await page.getByTestId("viewport").boundingBox())!, (await hint(page).boundingBox())!];
        return at.x >= view.x && at.x + at.width <= view.x + view.width;
      };
      expect([await cut(), await inside()]).toEqual([[], true]);
      await page.keyboard.press("Escape");
      await put(page, "panel", WALL);
      expect(await cut()).toEqual([]);
      expect(await inside()).toBe(true);
      await shot(page, `17-${lang}`);
    });
  }
});
