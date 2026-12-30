// Bodies of glass in the whole program with the real engine: what stands behind a pane is seen through it in the view and in the thumbnail of the saved file; a hidden
// pane is gone with its reflections and its shadow and comes back as it was; isolated it is still glass; a body made of the library's acrylic is clear by itself; the dialogs
// and the tree show glass as a ball of glass.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, saveAs, test } from "../support/files.ts";
import { boxOn, documentWith, look, openScene, picture, renderers, backendLabel, withoutOrigin, type Shot } from "../support/inspect.ts";
import { bodyOf, documentOf, openTool, run, selectBody } from "../support/materials.ts";
import { colourDistance, decodePng, meanColour, type Rgb } from "../support/png.ts";
import { projectEntryBytes } from "../support/project-file.ts";
import { clientOf, type V3 } from "../support/section.ts";

const FRONT: V3 = [0.12, -1, 0.35];
/** A pane before a blue block, both on the ground. */
const paneAndBlock = (): HalfCubeDocument =>
  documentWith(
    [boxOn("f1", "Pane step", [0, -20], [80, 4, 50], { body: "b1" }), boxOn("f2", "Block step", [0, 20], [30, 20, 30], { body: "b2" })],
    [{ id: "b1", name: "Pane", createdBy: "f1" }, { id: "b2", name: "Block", createdBy: "f2" }],
  );
/** Middle of the block's front, seen through the pane; two more on the block; a corner of the pane with the bare view behind it; a place beside both. */
const BLOCK: V3 = [0, 10, 12];
const POINTS: readonly V3[] = [BLOCK, [-8, 10, 20], [8, 10, 6], [-32, -22, 40], [60, 60, 0]];

const colours = async (page: Page, shot: Shot): Promise<Rgb[]> => {
  const out: Rgb[] = [];
  for (const p of POINTS) {
    const c = shot.at(await clientOf(page, p));
    out.push(meanColour(shot.image, c.x, c.y, 2));
  }
  return out;
};
const far = (a: readonly Rgb[], b: readonly Rgb[]): number => Math.max(...a.map((c, i) => colourDistance(c, b[i]!)));
const isolate = async (page: Page, id: string): Promise<void> => {
  const answer = await page.evaluate((body) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: unknown): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run("view.isolate", { kind: "body", id: body }), id);
  expect(answer).toMatchObject({ ok: true });
};
const blueness = (c: Rgb): number => c[2] - c[0];

for (const renderer of renderers) {
  test(`a pane of acrylic: seen through in the view and in the thumbnail, hidden, shown again, isolated (${backendLabel(renderer)})`, async ({ app, files }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openScene(app, await page.context().newCDPSession(page), paneAndBlock(), 2, { renderer, scale: 1 });
    await withoutOrigin(page);
    await run(page, "body.setAppearance", { bodies: ["b2"], library: "plasticblue" });
    await look(page, [0, 0, 20], FRONT, 220);
    const solid = await colours(page, await picture(page));
    await run(page, "body.setMaterial", { bodies: ["b1"], library: "pmma" });
    expect((await bodyOf(page, "b1")).transparency, "the document says nothing about see-through").toBeUndefined();
    const glass = await colours(page, await picture(page));
    // The colour of the theme is a little blue itself, the block is far bluer.
    expect(blueness(solid[0]!), "a solid pane hides the block").toBeLessThan(30);
    expect(blueness(glass[0]!) - blueness(solid[0]!), "the block is seen through the glass").toBeGreaterThan(40);

    // The thumbnail in the file is the same picture, smaller.
    const target = files.path("glass.hcube");
    await saveAs(page, files, target);
    const thumbnail = decodePng(projectEntryBytes(target, "thumbnails/preview.png"));
    const shot = await picture(page);
    const small: Rgb[] = [];
    for (const p of POINTS) {
      const c = shot.at(await clientOf(page, p));
      small.push(meanColour(thumbnail, (c.x * thumbnail.width) / shot.image.width, (c.y * thumbnail.height) / shot.image.height, 1));
    }
    console.log(`[glass] ${backendLabel(renderer)} thumbnail ${thumbnail.width} x ${thumbnail.height}: view ${JSON.stringify(glass)}, thumbnail ${JSON.stringify(small)}`);
    expect(far(small, glass), "the thumbnail shows what the view shows").toBeLessThan(14);

    // Hidden: nothing of the pane is left, also not its light shadow; shown again: the very same picture.
    const eye = page.getByTestId("tree-eye-body:b1");
    await eye.click();
    await expect(eye).toHaveAttribute("data-shown", "false");
    const hidden = await colours(page, await picture(page));
    expect(blueness(hidden[0]!)).toBeGreaterThan(blueness(glass[0]!));
    expect(colourDistance(hidden[0]!, glass[0]!), `the pane is gone: ${JSON.stringify(hidden)}`).toBeGreaterThan(3);
    await eye.click();
    await expect(eye).toHaveAttribute("data-shown", "true");
    expect(far(await colours(page, await picture(page)), glass), "the pane is back as it was").toBeLessThanOrEqual(2);
    await isolate(page, "b2");
    expect(far(await colours(page, await picture(page)), hidden), "a hidden pane leaves what the block alone shows").toBeLessThanOrEqual(2);
    await page.keyboard.press("Escape");

    // Isolated: the pane alone is still glass.
    await isolate(page, "b1");
    const alone = await colours(page, await picture(page));
    expect(blueness(alone[0]!), "the block is gone").toBeLessThan(30);
    expect(colourDistance(alone[0]!, solid[0]!), "and the pane is no solid wall").toBeGreaterThan(8);
    await page.keyboard.press("Escape");
    expect(far(await colours(page, await picture(page)), glass)).toBeLessThanOrEqual(2);
    expect(app.errors).toEqual([]);
  });
}

test("the dialogs and the tree draw glass as a ball of glass, and a document with an older copy of the material keeps its look", async ({ app }) => {
  test.setTimeout(180_000);
  const { page } = app;
  // The copy an earlier library put into the document: the material with the appearance it had then.
  const older: HalfCubeDocument = {
    ...paneAndBlock(),
    materials: [{ id: "x1", name: "PMMA (acrylic)", density: 1.19, source: "library", libraryId: "pmma", appearance: "y1" }],
    appearances: [{ id: "y1", name: "Plastic light grey", baseColor: "#c9ccce", metalness: 0, roughness: 0.45, source: "library", libraryId: "plasticlightgrey" }],
    nextId: 1001,
  };
  const body = older.components.flatMap((c) => c.bodies).find((b) => b.id === "b1")!;
  body.material = "x1";
  await openScene(app, await page.context().newCDPSession(page), older, 2, { scale: 1 });
  /** The opacity in the middle of a ball on its canvas. */
  const middle = (testId: string) => page.getByTestId(testId).locator("canvas").first().evaluate((el: HTMLCanvasElement) => el.getContext("2d")!.getImageData(el.width >> 1, el.height >> 1, 1, 1).data[3]!);
  expect(await middle("tree-dot-body:b1"), "the older copy is the solid plastic it was").toBe(255);
  expect((await documentOf(page)).appearances).toHaveLength(1);

  await selectBody(page, "b2");
  await openTool(page, "appearance");
  await expect(page.getByTestId("appearance-dialog")).toBeVisible();
  // A ball is drawn when its tile comes into sight.
  await page.getByTestId("appearance-kind").click();
  await page.getByRole("option", { name: "Others", exact: true }).click();
  for (const key of ["plasticblue", "glass", "acrylic"]) await page.getByTestId(`appearance-row-lib:${key}`).scrollIntoViewIfNeeded();
  expect(await middle("appearance-row-lib:plasticblue")).toBe(255);
  for (const key of ["glass", "acrylic"]) {
    expect(await middle(`appearance-row-lib:${key}`), `the row of ${key}`).toBeLessThan(220);
    await page.getByTestId(`appearance-row-lib:${key}`).click();
  }
  await page.getByTestId("appearance-ok").click();
  await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);
  await expect.poll(() => middle("tree-dot-body:b2")).toBeLessThan(220);
  expect(app.errors).toEqual([]);
});
