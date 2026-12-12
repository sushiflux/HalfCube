// The ring menu (roadmap 1.3, E138): holding the right mouse button in the 3D view opens it, in the body context and in a sketch. Short right clicks keep
// their old meaning (the body menu, cancelling a line). Choosing by release, by click and by keyboard, Esc and the focus, the centre (repeat last), the greyed
// entries with their reasons, the quick stroke, and the contrast of what it shows in two themes, light and dark. The rules are in
// tests/unit/screens/ring/ring-model.test.ts; the arbitration of the right button is described in the header of app/src/screens/main/ring/ring-model.ts.
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, makeSketchWithRectangle, openMain, test } from "../support/files.ts";
import { at, click, openSketch, readView, settled, type Hooks } from "../support/sketch-drive.ts";

interface P {
  x: number;
  y: number;
}
interface ViewHooks {
  __halfcube: { viewport: { fitAll(animate: boolean): void; whenIdle(): Promise<void>; worldToClient(p: [number, number, number]): P | null } };
}

const ring = (page: Page) => page.getByTestId("ring-menu");
const field = (page: Page, id: string) => page.getByTestId(`ring-field-${id}`);
const row = (page: Page, id: string) => page.getByTestId(`ring-row-${id}`);

/** The right button goes down at `p` and stays down; resolves once the ring is open. */
async function hold(page: Page, p: P): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.down({ button: "right" });
  await expect(ring(page)).toBeVisible({ timeout: 5_000 });
}
/** Where the middle of field `k` (of six) of the open ring is on the page. */
async function fieldPoint(page: Page, k: number): Promise<P> {
  const box = (await page.getByTestId("ring-centre").boundingBox())!;
  const angle = ((-90 + 60 * k) * Math.PI) / 180;
  return { x: box.x + box.width / 2 + 63 * Math.cos(angle), y: box.y + box.height / 2 + 63 * Math.sin(angle) };
}
const rightClick = async (page: Page, p: P): Promise<void> => {
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.mouse.click(p.x, p.y, { button: "right" });
};

/** A body of 40 x 25 x 12.5 mm in view; returns a page point on its top face. */
async function bodyInView(page: Page): Promise<P> {
  await makeSketchWithRectangle(page);
  await extrudeWithDialog(page, "12.5");
  await page.evaluate(async () => {
    const v = (window as unknown as ViewHooks).__halfcube.viewport;
    v.fitAll(false);
    await v.whenIdle();
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as ViewHooks).__halfcube.viewport.worldToClient([20, 12.5, 12.5]) !== null)).toBe(true);
  return (await page.evaluate(() => (window as unknown as ViewHooks).__halfcube.viewport.worldToClient([20, 12.5, 12.5])))!;
}
const emptySpot = async (page: Page): Promise<P> => {
  const box = (await page.getByTestId("viewport").boundingBox())!;
  return { x: box.x + box.width * 0.05, y: box.y + box.height * 0.5 };
};
const sketchState = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube!.session!.getState());

test.describe("in a body view", () => {
  test("holding the right button opens the ring with six tools, the centre and the list of the body; it stays open after the release; Esc closes it and gives the focus back", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const spot = await bodyInView(page);
    await hold(page, spot);
    await expect(ring(page)).toHaveAttribute("data-context", "body");
    await expect(ring(page)).toHaveAttribute("role", "menu");
    for (const id of ["extrude", "sketch", "pressPull", "fillet", "hole", "measure"]) await expect(field(page, id)).toBeVisible();
    await expect(page.getByTestId("ring-centre")).toBeVisible();
    await expect(page.getByTestId("ring-list")).toBeVisible();
    for (const id of ["transparency", "material", "appearance", "search"]) await expect(row(page, id)).toBeVisible();
    // Its centre is where the button went down.
    const centre = (await page.getByTestId("ring-centre").boundingBox())!;
    expect(Math.hypot(centre.x + centre.width / 2 - spot.x, centre.y + centre.height / 2 - spot.y)).toBeLessThan(2);
    // No body menu opened under it.
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
    // Released on the spot: the ring stays for a click or the keys.
    await page.mouse.up({ button: "right" });
    await expect(ring(page)).toBeVisible();
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
    await expect(ring(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("a short right click on a body still opens the body menu (transparency), and no ring", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const spot = await bodyInView(page);
    await rightClick(page, spot);
    await expect(page.getByTestId("transparency-menu")).toBeVisible();
    await expect(ring(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
    // And again after a ring was used: the arbitration leaves nothing behind.
    await hold(page, spot);
    await page.mouse.up({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(ring(page)).toHaveCount(0);
    await rightClick(page, spot);
    await expect(page.getByTestId("transparency-menu")).toBeVisible();
    expect(app.errors).toEqual([]);
  });

  test("over empty space the ring has the tools and a list with the search entry only; a click in the list's Transparency entry opens the transparency menu", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const spot = await bodyInView(page);
    await hold(page, await emptySpot(page));
    await expect(page.getByTestId("ring-list")).toBeVisible();
    await expect(page.locator("[data-testid^='ring-row-']")).toHaveCount(1);
    await expect(row(page, "search")).toBeVisible();
    await page.mouse.up({ button: "right" });
    await page.keyboard.press("Escape");
    await hold(page, spot);
    await page.mouse.up({ button: "right" });
    await row(page, "transparency").click();
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("transparency-menu")).toBeVisible();
    expect(app.errors).toEqual([]);
  });

  test("choosing by keyboard: the arrows walk the fields, the centre and the list; Enter chooses; a field starts the tool", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const spot = await bodyInView(page);
    await hold(page, spot);
    await page.mouse.up({ button: "right" });
    await page.keyboard.press("ArrowDown");
    await expect(field(page, "extrude")).toHaveAttribute("data-active", "");
    await expect(page.getByTestId("ring-tag-name")).toHaveText("Extrude");
    await page.keyboard.press("ArrowUp");
    await expect(row(page, "search")).toHaveAttribute("data-active", "");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowDown");
    await expect(field(page, "sketch")).toHaveAttribute("data-active", "");
    await page.keyboard.press("Enter");
    await expect(ring(page)).toHaveCount(0);
    // The Sketch tool of the toolbar, started: it asks for the plane.
    await expect(page.getByTestId("tool-sketch")).toHaveAttribute("aria-pressed", "true");
    expect(app.errors).toEqual([]);
  });

  test("choosing by release: the button released over a field takes it", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const spot = await bodyInView(page);
    await hold(page, spot);
    const target = await fieldPoint(page, 1);
    await page.mouse.move(target.x, target.y, { steps: 6 });
    await expect(field(page, "sketch")).toHaveAttribute("data-active", "");
    await page.mouse.up({ button: "right" });
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("tool-sketch")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("an entry that cannot be used is greyed, says why on the tag, and choosing it keeps the ring open", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    await hold(page, await emptySpot(page));
    await page.mouse.up({ button: "right" });
    // The repeat centre has nothing to repeat yet.
    const centre = page.getByTestId("ring-centre");
    await expect(centre).toHaveAttribute("aria-disabled", "true");
    await expect(centre).toHaveAttribute("aria-label", /not available: .+/);
    await centre.click({ force: true });
    await expect(ring(page)).toBeVisible();
    await expect(page.getByTestId("ring-tag-reason")).toContainText("no action to repeat");
    // At least one tool of the toolbar is locked without a body: it is greyed with the toolbar's reason.
    const locked = page.locator("[data-testid^='ring-field-'][aria-disabled='true']");
    expect(await locked.count()).toBeGreaterThan(0);
    await expect(locked.first()).toHaveAttribute("aria-label", /not available: .+/);
    await locked.first().click({ force: true });
    await expect(ring(page)).toBeVisible();
    expect(app.errors).toEqual([]);
  });

  test("a press outside closes the ring and does not open the body menu; the window is quiet afterwards", async ({ app }) => {
    const { page } = app;
    await openMain(app, "en");
    const spot = await bodyInView(page);
    await hold(page, spot);
    await page.mouse.up({ button: "right" });
    const empty = await emptySpot(page);
    await rightClick(page, { x: empty.x + 200, y: empty.y + 120 });
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });
});

test.describe("in a sketch", () => {
  test("a short right click still cancels a line in progress and keeps the tool; no ring, no menu", async ({ app }) => {
    const page = await openSketch(app);
    await page.getByTestId("tool-line").click();
    await click(page, await at(page, 0, 0, 80, -60));
    await expect.poll(async () => (await sketchState(page)).inProgress).toBe(true);
    await rightClick(page, await at(page, 0, 0, 200, -100));
    await expect.poll(async () => (await sketchState(page)).inProgress).toBe(false);
    expect((await sketchState(page)).tool).toBe("line");
    await expect(ring(page)).toHaveCount(0);
    await expect(page.locator("[role='menu']")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("holding opens the sketch ring (six sketch tools, centre, list); choosing by click starts the tool", async ({ app }) => {
    const page = await openSketch(app);
    await hold(page, await at(page, 0, 0, 160, -90));
    await expect(ring(page)).toHaveAttribute("data-context", "sketch");
    for (const id of ["line", "rectangle", "circle", "dimension", "trim", "coincident"]) await expect(field(page, id)).toBeVisible();
    for (const id of ["finish", "construction", "align", "undo"]) await expect(row(page, id)).toBeVisible();
    await page.mouse.up({ button: "right" });
    await field(page, "circle").click();
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("tool-circle")).toHaveAttribute("aria-pressed", "true");
    expect(app.errors).toEqual([]);
  });

  test("greyed entries say why: construction line without a selection, undo at the start of the sketch", async ({ app }) => {
    const page = await openSketch(app);
    await hold(page, await at(page, 0, 0, 160, -90));
    await page.mouse.up({ button: "right" });
    await expect(row(page, "construction")).toHaveAttribute("aria-disabled", "true");
    await expect(row(page, "construction")).toContainText("Select lines or curves");
    await expect(row(page, "undo")).toHaveAttribute("aria-disabled", "true");
    await row(page, "undo").click({ force: true });
    await expect(ring(page)).toBeVisible();
    expect(app.errors).toEqual([]);
  });

  test("by keyboard: the second arrow stop is the rectangle; Enter chooses it and the focus is back on the page", async ({ app }) => {
    const page = await openSketch(app);
    await hold(page, await at(page, 0, 0, 160, -90));
    await page.mouse.up({ button: "right" });
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(field(page, "rectangle")).toHaveAttribute("data-active", "");
    await page.keyboard.press("Enter");
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("tool-rectangle")).toHaveAttribute("aria-pressed", "true");
    // The sketch keys work again (the focus did not stay in the closed ring): c is the circle.
    await page.keyboard.press("c");
    await expect(page.getByTestId("tool-circle")).toHaveAttribute("aria-pressed", "true");
    expect(app.errors).toEqual([]);
  });

  test("Esc closes the ring and leaves the sketch alone; Esc does not cancel anything else", async ({ app }) => {
    const page = await openSketch(app);
    await page.getByTestId("tool-line").click();
    await hold(page, await at(page, 0, 0, 160, -90));
    await page.mouse.up({ button: "right" });
    await page.keyboard.press("Escape");
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("finish-sketch")).toBeVisible();
    expect((await sketchState(page)).tool).toBe("line");
    expect(app.errors).toEqual([]);
  });

  test("the centre repeats the last action, like the Space bar", async ({ app }) => {
    const page = await openSketch(app);
    await page.getByTestId("tool-line").click();
    await page.keyboard.press("Escape");
    await hold(page, await at(page, 0, 0, 160, -90));
    await page.mouse.up({ button: "right" });
    await page.getByTestId("ring-centre").click();
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByTestId("status-message")).toHaveText("Repeated: Line");
    expect(app.errors).toEqual([]);
  });

  test("a quick stroke chooses the field in its direction without opening the ring", async ({ app }) => {
    const page = await openSketch(app);
    const p = await at(page, 0, 0, 160, -90);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down({ button: "right" });
    // Field 1 of six lies up and to the right.
    await page.mouse.move(p.x + 52, p.y - 30, { steps: 3 });
    await page.mouse.up({ button: "right" });
    await expect(page.getByTestId("tool-rectangle")).toHaveAttribute("aria-pressed", "true");
    await expect(ring(page)).toHaveCount(0);
    await expect(page.locator("[role='menu']")).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("a drag of 18 px is below the 24 px minimum and picks no field, one of 30 px does (E145)", async ({ app }) => {
    const page = await openSketch(app);
    const p = await at(page, 0, 0, 160, -90);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down({ button: "right" });
    // 18 px up and to the right (field 1 of six): too short, so the release is a short click.
    await page.mouse.move(p.x + 15.6, p.y - 9, { steps: 3 });
    await page.mouse.up({ button: "right" });
    await expect(page.getByTestId("tool-rectangle")).not.toHaveAttribute("aria-pressed", "true");
    await expect(ring(page)).toHaveCount(0);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down({ button: "right" });
    // 30 px in the same direction: a stroke, so field 1 (the rectangle) is taken.
    await page.mouse.move(p.x + 26, p.y - 15, { steps: 3 });
    await page.mouse.up({ button: "right" });
    await expect(page.getByTestId("tool-rectangle")).toHaveAttribute("aria-pressed", "true");
    await expect(ring(page)).toHaveCount(0);
    expect(app.errors).toEqual([]);
  });

  test("the left button and the other keys keep their work while no ring is open: a line is drawn with two clicks", async ({ app }) => {
    const page = await openSketch(app);
    await page.getByTestId("tool-line").click();
    const a = await at(page, 0, 0, 60, -60);
    const b = await at(page, 0, 0, 160, -60);
    await click(page, a);
    await click(page, b);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await readView(page)).lines.length).toBe(1);
    await settled(page);
    expect(app.errors).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------- contrast

const THEMES = ["praezision", "kontrast"] as const;
const MODES = ["light", "dark"] as const;

interface Pair {
  name: string;
  ratio: number;
  foreground: string;
  background: string;
  need: number;
}

/** The ring, its tag and its list as they are drawn now: colours as the browser composites them, texts against 4.5, drawing parts against 3 (7 for High contrast). */
function readPairs(page: Page, high: boolean, which: "tag" | "list"): Promise<Pair[]> {
  return page.evaluate(([isHigh, side]): Pair[] => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d canvas");
    type Rgba = [number, number, number, number];
    const parse = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = "#000";
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, (d[3] ?? 0) / 255];
    };
    const over = (top: Rgba, bottom: Rgba): Rgba => {
      const a = top[3] + bottom[3] * (1 - top[3]);
      if (a === 0) return [0, 0, 0, 0];
      const mix = (i: 0 | 1 | 2) => (top[i] * top[3] + bottom[i] * bottom[3] * (1 - top[3])) / a;
      return [mix(0), mix(1), mix(2), a];
    };
    const backgroundOf = (el: Element): Rgba => {
      let acc: Rgba = [0, 0, 0, 0];
      for (let node: Element | null = el; node; node = node.parentElement) {
        acc = over(acc, parse(getComputedStyle(node).backgroundColor));
        if (acc[3] >= 0.999) return acc;
      }
      return over(acc, [255, 255, 255, 1]);
    };
    const lum = (c: Rgba): number => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
    };
    const ratio = (a: Rgba, b: Rgba): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    const find = (selector: string): Element => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`contrast target missing: ${selector}`);
      return el;
    };
    const root = find("[data-testid='ring-menu']");
    const token = (name: string): Rgba => parse(getComputedStyle(root).getPropertyValue(`--c-${name}`).trim());
    const out: Pair[] = [];
    const add = (name: string, fg: Rgba, bg: Rgba, need: number) => {
      const top = over(fg, bg);
      out.push({ name, ratio: ratio(top, bg), foreground: hex(top), background: hex(bg), need });
    };
    const text = isHigh ? 7 : 4.5;
    const part = isHigh ? 7 : 3;
    const textOf = (selector: string, name: string) => {
      const el = find(selector);
      add(name, parse(getComputedStyle(el).color), backgroundOf(el), text);
    };
    const surface = token("surface");
    if (side === "tag") {
      // Every piece of text on the tag (the name, the repeat key's hint, a reason when there is one).
      for (const el of Array.from(find("[data-testid='ring-tag']").querySelectorAll("span"))) {
        const own = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");
        if (own) add(`tag: "${(el.textContent ?? "").trim()}"`, parse(getComputedStyle(el).color), backgroundOf(el), text);
      }
      // The drawn parts: the icon of a field and of the active field, the outlines.
      add("field icon (muted) on its field", token("muted"), surface, part);
      add("active field icon (primary) on its tint", token("primary"), over(token("primary-soft"), surface), part);
      add("field outline (line-strong) on its field", token("line-strong"), surface, part);
      add("ring edge (muted) on the surface", token("muted"), surface, part);
    } else {
      textOf("[data-testid='ring-list-name']", "list: head");
      textOf("[data-testid='ring-row-transparency']", "list: entry");
      textOf("[data-testid='ring-row-material'][data-active]", "list: active entry");
    }
    return out;
  }, [high, which] as const);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`ring menu contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      const spot = await bodyInView(page);
      await hold(page, spot);
      await page.mouse.up({ button: "right" });
      // Seven arrow stops reach the centre (its tag shows the name and the key), two more the Material entry of the list.
      for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("ring-tag-name")).toHaveText("Repeat last action");
      const high = theme === "kontrast";
      const tagPairs = await readPairs(page, high, "tag");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect(row(page, "material")).toHaveAttribute("data-active", "");
      const pairs = [...tagPairs, ...(await readPairs(page, high, "list"))];
      expect(pairs.length).toBeGreaterThanOrEqual(8);
      const failures = pairs.filter((p) => p.ratio < p.need).map((p) => `${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${p.need}`);
      if (process.env.HALFCUBE_CONTRAST_REPORT) console.log(`CONTRAST ${theme} ${mode}: ${pairs.map((p) => `${p.ratio.toFixed(2)} ${p.name}`).join(" | ")}`);
      expect(failures).toEqual([]);
    });
  }
}
