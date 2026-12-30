// Changing a drawing on its sheet in the program: a dimension is chosen, dragged, given a text, deleted and brought back with undo; a new one is set between two
// edges; a lost one is attached again; the title block is typed in place; a view is taken off by its eye and put back. In light and in dark.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import type { DrawingSheet, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, test } from "../support/fixtures.ts";
import { openScene } from "../support/inspect.ts";
import { repoRoot } from "../support/paths.ts";
import { closeWindowWithEsc, openWindowWithoutFocus } from "../support/window-on-top.ts";

const worktop = (JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "worktop.json"), "utf8")) as { document: HalfCubeDocument }).document;

interface Model {
  __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument; commit(change: (doc: HalfCubeDocument) => HalfCubeDocument): void } } };
}

const sheetOf = (page: Page): Promise<DrawingSheet> =>
  page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot().drawings![0]!.sheets[0]!);

const finished = async (page: Page): Promise<void> => {
  await expect(page.getByTestId("drawing-stage")).toHaveAttribute("data-phase", "ready", { timeout: 90_000 });
  await expect(page.getByTestId("sheet-edit").locator('[data-testid^="sheet-dimension-"]').first()).toBeAttached();
  await expect(page.getByTestId("drawing-progress")).toHaveCount(0);
};

/** A point on the screen on the lines of this element, this far along them (0 to 1). */
const onLine = (target: Locator, part: number): Promise<{ x: number; y: number }> =>
  target.locator("path").last().evaluate((path: SVGPathElement, at) => {
    const point = path.getPointAtLength(path.getTotalLength() * at).matrixTransform(path.getScreenCTM()!);
    return { x: point.x, y: point.y };
  }, part);

interface Edge {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pickable edges of one view as they lie on the screen. */
const edgesOf = (page: Page, view: string): Promise<Edge[]> =>
  page.getByTestId("sheet-edit").evaluate((svg, id) => [...svg.querySelectorAll(`[data-testid="sheet-edge"][data-view="${id}"]`)].map((g) => {
    const box = g.getBoundingClientRect();
    return { name: g.getAttribute("data-name")!, x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height };
  }), view);

const undo = (page: Page) => page.keyboard.press("Control+z");

/** Whether the bar leaves everything this dimension draws free. */
const clearOfBar = (page: Page, id: string): Promise<boolean> =>
  page.getByTestId(`sheet-dimension-${id}`).evaluate((target) => {
    const bar = document.querySelector('[data-testid="sheet-bar"]')!.getBoundingClientRect();
    return [...target.querySelectorAll("path, rect")].every((part) => {
      const box = part.getBoundingClientRect();
      return box.right <= bar.left || box.left >= bar.right || box.bottom <= bar.top || box.top >= bar.bottom;
    });
  });

for (const mode of ["light", "dark"] as const) {
  test(`the sheet is changed where it lies (${mode})`, async ({ app }, info) => {
    test.setTimeout(300_000);
    const { page } = app;
    const shot = (name: string) => page.screenshot({ path: info.outputPath(`${name}-${mode}.png`) });
    await openScene(app, await page.context().newCDPSession(page), worktop, 1, { lang: "de", mode, scale: 1, size: { width: 1440, height: 900 } });
    await page.getByTestId("drawing-button").click();
    await finished(page);
    const made = await sheetOf(page);
    const top = made.views.find((v) => v.kind === "top")!;
    const front = made.views.find((v) => v.kind === "front")!;
    const status = page.getByTestId("status-selection");

    // ---------------------------------------------------------------- choose, drag, text, delete, undo
    const chosen = made.dimensions.find((d) => d.view === top.id && d.place.kind === "row")!;
    const dimension = page.getByTestId(`sheet-dimension-${chosen.id}`);
    const grab = await onLine(dimension, 0.1);
    await page.mouse.click(grab.x, grab.y);
    await expect(status).toContainText("Auswahl: Maß");
    await expect(page.getByTestId("sheet-bar")).toBeVisible();
    await shot("z7-dimension");
    expect(await clearOfBar(page, chosen.id)).toBe(true);

    // Dragged along the way it stands off its view; the release is one undo step, and only this one moved.
    const row = chosen.place as Extract<typeof chosen.place, { kind: "row" }>;
    const away = row.side === "above" ? { x: 0, y: -40 } : row.side === "below" ? { x: 0, y: 40 } : row.side === "left" ? { x: -40, y: 0 } : { x: 40, y: 0 };
    await page.mouse.move(grab.x, grab.y);
    await page.mouse.down();
    await page.mouse.move(grab.x + away.x, grab.y + away.y, { steps: 6 });
    expect((await sheetOf(page)).dimensions).toEqual(made.dimensions);
    await expect(page.getByTestId("sheet-bar")).toHaveCount(0);
    await page.mouse.up();
    await expect.poll(async () => (await sheetOf(page)).dimensions.find((d) => d.id === chosen.id)!.place).not.toEqual(chosen.place);
    expect((await sheetOf(page)).dimensions.filter((d) => d.id !== chosen.id)).toEqual(made.dimensions.filter((d) => d.id !== chosen.id));
    await undo(page);
    await expect.poll(async () => (await sheetOf(page)).dimensions).toEqual(made.dimensions);

    await page.getByTestId("sheet-bar-after").fill("± 1");
    await page.getByTestId("sheet-bar-after").press("Enter");
    await expect.poll(async () => (await sheetOf(page)).dimensions.find((d) => d.id === chosen.id)!.after).toBe("± 1");

    // Behind a window with the keyboard on nothing in it, the chosen dimension is safe from Delete, and Esc closes the window only.
    await openWindowWithoutFocus(page);
    await page.keyboard.press("Delete");
    await page.waitForTimeout(300);
    await closeWindowWithEsc(page);
    expect((await sheetOf(page)).dimensions).toHaveLength(made.dimensions.length);
    await expect(status).toContainText("Auswahl: Maß");

    await dimension.focus();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(made.dimensions.length - 1);
    await undo(page);
    await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(made.dimensions.length);

    // ---------------------------------------------------------------- a new dimension between two edges
    await page.getByTestId("tool-drawingDimension").click();
    await expect(page.getByTestId("drawing-hint")).toContainText("Klick eine Kante an");
    const level = (await edgesOf(page, top.id)).filter((e) => e.height < 2 && e.width > 40).sort((a, b) => a.y - b.y);
    expect(level.length).toBeGreaterThan(1);
    const first = level[0]!;
    const second = level[level.length - 1]!;
    await page.mouse.click(first.x, first.y);
    await expect(page.getByTestId("drawing-hint")).toContainText("Klick dorthin");
    await page.mouse.click(second.x, second.y);
    await expect(page.getByTestId("drawing-hint")).toHaveText(/^Klick dorthin, wo das Maß stehen sollEsc/);
    const place = { x: Math.min(first.x, second.x) - first.width / 2 - 30, y: (first.y + second.y) / 2 };
    await page.mouse.move(place.x, place.y, { steps: 3 });
    await shot("z7-placing");
    await page.mouse.click(place.x, place.y);
    await expect.poll(async () => (await sheetOf(page)).dimensions.length).toBe(made.dimensions.length + 1);
    const added = (await sheetOf(page)).dimensions.at(-1)!;
    expect(added.kind).toBe("distance");
    expect([added.a.kind, added.b?.kind]).toEqual(["edge", "edge"]);
    // It stands where it was clicked, on no row.
    expect(added.place.kind).toBe("line");
    await expect(status).toContainText("Auswahl: Maß");
    // The tool stays for the next one; a right click drops a started pick, Escape ends the tool.
    await page.mouse.click(first.x, first.y);
    await expect(page.getByTestId("sheet-draft")).toBeAttached();
    await page.mouse.click(first.x, first.y + 30, { button: "right" });
    await expect(page.getByTestId("sheet-draft")).toHaveCount(0);
    await expect(page.getByTestId("tool-drawingDimension")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("tool-drawingDimension")).toHaveAttribute("aria-pressed", "false");

    // ---------------------------------------------------------------- a lost dimension is attached again
    await page.evaluate((id) => {
      const store = (window as unknown as Model).__halfcube.model.document;
      store.commit((doc) => ({
        ...doc,
        drawings: doc.drawings!.map((drawing) => ({
          ...drawing,
          sheets: drawing.sheets.map((sheet) => ({
            ...sheet,
            dimensions: sheet.dimensions.map((d) => (d.id === id && d.a.kind === "edge" ? { ...d, a: { ...d.a, edge: "f999:gone" } } : d)),
          })),
        })),
      }));
    }, added.id);
    const lost = page.getByTestId(`sheet-dimension-${added.id}`);
    await expect(lost).toHaveAttribute("data-state", "lost");
    await lost.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("sheet-bar")).toContainText("Die Kante gibt es nicht mehr");
    await shot("z7-lost");
    await page.getByTestId("sheet-bar-reattach").click();
    await page.mouse.click(first.x, first.y);
    await expect(page.getByTestId("drawing-hint")).toContainText("zweite Kante");
    await page.mouse.click(second.x, second.y);
    await expect(lost).toHaveAttribute("data-state", "ok");

    // ---------------------------------------------------------------- the title block, typed in place
    // Title and material follow the part: the field starts with what the sheet shows, and leaving it as it is stores nothing.
    await page.evaluate(() => {
      (window as unknown as Model).__halfcube.model.document.commit((doc) => ({
        ...doc,
        materials: [...(doc.materials ?? []), { id: "x900", name: "Spanplatte", density: 0.65, source: "custom" }],
        components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => ({ ...b, material: "x900" })) })),
      }));
    });
    await finished(page);
    const part = (await page.evaluate(() => (window as unknown as Model).__halfcube.model.document.getSnapshot())).components[0]!.name;
    const text = page.getByTestId("sheet-text");
    for (const [field, shown] of [["title", part], ["material", "Spanplatte"]] as const) {
      await page.getByTestId(`sheet-field-${field}`).focus();
      await page.keyboard.press("Enter");
      await expect(text).toHaveValue(shown);
      await expect(page.getByTestId("sheet-text-automatic")).toHaveCount(0);
      await text.press("Enter");
      await expect(text).toHaveCount(0);
      expect((await sheetOf(page)).title[field]).toBeUndefined();
    }
    await page.getByTestId("sheet-field-title").focus();
    await page.keyboard.press("Enter");
    await expect(text).toBeFocused();
    await text.fill("Platte Küche");
    await expect(page.getByTestId("sheet-text-about")).toContainText("12 von 200 Zeichen");
    await shot("z7-title");
    await text.press("Tab");
    await expect.poll(async () => (await sheetOf(page)).title.title).toBe("Platte Küche");
    await expect(text).toHaveAttribute("aria-label", "Material");
    await text.press("Escape");
    await expect(text).toHaveCount(0);
    // An own text can be given up again; only then is that offered.
    await page.getByTestId("sheet-field-title").focus();
    await page.keyboard.press("Enter");
    await expect(text).toHaveValue("Platte Küche");
    await page.getByTestId("sheet-text-automatic").click();
    await expect.poll(async () => (await sheetOf(page)).title.title).toBeUndefined();

    // ---------------------------------------------------------------- the eye of a view
    const before = (await sheetOf(page)).dimensions.length;
    await page.getByTestId(`drawing-view-eye-${front.id}`).click();
    await expect(page.getByTestId(`sheet-view-${front.id}`)).toHaveCount(0);
    expect((await sheetOf(page)).dimensions.length).toBe(before);
    await shot("z7-view-off");
    await page.getByTestId(`drawing-view-eye-${front.id}`).click();
    await expect(page.getByTestId(`sheet-view-${front.id}`)).toBeAttached();

    // ---------------------------------------------------------------- a view is removed with its dimensions, from the bar and from its row
    const whole = await sheetOf(page);
    const frontRow = page.getByRole("treeitem").filter({ has: page.getByTestId(`drawing-view-eye-${front.id}`) });
    for (const way of ["bar", "menu"] as const) {
      if (way === "bar") {
        await frontRow.click();
        await page.getByTestId("sheet-bar-delete").click();
      } else {
        await frontRow.click({ button: "right" });
        await page.getByTestId("drawing-view-menu-delete").click();
      }
      await expect.poll(async () => (await sheetOf(page)).views.some((v) => v.id === front.id)).toBe(false);
      expect((await sheetOf(page)).dimensions.some((d) => d.view === front.id)).toBe(false);
      await expect(page.getByTestId("status-message")).toContainText("„Vorderansicht“ gelöscht.");
      await undo(page);
      await expect.poll(async () => (await sheetOf(page)).views).toEqual(whole.views);
      expect((await sheetOf(page)).dimensions).toEqual(whole.dimensions);
    }

    // ---------------------------------------------------------------- a view is moved along its line only
    const box = (await page.getByTestId(`sheet-view-${top.id}`).boundingBox())!;
    await page.mouse.move(box.x + 6, box.y + 6);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, box.y + 20, { steps: 5 });
    await page.mouse.up();
    await expect(status).toContainText("Draufsicht");
    await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === top.id)!.place).toBeDefined();
    const after = (await page.getByTestId(`sheet-view-${top.id}`).boundingBox())!;
    expect(Math.abs(after.x - box.x)).toBeLessThan(1.5);
    expect(after.y - box.y).toBeGreaterThan(8);
    await expect(page.getByTestId("sheet-bar-hidden")).toBeVisible();
    // The bar stands clear of the name of the view.
    const name = (await page.getByTestId("drawing-stage").locator("text", { hasText: "Draufsicht" }).first().boundingBox())!;
    const bar = (await page.getByTestId("sheet-bar").boundingBox())!;
    expect(bar.y + bar.height).toBeLessThanOrEqual(name.y);
    await shot("z7-view");
    await undo(page);
    await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === top.id)!.place).toBeUndefined();

    // ---------------------------------------------------------------- the signs and another view
    await page.getByTestId("tool-drawingSight").click();
    const seen = (await edgesOf(page, top.id)).filter((e) => e.height < 2 && e.width > 40).sort((a, b) => a.y - b.y)[0]!;
    await page.mouse.click(seen.x, seen.y);
    await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === top.id)!.sight.length).toBe(1);
    await page.keyboard.press("Escape");
    await page.getByTestId("tool-drawingGrain").click();
    await expect.poll(async () => (await sheetOf(page)).views.find((v) => v.id === top.id)!.grain).toBe("horizontal");
    await page.getByTestId("tool-drawingViews").click();
    await page.getByTestId("drawing-views-pictorial").click();
    await expect.poll(async () => (await sheetOf(page)).views.filter((v) => v.kind === "pictorial" && !v.off).length).toBe(1);
    await finished(page);
    await shot("z7-signs");

    // A pictorial view takes no dimension: the tool offers none of its edges and says why.
    const pictorial = (await sheetOf(page)).views.find((v) => v.kind === "pictorial")!;
    await page.getByTestId("tool-drawingDimension").click();
    await expect(page.getByTestId("sheet-edge").first()).toBeAttached();
    expect(await edgesOf(page, pictorial.id)).toEqual([]);
    await page.getByTestId("sheet-view-blocked").click();
    await expect(page.getByTestId("status-message")).toContainText("Im Schrägbild gibt es keine Maße");
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);

    // A sheet that cannot be drawn stays in its own place: the program goes on, and nothing of the sheet goes into the log.
    const logged: string[] = [];
    page.on("console", (message) => {
      logged.push(message.text());
    });
    await page.evaluate(() => {
      const scene = (window as unknown as { __halfcube: { model: { drawings: { getState(): { scene: object } } } } }).__halfcube.model.drawings.getState().scene;
      Object.defineProperty(scene, "width", { configurable: true, get: () => { throw new TypeError("written on the sheet"); } });
    });
    await page.getByTestId("sheet-nav-pan").click();
    const stage = page.getByTestId("drawing-stage");
    await expect(stage).toHaveAttribute("data-phase", "failed");
    await expect(page.getByTestId("drawing-failure")).toContainText("Das Blatt konnte nicht aufgebaut werden");
    await expect(page.getByTestId("tool-drawingDimension")).toBeVisible();
    await shot("z7-crash");
    expect(logged.some((line) => line.startsWith("HC-DRAWING-INTERNAL"))).toBe(true);
    expect(logged.join("\n")).not.toContain("written on the sheet");
    // "Erneut versuchen" calculates anew and draws it again; the way back leads to the design.
    await page.getByTestId("drawing-crash-retry").click();
    await finished(page);
    await page.evaluate(() => {
      const scene = (window as unknown as { __halfcube: { model: { drawings: { getState(): { scene: object } } } } }).__halfcube.model.drawings.getState().scene;
      Object.defineProperty(scene, "width", { configurable: true, get: () => { throw new TypeError("written on the sheet"); } });
    });
    await page.getByTestId("sheet-nav-pan").click();
    await page.getByTestId("drawing-crash-back").click();
    await expect(page.getByTestId("drawing-stage")).toHaveCount(0);
  });
}
