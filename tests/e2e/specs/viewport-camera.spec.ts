// The camera of the 3D view: the orthographic projection, the free orbit with its roll and the levelling when
// the turntable comes back, orbiting around the surface point under the pointer, a change of the device pixel ratio while the
// view runs (a window moved to a monitor with another scale), and the recovery from a lost graphics device. Mostly on the demo
// page (?demo=viewport); the device loss also in the main window. Runs in the Electron program.
import type { Page } from "@playwright/test";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { add, cross, normalize, scale, sub, type Vec3 as MathVec3 } from "../../../app/src/viewport/math.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { extrudeWithDialog, makeSketchWithRectangle, openMain } from "../support/files.ts";
import { colourDistance, countDifferentIn, hexToRgb, pixelAt } from "../support/png.ts";
import { clientPointOf, demo, idle, openDemo, renderCount, setView, shootHost, type Ref, type Vec3, type View } from "../support/viewport.ts";

const light = getTheme("praezision").tokens.light;
const background = hexToRgb(light.viewport);
const topFace: Ref = { kind: "face", bodyId: "box", faceId: 1 };

interface Pose {
  target: Vec3;
  eye: Vec3;
  up: Vec3;
  projection: "perspective" | "orthographic";
  orthoHeight: number;
}

/** The demo's view with the fields the camera package added (roll, projection). */
type FullView = View & { roll?: number; projection?: "perspective" | "orthographic" };

const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);
const pose = (page: Page): Promise<Pose> => demo<Pose>(page, "viewport.getCameraPose");
const fullView = (page: Page): Promise<FullView> => demo<FullView>(page, "viewport.getView");
const toClient = async (page: Page, p: readonly number[]): Promise<{ x: number; y: number; depth: number }> => {
  const c = await demo<{ x: number; y: number; depth: number } | null>(page, "viewport.worldToClient", [p]);
  if (!c) throw new Error(`The point ${p.join(", ")} is not in front of the camera.`);
  return c;
};
const pickAt = (page: Page, p: { x: number; y: number }) => demo<{ ref: Ref; point: Vec3 } | null>(page, "viewport.pick", [p.x, p.y]);

/** The camera's own axes from its pose: unit viewing direction and screen right. */
function axesOf(p: Pose): { forward: MathVec3; right: MathVec3 } {
  const forward = normalize(sub(p.target, p.eye));
  return { forward, right: normalize(cross(forward, p.up)) };
}

async function hostBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = await page.getByTestId("viewport-host").boundingBox();
  if (!box) throw new Error("no 3D view");
  return box;
}

/** A point of the view far from the bodies of the demo scene (bottom right). */
async function emptyPoint(page: Page): Promise<{ x: number; y: number }> {
  const box = await hostBox(page);
  return { x: box.x + box.width - 40, y: box.y + box.height - 40 };
}

/** A drag with the middle button from a point; `keys` are held during it (Shift: orbit). */
async function middleDrag(page: Page, from: { x: number; y: number }, dx: number, dy: number, keys: string[] = []): Promise<void> {
  for (const k of keys) await page.keyboard.down(k);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 5 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 5 });
  await page.mouse.up({ button: "middle" });
  for (const k of [...keys].reverse()) await page.keyboard.up(k);
  await idle(page);
}

/** Counts the view events while `action` runs (a transition sends one per frame, an instant change one). */
async function viewEventsDuring(page: Page, action: "turntable"): Promise<number> {
  return page.evaluate(async (mode) => {
    const vp = (window as unknown as { __viewportDemo: { viewport: { on(e: "view", l: () => void): () => void; setOrbitMode(m: string): void; whenIdle(): Promise<void> } } }).__viewportDemo.viewport;
    let n = 0;
    const off = vp.on("view", () => { n++; });
    vp.setOrbitMode(mode);
    await vp.whenIdle();
    off();
    return n;
  }, action);
}

async function bodyPixelDiffers(page: Page, point: { x: number; y: number }): Promise<number> {
  const shot = await shootHost(page);
  const at = shot.at(point);
  return colourDistance(pixelAt(shot.image, Math.round(at.x), Math.round(at.y)), background);
}

test.describe("orthographic projection", () => {
  test("switching keeps the target's size on the screen, the rays become parallel, and switching back restores the view", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    const v0 = await fullView(page);
    const p0 = await pose(page);
    expect(p0.projection).toBe("perspective");
    const { forward, right } = axesOf(p0);
    const a = add(p0.target, scale(right, -10)), b = add(p0.target, scale(right, 10));
    const width = async () => {
      const [A, B] = [await toClient(page, a), await toClient(page, b)];
      return Math.hypot(B.x - A.x, B.y - A.y);
    };
    const w0 = await width();
    // In perspective a point farther away along the view lands elsewhere on the screen ...
    const q = add(p0.target, scale(right, 30)), q2 = add(q, scale(forward, 80));
    const off = async () => {
      const [Q, Q2] = [await toClient(page, q), await toClient(page, q2)];
      return Math.hypot(Q2.x - Q.x, Q2.y - Q.y);
    };
    expect(await off()).toBeGreaterThan(2);

    await demo<void>(page, "viewport.setProjection", ["orthographic"]);
    await idle(page);
    expect(await demo<string>(page, "viewport.getProjection")).toBe("orthographic");
    expect(await width(), "the target keeps its size").toBeCloseTo(w0, 6);
    // ... in orthographic it lands on the same pixel.
    expect(await off()).toBeLessThan(1e-6);
    const p1 = await pose(page);
    expect(p1.projection).toBe("orthographic");
    expect(p1.orthoHeight, "taken once from the camera's own distance").toBeCloseTo(p0.orthoHeight, 9);
    expect((await fullView(page)).distance).toBe(v0.distance);

    await demo<void>(page, "viewport.setProjection", ["perspective"]);
    await idle(page);
    expect(await width()).toBeCloseTo(w0, 6);
    expect(await fullView(page)).toEqual(v0);
    noErrors(app);
  });

  test("picking, zoom towards the cursor, orbit and pan work; only the zoom changes the visible height", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    await demo<void>(page, "viewport.setProjection", ["orthographic"]);
    await idle(page);
    const p = await clientPointOf(page, topFace);
    if (!p) throw new Error("no point on the top face");
    const hit = await pickAt(page, p);
    expect(hit?.ref).toEqual(topFace);

    const h0 = (await pose(page)).orthoHeight;
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(0, -400);
    await idle(page);
    const h1 = (await pose(page)).orthoHeight;
    expect(h1, "zooming in makes the visible height smaller").toBeLessThan(h0 * 0.9);
    const after = await toClient(page, hit!.point);
    expect(Math.abs(after.x - p.x), "the surface point stays under the pointer").toBeLessThan(1.5);
    expect(Math.abs(after.y - p.y)).toBeLessThan(1.5);

    const empty = await emptyPoint(page);
    await middleDrag(page, empty, 120, 60, ["Shift"]);
    expect((await pose(page)).orthoHeight, "orbiting never recomputes the height").toBe(h1);
    await middleDrag(page, empty, -90, 40);
    expect((await pose(page)).orthoHeight, "panning never recomputes the height").toBe(h1);
    noErrors(app);
  });

  test("fit all, zoom to selection, standard views, Home and the 90-degree steps; bodies and grid are drawn", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    await demo<void>(page, "viewport.setProjection", ["orthographic"]);
    await middleDrag(page, await emptyPoint(page), 200, -80, ["Shift"]);
    await demo<void>(page, "viewport.fitAll", [false]);
    await idle(page);
    const box = await hostBox(page);
    const corners = await demo<{ x: number; y: number }[]>(page, "contentCorners");
    expect(corners.length).toBe(8);
    for (const c of corners) {
      expect(c.x).toBeGreaterThanOrEqual(box.x - 1);
      expect(c.x).toBeLessThanOrEqual(box.x + box.width + 1);
      expect(c.y).toBeGreaterThanOrEqual(box.y - 1);
      expect(c.y).toBeLessThanOrEqual(box.y + box.height + 1);
    }

    await demo<void>(page, "viewport.setSelection", [[topFace]]);
    const hBefore = (await pose(page)).orthoHeight;
    expect(await demo<boolean>(page, "viewport.zoomToSelection", [false])).toBe(true);
    await idle(page);
    expect((await pose(page)).orthoHeight, "the top face is smaller than all content").toBeLessThan(hBefore);

    await demo<void>(page, "viewport.alignToAxis", ["+z", false]);
    await idle(page);
    let v = await fullView(page);
    expect(v.elevation).toBeCloseTo(Math.PI / 2, 9);
    expect(v.projection).toBe("orthographic");
    const azimuth = v.azimuth;
    await demo<void>(page, "viewport.turnView", ["left", false]);
    await idle(page);
    v = await fullView(page);
    expect(Math.abs(Math.abs(v.azimuth - azimuth) - Math.PI / 2)).toBeLessThan(1e-9);
    await demo<void>(page, "viewport.tipView", ["down", false]);
    await idle(page);
    v = await fullView(page);
    expect(v.elevation).toBeCloseTo(0, 9);
    expect(v.projection).toBe("orthographic");

    await demo<void>(page, "viewport.setSelection", [[]]);
    await demo<void>(page, "viewport.goHome", [false]);
    await idle(page);
    v = await fullView(page);
    expect(v.azimuth).toBeCloseTo(Math.PI / 4, 9);
    expect(v.projection).toBe("orthographic");
    const p = await clientPointOf(page, topFace);
    if (!p) throw new Error("no point on the top face");
    expect(await bodyPixelDiffers(page, p), "the body is drawn").toBeGreaterThan(30);
    // The grid around the bodies: lines in an empty strip at the bottom of the view.
    const shot = await shootHost(page);
    const w = shot.image.width, h = shot.image.height;
    const ink = countDifferentIn(shot.image, { x0: Math.round(w * 0.05), y0: Math.round(h * 0.8), x1: Math.round(w * 0.3), y1: Math.round(h * 0.95) }, background, 6);
    expect(ink, "grid lines in an empty part of the view").toBeGreaterThan(50);
    noErrors(app);
  });
});

test.describe("orbit modes", () => {
  test("the free orbit goes over the top and rolls; an axis click gives an upright view; the turntable levels a rolled view", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    await demo<void>(page, "viewport.setOrbitMode", ["free"]);
    expect(await demo<string>(page, "viewport.getOrbitMode")).toBe("free");
    const empty = await emptyPoint(page);
    // 330 px at 0.0065 rad per px is about 2.1 rad: from the start view (0.62 rad up) well past the top.
    await middleDrag(page, empty, 0, 330, ["Shift"]);
    const over = await pose(page);
    expect(over.up[2], "upside down after going over the top").toBeLessThan(0);
    expect(over.eye[1] - over.target[1], "the eye is on the back side now").toBeGreaterThan(0);

    await page.getByTestId("nav-end-+z").locator("circle").last().click();
    await idle(page);
    let v = await fullView(page);
    expect(v.roll, "the standard view is upright").toBeUndefined();
    expect(v.elevation).toBeCloseTo(Math.PI / 2, 6);

    // Roll it again: tip down a bit, then sideways about the tilted screen axis.
    await demo<void>(page, "viewport.goHome", [false]);
    await middleDrag(page, empty, 260, 0, ["Shift"]);
    v = await fullView(page);
    expect(Math.abs(v.roll ?? 0), "the free orbit rolled the view").toBeGreaterThan(0.05);
    const eyeDir = axesOf(await pose(page)).forward;
    const events = await viewEventsDuring(page, "turntable");
    expect(events, "the levelling is a transition").toBeGreaterThan(2);
    v = await fullView(page);
    expect(v.roll).toBeUndefined();
    const levelled = await pose(page);
    expect(levelled.up[2]).toBeGreaterThan(0);
    const after = axesOf(levelled).forward;
    for (let i = 0; i < 3; i++) expect(after[i]!, "the eye stays where it is").toBeCloseTo(eyeDir[i]!, 6);

    // With reduced motion the levelling is instant.
    await demo<void>(page, "viewport.setReducedMotion", [true]);
    await demo<void>(page, "viewport.setOrbitMode", ["free"]);
    await middleDrag(page, empty, 240, 0, ["Shift"]);
    expect(Math.abs((await fullView(page)).roll ?? 0)).toBeGreaterThan(0.05);
    expect(await viewEventsDuring(page, "turntable")).toBe(1);
    expect((await fullView(page)).roll).toBeUndefined();
    noErrors(app);
  });

  test("a saved pose with a tilted up vector comes back tilted, with its projection and height", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    await demo<void>(page, "viewport.setOrbitMode", ["free"]);
    await demo<void>(page, "viewport.setProjection", ["orthographic"]);
    await middleDrag(page, await emptyPoint(page), 230, 90, ["Shift"]);
    await page.mouse.move(400, 300);
    await page.mouse.wheel(0, -200);
    await idle(page);
    const saved = await pose(page);
    await demo<void>(page, "viewport.setProjection", ["perspective"]);
    await demo<void>(page, "viewport.setOrbitMode", ["turntable"]);
    await demo<void>(page, "viewport.goHome", [false]);
    await idle(page);
    await demo<void>(page, "viewport.setCameraPose", [saved, false]);
    await idle(page);
    const back = await pose(page);
    expect(back.projection).toBe("orthographic");
    expect(back.orthoHeight).toBeCloseTo(saved.orthoHeight, 9);
    for (let i = 0; i < 3; i++) {
      expect(back.up[i]!).toBeCloseTo(saved.up[i]!, 9);
      expect(back.eye[i]!).toBeCloseTo(saved.eye[i]!, 6);
      expect(back.target[i]!).toBeCloseTo(saved.target[i]!, 9);
    }
    expect(await demo<string>(page, "viewport.getProjection")).toBe("orthographic");
    noErrors(app);
  });
});

test.describe("orbit around the point under the pointer", () => {
  test("a drag, a touchpad swipe and a host-run drag that start over a body keep its surface point on its pixel", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    await demo<void>(page, "viewport.setOrbitPivotMode", ["pointer"]);
    const v0 = await fullView(page);
    const p = await clientPointOf(page, topFace);
    if (!p) throw new Error("no point on the top face");
    const hit = await pickAt(page, p);
    expect(hit?.ref).toEqual(topFace);
    const stays = async (label: string) => {
      const c = await toClient(page, hit!.point);
      expect(Math.abs(c.x - p.x), `${label}: x`).toBeLessThan(1.5);
      expect(Math.abs(c.y - p.y), `${label}: y`).toBeLessThan(1.5);
    };

    await middleDrag(page, p, 70, 45, ["Shift"]);
    expect((await fullView(page)).azimuth).not.toBeCloseTo(v0.azimuth, 3);
    expect((await fullView(page)).target).not.toEqual(v0.target);
    await stays("mouse drag, turntable");

    await setView(page, v0);
    await demo<void>(page, "viewport.setOrbitMode", ["free"]);
    await middleDrag(page, p, -60, 80, ["Shift"]);
    await stays("mouse drag, free orbit");
    await demo<void>(page, "viewport.setOrbitMode", ["turntable"]);

    await setView(page, v0);
    await demo<void>(page, "viewport.setNavigationPreset", ["touchpad"]);
    await page.mouse.move(p.x, p.y);
    await page.mouse.wheel(30, 20);
    await page.mouse.wheel(25, -15);
    await idle(page);
    expect((await fullView(page)).azimuth).not.toBeCloseTo(v0.azimuth, 3);
    await stays("touchpad swipe");
    await demo<void>(page, "viewport.setNavigationPreset", ["mouse"]);

    // The orbit drag mode of the navigation bar runs its own drag: beginOrbit at the press, orbitBy, endOrbit.
    await setView(page, v0);
    await demo<void>(page, "viewport.beginOrbit", [p.x, p.y]);
    await demo<void>(page, "viewport.orbitBy", [50, 20]);
    await demo<void>(page, "viewport.orbitBy", [30, -10]);
    await demo<void>(page, "viewport.endOrbit");
    await idle(page);
    await stays("host-run drag");
    noErrors(app);
  });

  test("over empty space, and with the view centre chosen, the view turns around its target", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    await demo<void>(page, "viewport.setOrbitPivotMode", ["pointer"]);
    const v0 = await fullView(page);
    await middleDrag(page, await emptyPoint(page), 70, 45, ["Shift"]);
    expect((await fullView(page)).target).toEqual(v0.target);

    await setView(page, v0);
    await demo<void>(page, "viewport.setOrbitPivotMode", ["target"]);
    const p = await clientPointOf(page, topFace);
    if (!p) throw new Error("no point on the top face");
    await middleDrag(page, p, 70, 45, ["Shift"]);
    const v1 = await fullView(page);
    expect(v1.target).toEqual(v0.target);
    expect(v1.azimuth).toBeCloseTo(v0.azimuth - 70 * 0.0065, 3);
    noErrors(app);
  });
});

test("a change of the device pixel ratio while the view runs (another monitor): sharp at the new ratio, the camera stays", async ({ app }) => {
  const { page } = app;
  await openDemo(app);
  const v0 = await fullView(page);
  const p = await clientPointOf(page, topFace);
  if (!p) throw new Error("no point on the top face");
  const ratioOfCanvas = () =>
    page.evaluate(() => {
      const c = (window as unknown as { __viewportDemo: { viewport: { canvas: HTMLCanvasElement } } }).__viewportDemo.viewport.canvas;
      return { ratio: c.width / c.clientWidth, dpr: window.devicePixelRatio };
    });
  // Changed at runtime, after the view started, as Chromium does when the window moves to a monitor with another scale.
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const ratio of [1.75, 2, 1.25]) {
      const frames = await renderCount(page);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 0, height: 0, deviceScaleFactor: ratio, mobile: false });
      await expect.poll(async () => (await ratioOfCanvas()).dpr).toBeCloseTo(ratio, 3);
      await expect.poll(async () => (await ratioOfCanvas()).ratio, { message: `the canvas draws at ${ratio}` }).toBeCloseTo(ratio, 1);
      await idle(page);
      expect(await renderCount(page), "a new frame was drawn").toBeGreaterThan(frames);
      expect(await fullView(page), "the camera is untouched").toEqual(v0);
      expect((await pickAt(page, p))?.ref).toEqual(topFace);
      expect(await bodyPixelDiffers(page, p)).toBeGreaterThan(30);
    }
  } finally {
    await cdp.send("Emulation.clearDeviceMetricsOverride");
    await cdp.detach();
  }
  noErrors(app);
});

test.describe("a lost graphics device", () => {
  for (const renderer of ["auto", "webgl2"] as const) {
    test(`is recovered once by itself, with camera, selection and display state (${renderer === "auto" ? "default backend" : "WebGL2, a real context loss"})`, async ({ app }) => {
      const { page } = app;
      await openDemo(app, { renderer });
      await demo<void>(page, "viewport.setProjection", ["orthographic"]);
      await demo<void>(page, "viewport.setOrbitMode", ["free"]);
      await middleDrag(page, await emptyPoint(page), 90, 40, ["Shift"]);
      await demo<void>(page, "viewport.setSelection", [[topFace]]);
      await demo<void>(page, "viewport.setGridVisible", [false]);
      const before = await fullView(page);
      const backend = await demo<{ backend: string }>(page, "viewport.backend");
      await page.evaluate(() => {
        const w = window as unknown as { __oldCanvas: HTMLCanvasElement; __viewportDemo: { viewport: { canvas: HTMLCanvasElement } } };
        w.__oldCanvas = w.__viewportDemo.viewport.canvas;
      });
      const frames = await renderCount(page);

      expect(await demo<string>(page, "viewport.debugLoseGraphics")).toBe("restored");
      await idle(page);
      expect(await fullView(page), "the camera is kept").toEqual(before);
      expect(await demo<Ref[]>(page, "viewport.getSelection")).toEqual([topFace]);
      expect(await demo<string>(page, "viewport.getProjection")).toBe("orthographic");
      expect(await demo<string>(page, "viewport.getOrbitMode")).toBe("free");
      expect((await demo<{ backend: string }>(page, "viewport.backend")).backend).toBe(backend.backend);
      const canvas = await page.evaluate(() => {
        const w = window as unknown as { __oldCanvas: HTMLCanvasElement; __viewportDemo: { viewport: { canvas: HTMLCanvasElement } } };
        return { replaced: w.__oldCanvas !== w.__viewportDemo.viewport.canvas, oldAttached: w.__oldCanvas.isConnected, count: document.querySelectorAll("[data-viewport-canvas]").length };
      });
      expect(canvas).toEqual({ replaced: true, oldAttached: false, count: 1 });
      expect(await renderCount(page)).toBeGreaterThan(frames);
      expect((await demo<{ geometries: number }>(page, "viewport.resourceStats")).geometries, "the bodies are on the new device").toBeGreaterThan(0);

      const p = await clientPointOf(page, topFace);
      if (!p) throw new Error("no point on the top face");
      expect((await pickAt(page, p))?.ref).toEqual(topFace);
      expect(await bodyPixelDiffers(page, p), "the bodies are drawn again").toBeGreaterThan(30);
      // The new canvas has the input listeners: a pan moves the view.
      await middleDrag(page, await emptyPoint(page), 60, 0);
      expect((await fullView(page)).target).not.toEqual(before.target);
      await expect(page.getByRole("alert")).toHaveCount(0);
      noErrors(app);
    });
  }

  test("when the recovery fails the view shows HC-VIEW-003, and Restart brings it back", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    expect(await demo<string>(page, "viewport.debugLoseGraphics", [{ failRecovery: true }])).toBe("failed");
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("HC-VIEW-003");
    await expect(alert).toContainText("The 3D view stopped: the connection to the graphics card was lost and could not be restored");
    await expect(alert).toContainText("made to fail on purpose");
    await page.getByTestId("viewport-restart").click();
    await expect(alert).toHaveCount(0);
    await page.waitForFunction(() => {
      const vp = (window as unknown as { __viewportDemo?: { viewport?: { canvas: HTMLCanvasElement } } }).__viewportDemo?.viewport;
      return vp?.canvas.isConnected === true;
    });
    await idle(page);
    const p = await clientPointOf(page, topFace);
    if (!p) throw new Error("no point on the top face");
    expect((await pickAt(page, p))?.ref).toEqual(topFace);
    expect(await bodyPixelDiffers(page, p)).toBeGreaterThan(30);
    noErrors(app);
  });

  test("a device that is lost again right after its recovery is not recovered a second time: HC-VIEW-003", async ({ app }) => {
    const { page } = app;
    await openDemo(app);
    expect(await demo<string>(page, "viewport.debugLoseGraphics")).toBe("restored");
    await idle(page);
    expect(await demo<string>(page, "viewport.debugLoseGraphics")).toBe("failed");
    await expect(page.getByRole("alert")).toContainText("HC-VIEW-003");
    await expect(page.getByRole("alert")).toContainText("lost again");
    noErrors(app);
  });

  test("in the main window the view comes back with the body and the camera", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await makeSketchWithRectangle(page);
    await extrudeWithDialog(page, "10");
    type Vp = { setProjection(p: string): void; whenIdle(): Promise<void>; getView(): unknown; resourceStats(): { geometries: number }; debugLoseGraphics(): Promise<string> };
    const result = await page.evaluate(async () => {
      const vp = (window as unknown as { __halfcube: { viewport: Vp } }).__halfcube.viewport;
      vp.setProjection("orthographic");
      await vp.whenIdle();
      const before = JSON.stringify(vp.getView());
      const outcome = await vp.debugLoseGraphics();
      await vp.whenIdle();
      return { outcome, same: JSON.stringify(vp.getView()) === before, geometries: vp.resourceStats().geometries };
    });
    expect(result.outcome).toBe("restored");
    expect(result.same, "the camera is kept").toBe(true);
    expect(result.geometries).toBeGreaterThan(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    // The extruded body is drawn: the middle of the 3D view is not the background.
    const box = await hostBox(page);
    expect(await bodyPixelDiffers(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBeGreaterThan(20);
    noErrors(app);
  });
});
