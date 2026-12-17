// Three small ways that are only ever done with the mouse: an appearance on a single face (the face clicked in the view, the dialog "Appearance"), a
// component made from a body and a body moved into a component with the menu of its row in the tree, and a horizontal and a vertical dimension between two
// points of a sketch (the tool picks the points, the place of the label decides which one it is). Each result is checked in the document and in the view,
// one undo takes it back, and the project is saved and opened again.
import { expect, fileMenu, readDocument, saveAs, test } from "../support/files.ts";
import { box, bodyShown, clickWorld, openMain, snapshot } from "../support/block4.ts";
import { setFilters, undoKey } from "../support/block5.ts";
import { bodyOf, lookOf, openTool, undoDepth } from "../support/materials.ts";
import { expectBodies, expectVolume, frameAll, saveAndReopen } from "../support/mouse-ways.ts";
import { at, chooseTool, clickAt, click, openSketch, readView, sessionState } from "../support/sketch-drive.ts";

test("an appearance on one face: the face is clicked, the appearance chosen in its dialog; the other faces keep their look, undo and a saved file agree", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const block = await box(page, { w: 40, d: 25, h: 10, x: 0, y: 0 });
  await bodyShown(page, block.body);
  await setFilters(page, ["face"]);
  await frameAll(page, [[8, 5, 10], [-8, -5, 10]]);
  await clickWorld(page, [8, 5, 10], "face");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { viewport: { getSelection(): unknown[] } } }).__halfcube.viewport.getSelection().length)).toBe(1);
  const depth = await undoDepth(page);

  await openTool(page, "appearance");
  await expect(page.getByTestId("appearance-dialog")).toBeVisible();
  await page.getByTestId("appearance-row-lib:plasticblue").click();
  await page.getByTestId("appearance-ok").click();
  await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);

  const faces = (await bodyOf(page, block.body)).faceAppearances ?? [];
  expect(faces, "one face has an appearance of its own").toHaveLength(1);
  expect(faces[0]!.face.endsWith(":top")).toBe(true);
  expect((await bodyOf(page, block.body)).appearance, "the body itself has none").toBeUndefined();
  expect(await undoDepth(page)).toBe(depth + 1);
  await expect.poll(async () => (await lookOf(page, block.body))?.faces.map(([, look]) => look.color)).toEqual(["#4a7fb5"]);
  expect((await lookOf(page, block.body))?.body).toBeNull();

  // One undo takes the face's appearance away; redo brings it back.
  await undoKey(page);
  await expect.poll(async () => ((await bodyOf(page, block.body)).faceAppearances ?? []).length).toBe(0);
  await expect.poll(async () => (await lookOf(page, block.body))?.faces.length ?? 0).toBe(0);
  await page.keyboard.press("Control+y");
  await expect.poll(async () => ((await bodyOf(page, block.body)).faceAppearances ?? []).length).toBe(1);

  await saveAndReopen(page, files, "face-look.hcube", 1);
  expect(((await bodyOf(page, block.body)).faceAppearances ?? []).map((f) => f.face.endsWith(":top"))).toEqual([true]);
  await expect.poll(async () => (await lookOf(page, block.body))?.faces.map(([, look]) => look.color)).toEqual(["#4a7fb5"]);
  expect(app.errors).toEqual([]);
});

test("a component from a body: the menu of the body's row, a name typed, Enter; the body and its step are in the component, one undo takes it away", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const block = await box(page, { w: 40, d: 25, h: 10, x: 0, y: 0 });
  await bodyShown(page, block.body);
  const depth = await undoDepth(page);
  await page.getByTestId(`tree-row-body:${block.body}`).click({ button: "right" });
  await page.getByTestId("component-menu-fromBodies").click();
  const name = page.getByTestId("new-component-name");
  await expect(name).toBeVisible();
  await name.fill("Base plate");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("new-component-window")).toHaveCount(0);

  const doc = await snapshot(page);
  const made = doc.components.find((c) => c.name === "Base plate");
  expect(made, "the component is in the document").toBeDefined();
  expect(made!.bodies.map((b) => b.id)).toEqual([block.body]);
  expect(doc.components.find((c) => c.id === "root")?.bodies ?? []).toEqual([]);
  expect((doc.timeline.find((f) => f.id === block.feature) as { component?: string }).component).toBe(made!.id);
  expect(await undoDepth(page)).toBe(depth + 1);
  await expectBodies(page, 1);
  await expectVolume(page, block.body, 40 * 25 * 10);

  await undoKey(page);
  await expect.poll(async () => (await snapshot(page)).components.some((c) => c.name === "Base plate")).toBe(false);
  expect((await snapshot(page)).components.flatMap((c) => c.bodies).map((b) => b.id)).toEqual([block.body]);
  expect(app.errors).toEqual([]);
});

test("a body moved into a component: the component is made with the toolbar, the body's row offers \"Move to component\", the component is chosen in the list", async ({ app, files }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const block = await box(page, { w: 40, d: 25, h: 10, x: 0, y: 0 });
  await bodyShown(page, block.body);
  await page.getByTestId("tool-newComponent").click();
  await page.getByTestId("new-component-name").fill("Frame");
  await page.getByTestId("new-component-create").click();
  await expect(page.getByTestId("new-component-window")).toHaveCount(0);
  const frame = (await snapshot(page)).components.find((c) => c.name === "Frame")!;
  expect(frame.bodies, "the new component is empty").toEqual([]);

  const depth = await undoDepth(page);
  await page.getByTestId(`tree-row-body:${block.body}`).click({ button: "right" });
  await page.getByTestId("component-menu-moveTo").click();
  await expect(page.getByTestId("component-list")).toBeVisible();
  await page.getByTestId(`component-choice-${frame.id}`).click();
  await expect.poll(async () => (await snapshot(page)).components.find((c) => c.id === frame.id)!.bodies.map((b) => b.id)).toEqual([block.body]);
  const after = await snapshot(page);
  expect((after.timeline.find((f) => f.id === block.feature) as { component?: string }).component).toBe(frame.id);
  expect(await undoDepth(page)).toBe(depth + 1);
  await expectVolume(page, block.body, 40 * 25 * 10);

  await undoKey(page);
  await expect.poll(async () => (await snapshot(page)).components.find((c) => c.id === frame.id)!.bodies).toEqual([]);
  await page.keyboard.press("Control+y");
  await expect.poll(async () => (await snapshot(page)).components.find((c) => c.id === frame.id)!.bodies.map((b) => b.id)).toEqual([block.body]);

  const before = (await snapshot(page)).components;
  await saveAndReopen(page, files, "frame.hcube", 1);
  expect((await snapshot(page)).components).toEqual(before);
  expect(app.errors).toEqual([]);
});

for (const lang of ["en", "de"] as const) {
  test(`a horizontal and a vertical dimension by mouse: two points, the label held above or beside them, the value typed (${lang})`, async ({ app, files }) => {
    test.setTimeout(180_000);
    const page = await openSketch(app, `lang=${lang}`);
    const comma = lang === "de" ? "," : ".";
    // One line from (5, 5) to (45, 30), drawn with the line tool; Esc ends the chain.
    await chooseTool(page, "line");
    await clickAt(page, [5, 5], [45, 30]);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await readView(page)).lines.length).toBe(1);
    const dofBefore = (await readView(page)).dof;

    const point = async (index: number) => {
      const v = await readView(page);
      const line = v.lines[0]!;
      return v.points.find((p) => p.id === (index === 0 ? line.p1 : line.p2))!;
    };
    /** The tool is chosen with its button, the two points are clicked, the label is clicked where it decides the kind, the value is typed. */
    const dimension = async (label: (a: { x: number; y: number }, b: { x: number; y: number }) => { x: number; y: number }, value: string) => {
      const [a, b] = [await point(0), await point(1)];
      await chooseTool(page, "dimension");
      await click(page, await at(page, a.x, a.y));
      await click(page, await at(page, b.x, b.y));
      await click(page, label(await at(page, a.x, a.y), await at(page, b.x, b.y)));
      const input = page.getByTestId("dim-input");
      await expect(input).toBeVisible();
      await input.fill(value);
      await input.press("Enter");
      await expect(page.getByTestId("dim-box")).toHaveCount(0);
    };

    // Held above both points (between them across): the horizontal distance.
    await dimension((a, b) => ({ x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 70 }), `32${comma}5`);
    await expect.poll(async () => (await readView(page)).dimensions.length).toBe(1);
    let view = await readView(page);
    expect(view.dimensions[0]).toMatchObject({ kind: "distanceX", driving: true });
    expect(view.dimensions[0]!.value.value).toBeCloseTo(32.5, 6);
    expect((await point(1)).x - (await point(0)).x).toBeCloseTo(32.5, 4);

    // Held beside both points (between them down the side): the vertical distance.
    await dimension((a, b) => ({ x: Math.max(a.x, b.x) + 80, y: (a.y + b.y) / 2 }), "18");
    await expect.poll(async () => (await readView(page)).dimensions.length).toBe(2);
    view = await readView(page);
    expect(view.dimensions.map((d) => d.kind).sort()).toEqual(["distanceX", "distanceY"]);
    const vertical = view.dimensions.find((d) => d.kind === "distanceY")!;
    expect(vertical.value.value).toBeCloseTo(18, 6);
    expect((await point(1)).y - (await point(0)).y).toBeCloseTo(18, 4);
    expect((await point(1)).x - (await point(0)).x, "the horizontal dimension still holds").toBeCloseTo(32.5, 4);
    // Two numbers of a line's four are fixed by them.
    expect((await readView(page)).dof).toBe(dofBefore - 2);
    expect(await sessionState(page).then((s) => s.tool)).toBe("dimension");

    // One undo takes the last dimension back, the line keeps the first.
    await page.getByTestId("undo").click();
    await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind)).toEqual(["distanceX"]);
    await page.getByTestId("redo").click();
    await expect.poll(async () => (await readView(page)).dimensions.length).toBe(2);

    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
    const target = files.path("dimensions.hcube");
    await saveAs(page, files, target);
    await fileMenu(page, "new");
    await expect.poll(async () => (await readDocument(page)).timeline).toEqual([]);
    await files.answerOpen(target);
    await fileMenu(page, "open");
    await expect(page.getByTestId("document-name")).toHaveText("dimensions.hcube");
    await page.getByTestId("timeline-step-f1").dblclick();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await readView(page)).dimensions.map((d) => d.kind).sort()).toEqual(["distanceX", "distanceY"]);
    expect(app.errors).toEqual([]);
  });
}
