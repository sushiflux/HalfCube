// A section together with every other analysis, in the real program on both graphics backends: a section of one component leaves the analysis of the bodies of the
// other component exactly as it is, and removes it with the hidden half of its own; a section of all bodies does that on both sides. Also what else belongs to a
// body (a thread, the preview of a dialog), the open cut one looks into, the marks of touching bodies, the lines and numbers of a mesh on another monitor, the
// labels of the axes beside a text card, and the arrow of the plane, which leaves a typed offset alone when it is only clicked.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { DRAFT_COLOURS } from "../../../app/src/theme/analysis-scales.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { keepDifference } from "../support/difference.ts";
import { expect, test } from "../support/files.ts";
import { backendLabel, bodiesBuilt, boxOn, boxTriangles, colourAt, command, cylinderOn, documentWith, idle, info, look, massScene, openScene, picture, renderers, stlBinary, withoutOrigin, writeMesh, type Shot, type V3 } from "../support/inspect.ts";
import { colourDistance, encodePng, hexToRgb, pixelAt } from "../support/png.ts";
import { clientOf, type Hooks } from "../support/section.ts";
import { openImport, runImport } from "../support/import.ts";
import { openTool } from "../support/tools.ts";

const FRONT: V3 = [0.45, -0.75, 0.55];
/** The pictures of this spec are kept here when the folder is set (a look at them by a person). */
const shotDir = process.env.HALFCUBE_REVIEW_SHOTS ?? "";
const keep = (name: string, shot: Shot) => {
  if (!shotDir) return;
  mkdirSync(shotDir, { recursive: true });
  writeFileSync(join(shotDir, `${name}.png`), encodePng(shot.image));
};

/** How far the second component is from the first one. */
const APART = 130;

/** The same three bodies in two components beside each other, both below the top one (a section of a component covers the ones below it too): a box (x -20 to 20), a lid that overlaps it (x 10 to 50) and a pin through the box. */
function twoComponents(): HalfCubeDocument {
  const group = (n: number, component: string, x: number) =>
    [
      boxOn(`f${n}`, `Box ${component}`, [x, 0], [40, 40, 20], { body: `b${n}` }),
      boxOn(`f${n + 1}`, `Lid ${component}`, [x + 30, 0], [40, 40, 20], { body: `b${n + 1}` }),
      cylinderOn(`f${n + 2}`, `Pin ${component}`, [x - 8, 0], 12, 34, { body: `b${n + 2}` }),
    ].map((step) => ({ ...step, component }));
  const doc = documentWith([...group(1, "c1", 0), ...group(4, "c2", APART)], []);
  const bodies = (n: number, component: string) => ["Box", "Lid", "Pin"].map((name, i) => ({ id: `b${n + i}`, name: `${name} ${component}`, createdBy: `f${n + i}`, visible: true }));
  return { ...doc, components: [doc.components[0]!, { id: "c1", name: "First", bodies: bodies(1, "c1") }, { id: "c2", name: "Second", bodies: bodies(4, "c2") }] };
}

const all = { kind: "allBodies" };
const ofFirst = { kind: "component", component: "c1" };

const add = async (page: Page, kind: string, target: unknown, settings?: Record<string, unknown>): Promise<string> => {
  const result = await command(page, "analysis.add", { kind, target, ...(settings ? { settings } : {}) });
  return (result.analysis as { id: string }).id;
};
/** A section at y = 0 that hides the front (the side of -y). */
const addCut = (page: Page, target: unknown, settings: Record<string, unknown> = {}) => add(page, "section", target, { plane: { kind: "originPlane", plane: "xz" }, offset: 0, ...settings });
const show = (page: Page, id: string, visible: boolean) => command(page, "analysis.setVisible", { id, visible });

/** Waits until the analysis is drawn (`surfaces`: so many coloured bodies of it) and nothing of it changes any more. */
async function drawn(page: Page, surfaces = 0): Promise<void> {
  let last = "";
  await expect
    .poll(
      async () => {
        const i = await info(page);
        const now = JSON.stringify(i);
        const same = now === last && i.surfaces >= surfaces && (i.surfaces > 0 || i.combSegments > 0 || Object.keys(i.parts ?? {}).length > 0);
        last = now;
        return same;
      },
      { intervals: [300, 300, 300, 500], timeout: 30_000 },
    )
    .toBe(true);
  await idle(page);
}

/** The edges of two bodies, for a comb that stands on one body of each component. */
const ringEdges = (page: Page) =>
  page.evaluate(() => {
    const { bodies } = (window as unknown as { __halfcube: { model: { getModelView(): { bodies: { id: string; edges: { name: string }[] }[] } } } }).__halfcube.model.getModelView();
    return bodies.filter((b) => b.id === "b3" || b.id === "b6").flatMap((b) => b.edges.map((e) => ({ body: b.id, edge: e.name })));
  });

/** The pixels of the rectangle round some points of the world that differ by more than `tolerance`. */
async function differs(page: Page, a: Shot, b: Shot, corners: readonly V3[], tolerance = 10): Promise<number> {
  const at = (await Promise.all(corners.map((c) => clientOf(page, c)))).map((c) => a.at(c));
  const [x0, x1] = [Math.min(...at.map((p) => p.x)) - 6, Math.max(...at.map((p) => p.x)) + 6], [y0, y1] = [Math.min(...at.map((p) => p.y)) - 6, Math.max(...at.map((p) => p.y)) + 6];
  let n = 0;
  for (let y = Math.ceil(y0); y < y1; y++) for (let x = Math.ceil(x0); x < x1; x++) if (colourDistance(pixelAt(a.image, x, y), pixelAt(b.image, x, y)) > tolerance) n++;
  return n;
}
/** Two pictures are the same round some points of the world, but for a few pixels of an edge; else both and their difference are kept with the result. */
async function expectSame(page: Page, a: Shot, b: Shot, corners: readonly V3[], what: string, most = 20): Promise<void> {
  const n = await differs(page, a, b, corners);
  if (n > most) await keepDifference(a.image, b.image);
  expect(n, `pixels that differ: ${what}`).toBeLessThanOrEqual(most);
}
const cornersOf = (x: number, y: readonly [number, number] = [-20, 20]): V3[] => [x - 20, x + 50].flatMap((cx) => y.flatMap((cy) => [0, 34].map((cz): V3 => [cx, cy, cz])));

/** Places of the front face of a group that is cut away, with nothing of the shown half behind them. */
async function emptied(page: Page, x: number): Promise<{ x: number; y: number }[]> {
  const out: { x: number; y: number }[] = [];
  for (let dx = -18; dx <= 48; dx += 2) {
    for (const z of [0.5, 1.5, 3, 5]) {
      const c = await clientOf(page, [x + dx, -20, z]);
      const empty = await page.evaluate(([cx, cy]) => {
        const vp = (window as unknown as Hooks).__halfcube.viewport;
        const over = document.elementsFromPoint(cx, cy).some((e) => e.closest("[data-overlay]") !== null);
        return !over && [-3, 0, 3].every((ox) => [-3, 0, 3].every((oy) => vp.surfaceAt(cx + ox, cy + oy) === null));
      }, [c.x, c.y] as const);
      if (empty) out.push(c);
    }
  }
  return out;
}
const differingAt = (a: Shot, b: Shot, places: readonly { x: number; y: number }[]): number => places.filter((c) => { const p = a.at(c); return colourDistance(pixelAt(a.image, p.x, p.y), pixelAt(b.image, p.x, p.y)) > 10; }).length;

const coloured = ["zebra", "curvatureMap", "draft", "minRadius", "environmentMap", "accessibility"];
const kinds = ["zebra", "curvatureMap", "curvatureComb", "draft", "minRadius", "environmentMap", "isocurves", "accessibility", "interference", "centerOfMass"] as const;

for (const renderer of renderers) {
  test.describe(backendLabel(renderer), () => {
    test.beforeEach(() => test.setTimeout(180_000));
    test.afterEach(({ app }) => expect(app.errors).toEqual([]));

    for (const kind of kinds) {
      test(`${kind}: a section of one component leaves the other one as it is, a section of all bodies cuts both`, async ({ app }) => {
        const { page } = app;
        await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
        await withoutOrigin(page);
        await look(page, [82, 0, 0], FRONT, 340);
        const surfaces = coloured.includes(kind) ? 6 : 0;
        const id = await add(page, kind, kind === "curvatureComb" ? { kind: "edges", edges: await ringEdges(page) } : all);
        await drawn(page, surfaces);
        const whole = await picture(page);

        const cut = await addCut(page, ofFirst);
        await drawn(page, surfaces);
        const one = await picture(page);
        keep(`${kind}-komponente-${renderer}`, one);
        // A centre of mass stands before everything with its card, which may reach over to the other side; its own places are checked below.
        if (kind !== "centerOfMass") await expectSame(page, whole, one, cornersOf(APART), "the other component, without and with the section");
        await show(page, id, false);
        await idle(page);
        const oneWithout = await picture(page);
        const left = await emptied(page, 0);
        expect(left.length, "places of the removed half").toBeGreaterThan(20);
        if (kind === "centerOfMass") {
          // The marks are no places on a body: they stay.
          expect(await differs(page, one, oneWithout, [[-2, 0, 10], [32, 0, 10]], 40), "the marks of the cut bodies").toBeGreaterThan(40);
        } else {
          expect(differingAt(one, oneWithout, left), "places of the removed half where the analysis is still drawn").toBe(0);
          expect(await differs(page, one, oneWithout, cornersOf(0, [0, 20])), "pixels of the shown half that the analysis changes").toBeGreaterThan(40);
        }
        expect(await differs(page, one, oneWithout, cornersOf(APART)), "pixels of the other component that the analysis changes").toBeGreaterThan(40);

        await show(page, id, true);
        await command(page, "analysis.setTarget", { id: cut, target: all });
        await drawn(page, surfaces);
        const both = await picture(page);
        keep(`${kind}-alle-${renderer}`, both);
        await show(page, id, false);
        await idle(page);
        const bothWithout = await picture(page);
        if (kind === "centerOfMass") return;
        for (const x of [0, APART]) {
          const places = await emptied(page, x);
          expect(places.length, `places of the removed half at ${x}`).toBeGreaterThan(20);
          expect(differingAt(both, bothWithout, places), `places of the removed half at ${x} where the analysis is still drawn`).toBe(0);
          expect(await differs(page, both, bothWithout, cornersOf(x, [0, 20])), `pixels of the shown half at ${x} that the analysis changes`).toBeGreaterThan(40);
        }
      });
    }

    test("an overlap is closed at the plane in its own stripes", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
      await withoutOrigin(page);
      await add(page, "interference", all);
      await addCut(page, ofFirst);
      await drawn(page);
      expect((await info(page)).parts?.volumes?.endTriangles).toBeGreaterThanOrEqual(4);
      await look(page, [10, 0, 10], [0.1, -1, 0.2], 130);
      const shot = await picture(page);
      keep(`ueberlappung-schnittflaeche-${renderer}`, shot);
      // On the plane, in the middle of the overlap of box and lid (x 10 to 20, z 0 to 20): the red of the stripes; beside it none.
      const red = async (at: V3) => {
        const c = shot.at(await clientOf(page, at));
        let most = 0;
        for (let dx = -16; dx <= 16; dx += 2) for (let dy = -16; dy <= 16; dy += 2) most = Math.max(most, pixelAt(shot.image, c.x + dx, c.y + dy)[0] - pixelAt(shot.image, c.x + dx, c.y + dy)[1]);
        return most;
      };
      expect(await red([15, 0, 10]), "the cut through the overlap").toBeGreaterThan(80);
      expect(await red([35, 0, 10]), "the cut through the lid alone").toBeLessThan(30);
    });

    test("an open cut shows the colours on the far walls from the inside", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
      await withoutOrigin(page);
      await add(page, "draft", all);
      await addCut(page, all, { showCap: false });
      await drawn(page);
      await look(page, [APART + 35, 0, 10], [-0.15, -1, 0.15], 130);
      const shot = await picture(page);
      keep(`offener-schnitt-${renderer}`, shot);
      // The far wall of the lid (y = 20) and its floor, seen from inside the body through the open cut.
      for (const [at, colour, what] of [[[APART + 40, 20, 8], DRAFT_COLOURS.short, "the far wall"], [[APART + 40, 10, 0], DRAFT_COLOURS.against, "the floor"]] as const) {
        const found = await colourAt(page, shot, at as V3, 3);
        expect.soft(colourDistance(found, hexToRgb(colour)), `${what}: found ${found.join(",")}, expected ${colour}`).toBeLessThanOrEqual(8);
      }
    });

    test("threads and the preview of a dialog are cut with the bodies they belong to", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
      await withoutOrigin(page);
      const triangles = (x: number) => boxTriangles([x - 4, -50, 0], [x + 4, -30, 12]).flat(2);
      // A thread and a block that a dialog previews, in front of each of the two components: on the hidden side of the plane.
      const put = (ids: readonly [string, string]) =>
        page.evaluate(
          ([names, blocks, apart]) => {
            const vp = (window as unknown as { __halfcube: { viewport: { setCosmeticThreads(t: unknown): void; setPreview(p: unknown): void } } }).__halfcube.viewport;
            vp.setCosmeticThreads(names.map((bodyId, i) => ({ stepId: `t${i}`, bodyId: i === 0 ? "b3" : "b6", origin: [i * apart - 8, -40, 25], direction: [0, 0, 1], length: 15, majorDiameter: 14, minorDiameter: 11, internal: false })));
            vp.setPreview({
              bodies: names.map((id, i) => {
                const positions = Float32Array.from(blocks[i]!);
                const count = positions.length / 3;
                return { id, positions, normals: new Float32Array(positions.length).fill(0.577), indices: Uint32Array.from({ length: count }, (_, k) => k), faceIds: new Uint32Array(count / 3) };
              }),
            });
          },
          [ids, [triangles(20), triangles(APART + 20)], APART] as const,
        );
      const clear = () =>
        page.evaluate(() => {
          const vp = (window as unknown as { __halfcube: { viewport: { setCosmeticThreads(t: null): void; setPreview(p: null): void } } }).__halfcube.viewport;
          vp.setCosmeticThreads(null);
          vp.setPreview(null);
        });
      await look(page, [82, 0, 0], FRONT, 360);
      const cut = await addCut(page, ofFirst);
      const seen = async (ids: readonly [string, string]) => {
        await clear();
        await idle(page);
        const without = await picture(page);
        await put(ids);
        await idle(page);
        const shot = await picture(page);
        keep(`vorschau-gewinde-${ids.join("-")}-${renderer}`, shot);
        const drawnAt = (corners: V3[]) => differs(page, shot, without, corners);
        const thread = (x: number): V3[] => [[x - 14, -46, 24], [x - 2, -34, 41]];
        const block = (x: number): V3[] => [[x + 17, -50, 1], [x + 23, -30, 11]];
        return { threads: [(await drawnAt(thread(0))) > 20, (await drawnAt(thread(APART))) > 20], previews: [(await drawnAt(block(0))) > 100, (await drawnAt(block(APART))) > 100] };
      };
      // The preview of a body of each component.
      expect(await seen(["b1", "b4"]), "a section of the first component").toEqual({ threads: [false, true], previews: [false, true] });
      // A body that does not exist yet belongs to the active component: the top one, which is not cut, then the first one.
      expect((await seen(["new", "b4"])).previews).toEqual([true, true]);
      await command(page, "component.activate", { component: "c1" });
      expect((await seen(["new", "b4"])).previews).toEqual([false, true]);
      await command(page, "component.activate", { component: "root" });
      await command(page, "analysis.setTarget", { id: cut, target: all });
      expect(await seen(["b1", "b4"]), "a section of all bodies").toEqual({ threads: [false, false], previews: [false, false] });
      await show(page, cut, false);
      expect(await seen(["b1", "b4"]), "no section").toEqual({ threads: [true, true], previews: [true, true] });
    });

    test("a mesh body: its group colours, numbers and the lines of its triangles go with it, and the lines keep their width on another monitor", async ({ app, files }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      const doc = documentWith([{ ...boxOn("f1", "Solid", [110, 0], [30, 40, 20], { body: "b1" }), component: "c2" }], []);
      const second = { ...doc, components: [doc.components[0]!, { ...doc.components[0]!, id: "c2", name: "Second", bodies: [{ id: "b1", name: "Solid", createdBy: "f1", visible: true }] }] };
      await openScene(app, cdp, second, 1, { renderer });
      await withoutOrigin(page);
      await openImport(page, files, writeMesh(files.path("part.stl"), stlBinary(boxTriangles([-20, -20, 0], [20, 20, 20]))));
      await runImport(page);
      await bodiesBuilt(page, 2);
      await look(page, [45, 0, 0], FRONT, 260);
      await add(page, "meshFaceGroups", all);
      await drawn(page);
      const counts = async () => (await info(page)).parts!;
      const numbers = (await counts()).numbers!.shown!;
      expect(numbers, "the numbers of the sides one sees").toBe(3);
      const whole = await picture(page);
      const meshCorners = ([-20, 20] as const).flatMap((x) => ([-20, 20] as const).flatMap((y) => ([0, 20] as const).map((z): V3 => [x, y, z])));

      // The other component is cut: nothing of the mesh changes.
      const cut = await addCut(page, { kind: "component", component: "c2" });
      await drawn(page);
      const other = await picture(page);
      await expectSame(page, whole, other, meshCorners, "the mesh, without and with the section of the other component");
      expect((await counts()).numbers!.shown).toBe(numbers);

      await command(page, "analysis.setTarget", { id: cut, target: all });
      await drawn(page);
      const shot = await picture(page);
      keep(`flaechengruppen-alle-${renderer}`, shot);
      expect((await counts()).numbers!.shown, "the number of the removed front is gone, the ones of the halved top and side are there").toBe(numbers - 1);
      const background = await colourAt(page, shot, [-45, -20, 0], 3);
      expect(colourDistance(await colourAt(page, shot, [-12, -20, 2], 2), background), "the removed half of the mesh").toBeLessThanOrEqual(10);

      const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      for (const scale of [1.5, 2, 1]) {
        await cdp.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: scale, mobile: false });
        await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(scale);
        await expect.poll(async () => (await counts()).meshLines!.devicePixels).toBe(scale);
      }
    });

    test("after changes of the model the view looks as if it had just been opened: unchanged bodies stay drawn, and nothing of them is out of date", async ({ app }) => {
      const { page } = app;
      const cdp = await page.context().newCDPSession(page);
      await openScene(app, cdp, twoComponents(), 6, { renderer });
      await add(page, "draft", all);
      await addCut(page, ofFirst);
      await drawn(page, 6);
      // A body beside the others changes, two become translucent, and the first of the list goes: every other one has another place in it.
      await command(page, "cylinder.edit", { feature: "f6", height: { value: 50, unit: "mm" } });
      await command(page, "body.setTransparency", { bodies: ["b2", "b5"], value: 50 });
      await command(page, "box.edit", { feature: "f4", height: { value: 26, unit: "mm" } });
      await command(page, "timeline.delete", { steps: ["f1"] });
      await bodiesBuilt(page, 5);
      await drawn(page, 5);
      await withoutOrigin(page);
      await look(page, [82, 0, 0], FRONT, 340);
      const changed = await picture(page);
      keep(`modellaenderung-${renderer}`, changed);
      const places: V3[] = [[APART - 8, 0, 50], [APART - 14, -20, 22], [APART + 30, -20, 10], [35, 0, 10], [-8, 0, 20], [-15, -20, 5]];
      const under = async () => {
        const at = await Promise.all(places.map((p) => clientOf(page, p)));
        return page.evaluate((points) => points.map(([x, y]) => {
          const hit = (window as unknown as Hooks).__halfcube.viewport.surfaceAt(x, y);
          return hit && [hit.bodyId, hit.faceId, ...hit.point.map((v) => Math.round(v * 100) / 100)].join(" ");
        }), at.map((p) => [p.x, p.y] as const));
      };
      const picked = await under();
      // The top of the higher pin, the front of the higher box, the closed cut of the first component, and nothing where the first box was.
      expect(picked[0]).toMatch(/^b6 /);
      expect(picked[1]).toMatch(/^b4 /);
      expect(picked[3]).toMatch(/^b2 -1 /);

      // The same document in a window that was never anything else.
      await page.reload();
      await cdp.send("Emulation.setDeviceMetricsOverride", { ...(await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))), deviceScaleFactor: 2, mobile: false });
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await bodiesBuilt(page, 5);
      await drawn(page, 5);
      await withoutOrigin(page);
      await look(page, [82, 0, 0], FRONT, 340);
      expect(await under()).toEqual(picked);
      await expectSame(page, changed, await picture(page), [...cornersOf(0), ...cornersOf(APART), [APART - 8, 0, 50]], "after the changes and freshly opened");
    });

    test("after the graphics device is lost the analyses look as before, with the section and without", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
      await withoutOrigin(page);
      await look(page, [82, 0, 0], FRONT, 340);
      await add(page, "interference", all);
      await add(page, "isocurves", all);
      const cut = await addCut(page, ofFirst);
      await drawn(page);
      const before = await picture(page);
      const outcome = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): { debugLoseGraphics(): Promise<string> } } } }).__halfcube.viewport.paneViewport(0).debugLoseGraphics());
      expect(outcome).toBe("restored");
      await drawn(page);
      const after = await picture(page);
      await expectSame(page, before, after, [...cornersOf(0), ...cornersOf(APART)], "before and after the loss", 60);
      await show(page, cut, false);
      await drawn(page);
      const places = await emptied(page, 0);
      expect(places, "the front half is back").toEqual([]);
    });

    test("select through starts again when the plane moves: what it had found may be hidden now", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
      await withoutOrigin(page);
      await look(page, [APART + 30, 0, 10], [0.1, -1, 0.15], 160);
      const cut = await addCut(page, all, { offset: 19 });
      await idle(page);
      await page.getByTestId("nav-through").click();
      const at = await clientOf(page, [APART + 40, -19, 10]);
      await page.mouse.move(at.x + 1, at.y + 1);
      await page.mouse.move(at.x, at.y);
      await expect(page.getByTestId("select-hit")).toBeVisible();
      // The pointer stays where it is; the plane goes behind everything.
      await command(page, "analysis.setSettings", { id: cut, settings: { offset: -25 } });
      await expect(page.getByTestId("select-hit")).toHaveCount(0);
    });

    test("the label of an axis keeps off the card of a centre of mass", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), massScene(), 2, { renderer });
      await add(page, "centerOfMass", all);
      await drawn(page);
      let met = 0;
      for (const [target, from, distance] of [[[25, 0, 10], FRONT, 170], [[25, 0, 10], [0.2, -1, 0.3], 150], [[10, 0, 5], [0.8, -0.5, 0.4], 120], [[25, 0, 0], [0.05, -0.3, 1], 140]] as const) {
        await look(page, [...target] as V3, [...from] as V3, distance);
        const found = await page.evaluate(() => {
          const vp = (window as unknown as { __halfcube: { viewport: { canvas: HTMLCanvasElement; paneViewport(slot: number): { canvas: HTMLCanvasElement; overlayMarks(): { cards: { left: number; top: number; right: number; bottom: number }[] } } } } }).__halfcube.viewport.paneViewport(0);
          const c = vp.canvas.getBoundingClientRect();
          const cards = vp.overlayMarks().cards.map((b) => ({ left: b.left + c.left, right: b.right + c.left, top: b.top + c.top, bottom: b.bottom + c.top }));
          const labels = [...document.querySelectorAll("[data-testid^='origin-axis-']")].filter((e) => /^origin-axis-[xyz]$/.test(e.getAttribute("data-testid")!) && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0);
          const over = labels.filter((e) => { const r = e.getBoundingClientRect(); return cards.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top); });
          return { cards: cards.length, labels: labels.length, over: over.map((e) => e.getAttribute("data-testid")) };
        });
        expect(found.cards).toBeGreaterThan(0);
        expect(found.over, `seen from ${from.join(", ")}`).toEqual([]);
        met += found.labels;
      }
      expect(met, "labels that were looked at").toBeGreaterThan(3);
    });

    test("a click on the arrow of the plane leaves the typed offset with all its digits; a drag still rounds it", async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoComponents(), 6, { renderer });
      await openTool(page, "inspect", "analysis");
      await page.getByTestId("analysis-new-section").click();
      await expect(page.getByTestId("section-layer")).toHaveAttribute("data-placed", "true");
      const entry = () => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().analyses!.find((a) => a.kind === "section")!);
      const { id } = await entry();
      await command(page, "analysis.setTarget", { id, target: all });
      await command(page, "analysis.setSettings", { id, settings: { plane: { kind: "originPlane", plane: "xz" }, offset: 2.34567, flip: false } });
      await look(page, [80, 0, 10], FRONT, 360);
      // The arrow stands in the middle of the bodies (x -20 to 180, z 0 to 34) on the plane and points along -y.
      const from = await clientOf(page, [80, -2.34567, 17]), to = await clientOf(page, [80, -7.34567, 17]);
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      const at = { x: from.x + ((to.x - from.x) / length) * 60, y: from.y + ((to.y - from.y) / length) * 60 };
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await page.mouse.down();
      await page.mouse.up();
      await idle(page);
      expect((await entry()).offset).toBe(2.34567);
      await page.mouse.move(at.x, at.y, { steps: 3 });
      await page.mouse.down();
      await page.mouse.move(at.x + ((to.x - from.x) / length) * 30, at.y + ((to.y - from.y) / length) * 30, { steps: 6 });
      await page.mouse.up();
      await expect.poll(async () => (await entry()).offset).toBeGreaterThan(3);
      const { offset } = await entry();
      expect(Math.abs(offset * 100 - Math.round(offset * 100))).toBeLessThan(1e-6);
    });
  });
}
