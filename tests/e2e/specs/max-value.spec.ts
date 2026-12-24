// The largest value under a value field (the chosen look "Eigene Zeile"), in the real program with the real engine:
// the fillet of a top edge of a box 20 x 20 x 10 mm can grow to just below 10 mm (the side face under the edge is 10 mm high). The dialog shows
// "Maximum wird berechnet …" and then "max. 9,99 mm · Kante 1 begrenzt" with the slider; a too large radius is said while typing and OK waits;
// the place is marked in the view; a click on "max." takes the value rounded down; the slider's End key does the same; nothing in the dialog moves
// while all this happens. The shell and the offset of a face show their limits the same way (the offset with both ends).
//
// The second part measures that the view keeps turning smoothly while the engine searches (only with HALFCUBE_PERF=1, like preview-smooth.spec.ts):
//
//   HALFCUBE_PERF=1 node tests/e2e/run.mjs max-value --workers=1
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodyShown, box, clickWorld, idle, openMain } from "../support/block4.ts";
import { FRONT_RIGHT, lookFrom, modelSettled, openModify } from "../support/block5.ts";
import { limitLinesFit } from "../support/limit-line.ts";
import { repoRoot, type Lang } from "../support/paths.ts";

const limitOf = (page: Page, dialog: string): Locator => page.locator(`[data-testid^='${dialog}-limit'][data-kind='limit']`).first();
const lineOf = (page: Page, dialog: string): Locator => page.locator(`[data-testid^='${dialog}-limit'][data-testid$='-line']`).first();

/** A box of 20 x 20 x 10 mm centred on the origin, in view right of the dialog. */
async function oneBox(page: Page): Promise<void> {
  const a = await box(page, { w: 20, d: 20, h: 10 });
  await bodyShown(page, a.body);
  await lookFrom(page, [0, 0, 5], FRONT_RIGHT, 90);
  await modelSettled(page);
}

/** The number of "max. 9,999 mm" in the line (German decimal comma; the digits are the document's, three by default) and its words. */
async function maxOf(line: Locator): Promise<{ value: number; digits: string }> {
  const text = (await line.locator("[data-limit='max']").textContent()) ?? "";
  const m = /max\.\s*([−-]?[\d.,]+)/.exec(text);
  return { value: m ? Number(m[1]!.replace(",", ".").replace("−", "-")) : Number.NaN, digits: m?.[1] ?? "" };
}

test.describe("the largest value in the dialogs", () => {
  test("fillet: computed, shown, checked while typing, marked, taken by a click and by the slider, and nothing moves", async ({ app }) => {
    const page = await openMain(app, "de");
    await oneBox(page);
    await openModify(page, "fillet");
    await expect(page.getByTestId("fillet-dialog")).toBeVisible();
    const dialogEmpty = (await page.getByTestId("fillet-dialog").boundingBox())!;
    // Before an edge is chosen the row is already there, waiting.
    await expect(lineOf(page, "fillet")).toContainText("max. noch offen");
    await clickWorld(page, [-5, -10, 10], "edge");
    const field = page.locator("[data-testid^='fillet-radius-']").first();
    await field.fill("2");
    const line = lineOf(page, "fillet");
    await expect(line.locator("[data-limit='max']")).toBeVisible({ timeout: 30_000 });
    const { value: max, digits } = await maxOf(line);
    expect(max).toBeGreaterThanOrEqual(9.9);
    expect(max).toBeLessThanOrEqual(10);
    await expect(line).toContainText("Kante 1 begrenzt");
    await expect(limitOf(page, "fillet").locator("[role='slider']")).not.toHaveAttribute("aria-disabled", "true");
    await idle(page);
    const dialogBox = (await page.getByTestId("fillet-dialog").boundingBox())!;
    expect(dialogBox.height, "the dialog keeps its size from the empty state to the known maximum").toBe(dialogEmpty.height);

    // Too large: said at once in the line, OK waits, the place is marked in the view.
    await field.fill("18");
    const hint = page.getByTestId("fillet-hint");
    await expect(hint).toHaveAttribute("data-invalid", "true");
    await expect(hint).toContainText(`Zu groß: 18 mm, höchstens ${digits} mm möglich.`);
    await expect(page.getByTestId("fillet-ok")).toBeDisabled();
    await expect(page.getByTestId("fillet-limit-mark")).toBeVisible();
    await expect(page.getByTestId("fillet-limit-mark")).toContainText("Kante 1 begrenzt");
    expect(await page.getByTestId("fillet-dialog").boundingBox()).toEqual(dialogBox);

    // A click on "max." takes the value rounded down; it builds, OK works, and the mark shows why it ends there.
    await line.locator("[data-limit='max']").click();
    await expect(field).toHaveValue(String(max).replace(".", ","));
    await expect(page.getByTestId("fillet-ok")).toBeEnabled();
    await expect(page.getByTestId("fillet-limit-mark")).toBeVisible();
    await expect(page.getByTestId("fillet-failure")).toHaveCount(0, { timeout: 30_000 });

    // The slider: Home writes the smallest value, End the largest, the arrows step by one digit.
    const slider = limitOf(page, "fillet").locator("[role='slider']");
    await slider.focus();
    await page.keyboard.press("Home");
    await expect(field).toHaveValue("0,001");
    await page.keyboard.press("End");
    await expect(field).toHaveValue(String(max).replace(".", ","));
    await page.keyboard.press("ArrowLeft");
    await expect(field).toHaveValue(String(Math.round((max - 0.001) * 1000) / 1000).replace(".", ","));
    expect(await page.getByTestId("fillet-dialog").boundingBox()).toEqual(dialogBox);

    // OK stores one step at the value of the field.
    await page.getByTestId("fillet-ok").click();
    await expect(page.getByTestId("fillet-dialog")).toHaveCount(0, { timeout: 30_000 });
  });

  test("chamfer: the second distance and the angle have their lines (no slider), named in the sentence; fillet with support points: a line for the ends and for each point", async ({ app }) => {
    const page = await openMain(app, "de");
    await oneBox(page);
    await openModify(page, "chamfer");
    await expect(page.getByTestId("chamfer-dialog")).toBeVisible();
    await clickWorld(page, [-5, -10, 10], "edge");
    const sets = page.getByTestId("chamfer-sets");
    await sets.locator("[data-testid^='chamfer-distance-']").first().fill("2");
    // Equal distances: the first one only, with the slider.
    const first = page.locator("[data-testid^='chamfer-limit-'][data-kind='limit']").first();
    await expect(first.locator("[role='slider']")).toBeVisible();
    // Two distances: a line for the second one, no slider on it; it is searched along its own value with the first as it stands.
    await sets.locator("[data-testid^='chamfer-kind-twoDistances-']").first().click();
    await sets.locator("[data-testid^='chamfer-distance2-']").first().fill("2");
    const second = page.locator("[data-testid^='chamfer-limit-distance2-'][data-testid$='-line']").first();
    await expect(second.locator("[data-limit='max']")).toBeVisible({ timeout: 45_000 });
    expect(Number(/max\.\s*([\d.,]+)/.exec((await second.locator("[data-limit='max']").textContent()) ?? "")?.[1]?.replace(",", ".") ?? Number.NaN)).toBeGreaterThan(9);
    await expect(page.locator("[data-testid^='chamfer-limit-distance2-'][data-testid$='-slider']")).toHaveCount(0);
    await sets.locator("[data-testid^='chamfer-distance2-']").first().fill("30");
    await expect(page.getByTestId("chamfer-hint")).toContainText("Zu groß: 30 mm");
    await expect(page.getByTestId("chamfer-ok")).toBeDisabled();
    // Distance and angle: a line for the angle in degrees.
    await sets.locator("[data-testid^='chamfer-kind-distanceAngle-']").first().click();
    const angle = page.locator("[data-testid^='chamfer-limit-angle-'][data-testid$='-line']").first();
    await expect(angle.locator("[data-limit='max']")).toBeVisible({ timeout: 45_000 });
    await expect(angle.locator("[data-limit='max']")).toContainText("°");
    await page.getByTestId("chamfer-cancel").click();
    await expect(page.getByTestId("chamfer-dialog")).toHaveCount(0);

    await openModify(page, "fillet");
    await clickWorld(page, [-5, -10, 10], "edge");
    await page.locator("[data-testid^='fillet-mode-points-']").first().click();
    await page.locator("[data-testid^='fillet-radius-']").first().fill("2");
    // The radius of the point starts at the radius the set had when the mode was switched (10 mm: too large for this edge). While it is, no value of
    // the radius at the ends builds the step ("kein Wert baut den Schritt"): each maximum holds for the other numbers as they stand.
    const pointRadius = page.locator("[data-testid^='fillet-point-radius-']").first();
    await expect(page.locator("[data-testid^='fillet-limit-'][data-testid$='-line']").first()).toContainText("kein Wert baut den Schritt", { timeout: 45_000 });
    await pointRadius.fill("2");
    const ends = page.locator("[data-testid^='fillet-limit-'][data-testid$='-line']").first();
    await expect(ends.locator("[data-limit='max']")).toBeVisible({ timeout: 45_000 });
    const point = page.locator("[data-testid^='fillet-limit-point-'][data-testid$='-line']").first();
    await expect(point.locator("[data-limit='max']")).toBeVisible({ timeout: 45_000 });
    await expect(page.locator("[data-testid^='fillet-limit-point-'][data-testid$='-slider']")).toHaveCount(0);
    await page.getByTestId("fillet-cancel").click();
  });

  test("shell and offset face: the limit of the wall, and both ends of the offset", async ({ app }) => {
    const page = await openMain(app, "de");
    await oneBox(page);
    await openModify(page, "shell");
    await expect(page.getByTestId("shell-dialog")).toBeVisible();
    await clickWorld(page, [0, 0, 10], "face");
    await page.getByTestId("shell-thickness").fill("2");
    const wall = lineOf(page, "shell");
    await expect(wall.locator("[data-limit='max']")).toBeVisible({ timeout: 30_000 });
    const { value: wallMax } = await maxOf(wall);
    expect(wallMax).toBeGreaterThan(5);
    expect(wallMax).toBeLessThanOrEqual(10);
    await page.getByTestId("shell-cancel").click();
    await expect(page.getByTestId("shell-dialog")).toHaveCount(0);

    await openModify(page, "offsetFace");
    await expect(page.getByTestId("offset-face-dialog")).toBeVisible();
    await clickWorld(page, [0, 0, 10], "face");
    await page.getByTestId("offset-face-distance").fill("2");
    const offset = lineOf(page, "offset-face");
    // Inward the box is 10 mm high: the top face can go down just under 10 mm. Outward nothing limits it below the size of the model: no "max.",
    // the slider ends at a round bound over the diagonal of the box (30 mm: 50 mm) without the stop.
    await expect(offset.locator("[data-limit='min']")).toBeVisible({ timeout: 30_000 });
    const minText = (await offset.locator("[data-limit='min']").textContent()) ?? "";
    const min = Number(/min\.\s*[−-]([\d,]+)/.exec(minText)?.[1]?.replace(",", ".") ?? Number.NaN);
    expect(min).toBeGreaterThan(9);
    expect(min).toBeLessThan(10);
    await expect(offset.locator("[data-limit='max']")).toHaveCount(0);
    await expect(offset).toContainText("Fläche 1 begrenzt");
    await expect(limitOf(page, "offset-face").locator("[role='slider']")).toHaveAttribute("aria-valuemax", "50");
    await page.getByTestId("offset-face-distance").fill("-12");
    await expect(page.getByTestId("offset-face-hint")).toContainText("Zu klein: −12 mm, mindestens −");
    await expect(page.getByTestId("offset-face-ok")).toBeDisabled();
    await page.getByTestId("offset-face-cancel").click();
  });

  test("the line is never cut and has its room from the start, in every language and every dialog that shows it", async ({ app }) => {
    test.setTimeout(300_000);
    for (const lang of ["de", "en", "es", "fr", "it", "ru"]) {
      // The helper opens any language of the program; its type names the two of the manual.
      const page = await openMain(app, lang as Lang);
      await oneBox(page);
      for (const [tool, dialog, value] of [
        ["fillet", "fillet", "[data-testid^='fillet-radius-']"],
        ["chamfer", "chamfer", "[data-testid^='chamfer-distance-']"],
        ["shell", "shell", "[data-testid='shell-thickness']"],
        ["draft", "draft", null],
        ["offsetFace", "offset-face", "[data-testid='offset-face-distance']"],
      ] as const) {
        const at = `${lang}, ${dialog}`;
        await openModify(page, tool);
        const panel = page.getByTestId(`${dialog}-dialog`);
        await expect(panel).toBeVisible();
        await limitLinesFit(page, dialog, `${at}, nothing chosen`);
        const before = (await panel.boundingBox())!;
        if (value !== null) {
          if (tool === "fillet" || tool === "chamfer") await clickWorld(page, [-5, -10, 10], "edge");
          else await clickWorld(page, [0, 0, 10], "face");
          await page.locator(value).first().fill("2");
          await expect(lineOf(page, dialog).locator("[data-limit]").first()).toBeVisible({ timeout: 45_000 });
          await limitLinesFit(page, dialog, `${at}, limit known`);
          expect((await panel.boundingBox())!.height, `${at}: the dialog keeps its height`).toBe(before.height);
        }
        await page.getByTestId(`${dialog}-cancel`).click();
        await expect(panel).toHaveCount(0);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The view keeps turning while the largest value is searched (owner: performance first).

const perf = process.env.HALFCUBE_PERF === "1";
const run = process.env.HALFCUBE_PERF_RUN ?? new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const TURN_MS = 3000;

interface Frames {
  frames: number;
  medianMs: number;
  p95Ms: number;
  longestMs: number;
  over34Ms: number;
}

interface PerfHooks {
  __halfcube: {
    viewport: { getCameraPose(): { target: number[]; eye: number[]; up: number[] }; setCameraPose(pose: unknown, animate?: boolean): void };
    model: {
      maxValues: {
        shown: { document(): unknown; accuracy(): string };
        watch(request: Record<string, unknown>, listener: (r: { state: string }) => void): () => void;
      };
    };
  };
}

/** Turns the camera for TURN_MS; with `searches` the engine is kept busy with searches of the largest radius the whole time (each another key). */
async function turnWhile(page: Page, searches: boolean): Promise<{ frames: Frames; searchesDone: number; searchesStarted: number }> {
  return page.evaluate(
    async ([ms, withSearches]) => {
      const h = (window as unknown as PerfHooks).__halfcube;
      const pose = h.viewport.getCameraPose();
      const offset = [pose.eye[0]! - pose.target[0]!, pose.eye[1]! - pose.target[1]!, pose.eye[2]! - pose.target[2]!];
      const about = (v: readonly number[], a: number) => [v[0]! * Math.cos(a) - v[1]! * Math.sin(a), v[0]! * Math.sin(a) + v[1]! * Math.cos(a), v[2]!];
      const gaps: number[] = [];
      let started = 0;
      let done = 0;
      const offs: (() => void)[] = [];
      // The fillet step of the open dialog, in the document the shown preview was built for.
      const shownDoc = h.model.maxValues.shown.document() as { timeline: { id: string; type: string }[] };
      const step = shownDoc.timeline.find((s) => s.type === "fillet")?.id ?? "";
      const next = () => {
        if (!withSearches) return;
        started++;
        // Another tolerance makes another key: a new search each time, as another choice of edges would.
        const off = h.model.maxValues.watch(
          { document: h.model.maxValues.shown.document(), accuracy: h.model.maxValues.shown.accuracy(), step, field: "sets[0].radius", isolate: "sets[0].edges", direction: "up", tolerance: 0.001 + started * 1e-6 },
          (r) => {
            if (r.state !== "calc") {
              done++;
              queueMicrotask(next);
            }
          },
        );
        offs.push(off);
      };
      next();
      const start = performance.now();
      let before = start;
      await new Promise<void>((resolve) => {
        const tick = (now: number) => {
          gaps.push(now - before);
          before = now;
          const a = ((now - start) / ms) * 2 * Math.PI;
          const e = about(offset, a);
          h.viewport.setCameraPose({ ...pose, eye: [pose.target[0]! + e[0]!, pose.target[1]! + e[1]!, pose.target[2]! + e[2]!], up: about(pose.up, a) }, false);
          if (now - start < ms) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      });
      for (const off of offs) off();
      const sorted = gaps.slice(1).sort((x, y) => x - y);
      const at = (p: number) => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0) * 10) / 10;
      return {
        frames: { frames: sorted.length, medianMs: at(0.5), p95Ms: at(0.95), longestMs: Math.round((sorted.at(-1) ?? 0) * 10) / 10, over34Ms: sorted.filter((g) => g > 34).length },
        searchesDone: done,
        searchesStarted: started,
      };
    },
    [TURN_MS, searches] as const,
  );
}

test.describe("turning while the largest value is searched", () => {
  test.skip(!perf, "only with HALFCUBE_PERF=1");
  test.beforeEach(() => test.setTimeout(300_000));

  test("the frames while the engine searches are as smooth as without", async ({ app }) => {
    const page = await openMain(app, "de");
    await oneBox(page);
    await openModify(page, "fillet");
    await clickWorld(page, [-5, -10, 10], "edge");
    await page.locator("[data-testid^='fillet-radius-']").first().fill("2");
    await expect(lineOf(page, "fillet").locator("[data-limit='max']")).toBeVisible({ timeout: 30_000 });
    await idle(page);
    await turnWhile(page, false); // warm-up
    const alone = await turnWhile(page, false);
    const searching = await turnWhile(page, true);
    const result = { run, turnMs: TURN_MS, alone, searching };
    const outDir = join(repoRoot, "_build", "perf", run);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "max-value-smooth.json"), JSON.stringify(result, null, 2));
    console.log(`PERF max-value-smooth ${JSON.stringify(result)}`);
    // The engine did search during the turn, and the page never stood still; the frames are reported, compared on a real GPU by the reader.
    expect(searching.searchesDone).toBeGreaterThan(0);
    expect(searching.frames.longestMs).toBeLessThan(500);
    expect(searching.frames.over34Ms).toBeLessThanOrEqual(alone.frames.over34Ms + 5);
  });
});
