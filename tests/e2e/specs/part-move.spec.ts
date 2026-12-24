// Choosing and moving parts in the 3D view of the real program: a click chooses the whole part with its arrows and its row in the browser tree, a drag moves it as one
// undo step, the value can be typed over, a held part has no arrows, several parts move together, parts that are built together are asked about first, the keys do the
// same, a pasted part sits where the pointer is and is marked there, and one place can be isolated and opened.
import type { Page } from "@playwright/test";
import { join } from "node:path";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, test } from "../support/files.ts";
import { boxOn, documentWith, look, type OpenInspect, type V3 } from "../support/inspect.ts";
import { openFromMenu } from "../support/block4.ts";
import { openParts } from "../support/parts.ts";

const SHOTS = process.env.HALFCUBE_PART_SHOTS;
type XY = { x: number; y: number };
interface Handles { start: number[]; offset: number[]; bounds: { min: number[]; max: number[] } }
interface Hooks {
  __halfcube: {
    viewport: { whenIdle(): Promise<void>; worldToClient(p: number[]): XY | null; bodyIds(): string[]; getSelection(): { kind: string; bodyId?: string; componentId?: string }[]; paneViewport(slot: number): { moveHandles: { data: Handles | null; look(): { ringsOpen: boolean } } } };
    documentView: { whenIdle(): Promise<void>; inDocument: { worldToClient(p: number[]): XY | null } };
    model: { document: { getSnapshot(): HalfCubeDocument; undo(): boolean; activeComponent: string; activePlace: string }; commands: { run(id: string, params: object): Promise<{ ok: boolean }> } };
  };
}
const FRONT: V3 = [0.4, -0.75, 0.6];
/** On top of the bracket at the second place, of the third one, and of the plate. */
const SECOND: V3 = [0, 0, 10], THIRD: V3 = [50, 0, 10], PLATE: V3 = [40, 80, 6];

async function open(app: AppUnderTest, o: OpenInspect = {}, doc?: HalfCubeDocument): Promise<Page> {
  const page = await openParts(app, o, doc);
  await look(page, [0, 30, 5], FRONT, 330);
  return page;
}
/** The Move tool of the toolbar (its key in the key map goes the same way): with parts chosen it opens the value to move them by. */
const active = (page: Page) =>
  page.evaluate(() => {
    const d = (window as unknown as Hooks).__halfcube.model.document;
    return { component: d.activeComponent, place: d.activePlace };
  });
const moveTool = async (page: Page) => {
  await openFromMenu(page, "modify", "move");
  await expect(page.getByTestId("part-move-field").getByRole("textbox")).toBeFocused();
};
const doc = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const placeOf = async (page: Page, id: string) => (await doc(page)).occurrences!.find((o) => o.id === id)!.place!;
const undo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const run = (page: Page, id: string, params: object) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const row = (page: Page, id: string) => page.getByTestId(`tree-row-${id}`);
const client = (page: Page, p: readonly number[]) =>
  page.evaluate(async (w) => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    await v.whenIdle();
    return v.worldToClient(w)!;
  }, [...p]);
const handles = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.paneViewport(0).moveHandles.data);
const shown = (page: Page) => expect(page.getByTestId("part-handles"));
const field = (page: Page) => page.getByTestId("part-move-field").getByRole("textbox");
async function click(page: Page, p: V3, o: Parameters<Page["mouse"]["click"]>[2] = {}): Promise<void> {
  const c = await client(page, p);
  await page.mouse.move(c.x, c.y);
  await page.mouse.click(c.x, c.y, o);
}
/** A double-click on a point given in document coordinates; with a part open the view is drawn around its place. */
async function openAt(page: Page, p: V3): Promise<void> {
  const c = await page.evaluate(async (w) => {
    const v = (window as unknown as Hooks).__halfcube.documentView;
    await v.whenIdle();
    return v.inDocument.worldToClient(w)!;
  }, [...p]);
  await page.mouse.move(c.x, c.y);
  await page.mouse.dblclick(c.x, c.y);
}
/** Grabs the arrow of an axis and pulls it along by some pixels; the button stays down with `hold`. */
async function pull(page: Page, axis: 0 | 1 | 2, px: number, hold = false): Promise<void> {
  const d = (await handles(page))!;
  const at = d.start.map((v, i) => v + d.offset[i]!);
  const a = await client(page, at);
  const b = await client(page, at.map((v, i) => (i === axis ? v + 1 : v)));
  const n = Math.hypot(b.x - a.x, b.y - a.y);
  const on = (by: number): XY => ({ x: a.x + ((b.x - a.x) / n) * by, y: a.y + ((b.y - a.y) / n) * by });
  await page.mouse.move(on(60).x, on(60).y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(on(60 + px).x, on(60 + px).y, { steps: 8 });
  if (!hold) await page.mouse.up();
}

test("a click chooses the part with its arrows and its row, a pull moves it as one step, and the value can be typed over", async ({ app }) => {
  const page = await open(app);
  await shown(page).toHaveAttribute("data-shown", "false");
  await click(page, SECOND);
  await shown(page).toHaveAttribute("data-shown", "true");
  await expect(row(page, "places:h1")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("tree-chosen-number")).toHaveText("Nr. 2");
  expect((await handles(page))!.start).toEqual([0, 0, 5]);
  await expect(page.getByTestId("part-move-field")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.paneViewport(0).moveHandles.look().ringsOpen)).toBe(false);

  await pull(page, 0, 70, true);
  await expect(field(page)).toBeVisible();
  expect((await placeOf(page, "i2")).move.x, "the document waits for the button").toBe(0);
  await page.mouse.up();
  await expect.poll(async () => (await placeOf(page, "i2")).move.x).toBeGreaterThan(5);
  const moved = (await placeOf(page, "i2")).move;
  expect([moved.y, moved.z]).toEqual([0, 0]);
  await field(page).click();
  await field(page).fill("25,5");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await placeOf(page, "i2")).move.x).toBe(25.5);
  await undo(page);
  expect((await placeOf(page, "i2")).move.x, "pulling and typing is one step").toBe(0);
  await expect(page.getByTestId("part-move-field")).toHaveCount(0);
  await shown(page).toHaveAttribute("data-shown", "true");
});

test("Esc and the right button leave a pull and an entry as it was; a click beside lets the part go", async ({ app }) => {
  const page = await open(app);
  await click(page, SECOND);
  await shown(page).toHaveAttribute("data-shown", "true");
  await pull(page, 2, 60, true);
  await expect(field(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.getByTestId("part-move-field")).toHaveCount(0);
  await moveTool(page);
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("30");
  await page.mouse.click(700, 150, { button: "right" });
  await expect(page.getByTestId("part-move-field")).toHaveCount(0);
  expect((await placeOf(page, "i2")).move).toEqual({ x: 0, y: 0, z: 0 });
  await click(page, [0, -90, 0]);
  await shown(page).toHaveAttribute("data-shown", "false");
  await expect(row(page, "places:h1")).toHaveAttribute("aria-selected", "false");
});

test("a held part has no arrows; several chosen parts move together, the held one stays", async ({ app }) => {
  const page = await open(app);
  await run(page, "occurrence.setFixed", { occurrence: "i3", fixed: true });
  await click(page, THIRD);
  await expect(page.getByTestId("tree-chosen-number")).toHaveText("Nr. 3");
  await shown(page).toHaveAttribute("data-shown", "false");
  await row(page, "places:h1").click();
  await shown(page).toHaveAttribute("data-shown", "true");
  await moveTool(page);
  await page.keyboard.type("-12");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await placeOf(page, "i1")).move.x).toBe(-62);
  expect((await placeOf(page, "i2")).move.x).toBe(-12);
  expect((await placeOf(page, "i3")).move.x).toBe(50);
  await undo(page);
  expect((await placeOf(page, "i1")).move.x).toBe(-50);
  expect((await placeOf(page, "i2")).move.x).toBe(0);
});

test("the keys move and turn: Tab goes through the three directions and the turns", async ({ app }) => {
  const page = await open(app);
  await row(page, "places:h1").dblclick();
  await row(page, "component:h1@i2").click({ button: "right" });
  await page.getByTestId("component-menu-movePart").click();
  await expect(field(page)).toBeFocused();
  await page.keyboard.type("5");
  await page.keyboard.press("Tab");
  await page.keyboard.type("7");
  await page.keyboard.press("Shift+Tab");
  await expect(field(page)).toHaveValue("5");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await placeOf(page, "i2")).move).toEqual({ x: 5, y: 7, z: 0 });
  await moveTool(page);
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  await page.keyboard.type("90");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await placeOf(page, "i2")).turn.z).toBeCloseTo(Math.SQRT1_2, 6);
  expect((await placeOf(page, "i2")).move.x).toBeCloseTo(5, 6);
});

test("what is built together is asked about at the first pull and moves together then", async ({ app }) => {
  const page = await open(app);
  await click(page, PLATE);
  await shown(page).toHaveAttribute("data-shown", "true");
  await pull(page, 1, 50);
  await expect(page.getByTestId("move-together-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("move-together-dialog")).toHaveCount(0);
  expect((await doc(page)).occurrences).toHaveLength(3);
  await pull(page, 1, 50);
  await page.getByRole("button", { name: "Zusammen bewegen", exact: true }).click();
  await expect.poll(async () => (await doc(page)).occurrences!.length).toBe(4);
  // The part they are now is the chosen one, once the view has its bodies.
  await expect(page.getByTestId("status-bar")).toContainText("Teil · Hakenleiste und Stift");
  await shown(page).toHaveAttribute("data-shown", "true");
  const own = (await doc(page)).occurrences!.find((o) => o.component !== "h1")!.id;
  // The question fades out; its veil takes the pointer until it is gone.
  await expect(page.locator("[data-modal-backdrop]")).toHaveCount(0);
  await pull(page, 1, 50);
  await expect.poll(async () => (await doc(page)).occurrences!.find((o) => o.id === own)?.place?.move.y ?? 0).toBeGreaterThan(3);
});

test("a copied part is put where the pointer is, marked there, and chosen", async ({ app }) => {
  const page = await open(app);
  await click(page, SECOND);
  await page.keyboard.press("Control+c");
  const at = await client(page, PLATE);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.press("Control+v");
  await expect(page.getByTestId("clipboard-notice")).toHaveText("Halter:4 · Änderungen gelten für alle 4");
  await expect(page.getByTestId("tree-chosen-number")).toHaveText("Nr. 4");
  const now = (await doc(page)).occurrences!.at(-1)!.place!;
  expect(now.move.z).toBeCloseTo(6, 3);
  expect(now.move.x).toBeCloseTo(40, 0);
  await shown(page).toHaveAttribute("data-shown", "true");
  expect((await handles(page))!.start[2]).toBeCloseTo(11, 3);
});

test("the menu of the view is about the place, one place can be isolated, and a double-click opens it", async ({ app }) => {
  const page = await open(app);
  await click(page, SECOND, { button: "right" });
  await page.getByTestId("component-menu-isolate").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.bodyIds())).toEqual(["b1@i2"]);
  await run(page, "view.endIsolation", {});
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.bodyIds().length)).toBe(4);
  await click(page, THIRD, { clickCount: 2 });
  await expect(page.getByTestId("context-also")).toHaveText("Änderungen gelten auch für 2 weitere");
  // Its tooltip names them, and the keyboard reaches it.
  await expect(page.locator(".hc-tip").filter({ has: page.getByTestId("context-also") })).toHaveAttribute("data-tip", "Die anderen Stellen: Halter:1, Halter:2");
  await page.getByTestId("context-also").focus();
  await expect(page.getByTestId("context-also")).toBeFocused();
  expect(await active(page)).toEqual({ component: "h1", place: "i3" });
  // Empty space opens nothing.
  await page.mouse.dblclick(1100, 140);
  expect(await active(page)).toEqual({ component: "h1", place: "i3" });
  // The same part at another place, pale while this one is open, opens there.
  await openAt(page, SECOND);
  await expect.poll(() => active(page)).toEqual({ component: "h1", place: "i2" });
  // Another part opens as itself, at its place.
  await openAt(page, PLATE);
  await expect.poll(() => active(page)).toEqual({ component: "h2", place: "" });
  await expect(page.getByTestId("context-also")).toHaveCount(0);
});

test("in a single part without components a click takes the face as before", async ({ app }) => {
  const single = documentWith([boxOn("f1", "Winkel", [0, 0], [30, 20, 10], { body: "b1" })], [{ id: "b1", name: "Winkel", createdBy: "f1" }]);
  const page = await open(app, {}, single);
  await click(page, [0, 0, 10]);
  expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getSelection().map((r) => r.kind))).toEqual(["face"]);
  await expect(page.getByTestId("part-handles")).toHaveCount(0);
});

test("the arrows, the value and the marking, light and dark and at 960 pixels", async ({ app }) => {
  const looks: [string, OpenInspect][] = [
    ["de-light", { size: { width: 1280, height: 800 } }],
    ["de-dark", { mode: "dark", size: { width: 1280, height: 800 } }],
    ["ru-960", { lang: "ru", size: { width: 960, height: 640 } }],
  ];
  for (const [name, o] of looks) {
    const page = await open(app, o);
    const shot = async (what: string) => {
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}-${what}.png`) });
    };
    await click(page, SECOND);
    await shown(page).toHaveAttribute("data-shown", "true");
    await shot("chosen");
    await pull(page, 1, -60, true);
    await expect(field(page)).toBeVisible();
    await shot("pulling");
    await page.mouse.up();
    await expect.poll(async () => (await placeOf(page, "i2")).move.y).toBeLessThan(-3);
    await shot("moved");
    await moveTool(page);
    await expect(field(page)).toBeFocused();
    await shot("typing");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+c");
    const at = await client(page, PLATE);
    await page.mouse.move(at.x, at.y);
    await page.keyboard.press("Control+v");
    await expect(page.getByTestId("clipboard-notice")).toBeVisible();
    await shot("pasted");
    await click(page, THIRD, { button: "right" });
    await shot("menu");
    await page.keyboard.press("Escape");
    // Opened at one place, the badge names the others in its tooltip.
    await openAt(page, THIRD);
    await expect(page.getByTestId("context-also")).toBeVisible();
    await page.getByTestId("context-also").hover();
    await shot("also-tip");
  }
});
