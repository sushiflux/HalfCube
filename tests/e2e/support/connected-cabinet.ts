// The bedside cabinet (manual-device.ts) in the window with its door and its drawer connected to the carcass, made with the tool "Verbinden" as a user does.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { expect } from "./fixtures.ts";
import type { V3 } from "./inspect.ts";
import { NIGHTSTAND_DOOR_AWAY } from "./manual-device.ts";
import { openTool } from "./tools.ts";

interface Hooks {
  __halfcube: {
    documentView: { whenIdle(): Promise<void>; inDocument: { worldToClient(p: number[]): { x: number; y: number } | null } };
    model: { document: { getSnapshot(): HalfCubeDocument } };
  };
}

export const snapshot = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
export const jointNamed = async (page: Page, kind: Joint["kind"]) => (await snapshot(page)).joints!.find((j) => j.kind === kind)!;
/** Where a point of the document is in the window. */
export const client = (page: Page, p: V3) =>
  page.evaluate(async (w) => {
    const v = (window as unknown as Hooks).__halfcube.documentView;
    await v.whenIdle();
    return v.inDocument.worldToClient(w)!;
  }, [...p]);
export async function clickAt(page: Page, p: V3): Promise<void> {
  const c = await client(page, p);
  await page.mouse.move(c.x, c.y, { steps: 2 });
  await page.mouse.click(c.x, c.y);
}

/** On the door where it lies beside the cabinet: the middle of its right back edge, the hinge side. On the cabinet: the front edge of the right side at the lower opening. */
const DOOR_HINGE: V3 = [206 + NIGHTSTAND_DOOR_AWAY.x, -190 + NIGHTSTAND_DOOR_AWAY.y, 238 + NIGHTSTAND_DOOR_AWAY.z];
const CABINET_HINGE: V3 = [207, -190, 239];
/** On the front of the drawer beside its handle, and on the front edge of the right side of the cabinet. */
const DRAWER_FRONT: V3 = [-130, -208, 530];
const CABINET_FRONT: V3 = [216, -190, 300];

/**
 * The door on its hinge (Drehen, or with `doorKind` another kind that turns about it) and the drawer in its opening (Schieben, as built); the folder of the
 * connections is open then. The ids of both.
 */
export async function connectCabinet(page: Page, doorKind: "revolute" | "cylindrical" = "revolute"): Promise<{ door: string; drawer: string }> {
  await openTool(page, "assembly", "joint");
  // The kinds beyond the two of the row are in its menu.
  if (doorKind !== "revolute") await page.getByTestId("joint-kind-more").click();
  await page.getByTestId(`joint-kind-${doorKind}`).click();
  await clickAt(page, DOOR_HINGE);
  await clickAt(page, CABINET_HINGE);
  await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("joint-create").click();
  await expect(page.getByTestId("joint-window")).toHaveCount(0);
  await openTool(page, "assembly", "joint");
  await page.getByTestId("joint-kind-slider").click();
  await clickAt(page, DRAWER_FRONT);
  await clickAt(page, CABINET_FRONT);
  await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("joint-as-built").click();
  await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
  await page.getByTestId("joint-create").click();
  await expect(page.getByTestId("joint-window")).toHaveCount(0);
  const door = (await jointNamed(page, doorKind)).id;
  const drawer = (await jointNamed(page, "slider")).id;
  await page.getByTestId("tree-row-folder:joints").getByRole("button").first().click();
  return { door, drawer };
}
