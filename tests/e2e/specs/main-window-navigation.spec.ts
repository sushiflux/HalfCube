// The quick options of the navigation bar (orbit kind, display style, projection, grid), their start values and the navigation
// settings in the settings dialog, and the labels at the ends of the origin axes in the 3D view. Runs in the Electron program with
// the native engine; the 3D view's own state is read through the test hooks (window.__halfcube.viewport).
import type { Page } from "@playwright/test";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNoHorizontalOverflow, expectNotTruncated, expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

interface ViewState {
  azimuth: number;
  elevation: number;
  distance: number;
}
interface Vp {
  getDisplayStyle(): string;
  getProjection(): string;
  getOrbitMode(): string;
  getOrbitAroundPointer(): boolean;
  getView(): ViewState;
  whenIdle(): Promise<void>;
  orbitBy(dx: number, dy: number): void;
  setView(view: ViewState, animate?: boolean): void;
  beginOrbit(x: number, y: number): void;
  endOrbit(): void;
}
interface Hooks {
  __halfcube: { viewport: Vp | null; editor: unknown };
  __orbitLog?: string[];
}

async function openMain(app: AppUnderTest, search: string): Promise<void> {
  const { page } = app;
  await app.open(`?screen=main&${search}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as unknown as Hooks).__halfcube?.viewport), undefined, { timeout: 60_000 });
}

const state = (page: Page) =>
  page.evaluate(() => {
    const vp = (window as unknown as Hooks).__halfcube.viewport as Vp;
    return { style: vp.getDisplayStyle(), projection: vp.getProjection(), orbit: vp.getOrbitMode(), atPointer: vp.getOrbitAroundPointer() };
  });
const view = (page: Page): Promise<ViewState> =>
  page.evaluate(async () => {
    const vp = (window as unknown as Hooks).__halfcube.viewport as Vp;
    await vp.whenIdle();
    const v = vp.getView();
    return { azimuth: v.azimuth, elevation: v.elevation, distance: v.distance };
  });
const orbitBy = (page: Page, dx: number, dy: number) =>
  page.evaluate(async ([x, y]) => {
    const vp = (window as unknown as Hooks).__halfcube.viewport as Vp;
    vp.orbitBy(x as number, y as number);
    await vp.whenIdle();
  }, [dx, dy]);

/**
 * Puts the pointer on the tag of an axis until its tooltip shows, and returns the box of the tag it hovered. The tags are placed from the view's events and a
 * ResizeObserver, so after the first frame (slow on a loaded machine) a tag can still move, and the tooltip is read from pointer moves only: one move onto a
 * box read earlier may land beside the tag. Every try reads the box again and comes onto it from a point above.
 */
async function hoverTag(page: Page, axis: "x" | "y" | "z", text: string): Promise<{ x: number; y: number; width: number; height: number }> {
  const tag = page.getByTestId(`origin-axis-${axis}`);
  let hovered = { x: 0, y: 0, width: 0, height: 0 };
  await expect(async () => {
    const box = await tag.boundingBox();
    if (!box) throw new Error("no tag");
    hovered = box;
    await page.mouse.move(box.x + box.width / 2, box.y - 40);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 2 });
    await expect(page.getByTestId("origin-axis-tip")).toHaveText(text, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  return hovered;
}

async function startSketchOnTop(page: Page): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
}

function layoutTargets(page: Page): Targets {
  return {
    titlebar: page.getByTestId("titlebar"),
    toolbar: page.getByTestId("toolbar"),
    tree: page.getByTestId("browser-tree"),
    contextBar: page.getByTestId("context-bar"),
    viewport: page.getByTestId("viewport"),
    navbar: page.getByTestId("navbar"),
    navigator: page.getByTestId("axis-navigator"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
  };
}

const STYLES = [
  { id: "shaded", en: "Shaded" },
  { id: "shadedHidden", en: "Shaded with hidden edges" },
  { id: "shadedEdges", en: "Shaded with visible edges" },
  { id: "wireframe", en: "Wireframe" },
  { id: "wireframeHidden", en: "Wireframe with hidden edges" },
  { id: "wireframeVisible", en: "Wireframe, visible edges only" },
] as const;

test.describe("the quick options of the navigation bar", () => {
  test("every entry of the display menu sets the style of the 3D view, every projection entry the projection", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    const display = page.getByTestId("nav-display");
    expect(await state(page)).toMatchObject({ style: "shadedEdges", projection: "perspective" });
    await expect(display).toHaveAccessibleName("Display: Shaded with visible edges, Perspective");

    for (const style of STYLES) {
      await display.click();
      await expect(page.getByTestId("nav-display-menu")).toBeVisible();
      await page.getByTestId(`nav-display-${style.id}`).click();
      await expect(page.getByTestId("nav-display-menu")).toHaveCount(0);
      expect((await state(page)).style, style.id).toBe(style.id);
      await expect(display).toHaveAccessibleName(`Display: ${style.en}, Perspective`);
      // The tooltip names style and projection; the button's glyph shows the style.
      await expect(page.locator("[data-tip]").filter({ has: display })).toHaveAttribute("data-tip", `Display · ${style.en}, Perspective`);
    }

    for (const [id, name] of [["orthographic", "Orthographic"], ["perspective", "Perspective"]] as const) {
      await display.click();
      await page.getByTestId(`nav-projection-${id}`).click();
      expect((await state(page)).projection, id).toBe(id);
      await expect(display).toHaveAccessibleName(`Display: Wireframe, visible edges only, ${name}`);
    }
    expect(app.errors).toEqual([]);
  });

  test("the open menu marks the current entry of both groups with a check mark (aria-checked, accent line, bold) and groups them", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("nav-display").click();
    const menu = page.getByTestId("nav-display-menu");
    await expect(menu.getByRole("group", { name: "Display" }).getByRole("menuitemradio")).toHaveCount(6);
    await expect(menu.getByRole("group", { name: "Projection" }).getByRole("menuitemradio")).toHaveCount(2);
    await expect(page.getByTestId("nav-display-shadedEdges")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("nav-projection-perspective")).toHaveAttribute("aria-checked", "true");
    for (const id of ["shaded", "shadedHidden", "wireframe", "wireframeHidden", "wireframeVisible"]) await expect(page.getByTestId(`nav-display-${id}`)).toHaveAttribute("aria-checked", "false");
    // Not colour alone: the current entry is bold and carries the accent line and the check mark.
    const weight = (id: string) => page.getByTestId(id).evaluate((el) => Number(getComputedStyle(el).fontWeight));
    expect(await weight("nav-display-shadedEdges")).toBeGreaterThan(await weight("nav-display-shaded"));
    expect(await page.getByTestId("nav-display-shadedEdges").locator("svg").count()).toBe(2);
    expect(await page.getByTestId("nav-display-shaded").locator("svg").count()).toBe(1);
    await page.keyboard.press("Escape");
    expect(app.errors).toEqual([]);
  });

  test("the orbit is a split button: the chevron chooses free or fixed up axis orbiting, the icon switches the drag mode", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    const orbit = page.getByTestId("nav-orbit");
    const choose = page.getByTestId("nav-orbit-choose");
    expect((await state(page)).orbit).toBe("turntable");
    await expect(orbit).toHaveAccessibleName("Orbit: Orbit with a fixed up axis");

    await choose.click();
    const menu = page.getByTestId("nav-orbit-menu");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("nav-orbit-free")).toContainText("In any direction, also upside down");
    await expect(page.getByTestId("nav-orbit-turntable")).toContainText("Z stays vertical, the horizon stays level");
    await expect(page.getByTestId("nav-orbit-turntable")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("nav-orbit-free").click();
    await expect(menu).toHaveCount(0);
    expect((await state(page)).orbit).toBe("free");
    await expect(orbit).toHaveAccessibleName("Orbit: Free orbit");
    // Choosing a kind does not switch the drag mode on by itself.
    await expect(orbit).toHaveAttribute("aria-pressed", "false");

    await orbit.click();
    await expect(orbit).toHaveAttribute("aria-pressed", "true");
    await choose.click();
    await page.getByTestId("nav-orbit-turntable").click();
    expect((await state(page)).orbit).toBe("turntable");
    // The mode stays on while the kind changes.
    await expect(orbit).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(orbit).toHaveAttribute("aria-pressed", "false");
    expect(app.errors).toEqual([]);
  });

  test("the orbit drag mode announces its drag to the view (beginOrbit at the press, endOrbit at the release); pan and zoom do not", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.evaluate(() => {
      const vp = (window as unknown as Hooks).__halfcube.viewport as Vp;
      const log: string[] = [];
      (window as unknown as Hooks).__orbitLog = log;
      const begin = vp.beginOrbit.bind(vp);
      const end = vp.endOrbit.bind(vp);
      vp.beginOrbit = (x, y) => {
        log.push(`begin ${Math.round(x)},${Math.round(y)}`);
        begin(x, y);
      };
      vp.endOrbit = () => {
        log.push("end");
        end();
      };
    });
    const host = await page.getByTestId("viewport-host").boundingBox();
    if (!host) throw new Error("no view");
    const x = Math.round(host.x + host.width * 0.4);
    const y = Math.round(host.y + host.height * 0.5);
    const drag = async () => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 50, y + 15, { steps: 4 });
      await page.mouse.up();
    };
    const log = () => page.evaluate(() => (window as unknown as Hooks).__orbitLog ?? []);

    await page.getByTestId("nav-pan").click();
    await drag();
    await page.getByTestId("nav-zoom").click();
    await drag();
    expect(await log()).toEqual([]);

    await page.getByTestId("nav-orbit").click();
    const before = await view(page);
    await drag();
    expect(await log()).toEqual([`begin ${x},${y}`, "end"]);
    const after = await view(page);
    expect(after.azimuth === before.azimuth && after.elevation === before.elevation, "the drag turned the view").toBe(false);
    expect(app.errors).toEqual([]);
  });

  test("keyboard: Up opens a menu and puts the focus on the current entry, the arrows move, Enter takes, Esc and Tab give the focus back; Space toggles the grid", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    const display = page.getByTestId("nav-display");
    const menu = page.getByTestId("nav-display-menu");

    await display.focus();
    await page.keyboard.press("ArrowUp");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("nav-display-shadedEdges")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("nav-display-wireframe")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    await expect(display).toBeFocused();
    expect((await state(page)).style).toBe("wireframe");

    // The arrows run through both groups; End is the last entry (orthographic); Esc closes without changing anything.
    await page.keyboard.press("Enter");
    await expect(menu).toBeVisible();
    await expect(page.getByTestId("nav-display-wireframe")).toBeFocused();
    await page.keyboard.press("End");
    // End is the last entry of the menu: the quick option "All opaque" after the two groups; the arrow up reaches orthographic.
    await expect(page.getByTestId("nav-all-opaque")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("nav-projection-orthographic")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(display).toBeFocused();
    expect((await state(page)).projection).toBe("perspective");
    await display.press("ArrowUp");
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Space");
    await expect(menu).toHaveCount(0);
    expect((await state(page)).projection).toBe("orthographic");

    // Tab closes the menu and leaves the focus on its button.
    await display.press("ArrowUp");
    await expect(menu).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(menu).toHaveCount(0);
    await expect(display).toBeFocused();

    // The orbit menu the same way: Enter on the chevron, the current entry has the focus, Up moves to free orbiting.
    const choose = page.getByTestId("nav-orbit-choose");
    await choose.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("nav-orbit-turntable")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByTestId("nav-orbit-free")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("nav-orbit-menu")).toHaveCount(0);
    await expect(choose).toBeFocused();
    expect((await state(page)).orbit).toBe("free");

    // Only one menu is open at a time.
    await choose.press("ArrowUp");
    await expect(page.getByTestId("nav-orbit-menu")).toBeVisible();
    await display.click();
    await expect(page.getByTestId("nav-orbit-menu")).toHaveCount(0);
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");

    // Space on the grid button toggles it.
    const grid = page.getByTestId("nav-grid");
    await grid.focus();
    await expect(grid).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Space");
    await expect(grid).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-tip]").filter({ has: grid })).toHaveAttribute("data-tip", "Grid · off, click to show");
    await page.keyboard.press("Space");
    await expect(grid).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-tip]").filter({ has: grid })).toHaveAttribute("data-tip", "Grid · on, click to hide");
    expect(app.errors).toEqual([]);
  });

  for (const lang of ["en", "de"] as const) {
    test(`opening and closing the menus moves nothing, at the narrowest width, and the menus stay inside the window (${lang === "de" ? "German" : "English"})`, async ({ app }) => {
      const { page } = app;
      await openMain(app, `lang=${lang}`);
      const width = await app.setWidth(NARROWEST_WIDTH);
      const targets = layoutTargets(page);
      const start = await snapshot(page, targets);
      await expectNoHorizontalOverflow(page, "main window");

      for (const [button, menu] of [["nav-orbit-choose", "nav-orbit-menu"], ["nav-display", "nav-display-menu"]] as const) {
        await page.getByTestId(button).click();
        await expect(page.getByTestId(menu)).toBeVisible();
        expectNothingMoved(start, await snapshot(page, targets), `${menu} open`);
        const box = await page.getByTestId(menu).boundingBox();
        if (!box) throw new Error("no menu box");
        expect(box.x, `${menu} left edge`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${menu} right edge`).toBeLessThanOrEqual(width);
        expect(box.y, `${menu} top edge`).toBeGreaterThanOrEqual(0);
        // Every entry is shown in full.
        for (const item of await page.getByTestId(menu).getByRole("menuitemradio").all()) await expectNotTruncated(item, `${menu} entry`);
        await page.keyboard.press("Escape");
        await expect(page.getByTestId(menu)).toHaveCount(0);
        expectNothingMoved(start, await snapshot(page, targets), `${menu} closed`);
      }
      // The bar itself lies completely inside the 3D view, and picking an entry moves nothing either.
      const bar = await page.getByTestId("navbar").boundingBox();
      const vp = await page.getByTestId("viewport").boundingBox();
      if (!bar || !vp) throw new Error("no boxes");
      expect(bar.x).toBeGreaterThanOrEqual(vp.x);
      expect(bar.x + bar.width).toBeLessThanOrEqual(vp.x + vp.width);
      await page.getByTestId("nav-display").click();
      await page.getByTestId("nav-display-wireframeHidden").click();
      await page.getByTestId("nav-display").click();
      await page.getByTestId("nav-projection-orthographic").click();
      expectNothingMoved(start, await snapshot(page, targets), "styles chosen");
      expect(app.errors).toEqual([]);
    });
  }
});

test.describe("start values and navigation settings", () => {
  test("the start values are in the settings dialog; they change nothing in the open window and apply to the next window", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-view").click();
    await expect.poll(() => page.url()).toContain("settings=view");
    // The defaults.
    await expect(page.getByTestId("start-display-shadedEdges")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("start-projection-perspective")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("start-grid")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("start-display-wireframeVisible").click();
    await page.getByTestId("start-projection-orthographic").click();
    await page.getByTestId("start-grid").click();
    await expect(page.getByTestId("start-grid")).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("settings-tab-navigation").click();
    await expect.poll(() => page.url()).toContain("settings=navigation");
    await expect(page.getByTestId("start-orbit-turntable")).toHaveAttribute("aria-checked", "true");
    await page.getByTestId("start-orbit-free").click();

    // Stored at once, but the open window keeps its own state.
    await expect.poll(() => ["startDisplayStyle", "startProjection", "startGrid", "startOrbitMode"].map((k) => app.settings.read(`settings.${k}`))).toEqual([
      "wireframeVisible",
      "orthographic",
      "off",
      "free",
    ]);
    await page.keyboard.press("Escape");
    expect(await state(page)).toMatchObject({ style: "shadedEdges", projection: "perspective", orbit: "turntable" });
    await expect(page.getByTestId("nav-grid")).toHaveAttribute("aria-pressed", "true");

    // A new window (a reload) starts with them, and the bar shows them.
    await page.reload();
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await page.waitForFunction(() => Boolean((window as unknown as Hooks).__halfcube?.viewport), undefined, { timeout: 60_000 });
    await expect.poll(() => state(page)).toMatchObject({ style: "wireframeVisible", projection: "orthographic", orbit: "free" });
    await expect(page.getByTestId("nav-display")).toHaveAccessibleName("Display: Wireframe, visible edges only, Orthographic");
    await expect(page.getByTestId("nav-orbit")).toHaveAccessibleName("Orbit: Free orbit");
    await expect(page.getByTestId("nav-grid")).toHaveAttribute("aria-pressed", "false");
    // The bar still switches this window by itself.
    await page.getByTestId("nav-grid").click();
    await expect(page.getByTestId("nav-grid")).toHaveAttribute("aria-pressed", "true");
    expect(app.errors).toEqual([]);
  });

  test("the input device switches the navigation at once: the mouse wheel zooms, on the touchpad a two-finger swipe orbits; the choice is stored", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    const host = await page.getByTestId("viewport-host").boundingBox();
    if (!host) throw new Error("no view");
    const wheel = async (dy: number): Promise<void> => {
      await page.mouse.move(host.x + host.width * 0.5, host.y + host.height * 0.55);
      await page.mouse.wheel(0, dy);
    };

    const v0 = await view(page);
    await wheel(200);
    const v1 = await view(page);
    expect(v1.distance, "a wheel notch zooms with the mouse").toBeGreaterThan(v0.distance);
    expect([v1.azimuth, v1.elevation]).toEqual([v0.azimuth, v0.elevation]);

    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-navigation").click();
    await expect(page.getByTestId("input-mouse")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("input-device-help")).toContainText("the wheel zooms");
    await page.getByTestId("input-touchpad").click();
    await expect(page.getByTestId("input-touchpad")).toHaveAttribute("aria-checked", "true");
    // The description names the gestures of the touchpad.
    await expect(page.getByTestId("input-device-help")).toHaveText("Swipe with two fingers to orbit, with Shift held to pan; pinch to zoom.");
    await expect.poll(() => app.settings.read("settings.inputDevice")).toBe("touchpad");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);

    const t0 = await view(page);
    await wheel(120);
    const t1 = await view(page);
    expect(t1.distance, "a swipe does not zoom on the touchpad").toBeCloseTo(t0.distance, 6);
    expect(t1.azimuth === t0.azimuth && t1.elevation === t0.elevation, "a swipe orbits on the touchpad").toBe(false);

    // Back to the mouse: zooming again.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-navigation").click();
    await page.getByTestId("input-mouse").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-dialog")).toHaveCount(0);
    const m0 = await view(page);
    await wheel(200);
    expect((await view(page)).distance).toBeGreaterThan(m0.distance);
    expect(app.errors).toEqual([]);
  });

  test("orbiting about the point under the pointer is on by default and switches off at once; the navigation tab is in the address and survives a reload", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    expect((await state(page)).atPointer).toBe(true);
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-tab-navigation").click();
    await expect.poll(() => page.url()).toContain("settings=navigation");
    const toggle = page.getByTestId("orbit-at-pointer");
    await expect(toggle).toHaveAttribute("aria-checked", "true");
    await expect(toggle).toHaveAccessibleName("Orbit around the point under the pointer");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await expect(page.getByTestId("setting-orbit-at-pointer")).toContainText("Off");
    expect((await state(page)).atPointer).toBe(false);
    await expect.poll(() => app.settings.read("settings.orbitAtPointer")).toBe("off");

    await page.reload();
    await expect(page.getByTestId("settings-dialog")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("settings-tab-navigation")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("orbit-at-pointer")).toHaveAttribute("aria-checked", "false");
    await page.waitForFunction(() => Boolean((window as unknown as Hooks).__halfcube?.viewport), undefined, { timeout: 60_000 });
    await expect.poll(async () => (await state(page)).atPointer).toBe(false);
    expect(app.errors).toEqual([]);
  });

  for (const lang of ["en", "de"] as const) {
    test(`the settings tabs keep their rows in place when a choice changes and show every option in full at the narrowest width (${lang === "de" ? "German" : "English"})`, async ({ app }) => {
      const { page } = app;
      await openMain(app, `lang=${lang}&settings=navigation`);
      await expect(page.getByTestId("settings-dialog")).toBeVisible();
      await app.setWidth(NARROWEST_WIDTH);
      const rows: Targets = {
        dialog: page.getByTestId("settings-dialog"),
        device: page.getByTestId("setting-input-device"),
        pivot: page.getByTestId("setting-orbit-at-pointer"),
        orbit: page.getByTestId("setting-start-orbit"),
        wheel: page.getByTestId("setting-wheel-zoom"),
      };
      const start = await snapshot(page, rows);
      await page.getByTestId("input-touchpad").click();
      expectNothingMoved(start, await snapshot(page, rows), "input device changed");
      await page.getByTestId("orbit-at-pointer").click();
      expectNothingMoved(start, await snapshot(page, rows), "orbit point switched");
      await page.getByTestId("start-orbit-free").click();
      expectNothingMoved(start, await snapshot(page, rows), "orbit kind chosen");
      for (const id of ["input-mouse", "input-touchpad", "start-orbit-free", "start-orbit-turntable", "wheel-zoom-down-out", "wheel-zoom-down-in"]) await expectNotTruncated(page.getByTestId(id), id);
      await expectNotTruncated(page.getByTestId("input-device-help"), "input device description");

      await page.getByTestId("settings-tab-view").click();
      for (const style of STYLES) await expectNotTruncated(page.getByTestId(`start-display-${style.id}`), style.id);
      const view0 = await snapshot(page, { dialog: page.getByTestId("settings-dialog"), display: page.getByTestId("setting-start-display"), grid: page.getByTestId("setting-start-grid") });
      await page.getByTestId("start-grid").click();
      await page.getByTestId("start-projection-orthographic").click();
      await page.getByTestId("start-display-wireframe").click();
      expectNothingMoved(view0, await snapshot(page, { dialog: page.getByTestId("settings-dialog"), display: page.getByTestId("setting-start-display"), grid: page.getByTestId("setting-start-grid") }), "start values chosen");
      await expectNoHorizontalOverflow(page, "settings dialog");
      expect(app.errors).toEqual([]);
    });
  }
});

test.describe("the labels at the origin axes", () => {
  const tags = (page: Page) => page.locator("[data-testid^='origin-axis-'][data-axis]");

  async function overlapsOverlays(page: Page): Promise<string[]> {
    return page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect();
      const blockers = Array.from(document.querySelectorAll("[data-testid='axis-navigator'],[data-testid='navbar']"));
      const bad: string[] = [];
      for (const tag of Array.from(document.querySelectorAll("[data-testid^='origin-axis-'][data-axis]"))) {
        const a = rect(tag);
        for (const b of blockers.map(rect)) if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) bad.push(`${tag.getAttribute("data-axis")} over a bar or the navigator`);
      }
      return bad;
    });
  }

  test("Right, Back, Top by default with the tooltip, X Y Z with the setting; they follow the view and stay clear of the navigator and the bar", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await expect(tags(page)).toHaveCount(3);
    for (const [axis, word, tip] of [["x", "Right", "X axis · points right"], ["y", "Back", "Y axis · points back"], ["z", "Top", "Z axis · points up"]] as const) {
      const tag = page.getByTestId(`origin-axis-${axis}`);
      await expect(tag).toHaveText(word);
      await expect(tag).toHaveAccessibleName(tip);
    }

    // The tooltip appears under the pointer and goes away again.
    const tipBox = await hoverTag(page, "x", "X axis · points right");
    await page.mouse.move(tipBox.x + tipBox.width / 2, tipBox.y - 60);
    await expect(page.getByTestId("origin-axis-tip")).toHaveCount(0);

    // They follow the camera: a turn moves the tags; never over the axis navigator or the bar, whatever the view.
    expect(await overlapsOverlays(page)).toEqual([]);
    const before = await tags(page).evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())));
    await orbitBy(page, 90, 30);
    await expect.poll(() => tags(page).evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())))).not.toEqual(before);
    for (let i = 0; i < 8; i++) {
      await orbitBy(page, 70, i % 2 === 0 ? 25 : -35);
      expect(await overlapsOverlays(page), `view ${i}`).toEqual([]);
    }

    // The axis-label setting: X, Y, Z in a ring.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("axis-xyz").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("origin-axis-labels")).toHaveAttribute("data-labels", "xyz");
    for (const axis of ["x", "y", "z"]) await expect(page.getByTestId(`origin-axis-${axis}`)).toHaveText(axis.toUpperCase());
    await expect(page.getByTestId("origin-axis-x")).toHaveAccessibleName("X axis · points right");
    expect(app.errors).toEqual([]);
  });

  test("shown only while the origin axes are drawn: not without the grid, not in a sketch; and in German the words and tooltips are German", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=de");
    await expect(tags(page)).toHaveCount(3);
    await expect(page.getByTestId("origin-axis-x")).toHaveText("Rechts");
    await expect(page.getByTestId("origin-axis-y")).toHaveText("Hinten");
    await expect(page.getByTestId("origin-axis-z")).toHaveText("Oben");
    await expect(page.getByTestId("origin-axis-z")).toHaveAccessibleName("Z-Achse · zeigt nach oben");
    const tipBox = await hoverTag(page, "x", "X-Achse · zeigt nach rechts");
    await page.mouse.move(tipBox.x + tipBox.width / 2, tipBox.y - 60);

    await page.getByTestId("nav-grid").click();
    await expect(tags(page)).toHaveCount(0);
    await page.getByTestId("nav-grid").click();
    await expect(tags(page)).toHaveCount(3);

    await startSketchOnTop(page);
    await expect(tags(page)).toHaveCount(0);
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("finish-sketch")).toHaveCount(0);
    // Starting a sketch turns the camera to the plane (an animation), and Finish sketch keeps the camera wherever that turn is: when it has reached the top view,
    // the Z axis points at the camera and has no tag. So the camera is set to a fixed oblique view first, and the tags are counted in that view.
    await view(page);
    await page.evaluate(() => {
      const vp = (window as unknown as Hooks).__halfcube.viewport as Vp;
      const now = vp.getView();
      vp.setView({ ...now, azimuth: Math.PI / 4, elevation: 0.6 }, false);
    });
    await expect(tags(page)).toHaveCount(3);
    expect(app.errors).toEqual([]);
  });

  // The tags keep clear of every overlay of the work area, so an overlay that covers a tag hides it. When that overlay goes again (a notice that came for a
  // moment while the engine was busy, a panel that closed) the tag has to come back at once, without the camera moving: the layer places its tags from the
  // camera's events, but what it must stay clear of changes without one.
  test("a tag that an overlay covered comes back when the overlay is gone, with no camera move in between", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    await expect(tags(page)).toHaveCount(3);
    const box = (await page.getByTestId("origin-axis-x").boundingBox())!;
    // A stand-in for any overlay, laid over the place of the tag X (and well around it); it takes no pointer events.
    await page.evaluate(([x, y, w, h]) => {
      const host = document.querySelector("[data-testid='origin-axis-labels']")!.parentElement!;
      const cover = document.createElement("div");
      cover.setAttribute("data-overlay", "");
      cover.setAttribute("data-testid", "probe-overlay");
      cover.style.cssText = `position:fixed;pointer-events:none;left:${(x as number) - 120}px;top:${(y as number) - 120}px;width:${(w as number) + 240}px;height:${(h as number) + 240}px`;
      host.appendChild(cover);
    }, [box.x, box.y, box.width, box.height]);
    // The camera moves a little (the tags are placed again): the tag under the overlay is not shown.
    await orbitBy(page, 1, 1);
    await expect(page.getByTestId("origin-axis-x")).toHaveCount(0);
    const turned = await view(page);
    await page.evaluate(() => document.querySelector("[data-testid='probe-overlay']")!.remove());
    // The camera stands where it stood; the tag is back.
    await expect(page.getByTestId("origin-axis-x")).toHaveCount(1);
    expect(await view(page)).toEqual(turned);
    expect(app.errors).toEqual([]);
  });

  test("the tags take no clicks: a drag that starts on a tag still orbits, and nothing else moves when they appear", async ({ app }) => {
    const { page } = app;
    await openMain(app, "lang=en");
    const x = await page.getByTestId("origin-axis-x").boundingBox();
    if (!x) throw new Error("no tag");
    const hit = await page.evaluate(([px, py]) => document.elementFromPoint(px as number, py as number)?.closest("[data-testid]")?.getAttribute("data-testid"), [x.x + x.width / 2, x.y + x.height / 2]);
    expect(hit, "the element under a tag is the 3D view, not the tag").not.toMatch(/^origin-axis-/);
    // The grid off and on again: the frames of the window stay (the layer is an overlay).
    const targets = layoutTargets(page);
    const withTags = await snapshot(page, targets);
    await page.getByTestId("nav-grid").click();
    await expect(tags(page)).toHaveCount(0);
    expectNothingMoved(withTags, await snapshot(page, targets), "tags hidden");
    expect(app.errors).toEqual([]);
  });
});
