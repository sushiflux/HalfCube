// Scenes and steps of the specs of the material features (physical material, appearance, bill of materials, export). Every number a test expects follows from the sizes
// here: "Block" is 40 x 25 x 10 mm = 10 cm³, "Cube" is 20 x 20 x 20 mm = 8 cm³, so a density in g/cm³ times these is the mass in g.
import type { Page } from "@playwright/test";
import type { Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AppearanceLook } from "../../../app/src/materials/appearance.ts";
import { expect } from "./fixtures.ts";
import { boxOn, documentWith } from "./inspect.ts";
import type { V3 } from "./section.ts";

export const BLOCK_CM3 = 10;
export const CUBE_CM3 = 8;

/** Where the tops of the two bodies are (a point on the top face, for clicking and for reading a colour). */
export const BLOCK_TOP: V3 = [-30, 0, 10];
export const CUBE_TOP: V3 = [30, 0, 20];

/** "Block" (b1) and "Cube" (b2) side by side on the ground; `cubeName` lets a test give the second body another name. */
export const twoBodies = (cubeName = "Cube", settings: Record<string, unknown> = {}): HalfCubeDocument =>
  documentWith(
    [boxOn("f1", "Block", [-30, 0], [40, 25, 10], { body: "b1" }), boxOn("f2", "Cube step", [30, 0], [20, 20, 20], { body: "b2" })],
    [
      { id: "b1", name: "Block", createdBy: "f1" },
      { id: "b2", name: cubeName, createdBy: "f2" },
    ],
    settings,
  );

/** Five cubes of 24 mm in a row (x = -96 to 96, 48 mm apart), named in German for the review pictures. */
export const FIVE = [
  { id: "b1", name: "Messing", library: "brass" },
  { id: "b2", name: "Kupfer", library: "copper" },
  { id: "b3", name: "Aluminium", library: "aluminium" },
  { id: "b4", name: "Schwarz", library: "rubberblack" },
  { id: "b5", name: "Weiß", library: "plasticwhite" },
] as const;
export const fiveBodies = (): HalfCubeDocument =>
  documentWith(
    FIVE.map((b, i) => boxOn(`f${i + 1}`, `${b.name} step`, [(i - 2) * 48, 0], [24, 24, 24], { body: b.id })),
    FIVE.map((b, i) => ({ id: b.id, name: b.name, createdBy: `f${i + 1}` })),
  );

// ---- reading the program --------------------------------------------------------------------------------------------------------------------

interface Hooks {
  __halfcube: {
    viewport: {
      getBodyLook(id: string): { body: AppearanceLook | null; faces: ReadonlyMap<number, AppearanceLook> } | null;
      setSelection(refs: unknown[]): void;
      setHover(ref: unknown): void;
      getSelection(): { kind: string; bodyId?: string }[];
    };
    model: {
      document: { getSnapshot(): HalfCubeDocument; changeCount: number; isDirty: boolean; undo(): boolean; redo(): boolean };
      getModelView(): { revision: number; pending: boolean; bodies: { id: string; preview: boolean; volume: number }[] };
      commands: { run(name: string, params: unknown): Promise<{ ok: boolean; result?: unknown; error?: { code: string; message: string } }> };
    };
  };
}

export const documentOf = (page: Page): Promise<HalfCubeDocument> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
export const allBodies = async (page: Page): Promise<Body[]> => (await documentOf(page)).components.flatMap((c) => c.bodies);
export const bodyOf = async (page: Page, id: string): Promise<Body> => (await allBodies(page)).find((b) => b.id === id)!;
/** The number of edits the document took: one undo step is one more. */
export const changeCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.changeCount);
/**
 * The number of undo steps the document holds. The store keeps them in a list of its own (not part of its public face); the test reads its length to say
 * "exactly one undo step", which changeCount cannot (it counts every change of the snapshot, a join of a step into an earlier one included).
 */
export const undoDepth = (page: Page): Promise<number> => page.evaluate(() => ((window as unknown as { __halfcube: { model: { document: { undoStack: unknown[] } } } }).__halfcube.model.document.undoStack).length);
/** The revision of the model's last answer: it only goes up when the engine computed the model again. */
export const revision = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.getModelView().revision);
/** What the 3D view draws the body with (null: the theme's colour): its own look and the looks of single faces by their index. */
export interface ViewLook {
  body: AppearanceLook | null;
  faces: [number, AppearanceLook][];
}
export const lookOf = (page: Page, id: string): Promise<ViewLook | null> =>
  page.evaluate((i) => {
    const look = (window as unknown as Hooks).__halfcube.viewport.getBodyLook(i);
    return look === null ? null : { body: look.body, faces: Array.from(look.faces.entries()) };
  }, id);
/** The colour of the body's own look as the view has it ("#rrggbb"), or null. */
export const colourOfLook = async (page: Page, id: string): Promise<string | null> => (await lookOf(page, id))?.body?.color ?? null;
export const undoByKey = (page: Page) => page.keyboard.press("Control+z");
export const redoByKey = (page: Page) => page.keyboard.press("Control+y");

export async function run(page: Page, name: string, params: unknown): Promise<unknown> {
  const answer = await page.evaluate(([n, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(n, p), [name, params] as const);
  expect(answer.ok, `${name} ${JSON.stringify(params)} -> ${JSON.stringify(answer)}`).toBe(true);
  return answer.result;
}

export async function setSelection(page: Page, refs: unknown[]): Promise<void> {
  await page.evaluate((r) => (window as unknown as Hooks).__halfcube.viewport.setSelection(r), refs);
}
export async function setHover(page: Page, ref: unknown): Promise<void> {
  await page.evaluate((r) => (window as unknown as Hooks).__halfcube.viewport.setHover(r), ref);
}

// ---- steps of a user ------------------------------------------------------------------------------------------------------------------------

/** The row of a body in the browser tree. */
export const bodyRow = (page: Page, id: string) => page.getByTestId(`tree-row-body:${id}`);

/** A click on the body's row in the browser tree: the body is the selection the dialogs work on. */
export async function selectBody(page: Page, id: string): Promise<void> {
  await bodyRow(page, id).click();
  await expect(bodyRow(page, id)).toHaveAttribute("aria-selected", "true");
}

/** A tool of the group "Modify" of the body tab (the tools without a button of their own are entries of its menu). */
export async function openTool(page: Page, id: "material" | "appearance" | "materials" | "bom"): Promise<void> {
  await page.getByTestId("toolgroup-modify-menu").click();
  await page.getByTestId(`toolmenu-${id}`).click();
}

/** The dialog "Physisches Material" for what is selected: opened, a library entry chosen and confirmed. */
export async function assignMaterial(page: Page, libraryKey: string): Promise<void> {
  await openTool(page, "material");
  await expect(page.getByTestId("material-dialog")).toBeVisible();
  await page.getByTestId("material-select").click();
  await page.getByTestId(`material-option-lib:${libraryKey}`).click();
  await page.getByTestId("material-ok").click();
  await expect(page.getByTestId("material-dialog")).toHaveCount(0);
}

/** The dialog "Erscheinungsbild" for what is selected: opened, a library entry chosen and confirmed. */
export async function assignAppearance(page: Page, libraryKey: string): Promise<void> {
  await openTool(page, "appearance");
  await expect(page.getByTestId("appearance-dialog")).toBeVisible();
  await page.getByTestId(`appearance-row-lib:${libraryKey}`).click();
  await page.getByTestId("appearance-ok").click();
  await expect(page.getByTestId("appearance-dialog")).toHaveCount(0);
}

/** Another theme and mode through the settings dialog (the way a user changes it), the dialog closed again. */
export async function chooseTheme(page: Page, theme: string, mode: "light" | "dark"): Promise<void> {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
  await page.getByTestId(`theme-${theme}`).click();
  await page.getByTestId(`mode-${mode}`).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
}
