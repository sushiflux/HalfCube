// Moving connected parts in the real program, on both graphics paths: the bar of a chosen connection with its slider and value, the parts following
// the slider live and one undo step on release, the diamonds of the limits in the picture (dragged, typed, removed), "Ruhelage", "Bewegung prüfen" that finds
// an overlap built into the drawer's way, "Abspielen" that can be cancelled and changes nothing, the eye and "Unterdrücken" of a connection, and the limits kept
// through Save and Open. The parts are the bedside cabinet with its door and drawer, connected with the tool "Verbinden" first.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AppUnderTest } from "../support/fixtures.ts";
import { expect, test } from "../support/files.ts";
import { look, openScene, renderers, type Renderer, type V3 } from "../support/inspect.ts";
import { connectCabinet, jointNamed, snapshot } from "../support/connected-cabinet.ts";
import { NIGHTSTAND_BODIES, nightstand } from "../support/manual-device.ts";

const SHOTS = process.env.HALFCUBE_JOINT_SHOTS;
type XY = { x: number; y: number };
interface Hooks {
  __halfcube: {
    documentView: { whenIdle(): Promise<void>; inDocument: { worldToClient(p: number[]): XY | null } };
    model: { document: { getSnapshot(): HalfCubeDocument; undo(): boolean; redo(): boolean } };
  };
}
const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");
const FRONT_RIGHT: V3 = [0.55, -1, 0.45];

async function open(app: AppUnderTest, renderer: Renderer, mode: "light" | "dark" = "light"): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), nightstand("de"), NIGHTSTAND_BODIES, { lang: "de", scale: 1, renderer, mode, size: { width: 1600, height: 1000 } });
  await look(page, [-200, -250, 300], FRONT_RIGHT, 1900);
  return page;
}

const undo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const placeOf = async (page: Page, id: string) => (await snapshot(page)).occurrences!.find((o) => o.id === id)!.place!;
async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}
/** A point of a part carried by its place: turned by the unit quaternion, then moved. */
const placed = (place: { move: { x: number; y: number; z: number }; turn: { x: number; y: number; z: number; w: number } }, p: V3): V3 => {
  const { x, y, z, w } = place.turn;
  const t = [2 * (y * p[2] - z * p[1]), 2 * (z * p[0] - x * p[2]), 2 * (x * p[1] - y * p[0])];
  return [
    p[0] + w * t[0]! + (y * t[2]! - z * t[1]!) + place.move.x,
    p[1] + w * t[1]! + (z * t[0]! - x * t[2]!) + place.move.y,
    p[2] + w * t[2]! + (x * t[1]! - y * t[0]!) + place.move.z,
  ];
};

/** Drags the slider's thumb from where it is to a share of its width. */
async function slide(page: Page, share: number): Promise<void> {
  const box = (await page.getByTestId("joint-slider-0").boundingBox())!;
  const now = Number(await page.getByTestId("joint-slider-0").getAttribute("aria-valuenow"));
  const min = Number((await page.getByTestId("joint-slider-0").getAttribute("aria-valuemin")) ?? "-180");
  const max = Number((await page.getByTestId("joint-slider-0").getAttribute("aria-valuemax")) ?? "180");
  const from = box.x + (Number.isFinite(min) && Number.isFinite(max) && max > min ? ((now - min) / (max - min)) * box.width : box.width / 2);
  const y = box.y + box.height / 2;
  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * share, y, { steps: 8 });
  await page.mouse.up();
}

test.describe("moving connected parts", () => {
  for (const renderer of renderers) {
    test.describe(label(renderer), () => {
      test("the door opens to the front with the slider and the field, stops at its limits, Bewegung prüfen finds where it hits the side, it goes back to rest; the drawer slides and runs into the back", async ({ app }) => {
        test.setTimeout(240_000);
        const page = await open(app, renderer);
        const { door, drawer } = await connectCabinet(page);
        const doorRow = page.getByTestId(`tree-row-joint:${door}`);
        await doorRow.click();
        const bar = page.getByTestId("joint-bar");
        await expect(bar).toBeVisible();
        await expect(bar).toHaveAttribute("data-joint", door);
        await expect(bar).toContainText("Drehen");
        await expect(page.getByTestId("joint-rest")).toBeDisabled();
        const before = await placeOf(page, "t1");

        // The slider: the door follows live, the document only on release, one undo step.
        await slide(page, 0.8);
        await expect.poll(async () => (await jointNamed(page, "revolute")).values[0]).not.toBe(0);
        const turned = (await jointNamed(page, "revolute")).values[0]!;
        expect(Number.isInteger(turned)).toBe(true);
        expect(await placeOf(page, "t1")).not.toEqual(before);
        await expect(page.getByTestId(`tree-joint-detail-joint:${door}`)).toContainText("°");
        await shot(page, `${renderer}-motion-1-slider`);
        await undo(page);
        await expect.poll(async () => (await jointNamed(page, "revolute")).values).toEqual([0]);

        // The field: 75 and Enter.
        await page.getByTestId("joint-value-0").fill("75");
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await jointNamed(page, "revolute")).values).toEqual([75]);
        await expect(page.getByTestId("joint-rest")).toBeEnabled();
        // A positive angle opens the door to the front: its handle edge (built at x -206, y -208) leaves the cabinet, it does not swing into it.
        const handleEdge = placed(await placeOf(page, "t1"), [-206, -208, 238]);
        expect(handleEdge[1]).toBeLessThan(-450);

        // The limits in the picture: the open diamond at the upper end, dragged, sets a limit; a click and a typed 100 sets it exactly.
        const upper = page.getByTestId("joint-grip-0-max");
        await expect(upper).toBeVisible();
        await expect(upper).not.toHaveAttribute("data-set", "");
        const g = (await upper.boundingBox())!;
        await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
        await page.mouse.down();
        await page.mouse.move(g.x + g.width / 2 + 30, g.y + g.height / 2 + 30, { steps: 6 });
        await page.mouse.up();
        await expect.poll(async () => (await jointNamed(page, "revolute")).limits?.[0]?.max).toBeDefined();
        const field = page.getByTestId("joint-grip-field");
        await expect(field).toBeVisible();
        await field.fill("100");
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await jointNamed(page, "revolute")).limits?.[0]?.max).toBe(100);
        await page.getByTestId("joint-grip-0-min").click();
        await page.getByTestId("joint-grip-field").fill("0");
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await jointNamed(page, "revolute")).limits?.[0]).toEqual({ min: 0, max: 100 });
        await expect(page.getByTestId("joint-grip-0-min")).toHaveAttribute("data-set", "");
        await shot(page, `${renderer}-motion-2-limits`);
        // Beyond the limit the door stops there and the bar says so.
        await page.getByTestId("joint-value-0").fill("150");
        await page.keyboard.press("Enter");
        await expect.poll(async () => (await jointNamed(page, "revolute")).values).toEqual([100]);
        await expect(page.getByTestId("joint-bar-line")).toContainText("An der Grenze angehalten: 100°");
        // A text that is no number is said in the bar and written nowhere.
        await page.getByTestId("joint-value-0").fill("abc");
        await expect(page.getByTestId("joint-bar-line")).toHaveAttribute("data-tone", "error");
        await page.keyboard.press("Escape");

        // Bewegung prüfen for the door: beyond 90° its edge at the hinge runs into the right side of the cabinet, and the check says so; nothing changes.
        await page.getByTestId("joint-check").click();
        await expect(page.getByTestId("joint-run")).toHaveCount(0, { timeout: 120_000 });
        await expect(page.getByTestId("joint-bar-line")).toHaveAttribute("data-tone", "warning");
        await expect(page.getByTestId("joint-bar-line")).toContainText("„Korpus“");
        await expect(page.getByTestId("joint-bar-line")).toContainText("„Tür“");
        const stretch = /von (\d+)° bis 100°/.exec((await page.getByTestId("joint-bar-line").textContent()) ?? "");
        expect(Number(stretch?.[1])).toBeGreaterThanOrEqual(88);
        expect(Number(stretch?.[1])).toBeLessThanOrEqual(94);
        expect((await jointNamed(page, "revolute")).values).toEqual([100]);

        // Ruhelage: back to 0 in one step.
        await page.getByTestId("joint-rest").click();
        await expect.poll(async () => (await jointNamed(page, "revolute")).values).toEqual([0]);
        await expect(page.getByTestId("joint-rest")).toBeDisabled();
        await expect(page.getByTestId(`tree-joint-detail-joint:${door}`)).toHaveCount(0);

        // Abspielen runs in the view only and can be cancelled.
        const saved = await snapshot(page);
        await page.getByTestId("joint-play-more").click();
        await page.getByTestId("joint-play-seconds").fill("20");
        await page.getByTestId("joint-play-start").click();
        await expect(page.getByTestId("joint-run")).toHaveAttribute("data-what", "play");
        await shot(page, `${renderer}-motion-3-play`);
        await page.getByTestId("joint-stop").click();
        await expect(page.getByTestId("joint-run")).toHaveCount(0);
        expect(await snapshot(page)).toEqual(saved);

        // The drawer: Bewegung prüfen runs it the size of the drawer in and out; pushed in, it runs into the back of the cabinet.
        await page.getByTestId(`tree-row-joint:${drawer}`).click();
        await expect(bar).toHaveAttribute("data-joint", drawer);
        await expect(bar).toContainText("Schieben");
        await page.getByTestId("joint-check").click();
        await expect(page.getByTestId("joint-run")).toHaveAttribute("data-what", "check");
        await expect(page.getByTestId("joint-run")).toHaveCount(0, { timeout: 120_000 });
        await expect(page.getByTestId("joint-bar-line")).toHaveAttribute("data-tone", "warning");
        await expect(page.getByTestId("joint-bar-line")).toContainText("Überschneidung");
        await expect(page.getByTestId("joint-bar-line")).toContainText("Schublade");
        await shot(page, `${renderer}-motion-4-check`);
        // The check changed nothing.
        expect((await jointNamed(page, "slider")).values).toEqual([0]);
        expect(app.errors).toEqual([]);
      });
    });
  }

  test("the eye hides the sign, Unterdrücken lets the door go, and the limits are kept through Save and Open", async ({ app, files }) => {
    test.setTimeout(240_000);
    const page = await open(app, "auto");
    const { door } = await connectCabinet(page);
    const row = page.getByTestId(`tree-row-joint:${door}`);
    await row.click();
    await page.getByTestId("joint-value-0").fill("40");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await jointNamed(page, "revolute")).values).toEqual([40]);
    await page.getByTestId("joint-grip-0-max").click();
    await page.getByTestId("joint-grip-field").fill("95");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await jointNamed(page, "revolute")).limits?.[0]?.max).toBe(95);

    // The eye: the sign goes, the connection still holds.
    await expect(page.getByTestId(`joint-sign-${door}`)).toBeVisible();
    await page.getByTestId(`tree-eye-joint:${door}`).click();
    await expect(page.getByTestId(`joint-sign-${door}`)).toHaveCount(0);
    expect((await jointNamed(page, "revolute")).hidden).toBe(true);
    await page.getByTestId(`tree-eye-joint:${door}`).click();
    await expect(page.getByTestId(`joint-sign-${door}`)).toBeVisible();

    // Unterdrücken: it holds nothing, the door stays where it is, the bar says so.
    const at = await placeOf(page, "t1");
    await row.click({ button: "right" });
    await page.getByTestId("joint-menu-suppress").click();
    await expect.poll(async () => (await jointNamed(page, "revolute")).suppressed).toBe(true);
    expect(await placeOf(page, "t1")).toEqual(at);
    await expect(page.getByTestId(`tree-joint-detail-joint:${door}`)).toHaveText("Unterdrückt");
    await row.click();
    await expect(page.getByTestId("joint-bar")).toContainText("Unterdrückt");
    await row.click({ button: "right" });
    await page.getByTestId("joint-menu-unsuppress").click();
    await expect.poll(async () => (await jointNamed(page, "revolute")).suppressed).toBeUndefined();

    const target = files.path("nachttisch-bewegt.hcube");
    await files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText("nachttisch-bewegt.hcube");
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-new").click();
    await expect(page.getByTestId("document-name")).toHaveText("Unbenannt");
    await files.answerOpen(target);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("nachttisch-bewegt.hcube");
    const reopened = (await snapshot(page)).joints!.find((j) => j.id === door)!;
    expect(reopened).toMatchObject({ values: [40], limits: [{ max: 95 }] });
    expect(reopened.suppressed).toBeUndefined();
    expect(app.errors).toEqual([]);
  });

  test("in the dark theme the bar, the way and the grips stand out from the view", async ({ app }) => {
    test.setTimeout(180_000);
    const page = await open(app, "auto", "dark");
    const { door } = await connectCabinet(page);
    await page.getByTestId(`tree-row-joint:${door}`).click();
    await page.getByTestId("joint-value-0").fill("60");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await jointNamed(page, "revolute")).values).toEqual([60]);
    await page.getByTestId("joint-grip-0-max").click();
    await page.getByTestId("joint-grip-field").fill("110");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("joint-grip-0-max")).toHaveAttribute("data-set", "");
    await expect(page.getByTestId("joint-bar")).toBeVisible();
    await expect(page.getByTestId("joint-grip-0-min")).toBeVisible();
    await page.mouse.move(5, 995);
    await shot(page, "dark-motion-limits");
    expect(app.errors).toEqual([]);
  });
});
