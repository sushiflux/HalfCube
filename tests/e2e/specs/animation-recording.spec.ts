// Recording by moving a part, the camera's beginning and the help of the animation workspace, in the real program with the bedside cabinet of the joints: two drags
// of the door open and close it (two movements), a movement changes only when its bar was chosen, "Anfang neu setzen" takes the view on the screen without moving
// it, the workspace button has its help card, F1 opens the chapter of the animation, and the fields of a chosen view movement fit the narrowest window in every
// language. With a connection of two values (the door on a cylinder) the bar changes the value in use and says for each what a change is, "Ruhelage" is one step, a
// pointer the system takes away writes nothing, and the way of a part is worked out once per screen frame.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AnimationMove, HalfCubeDocument, ViewPose } from "../../../app/src/document/types.ts";
import { clickAt, connectCabinet, snapshot } from "../support/connected-cabinet.ts";
import { expect, test } from "../support/files.ts";
import { look, openScene, type V3 } from "../support/inspect.ts";
import { NIGHTSTAND_BODIES, nightstand } from "../support/manual-device.ts";
import "../support/manual-folder.ts";

const SHOTS = process.env.HALFCUBE_ANIMATION_SHOTS;

interface Hooks {
  __halfcube: {
    model: { commands: { run(id: string, params: object): Promise<{ ok: boolean }> }; getModelView(): { pending: boolean; bodies: unknown[] } };
    viewport: { getCameraPose(): { target: number[]; eye: number[] } };
  };
}

const FRONT_RIGHT: V3 = [0.55, -1, 0.45];
const DOOR: V3 = [40, -208, 340];

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

const run = (page: Page, id: string, params: object) => page.evaluate(([c, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(c, p), [id, params] as const);
const movesOf = async (page: Page) => ((await snapshot(page)).animations?.[0]?.moves ?? []) as Extract<AnimationMove, { kind: "joint" }>[];
const spans = async (page: Page) => (await movesOf(page)).map((m) => [m.start, m.duration]);
const camera = (page: Page) =>
  page.evaluate(() => {
    const pose = (window as unknown as Hooks).__halfcube.viewport.getCameraPose();
    return [...pose.eye, ...pose.target].map((v) => Math.round(v));
  });
const frame = (page: Page) => look(page, [-60, -200, 300], FRONT_RIGHT, 1700);

async function choose(page: Page, id: "design" | "animation"): Promise<void> {
  await page.getByTestId("workspace-button").click();
  await page.getByTestId(`workspace-${id}`).click();
  await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", id);
}

async function open(app: Parameters<typeof openScene>[0], mode: "light" | "dark" = "light"): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), nightstand("de"), NIGHTSTAND_BODIES, { lang: "de", scale: 1, mode, size: { width: 1440, height: 900 } });
  await frame(page);
  return page;
}

/** Drags the thumb of a slider of the joint bar to a value. */
async function slideTo(page: Page, value: number, index = 0): Promise<void> {
  const slider = page.getByTestId(`joint-slider-${index}`);
  const box = (await slider.boundingBox())!;
  const [now, min, max] = await Promise.all(["aria-valuenow", "aria-valuemin", "aria-valuemax"].map(async (a) => Number(await slider.getAttribute(a))));
  const x = (v: number) => box.x + ((v - min!) / (max! - min!)) * box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(x(now!), y);
  await page.mouse.down();
  await page.mouse.move(x(value), y, { steps: 8 });
  await page.mouse.up();
}

test.describe("recording in the animation workspace", () => {
  for (const mode of ["light", "dark"] as const) {
    test(`two drags open and close the door; a chosen bar is changed; each step is taken back (${mode})`, async ({ app }) => {
      test.setTimeout(300_000);
      const page = await open(app, mode);
      const { door } = await connectCabinet(page);
      await choose(page, "animation");
      await clickAt(page, DOOR);
      await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
      const note = page.getByTestId("joint-bar-note");

      await expect(note).toHaveText("Neue Bewegung ab 0 s");
      await slideTo(page, 80);
      await expect.poll(async () => (await movesOf(page)).length).toBe(1);
      // The new bar is marked and the head stands at its end: the next drag is the next movement, and the bar says so before it.
      await expect(page.getByTestId("animation-bar")).toHaveAttribute("aria-pressed", "true");
      await expect(note).toHaveText("Neue Bewegung ab 1,5 s");
      await shot(page, `${mode}-after-open`);
      await slideTo(page, 0);
      await expect.poll(async () => (await movesOf(page)).length).toBe(2);
      expect(await spans(page)).toEqual([[0, 1500], [1500, 1500]]);
      const [opened, closed] = (await movesOf(page)).map((m) => m.to);
      expect(opened).toBeGreaterThan(60);
      expect(closed).toBe(0);
      await shot(page, `${mode}-open-close`);
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await movesOf(page)).length).toBe(1);
      expect((await movesOf(page))[0]!.to).toBe(opened);
      await page.keyboard.press("Control+y");
      await expect.poll(async () => (await movesOf(page)).length).toBe(2);

      // A bar the user chose: its movement changes, also a second time.
      await page.getByTestId("animation-bar").first().click();
      await expect(note).toHaveText("Bewegung von 0 bis 1,5 s");
      await slideTo(page, 50);
      await expect.poll(async () => (await movesOf(page))[0]!.to).toBeLessThan(opened! - 10);
      const changed = (await movesOf(page))[0]!.to;
      await expect(note).toHaveText("Bewegung von 0 bis 1,5 s");
      await shot(page, `${mode}-chosen-bar`);
      await slideTo(page, 30);
      await expect.poll(async () => (await movesOf(page))[0]!.to).toBeLessThan(changed - 10);
      expect(await movesOf(page)).toHaveLength(2);
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await movesOf(page))[0]!.to).toBe(changed);

      // A run of arrow keys is one movement.
      await page.getByTestId("animation-to-end").click();
      const slider = page.getByTestId("joint-slider-0");
      await slider.focus();
      for (let i = 1; i <= 3; i++) {
        await page.keyboard.press("ArrowRight");
        await expect.poll(async () => (await movesOf(page))[2]?.to ?? null).toBe(i);
      }
      expect(await spans(page)).toEqual([[0, 1500], [1500, 1500], [3000, 1500]]);
      expect(app.errors).toEqual([]);
    });
  }

  test("a connection with two values: the value in use is changed, the bar tells the truth for each, rest is one step, a lost pointer writes nothing", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    const { door } = await connectCabinet(page, "cylindrical");
    await choose(page, "animation");
    // The way of the door, 100 mm in 3 s; the play head at 1 s, inside it.
    await run(page, "animation.create", { name: "Zylinder", moves: [{ kind: "joint", target: door, index: 0, to: 100, start: 0, duration: 3000 }] });
    const head = page.getByTestId("animation-playhead");
    await head.focus();
    await page.keyboard.press("Home");
    await page.keyboard.press("PageUp");
    await clickAt(page, DOOR);
    await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
    const note = page.getByTestId("joint-bar-note");

    // Before anything is dragged the note is about the value under the pointer.
    await page.getByTestId("joint-row-0").hover();
    await expect(note).toHaveText("Bewegung von 0 bis 3 s");
    await page.getByTestId("joint-row-1").hover();
    await expect(note).toHaveText("Neue Bewegung ab 1 s");

    // Dragging the angle records the angle, and the way stays as it was.
    await slideTo(page, 60, 1);
    await expect.poll(async () => (await movesOf(page)).length).toBe(2);
    const [way, turn] = await movesOf(page);
    expect([way!.index, way!.start, way!.duration, way!.to]).toEqual([0, 0, 3000, 100]);
    expect([turn!.index, turn!.start, turn!.duration]).toEqual([1, 1000, 1500]);
    expect(turn!.to).toBeGreaterThan(40);
    await shot(page, "cylinder-angle");

    // Ruhelage at the end: both values back from the same moment on, one step.
    await head.focus();
    await page.keyboard.press("End");
    await page.getByTestId("joint-rest").click();
    await expect.poll(async () => (await movesOf(page)).length).toBe(4);
    expect((await movesOf(page)).slice(2).map((m) => [m.index, m.start, m.to])).toEqual([
      [0, 3000, 0],
      [1, 3000, 0],
    ]);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await movesOf(page)).length).toBe(2);

    // The system takes the pointer away in the middle of a drag: the slider and the bar of the timeline go back, nothing is written.
    const before = await movesOf(page);
    const lose = (testId: string) => page.getByTestId(testId).first().evaluate((el) => el.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true })));
    const slider = (await page.getByTestId("joint-slider-0").boundingBox())!;
    await page.mouse.move(slider.x + slider.width / 2, slider.y + slider.height / 2);
    await page.mouse.down();
    await page.mouse.move(slider.x + slider.width * 0.8, slider.y + slider.height / 2, { steps: 4 });
    await lose("joint-slider-0");
    await page.mouse.up();
    const bar = (await page.getByTestId("animation-bar").first().boundingBox())!;
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + bar.width / 2 + 120, bar.y + bar.height / 2, { steps: 4 });
    await lose("animation-bar");
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(await movesOf(page)).toEqual(before);

    // The way of the part: many pointer moves within one frame work it out once.
    await page.getByTestId("animation-trail").click();
    await expect(page.getByTestId("animation-trail-view")).toHaveAttribute("data-shown", "");
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    const drawn = await page
      .getByTestId("animation-bar")
      .first()
      .evaluate(async (el, from) => {
        const path = document.querySelector('[data-testid="animation-trail-path"]')!;
        let count = 0;
        const seen = new MutationObserver((records) => (count += records.length));
        seen.observe(path, { attributes: true, attributeFilter: ["d"] });
        for (let i = 1; i <= 20; i++) el.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, bubbles: true, clientX: from.x + i * 8, clientY: from.y }));
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
        seen.disconnect();
        return count;
      }, { x: bar.x + bar.width / 2, y: bar.y + bar.height / 2 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThanOrEqual(3);

    // The same bar in the design workspace: a lost pointer moves nothing in the model.
    await choose(page, "design");
    await clickAt(page, DOOR);
    await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
    const values = (await snapshot(page)).joints!.find((j) => j.id === door)!.values;
    const design = (await page.getByTestId("joint-slider-1").boundingBox())!;
    await page.mouse.move(design.x + design.width / 2, design.y + design.height / 2);
    await page.mouse.down();
    await page.mouse.move(design.x + design.width * 0.8, design.y + design.height / 2, { steps: 4 });
    await lose("joint-slider-1");
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect((await snapshot(page)).joints!.find((j) => j.id === door)!.values).toEqual(values);
    expect(app.errors).toEqual([]);
  });

  test("the view on the screen becomes the beginning of the camera, without moving it", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    await choose(page, "animation");
    await run(page, "animation.create", { name: "Rundum", moves: [{ kind: "turntable", by: 360, start: 0, duration: 5000 }] });
    const startView = async () => (await snapshot(page)).animations![0]!.startView as ViewPose;
    const before = await startView();
    const button = page.getByTestId("animation-set-start-view");
    await expect(button).toHaveCount(0);
    const height = (await page.getByTestId("animation-timeline").boundingBox())!.height;
    await page.getByTestId("animation-bar").click();
    await expect(button).toHaveText("Anfang neu setzen");
    await look(page, [0, -200, 300], [-1, -0.4, 0.2], 2000);
    const seen = await camera(page);
    await button.click();
    await expect(page.getByTestId("status-message")).toContainText("„Rundum“ beginnt jetzt mit dieser Ansicht");
    const after = await startView();
    expect(after).not.toEqual(before);
    expect(Math.round(after.eye.x)).toBe(seen[0]);
    expect(await camera(page)).toEqual(seen);
    expect((await page.getByTestId("animation-timeline").boundingBox())!.height).toBe(height);
    // Once more with the same view: nothing to write.
    await button.click();
    await expect(page.getByTestId("status-message")).toContainText("beginnt schon mit dieser Ansicht");
    await page.keyboard.press("Control+z");
    await expect.poll(startView).toEqual(before);
    // The button has its tooltip.
    await expect(button.locator("xpath=..")).toHaveAttribute("data-tip", /wird der Anfang/);
    expect(app.errors).toEqual([]);
  });

  test("the workspace button has its help card and F1 opens the chapter of the animation", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    for (const id of ["design", "animation"] as const) {
      await choose(page, id);
      await page.mouse.move(700, 500);
      await page.getByTestId("workspace-button").hover();
      const card = page.getByTestId("tool-help-card");
      await expect(card).toHaveAttribute("data-tool", "body:workspace", { timeout: 5_000 });
      await expect(card).toContainText("Animation");
      await shot(page, `help-card-${id}`);
      await page.mouse.move(700, 500);
      await expect(card).toHaveCount(0);
    }
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toHaveAttribute("data-section", "s-9-56");
    // The button of the video has its card too, and F1 over its window leads to its chapter.
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toHaveCount(0);
    await run(page, "animation.create", { name: "Rundum", moves: [{ kind: "turntable", by: 360, start: 0, duration: 5000 }] });
    await page.getByTestId("video-button").hover();
    await expect(page.getByTestId("tool-help-card")).toHaveAttribute("data-tool", "body:video", { timeout: 5_000 });
    await shot(page, "help-card-video");
    await page.getByTestId("video-button").click();
    await expect(page.getByTestId("video-dialog")).toBeVisible();
    await page.keyboard.press("F1");
    await expect(page.getByTestId("help-panel")).toHaveAttribute("data-section", "s-9-60");
    // The page in the panel has scrolled to the chapter.
    await expect
      .poll(async () => {
        const frame = await (await page.getByTestId("help-frame").elementHandle())?.contentFrame();
        return frame?.evaluate(() => Math.round(document.getElementById("s-9-60")?.getBoundingClientRect().top ?? -9999) / window.innerHeight);
      })
      .toBeLessThan(0.5);
    await shot(page, "help-video-f1");
    expect(app.errors).toEqual([]);
  });

  test("the fields of a chosen view movement fit the narrowest window in every language", async ({ app }) => {
    test.setTimeout(600_000);
    const page = await open(app);
    await choose(page, "animation");
    const eye = (x: number, y: number) => ({ target: { x: 0, y: -200, z: 300 }, eye: { x, y, z: 900 }, up: { x: 0, y: 0, z: 1 }, projection: "perspective", orthoHeight: 1000 });
    await run(page, "view.add", { name: "Von vorn", pose: eye(200, -1800) });
    const view = (await snapshot(page)).views!.at(-1)!.id;
    await run(page, "animation.create", { name: "Kamera", moves: [{ kind: "view", target: view, start: 0, duration: 1500 }] });
    const doc: HalfCubeDocument = await snapshot(page);
    const base = page.url();
    const cdp = await page.context().newCDPSession(page);
    for (const lang of ["de", "en", "es", "fr", "it", "ru"]) {
      for (const width of [1440, 960]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
        await page.goto(base.replace("lang=de", `lang=${lang}`));
        await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
        await page.waitForFunction((n) => (window as unknown as Partial<Hooks>).__halfcube?.model.getModelView().bodies.length === n, NIGHTSTAND_BODIES, { timeout: 90_000 });
        expect((await snapshot(page)).animations).toEqual(doc.animations);
        if ((await page.getByTestId("workspace-button").getAttribute("data-workspace")) !== "animation") await choose(page, "animation");
        await page.getByTestId("animation-bar").click();
        await expect(page.getByTestId("animation-set-start-view")).toBeVisible();
        await shot(page, `view-bar-${width}-${lang}`);
        // Everything stands between the clock and the right edge of the window, and the button shows its whole word.
        const layout = await page.getByTestId("animation-move-fields").evaluate((fields) => {
          const clock = fields.ownerDocument.querySelector("[data-testid=animation-clock]")!.getBoundingClientRect();
          const boxes = [...fields.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0);
          const button = fields.querySelector("[data-testid=animation-set-start-view]")!;
          const choice = fields.querySelector("[data-testid=animation-view-choice]")!;
          return {
            left: Math.min(...boxes.map((r) => r.left)) - clock.right,
            right: window.innerWidth - Math.max(...boxes.map((r) => r.right)),
            overlap: Math.max(...boxes.slice(1).map((r, i) => boxes[i]!.right - r.left)),
            cut: button.scrollWidth - button.clientWidth,
            choice: choice.getBoundingClientRect().width,
            choiceCut: choice.firstElementChild!.scrollWidth - choice.firstElementChild!.clientWidth,
          };
        });
        const where = `${lang} at ${width}`;
        expect.soft(layout.left, where).toBeGreaterThanOrEqual(0);
        expect.soft(layout.right, where).toBeGreaterThanOrEqual(0);
        expect.soft(layout.overlap, where).toBeLessThanOrEqual(0.5);
        expect.soft(layout.cut, where).toBeLessThanOrEqual(0);
        expect.soft(layout.choice, where).toBeGreaterThanOrEqual(72);
        expect.soft(layout.choiceCut, where).toBeLessThanOrEqual(0);
      }
    }
    expect(app.errors).toEqual([]);
  });
});
