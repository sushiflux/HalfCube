// What the first QA round could not check, now in the standing suite: the origin axes and planes chosen by a click (revolve, mirror,
// construction plane at an angle, emboss direction), the solids on a construction plane and on a body face, a hole at a sketch point and the "lost"
// state per field of the hole, the cosmetic thread of a hole and the thread of a bolt and of a hole in several views, and the formula error of the
// number fields of extrude, revolve, hole, thread, sweep and emboss. German and English, in the
// Electron program with the native engine.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { bodyShown, box, clickWorld, dialogLayout, frameRow, mm, must, openFromMenu, openMain, reloadChanged, run, shown, snapshot } from "../support/block4.ts";
import { cameraSettled } from "../support/faces.ts";
import type { Lang } from "../support/paths.ts";

type Words = Record<Lang, string>;
const REFERENCE_LOST: Words = { en: "Reference lost", de: "Bezug verloren" };
const PLACE_LOST: Words = { en: "The chosen place does not exist any more. Choose it again.", de: "Den gewählten Ort gibt es nicht mehr. Wähle ihn neu." };

const idsOf = (r: Record<string, unknown>, key: "circles" | "points" | "lines"): string[] => (r.added as Record<string, string[]>)[key]!;

/** A plate of 60 x 40 x 10 mm and a sketch on its top face with two circles of 8 mm, at (30, 20) and at (15, 20). */
async function plate(page: Page): Promise<{ body: string; feature: string; sketch: string; circle: string; centre: string; circle2: string; centre2: string }> {
  const b = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
  await bodyShown(page, b.body);
  await must(page, "sketch.create", { face: { body: b.body, face: `${b.feature}:top` } });
  const a = await must(page, "sketch.circle.add", { center: { x: 30, y: 20 }, diameter: "8 mm" });
  const c = await must(page, "sketch.circle.add", { center: { x: 15, y: 20 }, diameter: "8 mm" });
  const sketch = await must(page, "sketch.finish", {});
  return { ...b, sketch: sketch.sketch as string, circle: idsOf(a, "circles")[0]!, centre: idsOf(a, "points")[0]!, circle2: idsOf(c, "circles")[0]!, centre2: idsOf(c, "points")[0]! };
}

const bodies = (page: Page) => shown(page).then((all) => all.filter((b) => !b.preview));

test.describe("origin axes and planes chosen by a click", () => {
  for (const lang of ["en", "de"] as const) {
    test(`revolve: the X axis of the origin is clicked in the view and turns the area (${lang})`, async ({ app }) => {
      test.setTimeout(90_000);
      const page = await openMain(app, lang);
      await must(page, "sketch.create", { plane: "xy" });
      await must(page, "sketch.circle.add", { center: { x: 30, y: 10 }, diameter: "8 mm" });
      await must(page, "sketch.finish", {});
      await page.getByTestId("tool-revolve").click();
      await expect(page.getByTestId("revolve-dialog")).toBeVisible();
      await frameRow(page, [0, 0, 0], [60, 0, 0]);
      await clickWorld(page, [30, 10, 0], "profile");
      await clickWorld(page, [20, 0, 0], "construction");
      const axis = page.getByTestId("revolve-axis");
      await expect(axis).toHaveAttribute("data-chosen", "true");
      await expect(axis).toContainText(lang === "de" ? "X-Achse" : "X axis");
      await expect(page.getByTestId("revolve-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("revolve-ok").click();
      await expect(page.getByTestId("revolve-dialog")).toHaveCount(0);
      const step = (await snapshot(page)).timeline.find((f) => f.type === "revolve") as unknown as { axis: { kind: string; axis: string } };
      expect(step.axis).toEqual({ kind: "originAxis", axis: "x" });
      // A disc of 4 mm radius turned around an axis 10 mm from its centre: 2 pi 10 * pi 16.
      await expect.poll(async () => (await bodies(page))[0]?.volume ?? 0, { timeout: 30_000 }).toBeCloseTo(2 * Math.PI * 10 * Math.PI * 16, 0);
    });

    test(`mirror: a body is clicked, then a plane of the origin (${lang})`, async ({ app }) => {
      test.setTimeout(90_000);
      const page = await openMain(app, lang);
      const b = await box(page, { w: 20, d: 20, h: 10, x: 40, y: 30 });
      await bodyShown(page, b.body);
      await openFromMenu(page, "create", "mirror");
      await expect(page.getByTestId("mirror-dialog")).toBeVisible();
      await frameRow(page, [0, 0, 0], [60, 0, 0]);
      await clickWorld(page, [40, 30, 10], "face");
      await expect(page.getByTestId("mirror-objects")).toHaveAttribute("data-chosen", "true");
      await clickWorld(page, [2, 2, 0], "plane");
      const plane = page.getByTestId("mirror-plane");
      await expect(plane).toHaveAttribute("data-chosen", "true");
      await expect(plane).toContainText(/\((XY|XZ|YZ)\)/);
      await expect(page.getByTestId("mirror-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("mirror-ok").click();
      await expect(page.getByTestId("mirror-dialog")).toHaveCount(0);
      const step = (await snapshot(page)).timeline.find((f) => f.type === "mirror") as unknown as { plane: { kind: string } };
      expect(step.plane.kind).toBe("originPlane");
      await expect.poll(async () => (await bodies(page)).length, { timeout: 30_000 }).toBe(2);
      const [first, second] = await bodies(page);
      expect(second!.volume).toBeCloseTo(first!.volume, 3);
    });

    test(`construction plane at an angle: a plane and an axis of the origin are clicked (${lang})`, async ({ app }) => {
      test.setTimeout(90_000);
      const page = await openMain(app, lang);
      await openFromMenu(page, "construct", "constructionPlane-angle");
      await expect(page.getByTestId("construction-dialog")).toBeVisible();
      await frameRow(page, [0, 0, 0], [60, 0, 0]);
      await clickWorld(page, [2, 2, 0], "plane");
      await expect(page.getByTestId("construction-plane")).toHaveAttribute("data-chosen", "true");
      await clickWorld(page, [20, 0, 0], "construction");
      await expect(page.getByTestId("construction-axis")).toHaveAttribute("data-chosen", "true");
      await expect(page.getByTestId("construction-axis")).toContainText(lang === "de" ? "X-Achse" : "X axis");
      await page.getByTestId("construction-angle").fill("30");
      await expect(page.getByTestId("construction-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("construction-ok").click();
      await expect(page.getByTestId("construction-dialog")).toHaveCount(0);
      const step = (await snapshot(page)).timeline.find((f) => f.type === "constructionPlane") as unknown as { definition: { kind: string; axis: { kind: string }; angle: { value: number } } };
      expect(step.definition.kind).toBe("angle");
      expect(step.definition.axis.kind).toBe("originAxis");
      expect(step.definition.angle.value).toBe(30);
    });

    test(`emboss: the direction is the Z axis of the origin, clicked in the view (${lang})`, async ({ app }) => {
      test.setTimeout(90_000);
      const page = await openMain(app, lang);
      const b = await box(page, { w: 60, d: 40, h: 10, x: 30, y: 20 });
      await bodyShown(page, b.body);
      // The area lies in a plane above the plate and is carried down onto its top face along the direction that is chosen.
      const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(30) });
      await expect(page.getByTestId(`timeline-step-${level.feature as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
      await must(page, "sketch.create", { constructionPlane: level.feature });
      await must(page, "sketch.circle.add", { center: { x: 30, y: 20 }, diameter: "8 mm" });
      await must(page, "sketch.finish", {});
      await openFromMenu(page, "create", "emboss");
      await expect(page.getByTestId("emboss-dialog")).toBeVisible();
      await frameRow(page, [0, 0, 10], [60, 0, 10]);
      await clickWorld(page, [30, 20, 30], "profile");
      await clickWorld(page, [45, 10, 10], "face");
      await clickWorld(page, [0, 0, 15], "construction");
      const direction = page.getByTestId("emboss-direction");
      await expect(direction).toHaveAttribute("data-chosen", "true");
      await expect(direction).toContainText(lang === "de" ? "Z-Achse" : "Z axis");
      await expect(page.getByTestId("emboss-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("emboss-ok").click();
      await expect(page.getByTestId("emboss-dialog")).toHaveCount(0);
      const step = (await snapshot(page)).timeline.find((f) => f.type === "emboss") as unknown as { direction: { kind: string; axis: string } };
      expect(step.direction).toEqual({ kind: "originAxis", axis: "z" });
    });
  }

  test("emboss: a hint of what is cut off at the border of a face is only the tooltip of the face field, no message of its own", async ({ app }) => {
    const page = await openMain(app, "en");
    await plate(page);
    await openFromMenu(page, "create", "emboss");
    await expect(page.getByTestId("emboss-dialog")).toBeVisible();
    const tip = await page.getByTestId("emboss-faces").evaluate((el) => el.closest(".hc-tip")?.getAttribute("data-tip") ?? "");
    expect(tip).toContain("cut off");
  });
});

test.describe("solids on a construction plane and on a body face", () => {
  for (const lang of ["en", "de"] as const) {
    test(`a box stands on a construction plane and a cylinder on the top face of a body (${lang})`, async ({ app }) => {
      test.setTimeout(90_000);
      const page = await openMain(app, lang);
      const first = await box(page, { w: 20, d: 20, h: 10, x: 40, y: 30 });
      await bodyShown(page, first.body);
      const level = await must(page, "constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(25) });
      await expect(page.getByTestId(`timeline-step-${level.feature as string}`)).toHaveAttribute("data-state", "ok", { timeout: 30_000 });
      await openFromMenu(page, "create", "box");
      await expect(page.getByTestId("box-dialog")).toBeVisible();
      await frameRow(page, [20, 30, 25], [60, 30, 25]);
      await clickWorld(page, [40, 30, 25], "construction");
      await expect(page.getByTestId("box-plane")).toHaveAttribute("data-chosen", "true");
      await expect(page.getByTestId("box-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("box-ok").click();
      await expect(page.getByTestId("box-dialog")).toHaveCount(0);
      await expect.poll(async () => (await bodies(page)).length, { timeout: 30_000 }).toBe(2);
      const onPlane = (await bodies(page)).find((b) => b.id !== first.body)!;
      expect(onPlane.bbox.min.z).toBeCloseTo(25, 3);

      await openFromMenu(page, "create", "cylinder");
      await expect(page.getByTestId("cylinder-dialog")).toBeVisible();
      await frameRow(page, [20, 30, 10], [60, 30, 10]);
      await clickWorld(page, [40, 30, 10], "face");
      await expect(page.getByTestId("cylinder-plane")).toHaveAttribute("data-chosen", "true");
      await expect(page.getByTestId("cylinder-ok")).toBeEnabled({ timeout: 30_000 });
      await page.getByTestId("cylinder-ok").click();
      await expect(page.getByTestId("cylinder-dialog")).toHaveCount(0);
      await expect.poll(async () => (await bodies(page)).length, { timeout: 30_000 }).toBe(3);
      const onFace = (await bodies(page)).find((b) => b.id !== first.body && b.id !== onPlane.id)!;
      expect(onFace.bbox.min.z).toBeCloseTo(10, 3);
    });
  }
});

test.describe("a hole at a sketch point, and its place lost field by field", () => {
  for (const lang of ["en", "de"] as const) {
    test(`the place is the centre point of a sketch circle: the field names it without an id, the hole is made (${lang})`, async ({ app }) => {
      test.setTimeout(90_000);
      const page = await openMain(app, lang);
      const p = await plate(page);
      const made = await must(page, "hole.create", { points: [{ sketch: p.sketch, point: p.centre }], body: p.body, diameter: "5 mm" });
      await page.getByTestId(`timeline-step-${made.feature as string}`).dblclick();
      await expect(page.getByTestId("hole-dialog")).toBeVisible();
      const text = ((await page.getByTestId("hole-points").textContent()) ?? "").trim();
      expect(text).toMatch(lang === "de" ? /Skizze\d+/ : /Sketch\d+/);
      expect(text).not.toMatch(/\b[a-z]{1,3}\d+\b/);
      await expect.poll(async () => (await bodies(page))[0]?.volume ?? 0, { timeout: 30_000 }).toBeLessThan(60 * 40 * 10 - 50);
    });

    for (const field of ["face", "edge1", "edge2"] as const) {
      test(`${field} gone: only that field says "${REFERENCE_LOST[lang]}", the sentence stands once in the line (${lang})`, async ({ app }) => {
        test.setTimeout(120_000);
        const first = await openMain(app, lang);
        const b = await box(first, { w: 60, d: 40, h: 10, x: 30, y: 20 });
        await bodyShown(first, b.body);
        await must(first, "hole.create", {
          face: { body: b.body, face: `${b.feature}:top` },
          edge1: `${b.feature}:edge:top-front`,
          distance1: "20 mm",
          edge2: `${b.feature}:edge:top-left`,
          distance2: "15 mm",
          diameter: "5 mm",
        });
        const page = await reloadChanged(app, lang, (doc) => {
          const hole = doc.timeline.find((f) => f.type === "hole") as unknown as { placement: { face: { face: string }; edge1: { edge: string }; edge2: { edge: string } } };
          const place = hole.placement;
          if (field === "face") place.face.face = `${b.feature}:top:gone`;
          else place[field].edge = `${b.feature}:edge:gone`;
        });
        const id = (await snapshot(page)).timeline.find((f) => f.type === "hole")!.id as string;
        await page.getByTestId(`timeline-step-${id}`).dblclick();
        await expect(page.getByTestId("hole-dialog")).toBeVisible({ timeout: 30_000 });
        const hint = page.getByTestId("hole-hint");
        await expect(hint).toHaveText(PLACE_LOST[lang], { timeout: 30_000 });
        await expect(hint).toHaveAttribute("data-source", "lost");
        for (const other of ["face", "edge1", "edge2"] as const) {
          const pill = page.getByTestId(`hole-${other}`);
          if (other === field) {
            await expect(pill).toHaveAttribute("data-lost", "true");
            await expect(pill).toContainText(REFERENCE_LOST[lang]);
          } else {
            await expect(pill).not.toHaveAttribute("data-lost", "true");
          }
        }
        const text = await page.getByTestId("hole-panel").innerText();
        expect(text.split(PLACE_LOST[lang]).length - 1).toBe(1);
      });
    }
  }
});

/** The things the viewport draws of the cosmetic threads (the group the view hides while there is none). */
const threadsDrawn = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const group = (window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): unknown } } }).__halfcube.viewport;
    return (group.paneViewport(0) as { threads: { group: { visible: boolean } } }).threads.group.visible;
  });

test.describe("threads", () => {
  test("a hole with a cosmetic thread: the thread is drawn, and a plain hole draws none", async ({ app }) => {
    test.setTimeout(90_000);
    const page = await openMain(app, "en");
    const p = await plate(page);
    await must(page, "hole.create", { points: [{ sketch: p.sketch, point: p.centre2 }], body: p.body, diameter: "5 mm" });
    await expect.poll(async () => (await bodies(page))[0]?.volume ?? Infinity, { timeout: 30_000 }).toBeLessThan(60 * 40 * 10 - 50);
    expect(await threadsDrawn(page)).toBe(false);
    await must(page, "hole.create", { points: [{ sketch: p.sketch, point: p.centre }], body: p.body, diameter: "5 mm", threaded: true, size: "M5" });
    await expect.poll(() => threadsDrawn(page), { timeout: 30_000 }).toBe(true);
  });

  test("a thread on a bolt and in a hole, seen from the side, along the axis, orthographic and perspective", async ({ app }, testInfo) => {
    test.setTimeout(150_000);
    const shots = process.env.HALFCUBE_VIEW_SHOTS;
    if (shots) mkdirSync(shots, { recursive: true });
    const page = await openMain(app, "en");
    const bolt = await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20), centerX: 0, centerY: 0 });
    const block = await box(page, { w: 30, d: 30, h: 20, x: 60, y: 0 });
    await bodyShown(page, bolt.body as string);
    await bodyShown(page, block.body);
    await must(page, "sketch.create", { face: { body: block.body, face: `${block.feature}:top` } });
    const ring = await must(page, "sketch.circle.add", { center: { x: 60, y: 0 }, diameter: "10 mm" });
    const sketch = await must(page, "sketch.finish", {});
    const hole = await must(page, "hole.create", { points: [{ sketch: sketch.sketch, point: idsOf(ring, "points")[0] }], body: block.body, diameter: "8 mm", throughAll: true });
    await expect.poll(async () => (await bodies(page)).find((b) => b.id === block.body)?.volume ?? Infinity, { timeout: 30_000 }).toBeLessThan(30 * 30 * 20 - 100);
    const names = (id: string) => bodies(page).then((all) => all.find((b) => b.id === id)!.faces);
    const side = (await names(bolt.body as string)).find((n) => /side/.test(n))!;
    const external = await run(page, "thread.create", { body: bolt.body, face: side, size: "M10" });
    expect(external.ok, JSON.stringify(external)).toBe(true);
    const wall = (await names(block.body)).find((n) => n.startsWith(`${hole.feature as string}:`) && /side|wall|lateral|bore/.test(n));
    const internal = wall ? await run(page, "thread.create", { body: block.body, face: wall, size: "M8", internal: true }) : null;
    await expect.poll(() => threadsDrawn(page), { timeout: 30_000 }).toBe(true);
    // Both threads (the bolt's and the hole's) are handed to the view as things to draw.
    expect(await page.evaluate(() => ((window as unknown as { __halfcube: { viewport: { paneViewport(slot: number): unknown } } }).__halfcube.viewport.paneViewport(0) as { cosmeticThreads: unknown[] }).cosmeticThreads.length)).toBe(2);

    const pose = (eye: [number, number, number], target: [number, number, number]) =>
      page.evaluate(
        ([e, t]) => {
          const vp = (window as unknown as { __halfcube: { viewport: { getCameraPose(): Record<string, unknown>; setCameraPose(p: unknown, animate: boolean): void } } }).__halfcube.viewport;
          vp.setCameraPose({ ...vp.getCameraPose(), target: t, eye: e, orthoHeight: 0.83 * Math.hypot(e[0] - t[0], e[1] - t[1], e[2] - t[2]) }, false);
        },
        [eye, target] as const,
      );
    const shoot = async (name: string): Promise<void> => {
      await cameraSettled(page);
      if (shots) await page.screenshot({ path: join(shots, `${name}.png`) });
      else await page.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    };
    await pose([50, -130, 60], [30, 0, 10]);
    await shoot("thread-perspective-side");
    await pose([60, -1, 70], [60, 0, 10]);
    await shoot("thread-perspective-axis-hole");
    await pose([0, -1, 45], [0, 0, 10]);
    await shoot("thread-perspective-axis-bolt");
    for (const id of ["orthographic", "perspective"] as const) {
      await page.getByTestId("nav-display").click();
      await page.getByTestId(`nav-projection-${id}`).click();
      await pose([50, -130, 60], [30, 0, 10]);
      await shoot(`thread-${id}-side`);
      await pose([60, -1, 70], [60, 0, 10]);
      await shoot(`thread-${id}-axis-hole`);
      expect(await threadsDrawn(page)).toBe(true);
    }
    // The thread inside the block lies behind the body's faces: hidden, like the hole (cosmetic-thread.spec.ts checks the pixels).
    await pose([90, -40, 40], [60, 0, 10]);
    await shoot("thread-hidden-part");
    await pose([22, -32, 24], [0, 0, 10]);
    await shoot("thread-bolt-close");
    expect(internal === null || internal.ok, JSON.stringify(internal)).toBe(true);
  });
});

test.describe("a formula error moves nothing: the functions the first round left out", () => {
  // Every step is made through the command interface and edited in its dialog, where the number field is there from the start.
  const dialogs: { type: string; field: string; text: string; before?: (page: Page) => Promise<void> }[] = [
    { type: "extrude", field: "extrude-distance", text: "5 mm +" },
    { type: "revolve", field: "revolve-angle", text: "5 +" },
    { type: "hole", field: "hole-diameter", text: "5 mm +" },
    { type: "thread", field: "thread-length", text: "5 mm +", before: async (page) => page.getByTestId("thread-full").click() },
    { type: "sweep", field: "sweep-twist", text: "5 +" },
    { type: "emboss", field: "emboss-depth", text: "1 mm +" },
  ];
  for (const lang of ["en", "de"] as const) {
    test(`the number field of extrude, revolve, hole, thread, sweep and emboss: a typed formula error says so at once and moves nothing (${lang})`, async ({ app }) => {
      test.setTimeout(150_000);
      const page = await openMain(app, lang);
      const p = await plate(page);
      const steps: Record<string, string> = {};
      steps.emboss = (await must(page, "emboss.create", { profiles: [{ sketch: p.sketch, region: p.circle }], faces: [{ body: p.body, face: `${p.feature}:top` }], depth: "1 mm" })).feature as string;
      steps.hole = (await must(page, "hole.create", { points: [{ sketch: p.sketch, point: p.centre2 }], body: p.body, diameter: "5 mm" })).feature as string;
      await must(page, "sketch.create", { plane: "xy" });
      const c2 = await must(page, "sketch.circle.add", { center: { x: 100, y: 20 }, diameter: "8 mm" });
      const s2 = await must(page, "sketch.finish", {});
      steps.extrude = (await must(page, "extrude.create", { sketch: s2.sketch, region: idsOf(c2, "circles")[0], distance: "5 mm" })).feature as string;
      await must(page, "sketch.create", { plane: "xy" });
      const c3 = await must(page, "sketch.circle.add", { center: { x: 100, y: 80 }, diameter: "8 mm" });
      const s3 = await must(page, "sketch.finish", {});
      steps.revolve = (await must(page, "revolve.create", { profiles: [{ sketch: s3.sketch, region: idsOf(c3, "circles")[0] }], axis: { kind: "originAxis", axis: "x" } })).feature as string;
      await must(page, "sketch.create", { plane: "yz" });
      const c4 = await must(page, "sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "6 mm" });
      const s4 = await must(page, "sketch.finish", {});
      await must(page, "sketch.create", { plane: "xy" });
      const l5 = await must(page, "sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 30, y: 0 } });
      const s5 = await must(page, "sketch.finish", {});
      const cyl = await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20), centerX: 150, centerY: 0 });
      await bodyShown(page, cyl.body as string);
      const side = (await bodies(page)).find((b) => b.id === cyl.body)!.faces.find((n) => /side/.test(n))!;
      steps.thread = (await must(page, "thread.create", { body: cyl.body, face: side, size: "M10" })).feature as string;
      const sweep = await run(page, "sweep.create", { profiles: [{ sketch: s4.sketch, region: idsOf(c4, "circles")[0] }], path: [{ kind: "sketchCurve", sketch: s5.sketch, curve: idsOf(l5, "lines")[0] }] });
      if (sweep.ok) steps.sweep = sweep.result!.feature as string;

      for (const d of dialogs) {
        const step = steps[d.type];
        if (step === undefined) continue;
        await page.getByTestId(`timeline-step-${step}`).dblclick();
        await expect(page.getByTestId(`${d.type}-dialog`)).toBeVisible({ timeout: 30_000 });
        if (d.before) await d.before(page);
        const field = page.getByTestId(d.field);
        await expect(field).toBeVisible();
        await field.click();
        const before = await dialogLayout(page, `${d.type}-panel`, /^$/);
        await field.fill("");
        await field.pressSequentially(d.text);
        // The message shows before any blur or click, and nothing in the window moved.
        await expect(field, `${d.type}: the field is marked`).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByTestId(`${d.type}-hint`), `${d.type}: the line says it`).toHaveAttribute("data-invalid", "true");
        expect(await dialogLayout(page, `${d.type}-panel`, /^$/), `${d.type}: nothing moves`).toEqual(before);
        await expect(page.getByTestId(`${d.type}-ok`)).toBeDisabled();
        await page.getByTestId(`${d.type}-cancel`).click();
        await expect(page.getByTestId(`${d.type}-dialog`)).toHaveCount(0);
      }
      expect(Object.keys(steps).sort()).toEqual(["emboss", "extrude", "hole", "revolve", "sweep", "thread"]);
    });
  }
});
