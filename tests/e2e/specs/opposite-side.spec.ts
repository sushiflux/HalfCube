// The button "Gegenseite" beside the axis navigator of every view, in the real program: one click looks at the target from exactly the
// opposite side from any view (standard or free, perspective or orthographic), with the animated view change of the navigator and without
// animation when motion is reduced, a second click returns, it belongs to its own view, it is disabled with the reason of the navigator's
// lock in a coupled view of the multi-view and works in sketch mode, it has a name, a tooltip and a focus ring in both languages, a size
// like the Home button, can be used with the keyboard, and moves nothing of the layout.
import type { Page } from "@playwright/test";
import { cameraBasis, viewFromOppositeSide, type ViewState } from "../../../app/src/viewport/camera.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { NARROWEST_WIDTH } from "../support/paths.ts";

type Vec3 = [number, number, number];

interface View {
  target: Vec3;
  azimuth: number;
  elevation: number;
  distance: number;
  roll?: number;
  projection?: string;
}
interface Pane {
  getView(): View;
  getTargetView(): View;
  setView(view: View, animate?: boolean): void;
  showStandardView(name: string, animate?: boolean): void;
  setProjection(projection: string, animate?: boolean): void;
  setReducedMotion(mode: boolean | "auto"): void;
  whenIdle(): Promise<void>;
}
interface Group extends Pane {
  paneViewport(slot: number): Pane | null;
  paneCount(): number;
  getActiveSlot(): number;
}
interface Hooks {
  __halfcube: { viewport: Group | null };
}

async function openMain(app: AppUnderTest, search = "lang=en"): Promise<Page> {
  const { page } = app;
  // These specs aim at the free perspective view (the program starts orthographic).
  await app.open(`?screen=main&${search}`, { "settings.startProjection": "perspective" });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
  return page;
}

const group = (page: Page) => ({
  view: (slot?: number) => page.evaluate((s) => { const g = (window as unknown as Hooks).__halfcube.viewport!; return (s === undefined ? g : g.paneViewport(s)!).getView(); }, slot),
  goal: (slot?: number) => page.evaluate((s) => { const g = (window as unknown as Hooks).__halfcube.viewport!; return (s === undefined ? g : g.paneViewport(s)!).getTargetView(); }, slot),
  idle: () => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle()),
  set: (view: View) => page.evaluate((v) => (window as unknown as Hooks).__halfcube.viewport!.setView(v, false), view),
  standard: (name: string) => page.evaluate((n) => (window as unknown as Hooks).__halfcube.viewport!.showStandardView(n, false), name),
  projection: (p: string) => page.evaluate((x) => (window as unknown as Hooks).__halfcube.viewport!.setProjection(x, false), p),
});

const close = (a: readonly number[], b: readonly number[], digits = 8) => {
  for (let i = 0; i < 3; i++) expect(a[i]!).toBeCloseTo(b[i]!, digits);
};
const asState = (v: View): ViewState => ({ target: v.target, azimuth: v.azimuth, elevation: v.elevation, distance: v.distance, ...(v.roll !== undefined ? { roll: v.roll } : {}), ...(v.projection === "orthographic" ? { projection: "orthographic" as const } : {}) });

/** The two views look at the same target from opposite sides: negated direction, same up, distance and projection. */
function expectOpposite(before: View, after: View): void {
  const a = cameraBasis(asState(before)), b = cameraBasis(asState(after));
  close(b.forward, [-a.forward[0], -a.forward[1], -a.forward[2]]);
  close(b.up, a.up);
  close(after.target, before.target);
  expect(after.distance).toBeCloseTo(before.distance, 9);
  expect(after.projection ?? "perspective").toBe(before.projection ?? "perspective");
}

const button = (page: Page) => page.getByTestId("nav-opposite");

test.describe("the button Gegenseite", () => {
  test("Front becomes Back, Top becomes Bottom with the same up, and a second click returns", async ({ app }) => {
    const page = await openMain(app);
    const g = group(page);
    await expect(button(page)).toBeVisible();

    await g.standard("front");
    const front = await g.view();
    await button(page).click();
    await g.idle();
    const back = await g.view();
    expect(Math.cos(back.azimuth)).toBeCloseTo(-1, 8);
    expect(back.elevation).toBeCloseTo(0, 8);
    expectOpposite(front, back);
    // The navigator agrees: it looks from the back now (the filled disc of the positive Y end is the one in front).
    await expect(page.getByTestId("axis-navigator")).toHaveAttribute("data-aligned", "true");
    await button(page).click();
    await g.idle();
    const again = await g.view();
    close(cameraBasis(asState(again)).forward, cameraBasis(asState(front)).forward);
    close(cameraBasis(asState(again)).up, cameraBasis(asState(front)).up);

    await g.standard("top");
    const top = await g.view();
    await button(page).click();
    await g.idle();
    const bottom = await g.view();
    expect(bottom.elevation).toBeCloseTo(-Math.PI / 2, 8);
    expectOpposite(top, bottom);
    // The up direction of the screen is the one of the top view (+Y), not the navigator's own bottom view (-Y).
    close(cameraBasis(asState(bottom)).up, [0, 1, 0]);
    await button(page).click();
    await g.idle();
    expectOpposite(bottom, await g.view());
    close(cameraBasis(asState(await g.view())).up, cameraBasis(asState(top)).up);
    expect(app.errors).toEqual([]);
  });

  test("works from a view that is no standard view, in perspective and orthographic, and keeps target, zoom and projection", async ({ app }) => {
    const page = await openMain(app);
    const g = group(page);
    for (const projection of ["perspective", "orthographic"] as const) {
      await g.projection(projection);
      const start: View = { target: [12, -7, 30], azimuth: 0.6, elevation: 0.4, distance: 250 };
      await g.set(start);
      const before = await g.view();
      expect(before.projection ?? "perspective").toBe(projection);
      await button(page).click();
      await g.idle();
      const after = await g.view();
      expectOpposite(before, after);
      // The same view as the pure function of the program gives.
      const want = viewFromOppositeSide(asState(before));
      expect(after.azimuth).toBeCloseTo(want.azimuth, 8);
      expect(after.elevation).toBeCloseTo(want.elevation, 8);
      expect(after.elevation).toBeCloseTo(-0.4, 8);
      await button(page).click();
      await g.idle();
      const back = await g.view();
      close(cameraBasis(asState(back)).forward, cameraBasis(asState(before)).forward);
      close(cameraBasis(asState(back)).up, cameraBasis(asState(before)).up);
    }
    // A view that went over the top in the free orbit (rolled) is turned the same way.
    await page.evaluate(() => { const vp = (window as unknown as Hooks).__halfcube.viewport!; vp.setProjection("perspective", false); });
    await g.set({ target: [0, 0, 0], azimuth: -2.2, elevation: -0.3, distance: 200, roll: 2.8 });
    const rolled = await g.view();
    await button(page).click();
    await g.idle();
    expectOpposite(rolled, await g.view());
    expect(app.errors).toEqual([]);
  });

  test("uses the animated view change (the goal is set at once, the view arrives later) and no animation when motion is reduced; two quick clicks return", async ({ app }) => {
    const page = await openMain(app);
    const g = group(page);
    await g.set({ target: [0, 0, 0], azimuth: 0.6, elevation: 0.4, distance: 250 });
    const start = await g.view();

    // Animated: right after the click the view has not arrived, the goal has.
    const during = await page.evaluate(() => {
      const vp = (window as unknown as Hooks).__halfcube.viewport!;
      vp.setReducedMotion(false);
      (document.querySelector("[data-testid='nav-opposite']") as HTMLElement).click();
      return { now: vp.getView(), goal: vp.getTargetView() };
    });
    expect(during.now.azimuth).toBeCloseTo(start.azimuth, 6);
    expect(during.goal.elevation).toBeCloseTo(-0.4, 6);
    await g.idle();
    expect((await g.view()).elevation).toBeCloseTo(-0.4, 8);

    // Two clicks in a row: the second one starts from where the first one is heading, so the view ends where it began.
    const both = await page.evaluate(() => {
      const click = () => (document.querySelector("[data-testid='nav-opposite']") as HTMLElement).click();
      click();
      click();
      return (window as unknown as Hooks).__halfcube.viewport!.getTargetView();
    });
    expect(both.elevation).toBeCloseTo(-0.4, 8);
    await g.idle();
    expectOpposite(await g.view(), start);

    // Motion reduced: the view is at the goal in the same task as the click.
    const reduced = await page.evaluate(() => {
      const vp = (window as unknown as Hooks).__halfcube.viewport!;
      vp.setReducedMotion(true);
      const before = vp.getView();
      (document.querySelector("[data-testid='nav-opposite']") as HTMLElement).click();
      const after = vp.getView();
      vp.setReducedMotion("auto");
      return { before, after };
    });
    expectOpposite(reduced.before, reduced.after);
    expect(app.errors).toEqual([]);
  });

  test("has a name, a tooltip and a visible focus ring, works with Enter and Space, and is as big as the Home button (English and German)", async ({ app }) => {
    for (const [lang, name] of [["en", "Opposite side"], ["de", "Gegenseite"]] as const) {
      const page = await openMain(app, `lang=${lang}`);
      const g = group(page);
      const b = button(page);
      await expect(b).toHaveAccessibleName(name);
      await expect(page.locator("[data-tip]").filter({ has: b })).toHaveAttribute("data-tip", name);
      await expect(b.locator("svg")).toHaveCount(1);

      const home = await page.getByTestId("nav-home").boundingBox();
      const box = await b.boundingBox();
      expect(box).not.toBeNull();
      // 28 CSS pixels each way like the Home button, well over the 24 px target size.
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
      expect(box!.width).toBe(home!.width);
      expect(box!.height).toBe(home!.height);
      // Under the Home button, in the same column, never over the navigator.
      expect(box!.y).toBeGreaterThan(home!.y + home!.height - 0.5);
      const navigator = await page.getByTestId("axis-navigator").boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(navigator!.x + 0.5);

      // The keyboard: Tab reaches it (it is a button in the page's order), Enter and Space use it, the focus ring shows.
      await g.standard("front");
      await b.focus();
      await page.keyboard.press("Enter");
      await g.idle();
      expect(Math.cos((await g.view()).azimuth), "Enter").toBeCloseTo(-1, 8);
      await expect(b).toBeFocused();
      await page.keyboard.press("Space");
      await g.idle();
      expect(Math.cos((await g.view()).azimuth), "Space").toBeCloseTo(1, 8);
      const ring = await b.evaluate((el) => {
        const s = getComputedStyle(el);
        return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), colour: s.outlineColor };
      });
      expect(ring.style).not.toBe("none");
      expect(ring.width).toBeGreaterThanOrEqual(2);
      expect(ring.colour).not.toBe("rgba(0, 0, 0, 0)");
      // Not disabled in a single view.
      await expect(b).not.toHaveAttribute("aria-disabled", "true");
    }
    expect(app.errors).toEqual([]);
  });

  test("moves nothing: the layout is the same with the pointer on the button, with its focus, after a click, and in the narrowest window", async ({ app }) => {
    const page = await openMain(app);
    const targets: Targets = {
      titlebar: page.getByTestId("titlebar"),
      toolbar: page.getByTestId("toolbar"),
      tree: page.getByTestId("browser-tree"),
      viewport: page.getByTestId("viewport"),
      navbar: page.getByTestId("navbar"),
      navigator: page.getByTestId("axis-navigator"),
      home: page.getByTestId("nav-home"),
      opposite: button(page),
      timeline: page.getByTestId("timeline"),
      statusBar: page.getByTestId("status-bar"),
    };
    const before = await snapshot(page, targets);
    await button(page).hover();
    await expect(page.locator("[data-tip]").filter({ has: button(page) })).toHaveAttribute("data-tip", "Opposite side");
    expectNothingMoved(before, await snapshot(page, targets), "the pointer on the button");
    await button(page).focus();
    expectNothingMoved(before, await snapshot(page, targets), "the focus on the button");
    await button(page).click();
    await group(page).idle();
    expectNothingMoved(before, await snapshot(page, targets), "after a click");
    await button(page).click();
    await group(page).idle();
    await page.setViewportSize({ width: NARROWEST_WIDTH, height: 700 });
    const narrow = await snapshot(page, targets);
    // The button stays inside the view and under the Home button at the narrowest width.
    const viewport = narrow.boxes.viewport!, opposite = narrow.boxes.opposite!, home = narrow.boxes.home!;
    expect(opposite.x).toBeGreaterThanOrEqual(viewport.x);
    expect(opposite.x + opposite.width).toBeLessThanOrEqual(viewport.x + viewport.width + 0.5);
    expect(opposite.y).toBeGreaterThan(home.y);
    expect(app.errors).toEqual([]);
  });

  test("belongs to its own view: in the multi-view it turns only that view, and it is disabled with the reason of the lock in a coupled view", async ({ app }) => {
    test.setTimeout(150_000);
    const page = await openMain(app);
    const g = group(page);
    await page.getByTestId("nav-views").click();
    await page.getByTestId("nav-layout-four").click();
    await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
    await expect.poll(() => page.evaluate(() => { const v = (window as unknown as Hooks).__halfcube.viewport!; return v.paneCount() === 4 && [0, 1, 2, 3].every((i) => v.paneViewport(i) !== null); })).toBe(true);
    await g.idle();
    const pane = (slot: number) => page.getByTestId(`view-pane-${slot}`);
    const views = () => Promise.all([0, 1, 2, 3].map((s) => g.view(s)));

    // The free perspective view (slot 1): enabled; a click turns it and no other view.
    await expect(pane(1).getByTestId("nav-opposite")).not.toHaveAttribute("aria-disabled", "true");
    const before = await views();
    await pane(1).getByTestId("nav-opposite").click();
    await g.idle();
    const after = await views();
    expectOpposite(before[1]!, after[1]!);
    for (const s of [0, 2, 3]) expect(after[s], `view ${s} stays`).toEqual(before[s]);
    expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getActiveSlot()), "the view that was clicked is the active one").toBe(1);

    // The coupled top, front and right views hold their direction: the button stays, is marked disabled, does nothing and says why.
    for (const s of [0, 2, 3]) {
      const b = pane(s).getByTestId("nav-opposite");
      await expect(b).toBeVisible();
      await expect(b).toHaveAttribute("aria-disabled", "true");
      await expect(b).toHaveAttribute("aria-description", /viewing direction is held/);
      await expect(pane(s).locator("[data-tip]").filter({ has: page.getByTestId("nav-opposite") })).toHaveAttribute("data-tip", /^Opposite side\. The viewing direction is held/);
      await expect(pane(s).getByTestId("axis-navigator")).toHaveAttribute("data-locked", "true");
      await b.click({ force: true });
      await g.idle();
    }
    expect(await views()).toEqual(after);

    // Switching the coupling off frees the views: the buttons work, each in its own view.
    await page.getByTestId("nav-views").click();
    const couple = page.getByTestId("nav-views-couple");
    if ((await couple.getAttribute("aria-checked")) === "true") await couple.click();
    await page.keyboard.press("Escape");
    await expect(pane(2)).not.toHaveAttribute("data-locked", "true");
    await expect(pane(2).getByTestId("nav-opposite")).not.toHaveAttribute("aria-disabled", "true");
    const free = await views();
    await pane(2).getByTestId("nav-opposite").click();
    await g.idle();
    const turned = await views();
    expectOpposite(free[2]!, turned[2]!);
    expect(Math.cos(turned[2]!.azimuth)).toBeCloseTo(-1, 8);
    for (const s of [0, 1, 3]) expect(turned[s], `view ${s} stays`).toEqual(free[s]);
    expect(app.errors).toEqual([]);
  });

  test("follows the navigator in sketch mode: the view of a sketch can be turned, so the button works there", async ({ app }) => {
    const page = await openMain(app);
    const g = group(page);
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    await g.idle();
    await expect(page.getByTestId("axis-navigator")).not.toHaveAttribute("data-locked", "true");
    await expect(button(page)).not.toHaveAttribute("aria-disabled", "true");
    const before = await g.view();
    await button(page).click();
    await g.idle();
    const after = await g.view();
    expectOpposite(before, after);
    expect(app.errors).toEqual([]);
  });
});
