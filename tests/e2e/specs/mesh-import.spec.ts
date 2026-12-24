// STL and OBJ files in the real program: files written here come in through Datei → Importieren… and the stubbed native file dialog. The size and the unit
// offered, the step's own dialog for the offset while it is typed and for editing later, undo, save and open without the original file, files that are damaged,
// what a mesh body can and cannot be used for, and the analysis "mesh face groups".
import { rmSync } from "node:fs";
import type { Page } from "@playwright/test";
import { groupColours } from "../../../app/src/theme/group-colours.ts";
import { documentWith, addAnalysis, backendLabel, bodiesBuilt, boxOn, boxTriangles, colourAt, entries, hint, idle, info, look, objBox, openScene, picture, renderers, setSettings, stlBall, stlBinary, stlText, withoutOrigin, writeMesh, type OpenInspect, type V3 } from "../support/inspect.ts";
import { expectNotTruncated } from "../support/layout.ts";
import { expect, saveAs, test, type FilesHarness } from "../support/files.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, hexToRgb as rgb, type Rgb } from "../support/png.ts";
import { clientOf } from "../support/section.ts";
import { importDialog, openImport, runImport } from "../support/import.ts";
import { openTool } from "../support/tools.ts";

type Hooks = { __halfcube: { viewport: { surfaceAt(x: number, y: number): { point: V3; bodyId: string } | null }; model: { document: { getSnapshot(): { timeline: { id: string; type: string; unit?: string; checksum?: string; placement?: Record<string, { value: number }> }[] } } } } };

const LO: V3 = [0, 0, 0], HI: V3 = [20, 30, 40];
const FRONT: V3 = [0.45, -0.75, 0.55];
const dialog = (page: Page) => page.getByTestId("mesh-import-dialog");
const steps = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().timeline);
const scaled = (k: number): [V3, V3] => [[0, 0, 0], [HI[0] * k, HI[1] * k, HI[2] * k]];

async function open(app: AppUnderTest, o: OpenInspect & { withBox?: boolean } = {}): Promise<Page> {
  const { page } = app;
  const box = o.withBox === true;
  const doc = box ? documentWith([boxOn("f1", "Solid", [-40, 0], [20, 20, 20], { body: "b1" })], [{ id: "b1", name: "Solid", createdBy: "f1" }]) : documentWith([], []);
  // The places to click are aimed at in the perspective view (the program starts orthographic, where the hint lies over some of them).
  await openScene(app, await page.context().newCDPSession(page), doc, box ? 1 : 0, { ...o, set: { startProjection: "perspective", ...o.set } });
  await withoutOrigin(page);
  await look(page, [10, 15, 10], FRONT, 170);
  return page;
}

/** Chooses a file with the import command; the import dialog is open and has read the file afterwards. */
async function insert(page: Page, files: FilesHarness, path: string): Promise<void> {
  await openImport(page, files, path);
}

/** "Importieren" in the import dialog: the bodies are built and the id of the new step is returned. */
async function confirm(page: Page, bodies: number): Promise<string> {
  await runImport(page);
  await bodiesBuilt(page, bodies);
  return (await steps(page)).at(-1)!.id;
}

/** The step's own dialog, opened from the timeline: its offset, its file and its unit. */
async function editStep(page: Page, id: string): Promise<void> {
  await page.getByTestId(`timeline-step-${id}`).dblclick();
  await expect(dialog(page)).toBeVisible();
}

/** The body under a place of the world, or null. */
async function bodyAt(page: Page, at: V3): Promise<string | null> {
  await idle(page);
  const c = await clientOf(page, at);
  return page.evaluate(([x, y]) => (window as unknown as Hooks).__halfcube.viewport.surfaceAt(x, y)?.bodyId ?? null, [c.x, c.y] as const);
}

/** Where the body of the open dialog begins and ends along X (the view does not pick a preview, so this is read from the model). */
const previewX = (page: Page) =>
  page.evaluate(() => {
    const view = (window as unknown as { __halfcube: { model: { getModelView(): { pending: boolean; bodies: { preview: boolean; mesh: { positions: Float32Array } }[] } } } }).__halfcube.model.getModelView();
    const body = view.bodies.find((b) => b.preview);
    if (!body || view.pending) return null;
    const xs = body.mesh.positions.filter((_, i) => i % 3 === 0);
    return [Math.min(...xs), Math.max(...xs)];
  });

/** How far a colour is from a group's colour, which is drawn a little darker the more the face is turned away (never below 0.74 of it). */
const groupDistance = (found: Rgb, group: Rgb): number => Math.min(...Array.from({ length: 27 }, (_, i) => colourDistance(found, group.map((c) => c * (0.74 + i / 100)) as unknown as Rgb)));

test.beforeEach(() => test.setTimeout(120_000));
test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const renderer of renderers) {
  test(`${backendLabel(renderer)}: a binary STL comes in with its size and is one undo step; the step's dialog follows the offset while it is typed`, async ({ app, files }) => {
    const page = await open(app, { renderer });
    await insert(page, files, writeMesh(files.path("part.stl"), stlBinary(boxTriangles(LO, HI))));
    const call = (await files.calls()).at(-1)!;
    expect(call.kind).toBe("open");
    expect(call.modal).toBe(true);
    // Every file that can be imported is offered, a project too (it comes in as a component, insert-project.spec.ts).
    expect(call.extensions).toEqual(expect.arrayContaining(["stl", "obj", "step", "3mf", "hcube"]));
    await expect(page.getByTestId("import-file-name")).toContainText("part.stl");
    await expect(page.getByTestId("import-format")).toContainText("STL");
    await expect(page.getByTestId("import-file-detail")).toContainText("12 triangles");
    await expect(page.getByTestId("import-size")).toContainText("20 × 30 × 40 mm");
    await expect(page.getByTestId("import-unit-note")).toContainText("Assumed: Millimetres");
    await expect(page.getByTestId("import-unit-mm")).toHaveAttribute("aria-checked", "true");
    // The document is empty and never saved: the new document is the target, which is the same thing.
    await expect(page.getByTestId("import-target-new")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("import-target-insert").click();
    const id = await confirm(page, 1);
    expect(await steps(page)).toMatchObject([{ type: "meshImport", unit: "mm", placement: { x: { value: 0 }, y: { value: 0 }, z: { value: 0 } } }]);
    expect(await bodyAt(page, [15, 0, 35])).not.toBeNull();
    await page.keyboard.press("Control+z");
    await bodiesBuilt(page, 0);
    expect(await steps(page)).toEqual([]);
    await page.keyboard.press("Control+y");
    await bodiesBuilt(page, 1);

    // The step's dialog: the preview moves while the offset is typed, before the field is left.
    await editStep(page, id);
    await expect.poll(() => previewX(page)).toEqual([0, 20]);
    const x = page.getByTestId("mesh-import-x");
    await x.click();
    await page.keyboard.press("Control+a");
    await x.pressSequentially("-50");
    await expect.poll(() => previewX(page)).toEqual([-50, -30]);
    // A text that is no number is said at once and cannot be confirmed.
    await page.keyboard.press("Control+a");
    await x.pressSequentially("abc");
    await expect(x).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("mesh-import-ok")).toBeDisabled();
    await page.keyboard.press("Control+a");
    await x.pressSequentially("5");
    await expect(page.getByTestId("mesh-import-ok")).toBeEnabled();
    await page.getByTestId("mesh-import-ok").click();
    await expect(dialog(page)).toHaveCount(0);
    expect(await steps(page)).toMatchObject([{ type: "meshImport", unit: "mm", placement: { x: { value: 5 } } }]);
  });
}

test("a file in metres is suggested as metres, and another unit changes the size at once", async ({ app, files }) => {
  const page = await open(app);
  await insert(page, files, writeMesh(files.path("metres.stl"), stlBinary(boxTriangles(...scaled(0.001)))));
  await expect(page.getByTestId("import-size")).toContainText("20 × 30 × 40 mm");
  await expect(page.getByTestId("import-unit-m")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("import-unit-note")).toContainText("Assumed: Metres");
  await page.getByTestId("import-unit-in").click();
  await expect(page.getByTestId("import-size")).toContainText("0.51 × 0.76 × 1.02 mm");
  await expect(page.getByTestId("import-unit-note")).toContainText("Chosen: Inches");
  await expect(page.getByTestId("import-unit-note")).toContainText("unusually small");
  await page.getByTestId("import-cancel").click();
  await expect(importDialog(page)).toHaveCount(0);
  await bodiesBuilt(page, 0);
  expect(await steps(page)).toEqual([]);
});

for (const [name, content] of [["text.stl", stlText(boxTriangles(LO, HI))], ["quads.obj", objBox(LO, HI)]] as const) {
  test(`${name}: the same box from a text file`, async ({ app, files }) => {
    const page = await open(app);
    await insert(page, files, writeMesh(files.path(name), content));
    await expect(page.getByTestId("import-file-detail")).toContainText("12 triangles");
    await expect(page.getByTestId("import-report")).toContainText("The mesh is closed");
    await expect(page.getByTestId("import-size")).toContainText("20 × 30 × 40 mm");
    await confirm(page, 1);
  });
}

test("an open mesh is taken and said to be open", async ({ app, files }) => {
  const page = await open(app);
  await insert(page, files, writeMesh(files.path("open.stl"), stlBinary(boxTriangles(LO, HI).slice(0, 10))));
  await expect(page.getByTestId("import-file-detail")).toContainText("10 triangles");
  await expect(page.getByTestId("import-report")).toContainText("Not closed (no volume): open");
  await expect(page.getByTestId("import-body")).toHaveCount(1);
  await confirm(page, 1);
});

test("editing later: the values are there, another file can be taken, a damaged one leaves the step as it was", async ({ app, files }) => {
  const page = await open(app);
  await insert(page, files, writeMesh(files.path("first.stl"), stlBinary(boxTriangles(LO, HI))));
  const id = await confirm(page, 1);
  const first = (await steps(page))[0]!;
  await editStep(page, id);
  await expect(page.getByTestId("mesh-import-size")).toContainText("20 × 30 × 40 mm");

  await files.answerOpen(writeMesh(files.path("broken.stl"), stlBinary(boxTriangles(LO, HI), 99)));
  await page.getByTestId("mesh-import-other-file").click();
  await expect(page.getByTestId("mesh-import-failure")).toContainText("HC-MESH-TRUNCATED");
  await expect(page.getByTestId("mesh-import-size")).toContainText("20 × 30 × 40 mm");

  await files.answerOpen(writeMesh(files.path("second.obj"), objBox(LO, [10, 10, 10])));
  await page.getByTestId("mesh-import-other-file").click();
  await expect(page.getByTestId("mesh-import-size")).toContainText("10 × 10 × 10 mm");
  await expect(page.getByTestId("mesh-import-failure")).toHaveCount(0);
  await page.getByTestId("mesh-import-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  await bodiesBuilt(page, 1);
  const second = (await steps(page))[0]!;
  expect(second.id).toBe(id);
  expect(second.checksum).not.toBe(first.checksum);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await steps(page))[0]!.checksum).toBe(first.checksum);
  await expect.poll(() => bodyAt(page, [15, 0, 35])).not.toBeNull();
});

const box12 = stlBinary(boxTriangles(LO, HI));
// The damage that is not found from the content: the file is read as what it looks like and the engine says what is wrong with it.
const DAMAGED: readonly (readonly [string, Buffer | string])[] = [
  ["words.obj", "v 0 0 0\nv 1 0 zero\nv 0 1 0\nf 1 2 3\n"],
  ["index.obj", "v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 9\n"],
];
for (const [name, content] of DAMAGED) {
  test(`${name}: a damaged file is refused in the dialog with its reason, nothing can be imported and nothing changes`, async ({ app, files }) => {
    const page = await open(app);
    await insert(page, files, writeMesh(files.path(name), content));
    const failure = page.getByTestId("import-error");
    await expect(failure).toContainText("HC-FILE-017");
    await expect(failure).toContainText(name);
    await expect(page.getByTestId("import-run")).toBeDisabled();
    await expect(page.getByTestId("import-unit")).toContainText("no unit");
    expect(await steps(page)).toEqual([]);
    await page.getByTestId("import-cancel").click();
    await expect(importDialog(page)).toHaveCount(0);
  });
}

// A file that is no mesh at all by its content: a cut-off binary file, an empty one and NaN numbers are not an STL by its length, so they are not recognised.
for (const [name, content] of [["cut.stl", box12.subarray(0, 400)], ["nothing.stl", ""]] as const) {
  test(`${name}: not recognised by its content, said with HC-FILE-009, nothing can be imported`, async ({ app, files }) => {
    const page = await open(app);
    await insert(page, files, writeMesh(files.path(name), content));
    await expect(page.getByTestId("import-error")).toContainText("HC-FILE-009");
    await expect(page.getByTestId("import-format")).toContainText("not recognised");
    await expect(page.getByTestId("import-run")).toBeDisabled();
    expect(await steps(page)).toEqual([]);
  });
}

test("a cancelled file dialog leaves nothing behind, and the tool of the toolbar is gone", async ({ app, files }) => {
  const page = await open(app);
  await files.answerOpen(null);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-import").click();
  await expect.poll(async () => (await files.calls()).length).toBe(1);
  await expect(importDialog(page)).toHaveCount(0);
  await expect(page.getByTestId("tool-meshImport")).toHaveCount(0);
  expect(await steps(page)).toEqual([]);
});

test("a function that works on bodies does not take a mesh body and says why", async ({ app, files }) => {
  const page = await open(app, { withBox: true });
  await insert(page, files, writeMesh(files.path("part.stl"), box12));
  await confirm(page, 2);
  await openTool(page, "modify", "shell");
  await expect(page.getByTestId("shell-dialog")).toBeVisible();
  const c = await clientOf(page, [15, 0, 35]);
  await page.mouse.move(c.x - 5, c.y);
  await page.mouse.click(c.x, c.y);
  await expect(page.getByTestId("status-message")).toContainText("is a mesh body");
  await expectNotTruncated(page.getByTestId("status-message"), "the reason in the status line");
  expect((await steps(page)).map((s) => s.type)).toEqual(["box", "meshImport"]);
});

test("measuring: a mesh body on its own has a volume, together with another body there is no distance and a word about it", async ({ app, files }) => {
  const page = await open(app, { withBox: true });
  await insert(page, files, writeMesh(files.path("part.stl"), box12));
  await confirm(page, 2);
  await page.getByTestId("tool-measure").click();
  const click = async (at: V3) => {
    const c = await clientOf(page, at);
    await page.mouse.move(c.x - 5, c.y);
    await page.mouse.click(c.x, c.y);
  };
  await click([15, 0, 35]);
  await expect(page.getByTestId("measure-row-volume").locator("dd")).toHaveText("24000 mm³");
  await expect(page.getByTestId("measure-row-area").locator("dd")).toHaveText("5200 mm²");
  await click([-40, -10, 10]);
  await expect(page.getByTestId("measure-notes")).toContainText("no distance");
  await expect(page.getByTestId("measure-row-distance")).toHaveCount(0);
});

test("save and open: the mesh comes back without its original file", async ({ app, files }) => {
  const page = await open(app);
  const original = writeMesh(files.path("part.stl"), box12);
  await insert(page, files, original);
  await confirm(page, 1);
  const before = await steps(page);
  const target = files.path("mesh.hcube");
  await saveAs(page, files, target);
  rmSync(original);
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect.poll(async () => (await steps(page)).length).toBe(0);
  await files.answerOpen(target);
  await page.keyboard.press("Control+o");
  await expect.poll(() => steps(page)).toEqual(before);
  await bodiesBuilt(page, 1);
  await withoutOrigin(page);
  await look(page, [10, 15, 10], FRONT, 170);
  expect(await bodyAt(page, [15, 0, 35])).not.toBeNull();
});

for (const renderer of renderers) {
  test(`${backendLabel(renderer)}: mesh face groups give every side of a box its colour, and the crease angle decides what is one face`, async ({ app, files }) => {
    const page = await open(app, { renderer });
    await insert(page, files, writeMesh(files.path("part.stl"), box12));
    await confirm(page, 1);
    const id = await addAnalysis(page, "meshFaceGroups");
    const list = page.getByTestId("analysis-mesh-groups");
    await expect(list).toHaveAttribute("data-groups", "6");
    await expect(page.getByTestId("analysis-mesh-group")).toHaveCount(6);
    // The sides of 30 x 40, 20 x 40 and 20 x 30 mm, two of each: the groups 1 and 2, 3 and 4, 5 and 6. The places are away from the numbers and the edges.
    const colours = groupColours("praezision", "light").map(rgb);
    const shot = await picture(page);
    for (const [at, groups, side] of [[[20, 24, 8], [0, 1], "right"], [[4, 0, 8], [2, 3], "front"], [[4, 25, 40], [4, 5], "top"]] as [V3, number[], string][]) {
      const found = await colourAt(page, shot, at, 3);
      const nearest = colours.map((c, g) => ({ g, off: groupDistance(found, c) })).sort((a, b) => a.off - b.off)[0]!;
      expect.soft(nearest.off, `${side}: found ${found.join(",")}`).toBeLessThanOrEqual(4);
      expect.soft(groups, `${side}: the group`).toContain(nearest.g);
    }
    expect((await info(page)).surfaces).toBe(1);
    // With an angle over 90° no edge of the box separates faces any more.
    await setSettings(page, id, { creaseDeg: 100 });
    await expect(list).toHaveAttribute("data-groups", "1");
    await expect(hint(page)).toHaveAttribute("data-state", "ready");
    await page.getByTestId(`tree-eye-analysis:${id}`).click();
    await expect.poll(async () => (await info(page)).surfaces).toBe(0);
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await entries(page)).length).toBe(0);
  });
}

test("a ball of about 20 000 triangles comes in closed and with its size", async ({ app, files }) => {
  const page = await open(app);
  await insert(page, files, writeMesh(files.path("ball.stl"), stlBall(25, 19_400)));
  await expect(page.getByTestId("import-report")).toContainText("The mesh is closed");
  await expect(page.getByTestId("import-size")).toContainText("50 × 50 × 50 mm");
  await confirm(page, 1);
});

test("German: the dialog with a long file name and the suggested unit, nothing cut and nothing outside the dialog", async ({ app, files }) => {
  const page = await open(app, { lang: "de" });
  const name = "Halterung für die Rückwand mit Verstärkungsrippen, Ausführung 12 links.stl";
  await insert(page, files, writeMesh(files.path(name), box12));
  await expect(page.getByTestId("import-unit-note")).toContainText("Angenommen: Millimeter");
  for (const id of ["file-name", "unit", "unit-note", "content", "report"]) await expectNotTruncated(page.getByTestId(`import-${id}`), id);
  const box = (await page.getByTestId("import-dialog").boundingBox())!;
  const shown = await importDialog(page).getByRole("button").all();
  for (const button of shown) {
    const b = (await button.boundingBox())!;
    expect(b.x + b.width, (await button.getAttribute("data-testid")) ?? "button").toBeLessThanOrEqual(box.x + box.width + 1);
  }
  await page.getByTestId("import-cancel").click();
});
