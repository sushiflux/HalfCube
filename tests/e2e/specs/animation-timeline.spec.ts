// Animating in the real program with the bedside cabinet of the joints: its door and its drawer are moved by clicking and dragging, and each release is a
// movement on the timeline while the model stays as it is. Played, sought, undone, saved and opened again; the player draws over the real window, so after
// playing, a change of a part's colour, another workspace and a reload the parts must stand where the model has them. The bars are dragged, stretched and
// worked with the keyboard, the timeline keeps its height with no, one and many rows, and a part without a connection is moved by its arrows.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AnimationMove, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { clickAt, client, connectCabinet, snapshot } from "../support/connected-cabinet.ts";
import { expect, test } from "../support/files.ts";
import { look, openScene, picture, type Shot, type V3 } from "../support/inspect.ts";
import { NIGHTSTAND_BODIES, NIGHTSTAND_DOOR_AWAY, nightstand } from "../support/manual-device.ts";

const SHOTS = process.env.HALFCUBE_ANIMATION_SHOTS;

interface Hooks {
  __halfcube: {
    animation: {
      player: { time(): number; get(): { playing: boolean; waiting: boolean } };
      picture(): { joints: ReadonlyMap<string, readonly number[]>; partPlaces: ReadonlyMap<string, unknown> } | null;
    };
    model: {
      document: { getSnapshot(): HalfCubeDocument };
      commands: { run(id: string, params: object): Promise<{ ok: boolean }> };
    };
    viewport: { worldToClient(p: number[]): { x: number; y: number }; paneViewport(i: number): { moveHandles: { data: { start: number[]; offset: number[] } | null } } };
  };
}

const FRONT_RIGHT: V3 = [0.55, -1, 0.45];
/** On the front of the door and of the drawer, beside their handles. */
const DOOR: V3 = [40, -208, 340];
const DRAWER: V3 = [-130, -208, 530];

const movesOf = async (page: Page): Promise<readonly AnimationMove[]> => (await snapshot(page)).animations?.[0]?.moves ?? [];
const time = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.animation.player.time());
const playing = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.animation.player.get().playing);
const jointAt = (page: Page, id: string) => page.evaluate((j) => (window as unknown as Hooks).__halfcube.animation.picture()?.joints.get(j)?.[0] ?? null, id);
const run = (page: Page, id: string, params: object) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
/** What no animation may change. */
const modelOf = async (page: Page) => {
  const doc = await snapshot(page);
  return { joints: (doc.joints ?? []).map((j) => j.values), occurrences: doc.occurrences, components: doc.components.map((c) => c.bodies) };
};

const heightOf = async (page: Page) => (await page.getByTestId("animation-timeline").boundingBox())!.height;
const bars = (page: Page) => page.getByTestId("animation-bar");

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function choose(page: Page, id: "design" | "animation"): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", id);
}

async function open(app: Parameters<typeof openScene>[0], o: { mode?: "light" | "dark" } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), nightstand("de"), NIGHTSTAND_BODIES, { lang: "de", scale: 1, mode: o.mode ?? "light", size: { width: 1440, height: 900 } });
  await frame(page);
  return page;
}
/** Waits until the model of the page is computed. */
const built = (page: Page) =>
  page.waitForFunction((n) => (window as unknown as { __halfcube?: { model: { getModelView(): { pending: boolean; bodies: unknown[] } } } }).__halfcube?.model.getModelView().bodies.length === n, NIGHTSTAND_BODIES, { timeout: 90_000 });
const frame = (page: Page) => look(page, [-60, -200, 300], FRONT_RIGHT, 1700);

/** Drags the slider's thumb of the joint bar from where it is to a share of its width. */
async function slide(page: Page, share: number, during?: () => Promise<void>): Promise<void> {
  const slider = page.getByTestId("joint-slider-0");
  const box = (await slider.boundingBox())!;
  const now = Number(await slider.getAttribute("aria-valuenow"));
  const min = Number(await slider.getAttribute("aria-valuemin"));
  const max = Number(await slider.getAttribute("aria-valuemax"));
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + ((now - min) / (max - min)) * box.width, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * share, y, { steps: 8 });
  await during?.();
  await page.mouse.up();
}

/** Clicks the ruler at a moment (the ruler shows at least twelve seconds). */
async function seek(page: Page, ms: number, span = 12_000): Promise<void> {
  const box = (await page.getByTestId("animation-ruler").boundingBox())!;
  await page.mouse.click(box.x + (box.width * ms) / span, box.y + box.height / 2);
}

/** Door from 0 to 1.5 s, drawer from 1.5 to 3 s, each by clicking the part and dragging its slider. */
async function animateCabinet(page: Page): Promise<{ door: string; drawer: string }> {
  const joints = await connectCabinet(page);
  await page.keyboard.press("Escape");
  await frame(page);
  await choose(page, "animation");
  await clickAt(page, DOOR);
  await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", joints.door);
  await slide(page, 0.75);
  await expect.poll(async () => (await movesOf(page)).length).toBe(1);
  await clickAt(page, DRAWER);
  await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", joints.drawer);
  await slide(page, 0.7);
  await expect.poll(async () => (await movesOf(page)).length).toBe(2);
  return joints;
}

/** The share of the pixels of the 3D view that differ clearly between two pictures of it. */
function changed(a: Shot, b: Shot): number {
  expect([b.image.width, b.image.height]).toEqual([a.image.width, a.image.height]);
  let n = 0;
  for (let i = 0; i < a.image.data.length; i += 4) if (Math.abs(a.image.data[i]! - b.image.data[i]!) + Math.abs(a.image.data[i + 1]! - b.image.data[i + 1]!) + Math.abs(a.image.data[i + 2]! - b.image.data[i + 2]!) > 40) n++;
  return n / (a.image.data.length / 4);
}
/**
 * The view from the camera of the test with the same connection chosen every time (its row of the tree), so that two pictures differ only by where the parts
 * are.
 */
async function still(page: Page, joint: string): Promise<Shot> {
  const row = page.getByTestId(`tree-row-joint:${joint}`);
  if (!(await row.isVisible())) await page.getByTestId("tree-row-folder:joints").getByRole("button").first().click();
  await row.click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await frame(page);
  return picture(page);
}

test.describe("the timeline of an animation", () => {
  for (const mode of ["light", "dark"] as const) {
    test(`a door and a drawer are animated by clicking and dragging; played, sought and undone while the model stays (${mode})`, async ({ app }) => {
      test.setTimeout(300_000);
      const page = await open(app, { mode });
      const { door, drawer } = await connectCabinet(page);
      const model = await modelOf(page);
      const design = await still(page, door);
      await shot(page, `${mode}-design-before`);
      await choose(page, "animation");
      await page.mouse.click(400, 600);
      await expect(page.getByTestId("animation-badge")).toContainText("Das Modell bleibt, wie es ist");
      await expect(page.getByTestId("animation-timeline-empty")).toBeVisible();
      expect(await heightOf(page)).toBe(214);

      await clickAt(page, DOOR);
      const jointBar = page.getByTestId("joint-bar");
      await expect(jointBar).toHaveAttribute("data-joint", door);
      await expect(page.getByTestId("joint-check")).toHaveCount(0);
      await expect(page.getByTestId("joint-play")).toHaveCount(0);
      await expect(page.getByTestId("joint-bar-note")).toHaveText("Neue Bewegung ab 0 s");
      // While the slider is held the part follows and nothing is written.
      await slide(page, 0.75, async () => {
        expect((await snapshot(page)).animations ?? []).toEqual([]);
        await expect(bars(page)).toHaveCount(1);
      });
      await expect.poll(async () => (await movesOf(page)).length).toBe(1);
      const first = (await movesOf(page))[0]!;
      expect(first).toMatchObject({ kind: "joint", joint: door, start: 0, duration: 1500, unit: "deg" });
      const opened = (first as Extract<AnimationMove, { kind: "joint" }>).to;
      expect(opened).toBeGreaterThan(20);
      expect(await heightOf(page)).toBe(214);
      await expect(page.getByTestId("animation-badge-name")).toHaveText("Animation 1");
      await expect(page.getByTestId("animation-clock")).toContainText("1,5 s");
      expect(await modelOf(page)).toEqual(model);

      await clickAt(page, DRAWER);
      await expect(jointBar).toHaveAttribute("data-joint", drawer);
      await expect(page.getByTestId("joint-bar-note")).toHaveText("Neue Bewegung ab 1,5 s");
      await slide(page, 0.7);
      await expect.poll(async () => (await movesOf(page)).length).toBe(2);
      expect((await movesOf(page))[1]).toMatchObject({ kind: "joint", joint: drawer, start: 1500, duration: 1500 });
      await expect(page.getByTestId("animation-row")).toHaveCount(2);
      expect(await modelOf(page)).toEqual(model);

      // Sought: half way through the door's movement it is part way open.
      await seek(page, 800);
      await expect.poll(() => time(page)).toBe(800);
      const half = (await jointAt(page, door))!;
      expect(half).toBeGreaterThan(1);
      expect(half).toBeLessThan(opened - 1);
      await shot(page, `${mode}-mid-motion`);

      // A bar chosen: its fields stand in the head, the joint bar says which movement a change is.
      await bars(page).first().click();
      await expect(page.getByTestId("animation-start").getByRole("textbox").or(page.getByTestId("animation-start"))).toBeVisible();
      await expect(page.getByTestId("animation-gentle")).toBeChecked();
      await expect(jointBar).toHaveAttribute("data-joint", door);
      await expect(page.getByTestId("joint-bar-note")).toHaveText("Bewegung von 0 bis 1,5 s");
      expect(await heightOf(page)).toBe(214);
      await shot(page, `${mode}-selected`);

      // Played from the start to the end; the joint bar is away meanwhile.
      await page.getByTestId("animation-to-start").click();
      await expect.poll(() => time(page)).toBe(0);
      await page.getByTestId("animation-play").click();
      await expect(page.getByTestId("animation-play")).toHaveAttribute("data-playing", "");
      await expect(jointBar).toHaveCount(0);
      await expect.poll(() => time(page)).toBeGreaterThan(500);
      await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(false);
      expect(await time(page)).toBe(3000);
      // Playing let go of what was chosen.
      await expect(jointBar).toHaveCount(0);
      await expect(page.getByTestId("animation-move-fields")).toHaveCount(0);
      expect(await modelOf(page)).toEqual(model);

      // Undo takes one movement at a time, the first one together with the animation.
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await movesOf(page)).length).toBe(1);
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await snapshot(page)).animations ?? []).toEqual([]);
      await expect(page.getByTestId("animation-timeline-empty")).toBeVisible();
      await page.keyboard.press("Control+y");
      await page.keyboard.press("Control+y");
      await expect.poll(async () => (await movesOf(page)).length).toBe(2);

      // Back in the design workspace, from the middle of a movement: every part stands where the model has it.
      await seek(page, 800);
      await choose(page, "design");
      const after = await still(page, door);
      await shot(page, `${mode}-design-after`);
      expect(changed(design, after)).toBeLessThan(0.002);
      expect(app.errors).toEqual([]);
    });
  }

  test("playing over the real window leaves no part displaced: bodies drawn anew, another workspace and a reload", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    const { door } = await connectCabinet(page);
    await frame(page);
    await choose(page, "animation");
    await clickAt(page, DOOR);
    await slide(page, 0.75);
    await expect.poll(async () => (await movesOf(page)).length).toBe(1);

    // In the design: how the model looks, and a step (the drawer hidden) that the animation workspace can take back and bring again.
    await choose(page, "design");
    const design = await still(page, door);
    await run(page, "occurrence.setVisible", { occurrences: ["s1"], visible: false });
    await choose(page, "animation");
    await seek(page, 0);
    const closed = await still(page, door);
    await seek(page, 1500);
    const opened = await still(page, door);
    expect(changed(closed, opened)).toBeGreaterThan(0.02);

    // Taking the step back gives the view its bodies anew: the movement stays drawn on top of them.
    await page.keyboard.press("Control+z");
    expect(changed(opened, await still(page, door))).toBeGreaterThan(0.02);
    await page.keyboard.press("Control+y");
    expect(changed(opened, await still(page, door))).toBeLessThan(0.002);
    await page.keyboard.press("Control+z");

    // The same while it plays.
    await page.getByTestId("animation-repeat").check();
    await page.getByTestId("animation-play").click();
    await expect.poll(() => playing(page)).toBe(true);
    await page.keyboard.press("Control+y");
    await page.keyboard.press("Control+z");
    await expect.poll(() => playing(page)).toBe(true);
    // Another workspace while it plays.
    await choose(page, "design");
    expect(changed(design, await still(page, door))).toBeLessThan(0.002);
    await choose(page, "animation");
    expect(await playing(page)).toBe(false);

    // A reload while it plays: nothing plays afterwards and the parts are at the beginning.
    await seek(page, 0);
    const start = await still(page, door);
    await page.getByTestId("animation-play").click();
    await expect.poll(() => playing(page)).toBe(true);
    await page.reload();
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await built(page);
    if ((await page.getByTestId("workspace-button").getAttribute("data-workspace")) === "animation") {
      expect(await playing(page)).toBe(false);
      expect(changed(start, await still(page, door))).toBeLessThan(0.002);
      await choose(page, "design");
    }
    expect(changed(design, await still(page, door))).toBeLessThan(0.002);
    expect(app.errors).toEqual([]);
  });

  test("bars are moved and stretched by dragging and by the keyboard, and bump into each other", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    const { door } = await animateCabinet(page);
    // A second movement of the door, further on: its bar chooses it again (the open door is not where it was any more).
    await bars(page).first().click();
    await seek(page, 5000);
    await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
    await slide(page, 0.55);
    await expect.poll(async () => (await movesOf(page)).length).toBe(3);
    const startOf = async (i: number) => (await movesOf(page))[i]!.start;
    const durationOf = async (i: number) => (await movesOf(page))[i]!.duration;
    expect(await startOf(2)).toBe(5000);

    const ruler = (await page.getByTestId("animation-ruler").boundingBox())!;
    const px = (ms: number) => (ruler.width * ms) / 12_000;
    const third = bars(page).nth(1);
    const drag = async (x: number, y: number, by: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + by, y, { steps: 8 });
      await page.mouse.up();
    };
    // Bars are listed row by row: the door's two, then the drawer's.
    let box = (await third.boundingBox())!;
    await drag(box.x + box.width / 2, box.y + box.height / 2, px(1000));
    await expect.poll(() => startOf(2)).toBe(6000);
    // Far to the left it stops behind the door's first movement; the drawer's does not hold it.
    box = (await third.boundingBox())!;
    await drag(box.x + box.width / 2, box.y + box.height / 2, -px(8000));
    await expect.poll(() => startOf(2)).toBe(1500);
    await expect(page.getByTestId("status-message")).toContainText("s");
    // Its right end stretches it.
    const grip = third.locator("xpath=..").locator("[data-grip='end']");
    box = (await grip.boundingBox())!;
    await drag(box.x + box.width / 2, box.y + box.height / 2, px(1000));
    await expect.poll(() => durationOf(2)).toBe(2500);
    // Esc during a drag puts it back.
    box = (await third.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + px(2000), box.y + box.height / 2, { steps: 6 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await startOf(2)).toBe(1500);

    // Keyboard only: to the bar with Tab, chosen with Enter, moved with the arrows, deleted with Delete.
    await page.keyboard.press("Escape");
    await page.getByTestId("animation-to-start").focus();
    let found = false;
    for (let i = 0; i < 20 && !found; i++) {
      await page.keyboard.press("Tab");
      found = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "animation-bar");
    }
    expect(found).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("animation-move-fields")).toBeVisible();
    const focused = await page.evaluate(() => document.activeElement!.getAttribute("data-move"));
    const chosen = async () => (await movesOf(page)).find((m) => m.id === focused);
    const was = (await chosen())!.start;
    await page.keyboard.press("ArrowRight");
    // The door's first movement cannot pass its second one; then it moves left.
    await page.keyboard.press("ArrowLeft");
    await expect.poll(async () => (await chosen())!.start).toBeLessThanOrEqual(was);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await movesOf(page)).length).toBe(2);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await movesOf(page)).length).toBe(3);

    // With nothing chosen the arrows move the play head; P plays and pauses; Esc stops before it clears.
    await page.keyboard.press("Escape");
    await page.getByTestId("animation-to-start").click();
    await page.getByTestId("animation-to-start").blur();
    await expect.poll(() => time(page)).toBe(0);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => time(page)).toBe(200);
    await page.keyboard.press("p");
    await expect.poll(() => playing(page)).toBe(true);
    await page.keyboard.press("p");
    await expect.poll(() => playing(page)).toBe(false);
    await page.keyboard.press("p");
    await expect.poll(() => playing(page)).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(() => playing(page)).toBe(false);
    await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", "animation");
    expect(app.errors).toEqual([]);
  });

  test("saved and opened again; a deleted joint leaves a bar that says so and takes another part", async ({ app, files }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    const { door } = await animateCabinet(page);
    const moves = await movesOf(page);
    const target = files.path("nachttisch.hcube");
    await files.answerSave(target);
    await page.keyboard.press("Control+s");
    await expect(page.getByTestId("document-name")).toHaveText("nachttisch.hcube");
    await page.getByTestId("file-menu-button").click();
    await page.getByTestId("file-menu-new").click();
    await files.answerOpen(target);
    await page.keyboard.press("Control+o");
    await expect(page.getByTestId("document-name")).toHaveText("nachttisch.hcube");
    expect(await movesOf(page)).toEqual(moves);
    await built(page);
    await choose(page, "animation");
    await expect(page.getByTestId("animation-row")).toHaveCount(2);
    await choose(page, "design");

    const folder = page.getByTestId("tree-row-folder:joints");
    const row = page.getByTestId(`tree-row-joint:${door}`);
    if (!(await row.isVisible())) await folder.getByRole("button").first().click();
    await row.click();
    await page.keyboard.press("Delete");
    await page.getByTestId("delete-joint-dialog").locator("xpath=ancestor::*[@role='dialog' or @role='alertdialog'][1]").getByRole("button", { name: "Löschen" }).last().click();
    await expect.poll(async () => ((await snapshot(page)).joints ?? []).length).toBe(1);
    await choose(page, "animation");
    await expect(page.getByTestId("animation-row")).toHaveCount(2);
    await bars(page).first().click();
    await expect(page.getByTestId("animation-warning")).toContainText("gibt es nicht mehr");
    await expect(bars(page).first()).toContainText("Verbindung fehlt");
    expect(await heightOf(page)).toBe(214);
    await shot(page, "light-warning");
    // No other hinge is there to take the movement over, which is said.
    await page.getByTestId("animation-retarget").click();
    await expect(page.getByTestId("animation-retarget-menu")).toHaveCount(0);
    await expect(page.getByTestId("status-message")).toContainText("Es gibt nichts Passendes");
    // With the connection back the warning is gone.
    await choose(page, "design");
    await page.keyboard.press("Control+z");
    await expect.poll(async () => ((await snapshot(page)).joints ?? []).length).toBe(2);
    await choose(page, "animation");
    await bars(page).first().click();
    await expect(page.getByTestId("animation-warning")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("the height stays with no, one and many rows, also in a low and a narrow window", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    await connectCabinet(page);
    await choose(page, "animation");
    expect(await heightOf(page)).toBe(214);
    await shot(page, "light-empty");
    await clickAt(page, DOOR);
    await slide(page, 0.75);
    await expect(page.getByTestId("animation-row")).toHaveCount(1);
    expect(await heightOf(page)).toBe(214);

    // One row for every body and part, and for the view's own movements.
    const doc = await snapshot(page);
    const targets = [...doc.components.flatMap((c) => c.bodies.map((b) => b.id)), ...doc.occurrences!.map((o) => o.id)].slice(0, 18);
    const moves = targets.map((target, i) => ({ kind: "fade", target, hidden: true, start: 2000 + i * 400, duration: 300 }));
    await run(page, "animation.addMoves", { id: doc.animations![0]!.id, moves: [...moves, { kind: "text", text: "Zusammenbau", start: 0, duration: 2000 }, { kind: "turntable", by: 90, start: 3000, duration: 2000 }] });
    await expect(page.getByTestId("animation-row")).toHaveCount(20);
    expect(await heightOf(page)).toBe(214);
    await shot(page, "light-20-rows");
    // The rows scroll; the ruler and the play head stay.
    await page.getByTestId("animation-rows").evaluate((el) => (el.querySelector("[data-radix-scroll-area-viewport]") ?? el).scrollTo(0, 1000));
    await expect(page.getByTestId("animation-ruler")).toBeInViewport();

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 960, height: 700, deviceScaleFactor: 1, mobile: false });
    await expect.poll(() => heightOf(page)).toBe(185);
    await bars(page).first().click();
    await expect(page.getByTestId("animation-move-fields")).toBeInViewport({ ratio: 1 });
    await shot(page, "light-960-de");
    expect(app.errors).toEqual([]);
  });

  test("in French the narrowest window holds the head and the bar of a joint", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    await connectCabinet(page);
    await choose(page, "animation");
    await clickAt(page, DOOR);
    await slide(page, 0.75);
    await expect(bars(page)).toHaveCount(1);
    const doc = await snapshot(page);
    await page.goto(page.url().replace("lang=de", "lang=fr"));
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await built(page);
    expect((await snapshot(page)).animations).toEqual(doc.animations);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 960, height: 900, deviceScaleFactor: 1, mobile: false });
    await frame(page);
    await choose(page, "animation");
    await bars(page).first().click();
    await expect(page.getByTestId("animation-move-fields")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("joint-bar")).toBeInViewport({ ratio: 1 });
    await shot(page, "light-960-fr");
    expect(app.errors).toEqual([]);
  });

  test("a part without a connection is moved by its arrows and by the Move key; the model keeps its place", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    // The key for moving is one of the preset "fusion" (the standard preset gives it none).
    app.settings.write({ "keys.preset": "fusion" });
    await page.reload();
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await built(page);
    const away: V3 = [DOOR[0] + NIGHTSTAND_DOOR_AWAY.x, DOOR[1] + NIGHTSTAND_DOOR_AWAY.y, DOOR[2]];
    await look(page, [200, -300, 300], FRONT_RIGHT, 2400);
    const model = await modelOf(page);
    await choose(page, "animation");
    const handles = page.getByTestId("part-handles");
    // The carcass is fixed: no arrows.
    await clickAt(page, [216, -190, 300]);
    await expect(handles).toHaveAttribute("data-shown", "false");
    await clickAt(page, away);
    await expect(handles).toHaveAttribute("data-shown", "true");

    const data = () => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.paneViewport(0).moveHandles.data!);
    const at = await data();
    const from = at.start.map((v, i) => v + at.offset[i]!) as unknown as V3;
    const a = await client(page, from);
    const b = await client(page, [from[0] + 1, from[1], from[2]]);
    const n = Math.hypot(b.x - a.x, b.y - a.y);
    const on = (by: number) => ({ x: a.x + ((b.x - a.x) / n) * by, y: a.y + ((b.y - a.y) / n) * by });
    await page.mouse.move(on(60).x, on(60).y, { steps: 3 });
    await page.mouse.down();
    await page.mouse.move(on(160).x, on(160).y, { steps: 8 });
    expect((await snapshot(page)).animations ?? []).toEqual([]);
    await page.mouse.up();
    await expect.poll(async () => (await movesOf(page)).length).toBe(1);
    const move = (await movesOf(page))[0] as Extract<AnimationMove, { kind: "place" }>;
    expect(move).toMatchObject({ kind: "place", part: "t1", start: 0, duration: 1500 });
    expect(Math.abs(move.offset.x)).toBeGreaterThan(20);
    expect([move.offset.y, move.offset.z]).toEqual([0, 0]);
    expect(await modelOf(page)).toEqual(model);
    // The arrows went along with the part.
    await expect.poll(async () => (await data()).start[0]! + (await data()).offset[0]!).toBeCloseTo(from[0] + move.offset.x, 0);
    await shot(page, "light-free-part");

    // The typed value belongs to the same movement.
    const field = page.getByTestId("part-move-field").getByRole("textbox");
    await field.click();
    await field.fill("250");
    await page.keyboard.press("Enter");
    await expect.poll(async () => ((await movesOf(page))[0] as Extract<AnimationMove, { kind: "place" }>).offset.x).toBe(250);
    expect(await movesOf(page)).toHaveLength(1);

    // At the start the part and its arrows are where the model has them.
    await page.getByTestId("animation-to-start").click();
    await expect.poll(async () => (await data()).start[0]! + (await data()).offset[0]!).toBeCloseTo(at.start[0]! + at.offset[0]!, 0);
    await seek(page, 3000);
    // The keys belong to the focused play head (a slider) until it is left.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("m");
    await expect(field).toBeFocused();
    await page.keyboard.type("0");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    expect(await modelOf(page)).toEqual(model);

    // The door deleted: its movement says so, and another free part takes it over.
    await choose(page, "design");
    expect(await run(page, "component.delete", { component: "n2" })).toMatchObject({ ok: true });
    await expect.poll(async () => (await snapshot(page)).occurrences!.map((o) => o.id)).toEqual(["k1", "s1"]);
    await choose(page, "animation");
    await bars(page).first().click();
    await expect(page.getByTestId("animation-warning")).toContainText("gibt es nicht mehr");
    await shot(page, "light-warning-part");
    await page.getByTestId("animation-retarget").click();
    await expect(page.getByTestId("animation-retarget-menu")).toBeVisible();
    await shot(page, "light-retarget-menu");
    await page.getByTestId("animation-retarget-menu").getByRole("menuitem").first().click();
    await expect(page.getByTestId("animation-warning")).toHaveCount(0);
    expect((await movesOf(page))[0]).toMatchObject({ kind: "place", part: "s1" });
    expect(app.errors).toEqual([]);
  });
});
