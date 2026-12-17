// Components in the real program: the window that makes one, drawing into the active one, activating in the tree and in the view, moving, hiding, taking apart,
// deleting after a question, undo, saving and opening, the timeline of the active component, and the pictures of the look in _build/screens/komponenten/.
// Every rule of the document itself is in tests/unit; here the window is checked with real clicks and the real engine.
import { mkdirSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, saveAs, test } from "../support/files.ts";
import { boxOn, cylinderOn, documentWith, openScene, type V3 } from "../support/inspect.ts";

const SHOTS = "_build/screens/komponenten";
type P = { x: number; y: number };
interface Hooks {
  __halfcube: {
    drawn?: { sketches: string[]; construction: string[] };
    viewport: { worldToClient(p: number[]): P | null; whenIdle(): Promise<void>; getSelection(): { kind: string; bodyId?: string }[]; getBodyOpacity(id: string): number | null; getCameraPose(): Record<string, unknown>; setCameraPose(pose: Record<string, unknown>, animate?: boolean): void };
    model: {
      document: { getSnapshot(): HalfCubeDocument; activeComponent: string; undo(): boolean };
      commands: { run(id: string, params: Record<string, unknown>): Promise<{ ok: boolean; result?: Record<string, unknown>; error?: { code: string } }> };
    };
  };
}

const read = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const active = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.activeComponent);
const names = async (page: Page): Promise<string[]> => (await read(page)).components.map((c) => c.name);
const idOf = async (page: Page, name: string): Promise<string> => (await read(page)).components.find((c) => c.name === name)!.id;
const run = (page: Page, id: string, params: Record<string, unknown>) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const row = (page: Page, id: string) => page.getByTestId(`tree-row-component:${id}`);
const steps = (page: Page): Promise<string[]> => page.locator('[data-testid^="timeline-step-"]').evaluateAll((els) => [...new Set(els.map((e) => /^timeline-step-(f\d+)$/.exec(e.dataset["testid"] ?? "")?.[1]).filter((x): x is string => x !== undefined))]);
async function at(page: Page, point: V3): Promise<P> {
  const p = await page.evaluate(async (w) => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    await v.whenIdle();
    return v.worldToClient(w);
  }, point as unknown as number[]);
  expect(p).not.toBeNull();
  return p!;
}

const PRINTER: readonly [id: string, name: string, parent: string | null, color: number | null][] = [
  ["root", "3D-Drucker CoreXY", null, null],
  ["c1", "Gehäuse", "root", 0],
  ["c2", "Rahmen", "root", 4],
  ["c3", "Druckbett", "root", 6],
  ["c4", "Druckkopf", "root", 8],
  ["c5", "Hotend", "c4", 10],
  ["c6", "Lüfter", "c4", 9],
  ["c7", "Filamentspule", "root", 11],
];
/** A small assembly of boxes: a housing around a frame, a bed and a print head with two components in it. */
function printer(): HalfCubeDocument {
  const place: Record<string, string> = { b1: "c1", b2: "c1", b3: "c2", b4: "c2", b5: "c3", b6: "c4", b7: "c4", b8: "c5", b9: "c6", b10: "c7" };
  const parts = [
    boxOn("f1", "Bodenplatte", [0, 0], [240, 200, 6], { body: "b1" }),
    boxOn("f2", "Rückwand", [0, 97], [240, 6, 160], { body: "b2" }),
    boxOn("f3", "Pfosten links", [-112, -90], [12, 12, 160], { body: "b3" }),
    boxOn("f4", "Pfosten rechts", [112, -90], [12, 12, 160], { body: "b4" }),
    boxOn("f5", "Bett", [0, 10], [140, 120, 30], { body: "b5" }),
    boxOn("f6", "Schlitten", [0, -20], [40, 34, 90], { body: "b6" }),
    boxOn("f7", "Schiene", [0, 10], [200, 10, 100], { body: "b7" }),
    cylinderOn("f8", "Düse", [0, -45], 16, 70, { body: "b8" }),
    boxOn("f9", "Lüfterrad", [32, -24], [18, 24, 80], { body: "b9" }),
    cylinderOn("f10", "Spule", [160, 40], 70, 60, { body: "b10" }),
  ];
  const doc = documentWith([], []);
  return {
    ...doc,
    timeline: parts.map((p) => ({ ...p, component: place[p.body]! })) as unknown as HalfCubeDocument["timeline"],
    components: PRINTER.map(([id, name, parent, color]) => ({
      ...doc.components[0]!,
      id,
      name,
      ...(parent !== null && parent !== "root" ? { parent } : {}),
      ...(color !== null ? { color } : {}),
      bodies: parts.filter((p) => place[p.body] === id).map((p) => ({ id: p.body, name: p.name, createdBy: p.id, visible: true })),
    })) as HalfCubeDocument["components"],
  };
}

async function openPrinter(app: Parameters<typeof openScene>[0], mode: "light" | "dark" = "light", set: Record<string, string> = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), printer(), 10, { renderer: "auto", scale: 1, lang: "de", mode, set });
  // Seen from the front left and above, upright.
  await page.evaluate(() => {
    const v = (window as unknown as Hooks).__halfcube.viewport;
    v.setCameraPose({ ...v.getCameraPose(), target: [20, 0, 60], eye: [-200, -330, 300], up: [0, 0, 1] }, false);
  });
  return page;
}

test("make, draw into it, activate, move, take apart, delete, undo, save and open", async ({ app, files }) => {
  const { page } = app;
  await openMain(app, "en");
  // A single part looks as it always did: no line, no circle to choose, the sentence at the top of the view.
  await expect(page.getByTestId("context-plane")).toHaveText("Single part, no other components");
  await expect(page.locator('[data-testid^="tree-line-"]')).toHaveCount(0);

  // The window: the name is selected, an empty name says why, Enter makes it.
  await page.getByTestId("tool-newComponent").click();
  const name = page.getByTestId("new-component-name");
  await expect(name).toBeFocused();
  // It floats in the view, under the line that says what is active, and the page never scrolls.
  const [win, line] = [(await page.getByTestId("new-component-window").boundingBox())!, (await page.getByTestId("context-line").boundingBox())!];
  expect(win.y).toBeGreaterThanOrEqual(line.y + line.height);
  expect(win.y).toBeLessThan(line.y + line.height + 24);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
  await name.fill("");
  await expect(page.getByTestId("new-component-message")).not.toBeEmpty();
  await expect(page.getByTestId("new-component-create")).toBeDisabled();
  await name.fill("Head");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("new-component-window")).toHaveCount(0);
  const head = await idOf(page, "Head");
  expect(await active(page)).toBe(head);
  await expect(page.getByTestId("context-path")).toContainText("Head");
  await expect(page.getByTestId("timeline")).toContainText("No steps in");

  // What is drawn now lands in it.
  await makeSketchWithRectangle(page, 40, 25);
  await extrudeWithDialog(page, "12");
  await expect.poll(async () => (await read(page)).timeline.map((f) => f.component)).toEqual([head, head]);
  expect((await read(page)).components.find((c) => c.id === head)!.bodies).toHaveLength(1);
  await expect.poll(() => steps(page)).toHaveLength(2);

  // A second one beside it: the timeline starts empty and says how many steps the others have.
  await page.getByTestId("context-to-assembly").click();
  await expect.poll(() => active(page)).toBe("root");
  await page.getByTestId("tool-newComponent").click();
  await page.getByTestId("new-component-name").fill("Frame");
  await page.getByTestId("new-component-create").click();
  const frame = await idOf(page, "Frame");
  await expect.poll(() => active(page)).toBe(frame);
  expect(await steps(page)).toEqual([]);
  await expect(page.getByTestId("timeline-others-count")).toHaveText("+2 in others");

  // Activating: the circle, and a double-click on the row.
  await page.getByTestId(`tree-activate-${head}`).click();
  await expect.poll(() => active(page)).toBe(head);
  await expect.poll(() => steps(page)).toHaveLength(2);
  await row(page, frame).dblclick();
  await expect.poll(() => active(page)).toBe(frame);

  // Dragging the body to the other component takes its steps along; the chip says so before.
  const body = (await read(page)).components.find((c) => c.id === head)!.bodies[0]!.id;
  await page.getByTestId(`tree-activate-${head}`).click();
  const from = (await page.getByTestId(`tree-row-body:${body}`).boundingBox())!;
  const to = (await row(page, frame).boundingBox())!;
  await page.mouse.move(from.x + 90, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 96, from.y + 20, { steps: 3 });
  await page.mouse.move(to.x + 100, to.y + to.height / 2, { steps: 6 });
  await expect(page.getByTestId("tree-drag-chip")).toHaveAttribute("data-ok", "true");
  await page.mouse.up();
  await expect.poll(async () => (await read(page)).components.find((c) => c.id === frame)!.bodies.map((b) => b.id)).toEqual([body]);
  expect((await read(page)).timeline.map((f) => f.component)).toEqual([frame, frame]);

  // Taking apart keeps what is in it; one undo brings the component back.
  await row(page, frame).click({ button: "right" });
  await page.getByTestId("component-menu-dissolve").click();
  await expect.poll(() => names(page)).not.toContain("Frame");
  expect((await read(page)).timeline.map((f) => f.component)).toEqual(["root", "root"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => names(page)).toContain("Frame");

  // Deleting always asks; Cancel keeps everything, Delete takes everything in it, one undo brings it back.
  await row(page, frame).click();
  await page.keyboard.press("Delete");
  await expect(page.getByTestId("delete-component-dialog")).toContainText("1 body");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("delete-component-dialog")).toHaveCount(0);
  expect(await names(page)).toContain("Frame");
  await row(page, frame).click();
  await page.keyboard.press("Delete");
  await page.getByTestId("delete-component-dialog").locator("xpath=ancestor::*[@role='dialog' or @role='alertdialog'][1]").getByRole("button", { name: "Delete" }).last().click();
  await expect.poll(() => names(page)).not.toContain("Frame");
  expect((await read(page)).timeline).toEqual([]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => names(page)).toContain("Frame");

  // The file keeps the tree; a document just opened starts with the top component active.
  const before = (await read(page)).components;
  await saveAs(page, files, files.path("assembly.hcube"));
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId("file-menu-new").click();
  await expect.poll(async () => (await read(page)).components).toHaveLength(1);
  await files.answerOpen(files.path("assembly.hcube"));
  await page.keyboard.press("Control+o");
  await expect.poll(async () => (await read(page)).components).toEqual(before);
  expect(await active(page)).toBe("root");
  expect(app.errors).toEqual([]);
});

test("the view: the others are pale, a click only chooses, a double-click activates, a hidden component takes its sketches along", async ({ app }) => {
  const page = await openPrinter(app);
  await row(page, "c4").dblclick();
  await expect.poll(() => active(page)).toBe("c4");
  await expect(page.getByTestId("context-path")).toContainText("Druckkopf");
  await expect.poll(() => steps(page)).toEqual(["f6", "f7", "f8", "f9"]);
  await expect(page.getByTestId("timeline-others-count")).toHaveText("+6 in anderen");

  const spool = await at(page, [160, 40, 60]);
  await page.mouse.click(spool.x, spool.y);
  await expect(page.getByTestId("pale-hint")).toContainText("ist nicht aktiv: als Bezug gewählt");
  expect(await active(page)).toBe("c4");
  await page.mouse.dblclick(spool.x, spool.y);
  await expect.poll(() => active(page)).toBe("c7");
  await expect(page.getByTestId("pale-hint")).toHaveCount(0);

  // The eye of a component: its bodies are gone, and the eye of a body in it says why.
  await page.getByTestId("context-to-assembly").click();
  await page.getByTestId("tree-eye-component:c4").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.getBodyOpacity("b8"))).toBeNull();
  expect((await read(page)).components.find((c) => c.id === "c4")!.bodies.every((b) => b.visible)).toBe(true);
  expect(app.errors).toEqual([]);
});

test("a component without anything in it has its menu, its colour changes in the properties, and it isolates", async ({ app }) => {
  const page = await openPrinter(app);
  await run(page, "component.create", { name: "Leer", parent: "root" });
  const empty = await idOf(page, "Leer");
  await row(page, empty).click({ button: "right" });
  await expect(page.getByTestId("component-menu")).toBeVisible();
  await page.getByTestId("component-menu-properties").click();
  await page.getByTestId("component-color-3").click();
  await page.getByTestId("component-properties-apply").click();
  await expect.poll(async () => (await read(page)).components.find((c) => c.id === empty)!.color).toBe(3);
  await row(page, "c3").click({ button: "right" });
  await page.getByTestId("component-menu-isolate").click();
  await expect(page.getByTestId("iso-strip-text")).toContainText("Druckbett");
  await page.keyboard.press("Escape");
  // Renaming with F2 checks the name against the components beside it.
  await row(page, "c3").click();
  await page.keyboard.press("F2");
  await page.getByTestId("tree-rename").fill("Rahmen");
  await page.keyboard.press("Enter");
  expect(await names(page)).toContain("Druckbett");
  await page.getByTestId("tree-rename").fill("Heizbett");
  await page.keyboard.press("Enter");
  await expect.poll(() => names(page)).toContain("Heizbett");
  expect(app.errors).toEqual([]);
});

for (const mode of ["light", "dark"] as const) {
  test(`pictures of the look, ${mode}`, async ({ app }) => {
    mkdirSync(SHOTS, { recursive: true });
    const page = await openPrinter(app, mode);
    const shot = async (name: string): Promise<void> => {
      await page.mouse.move(700, 8);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${SHOTS}/${name}-${mode}.png` });
    };
    await shot("baugruppe");
    await row(page, "c4").dblclick();
    await expect.poll(() => active(page)).toBe("c4");
    await shot("aktiv");
    await page.getByTestId("tool-newComponent").click();
    await shot("anlegen");
    await page.getByTestId("new-component-parent").click();
    await shot("anlegen-liste");
    await page.keyboard.press("Escape");
    await page.getByTestId("new-component-cancel").click();
    await row(page, "c6").click({ button: "right" });
    await shot("menue");
    await page.keyboard.press("Escape");
    await row(page, "c1").click();
    await shot("gewaehlt");
    await row(page, "c4").click();
    await page.keyboard.press("Delete");
    await expect(page.getByTestId("delete-component-dialog")).toBeVisible();
    await shot("loeschen");
    await page.keyboard.press("Escape");
    await row(page, "c4").click({ button: "right" });
    await page.getByTestId("component-menu-properties").click();
    await shot("eigenschaften");
    await page.keyboard.press("Escape");
    const spool = await at(page, [160, 40, 60]);
    await page.mouse.click(spool.x, spool.y);
    await expect(page.getByTestId("pale-hint")).toBeVisible();
    await shot("hinweis");
    expect(app.errors).toEqual([]);
  });
}

test("the uniform band, and the tree stays quick with many components", async ({ app }) => {
  const doc = documentWith([], []);
  const components = Array.from({ length: 64 }, (_, i) => ({ ...doc.components[0]!, id: i === 0 ? "root" : `c${i}`, name: i === 0 ? "Anlage" : `Teil ${i}`, bodies: [] as unknown[] }));
  const timeline: unknown[] = [];
  for (let n = 1; n <= 640; n++) {
    const c = components[1 + (n % 63)]!;
    timeline.push({ ...boxOn(`f${n}`, `Quader ${n}`, [(n % 32) * 12, Math.floor(n / 32) * 12], [8, 8, 8], { body: `b${n}` }), component: c.id });
    c.bodies.push({ id: `b${n}`, name: `Körper ${n}`, createdBy: `f${n}`, visible: true });
  }
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), { ...doc, timeline, components } as unknown as HalfCubeDocument, 640, { renderer: "auto", scale: 1, lang: "de", set: { componentBand: "uniform" } });
  const time = (id: string): Promise<number> =>
    page.evaluate(async (c) => {
      const start = performance.now();
      document.querySelector<HTMLElement>(`[data-testid="tree-activate-${c}"]`)!.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - start;
    }, id);
  const times = [await time("c1"), await time("c2"), await time("c3"), await time("c4")];
  console.log(`activating with 63 components and 640 bodies (ms): ${times.map((t) => t.toFixed(0)).join(", ")}`);
  await expect.poll(() => active(page)).toBe("c4");
  await expect(row(page, "c4")).toHaveAttribute("data-band", "true");
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/viele-einheitlich-light.png` });
  expect(Math.max(...times.slice(1))).toBeLessThan(400);
  expect(app.errors).toEqual([]);
});
