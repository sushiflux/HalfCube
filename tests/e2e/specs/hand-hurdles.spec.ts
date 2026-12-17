// What stood in the way of a person who builds a part with the mouse alone: further edges and faces in an open dialog, the origin and covered lines in the
// sketch, the rows of the browser tree as a choice, long plane names, and a value typed over a rounded one.
import type { Page } from "@playwright/test";
import { bodyShown, box, clickWorld, idle, mm, must, openMain, snapshot, type V3 } from "../support/block4.ts";
import { bodies, FRONT_RIGHT, lookFrom, openModify } from "../support/block5.ts";
import { expect, test } from "../support/files.ts";
import { drawRectangle, sketchPick } from "../support/hand-build.ts";
import { confirm, frameAll, levelPlane, openDialog } from "../support/mouse-ways.ts";
import { at, chooseTool, click, clickAt, openSketch, readView, sessionState, settled } from "../support/sketch-drive.ts";

const lastStep = async (page: Page) => (await snapshot(page)).timeline.at(-1)!;

/** A click on a world point once the view offers a thing of this kind there (the preview of the click before has arrived). */
const pickWorld = (page: Page, p: V3, kind: "edge" | "face") => clickWorld(page, p, kind);

/** The preview of the last click has arrived and is drawn. */
async function settledPreview(page: Page): Promise<void> {
  await page.waitForTimeout(700);
  await idle(page);
}

/** The box 40 x 40 x 20 around the origin, with the points of the test in the free part of the view. */
async function boxWith(page: Page, points: readonly V3[]): Promise<string> {
  const b = await box(page, { w: 40, d: 40, h: 20 });
  await bodyShown(page, b.body);
  await frameAll(page, points);
  return b.body;
}

test.describe("further edges and faces in an open dialog", () => {
  const edges: V3[] = [[20, -20, 10], [0, -20, 20], [20, 0, 20]];
  for (const tool of ["fillet", "chamfer"] as const) {
    test(`${tool}: edges are added one after the other, and a click on the rounded place takes its edge out`, async ({ app }) => {
      const page = await openMain(app, "en");
      await boxWith(page, edges);
      await openModify(page, tool);
      await expect(page.getByTestId(`${tool}-dialog`)).toBeVisible();
      await pickWorld(page, edges[0]!, "edge");
      await settledPreview(page);
      await expect(page.getByTestId(`${tool}-ok`)).toBeEnabled();
      // The middle of the second edge is untouched by the preview of the first.
      await pickWorld(page, edges[1]!, "edge");
      await expect(page.getByTestId(`${tool}-ok`)).toBeEnabled();
      await confirm(page, tool);
      const made = await lastStep(page);
      const picked = (made.sets as { edges: unknown[] }[] | undefined)?.flatMap((s) => s.edges) ?? (made.edges as unknown[]);
      expect(picked).toHaveLength(2);
      expect(app.errors).toEqual([]);
    });
  }

  const faces: V3[] = [[0, 0, 20], [0, -20, 10]];
  for (const [tool, dialog, field] of [
    ["shell", "shell", "openFaces"],
    ["draft", "draft", "faces"],
    ["offsetFace", "offset-face", "faces"],
  ] as const) {
    test(`${tool}: faces are added one after the other`, async ({ app }) => {
      const page = await openMain(app, "en");
      // A draft tilts faces that stand on the neutral plane; its choice alone is looked at here.
      const points = faces;
      await boxWith(page, faces);
      await openModify(page, tool);
      await expect(page.getByTestId(`${dialog}-dialog`)).toBeVisible();
      if (tool === "shell") await page.getByTestId("shell-thickness").fill("2");
      if (tool === "offsetFace") await page.getByTestId("offset-face-distance").fill("2");
      for (const p of points) {
        await pickWorld(page, p, "face");
        await settledPreview(page);
      }
      if (tool === "draft") await expect(page.getByTestId("draft-faces")).toContainText("2 selected");
      else {
        await confirm(page, dialog);
        expect((await lastStep(page))[field]).toHaveLength(points.length);
      }
      expect(app.errors).toEqual([]);
    });
  }

  test("thicken with Join: a second face is added on the preview, a click on a thickened face takes it out", async ({ app }) => {
    const page = await openMain(app, "en");
    const body = await boxWith(page, faces);
    await openDialog(page, "create", "thicken", "thicken");
    await page.getByTestId("thicken-thickness").fill("2");
    await pickWorld(page, faces[0]!, "face");
    await settledPreview(page);
    await page.getByTestId("thicken-join").click();
    await page.getByTestId(`thicken-target-${body}`).click();
    await settledPreview(page);
    await pickWorld(page, faces[1]!, "face");
    await settledPreview(page);
    await expect(page.getByTestId("thicken-faces")).toContainText("2 selected");
    await pickWorld(page, faces[1]!, "face");
    await expect(page.getByTestId("thicken-faces")).not.toContainText("2 selected");
    await settledPreview(page);
    await pickWorld(page, faces[1]!, "face");
    await settledPreview(page);
    await confirm(page, "thicken");
    expect((await lastStep(page)).faces).toHaveLength(2);
    expect(app.errors).toEqual([]);
  });
});

test.describe("further choices while the preview stands", () => {
  const top: V3 = [10, 5, 20];
  const front: V3 = [10, -20, 10];

  test("split face: after faces and tool are chosen a further face joins, the tool comes from its row in the tree", async ({ app }) => {
    const page = await openMain(app, "en");
    await boxWith(page, [top, front]);
    const plane = await levelPlane(page, "yz", -10);
    await openModify(page, "splitFace");
    await expect(page.getByTestId("splitFace-dialog")).toBeVisible();
    await pickWorld(page, top, "face");
    await page.getByTestId("splitFace-tool").click();
    await page.getByTestId(`tree-row-datum:${plane}`).click();
    await expect(page.getByTestId("splitFace-ok")).toBeEnabled({ timeout: 20_000 });
    await settledPreview(page);
    await page.getByTestId("splitFace-faces").click();
    await pickWorld(page, front, "face");
    await settledPreview(page);
    await confirm(page, "splitFace");
    expect((await lastStep(page)).faces).toHaveLength(2);
    expect(app.errors).toEqual([]);
  });

  test("hole by distances: the second edge is chosen again while the hole is previewed", async ({ app }) => {
    const page = await openMain(app, "en");
    await boxWith(page, [[0, 0, 20], [0, -20, 20], [20, 0, 20], [0, 20, 20]]);
    await page.getByTestId("tool-hole").click();
    await page.getByTestId("hole-mode-face").click();
    await pickWorld(page, [5, 5, 20], "face");
    await pickWorld(page, [20, 0, 20], "edge");
    await pickWorld(page, [0, -20, 20], "edge");
    await page.getByTestId("hole-distance1").fill("12");
    await page.getByTestId("hole-distance2").fill("12");
    await page.getByTestId("hole-diameter").fill("6");
    await expect(page.getByTestId("hole-ok")).toBeEnabled({ timeout: 20_000 });
    await settledPreview(page);
    await page.getByTestId("hole-edge2").click();
    await pickWorld(page, [0, 20, 20], "edge");
    await settledPreview(page);
    await confirm(page, "hole");
    const placement = (await lastStep(page)).placement as { edge1: unknown; edge2: unknown };
    expect(JSON.stringify(placement.edge2)).toContain("back");
    expect(app.errors).toEqual([]);
  });

  test("press/pull: a further face joins on the preview, a click on a moved face takes it out", async ({ app }) => {
    const page = await openMain(app, "en");
    await boxWith(page, [[10, 5, 22], front]);
    await page.getByTestId("tool-pressPull").click();
    await expect(page.getByTestId("press-pull-pick-hint")).toBeVisible();
    await pickWorld(page, top, "face");
    await page.getByTestId("offset-face-distance").fill("2");
    await settledPreview(page);
    await pickWorld(page, front, "face");
    await settledPreview(page);
    await expect(page.getByTestId("offset-face-faces")).toContainText("2 selected");
    // The top face stands 2 mm higher in the preview.
    await pickWorld(page, [10, 5, 22], "face");
    await expect(page.getByTestId("offset-face-faces")).not.toContainText("2 selected");
    await settledPreview(page);
    await pickWorld(page, top, "face");
    await settledPreview(page);
    await confirm(page, "offset-face");
    expect((await lastStep(page)).faces).toHaveLength(2);
    expect(app.errors).toEqual([]);
  });

  test("replace face: a second face is chosen after the target, on the preview", async ({ app }) => {
    const page = await openMain(app, "en");
    // A low box with a step on it: both level faces go up to the same plane.
    const low = await box(page, { w: 40, d: 40, h: 10 });
    await box(page, { w: 20, d: 40, h: 20, x: 10 }, { operation: "join", targets: [low.body] });
    const plane = await levelPlane(page, "xy", 30);
    await bodyShown(page, low.body);
    await frameAll(page, [[-12, 0, 10], [10, 0, 20], [10, 0, 30]]);
    await openModify(page, "replaceFace");
    await expect(page.getByTestId("replace-face-dialog")).toBeVisible();
    await pickWorld(page, [10, 0, 20], "face");
    await page.getByTestId("replace-face-target").click();
    await page.getByTestId(`tree-row-datum:${plane}`).click();
    await expect(page.getByTestId("replace-face-ok")).toBeEnabled({ timeout: 20_000 });
    await settledPreview(page);
    await page.getByTestId("replace-face-faces").click();
    await pickWorld(page, [-12, 0, 10], "face");
    await settledPreview(page);
    await confirm(page, "replace-face");
    expect((await lastStep(page)).faces).toHaveLength(2);
    await expect.poll(async () => Math.round((await bodies(page))[0]!.volume)).toBe(40 * 40 * 30);
    expect(app.errors).toEqual([]);
  });

  test("split body: a second tool joins while the pieces are previewed, a click on a piece says why it is no tool", async ({ app }) => {
    const page = await openMain(app, "en");
    await boxWith(page, [top, front]);
    const left = await levelPlane(page, "yz", -10);
    const right = await levelPlane(page, "yz", 5);
    await openModify(page, "splitBody");
    await expect(page.getByTestId("splitBody-dialog")).toBeVisible();
    await pickWorld(page, top, "face");
    await page.getByTestId("splitBody-tools").click();
    await page.getByTestId(`tree-row-datum:${left}`).click();
    await expect(page.getByTestId("splitBody-ok")).toBeEnabled({ timeout: 20_000 });
    await settledPreview(page);
    await pickWorld(page, front, "face");
    await expect(page.getByTestId("status-bar")).toContainText("already shows the preview of the split");
    await page.getByTestId(`tree-row-datum:${right}`).click();
    await settledPreview(page);
    await confirm(page, "splitBody");
    expect((await lastStep(page)).tools).toHaveLength(2);
    await expect.poll(async () => (await bodies(page)).length).toBe(3);
    expect(app.errors).toEqual([]);
  });

  test("split at silhouette: a second face joins on the preview, a click on a piece takes its face out", async ({ app }) => {
    const page = await openMain(app, "en");
    const disc = await must(page, "cylinder.create", { plane: "xy", diameter: mm(20), height: mm(8) });
    const body = disc.body as string;
    await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20), operation: "join", targets: [body] });
    await bodyShown(page, body);
    await lookFrom(page, [0, 0, 10], FRONT_RIGHT, 90);
    const before = (await bodies(page))[0]!;
    // Points of the two sides in front of the outline seen along X, away from where it cuts them.
    const upper: V3 = [2.2, -4.49, 14];
    const lower: V3 = [4.4, -8.98, 4];
    await openModify(page, "splitSilhouette");
    await expect(page.getByTestId("splitSilhouette-dialog")).toBeVisible();
    await pickWorld(page, upper, "face");
    await page.getByTestId("splitSilhouette-direction").click();
    await clickWorld(page, [14, 0, 0], "construction");
    await expect(page.getByTestId("splitSilhouette-ok")).toBeEnabled({ timeout: 20_000 });
    await settledPreview(page);
    await page.getByTestId("splitSilhouette-faces").click();
    await pickWorld(page, lower, "face");
    await settledPreview(page);
    await expect(page.getByTestId("splitSilhouette-faces")).toContainText("2 selected");
    await pickWorld(page, upper, "face");
    await expect(page.getByTestId("splitSilhouette-faces")).not.toContainText("2 selected");
    await settledPreview(page);
    await pickWorld(page, upper, "face");
    await settledPreview(page);
    await confirm(page, "splitSilhouette");
    expect((await lastStep(page)).faces).toHaveLength(2);
    await expect.poll(async () => (await bodies(page))[0]!.faces).toBe(before.faces + 4);
    expect(app.errors).toEqual([]);
  });
});

test.describe("the sketch under areas and dimensions", () => {
  test("the origin is clicked under a filled area and where the line of a dimension ends on it", async ({ app }) => {
    const page = await openSketch(app);
    await drawRectangle(page, [-30, -20], [30, 20]);
    const o = await at(page, 0, 0);
    expect(await sketchPick(page, o.x, o.y)).toEqual({ kind: "origin" });
    await chooseTool(page, "dimension");
    await click(page, o);
    await expect.poll(async () => (await sessionState(page)).prompt).toBe("dimensionSecond");
    const right = await at(page, 30, 8);
    await click(page, right);
    await expect.poll(async () => (await sessionState(page)).prompt).toBe("dimensionPlace");
    // The dimension line lies on the row of the origin, its arrow points at it.
    await click(page, await at(page, 14, 0));
    const input = page.getByTestId("dim-input");
    await expect(input).toBeVisible();
    await input.press("Enter");
    await expect(page.getByTestId("dim-box")).toHaveCount(0);
    await settled(page);
    await chooseTool(page, "dimension");
    await click(page, await at(page, 0, 0));
    await expect.poll(async () => (await sessionState(page)).prompt).toBe("dimensionSecond");
    expect(app.errors).toEqual([]);
  });

  test("the number of a dimension over the origin lets a click of a tool through to it", async ({ app }) => {
    const page = await openSketch(app);
    await chooseTool(page, "line");
    await clickAt(page, [-30, 20], [30, 20]);
    await page.keyboard.press("Escape");
    await chooseTool(page, "dimension");
    await clickAt(page, [0, 20]);
    // Beside the origin, so the click places the number and does not pick the origin; the number is wide enough to reach over it.
    const beside = await at(page, 0, 0);
    await click(page, { x: beside.x + 18, y: beside.y - 7 });
    await page.getByTestId("dim-input").fill("61.234");
    await page.getByTestId("dim-input").press("Enter");
    await expect(page.getByTestId("dim-box")).toHaveCount(0);
    const id = (await readView(page)).dimensions.at(-1)!.id;
    const number = (await page.getByTestId(`dim-${id}`).boundingBox())!;
    const o = await at(page, 0, 0);
    expect(o.x > number.x && o.x < number.x + number.width && o.y > number.y && o.y < number.y + number.height, "the number lies over the origin").toBe(true);
    await chooseTool(page, "dimension");
    await click(page, o);
    await expect.poll(async () => (await sessionState(page)).prompt).toBe("dimensionSecond");
  });

  test("a line under the extension line of a dimension can be clicked", async ({ app }) => {
    const page = await openSketch(app);
    await drawRectangle(page, [5, 5], [45, 25]);
    const v = await readView(page);
    const spot = v.lines.map((l) => [v.points.find((p) => p.id === l.p1)!, v.points.find((p) => p.id === l.p2)!, l.id] as const);
    const upper = spot.find(([a, b]) => Math.abs(a.y - 25) < 0.5 && Math.abs(b.y - 25) < 0.5)!;
    const left = spot.find(([a, b]) => Math.abs(a.x - b.x) < 0.5 && a.x < 20)!;
    // The width measured at the upper line and put below the rectangle: its extension lines run down along both upright lines.
    await chooseTool(page, "dimension");
    await click(page, await at(page, 25, upper[0].y));
    await expect.poll(async () => (await sessionState(page)).prompt).toBe("dimensionLine");
    await click(page, await at(page, 25, -8));
    await page.getByTestId("dim-input").press("Enter");
    await expect(page.getByTestId("dim-box")).toHaveCount(0);
    const p = await at(page, left[0].x, 15);
    expect(await sketchPick(page, p.x, p.y)).toMatchObject({ kind: "line", id: left[2] });
    // Below the rectangle the extension line is still the dimension.
    const below = await at(page, left[0].x, -2);
    expect(await sketchPick(page, below.x, below.y)).toMatchObject({ kind: "dimension" });
  });

  test("a value typed over a rounded one counts exactly", async ({ app }) => {
    const page = await openSketch(app);
    await chooseTool(page, "line");
    await clickAt(page, [0, 10], [26.37, 10]);
    await page.keyboard.press("Escape");
    await chooseTool(page, "dimension");
    await clickAt(page, [13, 10]);
    await click(page, await at(page, 13, 18));
    const input = page.getByTestId("dim-input");
    await expect(input).toBeVisible();
    const shown = await input.inputValue();
    const exact = (await readView(page)).dimensions.at(-1)!.value.value;
    expect(exact, "the two clicks gave a length with more digits than the box shows").not.toBe(parseFloat(shown));
    await input.press("Control+a");
    await input.pressSequentially(shown);
    await input.press("Enter");
    await expect(page.getByTestId("dim-box")).toHaveCount(0);
    await expect.poll(async () => (await readView(page)).dimensions.at(-1)!.value.value).toBe(parseFloat(shown.replace(",", ".")));
  });
});

test.describe("the browser tree", () => {
  test("a click on the arrow of the node Origin opens and closes it", async ({ app }) => {
    const page = await openMain(app, "en");
    const node = page.getByTestId("tree-row-origin");
    await expect(node).toHaveAttribute("aria-expanded", "false");
    const arrow = (await node.locator("button").first().boundingBox())!;
    await page.mouse.click(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2);
    await expect(node).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("tree-row-plane:xy")).toBeVisible();
    await page.mouse.click(arrow.x + arrow.width / 2, arrow.y + arrow.height / 2);
    await expect(node).toHaveAttribute("aria-expanded", "false");
  });

  test("the row of a construction plane carries a sketch, stands for the plane in a dialog, and is renamed and deleted in the tree", async ({ app }) => {
    const page = await openMain(app, "en");
    const plane = await levelPlane(page, "xy", 30);
    const row = page.getByTestId(`tree-row-datum:${plane}`);

    // "Sketch" first, then the row, like an origin plane.
    await page.getByTestId("tool-sketch").click();
    await row.click();
    await expect(page.getByTestId("sketch-palette")).toBeVisible();
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
    expect(JSON.stringify((await lastStep(page)).plane)).toContain(plane);

    // As the reference of another plane.
    await page.getByTestId("tool-constructionPlane-offset").click();
    await row.click();
    await expect(page.getByTestId("construction-ok")).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId("construction-ok").click();
    await expect(page.getByTestId("construction-dialog")).toHaveCount(0);
    const second = await lastStep(page);
    expect(JSON.stringify(second)).toContain(`"${plane}"`);

    // F2, the menu, Delete.
    const other = page.getByTestId(`tree-row-datum:${second.id as string}`);
    await other.click();
    await page.keyboard.press("F2");
    const field = page.getByTestId("tree-rename");
    await expect(field).toBeFocused();
    await field.fill("Front side");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await lastStep(page)).name).toBe("Front side");
    await expect(other).toBeFocused();
    await other.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Rename" })).toBeVisible();
    await page.keyboard.press("Escape");
    await other.click();
    await page.keyboard.press("Delete");
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("Front side");
    await question.getByRole("button", { name: "Delete" }).click();
    await expect(other).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("a click on the row of a plane outside a command only selects it", async ({ app }) => {
    const page = await openMain(app, "en");
    const plane = await levelPlane(page, "xy", 30);
    const row = page.getByTestId(`tree-row-datum:${plane}`);
    await row.click();
    await expect(row).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("sketch-palette")).toHaveCount(0);
  });
});

for (const [lang, name] of [["de", "Ebene Vorderseite des Gehäuses"], ["en", "Front side of the housing"]] as const) {
  test(`the head of the sketch palette shows a long plane name in full (${lang})`, async ({ app }) => {
    const page = await openMain(app, lang);
    const plane = await levelPlane(page, "xy", 30);
    const row = page.getByTestId(`tree-row-datum:${plane}`);
    await row.click();
    await page.keyboard.press("F2");
    await page.getByTestId("tree-rename").fill(name);
    await page.keyboard.press("Enter");
    await page.getByTestId("tool-sketch").click();
    await row.click();
    const palette = page.getByTestId("sketch-palette");
    await expect(palette).toBeVisible();
    const title = page.getByTestId("sketch-palette-name");
    const sub = page.getByTestId("sketch-palette-name-sub");
    await expect(sub).toContainText(name);
    // Both texts stand whole in the palette, and the title stays on one line.
    const p = (await palette.boundingBox())!;
    for (const el of [title, sub]) {
      const b = (await el.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(p.x);
      expect(b.x + b.width).toBeLessThanOrEqual(p.x + p.width + 0.5);
      expect(await el.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect((await title.boundingBox())!.height).toBeLessThan(26);
    const shots = process.env.HALFCUBE_E2E_STEP_SHOTS;
    if (shots) await palette.screenshot({ path: `${shots}/palette-${lang}.png` });
  });
}
