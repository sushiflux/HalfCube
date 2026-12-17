// The cosmetic thread in the 3D view among solid bodies, in the real program, with WebGPU when available and with the WebGL2 fallback:
//   - a closed body hides the threads inside it and behind it, like it hides their holes and bolts: not one pixel of them is seen through a wall in the
//     styles without hidden lines, orthographic and perspective, from near and from far;
//   - the styles with hidden lines show them dashed, like the hidden edges;
//   - the thread of a free bolt is seen on it along its whole length: both fine lines at the core diameter and the ring at its end;
//   - the open circle of a hole's thread holds on the face it lies on, also where the view skims that face.
// The view is compared with itself without the threads, so every changed pixel is one of theirs.
import type { Page } from "@playwright/test";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { cameraBasis, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { CosmeticThread } from "../../../app/src/viewport/thread-cosmetic.ts";
import type { BodyData, DisplayStyle } from "../../../app/src/viewport/types.ts";
import { loadMesh } from "../../fixtures/meshes/meshes.ts";
import { changedPixels, demoTarget, type CanvasShot } from "../support/edge-lines.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { demo, idle, openDemo } from "../support/viewport.ts";

const renderers = ["auto", "webgl2"] as const;
const label = (r: (typeof renderers)[number]) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");

/** A cylinder of 20 mm standing on the ground, 20 mm high, with a thread on its lower 14 mm. */
const BOLT = { radius: 10, core: 8.5, length: 14 } as const;
const bolt: CosmeticThread = { stepId: "t1", origin: [0, 0, 0], direction: [0, 0, 1], length: BOLT.length, majorDiameter: 2 * BOLT.radius, minorDiameter: 2 * BOLT.core, internal: false };
/** The threads of two holes: across the line of sight and along it, beside the bolt. */
const holes: CosmeticThread[] = [
  { stepId: "t2", origin: [16, 0, 10], direction: [0, 1, 0], length: 5, majorDiameter: 6, minorDiameter: 5, internal: true },
  { stepId: "t3", origin: [-16, 0, 10], direction: [0, 0, -1], length: 5, majorDiameter: 6, minorDiameter: 5, internal: true },
];
/** A closed block around all of them, its walls 1 mm away from the nearest thread. */
const around = boxBody("wall", [-20, -11, -1], [20, 11, 21]);

const VIEWS: readonly ViewState[] = (["orthographic", "perspective"] as const).flatMap((projection) =>
  ([[-Math.PI / 2, 0.3, 90], [0.6, 0.5, 90], [2.5, -0.4, 60], [-1.2, 0.45, 600]] as const).map(([azimuth, elevation, distance]) => ({ target: [0, 0, 10] as [number, number, number], azimuth, elevation, distance, projection })),
);
const nameOf = (v: ViewState) => `${v.projection}, azimuth ${v.azimuth.toFixed(1)}, elevation ${v.elevation}, distance ${v.distance}`;

async function openScene(app: AppUnderTest, renderer: (typeof renderers)[number], bodies: BodyData[]): Promise<void> {
  await openDemo(app, { panel: false, ...(renderer === "webgl2" ? { renderer } : {}) });
  for (const [path, value] of [["setGridVisible", false], ["setOriginVisible", false], ["setSketches", []], ["setPreview", null], ["setBodies", bodies]] as const) await demo<void>(app.page, `viewport.${path}`, [value]);
  await idle(app.page);
}

/** The view as drawn without and with these threads. */
async function pair(page: Page, threads: readonly CosmeticThread[]): Promise<{ without: CanvasShot; shown: CanvasShot }> {
  const shoot = async (items: readonly CosmeticThread[] | null) => {
    await demo<void>(page, "viewport.setCosmeticThreads", [items]);
    await idle(page);
    return demoTarget(page).capture();
  };
  return { without: await shoot(null), shown: await shoot(threads) };
}

/** Turns the camera to a view in the view's own projection (setView alone keeps the projection the viewport has). */
async function turnTo(page: Page, view: ViewState): Promise<void> {
  await demo<void>(page, "viewport.setProjection", [view.projection, false]);
  await demo<void>(page, "viewport.setView", [view, false]);
  await idle(page);
  expect((await demo<ViewState>(page, "viewport.getView")).projection ?? "perspective").toBe(view.projection);
}

/** How many of these points in space have no line of the threads within two pixels of their place in the picture. */
async function withoutLine(page: Page, without: CanvasShot, shown: CanvasShot, points: number[][]): Promise<number> {
  const at = await demoTarget(page).project(points);
  return at.filter((p) => {
    const x = Math.round((p!.x - shown.rect.left) * shown.scale), y = Math.round((p!.y - shown.rect.top) * shown.scale);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const o = ((y + dy) * shown.image.width + x + dx) * 4;
      if ([0, 1, 2].some((c) => Math.abs(shown.image.data[o + c]! - without.image.data[o + c]!) > 12)) return false;
    }
    return true;
  }).length;
}

const setStyle = (page: Page, style: DisplayStyle) => demo<void>(page, "viewport.setDisplayStyle", [style]);

for (const renderer of renderers) {
  test(`a closed wall hides the threads behind it, and only the styles with hidden lines draw them dashed (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openScene(app, renderer, [around]);
    const through: string[] = [];
    for (const view of VIEWS) {
      await turnTo(page, view);
      for (const style of ["shaded", "shadedEdges", "wireframeVisible", "shadedHidden", "wireframeHidden"] as const) {
        await setStyle(page, style);
        const { without, shown } = await pair(page, [bolt, ...holes]);
        const changed = changedPixels(without.image, shown.image, 2);
        if (style === "shadedHidden" || style === "wireframeHidden") expect(changed, `${style}, ${nameOf(view)}: the hidden threads are drawn`).toBeGreaterThan(view.distance > 300 ? 10 : 100);
        else if (changed > 0) through.push(`${style}, ${nameOf(view)}: ${changed} pixels`);
      }
    }
    expect(through, "pixels of threads seen through a closed wall").toEqual([]);
    expect(app.errors).toEqual([]);
  });

  test(`the thread of a free bolt is seen on it along its whole length (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openScene(app, renderer, [loadMesh("cylinder").body]);
    for (const style of ["shadedEdges", "shaded", "wireframeVisible"] as const) {
      await setStyle(page, style);
      for (const view of VIEWS.filter((v) => v.elevation > 0)) {
        await turnTo(page, view);
        const { without, shown } = await pair(page, [bolt]);
        // Where the lines are seen: on the surface of the bolt, at the core radius to both sides of the axis as the camera sees it; the ring on its front half.
        const basis = cameraBasis(view);
        const seen = view.projection === "perspective" ? [0, 1, 2].map((i) => [0, 0, BOLT.length / 2][i]! - basis.eye[i]!) : [...basis.forward];
        const flat = Math.hypot(seen[0]!, seen[1]!);
        const front = [-seen[0]! / flat, -seen[1]! / flat] as const;
        const side = [-front[1], front[0]] as const;
        const lift = Math.sqrt(BOLT.radius ** 2 - BOLT.core ** 2);
        const lines: Record<string, number[][]> = { left: [], right: [], ring: [] };
        for (let i = 1; i < 40; i++) {
          const z = (BOLT.length * i) / 40;
          for (const [key, sign] of [["left", -1], ["right", 1]] as const) lines[key]!.push([side[0] * sign * BOLT.core + front[0] * lift, side[1] * sign * BOLT.core + front[1] * lift, z]);
          const a = ((i / 40 - 0.5) * Math.PI) * 0.9;
          lines.ring!.push([(front[0] * Math.cos(a) + side[0] * Math.sin(a)) * BOLT.radius, (front[1] * Math.cos(a) + side[1] * Math.sin(a)) * BOLT.radius, BOLT.length]);
        }
        for (const [key, points] of Object.entries(lines)) {
          expect(await withoutLine(page, without, shown, points), `${key} line, ${style}, ${nameOf(view)}: points of ${points.length} without a line`).toBe(0);
        }
      }
    }
    expect(app.errors).toEqual([]);
  });

  test(`the open circle of a hole's thread holds on its face, also at grazing angles (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openScene(app, renderer, [boxBody("plate", [-20, -20, 0], [20, 20, 10])]);
    const radius = 8;
    const hole: CosmeticThread = { stepId: "t1", origin: [0, 0, 10], direction: [0, 0, -1], length: 8, majorDiameter: 2 * radius, minorDiameter: 14, internal: true };
    // Three quarters of the circle, a little inside its ends: the gap is the quarter x > 0, y > 0.
    const points = Array.from({ length: 60 }, (_, i) => (Math.PI / 2) * (1.05 + (2.9 * i) / 59)).map((a) => [radius * Math.cos(a), radius * Math.sin(a), 10]);
    for (const projection of ["orthographic", "perspective"] as const) {
      for (const [azimuth, elevation, distance] of [[0.4, 0.06, 90], [1.9, 0.12, 60], [-1.2, 0.5, 90], [2.7, 1.5, 90], [0.9, 0.35, 500]] as const) {
        const view: ViewState = { target: [0, 0, 10], azimuth, elevation, distance, projection };
        await turnTo(page, view);
        const { without, shown } = await pair(page, [hole]);
        expect(await withoutLine(page, without, shown, points), `${nameOf(view)}: points of ${points.length} without a line`).toBe(0);
      }
    }
    expect(app.errors).toEqual([]);
  });
}
