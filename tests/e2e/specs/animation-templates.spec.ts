// The ready-made movements and the extras of the animation workspace in the real program, on the bedside cabinet with its door and drawer connected: an animation
// of the door and the drawer, an explosion, the parts coming together, the turntable, a view, a text and a fading part are put in with the tools alone. Each is one
// undo step and leaves the model as it is. Then the trail of a part, the animations in the browser tree (rename, copy, delete, open from the design workspace),
// saving and opening again, and the fields of a chosen movement at 960 px in every language.
import type { Page } from "@playwright/test";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AnimationMove, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { clickAt, connectCabinet, snapshot } from "../support/connected-cabinet.ts";
import { expect, test } from "../support/files.ts";
import { look, openScene, type V3 } from "../support/inspect.ts";
import { NIGHTSTAND_BODIES, nightstand } from "../support/manual-device.ts";

const SHOTS = process.env.HALFCUBE_ANIMATION_SHOTS;

interface Hooks {
  __halfcube: {
    animation: {
      player: { time(): number; get(): { playing: boolean; waiting: boolean } };
      get(): { selected: string | null };
    };
    model: {
      document: { getSnapshot(): HalfCubeDocument };
      commands: { run(id: string, params: object): Promise<{ ok: boolean }> };
    };
  };
}

const FRONT_RIGHT: V3 = [0.55, -1, 0.45];
const DOOR: V3 = [40, -208, 340];
const DRAWER: V3 = [-130, -208, 530];

const movesOf = async (page: Page): Promise<readonly AnimationMove[]> => (await snapshot(page)).animations?.[0]?.moves ?? [];
const time = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.animation.player.time());
const playing = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.animation.player.get().playing);
const run = (page: Page, id: string, params: object) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
const modelOf = async (page: Page) => {
  const doc = await snapshot(page);
  return { joints: (doc.joints ?? []).map((j) => j.values), occurrences: doc.occurrences, components: doc.components.map((c) => c.bodies) };
};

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

const frame = (page: Page) => look(page, [-60, -200, 300], FRONT_RIGHT, 1900);
const status = (page: Page) => page.getByTestId("status-message");

async function open(app: Parameters<typeof openScene>[0], o: { mode?: "light" | "dark"; lang?: string; size?: { width: number; height: number } } = {}): Promise<Page> {
  const { page } = app;
  const lang = o.lang ?? "de";
  await openScene(app, await page.context().newCDPSession(page), nightstand(lang === "de" ? "de" : "en"), NIGHTSTAND_BODIES, { lang: lang as "de", scale: 1, mode: o.mode ?? "light", size: o.size ?? { width: 1440, height: 900 } });
  await frame(page);
  return page;
}

/** Uses a tool and waits until the movements it puts in are there and have been played. */
async function insert(page: Page, tool: string, added: number, before?: () => Promise<void>): Promise<readonly AnimationMove[]> {
  const count = (await movesOf(page)).length;
  await page.getByTestId(`tool-${tool}`).click();
  await before?.();
  await expect.poll(async () => (await movesOf(page)).length).toBe(count + added);
  await expect.poll(() => playing(page), { timeout: 30_000 }).toBe(false);
  return (await movesOf(page)).slice(count);
}

/** One tool is one undo step: back, and there again. */
async function oneStep(page: Page, added: number): Promise<void> {
  const count = (await movesOf(page)).length;
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await movesOf(page)).length).toBe(count - added);
  await page.keyboard.press("Control+y");
  await expect.poll(async () => (await movesOf(page)).length).toBe(count);
}

/** Clicks the ruler at a moment (the ruler shows at least twelve seconds). */
async function seek(page: Page, ms: number): Promise<void> {
  const ruler = page.getByTestId("animation-ruler");
  const box = (await ruler.boundingBox())!;
  const max = Number(await page.getByTestId("animation-playhead").getAttribute("aria-valuemax"));
  await page.mouse.click(box.x + (box.width * ms) / (max * 1000), box.y + box.height / 2);
}

test.describe("templates and extras of an animation", () => {
  for (const mode of ["light", "dark"] as const) {
    test(`a door and a drawer, an explosion, a turntable, a view, a text and a fading part are put in with the tools alone (${mode})`, async ({ app, files }) => {
      test.setTimeout(600_000);
      const page = await open(app, { mode });
      const { door, drawer } = await connectCabinet(page);
      await page.keyboard.press("Escape");
      // The door stops at a right angle and the drawer after 260 mm: the templates open them that far.
      expect((await run(page, "joint.setLimits", { joint: door, limits: [{ min: 0, max: 90 }] })).ok).toBe(true);
      expect((await run(page, "joint.setLimits", { joint: drawer, limits: [{ min: 0, max: 260 }] })).ok).toBe(true);
      // A view to go to later, saved in the design workspace.
      await look(page, [-60, -200, 300], [1, -0.55, 0.3], 1500);
      await page.getByTestId("views-add").click();
      await page.getByTestId("view-rename").fill("Nah an der Tür");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await snapshot(page)).views?.map((v) => v.name)).toEqual(["Nah an der Tür"]);
      await frame(page);
      const model = await modelOf(page);
      // Played for real: the scene is opened with reduced motion.
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await choose(page, "animation");
      await expect(page.getByTestId("tree-row-animations")).toBeVisible();
      await page.mouse.click(400, 600);

      // Nothing chosen: the tool says what it needs and puts nothing in.
      await page.getByTestId("tool-animOpenClose").click();
      await expect(status(page)).toContainText("Klick zuerst das Teil an");
      await page.getByTestId("tool-animFade").click();
      await expect(status(page)).toContainText("das verschwinden soll");
      expect((await snapshot(page)).animations ?? []).toEqual([]);

      // Open and close: the door, then the drawer in the same time from half a second on.
      await clickAt(page, DOOR);
      await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
      const doorMoves = await insert(page, "animOpenClose", 2);
      expect(doorMoves.map((m) => [m.kind, m.start, m.duration])).toEqual([["joint", 0, 1500], ["joint", 2000, 1500]]);
      expect(await time(page)).toBe(3500);
      // Undo takes the movements and the animation they made with them, in one step.
      await page.keyboard.press("Control+z");
      await expect.poll(async () => (await snapshot(page)).animations ?? []).toEqual([]);
      await page.keyboard.press("Control+y");
      await expect.poll(async () => (await movesOf(page)).length).toBe(2);
      await expect(page.getByTestId("animation-badge-name")).toHaveText("Animation 1");

      await seek(page, 500);
      await clickAt(page, DRAWER);
      await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", drawer);
      const drawerMoves = await insert(page, "animOpenClose", 2);
      expect(drawerMoves.map((m) => [m.start, (m as Extract<AnimationMove, { kind: "joint" }>).joint])).toEqual([[500, drawer], [2500, drawer]]);
      await oneStep(page, 2);

      // The explosion goes behind what is there; then the parts come together again.
      await page.getByTestId("animation-to-end").click();
      expect((await insert(page, "animExplode", 1))[0]).toMatchObject({ kind: "explode", to: 1, start: 4000, duration: 2000 });
      await oneStep(page, 1);
      await page.getByTestId("animation-to-end").click();
      expect((await insert(page, "animAssemble", 1))[0]).toMatchObject({ kind: "explode", to: 0, start: 6000 });
      await oneStep(page, 1);
      await page.getByTestId("animation-to-end").click();
      expect((await insert(page, "animTurntable", 1))[0]).toMatchObject({ kind: "turntable", by: 360, start: 8000, duration: 5000 });
      await oneStep(page, 1);

      // The view from the menu of the saved views.
      await page.getByTestId("animation-to-end").click();
      const views = await insert(page, "animView", 1, async () => {
        await expect(page.getByTestId("animation-view-menu")).toBeVisible();
        await shot(page, `${mode}-view-menu`);
        await page.getByRole("menuitem", { name: "Nah an der Tür" }).click();
      });
      expect(views[0]).toMatchObject({ kind: "view", start: 13_000, duration: 1500 });
      await oneStep(page, 1);
      await page.getByTestId(`animation-bar`).last().click();
      await expect(page.getByTestId("animation-view-choice")).toContainText("Nah an der Tür");
      await shot(page, `${mode}-view-selected`);

      // A text: it is in at once, chosen, with its words ready to be typed over, and shown over the view.
      await page.getByTestId("animation-to-end").click();
      const count = (await movesOf(page)).length;
      await page.getByTestId("tool-animText").click();
      await expect.poll(async () => (await movesOf(page)).length).toBe(count + 1);
      const input = page.getByTestId("animation-text-input");
      await expect(input).toBeFocused();
      await page.keyboard.type("Tür öffnet bis 90°");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await movesOf(page)).at(-1)).toMatchObject({ kind: "text", text: "Tür öffnet bis 90°", start: 14_500, duration: 2500 });
      await expect(page.getByTestId("animation-text")).toContainText("Tür öffnet bis 90°");
      await expect(page.getByTestId("animation-text")).toBeVisible();
      await shot(page, `${mode}-text-selected`);
      await input.press("Escape");

      // A part fades out; the choice of its bar fades it in instead.
      await page.getByTestId("animation-to-end").click();
      await seek(page, 15_800);
      await page.getByTestId("tree-row-component:n2@t1").or(page.getByTestId("tree-row-component:n2")).first().click();
      const faded = await insert(page, "animFade", 1);
      expect(faded[0]).toMatchObject({ kind: "fade", target: "t1", hidden: true, duration: 1000 });
      await oneStep(page, 1);
      await page.locator(`[data-move="${faded[0]!.id}"]`).click();
      await expect(page.getByTestId("animation-fade-out")).toHaveAttribute("aria-checked", "true");
      await shot(page, `${mode}-fade-selected`);
      await page.getByTestId("animation-fade-in").click();
      await expect.poll(async () => (await movesOf(page)).find((m) => m.id === faded[0]!.id)).toMatchObject({ hidden: false });
      await page.getByTestId("animation-fade-out").click();
      await expect.poll(async () => (await movesOf(page)).find((m) => m.id === faded[0]!.id)).toMatchObject({ hidden: true });

      // All of it is one animation; the model is as it was.
      expect((await movesOf(page)).map((m) => m.kind).sort()).toEqual(["explode", "explode", "fade", "joint", "joint", "joint", "joint", "text", "turntable", "view"]);
      expect(await modelOf(page)).toEqual(model);
      await page.keyboard.press("Escape");
      await seek(page, 800);
      await shot(page, `${mode}-finished`);

      // The trail of the door: only drawn, nothing to take hold of.
      await page.getByTestId("animation-to-start").click();
      await page.getByTestId("animation-trail").check();
      await expect(status(page)).toContainText("Der Weg von");
      await clickAt(page, DOOR);
      const trail = page.getByTestId("animation-trail-view");
      await expect(trail).toHaveAttribute("data-part", "t1");
      await expect(trail).toHaveAttribute("data-shown", "");
      await expect(page.getByTestId("animation-trail-path")).toHaveAttribute("d", /^M.+L/);
      expect(await trail.locator("circle, rect, ellipse").count()).toBe(0);
      expect(await trail.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
      await shot(page, `${mode}-trail`);
      await page.getByTestId("animation-trail").uncheck();
      await expect(trail).toHaveCount(0);

      // The tree: rename with F2, copy, delete with the program's own question.
      const rows = page.locator('[data-testid^="tree-row-animation:"]');
      await expect(rows).toHaveCount(1);
      await rows.first().focus();
      await page.keyboard.press("F2");
      await page.getByTestId("animation-rename").fill("Tür und Schublade");
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await snapshot(page)).animations?.[0]?.name).toBe("Tür und Schublade");
      await rows.first().hover();
      await page.getByTestId("animation-action-duplicate").click();
      await expect(rows).toHaveCount(2);
      await rows.nth(1).focus();
      await page.keyboard.press("Delete");
      await expect(page.getByRole("alertdialog")).toContainText("löschen?");
      await shot(page, `${mode}-delete-question`);
      await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
      await expect(rows).toHaveCount(1);

      // Leaving with a part chosen: nothing is chosen in the design workspace, so no bar of its connection opens there.
      await seek(page, 0);
      await clickAt(page, DOOR);
      await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
      await choose(page, "design");
      await expect(page.getByTestId("joint-bar")).toHaveCount(0);
      expect(await modelOf(page)).toEqual(model);
      await expect(page.getByTestId("tree-row-animations")).toBeVisible();
      await expect(page.locator('[data-testid^="tree-row-animation:"]')).toHaveCount(1);
      await frame(page);
      await shot(page, `${mode}-design-tree`);

      // A double-click in the design workspace opens it.
      await page.locator('[data-testid^="tree-row-animation:"]').first().dblclick();
      await expect(page.getByTestId("workspace-button")).toHaveAttribute("data-workspace", "animation");
      await expect(page.getByTestId("animation-badge-name")).toHaveText("Tür und Schublade");

      // Saved, closed and opened again.
      const before = (await snapshot(page)).animations;
      const path = files.path(`vorlagen-${mode}.hcube`);
      await files.answerSave(path);
      await page.keyboard.press("Control+s");
      await expect.poll(async () => (await files.calls()).length).toBe(1);
      await expect.poll(() => existsSync(path)).toBe(true);
      await page.getByTestId("file-menu-button").click();
      await page.getByTestId("file-menu-new").click();
      await expect.poll(async () => (await snapshot(page)).animations ?? []).toEqual([]);
      await files.answerOpen(path);
      await page.getByTestId("file-menu-button").click();
      await page.getByTestId("file-menu-open").click();
      await expect.poll(async () => (await snapshot(page)).animations).toEqual(before);
      expect(app.errors).toEqual([]);
    });
  }

  test("without limits the door opens a quarter turn and the drawer two thirds of its length, staying in the carcass", async ({ app }) => {
    test.setTimeout(300_000);
    const page = await open(app);
    const { door, drawer } = await connectCabinet(page);
    await page.keyboard.press("Escape");
    await choose(page, "animation");
    await clickAt(page, DOOR);
    await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", door);
    expect((await insert(page, "animOpenClose", 2))[0]).toMatchObject({ joint: door, to: 90 });
    await page.keyboard.press("Escape");
    await seek(page, 0);
    await clickAt(page, DRAWER);
    await expect(page.getByTestId("joint-bar")).toHaveAttribute("data-joint", drawer);
    const slid = (await insert(page, "animOpenClose", 2))[0] as Extract<AnimationMove, { kind: "joint" }>;
    // How deep the drawer and the carcass are (front to back is y), from the built bodies.
    const depths = await page.evaluate(() => {
      const hooks = (window as unknown as { __halfcube: { model: { document: { getSnapshot(): HalfCubeDocument }; getModelView(): { bodies: { id: string; bbox: { min: { y: number }; max: { y: number } } }[] } } } }).__halfcube.model;
      const doc = hooks.document.getSnapshot();
      const boxes = hooks.getModelView().bodies;
      const span = (component: string) => {
        const own = doc.components.find((c) => c.id === component)!.bodies.map((b) => boxes.find((x) => x.id === b.id)!.bbox);
        return { front: Math.min(...own.map((b) => b.min.y)), back: Math.max(...own.map((b) => b.max.y)) };
      };
      return { drawer: span("n3"), carcass: span("n1") };
    });
    const length = depths.drawer.back - depths.drawer.front;
    expect(slid.to).toBe(Math.round((length * 2) / 3));
    // Open, its back is still well behind the front of the carcass.
    expect(depths.drawer.back - slid.to - depths.carcass.front).toBeGreaterThan(length / 5);
    await page.keyboard.press("Escape");
    await frame(page);
    await seek(page, 1500);
    await shot(page, "light-without-limits");
    expect(app.errors).toEqual([]);
  });

  for (const lang of ["de", "en", "es", "fr", "it", "ru"]) {
    test(`the tools and the fields of a chosen movement fit at 960 px (${lang})`, async ({ app }) => {
      test.setTimeout(300_000);
      const page = await open(app, { lang, size: { width: 960, height: 640 } });
      expect((await run(page, "view.add", { name: "A long name of a saved view", pose: { target: { x: 0, y: 0, z: 0 }, eye: { x: 500, y: -500, z: 500 }, up: { x: 0, y: 0, z: 1 }, projection: "perspective", orthoHeight: 100 } })).ok).toBe(true);
      const view = (await snapshot(page)).views![0]!.id;
      await choose(page, "animation");
      const made = await run(page, "animation.create", {
        name: "Animation 1",
        moves: [
          { kind: "text", text: "Ein langer Satz, der erklärt, was die Tür hier gerade macht", start: 0, duration: 2500 },
          { kind: "fade", target: "s1", hidden: true, start: 3000, duration: 1000 },
          { kind: "view", target: view, start: 5000, duration: 1500 },
          { kind: "turntable", by: 360, start: 7000, duration: 3000 },
        ],
      });
      expect(made.ok).toBe(true);
      await expect(page.getByTestId("animation-bar")).toHaveCount(4);
      await shot(page, `960-${lang}-nothing`);
      /** The head of the timeline is one line of 43 px and nothing in it reaches out of it. */
      const fits = () =>
        page.getByTestId("animation-timeline").evaluate((timeline) => {
          const head = timeline.firstElementChild!;
          const box = head.getBoundingClientRect();
          const out = [...head.querySelectorAll<HTMLElement>("button, input, label")].filter((el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && (r.right > box.right + 0.5 || r.left < box.left - 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5);
          });
          return { height: Math.round(box.height), out: out.map((el) => el.outerHTML.slice(0, 80)) };
        });
      expect(await fits()).toEqual({ height: 43, out: [] });
      const kinds = ["text", "fade", "view", "turntable"];
      for (const [i, kind] of kinds.entries()) {
        await page.getByTestId("animation-bar").nth(i).click();
        await expect(page.getByTestId("animation-move-fields")).toBeVisible();
        expect(await fits()).toEqual({ height: 43, out: [] });
        await shot(page, `960-${lang}-${kind}`);
      }
      expect(app.errors).toEqual([]);
    });
  }
});
