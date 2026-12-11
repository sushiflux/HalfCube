// Times of the group "Inspect" on large models: accessibility on a plate with 400 holes, the first use of the environment map, and a mesh of a million
// triangles (inserting, turning the view, a model change beside it). NOT part of the standing suite, because a time says something only on a quiet machine:
//   HALFCUBE_REVIEW_TIMES=1 npm run test:e2e -- inspect-times --workers=1
// The times are printed. What is checked is only that everything arrives.
import type { Page } from "@playwright/test";
import { addAnalysis, backendLabel, bodiesBuilt, boxOn, command, documentWith, idle, info, look, openScene, renderers, roundScene, stlBall, writeMesh, type V3 } from "../support/inspect.ts";
import { expect, test } from "../support/files.ts";
import { clientOf } from "../support/section.ts";

const FRONT: V3 = [0.45, -0.75, 0.55];
const mm = (value: number) => ({ value, unit: "mm" as const });

/** A plate 400 x 400 x 10 with 20 x 20 holes of 8 mm: four quarters, each extruded from a sketch that holds its 100 circles, joined to one body. */
const holePlate = () => {
  let id = 100;
  const steps = ([[-200, -200], [0, -200], [-200, 0], [0, 0]] as const).flatMap(([x0, y0], quarter) => {
    const points: { id: string; x: number; y: number }[] = [];
    const point = (x: number, y: number): string => {
      points.push({ id: `p${id++}`, x, y });
      return points.at(-1)!.id;
    };
    const corners = [point(x0, y0), point(x0 + 200, y0), point(x0 + 200, y0 + 200), point(x0, y0 + 200)];
    const lines = corners.map((p1, i) => ({ id: `l${id++}`, p1, p2: corners[(i + 1) % 4]!, construction: false }));
    const circles = Array.from({ length: 100 }, (_, i) => ({ center: point(x0 + 10 + 20 * (i % 10), y0 + 10 + 20 * Math.floor(i / 10)), radius: 4, construction: false, id: "" }));
    for (const c of circles) c.id = `c${id++}`;
    const sketch = `f${2 * quarter + 1}`;
    const common = { component: "root" } as const;
    return [
      { ...common, id: sketch, type: "sketch", name: `Sketch${quarter + 1}`, visible: false, plane: { kind: "originPlane", plane: "xy" }, sketch: { points, lines, circles, constraints: [] } },
      {
        ...common, id: `f${2 * quarter + 2}`, type: "extrude", name: `Quarter${quarter + 1}`, profile: { sketch, region: [lines.map((l) => l.id).join(","), ...circles.map((c) => c.id).sort()].join("|") },
        extent: "oneSide", distance: mm(10), operation: quarter === 0 ? "newBody" : "join", body: "b1",
      },
    ];
  });
  const doc = documentWith(steps, [{ id: "b1", name: "Plate", createdBy: "f2" }]);
  return { ...doc, nextId: 5000 };
};

/** Counts the time between the frames of the page from now on; the result is the longest one and how long the window stood still altogether (frames over 50 ms). */
async function watchFrames(page: Page): Promise<() => Promise<{ frames: number; medianMs: number; p95Ms: number; longestMs: number; stoodStillMs: number }>> {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __watch: number };
    w.__frames = [];
    const run = (w.__watch = (w.__watch ?? 0) + 1);
    let last = performance.now();
    const tick = () => {
      if (w.__watch !== run) return;
      const now = performance.now();
      w.__frames.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __watch: number };
      w.__watch += 1;
      const t = w.__frames.slice(1).sort((a, b) => a - b);
      const round = (n: number | undefined) => Math.round((n ?? 0) * 10) / 10;
      return { frames: t.length, medianMs: round(t[t.length >> 1]), p95Ms: round(t[Math.floor(t.length * 0.95)]), longestMs: round(t.at(-1)), stoodStillMs: round(t.filter((x) => x > 50).reduce((a, b) => a + b, 0)) };
    });
}

/** Turns the view with the middle button for about two seconds. */
async function orbit(page: Page): Promise<void> {
  const canvas = (await page.locator("canvas").first().boundingBox())!;
  const x = canvas.x + canvas.width / 2, y = canvas.y + canvas.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  for (let i = 1; i <= 120; i++) await page.mouse.move(x + 180 * Math.sin(i / 15), y + 60 * Math.sin(i / 22));
  await page.mouse.up({ button: "middle" });
}

const since = (from: number): number => Math.round(performance.now() - from);

test.describe("times", () => {
  test.skip(!process.env.HALFCUBE_REVIEW_TIMES, "only when HALFCUBE_REVIEW_TIMES is set");
  test.beforeEach(() => test.setTimeout(600_000));

  for (const renderer of renderers) {
    test(`${backendLabel(renderer)}: accessibility on a plate with 400 holes`, async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), holePlate(), 1, { renderer, scale: 1 });
      await look(page, [0, 0, 0], FRONT, 620);
      for (const round of ["first", "turned round"]) {
        const stop = await watchFrames(page);
        const from = performance.now();
        if (round === "first") await addAnalysis(page, "accessibility");
        else {
          // The other direction is another computation on the same body.
          await page.getByTestId("analysis-flip").click();
          await expect(page.getByTestId("analysis-hint")).not.toHaveAttribute("data-state", "ready");
          await expect(page.getByTestId("analysis-hint")).toHaveAttribute("data-state", "ready", { timeout: 120_000 });
        }
        const ready = since(from);
        await idle(page);
        console.log(`TIME ${renderer} accessibility, 400 holes, ${round}: ${ready} ms until shown, window ${JSON.stringify(await stop())}, ${JSON.stringify(await info(page))}`);
      }
      expect(app.errors).toEqual([]);
    });

    test(`${backendLabel(renderer)}: the first and the second use of the environment map`, async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), roundScene(), 3, { renderer, scale: 1 });
      await look(page, [0, 0, 5], FRONT, 230);
      for (const round of ["first", "second"]) {
        const stop = await watchFrames(page);
        const from = performance.now();
        await addAnalysis(page, "environmentMap");
        const ready = since(from);
        await idle(page);
        console.log(`TIME ${renderer} environment map, ${round} use: ${ready} ms until ready, window ${JSON.stringify(await stop())}`);
      }
      expect(app.errors).toEqual([]);
    });

    test(`${backendLabel(renderer)}: a mesh of a million triangles`, async ({ app, files }) => {
      const { page } = app;
      const doc = documentWith([boxOn("f1", "Solid", [-60, 0], [20, 20, 20], { body: "b1" })], [{ id: "b1", name: "Solid", createdBy: "f1" }]);
      await openScene(app, await page.context().newCDPSession(page), doc, 1, { renderer, scale: 1 });
      const change = async (what: string, height: number) => {
        const stop = await watchFrames(page);
        const from = performance.now();
        await command(page, "box.edit", { feature: "f1", height: mm(height) });
        const answered = since(from);
        await idle(page);
        console.log(`TIME ${renderer} model change ${what}: ${answered} ms until done, ${since(from)} ms until the view rests, window ${JSON.stringify(await stop())}`);
      };
      await change("without a mesh", 21);
      await change("without a mesh, again", 22);

      await files.answerOpen(writeMesh(files.path("large.stl"), stlBall(25, 1_000_000)));
      let stop = await watchFrames(page);
      let from = performance.now();
      await page.getByTestId("tool-meshImport").click();
      await expect(page.getByTestId("mesh-import-dialog")).toBeVisible({ timeout: 120_000 });
      const content = await page.getByTestId("mesh-import-content").innerText();
      console.log(`TIME ${renderer} mesh: ${since(from)} ms until the dialog is there (${content.replace(/\s+/g, " ")})`);
      await expect(page.getByTestId("mesh-import-ok")).toBeEnabled();
      await page.getByTestId("mesh-import-ok").click();
      await expect(page.getByTestId("mesh-import-dialog")).toHaveCount(0, { timeout: 120_000 });
      await bodiesBuilt(page, 2);
      await idle(page);
      console.log(`TIME ${renderer} mesh: ${since(from)} ms until it is in the model and the view rests, window ${JSON.stringify(await stop())}`);

      await page.keyboard.press("Escape");
      await look(page, [-15, 0, 0], FRONT, 170);
      stop = await watchFrames(page);
      await orbit(page);
      console.log(`TIME ${renderer} orbit with the mesh: ${JSON.stringify(await stop())}`);

      // The pointer over the mesh asks the view what lies under it.
      const at = await clientOf(page, [-15, 0, 0]);
      stop = await watchFrames(page);
      for (let i = 0; i < 60; i++) await page.mouse.move(at.x + i * 3, at.y + (i % 7) * 4);
      console.log(`TIME ${renderer} pointer over the mesh: ${JSON.stringify(await stop())}`);

      await change("beside the mesh", 23);
      await change("beside the mesh, again", 24);

      from = performance.now();
      const target = files.path("large.hcube");
      await files.answerSave(target);
      await page.keyboard.press("Control+s");
      await expect.poll(async () => (await files.calls()).filter((c) => c.kind === "save").length).toBe(1);
      await expect(page.getByTestId("status-message").or(page.getByTestId("status-notice")).first()).toBeVisible({ timeout: 120_000 });
      console.log(`TIME ${renderer} save with the mesh: ${since(from)} ms until the status line says so`);
      expect(app.errors).toEqual([]);
    });
  }
});
