// Tolerance frames, datum letters and surface signs in the program: attached to a line from the list of things drawn by hand, filled in their card, moved, deleted and
// brought back, and all signs on one sheet. In light and dark, in German and English. A frame survives saving and opening, and is shown as lost once its edge is gone.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { DrawingSymbol } from "../../../app/src/engine/generated/protocol.ts";
import { expect, readDocument, test } from "../support/files.ts";
import { openScene } from "../support/inspect.ts";
import { readPages } from "../../unit/drawing/pdf/read.ts";
import { repoRoot } from "../support/paths.ts";

const bracket = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "bracket.json"), "utf8")) as { document: HalfCubeDocument }).document;

const SIGNS = ["straightness", "flatness", "roundness", "cylindricity", "lineProfile", "surfaceProfile", "parallelism", "perpendicularity", "angularity", "position", "concentricity", "symmetry", "runout", "totalRunout"];

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument }; commands: { run(command: string, params: object): Promise<{ ok: boolean }> } } };
}
const sheetOf = (page: Page): Promise<DrawingSheet> => page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);
const symbolsOf = async (page: Page): Promise<readonly DrawingSymbol[]> => (await sheetOf(page)).symbols ?? [];
const ready = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0, { timeout: 90_000 });
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
};

for (const [mode, lang, width] of [["light", "de", 1920], ["dark", "en", 1280]] as const) {
  test(`tolerance, datum and surface signs (${mode}, ${lang}, ${width})`, async ({ app }, info) => {
    test.setTimeout(240_000);
    const { page } = app;
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${mode}.png`) });
    const click = (id: string) => page.getByTestId(id).click();
    await openScene(app, await page.context().newCDPSession(page), bracket, 1, { lang, mode, scale: 1, size: { width, height: width === 1920 ? 1080 : 760 } });
    await click("drawing-button");
    await ready(page);
    const front = (await sheetOf(page)).views.find((v) => v.kind === "front")!;

    /** Starts a sign and takes the line at this place of the list of the front view, with the keyboard. */
    const attach = async (kind: string, index: number) => {
      await click("tool-drawingByHand");
      await click(`drawing-symbol-${kind}`);
      const edge = page.locator(`[data-testid="sheet-symbol-edge"][data-view="${front.id}"]`).nth(index);
      await edge.focus();
      await page.keyboard.press("Enter");
    };

    await click("tool-drawingByHand");
    await shot("menu");
    await page.keyboard.press("Escape");

    // ---------------------------------------------------------------- a datum comes with the next free letter
    await attach("datum", 0);
    await expect.poll(async () => (await symbolsOf(page)).map((s) => (s.kind === "datum" ? s.letter : s.kind))).toEqual(["A"]);
    await expect(page.getByTestId("symbol-letter")).toHaveValue("A");

    // ---------------------------------------------------------------- a frame is empty until it says a sign and a value
    await attach("frame", 1);
    await expect(page.getByTestId("sheet-symbol-draft")).toBeAttached();
    expect(await symbolsOf(page)).toHaveLength(1);
    await click("symbol-sign");
    await shot("signs");
    await click("symbol-sign-perpendicularity");
    expect(await symbolsOf(page)).toHaveLength(1);
    await page.getByTestId("symbol-value").fill("0,02");
    await page.getByTestId("symbol-value").press("Enter");
    await expect.poll(async () => (await symbolsOf(page)).length).toBe(2);
    await ready(page);
    // A hint about the entry; nothing is filled in and nothing refused.
    await expect(page.getByTestId("symbol-hint")).toHaveCount(1);
    await page.getByTestId("symbol-datum-0").fill("a");
    await page.getByTestId("symbol-datum-0").press("Enter");
    await expect.poll(async () => (await symbolsOf(page))[1]).toMatchObject({ kind: "frame", sign: "perpendicularity", value: 0.02, datums: ["A"] });
    await expect(page.getByTestId("symbol-hint")).toHaveCount(0);
    // The field keeps the focus: undo is that of the sheet now, and Tab goes on to the next one without losing what is typed there.
    await expect(page.getByTestId("symbol-datum-0")).toBeFocused();
    await page.keyboard.press("Control+z");
    await expect(page.getByTestId("symbol-datum-0")).toHaveValue("");
    await page.keyboard.type("a");
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("symbol-datum-1")).toBeFocused();
    await page.keyboard.type("b");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await symbolsOf(page))[1]).toMatchObject({ datums: ["A", "B"] });
    await page.getByTestId("symbol-datum-1").fill("");
    await page.getByTestId("symbol-datum-1").press("Enter");
    await expect.poll(async () => (await symbolsOf(page))[1]).toMatchObject({ datums: ["A"] });
    await shot("frame");

    // ---------------------------------------------------------------- the arrow key moves it, Delete takes it away, undo brings it back
    const frame = (await symbolsOf(page))[1]!;
    const onSheet = page.locator(`[data-testid="sheet-symbol"][data-id="${frame.id}"]`);
    await onSheet.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await symbolsOf(page))[1]!.to.x).toBeCloseTo(frame.to.x + 1, 6);
    await ready(page);
    await onSheet.focus();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await symbolsOf(page)).length).toBe(1);
    await click("undo");
    await expect.poll(async () => (await symbolsOf(page)).length).toBe(2);
    await ready(page);

    // ---------------------------------------------------------------- a surface sign, in the form of today or the older one
    await attach("surface", 2);
    await page.getByTestId("symbol-roughness").fill("3,2");
    await page.getByTestId("symbol-roughness").press("Enter");
    await expect.poll(async () => (await symbolsOf(page))[2]).toMatchObject({ kind: "surface", parameter: "Ra", value: 3.2, process: "any" });
    await click("symbol-form-old");
    await expect.poll(async () => (await symbolsOf(page))[2]).toHaveProperty("older", true);
    await click("symbol-form-new");
    await expect.poll(async () => (await symbolsOf(page))[2]).not.toHaveProperty("older");
    await click("symbol-process-removed");
    await ready(page);
    await shot("surface");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sheet-symbol-card")).toHaveCount(0);

    // ---------------------------------------------------------------- about an axis: at the dimension of the feature, not with a leader to its line
    const placed = await page.evaluate(async () => {
      const { model } = (window as unknown as Model).__halfcube;
      const drawing = model.document.getSnapshot().drawings![0]!, sheet = drawing.sheets[0]!;
      let count = 0;
      for (const kind of ["diameter", "distance"] as const) {
        // The width of the plate, seen from above; other distances there say where the holes are.
        const d = sheet.dimensions.find((x) => x.kind === kind && x.a.kind === "edge" && (kind === "diameter" || (x.was === 40 && x.kind === "distance" && x.axis === "vertical")));
        if (!d || d.a.kind !== "edge") continue;
        const answer = await model.commands.run("drawing.symbol.add", {
          id: drawing.id, view: d.view, spot: { kind: "edge", at: d.a.at, edge: d.a.edge }, share: 0.5, to: { x: 12, y: -12 },
          kind: "frame", sign: kind === "diameter" ? "position" : "symmetry", value: 0.1, round: kind === "diameter", datums: ["A"], axis: true,
        });
        if (!answer.ok) throw new Error(JSON.stringify(answer));
        count++;
      }
      return count;
    });
    expect(placed).toBeGreaterThan(0);
    await ready(page);
    const atSize = page.locator('[data-testid="sheet-symbol"][data-state="ok"]');
    await expect(atSize).toHaveCount(3 + placed);
    await atSize.nth(3).hover();
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -240);
    await shot("axis");
    await page.getByTestId("drawing-stage").focus();
    await page.keyboard.press("0");
    for (let i = 0; i < placed; i++) await click("undo");
    await expect.poll(async () => (await symbolsOf(page)).length).toBe(3);
    await ready(page);

    // ---------------------------------------------------------------- every sign on the sheet
    const spot = (await symbolsOf(page))[0]!.spot;
    await page.evaluate(
      async ({ signs, spot, view }) => {
        const { model } = (window as unknown as Model).__halfcube;
        const id = (model.document.getSnapshot().drawings![0] as { id: string }).id;
        const add = async (to: { x: number; y: number }, said: object) => {
          const answer = await model.commands.run("drawing.symbol.add", { id, view, spot, share: 0.5, to, ...said });
          if (!answer.ok) throw new Error(JSON.stringify(answer));
        };
        for (const [i, sign] of signs.entries()) await add({ x: 40 + (i % 2) * 42, y: -70 + Math.floor(i / 2) * 11 }, { kind: "frame", sign, value: 0.05 });
        await add({ x: 40, y: 20 }, { kind: "surface", parameter: "Rz", value: 6.3, process: "kept" });
        await add({ x: 82, y: 20 }, { kind: "surface", text: "geschliffen", older: true });
      },
      { signs: SIGNS, spot, view: front.id },
    );
    await ready(page);
    await expect(page.getByTestId("sheet-symbol")).toHaveCount(19);
    await shot("all-signs");
  });
}

test("a frame at a hole is saved and opened again, is shown as lost when the hole is gone and is not printed then", async ({ app, files }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), bracket, 1, { lang: "de", mode: "light", scale: 1, size: { width: 1440, height: 900 } });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  // At the edge a diameter is measured at: that of a hole.
  await page.evaluate(async () => {
    const { model } = (window as unknown as Model).__halfcube;
    const drawing = model.document.getSnapshot().drawings![0]!, sheet = drawing.sheets[0]!;
    const d = sheet.dimensions.find((x) => x.kind === "diameter" && x.a.kind === "edge")!;
    if (d.a.kind !== "edge") throw new Error("no diameter at an edge");
    const answer = await model.commands.run("drawing.symbol.add", { id: drawing.id, view: d.view, spot: { kind: "edge", at: d.a.at, edge: d.a.edge }, share: 0.25, to: { x: 14, y: -14 }, kind: "frame", sign: "flatness", value: 0.07 });
    if (!answer.ok) throw new Error(JSON.stringify(answer));
  });
  await ready(page);
  const made = await symbolsOf(page);
  const onSheet = page.locator(`[data-testid="sheet-symbol"][data-id="${made[0]!.id}"]`);
  await expect(onSheet).toHaveAttribute("data-state", "ok");

  const target = files.path("rahmen.hcube");
  await files.answerSave(target);
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
  const command = async (name: string, params: object = {}) => {
    const answer = await page.evaluate(([n, p]) => (window as unknown as Model).__halfcube.model.commands.run(n, p), [name, params] as const);
    expect(answer.ok, `${name} ${JSON.stringify(answer)}`).toBe(true);
  };
  await command("document.new");
  await files.answerOpen(target);
  await command("document.open");
  await expect.poll(async () => symbolsOf(page).catch(() => [])).toEqual(made);
  if ((await page.getByTestId("drawing-stage").count()) === 0) await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(onSheet).toHaveAttribute("data-state", "ok");

  /** Saves the sheet as PDF and gives back the texts on it. */
  const printed = async (name: string): Promise<string[]> => {
    await page.getByTestId("output-button").click();
    await page.getByTestId("output-format-pdf").click();
    await expect(page.getByTestId("output-preview")).toBeVisible();
    const path = files.path(name);
    await files.answerSave(path);
    await page.getByTestId("output-save").click();
    await expect(page.getByTestId("output-saved")).toContainText(name, { timeout: 90_000 });
    await page.getByTestId("output-done").click();
    return readPages(new Uint8Array(readFileSync(path))).flatMap((p) => p.runs.map((r) => r.text));
  };
  const before = await printed("mit.pdf");

  // In the model the holes are switched off: the edge the frame hangs on is gone.
  const holes = await page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().timeline.filter((s) => s.type === "hole").map((s) => s.id));
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-design").click();
  await command("timeline.setSuppressed", { steps: holes, suppressed: true });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(onSheet).toHaveAttribute("data-state", "lost");
  // Kept in the document as it was, not moved to another edge.
  expect(await symbolsOf(page)).toEqual(made);
  await onSheet.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("symbol-lost")).toBeVisible();
  await expect(page.getByTestId("symbol-lost-action")).toBeVisible();
  await page.keyboard.press("Escape");
  const after = await printed("ohne.pdf");
  // The frame's value stands in the file while it hangs on its edge and not once the edge is gone.
  expect(before.join("\n")).toContain("0,07");
  expect(after.join("\n")).not.toContain("0,07");

  // Saved and opened like that, it is still lost; with the hole back it hangs where it did.
  await page.keyboard.press("Control+s");
  await expect.poll(async () => (await readDocument(page)).dirty).toBe(false);
  await command("document.new");
  await files.answerOpen(target);
  await command("document.open");
  await expect.poll(async () => symbolsOf(page).catch(() => [])).toEqual(made);
  if ((await page.getByTestId("drawing-stage").count()) === 0) await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(onSheet).toHaveAttribute("data-state", "lost");
  await page.getByTestId("workspace-button").click();
  await page.getByTestId("workspace-design").click();
  await command("timeline.setSuppressed", { steps: holes, suppressed: false });
  await page.getByTestId("drawing-button").click();
  await ready(page);
  await expect(onSheet).toHaveAttribute("data-state", "ok");
  expect(app.errors).toEqual([]);
});
