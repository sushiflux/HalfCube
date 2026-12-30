// A chamfer on its sheet in the program: the tool for dimensions offers the length of the slanted line and the chamfer, the chamfer goes where it is clicked, speaks for
// its equals of the same step until that is switched off, and all of it works with the keyboard too. In light and dark, in German and English.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { DrawingDimension, DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";

const shots = join(repoRoot, "_build", "drawing-chamfer");

/** The part of the fixture replaced by a plate of 80 x 50 x 12 with its four corners chamfered in one step. */
function plate(): HalfCubeDocument {
  const { document } = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "bracket.json"), "utf8")) as { document: HalfCubeDocument };
  const mm = (value: number) => ({ value, unit: "mm" }), common = { component: "root" }, corners = [[0, 0], [80, 0], [80, 50], [0, 50]] as const;
  const timeline = [
    {
      ...common, id: "f1", type: "sketch", name: "Skizze1", visible: false, plane: { kind: "originPlane", plane: "xy" },
      sketch: { points: corners.map(([x, y], i) => ({ id: `p${10 + i}`, x, y })), lines: corners.map((_, i) => ({ id: `l${20 + i}`, p1: `p${10 + i}`, p2: `p${10 + ((i + 1) % 4)}`, construction: false })), circles: [], constraints: [] },
    },
    { ...common, id: "f2", type: "extrude", name: "Extrusion1", profile: { sketch: "f1", region: "l20,l21,l22,l23" }, extent: "oneSide", distance: mm(12), operation: "newBody", body: "b3" },
    { ...common, id: "f4", type: "chamfer", name: "Fase1", sets: [{ edges: corners.map((_, i) => ({ body: "b3", edge: `f2:lateral:p${10 + i}` })), kind: "equal", distance: mm(5) }] },
  ];
  const { appearances: _appearances, parameters: _parameters, materials: _materials, ...rest } = document;
  return { ...rest, parameters: [], components: [{ id: "root", name: "Platte", bodies: [{ id: "b3", name: "Platte", createdBy: "f2", visible: true }] }], timeline } as unknown as HalfCubeDocument;
}

type Hooks = { __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument; commit(change: (doc: HalfCubeDocument) => HalfCubeDocument): void } } } };
const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const chamfers = async (page: Page): Promise<DrawingDimension[]> => (await sheetOf(page)).dimensions.filter((d) => d.kind === "chamfer");
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 120_000 });
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 120_000 });
};

/** The slanted lines that can be picked, as they lie on the screen, by their place in the row of edges. */
const slanted = (page: Page): Promise<{ edge: string; x: number; y: number }[]> =>
  page.getByTestId("sheet-edit").evaluate((svg) =>
    [...svg.querySelectorAll('[data-testid="sheet-edge"]')].flatMap((g) => {
      const path = g.querySelector<SVGPathElement>("path")!, length = path.getTotalLength(), matrix = path.getScreenCTM()!;
      const [a, b, m] = [0, length, length / 2].map((at) => path.getPointAtLength(at).matrixTransform(matrix)) as [DOMPoint, DOMPoint, DOMPoint];
      return Math.abs(a.x - b.x) > 4 && Math.abs(a.y - b.y) > 4 && Math.abs(Math.abs(a.x - b.x) - Math.abs(a.y - b.y)) < 1 ? [{ edge: g.getAttribute("data-edge")!, x: m.x, y: m.y }] : [];
    }),
  );

for (const [mode, lang, width, words] of [
  ["light", "de", 1920, { length: "Länge 7,071", chamfer: "Fase 5 × 45°" }],
  ["dark", "en", 1280, { length: "Length 7.071", chamfer: "Chamfer 5 × 45°" }],
] as const) {
  test(`a chamfer gets its dimension (${mode}, ${lang}, ${width})`, async ({ app }) => {
    test.setTimeout(240_000);
    mkdirSync(shots, { recursive: true });
    const { page } = app, shot = (name: string) => page.screenshot({ path: join(shots, `${name}-${mode}.png`), animations: "disabled" });
    await openScene(app, await page.context().newCDPSession(page), plate(), 1, { lang, mode, scale: 1, size: { width, height: width === 1280 ? 760 : 1040 } });
    await page.getByTestId("drawing-button").click();
    await ready(page);
    await page.getByTestId("tool-drawingDimension").click();
    await expect.poll(async () => (await slanted(page)).length).toBe(4);
    const [line] = await slanted(page), length = page.getByTestId("drawing-draft-length"), chamfer = page.getByTestId("drawing-draft-chamfer"), text = page.getByTestId("sheet-draft");

    // The length is what a click on a line says, as ever; the chamfer stands beside it.
    await page.mouse.click(line!.x, line!.y);
    await expect(length).toHaveText(words.length);
    await expect(length).toHaveAttribute("aria-checked", "true");
    await expect(chamfer).toHaveText(words.chamfer);
    const spot = { x: line!.x + 70, y: line!.y - 45 };
    await page.mouse.move(spot.x, spot.y, { steps: 3 });
    await shot("length");
    await chamfer.click();
    await expect(chamfer).toHaveAttribute("aria-checked", "true");
    await page.mouse.move(spot.x, spot.y, { steps: 3 });
    await expect(text).toBeVisible();
    await shot("placing");
    await page.mouse.click(spot.x, spot.y);
    await expect.poll(async () => (await chamfers(page)).length).toBe(1);
    const [made] = await chamfers(page), hit = page.getByTestId(`sheet-dimension-${made!.id}`);
    expect(made).toMatchObject({ was: 5, wasAngle: 45, more: [{}, {}, {}] });
    // The tool stays for the next one; Esc leaves it, and the new dimension is chosen like any other.
    await expect(chamfer).toHaveCount(0);
    await expect(page.getByTestId("status-selection")).toContainText("4× 5 × 45°");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tool-drawingDimension")).toHaveAttribute("aria-pressed", "false");
    await hit.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-bar-name")).toContainText("4× 5 × 45°");
    // The pointer is on the text, where the click was.
    const box = (await hit.locator("rect").first().boundingBox())!;
    expect(spot.x).toBeGreaterThan(box.x - 6);
    expect(spot.x).toBeLessThan(box.x + box.width + 6);
    expect(Math.abs(spot.y - (box.y + box.height / 2))).toBeLessThan(box.height + 6);
    await shot("placed");

    // Without the others, and back, each one undo step.
    await page.getByTestId("sheet-bar-more").click();
    await expect(page.getByTestId("sheet-bar-alike")).toBeChecked();
    await shot("card");
    await page.getByTestId("sheet-bar-alike").click();
    await expect.poll(async () => (await chamfers(page))[0]!.more).toBeUndefined();
    await expect(page.getByTestId("sheet-bar-name")).not.toContainText("4×");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await chamfers(page))[0]!.more?.length).toBe(3);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await chamfers(page)).length).toBe(0);

    // The same with the keyboard alone.
    if ((await page.getByTestId("tool-drawingDimension").getAttribute("aria-pressed")) !== "true") await page.getByTestId("tool-drawingDimension").click();
    await expect.poll(async () => (await slanted(page)).length).toBe(4);
    await page.locator(`[data-testid="sheet-edge"][data-edge="${(await slanted(page))[1]!.edge}"]`).focus();
    await page.keyboard.press("Enter");
    await expect(length).toHaveAttribute("aria-checked", "true");
    for (let i = 0; i < 40 && !(await length.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(length).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(chamfer).toHaveAttribute("aria-checked", "true");
    await shot("keyboard");
    for (let i = 0; i < 40 && !(await text.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Shift+Tab");
    await expect(text).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await chamfers(page)).length).toBe(1);
    expect(app.errors).toEqual([]);
  });
}

/** A bolt of 30 across and 40 long, its upper rim chamfered. */
function bolt(): HalfCubeDocument {
  const doc = plate(), mm = (value: number) => ({ value, unit: "mm" });
  const timeline = doc.timeline.map((f) =>
    f.type === "sketch"
      ? { ...f, sketch: { points: [{ id: "p10", x: 0, y: 0 }], lines: [], circles: [{ id: "c20", center: "p10", radius: 15, construction: false }], constraints: [] } }
      : f.type === "extrude"
        ? { ...f, profile: { sketch: "f1", region: "c20" }, distance: mm(40) }
        : { ...f, sets: [{ edges: [{ body: "b3", edge: "f2:end:c20" }], kind: "equal", distance: mm(4) }] },
  );
  return { ...doc, timeline } as unknown as HalfCubeDocument;
}

test("a round chamfer is one right away; a lost one is attached again, and one that does not count any more says so", async ({ app }) => {
  test.setTimeout(240_000);
  mkdirSync(shots, { recursive: true });
  const { page } = app, hint = page.getByTestId("drawing-hint");
  const change = (what: "chamfer" | "dimension", from: string, to: string) =>
    page.evaluate(
      ([part, a, b]) => {
        const swap = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll(a, b)) as T;
        (window as unknown as Hooks).__halfcube.model.document.commit((doc) => (part === "chamfer" ? { ...doc, timeline: doc.timeline.map((f) => (f.type === "chamfer" ? swap(f) : f)) } : { ...doc, drawings: swap(doc.drawings) }));
      },
      [what, from, to] as const,
    );
  await openScene(app, await page.context().newCDPSession(page), bolt(), 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  await page.getByTestId("tool-drawingDimension").click();
  await expect.poll(async () => (await slanted(page)).length).toBe(2);
  const [line, across] = (await slanted(page)).toSorted((p, q) => p.x - q.x);
  /** How far the drawn lines of a dimension stay away from a place of the screen. */
  const apart = (of: Locator, at: { x: number; y: number }) => of.locator("path").first().evaluate((path: SVGPathElement, to) => {
    const matrix = path.getScreenCTM()!, length = path.getTotalLength();
    return Math.min(...Array.from({ length: 2001 }, (_, i) => path.getPointAtLength((length * i) / 2000).matrixTransform(matrix)).map((p) => Math.hypot(p.x - to.x, p.y - to.y)));
  }, at);
  await page.mouse.click(line!.x, line!.y);
  await page.mouse.move(line!.x - 60, line!.y - 40, { steps: 3 });
  await expect(page.getByTestId("sheet-draft")).toBeVisible();
  await expect(page.getByTestId("drawing-draft-choice")).toHaveCount(0);
  await page.mouse.click(line!.x - 60, line!.y - 40);
  await expect.poll(async () => (await chamfers(page)).length).toBe(1);
  const [made] = await chamfers(page), hit = page.getByTestId(`sheet-dimension-${made!.id}`);
  expect(made).toMatchObject({ was: 4, wasAngle: 45 });
  expect(made).not.toHaveProperty("more");
  const touches = async (at: { x: number; y: number }, not: { x: number; y: number }) => {
    await expect.poll(() => apart(hit, at)).toBeLessThan(2);
    expect(await apart(hit, not)).toBeGreaterThan(20);
  };
  await page.keyboard.press("Escape");
  await touches(line!, across!);
  await page.mouse.move(5, 895);
  await page.screenshot({ path: join(shots, "round-light.png"), animations: "disabled" });

  // Dragged over to the other side the text stays at the pointer, and its line goes to the outline there; undo brings both back.
  const text = async () => { const box = (await hit.locator("rect").first().boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
  const from = await text(), to = { x: across!.x + 90, y: from.y };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.screenshot({ path: join(shots, "round-dragged-light.png"), animations: "disabled" });
  await page.mouse.up();
  await touches(across!, line!);
  expect(Math.abs((await text()).x - to.x)).toBeLessThan(60);
  await page.keyboard.press("Control+z");
  await touches(line!, across!);

  // Its face is gone: the card offers to attach it again, and the slanted line is taken for it.
  await change("dimension", "f4:chamfer:f2:end:c20", "f4:chamfer:f2:end:c99");
  await expect(hit).toHaveAttribute("data-state", "lost");
  await hit.focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("sheet-bar-reattach").click();
  await expect(hint).toBeVisible();
  await page.mouse.click(line!.x, line!.y);
  await expect(hit).toHaveAttribute("data-state", "ok");
  expect((await chamfers(page))[0]!.a).toEqual(made!.a);

  // It speaks for one that is not there: said in the card, with the way out beside it.
  await page.evaluate((id) => {
    (window as unknown as Hooks).__halfcube.model.document.commit((doc) => ({
      ...doc,
      drawings: doc.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((s) => ({ ...s, dimensions: s.dimensions.map((m) => (m.id === id && m.a.kind === "face" ? { ...m, more: [{ ...m.a, face: "f4:chamfer:f2:start:c20" }] } : m)) })) })),
    }));
  }, made!.id);
  await expect(hit).toHaveAttribute("data-state", "lost");
  await hit.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sheet-bar")).toContainText("nicht sicher gleich groß");
  await page.screenshot({ path: join(shots, "not-alike-light.png"), animations: "disabled" });
  await page.getByTestId("sheet-bar-single").click();
  await expect(hit).toHaveAttribute("data-state", "ok");
  expect((await chamfers(page))[0]).not.toHaveProperty("more");
  expect(app.errors).toEqual([]);
});
