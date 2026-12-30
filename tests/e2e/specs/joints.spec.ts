// Connections between parts in the real program, on both graphics paths: the tool "Verbinden" with its small window (the kind first, then the point on the part
// that moves and the point it goes to), the one preview after the second point and Tab for the other position, one undo step for the whole connection, "Wie
// gebaut" that leaves the parts where they are, the folder "Verbindungen" in the browser with renaming and deleting, a connection that lost its reference, and
// the connections kept through Save and Open. The parts are a bedside cabinet with a door and a drawer.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withJoints } from "../../../app/src/document/joints.ts";
import type { HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, test } from "../support/files.ts";
import { look, openScene, renderers, type Renderer, type V3 } from "../support/inspect.ts";
import { NIGHTSTAND_BODIES, NIGHTSTAND_DOOR_AWAY, nightstand } from "../support/manual-device.ts";
import { openTool } from "../support/tools.ts";
import { closeWindowWithEsc, openWindowWithoutFocus } from "../support/window-on-top.ts";

const SHOTS = process.env.HALFCUBE_JOINT_SHOTS;
type XY = { x: number; y: number };
interface Hooks {
  __halfcube: {
    documentView: { whenIdle(): Promise<void>; inDocument: { worldToClient(p: number[]): XY | null } };
    model: { document: { getSnapshot(): HalfCubeDocument; undo(): boolean; redo(): boolean } };
  };
}
const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");

/** From the front right, a little from above: the door beside the cabinet and its right side face are in sight. */
const FRONT_RIGHT: V3 = [0.55, -1, 0.45];

async function open(app: AppUnderTest, renderer: Renderer, doc: HalfCubeDocument = nightstand("de")): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), doc, NIGHTSTAND_BODIES, { lang: "de", scale: 1, renderer, size: { width: 1600, height: 1000 } });
  await look(page, [-200, -250, 300], FRONT_RIGHT, 1900);
  return page;
}

const snapshot = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const undo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const placeOf = async (page: Page, id: string) => (await snapshot(page)).occurrences!.find((o) => o.id === id)!.place!;
const client = (page: Page, p: V3) =>
  page.evaluate(async (w) => {
    const v = (window as unknown as Hooks).__halfcube.documentView;
    await v.whenIdle();
    return v.inDocument.worldToClient(w)!;
  }, [...p]);
async function clickAt(page: Page, p: V3): Promise<void> {
  const c = await client(page, p);
  await page.mouse.move(c.x, c.y, { steps: 2 });
  await page.mouse.click(c.x, c.y);
}
async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}
const plus = (a: V3, b: { x: number; y: number; z: number }): V3 => [a[0] + b.x, a[1] + b.y, a[2] + b.z];

/** On the door where it lies beside the cabinet: the middle of its right back edge, the hinge side. */
const DOOR_HINGE: V3 = plus([206, -190, 238], NIGHTSTAND_DOOR_AWAY);
/** On the cabinet: the middle of the front edge of the right side in the lower opening. */
const CABINET_HINGE: V3 = [207, -190, 239];
/** On the front of the drawer, beside its handle, and lower down on it. */
const DRAWER_FRONT: V3 = [-130, -208, 530];
const DRAWER_FRONT_LOW: V3 = [130, -208, 450];
/** On the front edge of the right side of the cabinet. */
const CABINET_FRONT: V3 = [216, -190, 300];

/** The cabinet with a connection of the door whose two points name faces the model does not have. */
function withLostJoint(): HalfCubeDocument {
  const joint: Joint = {
    id: "j900",
    name: "Tür – Korpus",
    in: "root",
    kind: "revolute",
    a: { path: ["k1"], ref: { kind: "bodyFace", face: { body: "b1", face: "gone-a" } } },
    b: { path: ["t1"], ref: { kind: "bodyFace", face: { body: "b8", face: "gone-b" } } },
    moves: "b",
    values: [0],
  };
  return withJoints(nightstand("de"), [joint]);
}

test.describe("connections", () => {
  for (const renderer of renderers) {
    test.describe(label(renderer), () => {
      test("a door on the cabinet: Drehen, the jump after the second point, Tab, one undo step, and the folder", async ({ app }) => {
        test.setTimeout(150_000);
        const page = await open(app, renderer);
        const before = await placeOf(page, "t1");
        await openTool(page, "assembly", "joint");
        const win = page.getByTestId("joint-window");
        await expect(win).toBeVisible();
        await expect(page.getByTestId("joint-kind-rigid")).toHaveAttribute("aria-checked", "true");
        await expect(page.getByTestId("joint-create")).toBeDisabled();
        await page.getByTestId("joint-kind-revolute").click();
        await expect(page.getByTestId("joint-kind-revolute")).toHaveAttribute("aria-checked", "true");
        await expect(page.getByTestId("joint-step-1")).toHaveAttribute("data-now", "");
        await shot(page, `${renderer}-1-window`);

        await clickAt(page, DOOR_HINGE);
        await expect(page.getByTestId("joint-step-1")).toHaveAttribute("data-done", "");
        await expect(page.getByTestId("joint-step-1")).toContainText("Tür · Kante");
        await clickAt(page, CABINET_HINGE);
        await expect(page.getByTestId("joint-step-2")).toHaveAttribute("data-done", "");
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await shot(page, `${renderer}-2-preview`);
        // Only the view shows the jump: the document has not changed yet.
        expect(await placeOf(page, "t1")).toEqual(before);
        await page.mouse.move(5, 300);
        await page.keyboard.press("Tab");
        await expect(page.getByTestId("joint-flip")).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await shot(page, `${renderer}-3-flipped`);
        await page.keyboard.press("Tab");
        await expect(page.getByTestId("joint-flip")).toHaveAttribute("aria-pressed", "false");
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await page.getByTestId("joint-create").click();
        await expect(win).toHaveCount(0);

        const after = await snapshot(page);
        const joint = after.joints![0]!;
        expect(joint).toMatchObject({ name: "Tür – Korpus", in: "root", kind: "revolute", moves: "b", a: { path: ["k1"] }, b: { path: ["t1"] } });
        const moved = after.occurrences!.find((o) => o.id === "t1")!.place!;
        // The door hangs in the opening of the cabinet now, where it was built.
        expect(Math.hypot(moved.move.x, moved.move.y, moved.move.z)).toBeLessThan(3);
        expect(after.occurrences!.find((o) => o.id === "k1")!.place!.move).toEqual({ x: 0, y: 0, z: 0 });
        await expect(page.getByTestId("status-notice")).toContainText("„Tür – Korpus“ verbunden · Drehen");

        // The folder of the connections, with the count, and the row with the symbol of its kind; at rest it has no small text.
        const folder = page.getByTestId("tree-row-folder:joints");
        await expect(folder).toBeVisible();
        await expect(page.getByTestId("tree-count-folder:joints")).toHaveText("1");
        await folder.getByRole("button").first().click();
        const row = page.getByTestId(`tree-row-joint:${joint.id}`);
        await expect(row).toContainText("Tür – Korpus");
        await expect(page.getByTestId(`tree-joint-detail-joint:${joint.id}`)).toHaveCount(0);
        // The sign in the view: quiet, and clear when its row is chosen.
        const sign = page.getByTestId(`joint-sign-${joint.id}`);
        await expect(sign).toBeVisible();
        await expect(sign).not.toHaveAttribute("data-clear", "");
        await row.click();
        await expect(sign).toHaveAttribute("data-clear", "");
        await shot(page, `${renderer}-4-made`);

        // One undo step: the connection and the jump go together.
        await undo(page);
        const undone = await snapshot(page);
        expect(undone.joints ?? []).toEqual([]);
        expect(undone.occurrences!.find((o) => o.id === "t1")!.place).toEqual(before);
        await expect(folder).toHaveCount(0);
        expect(app.errors).toEqual([]);
      });

      test("a drawer that sits right: Schieben with Wie gebaut leaves it where it is; a click on the same part is refused", async ({ app }) => {
        test.setTimeout(150_000);
        const page = await open(app, renderer);
        await openTool(page, "assembly", "joint");
        await page.getByTestId("joint-kind-slider").click();
        await clickAt(page, DRAWER_FRONT);
        await expect(page.getByTestId("joint-step-1")).toContainText("Schublade · Fläche");
        // The second point on the same part is not taken; the window says why, and nothing below it moves.
        const box = await page.getByTestId("joint-create").boundingBox();
        await clickAt(page, DRAWER_FRONT_LOW);
        await expect(page.getByTestId("joint-message")).toHaveText("Wähl den zweiten Punkt an einem anderen Teil.");
        await expect(page.getByTestId("joint-message")).toHaveAttribute("data-tone", "warning");
        expect(await page.getByTestId("joint-create").boundingBox()).toEqual(box);
        await clickAt(page, CABINET_FRONT);
        await expect(page.getByTestId("joint-step-2")).toContainText("Korpus · Fläche");
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await page.getByTestId("joint-as-built").click();
        await expect(page.getByTestId("joint-as-built")).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await shot(page, `${renderer}-5-drawer`);
        // Behind another window Enter connects nothing.
        await openWindowWithoutFocus(page);
        await page.keyboard.press("Enter");
        await page.waitForTimeout(300);
        expect((await snapshot(page)).joints ?? []).toEqual([]);
        await closeWindowWithEsc(page);
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await page.keyboard.press("Enter");
        await expect(page.getByTestId("joint-window")).toHaveCount(0);
        const doc = await snapshot(page);
        expect(doc.joints![0]).toMatchObject({ name: "Schublade – Korpus", kind: "slider", b: { path: ["s1"] }, a: { path: ["k1"] } });
        expect(doc.joints![0]!.asBuilt).toBeDefined();
        // Exactly where it was: the solved place is within rounding noise of the stored one, so it is not written again (no 1e-13 in the document).
        expect(doc.occurrences!.find((o) => o.id === "s1")!.place).toEqual({ move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
        await expect(page.getByTestId("status-notice")).toContainText("„Schublade – Korpus“ verbunden, wie gebaut · Schieben");
        expect(app.errors).toEqual([]);
      });

      test("Esc and a right-click end the tool and the part goes back; the menu Mehr has the four rarer kinds", async ({ app }) => {
        test.setTimeout(150_000);
        const page = await open(app, renderer);
        await openTool(page, "assembly", "joint");
        await page.getByTestId("joint-kind-more").click();
        const menu = page.getByTestId("joint-more-menu");
        await expect(menu.getByRole("menuitemradio")).toHaveText([/Zylinder/, /Stift im Schlitz/, /Eben/, /Kugel/]);
        await shot(page, `${renderer}-6-more`);
        // Esc closes the menu first and leaves the tool open.
        await page.keyboard.press("Escape");
        await expect(menu).toHaveCount(0);
        await expect(page.getByTestId("joint-window")).toBeVisible();
        await page.getByTestId("joint-kind-more").click();
        await page.getByTestId("joint-kind-ball").click();
        await expect(page.getByTestId("joint-kind-more")).toContainText("Kugel");
        await clickAt(page, DOOR_HINGE);
        await clickAt(page, CABINET_HINGE);
        await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("joint-window")).toHaveCount(0);
        expect((await snapshot(page)).joints ?? []).toEqual([]);
        // A right-click in the view ends it the same way.
        await openTool(page, "assembly", "joint");
        await clickAt(page, DOOR_HINGE);
        const c = await client(page, [0, -190, 600]);
        await page.mouse.click(c.x, c.y, { button: "right" });
        await expect(page.getByTestId("joint-window")).toHaveCount(0);
        expect((await snapshot(page)).joints ?? []).toEqual([]);
        expect(app.errors).toEqual([]);
      });

      test("a connection whose point is gone says Bezug fehlt in its row and leaves the parts where they are", async ({ app }) => {
        test.setTimeout(150_000);
        const page = await open(app, renderer, withLostJoint());
        const folder = page.getByTestId("tree-row-folder:joints");
        await expect(page.getByTestId("tree-count-folder:joints")).toHaveText("1");
        await folder.getByRole("button").first().click();
        const row = page.getByTestId("tree-row-joint:j900");
        await expect(row).toHaveAttribute("data-joint-trouble", "lost", { timeout: 20_000 });
        await expect(page.getByTestId("tree-joint-detail-joint:j900")).toHaveText("Bezug fehlt");
        await expect(row.getByTestId("joint-trouble-mark")).toHaveAttribute("aria-label", /nicht mehr zu finden/);
        expect((await placeOf(page, "t1")).move).toEqual(NIGHTSTAND_DOOR_AWAY);
        await shot(page, `${renderer}-7-lost`);
        expect(app.errors).toEqual([]);
      });
    });
  }

  test("rename and delete in the browser, and the connection kept through Save and Open", async ({ app, files }) => {
    test.setTimeout(150_000);
    const page = await open(app, "auto");
    await openTool(page, "assembly", "joint");
    await page.getByTestId("joint-kind-revolute").click();
    await clickAt(page, DOOR_HINGE);
    await clickAt(page, CABINET_HINGE);
    await expect(page.getByTestId("joint-create")).toBeEnabled({ timeout: 20_000 });
    await page.getByTestId("joint-create").click();
    await expect(page.getByTestId("joint-window")).toHaveCount(0);
    const id = (await snapshot(page)).joints![0]!.id;
    const row = page.getByTestId(`tree-row-joint:${id}`);
    const unfold = async () => {
      if ((await row.count()) === 0) await page.getByTestId("tree-row-folder:joints").getByRole("button").first().click();
      await expect(row).toBeVisible();
    };
    await unfold();
    await row.click();
    await page.keyboard.press("F2");
    await page.getByTestId("tree-rename").fill("Scharnier");
    await page.keyboard.press("Enter");
    await expect(row).toContainText("Scharnier");

    const target = files.path("nachttisch.hcube");
    await files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText("nachttisch.hcube");
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-new").click();
    await expect(page.getByTestId("document-name")).toHaveText("Unbenannt");
    await files.answerOpen(target);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("nachttisch.hcube");
    const reopened = await snapshot(page);
    expect(reopened.format).toBe(6);
    expect(reopened.joints).toEqual([expect.objectContaining({ id, name: "Scharnier", kind: "revolute" })]);
    expect(Math.hypot(...Object.values(reopened.occurrences!.find((o) => o.id === "t1")!.place!.move))).toBeLessThan(3);

    // Delete asks first; Cancel keeps it, Delete takes it, the door stays where it hangs.
    await unfold();
    await row.click({ button: "right" });
    await page.getByTestId("joint-menu-delete").click();
    const dialog = page.getByTestId("delete-joint-dialog").locator("xpath=ancestor::*[@role='dialog' or @role='alertdialog'][1]");
    await expect(page.getByTestId("delete-joint-dialog")).toContainText("Scharnier");
    await page.keyboard.press("Escape");
    expect((await snapshot(page)).joints).toHaveLength(1);
    await row.click();
    await page.keyboard.press("Delete");
    await dialog.getByRole("button", { name: "Löschen" }).last().click();
    await expect.poll(async () => (await snapshot(page)).joints ?? []).toEqual([]);
    await expect(page.getByTestId("tree-row-folder:joints")).toHaveCount(0);
    expect(Math.hypot(...Object.values((await placeOf(page, "t1")).move))).toBeLessThan(3);
    expect(app.errors).toEqual([]);
  });
});
