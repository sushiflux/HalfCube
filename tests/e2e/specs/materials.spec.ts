// Physical material, appearance and mass unit in the real program with the real engine: a library material assigned to bodies gives their mass; an
// appearance changes the colour of the body in the view (read from the view and from its pixels), stays the same in every theme, is previewed without a document
// change and stored as one undo step; the mass unit changes what is shown and makes no new engine run; "Materialien verwalten" copies, changes and deletes (a
// delete takes the entry off the bodies in one step); the file keeps all of it; the context menus; the dot in the tree; hovered and selected bodies stay readable
// on every body colour. The sizes are those of twoBodies / fiveBodies (support/materials.ts).
import type { Locator, Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, saveAs, test } from "../support/files.ts";
import { bodiesBuilt, look, openScene, picture, type Shot } from "../support/inspect.ts";
import { expectNothingMoved, expectNotTruncated, snapshot as layoutOf } from "../support/layout.ts";
import {
  allBodies,
  assignAppearance,
  BLOCK_TOP,
  bodyOf,
  bodyRow,
  changeCount,
  chooseTheme,
  colourOfLook,
  CUBE_TOP,
  documentOf,
  FIVE,
  fiveBodies,
  lookOf,
  openTool,
  redoByKey,
  revision,
  run,
  selectBody,
  setHover,
  setSelection,
  twoBodies,
  undoByKey,
  undoDepth,
} from "../support/materials.ts";
import { colourDistance, type Rgb } from "../support/png.ts";
import { clientOf, type V3 } from "../support/section.ts";

type Lang = "en" | "de";
const LANGS: readonly Lang[] = ["en", "de"];
const FRONT: V3 = [0.45, -0.75, 0.8];

/** The scene of twoBodies in a window of the usual size, the camera on both bodies. */
async function start(app: AppUnderTest, lang: Lang, options: { doc?: HalfCubeDocument; size?: { width: number; height: number }; mode?: "light" | "dark" } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), options.doc ?? twoBodies(), 2, { lang, scale: 1, ...(options.size ? { size: options.size } : {}), ...(options.mode ? { mode: options.mode } : {}) });
  await look(page, [0, 0, 8], FRONT, 210);
  return page;
}

const dialog = (page: Page, id: string) => page.getByTestId(`${id}-dialog`);
const decimal = (lang: Lang, text: string): string => (lang === "de" ? text.replace(".", ",") : text);

/** The luminance of an rgb colour (WCAG), and the contrast of two. */
const ratio = (a: Rgb, b: Rgb): number => {
  const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  return contrastRatio(hex(a), hex(b));
};

/** The colour of the picture at a world point, averaged over a few pixels (one body, no edge). */
async function colourOnTop(page: Page, shot: Shot, world: V3): Promise<Rgb> {
  const c = shot.at(await clientOf(page, world));
  const half = 3;
  let r = 0, g = 0, b = 0, n = 0;
  const { image } = shot;
  for (let y = Math.round(c.y) - half; y <= Math.round(c.y) + half; y++) {
    for (let x = Math.round(c.x) - half; x <= Math.round(c.x) + half; x++) {
      const i = (y * image.width + x) * 4;
      r += image.data[i]!; g += image.data[i + 1]!; b += image.data[i + 2]!; n++;
    }
  }
  return [r / n, g / n, b / n];
}

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

// ---- physical material ----------------------------------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`a library material gives the mass: one undo step, no new engine run, the same after undo and redo: ${lang}`, async ({ app }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang);
    await selectBody(page, "b1");
    const edits = await changeCount(page);
    const steps = await undoDepth(page);
    const model = await revision(page);

    await openTool(page, "material");
    await expect(dialog(page, "material")).toBeVisible();
    await expect(page.getByTestId("material-bodies")).toContainText("Block");
    // Nothing chosen yet: no density, no mass (never an invented one).
    await expect(page.getByTestId("material-density")).toHaveText("–");
    await expect(page.getByTestId("material-mass")).toHaveText("–");
    await expect(page.getByTestId("material-ok")).toBeDisabled();
    await page.getByTestId("material-select").click();
    await page.getByTestId("material-option-lib:brass").click();
    await expect(page.getByTestId("material-density")).toContainText(decimal(lang, "8.47"));
    // Block: 10 cm³ of brass at 8.47 g/cm³.
    await expect(page.getByTestId("material-mass")).toHaveText(`${decimal(lang, "84.7")} g`);
    // The dialog changes nothing until OK.
    expect(await changeCount(page)).toBe(edits);
    await page.getByTestId("material-ok").click();
    await expect(dialog(page, "material")).toHaveCount(0);

    // One step: the library entry is copied into the document once and the body is made of the copy.
    expect(await undoDepth(page)).toBe(steps + 1);
    const doc = await documentOf(page);
    expect(doc.materials).toHaveLength(1);
    expect(doc.materials![0]).toMatchObject({ density: 8.47, source: "library", libraryId: "brass" });
    expect(doc.materials![0]!.name).toBe(lang === "de" ? "Messing CW614N" : "Brass CW614N");
    expect((await bodyOf(page, "b1")).material).toBe(doc.materials![0]!.id);
    expect((await bodyOf(page, "b2")).material).toBeUndefined();
    // The engine does not read a material: no new answer of the model.
    expect(await revision(page)).toBe(model);

    // The dialog opens again with the material chosen and the same mass.
    await openTool(page, "material");
    await expect(page.getByTestId("material-mass")).toHaveText(`${decimal(lang, "84.7")} g`);
    await expect(page.getByTestId("material-select")).toContainText(doc.materials![0]!.name);
    await page.keyboard.press("Escape");
    await expect(dialog(page, "material")).toHaveCount(0);
    expect(await undoDepth(page)).toBe(steps + 1);

    // Undo is one step and takes the copy with it; redo brings both back.
    await undoByKey(page);
    await expect.poll(async () => (await bodyOf(page, "b1")).material).toBeUndefined();
    expect((await documentOf(page)).materials ?? []).toHaveLength(0);
    await redoByKey(page);
    await expect.poll(async () => (await bodyOf(page, "b1")).material).toBe(doc.materials![0]!.id);
    expect((await documentOf(page)).materials).toEqual(doc.materials);
    expect(await revision(page)).toBe(model);
  });
}

test("a component as the target: the mass is the sum of its bodies, one copy of the material, every body is made of it", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  // The row of the component stands for all its bodies.
  await page.getByTestId("tree-row-component:root").click();
  await openTool(page, "material");
  await expect(page.getByTestId("material-bodies")).toContainText("Part");
  await page.getByTestId("material-select").click();
  await page.getByTestId("material-option-lib:pla").click();
  // 18 cm³ of PLA at 1.24 g/cm³ = 22.32 g.
  await expect(page.getByTestId("material-mass")).toHaveText("22.32 g");
  await page.getByTestId("material-ok").click();
  const doc = await documentOf(page);
  expect(doc.materials).toHaveLength(1);
  const ids = (await allBodies(page)).map((b) => b.material);
  expect(ids).toEqual([doc.materials![0]!.id, doc.materials![0]!.id]);
});

test("the material of a body can be taken off in the dialog", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await run(page, "body.setMaterial", { bodies: ["b1"], library: "pla" });
  await selectBody(page, "b1");
  await openTool(page, "material");
  await page.getByTestId("material-select").click();
  await page.getByTestId("material-option-none").click();
  await expect(page.getByTestId("material-mass")).toHaveText("–");
  await page.getByTestId("material-ok").click();
  await expect.poll(async () => (await bodyOf(page, "b1")).material).toBeUndefined();
});

// ---- the mass unit --------------------------------------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`the mass unit of the document changes what is shown and nothing else: ${lang}`, async ({ app }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang);
    await run(page, "body.setMaterial", { bodies: ["b1"], library: "brass" });
    const model = await revision(page);

    // The node "Document settings" shows the unit as a small badge while it is closed and as a field when it is open.
    const select = page.getByTestId("mass-unit-select");
    if ((await select.count()) > 0) await page.getByTestId("tree-row-settings").click();
    await expect(select).toHaveCount(0);
    await expect(page.getByTestId("mass-unit-chip")).toContainText("g");
    await page.getByTestId("tree-row-settings").click();
    await expect(select).toHaveAttribute("data-unit", "g");

    const steps = await undoDepth(page);
    for (const [unit, shown] of [["kg", "0.0847 kg"], ["lb", "0.187 lb"], ["g", "84.7 g"]] as const) {
      await select.click();
      await page.getByTestId(`mass-unit-option-${unit}`).click();
      await expect(select).toHaveAttribute("data-unit", unit);
      // The default unit (g) is the one the document does not store.
      expect((await documentOf(page)).settings.massUnit ?? "g").toBe(unit);
      await selectBody(page, "b1");
      await openTool(page, "material");
      await expect(page.getByTestId("material-mass")).toHaveText(decimal(lang, shown));
      await page.keyboard.press("Escape");
      await expect(dialog(page, "material")).toHaveCount(0);
    }
    // Three changes, three undo steps, and the engine never ran again.
    expect(await undoDepth(page)).toBe(steps + 3);
    expect(await revision(page)).toBe(model);

    // Each undo takes one change back (g -> lb -> kg -> g); the field follows.
    for (const unit of ["lb", "kg", "g"] as const) {
      await undoByKey(page);
      await expect(select).toHaveAttribute("data-unit", unit);
    }
    expect(await revision(page)).toBe(model);
  });
}

// ---- appearance -----------------------------------------------------------------------------------------------------------------------------

test("an appearance: previewed without a change of the document, Esc discards, OK stores one undo step; the colour of the body in the view follows", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await selectBody(page, "b1");
  const edits = await changeCount(page);
  const steps = await undoDepth(page);
  const model = await revision(page);
  expect(await colourOfLook(page, "b1")).toBeNull();

  await openTool(page, "appearance");
  await expect(dialog(page, "appearance")).toBeVisible();
  // A body that has no appearance starts on "none" (the colour of the theme).
  await expect(page.getByTestId("appearance-row-none")).toHaveAttribute("aria-selected", "true");
  await page.getByTestId("appearance-row-lib:plasticblue").click();
  // The view shows the choice at once; the document does not know it yet.
  await expect.poll(() => colourOfLook(page, "b1")).toBe("#4a7fb5");
  expect(await colourOfLook(page, "b2")).toBeNull();
  expect(await changeCount(page)).toBe(edits);
  expect((await bodyOf(page, "b1")).appearance).toBeUndefined();
  // Esc discards: the body is drawn in the colour of the theme again.
  await page.keyboard.press("Escape");
  await expect(dialog(page, "appearance")).toHaveCount(0);
  await expect.poll(() => colourOfLook(page, "b1")).toBeNull();
  expect(await changeCount(page)).toBe(edits);

  await assignAppearance(page, "plasticblue");
  expect(await undoDepth(page)).toBe(steps + 1);
  const doc = await documentOf(page);
  expect(doc.appearances).toHaveLength(1);
  expect(doc.appearances![0]).toMatchObject({ baseColor: "#4a7fb5", metalness: 0, roughness: 0.4, source: "library", libraryId: "plasticblue" });
  expect((await bodyOf(page, "b1")).appearance).toBe(doc.appearances![0]!.id);
  await expect.poll(() => colourOfLook(page, "b1")).toBe("#4a7fb5");
  expect(await colourOfLook(page, "b2")).toBeNull();
  // The engine does not read an appearance.
  expect(await revision(page)).toBe(model);

  // One undo step takes it away, one redo brings it back.
  await undoByKey(page);
  await expect.poll(() => colourOfLook(page, "b1")).toBeNull();
  expect((await bodyOf(page, "b1")).appearance).toBeUndefined();
  await redoByKey(page);
  await expect.poll(() => colourOfLook(page, "b1")).toBe("#4a7fb5");
  expect(await revision(page)).toBe(model);
});

test("the colour of a body with an appearance is the same in every theme and mode; a body without one follows the theme", async ({ app }) => {
  test.setTimeout(240_000);
  const page = await start(app, "en");
  await selectBody(page, "b1");
  await assignAppearance(page, "plasticblue");
  await setSelection(page, []);
  await page.mouse.move(2, 2);

  const probe = async (): Promise<{ block: Rgb; cube: Rgb; view: string | null }> => {
    const shot = await picture(page);
    return { block: await colourOnTop(page, shot, BLOCK_TOP), cube: await colourOnTop(page, shot, CUBE_TOP), view: await colourOfLook(page, "b1") };
  };
  const first = await probe();
  // The probe really sees the blue of the appearance (blue well above red) and the grey of the theme on the other body.
  expect(first.block[2] - first.block[0], `block ${JSON.stringify(first.block)}`).toBeGreaterThan(40);
  expect(Math.abs(first.cube[2] - first.cube[0]), `cube ${JSON.stringify(first.cube)}`).toBeLessThan(30);
  expect(first.view).toBe("#4a7fb5");

  const seen: { theme: string; mode: string; block: Rgb; cube: Rgb }[] = [{ theme: "praezision", mode: "light", block: first.block, cube: first.cube }];
  for (const [theme, mode] of [["praezision", "dark"], ["graphit", "dark"], ["blaupause", "light"], ["farbsicher", "light"]] as const) {
    await chooseTheme(page, theme, mode);
    const now = await probe();
    expect(now.view, `${theme} ${mode}: the look the view draws`).toBe("#4a7fb5");
    expect(now.block[2] - now.block[0], `${theme} ${mode}: block ${JSON.stringify(now.block)}`).toBeGreaterThan(40);
    seen.push({ theme, mode, block: now.block, cube: now.cube });
  }
  // The coloured body keeps its colour in all of them (the light on it is the same; only the theme's own colours change); the body without
  // an appearance of its own is drawn in the theme's colour, which differs between themes.
  const blocks = seen.map((s) => s.block);
  for (const b of blocks) expect(colourDistance(b, blocks[0]!), `blocks ${JSON.stringify(blocks)}`).toBeLessThanOrEqual(24);
  const cubes = seen.map((s) => s.cube);
  expect(Math.max(...cubes.map((c) => colourDistance(c, cubes[0]!))), `cubes ${JSON.stringify(cubes)}`).toBeGreaterThan(24);
});

test("a face of a body can have an appearance of its own; the rest of the body keeps its look", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  const faces = await page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; faces: { name: string }[] }[] } } } }).__halfcube.model.getModelView().bodies.find((b) => b.id === "b1")!.faces.map((f) => f.name));
  const top = faces.find((n) => n.endsWith(":top"));
  expect(top, `face names ${faces.join(", ")}`).toBeDefined();
  await run(page, "body.setAppearance", { bodies: ["b1"], library: "plasticwhite" });
  await run(page, "body.setAppearance", { bodies: ["b1"], faces: [top], library: "plasticblue" });
  const body = await bodyOf(page, "b1");
  expect(body.faceAppearances).toHaveLength(1);
  const look = await lookOf(page, "b1");
  expect(look!.body!.color).toBe("#e8e8e4");
  expect(look!.faces.map(([, f]) => f.color)).toEqual(["#4a7fb5"]);
  // In the picture: the top is blue, the side is not.
  await setSelection(page, []);
  const shot = await picture(page);
  const topColour = await colourOnTop(page, shot, BLOCK_TOP);
  expect(topColour[2] - topColour[0], `top ${JSON.stringify(topColour)}`).toBeGreaterThan(40);
  const side = await colourOnTop(page, shot, [-30, -12.5, 5]);
  expect(Math.abs(side[2] - side[0]), `side ${JSON.stringify(side)}`).toBeLessThan(30);
});

// ---- manage ---------------------------------------------------------------------------------------------------------------------------------

test("manage materials: copy from the library, change in place, a typed density is checked on every key, delete takes the entry off the bodies in one step (de)", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await start(app, "de");
  await openTool(page, "materials");
  await expect(page.getByTestId("materials-dialog")).toBeVisible();
  await page.getByTestId("materials-tab-physical").click();
  // The library is read-only: its entry has no way to delete it, the copy button is there.
  await page.getByTestId("materials-row-lib:brass").click();
  await expect(page.getByTestId("materials-density")).toHaveAttribute("readonly", "");
  await expect(page.getByTestId("materials-delete")).toHaveAttribute("aria-disabled", "true");
  const steps = await undoDepth(page);
  await page.getByTestId("materials-copy").click();
  expect(await undoDepth(page)).toBe(steps + 1);
  const copy = (await documentOf(page)).materials![0]!;
  expect(copy).toMatchObject({ density: 8.47, libraryId: "brass" });
  // The copy is chosen and can be changed: name (Enter applies) and density (decimal comma).
  const name = page.getByTestId("materials-name");
  await expect(name).toHaveValue(copy.name);
  await name.fill("Mein Messing");
  await name.press("Enter");
  await expect.poll(async () => (await documentOf(page)).materials![0]!.name).toBe("Mein Messing");
  const density = page.getByTestId("materials-density");
  await density.click();
  await density.press("Control+a");
  // Live check: the message is there before any blur or click, and nothing is applied.
  const layout = () => layoutOf(page, { panel: page.getByTestId("materials-panel"), name, density, source: page.getByTestId("materials-source"), close: page.getByTestId("materials-close"), copyBtn: page.getByTestId("materials-copy") });
  const still = await layout();
  await density.pressSequentially("abc");
  await expect(page.getByTestId("materials-density-message")).toContainText(/Zahl/);
  expectNothingMoved(still, await layout(), "a wrong density in the manage dialog");
  await density.press("Control+a");
  await density.pressSequentially("99");
  await expect(page.getByTestId("materials-density-message")).not.toHaveText("");
  expect((await documentOf(page)).materials![0]!.density).toBe(8.47);
  await density.press("Control+a");
  await density.pressSequentially("9,5");
  await expect(page.getByTestId("materials-density-message")).toHaveText("");
  await density.press("Enter");
  await expect.poll(async () => (await documentOf(page)).materials![0]!.density).toBe(9.5);
  expectNothingMoved(still, await layout(), "a valid density in the manage dialog");

  // Two bodies are made of it; it is used twice.
  await page.getByTestId("materials-close").click();
  await run(page, "body.setMaterial", { bodies: ["b1", "b2"], material: copy.id });
  await openTool(page, "materials");
  await page.getByTestId("materials-tab-physical").click();
  await page.getByTestId(`materials-row-doc:${copy.id}`).click();
  const before = await undoDepth(page);
  await page.getByTestId("materials-delete").click();
  // Our own question, never the system's.
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toContainText("Mein Messing");
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(page.getByTestId(`materials-row-doc:${copy.id}`)).toHaveCount(0);
  expect(await undoDepth(page)).toBe(before + 1);
  expect((await documentOf(page)).materials ?? []).toHaveLength(0);
  expect((await allBodies(page)).map((b) => b.material)).toEqual([undefined, undefined]);
  await page.getByTestId("materials-close").click();
  await expect(page.getByTestId("materials-dialog")).toHaveCount(0);
  // One undo step brings the entry and the bodies' material back.
  await undoByKey(page);
  await expect.poll(async () => (await documentOf(page)).materials?.length ?? 0, { message: "the entry is back after one undo" }).toBe(1);
  await expect.poll(async () => (await allBodies(page)).map((b) => b.material), { message: "the bodies are made of it again after the same undo" }).toEqual([copy.id, copy.id]);
});

test("manage appearances: a new one, its colour typed on every key, the body in the view follows live, delete takes it off the body (en)", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await start(app, "en");
  await openTool(page, "materials");
  await expect(page.getByTestId("materials-tab-appearance")).toHaveAttribute("aria-selected", "true");
  // The library entries are listed with the two preview balls for the chosen one.
  await page.getByTestId("materials-row-lib:brass").click();
  await expect(page.getByTestId("materials-preview-light")).toBeVisible();
  await expect(page.getByTestId("materials-preview-dark")).toBeVisible();
  const steps = await undoDepth(page);
  await page.getByTestId("materials-copy").click();
  expect(await undoDepth(page)).toBe(steps + 1);
  const copy = (await documentOf(page)).appearances![0]!;
  expect(copy).toMatchObject({ baseColor: "#f5e4ae", metalness: 1, libraryId: "brass" });
  await page.getByTestId("materials-close").click();
  await run(page, "body.setAppearance", { bodies: ["b2"], appearance: copy.id });
  await expect.poll(() => colourOfLook(page, "b2")).toBe("#f5e4ae");

  await openTool(page, "materials");
  await page.getByTestId(`materials-row-doc:${copy.id}`).click();
  const hex = page.getByTestId("materials-colour-hex");
  await hex.click();
  await hex.press("Control+a");
  // Half a colour is not applied and says why before any blur.
  await hex.pressSequentially("#12");
  await expect(page.getByTestId("materials-colour-message")).not.toHaveText("");
  expect((await documentOf(page)).appearances![0]!.baseColor).toBe("#f5e4ae");
  await hex.pressSequentially("34ab");
  await hex.press("Enter");
  await expect.poll(async () => (await documentOf(page)).appearances![0]!.baseColor).toBe("#1234ab");
  await expect.poll(() => colourOfLook(page, "b2")).toBe("#1234ab");
  // A surface value is checked on every key, too.
  const rough = page.getByTestId("materials-roughness-field");
  await rough.click();
  await rough.press("Control+a");
  await rough.pressSequentially("150");
  await expect(page.getByTestId("materials-surface-message")).not.toHaveText("");
  await rough.press("Control+a");
  await rough.pressSequentially("80");
  await rough.press("Enter");
  await expect.poll(async () => (await documentOf(page)).appearances![0]!.roughness).toBeCloseTo(0.8, 5);

  await page.getByTestId("materials-delete").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId(`materials-row-doc:${copy.id}`)).toHaveCount(0);
  expect((await documentOf(page)).appearances ?? []).toHaveLength(0);
  expect((await bodyOf(page, "b2")).appearance).toBeUndefined();
  await expect.poll(() => colourOfLook(page, "b2")).toBeNull();
});

// ---- the tree, the context menus, the checking tools ------------------------------------------------------------------------------------------

test("the tree row of a body has a dot in the colour it is drawn with; the context menu of a body opens both dialogs for it", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await expect(page.getByTestId("tree-dot-body:b1")).toHaveAttribute("data-empty", "");
  await run(page, "body.setAppearance", { bodies: ["b1"], library: "copper" });
  await expect(page.getByTestId("tree-dot-body:b1")).toHaveAttribute("data-color", "#f7cfbf");
  await expect(page.getByTestId("tree-dot-body:b1")).toHaveAttribute("aria-label", /Copper/);
  await expect(page.getByTestId("tree-dot-body:b2")).toHaveAttribute("data-empty", "");
  // A material with an appearance of its own draws the body, too: the dot says "from the material".
  await run(page, "body.setMaterial", { bodies: ["b2"], library: "al6061" });
  const material = (await documentOf(page)).materials![0]!;
  expect(material.appearance, "a library material brings its appearance").toBeDefined();
  await expect(page.getByTestId("tree-dot-body:b2")).toHaveAttribute("aria-label", /Aluminium/);

  await bodyRow(page, "b1").click({ button: "right" });
  await page.getByTestId("menu-material").click();
  await expect(dialog(page, "material")).toBeVisible();
  await expect(page.getByTestId("material-bodies")).toContainText("Block");
  await page.keyboard.press("Escape");
  await expect(dialog(page, "material")).toHaveCount(0);
  await bodyRow(page, "b1").click({ button: "right" });
  await page.getByTestId("menu-appearance").click();
  await expect(dialog(page, "appearance")).toBeVisible();
  await expect(page.getByTestId("appearance-target")).toContainText("Block");
  await page.keyboard.press("Escape");
  await expect(dialog(page, "appearance")).toHaveCount(0);

  // The right-click on the body in the view has the same two entries.
  await setSelection(page, []);
  const at = await clientOf(page, CUBE_TOP);
  await page.mouse.move(at.x - 3, at.y);
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await page.getByTestId("menu-material").click();
  await expect(dialog(page, "material")).toBeVisible();
  await expect(page.getByTestId("material-bodies")).toContainText("Cube");
});

test("measuring a whole body shows its mass (in the unit of the document); a body without a material shows a dash and says why", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await start(app, "en");
  await run(page, "body.setMaterial", { bodies: ["b1"], library: "brass" });
  await page.getByTestId("tool-measure").click();
  const pick = async (at: V3) => {
    const c = await clientOf(page, at);
    await page.mouse.move(c.x - 6, c.y - 4);
    await page.mouse.move(c.x, c.y);
    await page.keyboard.down("Shift");
    await page.mouse.click(c.x, c.y);
    await page.keyboard.up("Shift");
  };
  await pick(BLOCK_TOP);
  await expect(page.getByTestId("measure-row-volume").locator("dd")).toHaveText("10000 mm³");
  await expect(page.getByTestId("measure-row-mass").locator("dd")).toHaveText("84.7 g");
  // Esc clears what is picked.
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("measure-picked")).toHaveCount(0);
  await pick(CUBE_TOP);
  await expect(page.getByTestId("measure-row-mass").locator("dd")).toHaveText("–");
  await expect(page.getByTestId("measure-notes")).toContainText("No material assigned");
});

// ---- file -----------------------------------------------------------------------------------------------------------------------------------

test("save and open: material, appearance, mass unit and the colours in the view come back as they were", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await start(app, "en");
  await run(page, "body.setMaterial", { bodies: ["b1"], library: "brass" });
  await run(page, "body.setAppearance", { bodies: ["b2"], library: "plasticblue" });
  await run(page, "document.setMassUnit", { unit: "kg" });
  const saved = await documentOf(page);
  const target = files.path("material.hcube");
  await saveAs(page, files, target);

  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect.poll(async () => (await allBodies(page)).length).toBe(0);
  await expect.poll(() => colourOfLook(page, "b2")).toBeNull();

  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await bodiesBuilt(page, 2);
  const opened = await documentOf(page);
  expect(opened.materials).toEqual(saved.materials);
  expect(opened.appearances).toEqual(saved.appearances);
  expect(opened.settings.massUnit).toBe("kg");
  expect((await allBodies(page)).map((b) => [b.material, b.appearance])).toEqual((saved.components.flatMap((c) => c.bodies)).map((b) => [b.material, b.appearance]));
  await expect.poll(() => colourOfLook(page, "b2")).toBe("#4a7fb5");
  // The same mass in the dialog.
  await selectBody(page, "b1");
  await openTool(page, "material");
  await expect(page.getByTestId("material-mass")).toHaveText("0.0847 kg");
});

// ---- layout ---------------------------------------------------------------------------------------------------------------------------------

for (const lang of LANGS) {
  test(`nothing moves in the two dialogs of the body while a choice is made, at the narrowest window: ${lang}`, async ({ app }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang, { size: { width: 960, height: 700 } });
    const targets = (id: string, more: Record<string, Locator> = {}) => ({ panel: page.getByTestId(`${id}-panel`), dialog: dialog(page, id), ok: page.getByTestId(`${id}-ok`), cancel: page.getByTestId(`${id}-cancel`), ...more });
    const materialTargets = () => targets("material", { bodies: page.getByTestId("material-bodies"), select: page.getByTestId("material-select"), density: page.getByTestId("material-density"), mass: page.getByTestId("material-mass") });
    const appearanceTargets = () => targets("appearance", { target: page.getByTestId("appearance-target"), list: page.getByTestId("appearance-list"), note: page.getByTestId("appearance-detail") });

    // Opened with nothing chosen (the hint says so), then a body is clicked in the tree while the dialog is open, then a material is chosen.
    await openTool(page, "material");
    await expect(page.getByTestId("material-ok")).toBeDisabled();
    const before = await layoutOf(page, materialTargets());
    await bodyRow(page, "b1").click();
    await expect(page.getByTestId("material-bodies")).toContainText("Block");
    // The chip of the chosen bodies and the density and mass values are as wide as their text; where it is and how high it is stays.
    expectNothingMoved(before, await layoutOf(page, materialTargets()), `material dialog after a body is chosen (${lang})`, { width: ["bodies", "density", "mass"] });
    await page.getByTestId("material-select").click();
    await page.getByTestId("material-option-lib:ti").click();
    await expect(page.getByTestId("material-mass")).not.toHaveText("–");
    expectNothingMoved(before, await layoutOf(page, materialTargets()), `material dialog after a material is chosen (${lang})`, { width: ["bodies", "density", "mass"] });
    await expectNotTruncated(page.getByTestId("material-mass"), "the mass");
    await page.getByTestId("material-cancel").click();
    await expect(dialog(page, "material")).toHaveCount(0);

    await bodyRow(page, "b2").click();
    await openTool(page, "appearance");
    const first = await layoutOf(page, appearanceTargets());
    for (const row of ["lib:brass", "none", "lib:glass", "lib:rubberblack"]) {
      await page.getByTestId(`appearance-row-${row}`).click();
      expectNothingMoved(first, await layoutOf(page, appearanceTargets()), `appearance dialog on ${row} (${lang})`, { width: ["target"] });
    }
    await page.getByTestId("appearance-cancel").click();
  });
}

// The dialog "Darstellung" shows everything of its design at once at 1280 x 800 (and the window with the most room it can have is no taller than that): the field of the
// body, the search, the list with its two groups, the preview with the name and the three values, and the buttons, with nothing to scroll and nothing cut off.
for (const lang of LANGS) {
  test(`the appearance dialog is whole at 1280 x 800, with nothing to scroll: ${lang}`, async ({ app }) => {
    test.setTimeout(150_000);
    const page = await start(app, lang, { size: { width: 1280, height: 800 } });
    await selectBody(page, "b1");
    await openTool(page, "appearance");
    const box = (await dialog(page, "appearance").boundingBox())!;
    for (const id of ["appearance-target", "appearance-search", "appearance-list", "appearance-preview", "appearance-detail", "appearance-ok", "appearance-cancel"]) {
      const at = (await page.getByTestId(id).boundingBox())!;
      expect(at, `${id} is drawn`).not.toBeNull();
      expect(at.y, `${id} starts inside the window`).toBeGreaterThanOrEqual(box.y - 1);
      expect(at.y + at.height, `${id} ends inside the window`).toBeLessThanOrEqual(box.y + box.height + 1);
    }
    // The area under the title scrolls only when something does not fit; here it fits.
    const over = await page.getByTestId("appearance-target").evaluate((el) => {
      let node: HTMLElement | null = el.parentElement;
      while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY)) node = node.parentElement;
      return node ? node.scrollHeight - node.clientHeight : 0;
    });
    expect(over, "pixels the area under the title would still scroll").toBeLessThanOrEqual(1);
    // The counts at the heads of the groups are the rows of the groups, and the values sit under the preview, whole.
    await expect(page.getByTestId("appearance-group-library")).toContainText(lang === "de" ? "Bibliothek" : "Library");
    await page.getByTestId("appearance-row-lib:brass").click();
    await expectNotTruncated(page.getByTestId("appearance-values"), "the values under the preview");
    await expect(page.getByTestId("appearance-values")).toContainText("#");
    await page.getByTestId("appearance-cancel").click();
  });
}

// ---- hovered and selected bodies stay readable on every body colour -------------------------------------------------------------------------------

const THEMES = [["praezision", "light"], ["praezision", "dark"], ["graphit", "dark"], ["farbsicher", "light"]] as const;
for (const [theme, mode] of THEMES) {
  test(`hovering and selecting a coloured body draws a line that can be read on it: ${theme} ${mode}`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), fiveBodies(), 5, { lang: "de", scale: 1, theme, mode });
    for (const b of FIVE) await run(page, "body.setAppearance", { bodies: [b.id], library: b.library });
    await look(page, [0, 0, 12], FRONT, 330);
    // The view is orthographic, so what it shows is its height in mm and not the distance: wide enough that the row of five bodies, its marks included,
    // lies inside the picture whatever room the bars of the window leave the view (marked checks it).
    await page.evaluate(() => {
      const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): { projection: string }; setCameraPose(pose: unknown, animate: boolean): void } } }).__halfcube.viewport;
      vp.setCameraPose({ ...vp.getCameraPose(), projection: "orthographic", orthoHeight: 150 }, false);
    });
    await setSelection(page, []);
    await setHover(page, null);
    const rest = await picture(page);

    /** The pixels around one body that differ from the picture of nothing marked, and the best contrast one of them has against what was there. */
    const marked = async (id: string) => {
      const shot = await picture(page);
      const index = FIVE.findIndex((b) => b.id === id);
      const x = (index - 2) * 48;
      const corners: V3[] = [];
      for (const dx of [-12, 12]) for (const dy of [-12, 12]) for (const z of [0, 24]) corners.push([x + dx, dy, z]);
      const points = await Promise.all(corners.map(async (c) => shot.at(await clientOf(page, c))));
      const x0 = Math.floor(Math.min(...points.map((p) => p.x))) - 3, x1 = Math.ceil(Math.max(...points.map((p) => p.x))) + 3;
      const y0 = Math.floor(Math.min(...points.map((p) => p.y))) - 3, y1 = Math.ceil(Math.max(...points.map((p) => p.y))) + 3;
      // The whole body has to be in the picture: pixels beyond its edge do not exist, and a body cut off there would be judged by a part of its line.
      expect({ left: x0 >= 0, top: y0 >= 0, right: x1 < shot.image.width, bottom: y1 < shot.image.height }, `${id} lies inside the picture: x ${x0}..${x1} of ${shot.image.width}, y ${y0}..${y1} of ${shot.image.height}`).toEqual({ left: true, top: true, right: true, bottom: true });
      expect([rest.image.width, rest.image.height], "both pictures have the same size").toEqual([shot.image.width, shot.image.height]);
      let different = 0, readable = 0;
      for (let y = y0; y <= y1; y++) {
        for (let xx = x0; xx <= x1; xx++) {
          const i = (y * shot.image.width + xx) * 4, j = (y * rest.image.width + xx) * 4;
          const a: Rgb = [shot.image.data[i]!, shot.image.data[i + 1]!, shot.image.data[i + 2]!];
          const b: Rgb = [rest.image.data[j]!, rest.image.data[j + 1]!, rest.image.data[j + 2]!];
          if (colourDistance(a, b) < 12) continue;
          different++;
          if (ratio(a, b) >= 3) readable++;
        }
      }
      return { different, readable };
    };

    for (const b of FIVE) {
      const ref = { kind: "body", bodyId: b.id };
      await setSelection(page, [ref]);
      const selected = await marked(b.id);
      expect(selected.readable, `${b.name} selected (${theme} ${mode}): ${JSON.stringify(selected)}`).toBeGreaterThan(40);
      await setSelection(page, []);
      await setHover(page, ref);
      const hovered = await marked(b.id);
      expect(hovered.readable, `${b.name} hovered (${theme} ${mode}): ${JSON.stringify(hovered)}`).toBeGreaterThan(40);
      await setHover(page, null);
    }
    // The colours the view has are the library's, whatever the theme.
    expect(await Promise.all(FIVE.map((b) => colourOfLook(page, b.id)))).toEqual(["#f5e4ae", "#f7cfbf", "#f5f6f6", "#2a2b2e", "#e8e8e4"]);
  });
}
