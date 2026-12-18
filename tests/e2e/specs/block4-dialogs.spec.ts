// The dialogs of the body functions "Create", after the dialog round: which rows a switch shows and hides, the vertical type list of the
// coil, the order of the "Create" menus, how the dialogs behave when the window is low (their fields scroll, the buttons stay), and that a wrong
// value moves nothing. Each test opens the real program, builds what it needs through the program's own commands and drives the dialog with the mouse
// and the keyboard.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { clickAt, clientNow } from "../support/faces.ts";
import { box, boxes, clickWorld, mm, must, openFromMenu, openMain, shown } from "../support/block4.ts";
import { settleMotion } from "../support/layout.ts";
import { buildPartA, openSketchOnTop } from "../support/manual-parts.ts";
import { sessionState, settled } from "../support/sketch-drive.ts";

/** A standing cylinder and its body, with the shown model settled (the faces are known to the command interface). */
async function cylinder(page: Page): Promise<{ body: string; feature: string }> {
  const made = await must(page, "cylinder.create", { plane: "xy", diameter: mm(10), height: mm(20) });
  await expect.poll(async () => (await shown(page)).length).toBe(1);
  return { body: made.body as string, feature: made.feature as string };
}

const present = async (page: Page, ids: string[], count: number): Promise<void> => {
  for (const id of ids) await expect(page.getByTestId(id), id).toHaveCount(count);
};

test.describe("the menus of the body and sketch functions", () => {
  test("the Create menu lists the functions in the order of the toolbar's ranks", async ({ app }) => {
    const page = await openMain(app, "en");
    await page.getByTestId("toolgroup-create-menu").click();
    const ids = await page.locator("[data-testid^='toolmenu-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(ids).toEqual([
      "toolmenu-sweep",
      "toolmenu-loft",
      "toolmenu-box",
      "toolmenu-cylinder",
      "toolmenu-sphere",
      "toolmenu-torus",
      "toolmenu-coil",
      "toolmenu-pipe",
      "toolmenu-pattern",
      "toolmenu-mirror",
      "toolmenu-rib",
      "toolmenu-web",
      "toolmenu-emboss",
      "toolmenu-thread",
      "toolmenu-thicken",
    ]);
  });

  test("in a sketch, Project and Intersect stand behind the patterns", async ({ app }) => {
    const page = await openMain(app, "en");
    await buildPartA(page);
    await openSketchOnTop(page);
    await page.getByTestId("toolgroup-create-menu").click();
    const ids = (await page.locator("[data-testid^='toolmenu-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")!))).map((id) => id.replace("toolmenu-", ""));
    const at = (id: string) => ids.indexOf(id);
    for (const id of ["mirror", "patternRect", "patternCirc", "project", "intersect"]) expect(at(id), id).toBeGreaterThanOrEqual(0);
    expect(at("patternRect")).toBeGreaterThan(at("mirror"));
    expect(at("patternCirc")).toBeGreaterThan(at("patternRect"));
    expect(at("project")).toBeGreaterThan(at("patternCirc"));
    expect(at("intersect")).toBeGreaterThan(at("project"));
  });
});

test.describe("the sketch projection", () => {
  /** A sketch on the top face of part A with the whole body projected and one projected edge selected, so the card "Break link" is there. */
  async function withCard(page: Page) {
    await buildPartA(page);
    await openSketchOnTop(page);
    await page.getByTestId("toolgroup-create-menu").click();
    await page.getByTestId("toolmenu-project").click();
    await page.getByTestId("tool-option-wholeBody").click();
    const at = await clientNow(page, [30, 20, 10]);
    // The tool marks the body under the pointer first, then the click projects it.
    await page.mouse.move(at.x, at.y, { steps: 6 });
    await page.mouse.down();
    await page.mouse.up();
    const projected = () =>
      page.evaluate(() => (window as unknown as { __halfcube: { editor: { getView(): { projected?: { lines: unknown[] } } } } }).__halfcube.editor.getView().projected?.lines.length ?? 0);
    await expect.poll(projected).toBeGreaterThan(0);
    // Esc leaves the projection tool; the select tool takes a projected edge, and the card comes.
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await sessionState(page)).tool).toBe("select");
    // The edge is thin: its place on the screen is only right once the camera has stopped turning to the sketch.
    await settled(page);
    await clickAt(page, await clientNow(page, [30, 40, 10]));
    const card = page.getByTestId("sketch-unlink");
    await expect(card).toBeVisible();
    return card;
  }

  test("the whole card \"Break link\" is the button: every point of it, also the empty end, hits it", async ({ app }) => {
    const page = await openMain(app, "en");
    const card = await withCard(page);
    const rect = (await card.boundingBox())!;
    const hit = (x: number, y: number) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("[data-testid]")?.getAttribute("data-testid") ?? null, [x, y] as const);
    // Four points just inside the card (its corners) and the middle of its empty end.
    for (const [x, y] of [
      [rect.x + 3, rect.y + 3],
      [rect.x + rect.width - 3, rect.y + 3],
      [rect.x + 3, rect.y + rect.height - 3],
      [rect.x + rect.width - 3, rect.y + rect.height - 3],
      [rect.x + rect.width - 6, rect.y + rect.height / 2],
    ] as const) {
      expect(await hit(x, y), `the element at ${Math.round(x)},${Math.round(y)}`).toBe("sketch-unlink-button");
    }
  });

  test("a click on the card breaks the link of the selected projected edge", async ({ app }) => {
    const page = await openMain(app, "en");
    const card = await withCard(page);
    const rect = (await card.boundingBox())!;
    await page.mouse.click(rect.x + rect.width - 6, rect.y + rect.height / 2);
    // The edge is a sketch line of its own now: the card goes, and no failure notice comes.
    await expect(card).toHaveCount(0);
    await expect(page.getByTestId("sketch-reject-dialog")).toHaveCount(0);
  });
});

test.describe("the coil dialog", () => {
  test("the four types stand in one vertical list, and each type shows the numbers it reads", async ({ app }) => {
    const page = await openMain(app, "en");
    await openFromMenu(page, "create", "coil");
    await expect(page.getByTestId("coil-dialog")).toBeVisible();
    const types = ["revolutionsHeight", "revolutionsPitch", "heightPitch", "spiral"];
    const rects = await Promise.all(types.map(async (t) => (await page.getByTestId(`coil-type-${t}`).boundingBox())!));
    for (const r of rects) expect(r).not.toBeNull();
    // One column: the same left edge and width, each entry under the one before.
    for (const r of rects) {
      expect(Math.abs(r.x - rects[0]!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(r.width - rects[0]!.width)).toBeLessThanOrEqual(1);
    }
    for (let i = 1; i < rects.length; i++) expect(rects[i]!.y).toBeGreaterThan(rects[i - 1]!.y + rects[i - 1]!.height - 2);

    const shows: Record<string, { present: string[]; absent: string[] }> = {
      revolutionsHeight: { present: ["coil-revolutions", "coil-height", "coil-angle"], absent: ["coil-pitch", "coil-angle-none"] },
      revolutionsPitch: { present: ["coil-revolutions", "coil-pitch", "coil-angle"], absent: ["coil-height", "coil-angle-none"] },
      heightPitch: { present: ["coil-height", "coil-pitch", "coil-angle"], absent: ["coil-revolutions", "coil-angle-none"] },
      spiral: { present: ["coil-revolutions", "coil-pitch", "coil-angle-none"], absent: ["coil-height", "coil-angle"] },
    };
    for (const type of types) {
      await page.getByTestId(`coil-type-${type}`).click();
      await present(page, shows[type]!.present, 1);
      await present(page, shows[type]!.absent, 0);
    }
  });
});

test.describe("rows that come and go with a switch", () => {
  test("hole: the place by sketch swaps the sketch row for the face and its two edge distances, and back", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await page.getByTestId("tool-hole").click();
    await expect(page.getByTestId("hole-dialog")).toBeVisible();
    const faceRows = ["hole-face", "hole-edge1", "hole-edge2", "hole-distance1", "hole-distance2"];
    await present(page, ["hole-points"], 1);
    await present(page, faceRows, 0);
    await page.getByTestId("hole-mode-face").click();
    await present(page, faceRows, 1);
    await present(page, ["hole-points"], 0);
    await page.getByTestId("hole-mode-points").click();
    await present(page, ["hole-points"], 1);
    await present(page, faceRows, 0);
  });

  test("hole: a threaded hole drops the fit; a blind hole has depth and tip, a through hole has neither", async ({ app }) => {
    const page = await openMain(app, "en");
    await box(page);
    await page.getByTestId("tool-hole").click();
    await expect(page.getByTestId("hole-dialog")).toBeVisible();
    // The fit rows are the options of one bar: whichever of them the program has must go away together.
    const fitCount = () => page.locator("[data-testid^='hole-fit-']").count();
    expect(await fitCount()).toBeGreaterThan(0);
    await page.getByTestId("hole-threaded").click();
    await expect.poll(fitCount).toBe(0);
    await page.getByTestId("hole-threaded").click();
    await expect.poll(fitCount).toBeGreaterThan(0);

    await present(page, ["hole-depth", "hole-tip"], 1);
    await present(page, ["hole-tipAngle"], 0);
    await page.getByTestId("hole-tip").click();
    await present(page, ["hole-tipAngle"], 1);
    await page.getByTestId("hole-end-through").click();
    await present(page, ["hole-depth", "hole-tip", "hole-tipAngle"], 0);
    await page.getByTestId("hole-end-blind").click();
    await present(page, ["hole-depth", "hole-tip"], 1);
  });

  test("thread: over the whole face there is no length, offset or start; the sizes of the standard are a choice", async ({ app }) => {
    const page = await openMain(app, "en");
    await cylinder(page);
    await openFromMenu(page, "create", "thread");
    await expect(page.getByTestId("thread-dialog")).toBeVisible();
    const partial = ["thread-length", "thread-offset", "thread-reversed"];
    const full = page.getByTestId("thread-full");
    const isFull = async () => (await full.isChecked().catch(async () => (await full.getAttribute("aria-checked")) === "true"));
    const wasFull = await isFull();
    await present(page, partial, wasFull ? 0 : 1);
    await full.click();
    await present(page, partial, wasFull ? 1 : 0);
    await full.click();
    await present(page, partial, wasFull ? 0 : 1);
    await expect(page.getByTestId("thread-size")).toBeVisible();
    // The size follows the face that is chosen: the cylinder of 10 mm offers M10, and the fixed rows tell pitch and diameters.
    await clickWorld(page, [2.2, -4.5, 10], "face");
    await expect(page.getByTestId("thread-side-outer")).toBeVisible();
    await expect(page.getByTestId("thread-pitch")).not.toHaveText("–");
    await expect(page.getByTestId("thread-major-diameter")).not.toHaveText("–");
  });

  test("pipe: the wall thickness is there only while the pipe is hollow", async ({ app }) => {
    const page = await openMain(app, "en");
    await openFromMenu(page, "create", "pipe");
    await expect(page.getByTestId("pipe-dialog")).toBeVisible();
    await present(page, ["pipe-wall"], 0);
    await page.getByTestId("pipe-hollow").click();
    await present(page, ["pipe-wall"], 1);
    await page.getByTestId("pipe-hollow").click();
    await present(page, ["pipe-wall"], 0);
  });

  for (const tool of ["rib", "web"] as const) {
    test(`${tool}: the depth is open only while the depth limit is ticked`, async ({ app }) => {
      const page = await openMain(app, "en");
      // The function needs a sketch to work from: its entry in the menu is off in an empty document.
      await buildPartA(page);
      await openFromMenu(page, "create", tool);
      await expect(page.getByTestId(`${tool}-dialog`)).toBeVisible();
      const depth = page.getByTestId(`${tool}-depth`);
      const on = page.getByTestId(`${tool}-depth-on`);
      // Off: the depth cannot be typed into (not drawn, or drawn disabled), on: it takes the keyboard.
      const typable = async () => (await depth.count()) > 0 && (await depth.isVisible()) && (await depth.isEnabled());
      expect(await typable()).toBe(false);
      await on.click();
      await expect.poll(typable).toBe(true);
      await on.click();
      await expect.poll(typable).toBe(false);
    });
  }
});

test.describe("the window is low or roomy", () => {
  const dialogs: { name: string; open: (page: Page) => Promise<void>; id: string }[] = [
    { name: "coil", id: "coil", open: (page) => openFromMenu(page, "create", "coil") },
    { name: "hole", id: "hole", open: async (page) => {
        await box(page);
        await page.getByTestId("tool-hole").click();
      },
    },
    { name: "thread", id: "thread", open: async (page) => {
        await cylinder(page);
        await openFromMenu(page, "create", "thread");
      },
    },
  ];

  for (const d of dialogs) {
    test(`${d.name}: at 1280 x 600 the fields scroll inside the dialog and OK stays in reach`, async ({ app }) => {
      const page = await openMain(app, "en");
      await d.open(page);
      await expect(page.getByTestId(`${d.id}-dialog`)).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 600 });
      await settleMotion(page);
      const panel = (await page.getByTestId(`${d.id}-panel`).boundingBox())!;
      const dialog = page.getByTestId(`${d.id}-dialog`);
      const rect = (await dialog.boundingBox())!;
      // The dialog never reaches the bottom of the view: 14 px stay free.
      expect(rect.y + rect.height).toBeLessThanOrEqual(panel.y + panel.height - 14 + 0.5);
      // The fields scroll (a thumb is drawn) and the buttons stay in the window.
      await expect(dialog.locator("[data-scroll-thumb]")).toHaveCount(1);
      const ok = page.getByTestId(`${d.id}-ok`);
      await expect(ok).toBeVisible();
      const okRect = (await ok.boundingBox())!;
      expect(okRect.y + okRect.height).toBeLessThanOrEqual(rect.y + rect.height + 0.5);
      expect(okRect.y).toBeGreaterThanOrEqual(rect.y);
      // The scrollbar overlays the content: it takes no room (the scrolling area is as wide as its content area).
      const gutter = await dialog.evaluate((root) => {
        const viewport = [...root.querySelectorAll<HTMLElement>("*")].find((el) => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY !== "visible");
        return viewport ? viewport.offsetWidth - viewport.clientWidth : -1;
      });
      expect(gutter, "the width a scrollbar takes").toBe(0);
    });

    // The rule: the scroll thumb is drawn exactly when the content is taller than the visible area; the buttons are in reach either way.
    const scrollFacts = (page: Page) =>
      page.getByTestId(`${d.id}-dialog`).evaluate((root) => {
        const viewport = [...root.querySelectorAll<HTMLElement>("*")].find((el) => getComputedStyle(el).overflowY === "auto");
        return { content: viewport?.scrollHeight ?? 0, visible: viewport?.clientHeight ?? 0, thumbs: root.querySelectorAll("[data-scroll-thumb]").length };
      });

    test(`${d.name}: at 1440 x 900 the thumb is there exactly when the content is taller than the visible area, OK stays in reach`, async ({ app }) => {
      const page = await openMain(app, "en");
      await d.open(page);
      await expect(page.getByTestId(`${d.id}-dialog`)).toBeVisible();
      await settleMotion(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await settleMotion(page);
      await expect.poll(async () => {
        const f = await scrollFacts(page);
        return f.thumbs === (f.content > f.visible + 1 ? 1 : 0);
      }, { message: "thumb iff the content is taller" }).toBe(true);
      const facts = await scrollFacts(page);
      // Measured with the reserve for the failure notice: at 1440 x 900 all three dialogs are taller than the room left, so they scroll.
      expect(facts.content, `${d.name} content`).toBeGreaterThan(facts.visible);
      expect(facts.thumbs).toBe(1);
      const dialog = (await page.getByTestId(`${d.id}-dialog`).boundingBox())!;
      const okRect = (await page.getByTestId(`${d.id}-ok`).boundingBox())!;
      expect(okRect.y).toBeGreaterThanOrEqual(dialog.y);
      expect(okRect.y + okRect.height).toBeLessThanOrEqual(dialog.y + dialog.height + 0.5);
    });

    test(`${d.name}: in a tall window (1440 x 1300) the content fits: no thumb, nothing hidden`, async ({ app }) => {
      const page = await openMain(app, "en");
      await d.open(page);
      await expect(page.getByTestId(`${d.id}-dialog`)).toBeVisible();
      await page.setViewportSize({ width: 1440, height: 1300 });
      await settleMotion(page);
      await expect.poll(async () => (await scrollFacts(page)).thumbs).toBe(0);
      const facts = await scrollFacts(page);
      expect(facts.content).toBeLessThanOrEqual(facts.visible + 1);
      await expect(page.getByTestId(`${d.id}-ok`)).toBeVisible();
    });

    test(`${d.name}: Tab keeps the field that has the focus in the scrolling area`, async ({ app }) => {
      const page = await openMain(app, "en");
      await d.open(page);
      await expect(page.getByTestId(`${d.id}-dialog`)).toBeVisible();
      await page.setViewportSize({ width: 1280, height: 600 });
      await settleMotion(page);
      const dialog = page.getByTestId(`${d.id}-dialog`);
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab");
        const state = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, id: el.getAttribute("data-testid") ?? el.tagName, height: window.innerHeight };
        });
        if (!state) continue;
        const inDialog = await dialog.evaluate((root) => root.contains(document.activeElement));
        if (!inDialog) continue;
        const rect = (await dialog.boundingBox())!;
        // Whatever has the focus inside the dialog lies inside the dialog's box (scrolled into view), never cut off above or below.
        expect(state.top, `${state.id} top`).toBeGreaterThanOrEqual(rect.y - 1);
        expect(state.bottom, `${state.id} bottom`).toBeLessThanOrEqual(rect.y + rect.height + 1);
      }
    });
  }

  // The failure card lies over the lower part of the fields (there is no room for it elsewhere in this window). The window, its buttons and the rows among
  // each other never move; only when the card would cover the field that is being typed into, the fields scroll just far enough to keep it in sight.
  test("coil: a value that does not fit the type moves nothing in the dialog", async ({ app }) => {
    const page = await openMain(app, "en");
    await openFromMenu(page, "create", "coil");
    await expect(page.getByTestId("coil-dialog")).toBeVisible();
    await settleMotion(page);
    const targets = () =>
      boxes({
        dialog: page.getByTestId("coil-dialog"),
        diameter: page.getByTestId("coil-diameter"),
        revolutions: page.getByTestId("coil-revolutions"),
        height: page.getByTestId("coil-height"),
        angle: page.getByTestId("coil-angle"),
        sectionSize: page.getByTestId("coil-sectionSize"),
        ok: page.getByTestId("coil-ok"),
        cancel: page.getByTestId("coil-cancel"),
      });
    const fields = ["diameter", "revolutions", "height", "angle", "sectionSize"];
    const before = await targets();
    const height = page.getByTestId("coil-height");
    const card = page.getByTestId("coil-failure");
    /** The boxes as if nothing were scrolled, and how far the fields are scrolled, both of one moment. */
    const unscrolled = async () => {
      const read = () => page.getByTestId("coil-dialog").evaluate((root) => [...root.querySelectorAll<HTMLElement>("*")].find((el) => getComputedStyle(el).overflowY === "auto")!.scrollTop);
      for (;;) {
        const scrolled = await read();
        const now = await targets();
        // The preview's answer may come between two readings; then they are read again.
        if ((await read()) !== scrolled) continue;
        for (const name of fields) now[name]!.y = Math.round((now[name]!.y + scrolled) * 100) / 100;
        return { now, scrolled };
      }
    };
    await height.click();
    await height.fill("");
    // A text that is not a value, then one that is too small for the turns; the message may come, the rows must not move.
    for (const typed of ["abc", "0", "-5", "1e9"]) {
      await height.pressSequentially(typed);
      await expect(height).toHaveValue(typed);
      expect((await unscrolled()).now, `after typing ${typed}`).toEqual(before);
      await height.fill("");
    }
    // A height that cannot hold the turns: the engine's refusal stays, and the field with the keyboard is not under its card.
    await height.pressSequentially("1");
    await expect(card).toBeVisible({ timeout: 30_000 });
    await settleMotion(page);
    const { now, scrolled } = await unscrolled();
    expect(now, "with the card").toEqual(before);
    const field = (await height.boundingBox())!;
    const top = (await card.boundingBox())!.y;
    expect(field.y + field.height, "the field is above the card").toBeLessThanOrEqual(top);
    if (scrolled > 0) expect(field.y + field.height, "and the fields are not scrolled further than that asks for").toBeGreaterThan(top - 12);
  });
});
