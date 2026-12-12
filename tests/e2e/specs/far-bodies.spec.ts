// Roadmap 1.4: bodies near the edge of the model space (499 000 mm out, off the float32 grid there by 0.37 mm) built by the real engine. Their
// meshes come as float32 relative to an origin per body; the app turns them back into exact model coordinates, so mesh corners, edge lines,
// picked points and the numbers of Measure are those of the model, not rounded to the float32 step of 1/32 mm at that distance.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { backendLabel, boxOn, cylinderOn, documentWith, look, openScene, renderers, type V3 } from "../support/inspect.ts";
import { clientOf } from "../support/section.ts";

/** Off the float32 grid: float32 holds steps of 1/32 mm here, so x.37 would become x.375. */
const FAR = 499_000.37;
/** The cube spans x from FAR - 40 to FAR - 20 and y from -10 to 10, z from 0 to 20; the post (diameter 20, height 30) stands at FAR + 30. */
const CUBE_RIGHT = FAR - 20;

const scene = () =>
  documentWith(
    [cylinderOn("f2", "Post", [FAR + 30, 0], 20, 30, { body: "b2" }), boxOn("f1", "Cube", [FAR - 30, 0], [20, 20, 20], { body: "b1" })],
    [
      { id: "b1", name: "Cube", createdBy: "f1" },
      { id: "b2", name: "Post", createdBy: "f2" },
    ],
  );

interface FarView {
  __halfcube: {
    model: { getModelView(): { bodies: { id: string; preview: boolean; mesh: { positions: ArrayLike<number>; edgePoints: ArrayLike<number> } }[] } };
    viewport: { pick(x: number, y: number): { ref: { kind: string; bodyId?: string }; point: V3 } | null };
  };
}

/** Per body: the kind of its position buffer and the largest distance of any mesh or edge point from the cube's planes (cube only). */
const meshFacts = (page: Page) =>
  page.evaluate((right) => {
    const view = (window as unknown as FarView).__halfcube.model.getModelView();
    return view.bodies.filter((b) => !b.preview).map((b) => {
      const { positions, edgePoints } = b.mesh;
      let off = 0;
      if (b.id === "b1") {
        // Every corner of the cube lies on x = right - 20 or right, y = -10 or 10, z = 0 or 20: the distance to the nearest of those per coordinate.
        const planes = [[right - 20, right], [-10, 10], [0, 20]];
        for (const buf of [positions, edgePoints])
          for (let i = 0; i < buf.length; i++) off = Math.max(off, Math.min(...planes[i % 3]!.map((p) => Math.abs(buf[i]! - p))));
      }
      return { id: b.id, kind: positions.constructor.name, edgeKind: edgePoints.constructor.name, off, count: positions.length };
    });
  }, CUBE_RIGHT);

test.afterEach(({ app }) => expect(app.errors).toEqual([]));

for (const renderer of renderers) {
  test.describe(backendLabel(renderer), () => {
    test("mesh, edge lines, picking and Measure of bodies 499 000 mm out are exact", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), scene(), 2, { renderer, scale: 1 });
      await look(page, [FAR, -5, 10], [0.45, -0.75, 0.6], 160);

      await test.step("the meshes are model coordinates in 64 bits, exact to 1e-6 mm", async () => {
        const facts = await meshFacts(page);
        expect(facts.map((f) => [f.id, f.kind, f.edgeKind])).toEqual(expect.arrayContaining([["b1", "Float64Array", "Float64Array"], ["b2", "Float64Array", "Float64Array"]]));
        const cube = facts.find((f) => f.id === "b1")!;
        expect(cube.count).toBeGreaterThan(0);
        expect(cube.off).toBeLessThan(1e-6);
        // A float32 model coordinate there would be off by 0.005 mm (x.37 -> x.375).
        expect(Math.abs(Math.fround(CUBE_RIGHT) - CUBE_RIGHT)).toBeGreaterThan(0.004);
      });

      await test.step("a pick on the right face of the cube lies on it to 1e-6 mm", async () => {
        const at = await clientOf(page, [CUBE_RIGHT, 2, 9]);
        const hit = await page.evaluate(([x, y]) => (window as unknown as FarView).__halfcube.viewport.pick(x, y), [at.x, at.y] as const);
        expect(hit?.ref).toMatchObject({ kind: "face", bodyId: "b1" });
        expect(Math.abs(hit!.point[0] - CUBE_RIGHT)).toBeLessThan(1e-6);
        expect(Math.abs(hit!.point[1] - 2)).toBeLessThan(0.5);
      });

      await test.step("Measure shows the exact corner, edge and centre", async () => {
        await page.getByTestId("tool-measure").click();
        await expect(page.getByTestId("measure-hint")).toBeVisible();
        const pick = async (p: V3) => {
          const c = await clientOf(page, p);
          await page.mouse.move(c.x - 6, c.y - 4);
          await page.mouse.move(c.x, c.y);
          await page.mouse.click(c.x, c.y);
        };
        const clear = async () => {
          const c = await clientOf(page, [FAR, -35, 0]);
          await page.mouse.click(c.x, c.y, { button: "right" });
          await expect(page.getByTestId("measure-picked")).toHaveCount(0);
        };
        const row = (id: string) => page.getByTestId(`measure-row-${id}`).locator("dd");
        await pick([CUBE_RIGHT, -10, 20]);
        await expect(page.getByTestId("measure-picked").locator("li")).toHaveText([/Corner of Cube$/]);
        await expect(row("position")).toHaveText("X 498980.37 · Y −10 · Z 20 mm");
        await clear();
        await pick([FAR - 30, -10, 20]);
        await expect(page.getByTestId("measure-picked").locator("li")).toHaveText([/Edge of Cube$/]);
        await expect(row("length")).toHaveText("20 mm");
        await clear();
        await pick([FAR + 30, -10, 30]);
        await expect(page.getByTestId("measure-picked").locator("li")).toHaveText([/Edge of Post$/]);
        await expect(row("centre")).toHaveText("X 499030.37 · Y 0 · Z 30 mm");
        await clear();
      });
    });
  });
}
