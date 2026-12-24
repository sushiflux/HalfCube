// The exploded view in the real program, on both graphics paths: the button in the view bar with its panel, every board of the bedside cabinet comes free of its
// neighbours, the document stays as it is, the arrows of a chosen part or body save an offset in one undo step and take along what hangs on it, the guide lines,
// "Zurücksetzen", the order of Esc, and that the view goes together as soon as something works with the real places. The offsets are kept through Save and Open.
import type { Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { AppUnderTest } from "../support/fixtures.ts";
import { client, connectCabinet, snapshot } from "../support/connected-cabinet.ts";
import { expect, test } from "../support/files.ts";
import { bodiesBuilt, boxOn, documentWith, look, openScene, picture, renderers, type Renderer, type V3 } from "../support/inspect.ts";
import { NIGHTSTAND_BODIES, nightstand } from "../support/manual-device.ts";
import { restImageDone } from "../support/manual-shots.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";

const SHOTS = process.env.HALFCUBE_EXPLODE_SHOTS;
interface Node {
  id: string;
  kind: "part" | "body";
  bounds: { min: number[]; max: number[] };
}
interface Hooks {
  __halfcube: {
    explosion: { scene(): { nodes: Map<string, Node>; bodies: { id: string; node: string }[] } | null; displacementOf(id: string): number[]; get(): { on: boolean; t: number }; slideTo(t: number): void };
    model: { getModelView(): { revision: number }; document: { undo(): boolean }; commands: { run(id: string, params: object): Promise<{ ok: boolean }> } };
  };
}
const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");
const FRONT_RIGHT: V3 = [0.55, -1, 0.45];

async function open(app: AppUnderTest, renderer: Renderer, o: { mode?: "light" | "dark"; doc?: HalfCubeDocument; bodies?: number } = {}): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), o.doc ?? nightstand("de"), o.bodies ?? NIGHTSTAND_BODIES, { lang: "de", scale: 1, renderer, mode: o.mode ?? "light", size: { width: 1600, height: 1000 } });
  await look(page, [-200, -250, 300], FRONT_RIGHT, 1900);
  return page;
}
const undo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.undo());
const run = (page: Page, id: string, params: object) => page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await restImageDone(page);
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** The box of everything in the exploded view where it is drawn now, by id. */
const boxes = (page: Page): Promise<Record<string, { kind: string; min: V3; max: V3; by: V3 }>> =>
  page.evaluate(() => {
    const view = (window as unknown as Hooks).__halfcube.explosion;
    return Object.fromEntries(
      [...view.scene()!.nodes].map(([id, n]) => {
        const by = view.displacementOf(id);
        return [id, { kind: n.kind, min: n.bounds.min.map((v, i) => v + by[i]!), max: n.bounds.max.map((v, i) => v + by[i]!), by }];
      }),
    ) as never;
  });
type Box = { min: V3; max: V3 };
const gap = (a: Box, b: Box): number => Math.max(...[0, 1, 2].map((i) => Math.max(a.min[i]! - b.max[i]!, b.min[i]! - a.max[i]!)));
const middle = (b: Box): V3 => [0, 1, 2].map((i) => (b.min[i]! + b.max[i]!) / 2) as unknown as V3;

async function explode(page: Page): Promise<void> {
  await page.getByTestId("nav-explode").click();
  await expect(page.getByTestId("explode-panel")).toBeVisible();
  await expect(page.getByTestId("explode-slider")).toHaveAttribute("aria-valuenow", "100");
}
/** Clicks what is drawn at a point of the exploded view. */
async function clickOn(page: Page, p: V3): Promise<void> {
  const c = await client(page, p);
  await page.mouse.move(c.x, c.y, { steps: 2 });
  await page.mouse.click(c.x, c.y);
}
/** Pulls an arrow of what is chosen by a number of pixels along its own direction. */
async function pull(page: Page, id: string, axis: 0 | 1 | 2, px: number, during?: () => Promise<void>): Promise<void> {
  const start = middle((await boxes(page))[id]!);
  const a = await client(page, start);
  const b = await client(page, start.map((v, i) => (i === axis ? v + 50 : v)) as unknown as V3);
  const n = Math.hypot(b.x - a.x, b.y - a.y);
  const at = (d: number) => ({ x: a.x + ((b.x - a.x) / n) * d, y: a.y + ((b.y - a.y) / n) * d });
  await page.mouse.move(at(70).x, at(70).y, { steps: 3 });
  await page.mouse.down();
  await page.mouse.move(at(70 + px).x, at(70 + px).y, { steps: 8 });
  await during?.();
  await page.mouse.up();
}
const handles = (page: Page) => page.getByTestId("explode-handles");

test.describe("the exploded view", () => {
  for (const renderer of renderers) {
    test.describe(label(renderer), () => {
      test("the slider takes every board off its neighbours and changes nothing in the document; the lines, the depth and closing", async ({ app }) => {
        test.setTimeout(240_000);
        const page = await open(app, renderer);
        await connectCabinet(page);
        await look(page, [0, -200, 330], FRONT_RIGHT, 3200);
        const before = await snapshot(page);
        await explode(page);
        await expect(page.getByTestId("nav-explode")).toHaveAttribute("aria-pressed", "true");
        await expect(page.getByTestId("status-explode")).toHaveText("Explosion 100 % · nur Ansicht");
        await shot(page, `${renderer}-1-open`);

        const apart = await boxes(page);
        const bodies = Object.entries(apart).filter(([, b]) => b.kind === "body");
        expect(bodies).toHaveLength(NIGHTSTAND_BODIES);
        const touching: string[] = [];
        for (const [i, [a, boxA]] of bodies.entries()) for (const [b, boxB] of bodies.slice(i + 1)) if (gap(boxA, boxB) < 5) touching.push(`${a} ${b}`);
        expect(touching).toEqual([]);
        // The carcass is held: as a whole it stays, its boards do not. The door comes off to the front, not up along its hinge.
        expect(apart["k1"]!.by).toEqual([0, 0, 0]);
        expect(Math.hypot(...apart["b7@k1"]!.by)).toBeGreaterThan(50);
        expect(apart["t1"]!.by[1]).toBeLessThan(-150);
        expect(Math.abs(apart["t1"]!.by[2])).toBeLessThan(1);
        expect(apart["s1"]!.by[1]).toBeLessThan(-150);
        // The handles go with their fronts and straight off them, with a gap to see.
        for (const [handle, front] of [["b9@t1", "b8@t1"], ["b15@s1", "b10@s1"]] as const) {
          const off = apart[handle]!.by.map((v, i) => v - apart[front]!.by[i]!);
          expect(Math.abs(off[0]!) + Math.abs(off[2]!)).toBeLessThan(1e-6);
          expect(front && apart[front]!.min[1] - apart[handle]!.max[1]).toBeGreaterThan(50);
        }

        // Half way, with the keys, with a typed value, and what is no value.
        const slider = page.getByTestId("explode-slider");
        await slider.focus();
        await page.keyboard.press("ArrowLeft");
        await expect(slider).toHaveAttribute("aria-valuenow", "95");
        const field = page.getByTestId("explode-percent");
        await field.click();
        await page.keyboard.type("50");
        await page.keyboard.press("Enter");
        await expect(slider).toHaveAttribute("aria-valuenow", "50");
        expect((await boxes(page))["t1"]!.by[1]).toBeCloseTo(apart["t1"]!.by[1] / 2, 6);
        const room = await page.getByTestId("explode-panel").boundingBox();
        await field.click();
        await page.keyboard.type("120");
        await expect(page.getByTestId("explode-note")).toHaveText("Geht nur von 0 bis 100 %.");
        await expect(field).toHaveAttribute("aria-invalid", "true");
        expect(await page.getByTestId("explode-panel").boundingBox()).toEqual(room);
        await page.keyboard.press("Escape");
        await expect(slider).toHaveAttribute("aria-valuenow", "50");
        await expect(page.getByTestId("explode-panel")).toBeVisible();
        await expect(page.getByTestId("explode-note")).toHaveCount(0);

        // The dashed lines: there from the start, and gone with the box.
        const box = page.getByTestId("explode-lines");
        await expect(box).toBeChecked();
        const withLines = (await picture(page)).image.data;
        await box.uncheck();
        const without = (await picture(page)).image.data;
        let changed = 0;
        for (let i = 0; i < withLines.length; i += 4) if (Math.abs(withLines[i]! - without[i]!) > 40) changed++;
        expect(changed).toBeGreaterThan(300);
        await box.check();

        // One level: the carcass, the door and the drawer as wholes.
        await page.getByTestId("explode-depth-one").click();
        const whole = await boxes(page);
        expect(Object.values(whole).every((b) => b.kind === "part")).toBe(true);
        await shot(page, `${renderer}-2-one-level`);
        await page.getByTestId("explode-depth-all").click();

        // A second click pushes everything together, and the next one opens where the slider stood.
        await page.getByTestId("nav-explode").click();
        await expect(page.getByTestId("explode-panel")).toHaveCount(0);
        await page.getByTestId("nav-explode").click();
        await expect(slider).toHaveAttribute("aria-valuenow", "50");
        expect(await snapshot(page)).toEqual(before);

        // A function works with the real places: the view goes together before it starts.
        await page.getByTestId("tool-measure").click();
        await expect(page.getByTestId("explode-panel")).toHaveCount(0);
        await expect(page.getByTestId("nav-explode")).toHaveAttribute("aria-disabled", "true");
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("nav-explode")).not.toHaveAttribute("aria-disabled", "true");
        expect(await snapshot(page)).toEqual(before);
        expect(app.errors).toEqual([]);
      });

      test("the arrows pull a part and a single body, take along what hangs on it, each in one undo step; reset, Esc, Save and Open", async ({ app, files }) => {
        test.setTimeout(240_000);
        const page = await open(app, renderer);
        await connectCabinet(page);
        await look(page, [0, -200, 330], FRONT_RIGHT, 3200);
        await explode(page);
        const before = await snapshot(page);

        // The door: one click chooses the part, the arrows are at its middle.
        const door = middle((await boxes(page))["b8@t1"]!);
        await clickOn(page, [door[0] + 60, door[1] - 9, door[2] - 100]);
        await expect(handles(page)).toHaveAttribute("data-node", "t1");
        await expect(handles(page)).toHaveAttribute("data-shown", "true");
        const at = (await boxes(page))["t1"]!.by;
        await pull(page, "t1", 0, 60, async () => {
          await expect(page.getByTestId("explode-offset").getByRole("textbox")).toHaveValue(/^\+\d+/);
          await shot(page, `${renderer}-3-pull`);
        });
        await expect.poll(async () => (await snapshot(page)).occurrences!.find((o) => o.id === "t1")!.explode?.x).toBeGreaterThan(20);
        const pulled = await snapshot(page);
        const offset = pulled.occurrences!.find((o) => o.id === "t1")!.explode!;
        expect(offset).toMatchObject({ y: 0, z: 0 });
        expect(offset.x % 5).toBe(0);
        expect(pulled.format).toBe(7);
        // Its place in the document is the one it had, only the offset is new; the view shows it, with everything of the door.
        expect({ ...pulled.occurrences!.find((o) => o.id === "t1")!, explode: undefined }).toEqual({ ...before.occurrences!.find((o) => o.id === "t1")!, explode: undefined });
        const moved = await boxes(page);
        expect(moved["t1"]!.by[0] - at[0]).toBeCloseTo(offset.x, 6);
        await expect(page.getByTestId("explode-panel")).toBeVisible();
        await expect(page.getByTestId("status-notice")).toContainText("„Tür“ von Hand weitergezogen");
        expect(await undo(page)).toBe(true);
        expect(await snapshot(page)).toEqual(before);
        await expect(page.getByTestId("explode-panel")).toBeVisible();
        expect((await boxes(page))["t1"]!.by).toEqual(at);

        // The carcass is held and has no arrows; a second click on it takes the board under the pointer.
        const top = (await boxes(page))["b7@k1"]!;
        await clickOn(page, [middle(top)[0], middle(top)[1], top.max[2]]);
        await expect(handles(page)).toHaveAttribute("data-shown", "false");
        await expect(page.getByTestId("status-notice")).toContainText("„Korpus“ ist fest und bleibt stehen");
        await clickOn(page, [middle(top)[0], middle(top)[1], top.max[2]]);
        await expect(handles(page)).toHaveAttribute("data-node", "b7@k1");
        await pull(page, "b7@k1", 2, 40);
        await expect.poll(async () => (await snapshot(page)).components.flatMap((c) => c.bodies).find((b) => b.id === "b7")!.explode?.z).toBeGreaterThan(10);

        // Not held any more: the door and the drawer hang on the carcass and come along with it.
        expect((await run(page, "occurrence.setFixed", { occurrence: "k1", fixed: false })).ok).toBe(true);
        await expect(page.getByTestId("explode-panel")).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(handles(page)).toHaveAttribute("data-shown", "false");
        await expect(page.getByTestId("explode-panel")).toBeVisible();
        const free = await boxes(page);
        const again = free["b7@k1"]!;
        await clickOn(page, [middle(again)[0], middle(again)[1], again.max[2]]);
        await expect(handles(page)).toHaveAttribute("data-node", "k1");
        await pull(page, "k1", 0, -50);
        await expect.poll(async () => (await snapshot(page)).occurrences!.find((o) => o.id === "k1")!.explode?.x).toBeLessThan(-20);
        await expect(page.getByTestId("status-notice")).toContainText("Was daran hängt, geht mit.");
        const along = await boxes(page);
        const by = along["k1"]!.by[0] - free["k1"]!.by[0];
        expect(by).toBeLessThan(-20);
        for (const id of ["t1", "s1"]) expect(along[id]!.by[0] - free[id]!.by[0]).toBeCloseTo(by, 6);

        // Kept in the file; opened again the view is together, and the offsets show as soon as it is opened.
        const target = files.path("nachttisch-explosion.hcube");
        await files.answerSave(target);
        await page.keyboard.press("Control+s");
        await expect(page.getByTestId("document-name")).toHaveText("nachttisch-explosion.hcube");
        const saved = await snapshot(page);
        await page.getByTestId("file-menu-button").click();
        await page.getByTestId("file-menu-new").click();
        await expect(page.getByTestId("document-name")).toHaveText("Unbenannt");
        await expect(page.getByTestId("explode-panel")).toHaveCount(0);
        await files.answerOpen(target);
        await page.keyboard.press("Control+o");
        await expect(page.getByTestId("document-name")).toHaveText("nachttisch-explosion.hcube");
        await bodiesBuilt(page, NIGHTSTAND_BODIES);
        const opened = await snapshot(page);
        expect(opened.occurrences).toEqual(saved.occurrences);
        expect(opened.components).toEqual(saved.components);
        await explode(page);
        expect((await boxes(page))["k1"]!.by[0]).toBeCloseTo(along["k1"]!.by[0], 6);

        // Reset: every offset goes in one step, and the format is the one it had before.
        await page.getByTestId("explode-reset").click();
        await expect.poll(async () => JSON.stringify(await snapshot(page))).not.toContain('"explode"');
        expect((await snapshot(page)).format).toBe(6);
        await expect(page.getByTestId("explode-reset")).toHaveAttribute("aria-disabled", "true");
        expect(await undo(page)).toBe(true);
        expect((await snapshot(page)).occurrences).toEqual(saved.occurrences);
        // Nothing chosen: Esc closes the view.
        await page.keyboard.press("Escape");
        await expect(page.getByTestId("explode-panel")).toHaveCount(0);
        expect(app.errors).toEqual([]);
      });
    });
  }

  test("a document without components: 300 bodies follow the slider without a new model, and one body has arrows of its own", async ({ app }) => {
    test.setTimeout(240_000);
    const COUNT = 300;
    const steps = Array.from({ length: COUNT }, (_, i) => boxOn(`f${i + 1}`, `Klotz ${i + 1}`, [(i % 10) * 12, Math.floor(i / 10) * 12], [10, 10, 10], { body: `b${i + 1}` }));
    const doc = documentWith(steps, steps.map((_, i) => ({ id: `b${i + 1}`, name: `Klotz ${i + 1}`, createdBy: `f${i + 1}` })));
    const page = await open(app, "auto", { doc, bodies: COUNT });
    await look(page, [54, 174, 0], [0.4, -0.5, 1], 900);
    const before = await snapshot(page);
    await explode(page);
    // Only one level: there is nothing to choose.
    await expect(page.getByTestId("explode-depth-one")).toHaveCount(0);
    const times = await page.evaluate(async () => {
      const { explosion, model } = (window as unknown as Hooks).__halfcube;
      const revision = model.getModelView().revision;
      const [calls, frames]: [number[], number[]] = [[], []];
      for (let i = 0; i <= 60; i++) {
        const start = performance.now();
        explosion.slideTo(i / 60);
        calls.push(performance.now() - start);
        await new Promise((done) => requestAnimationFrame(done));
        frames.push(performance.now() - start);
      }
      const middleOf = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]!;
      return { call: middleOf(calls), callMax: Math.max(...calls), frame: middleOf(frames), frameMax: Math.max(...frames), rebuilt: model.getModelView().revision - revision };
    });
    console.info(`explosion of ${COUNT} bodies, ms per slider position: call ${times.call.toFixed(2)} (max ${times.callMax.toFixed(2)}), from one picture to the next ${times.frame.toFixed(2)} (max ${times.frameMax.toFixed(2)})`);
    expect(times.rebuilt).toBe(0);
    expect(times.call).toBeLessThan(16);
    expect(await snapshot(page)).toEqual(before);
    const last = (await boxes(page))["b300"]!;
    await clickOn(page, [middle(last)[0], middle(last)[1], last.max[2]]);
    await expect(handles(page)).toHaveAttribute("data-node", "b300");
    await pull(page, "b300", 0, 60);
    await expect.poll(async () => (await snapshot(page)).components[0]!.bodies.find((b) => b.id === "b300")!.explode?.x).toBeGreaterThan(5);
    await shot(page, "300-bodies");
    await page.getByTestId("explode-reset").click();
    await expect.poll(() => snapshot(page)).toEqual(before);
    expect(app.errors).toEqual([]);
  });

  test("the origin with its planes and axes is not drawn while something is apart, and its eyes stay as they are", async ({ app }) => {
    test.setTimeout(180_000);
    const page = await open(app, "auto");
    const eye = page.getByTestId("tree-row-origin");
    const before = await snapshot(page);
    const hide = (hidden: boolean) => run(page, "origin.setHidden", { part: "origin", hidden });
    const differing = async (): Promise<number> => {
      const shown = (await picture(page)).image.data;
      expect((await hide(true)).ok).toBe(true);
      const without = (await picture(page)).image.data;
      expect((await hide(false)).ok).toBe(true);
      let changed = 0;
      for (let i = 0; i < shown.length; i += 4) if ([0, 1, 2].some((k) => Math.abs(shown[i + k]! - without[i + k]!) > 6)) changed++;
      return changed;
    };
    const rest = await differing();
    expect(rest).toBeGreaterThan(1000);
    const row = await eye.innerHTML();
    await explode(page);
    expect(await differing()).toBeLessThan(50);
    expect(await eye.innerHTML()).toBe(row);
    // At 0 everything is in its place, and so is the origin; closed as well.
    await page.getByTestId("explode-slider").focus();
    await page.keyboard.press("Home");
    await expect(page.getByTestId("explode-slider")).toHaveAttribute("aria-valuenow", "0");
    expect(await differing()).toBeGreaterThan(1000);
    await page.getByTestId("nav-explode").click();
    await expect(page.getByTestId("explode-panel")).toHaveCount(0);
    expect(await differing()).toBe(rest);
    expect(await snapshot(page)).toEqual(before);
    expect(app.errors).toEqual([]);
  });

  test("in the dark theme the panel, the arrows and the lines stand out from the view", async ({ app }) => {
    test.setTimeout(180_000);
    const page = await open(app, "auto", { mode: "dark" });
    await connectCabinet(page);
    await look(page, [0, -200, 330], FRONT_RIGHT, 3200);
    await explode(page);
    const door = middle((await boxes(page))["b8@t1"]!);
    await clickOn(page, [door[0] + 60, door[1] - 9, door[2] - 100]);
    await expect(handles(page)).toHaveAttribute("data-shown", "true");
    await page.mouse.move(5, 995);
    await shot(page, "dark-open");
    expect(app.errors).toEqual([]);
  });
});
