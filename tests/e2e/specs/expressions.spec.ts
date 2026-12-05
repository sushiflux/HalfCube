// Formulas in value fields: a dimension typed as a formula keeps it; the dimensions and the extrusion that follow a changed dimension
// move with it in ONE undo step; a wrong formula is named while it is typed (unknown name, loop) and is never stored; a value that
// other formulas use cannot be deleted. Runs in the Electron program (native engine): the boxes are the real value fields, the
// stored values are read from the document in the page.
import type { Page } from "@playwright/test";
import { expect, openMain, readDocument, test } from "../support/files.ts";

interface Quantity {
  value: number;
  unit: string;
  expression?: string;
}
interface Facts {
  dimensions: { id: string; name: string; value: Quantity }[];
  distance: Quantity | null;
}
type Hooks = {
  __halfcube: {
    model: {
      document: { getSnapshot(): { timeline: Record<string, unknown>[] } };
      commands: { run(id: string, params?: unknown): Promise<{ ok: boolean; result?: unknown; error?: { code: string; message: string } }> };
    };
    editor: {
      addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>;
      addDimension(kind: string, refs: string[], value: unknown, label: unknown): Promise<{ ok: boolean }>;
      remove(ids: string[]): Promise<{ ok: boolean; reason?: string; binding?: { kind: string } }>;
      getView(): { points: { id: string; x: number; y: number }[]; lines: { id: string; p1: string; p2: string }[]; dimensions: { id: string }[] };
    } | null;
  };
};

/** The dimensions (with their automatic names) of the first sketch and the length of the extrusion, as stored. */
const facts = (page: Page): Promise<Facts> =>
  page.evaluate(() => {
    const doc = (window as unknown as Hooks).__halfcube.model.document.getSnapshot();
    const sketch = doc.timeline.find((f) => f["type"] === "sketch") as { sketch: { constraints: { id: string; kind: string; number?: number; value?: Quantity }[] } } | undefined;
    const extrude = doc.timeline.find((f) => f["type"] === "extrude") as { distance: Quantity } | undefined;
    return {
      dimensions: (sketch?.sketch.constraints ?? []).filter((c) => c.value).map((c) => ({ id: c.id, name: `d${c.number}`, value: c.value as Quantity })),
      distance: extrude?.distance ?? null,
    };
  });

const run = (page: Page, id: string, params?: unknown) =>
  page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);

/** Types into the box of a dimension that is edited (double click on its number), without confirming. */
async function edit(page: Page, id: string, text: string): Promise<void> {
  await page.getByTestId(`dim-${id}`).dblclick();
  await expect(page.getByTestId("dim-input")).toBeVisible();
  await page.getByTestId("dim-input").fill(text);
}

test("a formula in a dimension: what follows moves with it, in one undo step", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");

  // A sketch with a 40 x 25 rectangle; d0 is the bottom edge (40), d1 the left edge, typed as a formula in the box below.
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  const lines = await page.evaluate(async () => {
    const editor = (window as unknown as Hooks).__halfcube.editor!;
    if (!(await editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 })).ok) throw new Error("the rectangle was refused");
    const view = editor.getView();
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const bottom = view.lines.find((l) => at(l.p1).y === at(l.p2).y && at(l.p1).y === 0)!;
    const left = view.lines.find((l) => at(l.p1).x === at(l.p2).x && at(l.p1).x === 0)!;
    if (!(await editor.addDimension("distance", [bottom.id], { value: 40, unit: "mm" }, { x: 20, y: -8 })).ok) throw new Error("d0 was refused");
    if (!(await editor.addDimension("distance", [left.id], { value: 25, unit: "mm" }, { x: -8, y: 12 })).ok) throw new Error("d1 was refused");
    return { bottom: bottom.id, left: left.id };
  });
  expect(lines.bottom).not.toBe(lines.left);
  const [d0, d1] = (await facts(page)).dimensions;
  expect([d0!.name, d1!.name]).toEqual(["d0", "d1"]);

  // d1 becomes a formula: while typing, the quiet value shows in the field and the field turns red for a wrong text.
  await edit(page, d1!.id, "d0 / ");
  await expect(page.getByTestId("dim-input")).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#dim-error")).toContainText("The formula is incomplete");
  await page.getByTestId("dim-input").fill("d0 / 2");
  await expect(page.getByTestId("dim-input")).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("dim-box").getByTestId("field-result")).toHaveText("= 20 mm");
  await page.getByTestId("dim-input").press("Enter");
  await expect.poll(async () => (await facts(page)).dimensions[1]!.value).toEqual({ value: 20, unit: "mm", expression: "d0 / 2" });

  // A name that does not exist and a loop are named while typed and never stored.
  await edit(page, d1!.id, "d9 * 2");
  await expect(page.locator("#dim-error")).toContainText("neither a parameter nor a dimension");
  await page.getByTestId("dim-input").press("Enter");
  await expect(page.getByTestId("dim-input")).toHaveAttribute("aria-invalid", "true");
  await page.getByTestId("dim-input").press("Escape");
  await edit(page, d0!.id, "d1 * 2");
  await expect(page.locator("#dim-error")).toContainText("Circular reference");
  await page.getByTestId("dim-input").press("Escape");
  expect((await facts(page)).dimensions.map((d) => d.value)).toEqual([{ value: 40, unit: "mm" }, { value: 20, unit: "mm", expression: "d0 / 2" }]);

  // Changing d0 moves d1 with it, in the same undo step.
  await edit(page, d0!.id, "60");
  await page.getByTestId("dim-input").press("Enter");
  await expect.poll(async () => (await facts(page)).dimensions.map((d) => d.value.value)).toEqual([60, 30]);
  await expect(page.getByTestId(`dim-${d1!.id}`)).toHaveText("30");
  await expect(page.getByTestId("dim-box")).toHaveCount(0);

  // A dimension that another formula uses cannot be deleted; the reason is named.
  const refused = await page.evaluate(async (id) => {
    const r = await (window as unknown as Hooks).__halfcube.editor!.remove([id]);
    return { ok: r.ok, reason: r.reason, kind: r.binding?.kind };
  }, d0!.id);
  expect(refused).toEqual({ ok: false, reason: "invalid", kind: "inUse" });
  expect((await facts(page)).dimensions).toHaveLength(2);

  // The sketch is finished and extruded with a formula for its length.
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
  const sketchId = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().timeline.find((f) => f["type"] === "sketch")!["id"] as string);
  const made = await run(page, "extrude.create", { sketch: sketchId, distance: "d0 / 4" });
  expect(made.ok, JSON.stringify(made)).toBe(true);
  expect((await facts(page)).distance).toEqual({ value: 15, unit: "mm", expression: "d0 / 4" });
  // 60 x 30 x 15
  await expect.poll(async () => (await readDocument(page)).volumes[0] ?? -1, { timeout: 20_000 }).toBeCloseTo(60 * 30 * 15, 3);

  // Open the sketch again and change d0: d1 AND the length of the extrusion follow, and the solid with them.
  const opened = await run(page, "sketch.edit", { sketch: sketchId });
  expect(opened.ok, JSON.stringify(opened)).toBe(true);
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`dim-${d0!.id}`)).toBeVisible({ timeout: 15_000 });
  await edit(page, d0!.id, "80");
  await page.getByTestId("dim-input").press("Enter");
  await expect.poll(async () => (await facts(page)).distance?.value).toBe(20);
  expect((await facts(page)).dimensions.map((d) => d.value.value)).toEqual([80, 40]);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  // 80 x 40 x 20
  await expect.poll(async () => (await readDocument(page)).volumes[0] ?? -1, { timeout: 20_000 }).toBeCloseTo(80 * 40 * 20, 3);

  // One undo takes back the dimension, the dimension that followed it and the length of the extrusion together.
  const undone = await run(page, "edit.undo");
  expect(undone.ok, JSON.stringify(undone)).toBe(true);
  expect((await facts(page)).distance?.value).toBe(15);
  expect((await facts(page)).dimensions.map((d) => d.value.value)).toEqual([60, 30]);
  await expect.poll(async () => (await readDocument(page)).volumes[0] ?? -1, { timeout: 20_000 }).toBeCloseTo(60 * 30 * 15, 3);
  expect(app.errors).toEqual([]);
});

test("a formula in the extrusion dialog: read while typed, stored as typed, and the length follows its parameter", async ({ app }) => {
  const { page } = app;
  await openMain(app, "en");

  // A sketch with a 40 x 25 rectangle whose bottom edge is d0 (40 mm), finished.
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(async () => {
    const editor = (window as unknown as Hooks).__halfcube.editor!;
    if (!(await editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 })).ok) throw new Error("the rectangle was refused");
    const view = editor.getView();
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const bottom = view.lines.find((l) => at(l.p1).y === at(l.p2).y && at(l.p1).y === 0)!;
    if (!(await editor.addDimension("distance", [bottom.id], { value: 40, unit: "mm" }, { x: 20, y: -8 })).ok) throw new Error("d0 was refused");
  });
  const [d0] = (await facts(page)).dimensions;
  expect(d0!.name).toBe("d0");
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });

  // The dialog opens at 10 mm. A formula shows its value in the place of the unit, a wrong one turns the field red and names the problem
  // in the message; nothing around them moves.
  await page.getByTestId("tool-extrude").click();
  const field = page.getByTestId("extrude-distance");
  await expect(field).toBeVisible({ timeout: 15_000 });
  const hint = page.getByTestId("extrude-hint");
  const before = await page.getByTestId("extrude-dialog").boundingBox();
  await field.fill("d0 / ");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(hint).toHaveAttribute("data-invalid", "true");
  await expect(hint).toContainText("The formula is incomplete");
  await expect(page.getByTestId("extrude-ok")).toBeDisabled();
  await field.fill("d9 * 2");
  await expect(hint).toContainText("neither a parameter nor a dimension");
  await field.fill("d0 / 2");
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("extrude-dialog").getByTestId("field-result")).toHaveText("= 20 mm");
  await expect(hint).not.toHaveAttribute("data-invalid", "true");
  await expect(page.getByTestId("extrude-ok")).toBeEnabled();
  expect(await page.getByTestId("extrude-dialog").boundingBox()).toEqual(before);

  // OK stores the formula with its value; nothing but a number is lost: 40 x 25 x 20.
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
  await expect.poll(async () => (await facts(page)).distance).toEqual({ value: 20, unit: "mm", expression: "d0 / 2" });
  await expect.poll(async () => (await readDocument(page)).volumes[0] ?? -1, { timeout: 20_000 }).toBeCloseTo(40 * 25 * 20, 3);

  // The step opens again with the formula it was typed as.
  await page.evaluate(() => {
    const step = (window as unknown as Hooks).__halfcube.model.document.getSnapshot().timeline.find((f) => f["type"] === "extrude")!["id"] as string;
    (window as unknown as { __halfcube: { extrude: { edit(id: string): void } } }).__halfcube.extrude.edit(step);
  });
  await expect(field).toHaveValue("d0 / 2");
  await page.getByTestId("extrude-cancel").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);

  // Changing d0 in the sketch moves the length with it: 60 x 25 x 30.
  const sketchId = await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().timeline.find((f) => f["type"] === "sketch")!["id"] as string);
  const opened = await run(page, "sketch.edit", { sketch: sketchId });
  expect(opened.ok, JSON.stringify(opened)).toBe(true);
  await expect(page.getByTestId(`dim-${d0!.id}`)).toBeVisible({ timeout: 15_000 });
  await edit(page, d0!.id, "60");
  await page.getByTestId("dim-input").press("Enter");
  await expect.poll(async () => (await facts(page)).distance?.value).toBe(30);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect.poll(async () => (await readDocument(page)).volumes[0] ?? -1, { timeout: 20_000 }).toBeCloseTo(60 * 25 * 30, 3);
  expect(app.errors).toEqual([]);
});
