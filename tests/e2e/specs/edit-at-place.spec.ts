// Working on a part at one of its places, in the real program with the real engine: the part is there three times, twice turned and moved, once inside an assembly
// that is turned itself. The picture stands still when a place is activated; what is made there is in the coordinates of the part and lies where it is shown;
// every step kind looks in a turned place as it does in a document without places; nothing of another part can be taken, but its shape can be copied into a sketch.
import type { Page } from "@playwright/test";
import { join } from "node:path";
import { applyPlacement, composePlacements, normalisePlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { boxOn, documentWith, look, openScene, renderers, backendLabel, type V3 } from "../support/inspect.ts";
import { chooseTool } from "../support/sketch-drive.ts";
import { cameraSettled } from "../support/faces.ts";
import { expect, test } from "../support/files.ts";
import type { AppUnderTest } from "../support/fixtures.ts";

const SHOTS = process.env.HALFCUBE_PLACE_SHOTS;
interface View {
  worldToClient(p: V3): { x: number; y: number } | null;
  pick(x: number, y: number): { ref: { kind: string; bodyId?: string }; point: V3 } | null;
  whenIdle(): Promise<void>;
}
interface Hooks {
  __halfcube: {
    viewport: View;
    documentView: View & { inDocument: View };
    model: {
      document: { getSnapshot(): HalfCubeDocument; undo(): boolean; redo(): boolean; activateComponent(id: string, place?: string): boolean; activeComponent: string; activePlace: string };
      commands: { run(id: string, params: object): Promise<{ ok: boolean; result?: unknown; error?: { code: string } }> };
    };
  };
}

const PLACES: Record<string, Placement> = {
  i1: { move: [-60, 0, 0], turn: [0, 0, 0, 1] },
  // Turned about two axes, so no axis of the part is one of the document.
  i2: normalisePlacement({ move: [60, 10, 20], turn: [0.3, 0.2, 0.5, 0.8] }),
  i3: normalisePlacement({ move: [0, 110, 10], turn: [0, 0.25, 0.1, 0.96] }),
  i4: normalisePlacement({ move: [20, 10, 5], turn: [0.2, 0, 0.6, 0.77] }),
};
const NESTED = composePlacements(PLACES.i3!, PLACES.i4!);
const placed = (id: string, component: string, parent: string) => {
  const { move, turn } = PLACES[id]!;
  return { id, component, in: parent, place: { move: { x: move[0], y: move[1], z: move[2] }, turn: { x: turn[0], y: turn[1], z: turn[2], w: turn[3] } } };
};

/** A bracket at i1, i2 and in the assembly h2 (i3) at i4, and a plate in the space of the document. */
function scene(): HalfCubeDocument {
  const doc = documentWith([{ ...boxOn("f1", "Winkel", [0, 0], [40, 24, 10], { body: "b1" }), component: "h1" }, boxOn("f2", "Platte", [0, -70], [120, 30, 6], { body: "b2" })], [{ id: "b2", name: "Platte", createdBy: "f2" }]);
  return withCurrentFormat({
    ...doc,
    components: [
      { ...doc.components[0]!, name: "Regal" },
      { id: "h1", name: "Halter", color: 0, bodies: [{ id: "b1", name: "Winkel", visible: true, createdBy: "f1" }] },
      { id: "h2", name: "Gruppe", color: 1, bodies: [] },
    ],
    occurrences: [placed("i1", "h1", "root"), placed("i2", "h1", "root"), placed("i3", "h2", "root"), placed("i4", "h1", "h2")],
  });
}

const CORNERS: V3[] = [[20, 12, 10], [-20, 12, 10], [20, -12, 10], [20, 12, 0]];
const FIXED: V3[] = [[60, -70, 6], [-60, -55, 0], ...CORNERS.map((c) => applyPlacement(PLACES.i2!, c) as V3), ...CORNERS.map((c) => applyPlacement(NESTED, c) as V3)];
const pixels = (page: Page, points: readonly V3[], named: "inDocument" | "documentView") =>
  page.evaluate(
    async ([list, n]) => {
      const { documentView } = (window as unknown as Hooks).__halfcube;
      await documentView.whenIdle();
      const view = n === "inDocument" ? documentView.inDocument : documentView;
      return (list as V3[]).map((p) => view.worldToClient(p)!);
    },
    [points, named] as const,
  );
const activate = async (page: Page, component: string, place: string) => {
  await page.evaluate(([c, p]) => (window as unknown as Hooks).__halfcube.model.document.activateComponent(c, p), [component, place] as const);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.documentView.whenIdle());
};
const same = (a: readonly { x: number; y: number }[], b: readonly { x: number; y: number }[], px = 0.05) => {
  a.forEach((p, i) => {
    expect(Math.abs(p.x - b[i]!.x), `point ${i}, x`).toBeLessThan(px);
    expect(Math.abs(p.y - b[i]!.y), `point ${i}, y`).toBeLessThan(px);
  });
};
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
const snapshot = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot());
const settle = async (page: Page) => {
  await cameraSettled(page);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.documentView.whenIdle());
};
const run = async (page: Page, id: string, params: object) => {
  const answer = await page.evaluate(([i, p]) => (window as unknown as Hooks).__halfcube.model.commands.run(i, p), [id, params] as const);
  expect(answer, id).toMatchObject({ ok: true });
};
async function open(app: AppUnderTest, renderer: (typeof renderers)[number]): Promise<Page> {
  const { page } = app;
  await openScene(app, await page.context().newCDPSession(page), scene(), 2, { renderer, lang: "de", scale: 1 });
  await look(page, [0, 20, 5], [0.4, -0.75, 0.6], 420);
  return page;
}

for (const renderer of renderers) {
  test.describe(backendLabel(renderer), () => {
    test("activating a place, another one, one in an assembly and the assembly again moves nothing on the screen", async ({ app }) => {
      const page = await open(app, renderer);
      const before = await pixels(page, FIXED, "inDocument");
      await shot(page, `${renderer}-0-assembly`);
      for (const [component, path, at] of [["h1", "i2", PLACES.i2!], ["h1", "i3/i4", NESTED], ["h2", "i3", PLACES.i3!], ["h1", "i1", PLACES.i1!]] as const) {
        await activate(page, component, path);
        same(await pixels(page, FIXED, "inDocument"), before);
        // The view works in the coordinates of the part.
        same(await pixels(page, CORNERS, "documentView"), await pixels(page, CORNERS.map((c) => applyPlacement(at, c) as V3), "inDocument"));
        await shot(page, `${renderer}-${path.replace("/", "-")}`);
      }
      await activate(page, "root", "");
      same(await pixels(page, FIXED, "inDocument"), before);
      expect(app.errors, "no console errors").toEqual([]);
    });

    test("a sketch in a turned place: a click lands where the part shows it, the view turns to the sketch; the steps after it work on it", async ({ app }) => {
      const page = await open(app, renderer);
      await activate(page, "h1", "i2");
      const before = await pixels(page, FIXED, "inDocument");
      await run(page, "sketch.create", { plane: "xy" });
      await expect(page.getByTestId("finish-sketch")).toBeVisible();
      await settle(page);
      // The sketch lies upright in the picture: X of the part to the right, Y up.
      const [origin, x, y] = await pixels(page, [[0, 0, 0], [10, 0, 0], [0, 10, 0]], "documentView");
      expect([x!.x - origin!.x > 5, Math.abs(x!.y - origin!.y) < 0.5, origin!.y - y!.y > 5, Math.abs(y!.x - origin!.x) < 0.5]).toEqual([true, true, true, true]);
      await chooseTool(page, "circle");
      // Aimed at with the points of the document, worked out here: the centre at (-14, 7) of the part, and 4 mm beside it.
      const [centre, rim] = await pixels(page, ([[-14, 7, 0], [-10, 7, 0]] as V3[]).map((p) => applyPlacement(PLACES.i2!, p) as V3), "inDocument");
      await page.mouse.move(centre!.x, centre!.y);
      await page.mouse.click(centre!.x, centre!.y);
      await page.mouse.move(rim!.x, rim!.y, { steps: 4 });
      await page.mouse.click(rim!.x, rim!.y);
      const sketch = async () => (await snapshot(page)).timeline.at(-1) as unknown as { component: string; sketch: { circles: { center: string; radius: number }[]; points: { id: string; x: number; y: number }[] } };
      await expect.poll(async () => (await sketch()).sketch?.circles?.length ?? 0).toBe(1);
      const made = await sketch();
      const at = made.sketch.points.find((p) => p.id === made.sketch.circles[0]!.center)!;
      expect(made.component).toBe("h1");
      for (const [got, wanted] of [[at.x, -14], [at.y, 7], [made.sketch.circles[0]!.radius, 4]] as const) expect(Math.abs(got - wanted)).toBeLessThan(0.35);
      await shot(page, `${renderer}-sketch`);
      await page.getByTestId("finish-sketch").click();
      await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
      await settle(page);
      // Nothing turns the view back; going to the assembly leaves the picture as it is too.
      const after = await pixels(page, FIXED, "inDocument");
      expect(Math.hypot(after[0]!.x - before[0]!.x, after[0]!.y - before[0]!.y)).toBeGreaterThan(5);
      await activate(page, "root", "");
      same(await pixels(page, FIXED, "inDocument"), after);
      expect(app.errors, "no console errors").toEqual([]);
    });

    test("the shape of a pale part comes into the sketch as a copy and stays when that part changes", async ({ app }) => {
      const page = await open(app, renderer);
      await activate(page, "h1", "i1");
      await run(page, "sketch.create", { plane: "xy" });
      await expect(page.getByTestId("finish-sketch")).toBeVisible();
      await settle(page);
      await chooseTool(page, "project");
      // The middle of the top of the plate, which lies in the space of the document: i1 is only moved, by -60.
      const [top] = await pixels(page, [[20, -78, 6]], "inDocument");
      await page.mouse.move(top!.x, top!.y, { steps: 3 });
      await expect(page.getByTestId("sketch-prompt")).toContainText("Anderes Teil");
      await shot(page, `${renderer}-copy-hover`);
      await page.mouse.click(top!.x, top!.y);
      const lines = async () => {
        const { sketch } = (await snapshot(page)).timeline.at(-1) as unknown as { sketch: { lines: unknown[]; points: { x: number; y: number }[] }; projections?: unknown };
        return sketch;
      };
      await expect.poll(async () => (await lines()).lines.length).toBe(4);
      await expect(page.getByTestId("sketch-prompt")).toContainText("folgt die Kopie nicht");
      const corners = (await lines()).points.map((p) => [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6].join()).sort();
      expect(corners).toEqual(["0,-55", "0,-85", "120,-55", "120,-85"].sort());
      await shot(page, `${renderer}-copy`);
      const made = (await snapshot(page)).timeline.at(-1)!;
      expect(JSON.stringify(made)).not.toContain("b2");
      await page.getByTestId("finish-sketch").click();
      await activate(page, "root", "");
      await page.evaluate(() => {
        const { document } = (window as unknown as { __halfcube: { model: { document: { commit(edit: (d: HalfCubeDocument) => HalfCubeDocument): void } } } }).__halfcube.model;
        document.commit((d) => ({ ...d, timeline: d.timeline.map((f) => (f.id === "f2" ? ({ ...f, width: { value: 60, unit: "mm" } } as never) : f)) }));
      });
      await settle(page);
      expect(JSON.stringify((await snapshot(page)).timeline.at(-1))).toBe(JSON.stringify(made));
      expect(app.errors, "no console errors").toEqual([]);
    });
  });
}
