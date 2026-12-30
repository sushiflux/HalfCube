// The surfaces beside the model in the render workspace and in the dialog of the design workspace: choosing, size and rotation by the handle on the part and by number,
// one undo step each, an own picture, files that cannot be used, faces, several bodies, the keyboard, every language in the narrowest window, and the project saved and
// opened again. With HALFCUBE_SURFACE_SHOTS=<folder> it also saves pictures.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { SurfaceTexture } from "../../../app/src/document/types.ts";
import { asFile, checker } from "../../fixtures/surfaces/patterns.ts";
import { readContrast } from "../support/contrast.ts";
import { selectionOf } from "../support/components.ts";
import { clickWorld } from "../support/block4.ts";
import { expect, readDocument, test } from "../support/files.ts";
import { look, openScene, type V3 } from "../support/inspect.ts";
import { BLOCK_TOP, CUBE_TOP, documentOf, openTool, selectBody, twoBodies, undoByKey, undoDepth } from "../support/materials.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

type App = Parameters<typeof openScene>[0];
const SHOTS = process.env.HALFCUBE_SURFACE_SHOTS;

async function shot(page: Page, name: string, held = false): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  // During a drag the pointer stays where it is.
  if (!held) await page.mouse.move(5, 5);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function open(app: App, o: { lang?: "de" | "en" | "es" | "fr" | "it" | "ru"; mode?: "light" | "dark"; width?: number; height?: number; tab?: boolean } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), twoBodies(), 2, { lang: o.lang ?? "de", mode: o.mode ?? "light", scale: 1, size: { width: o.width ?? 1440, height: o.height ?? 900 } });
  await look(page, [0, 0, 8], [0.35, -1, 0.55] as V3, 190);
  if (o.tab !== false) await showSurfaces(page);
  return page;
}
async function showSurfaces(page: Page): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-render").click();
  await page.getByTestId("render-tab-surfaces").click();
}

const appearanceOf = async (page: Page, body: string) => {
  const doc = await documentOf(page);
  const id = doc.components.flatMap((c) => c.bodies).find((b) => b.id === body)?.appearance;
  return doc.appearances?.find((a) => a.id === id);
};
const textureOf = async (page: Page, body = "b1"): Promise<SurfaceTexture | undefined> => (await appearanceOf(page, body))?.texture;
const row = (page: Page, value: string) => page.getByTestId(`appearance-row-${value}`);
const centre = async (page: Page, id: string): Promise<{ x: number; y: number }> => {
  const b = (await page.getByTestId(id).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, drop = true): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
  if (drop) await page.mouse.up();
}
/** The next files of the program (the pictures of a surface that ships with it) come only when `openGate` is called. */
const closeGate = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { __openGate: () => void }, real = window.fetch;
    const gate = new Promise<void>((done) => (w.__openGate = done));
    window.fetch = async (...asked) => (await gate, real(...asked));
  });
const openGate = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as { __openGate: () => void }).__openGate());
/** The editor of surfaces and the store, as the page has them. */
interface Inside {
  __halfcube: { model: { document: { load: (doc: unknown) => void; getSnapshot: () => object }; surfaceEditor: { getState: () => { current: unknown; waiting: unknown[] } } } };
}
const editorState = (page: Page) => page.evaluate(() => (window as unknown as Inside).__halfcube.model.surfaceEditor.getState());
const png = async () => ({ name: "Fliesen.png", mimeType: "image/png", buffer: Buffer.from((await asFile(checker(64))).bytes) });

test.describe("the surfaces beside the model", () => {
  test.beforeEach(() => test.setTimeout(180_000));

  test("nothing chosen, then a surface with one click: it is there at once, marked in both places, and one step", async ({ app }) => {
    const page = await open(app);
    await expect(page.getByTestId("surface-target")).toContainText("Klick ein Teil an");
    await expect(row(page, "surface:oaknatural")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("appearance-own-picture")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("pattern-size-field")).toBeDisabled();
    await expect(page.getByTestId("surface-box")).toHaveCount(0);
    await shot(page, "hell-01-nichts-gewaehlt");

    await selectBody(page, "b1");
    await expect(page.getByTestId("surface-target")).toContainText("Block");
    const steps = await undoDepth(page);
    await row(page, "surface:oaknatural").click();
    await expect.poll(async () => (await appearanceOf(page, "b1"))?.libraryId).toBe("surface/oaknatural");
    expect(await undoDepth(page)).toBe(steps + 1);
    const { id } = (await appearanceOf(page, "b1"))!;
    await expect(row(page, `doc:${id}`)).toHaveAttribute("aria-checked", "true");
    await expect(row(page, "surface:oaknatural")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("1000");
    await expect(page.getByTestId("surface-box")).toBeVisible();
    await shot(page, "hell-02-eiche");
    await undoByKey(page);
    await expect.poll(async () => await appearanceOf(page, "b1")).toBeUndefined();
    await expect(page.getByTestId("surface-box")).toHaveCount(0);
  });

  test("quick clicks one after the other: the last one counts, though its pictures may load faster", async ({ app }) => {
    const page = await open(app);
    await selectBody(page, "b1");
    const steps = await undoDepth(page);
    await row(page, "surface:oaknatural").click();
    await row(page, "surface:plywoodface").click();
    await row(page, "surface:walnut").click();
    await expect.poll(() => undoDepth(page)).toBe(steps + 3);
    expect((await appearanceOf(page, "b1"))?.libraryId).toBe("surface/walnut");
  });

  test("while a surface loads: size, then rotation, then another part, and a mere click on the handle; every value is stored", async ({ app }) => {
    const page = await open(app);
    for (const body of ["b2", "b1"]) {
      await selectBody(page, body);
      await row(page, "surface:oaknatural").click();
      await expect.poll(async () => (await appearanceOf(page, body))?.libraryId).toBe("surface/oaknatural");
    }
    const steps = await undoDepth(page);
    await closeGate(page);
    await row(page, "surface:walnut").click();
    await page.getByTestId("pattern-size-field").fill("60");
    await page.keyboard.press("Tab");
    await page.getByTestId("pattern-rotation-field").fill("30");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("60");
    await drag(page, await centre(page, "surface-size-handle"), { x: 0, y: 0 });
    await selectBody(page, "b2");
    await page.getByTestId("pattern-size-field").fill("80");
    await page.keyboard.press("Tab");
    expect(await undoDepth(page)).toBe(steps);
    expect((await editorState(page)).waiting).toHaveLength(3);
    await openGate(page);
    await expect.poll(() => undoDepth(page)).toBe(steps + 4);
    expect(await appearanceOf(page, "b1")).toMatchObject({ libraryId: "surface/walnut", texture: { tileWidth: 60, rotation: 30 } });
    expect(await appearanceOf(page, "b2")).toMatchObject({ libraryId: "surface/oaknatural", texture: { tileWidth: 80, rotation: 0 } });
    expect(await editorState(page)).toEqual({ current: null, waiting: [] });
  });

  test("while a surface loads another project is opened: nothing of it lands there, and nothing is said", async ({ app }) => {
    const page = await open(app);
    await selectBody(page, "b1");
    await closeGate(page);
    await row(page, "surface:oaknatural").click();
    await row(page, "surface:walnut").click();
    await page.evaluate(() => {
      const { document: store } = (window as unknown as Inside).__halfcube.model;
      store.load({ ...store.getSnapshot(), documentId: "00000000-0000-4000-8000-00000000beef" });
    });
    await openGate(page);
    await page.waitForTimeout(1500);
    expect((await documentOf(page)).appearances ?? []).toEqual([]);
    expect(await undoDepth(page)).toBe(0);
    await expect(page.getByTestId("surface-failure")).toHaveCount(0);
  });

  test("the handle or the slider goes away while it is held: no half change stays behind", async ({ app }) => {
    const page = await open(app);
    await selectBody(page, "b1");
    await row(page, "surface:oaknatural").click();
    await expect(page.getByTestId("surface-box")).toBeVisible();
    await page.getByTestId("pattern-size-field").fill("60");
    await page.keyboard.press("Tab");
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(60);
    const steps = await undoDepth(page), before = await documentOf(page);
    await drag(page, await centre(page, "surface-size-handle"), { x: 40, y: 30 }, false);
    expect((await editorState(page)).current).not.toBeNull();
    // As a key would do it: the pointer is still held.
    await page.getByTestId("render-tab-light").evaluate((el) => (el as HTMLElement).click());
    await expect(page.getByTestId("surface-handle")).toHaveCount(0);
    expect((await editorState(page)).current).toBeNull();
    await page.mouse.up();
    expect(await documentOf(page)).toEqual(before);
    expect(await undoDepth(page)).toBe(steps);
  });

  test("three own pictures of 12 megapixels in the list: each is unpacked a few times at the most, then it is quiet", async ({ app }) => {
    const page = await open(app, { tab: false });
    await page.evaluate(() => {
      const w = window as unknown as { __decoded: number }, real = window.createImageBitmap.bind(window);
      w.__decoded = 0;
      window.createImageBitmap = ((...a: Parameters<typeof real>) => (w.__decoded++, real(...a))) as typeof window.createImageBitmap;
    });
    for (const [i, colour] of ["#a03030", "#30a030", "#3030a0"].entries())
      await page.evaluate(
        async ([n, fill]) => {
          const canvas = new OffscreenCanvas(4000, 3000), context = canvas.getContext("2d")!;
          context.fillStyle = fill;
          context.fillRect(0, 0, 4000, 3000);
          const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg" })).arrayBuffer());
          interface Model {
            surfacePictures: { take: (b: Uint8Array) => Promise<{ picture: { checksum: string }; release: () => void }> };
            commands: { run: (id: string, params: object) => Promise<{ ok: boolean }> };
          }
          const { model } = (window as unknown as { __halfcube: { model: Model } }).__halfcube, taken = await model.surfacePictures.take(bytes);
          const answer = await model.commands.run("body.setSurface", { bodies: [n === 1 ? "b2" : "b1"], color: taken.picture.checksum, name: `Foto ${n}` });
          taken.release();
          if (!answer.ok) throw new Error(JSON.stringify(answer));
        },
        [i, colour] as const,
      );
    await showSurfaces(page);
    await expect(page.locator('[data-ball="picture"]')).toHaveCount(3, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const decoded = () => page.evaluate(() => (window as unknown as { __decoded: number }).__decoded);
    const settled = await decoded();
    await page.waitForTimeout(4000);
    expect(await decoded()).toBe(settled);
    // Taking over, the view and the tile: one each at the most.
    expect(settled).toBeLessThanOrEqual(9);
  });

  test("the size by the corner on the part, by number there and in the panel, and the rotation by the knob: each one step, Esc takes a drag back", async ({ app }) => {
    const page = await open(app);
    await selectBody(page, "b1");
    await row(page, "surface:steelknurled").click();
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(24);
    await expect(page.getByTestId("surface-size-handle")).toBeVisible();
    const steps = await undoDepth(page);

    const corner = await centre(page, "surface-size-handle"), before = await centre(page, "surface-turn-handle");
    const middle = { x: (corner.x + before.x) / 2, y: (corner.y + before.y) / 2 };
    const out = { x: (corner.x - middle.x) * 0.8, y: (corner.y - middle.y) * 0.8 };
    await drag(page, corner, out, false);
    const shown = Number(await page.getByTestId("pattern-size-field").inputValue());
    expect(shown, "shown while it is dragged").toBeGreaterThan(26);
    expect((await textureOf(page))?.tileWidth, "stored when it is let go").toBe(24);
    await shot(page, "hell-03-groesse-ziehen", true);
    await page.mouse.up();
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBeGreaterThan(26);
    expect(await undoDepth(page)).toBe(steps + 1);
    await undoByKey(page);
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(24);

    await drag(page, await centre(page, "surface-size-handle"), out, false);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("24");
    expect((await textureOf(page))?.tileWidth).toBe(24);

    // Typed at the part, then in the panel; what cannot be is said and not stored.
    await page.getByTestId("surface-size-field").fill("12,5");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(12.5);
    await page.getByTestId("pattern-size-field").fill("40");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(40);
    await page.getByTestId("pattern-size-field").fill("0");
    await expect(page.getByTestId("pattern-message")).toContainText("Größe: ");
    await expect(page.getByTestId("pattern-size-field")).toHaveAttribute("aria-invalid", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("40");

    const turning = await undoDepth(page), knob = await centre(page, "surface-turn-handle");
    await drag(page, knob, { x: 60, y: 25 }, false);
    await expect(page.getByTestId("surface-turn-text")).toBeVisible();
    await shot(page, "hell-04-drehen", true);
    await page.mouse.up();
    await expect.poll(async () => (await textureOf(page))?.rotation).not.toBe(0);
    expect(await undoDepth(page)).toBe(turning + 1);
    await page.getByTestId("pattern-reset").click();
    await expect.poll(() => textureOf(page)).toMatchObject({ tileWidth: 24, rotation: 0 });
    await expect(page.getByTestId("pattern-reset")).toBeHidden();
  });

  test("the sliders by key: a held key is one step, the picture gives way to nothing", async ({ app }) => {
    const page = await open(app);
    await selectBody(page, "b1");
    await row(page, "surface:carbon").click();
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(60);
    const steps = await undoDepth(page);
    await page.getByTestId("pattern-size").focus();
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("ArrowRight");
    await page.keyboard.up("ArrowRight");
    await expect.poll(async () => (await textureOf(page))?.tileWidth).toBe(70);
    expect(await undoDepth(page)).toBe(steps + 1);
    await page.getByTestId("pattern-strength").press("Home");
    await expect.poll(async () => (await textureOf(page))?.strength).toBe(0);
    // Through the tiles with the arrows: they only move the focus, Enter takes one.
    const count = await undoDepth(page);
    await row(page, "surface:carbon").focus();
    await page.keyboard.press("ArrowRight");
    await expect(row(page, "surface:carbonmatt")).toBeFocused();
    expect(await undoDepth(page)).toBe(count);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await appearanceOf(page, "b1"))?.libraryId).toBe("surface/carbonmatt");
  });

  test("an own picture: on the part with one step, without edges, saved and opened again; files that cannot be used are explained in full", async ({ app, files }) => {
    const page = await open(app);
    await selectBody(page, "b1");
    const steps = await undoDepth(page);
    await page.getByTestId("appearance-file").setInputFiles(await png());
    await expect.poll(async () => (await appearanceOf(page, "b1"))?.name).toBe("Fliesen");
    expect(await undoDepth(page)).toBe(steps + 1);
    const { id } = (await appearanceOf(page, "b1"))!;
    await expect(row(page, `doc:${id}`).locator("[data-ball=picture]")).toBeVisible();
    await page.getByTestId("pattern-size-field").fill("20");
    await page.keyboard.press("Enter");
    await page.getByTestId("pattern-seamless").check();
    await expect.poll(() => textureOf(page)).toMatchObject({ tileWidth: 20, seamless: true });
    await shot(page, "hell-05-eigenes-bild");

    await page.getByTestId("appearance-file").setInputFiles({ name: "Notizen.png", mimeType: "image/png", buffer: Buffer.from("no picture") });
    const notice = page.getByTestId("surface-failure");
    await expect(notice).toHaveAttribute("data-error-code", "HC-SURFACE-001");
    await expect(notice).toContainText("Notizen.png");
    await shot(page, "hell-06-kein-bild");
    await page.getByTestId("surface-failure-close").click();
    await expect(notice).toHaveCount(0);
    // A head that says more pixels than there may be.
    const large = Buffer.from((await png()).buffer);
    large.writeUInt32BE(60_000, 16);
    large.writeUInt32BE(60_000, 20);
    await page.getByTestId("appearance-file").setInputFiles({ name: "Riesig.png", mimeType: "image/png", buffer: large });
    await expect(notice).toHaveAttribute("data-error-code", "HC-SURFACE-002");
    expect((await appearanceOf(page, "b1"))?.name, "nothing changed").toBe("Fliesen");
    await page.getByTestId("surface-failure-close").click();

    const path = files.path("fliesen.hcube");
    await files.answerSave(path);
    await page.keyboard.press("Control+s");
    await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
    const saved = await textureOf(page);
    await page.evaluate(() => (window as unknown as { __halfcube: { model: { commands: { run(id: string): Promise<unknown> } } } }).__halfcube.model.commands.run("document.new"));
    await expect.poll(async () => (await documentOf(page)).appearances ?? []).toEqual([]);
    await files.answerOpen(path);
    await page.evaluate(() => (window as unknown as { __halfcube: { model: { commands: { run(id: string): Promise<unknown> } } } }).__halfcube.model.commands.run("document.open"));
    await expect.poll(() => textureOf(page)).toEqual(saved);
    if ((await page.getByTestId("render-panel").count()) === 0) await showSurfaces(page);
    await selectBody(page, "b1");
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("20");
    await expect(row(page, `doc:${id}`).locator("[data-ball=picture]")).toBeVisible();
  });

  test("one face, and several bodies that differ", async ({ app }) => {
    const page = await open(app);
    // A click takes the whole body, another one the face under the pointer.
    await clickWorld(page, BLOCK_TOP, "face");
    await expect(page.getByTestId("surface-target")).toHaveText("KörperBlock");
    await clickWorld(page, BLOCK_TOP);
    await expect(page.getByTestId("surface-target")).toContainText("1 Fläche · Block");
    await row(page, "surface:carbon").click();
    await expect.poll(async () => (await documentOf(page)).components.flatMap((c) => c.bodies).find((b) => b.id === "b1")?.faceAppearances?.length).toBe(1);
    expect((await appearanceOf(page, "b1")) ?? null).toBeNull();

    await selectBody(page, "b1");
    await row(page, "surface:oaknatural").click();
    await expect.poll(async () => (await appearanceOf(page, "b1"))?.libraryId).toBe("surface/oaknatural");
    await selectBody(page, "b2");
    await row(page, "surface:cork").click();
    await expect.poll(async () => (await appearanceOf(page, "b2"))?.libraryId).toBe("surface/cork");
    await clickWorld(page, BLOCK_TOP);
    await expect(page.getByTestId("surface-target")).toHaveText("KörperBlock");
    await page.keyboard.down("Shift");
    await clickWorld(page, CUBE_TOP);
    await page.keyboard.up("Shift");
    await expect(page.getByTestId("surface-target")).toContainText("2 Körper");
    await expect(page.locator("[data-surface-tile][aria-checked=true]")).toHaveCount(0);
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("");
    await expect(page.getByTestId("pattern-size")).toHaveAttribute("aria-valuetext", "verschieden");
    await shot(page, "hell-07-verschieden");
    const steps = await undoDepth(page);
    await page.getByTestId("pattern-size-field").fill("80");
    await page.keyboard.press("Enter");
    await expect.poll(async () => [(await textureOf(page, "b1"))?.tileWidth, (await textureOf(page, "b2"))?.tileWidth]).toEqual([80, 80]);
    expect(await undoDepth(page)).toBe(steps + 1);
  });

  test("several bodies by the tree and by the view: what the panel names, the tree marks and the surface changes are the same", async ({ app }) => {
    const page = await open(app);
    const target = page.getByTestId("surface-target"), tree = (id: string) => page.locator(`[data-testid='tree-row-body:${id}']`);
    const looks = async () => [(await appearanceOf(page, "b1"))?.libraryId, (await appearanceOf(page, "b2"))?.libraryId];
    const marked = async () => [await tree("b1").getAttribute("aria-selected"), await tree("b2").getAttribute("aria-selected")];
    await selectBody(page, "b1");
    await tree("b2").click({ modifiers: ["Control"] });
    await expect(target).toContainText("2 Körper");
    expect(await marked()).toEqual(["true", "true"]);
    await shot(page, "hell-10-zwei-im-baum");
    const steps = await undoDepth(page);
    await row(page, "surface:oaknatural").click();
    await expect.poll(looks).toEqual(["surface/oaknatural", "surface/oaknatural"]);
    expect(await undoDepth(page)).toBe(steps + 1);

    // Ctrl on a chosen one lets go of it, also of the last.
    await tree("b1").click({ modifiers: ["Control"] });
    await expect(target).toHaveText("KörperCube");
    expect(await marked()).toEqual(["false", "true"]);
    await row(page, "surface:cork").click();
    await expect.poll(looks).toEqual(["surface/oaknatural", "surface/cork"]);
    await tree("b2").click({ modifiers: ["Control"] });
    await expect(target).toContainText("Klick ein Teil an");
    expect(await marked()).toEqual(["false", "false"]);

    // One in the tree, the other in the view, and the other way round.
    await selectBody(page, "b1");
    await page.keyboard.down("Shift");
    await clickWorld(page, CUBE_TOP);
    await page.keyboard.up("Shift");
    await expect(target).toContainText("2 Körper");
    expect(await marked()).toEqual(["true", "true"]);
    await clickWorld(page, CUBE_TOP);
    await expect(target).toHaveText("KörperCube");
    expect(await marked()).toEqual(["false", "true"]);
    await tree("b1").click({ modifiers: ["Shift"] });
    await expect(target).toContainText("2 Körper");
    await row(page, "surface:walnut").click();
    await expect.poll(looks).toEqual(["surface/walnut", "surface/walnut"]);

    // By key, from the row.
    await selectBody(page, "b1");
    await tree("b2").focus();
    await page.keyboard.press("Control+Space");
    await expect(target).toContainText("2 Körper");

    // A face and another body: whole bodies from there on, in the view too.
    await selectBody(page, "b1");
    await clickWorld(page, BLOCK_TOP);
    await expect(target).toContainText("1 Fläche · Block");
    await page.keyboard.down("Shift");
    await clickWorld(page, CUBE_TOP);
    await page.keyboard.up("Shift");
    await expect(target).toContainText("2 Körper");
    expect(await selectionOf(page)).toEqual([{ kind: "body", bodyId: "b1" }, { kind: "body", bodyId: "b2" }]);
    await row(page, "surface:carbon").click();
    await expect.poll(looks).toEqual(["surface/carbon", "surface/carbon"]);

    // A click on nothing lets go of everything.
    await page.mouse.click(380, 620);
    await expect(target).toContainText("Klick ein Teil an");
  });

  test("only the balls that are in sight are loaded, and the search and the kinds narrow the list", async ({ app }) => {
    const page = await open(app, { height: 760 });
    await selectBody(page, "b1");
    const balls = page.locator("[data-ball=file]"), tiles = page.locator("[data-testid^='appearance-row-surface:']");
    await expect(balls.first()).toBeVisible();
    expect(await balls.count()).toBeLessThan((await tiles.count()) / 2);
    await row(page, "surface:rubberperforated").scrollIntoViewIfNeeded();
    await expect(row(page, "surface:rubberperforated").locator("[data-ball=file]")).toBeVisible();
    await page.getByTestId("appearance-search").fill("eiche");
    await expect(tiles).toHaveCount(4);
    await page.getByTestId("appearance-search").fill("zzzz");
    await expect(page.getByTestId("appearance-empty")).toContainText("zzzz");
    await page.getByTestId("appearance-search-clear").click();
    await page.getByTestId("appearance-kind").click();
    await page.getByRole("option", { name: "Metall", exact: true }).click();
    await expect(page.locator("[data-testid^='appearance-group-']")).toHaveCount(1);
    await shot(page, "hell-08-metall");
  });

  test("in the design workspace the same tool opens the window: a preview, Cancel leaves everything, OK is one step", async ({ app }) => {
    const page = await open(app, { tab: false });
    await selectBody(page, "b1");
    const before = await documentOf(page), steps = await undoDepth(page);
    await openTool(page, "appearance");
    await expect(page.getByTestId("appearance-dialog").locator("h2")).toHaveText("Erscheinungsbild");
    await row(page, "surface:oaknatural").click();
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("1000");
    await page.getByTestId("pattern-size-field").fill("60");
    await page.keyboard.press("Tab");
    // The body chosen in the tree has its outline in the view, as one that was clicked there.
    expect(await selectionOf(page)).toEqual([{ kind: "body", bodyId: "b1" }]);
    await shot(page, "hell-09-fenster");
    await selectBody(page, "b2");
    await expect(page.getByTestId("appearance-target")).toContainText("Cube");
    expect(await selectionOf(page)).toEqual([{ kind: "body", bodyId: "b2" }]);
    await selectBody(page, "b1");
    expect(await documentOf(page)).toEqual(before);
    await page.getByTestId("appearance-cancel").click();
    expect(await documentOf(page)).toEqual(before);
    await expect.poll(() => selectionOf(page)).toEqual([]);

    await openTool(page, "appearance");
    await page.getByTestId("appearance-file").setInputFiles(await png());
    await expect(row(page, "own")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("pattern-size-field").fill("30");
    await page.getByTestId("appearance-ok").click();
    await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);
    expect(await undoDepth(page)).toBe(steps + 1);
    expect(await appearanceOf(page, "b1")).toMatchObject({ name: "Fliesen", texture: { tileWidth: 30 } });
  });

  test("a file that is read slowly does not change how the surface lies that was chosen meanwhile in the window", async ({ app }) => {
    const page = await open(app, { tab: false });
    await selectBody(page, "b1");
    await openTool(page, "appearance");
    await page.evaluate(() => {
      const w = window as unknown as { __openGate: () => void; __read: boolean };
      const gate = new Promise<void>((done) => (w.__openGate = done));
      File.prototype.arrayBuffer = async function (this: File) {
        await gate;
        const bytes = await new Response(this).arrayBuffer();
        w.__read = true;
        return bytes;
      };
    });
    await page.getByTestId("appearance-file").setInputFiles(await png());
    await row(page, "surface:oaknatural").click();
    await page.getByTestId("pattern-size-field").fill("60");
    await page.keyboard.press("Tab");
    await openGate(page);
    await page.waitForFunction(() => (window as unknown as { __read?: boolean }).__read === true);
    await page.waitForTimeout(700);
    await expect(page.getByTestId("pattern-size-field")).toHaveValue("60");
    await page.getByTestId("appearance-ok").click();
    await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);
    expect(await appearanceOf(page, "b1")).toMatchObject({ libraryId: "surface/oaknatural", texture: { tileWidth: 60 } });
  });

  for (const width of [NARROWEST_WIDTH, 1024, 1920])
    test(`every language at ${width} px: nothing is cut or stands out, and nothing moves when a value is wrong`, async ({ app }) => {
      for (const lang of ["de", "en", "es", "fr", "it", "ru"] as const) {
        const page = await open(app, { lang, width, height: width === 1920 ? 1080 : 760 });
        await selectBody(page, "b1");
        await row(page, "surface:oaknatural").click();
        await expect(page.getByTestId("surface-box")).toBeVisible();
        const panel = page.getByTestId("render-panel");
        const cut = () => panel.evaluate((el) => [...el.querySelectorAll("span,button,h3,p,div[role=tablist]")].filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline" && !x.closest("[data-tip]:not(:has(button))")).map((x) => x.textContent));
        expect(await cut(), lang).toEqual([]);
        const at = (await panel.boundingBox())!;
        expect(at.x + at.width, lang).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), lang).toBeLessThanOrEqual(width);
        const places = async () => Promise.all(["pattern", "pattern-size", "pattern-strength", "appearance-search"].map((id) => page.getByTestId(id).boundingBox()));
        const still = await places();
        await page.getByTestId("pattern-rotation-field").fill("9999");
        await expect(page.getByTestId("pattern-message")).not.toHaveText("");
        expect(await cut(), `${lang}: the message`).toEqual([]);
        expect(await places(), lang).toEqual(still);
        await page.keyboard.press("Escape");
        // What a row does stands in the head of the section, so it covers no other row and moves nothing.
        for (const key of ["size", "rotation", "strength"]) {
          await page.getByTestId(`pattern-${key}-field`).focus();
          await expect(page.getByTestId("pattern-explained")).not.toHaveText("");
          expect(await cut(), `${lang}: ${key}`).toEqual([]);
          expect(await places(), `${lang}: ${key}`).toEqual(still);
        }
        // A word breaks only where the program allows it: no line of a name starts in the middle of a syllable.
        const torn = await panel.evaluate((el) =>
          [...el.querySelectorAll("[data-surface-tile] span > span")].flatMap((span) => {
            const text = span.firstChild;
            if (!(text instanceof Text)) return [];
            const range = document.createRange(), tops: number[] = [];
            for (let i = 0; i < text.length; i++) {
              range.setStart(text, i);
              range.setEnd(text, i + 1);
              // At the start of a line the range also touches the end of the line before.
              tops.push([...range.getClientRects()].at(-1)?.top ?? tops.at(-1) ?? 0);
            }
            return tops.some((top, i) => i > 0 && top > tops[i - 1]! + 4 && /\p{L}/u.test(text.data[i]!) && /\p{L}/u.test(text.data[i - 1]!)) ? [text.data] : [];
          }),
        );
        expect(torn, `${lang}: names`).toEqual([]);
        await shot(page, `breite-${width}-${lang}`);
      }
    });

  test("the chosen tab is there again after a reload", async ({ app }) => {
    const page = await open(app);
    await page.reload();
    await expect(page.getByTestId("render-tab-surfaces")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("render-tab-light").click();
    await page.reload();
    await expect(page.getByTestId("render-tab-light")).toHaveAttribute("aria-selected", "true");
  });

  test("dark: the same, and every text can be read", async ({ app }) => {
    const page = await open(app, { mode: "dark" });
    await selectBody(page, "b1");
    await row(page, "surface:steelbrushed").click();
    await expect(page.getByTestId("surface-box")).toBeVisible();
    await shot(page, "dunkel-01-panel");
    const id = (name: string, need = 4.5) => ({ name, selector: `[data-testid='${name}']`, need });
    const read = await readContrast(page, [id("render-tab-light"), id("render-tab-surfaces"), id("surface-target"), id("appearance-row-surface:steelbrushed"), id("appearance-row-surface:brassbrushed"), id("pattern-size-field"), id("surface-size-field")]);
    expect(read.filter((r) => r.ratio < r.need)).toEqual([]);
    await page.getByTestId("render-tab-light").click();
    await shot(page, "dunkel-02-licht");
  });
});
