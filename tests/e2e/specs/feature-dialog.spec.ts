// The shared frame of the function dialogs and the toolbar group menu, on the dev demo scene (?demo=feature-dialog): the real components with
// every kind of field in every state and a toolbar group whose tools do not all fit. Contrast of what is really painted in all seven colour
// themes, light and dark (4.5:1 for text, 3:1 for the parts of the controls; High contrast 7:1 and 4.5:1), and the rule that nothing moves when a
// message, a row or a selection changes. The dialog of the extrusion itself is tested in extrude.spec.ts, which runs on this frame.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Target {
  name: string;
  /** "text": the text colour against the background behind it; "border": the border colour against the background of `behind`. */
  kind: "text" | "border";
  selector: string;
  behind?: string;
  /** The element sits on the window's own surface, which the frame paints as an SVG outline: the colour is the surface token, not what the DOM says. */
  surface?: boolean;
}

interface Pair {
  name: string;
  kind: "text" | "ui";
  foreground: string;
  background: string;
  ratio: number;
}

const settle = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
  });

/** The rendered colours of the targets: composited over the real backgrounds, as contrast.spec.ts does. Runs in the page. */
function measure(page: Page, targets: readonly Target[]): Promise<Pair[]> {
  return page.evaluate((list) => {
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
    const hex = (c: Rgba) => `#${[c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    return list.map((target): Pair => {
      const el = document.querySelector(target.selector);
      if (!el) throw new Error(`contrast target missing: ${target.name} (${target.selector})`);
      const behindEl = target.behind ? document.querySelector(target.behind) : el;
      if (!behindEl) throw new Error(`contrast background missing: ${target.name} (${target.behind})`);
      // A text pair is the text against its own background; a border pair is the border against what lies behind the element.
      const surface = parse(getComputedStyle(document.documentElement).getPropertyValue("--c-surface").trim());
      const bg = target.surface ? surface : target.kind === "text" ? backgroundOf(el) : backgroundOf(behindEl);
      const fg = over(parse(target.kind === "text" ? getComputedStyle(el).color : getComputedStyle(el).borderTopColor), bg);
      const la = lum(fg);
      const lb = lum(bg);
      return { name: target.name, kind: target.kind === "text" ? "text" : "ui", foreground: hex(fg), background: hex(bg), ratio: (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05) };
    });
  }, targets);
}

const dialog = '[data-testid="demo-dialog"]';

for (const mode of MODES) {
  for (const theme of THEMES) {
    test(`contrast of the dialog frame and the toolbar group menu: theme ${theme}, ${mode}`, async ({ app }, testInfo) => {
      const { page } = app;
      await app.open(`?demo=feature-dialog&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(page.locator("html")).toHaveAttribute("data-mode", mode);
      await expect(page.getByTestId("demo-dialog")).toBeVisible();
      await settle(page);
      const need = theme === "kontrast" ? { text: 7, ui: 4.5 } : { text: 4.5, ui: 3 };
      const pairs: Pair[] = [];

      // The calm dialog: head, row names, the hint, the selection field in its three states, the buttons next to it, the toolbar group name.
      pairs.push(
        ...(await measure(page, [
          { name: "dialog title", kind: "text", selector: `${dialog} h2`, surface: true },
          { name: "row name", kind: "text", selector: `${dialog} .grid > span`, surface: true },
          { name: "hint", kind: "text", selector: '[data-testid="demo-hint"]', surface: true },
          { name: "selection field, chosen: text", kind: "text", selector: '[data-testid="demo-pick"]', surface: true },
          { name: "selection field, chosen: border", kind: "border", selector: '[data-testid="demo-pick"]', surface: true },
          { name: "selection field, several: text", kind: "text", selector: '[data-testid="demo-edges"]', surface: true },
          { name: "selection field, several: border", kind: "border", selector: '[data-testid="demo-edges"]', surface: true },
          { name: "clear button", kind: "text", selector: '[data-testid="demo-edges-clear"]', surface: true },
          { name: "group name with its menu", kind: "text", selector: '[data-testid="toolgroup-create-menu"]' },
          { name: "tool name", kind: "text", selector: '[data-testid="tool-demo-a"] span:nth-of-type(2)' },
        ])),
      );
      await page.getByTestId("demo-pick-empty").click();
      await settle(page);
      pairs.push(
        ...(await measure(page, [
          { name: "selection field, empty: text", kind: "text", selector: '[data-testid="demo-pick"]', surface: true },
          { name: "selection field, empty: border", kind: "border", selector: '[data-testid="demo-pick"]', surface: true },
        ])),
      );
      await page.getByTestId("demo-pick-lost").click();
      await settle(page);
      pairs.push(
        ...(await measure(page, [
          { name: "selection field, reference lost: text", kind: "text", selector: '[data-testid="demo-pick"]', surface: true },
          { name: "selection field, reference lost: border", kind: "border", selector: '[data-testid="demo-pick"]', surface: true },
          { name: "choose again button", kind: "text", selector: '[data-testid="demo-pick-repick"]', surface: true },
        ])),
      );
      // A problem in the message.
      await page.getByTestId("demo-toggle-problem").click();
      await settle(page);
      pairs.push(
        ...(await measure(page, [
          { name: "hint, problem", kind: "text", selector: '[data-testid="demo-hint"]', surface: true },
          { name: "number field, invalid: text", kind: "text", selector: '[data-testid="demo-distance"]' },
        ])),
      );
      // The group menu: its rows, their second lines and the reason of a locked row.
      await page.getByTestId("toolgroup-create-menu").click();
      await expect(page.getByTestId("toolgroup-create-list")).toBeVisible();
      await settle(page);
      pairs.push(
        ...(await measure(page, [
          { name: "menu row name", kind: "text", selector: '[data-testid="toolmenu-demo-c"] span:nth-of-type(2)' },
          { name: "menu row, locked: name", kind: "text", selector: '[data-testid="toolmenu-demo-d"] span:nth-of-type(2)' },
          { name: "menu row, locked: reason", kind: "text", selector: '[data-testid="toolmenu-demo-d"] small' },
          { name: "menu border", kind: "border", selector: '[data-testid="toolgroup-create-list"]', behind: '[data-testid="demo-view"]' },
        ])),
      );

      const table = pairs.map((p) => `${p.name}: ${p.foreground} on ${p.background} = ${p.ratio.toFixed(2)}:1 (needs ${need[p.kind]}:1)`);
      testInfo.annotations.push({ type: "contrast", description: `${theme} ${mode}: lowest ${Math.min(...pairs.map((p) => p.ratio)).toFixed(2)}:1 of ${pairs.length} pairs` });
      await testInfo.attach("contrast-pairs.txt", { body: table.join("\n"), contentType: "text/plain" });
      const failing = pairs.filter((p) => p.ratio < need[p.kind]).map((p) => `${p.name}: ${p.foreground} on ${p.background} = ${p.ratio.toFixed(2)}:1, needs ${need[p.kind]}:1`);
      expect(failing, `pairs below the target in ${theme} ${mode}`).toEqual([]);
    });
  }
}

/** The boxes of the window, its rows, the message and the buttons: what must not move. */
async function boxes(page: Page): Promise<Record<string, { x: number; y: number; w: number; h: number }>> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (!root) throw new Error("dialog missing");
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x * 100) / 100, y: Math.round(r.y * 100) / 100, w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 };
    };
    const out: Record<string, { x: number; y: number; w: number; h: number }> = { dialog: rect(root) };
    // The body under the header: the parent of the scrolling rows and the button row.
    const content = root.querySelector('[data-testid$="-ok"]')?.parentElement?.parentElement;
    const header = root.querySelector("[data-corner-header]");
    if (header) out.header = rect(header);
    Array.from(content?.children ?? []).forEach((child, index) => {
      out[`child ${index}`] = rect(child);
      // The rows stand in the scrolling area of the window (its viewport is the first child of the area): each one is measured as well.
      const rows = child.firstElementChild;
      if (rows instanceof HTMLElement && getComputedStyle(rows).overflowY === "auto") Array.from(rows.children).forEach((row, at) => (out[`child ${index} row ${at}`] = rect(row)));
    });
    for (const id of ["demo-hint", "demo-ok", "demo-cancel", "demo-distance", "demo-pick", "demo-edges"]) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) continue;
      out[id] = rect(el);
      // What a selection field says changes its own width ("No edge chosen", "3 selected"); where it stands and how high it is must not change.
      if (id === "demo-pick" || id === "demo-edges") out[id] = { ...out[id], w: 0 };
    }
    return out;
  }, dialog);
}

test("nothing moves when the message, a row or a selection changes: the dialog keeps its size and every row its place", async ({ app }) => {
  const { page } = app;
  await app.open("?demo=feature-dialog&lang=en&theme=praezision&mode=light");
  await expect(page.getByTestId("demo-dialog")).toBeVisible();
  await settle(page);
  const rest = await boxes(page);
  expect(Object.keys(rest).length).toBeGreaterThan(8);

  // A problem: red message of two lines instead of the calm hint of one.
  await page.getByTestId("demo-toggle-problem").click();
  await expect(page.getByTestId("demo-hint")).toHaveAttribute("data-invalid", "true");
  expect(await boxes(page)).toEqual(rest);
  await page.getByTestId("demo-toggle-problem").click();
  await expect(page.getByTestId("demo-hint")).not.toHaveAttribute("data-invalid", /.*/);
  expect(await boxes(page)).toEqual(rest);

  // The row that comes and goes: shown, hidden again.
  await page.getByTestId("demo-toggle-row").click();
  await expect(page.getByTestId("demo-keep")).toBeVisible();
  expect(await boxes(page)).toEqual(rest);
  await page.getByTestId("demo-toggle-row").click();
  await expect(page.getByTestId("demo-keep")).toBeHidden();
  expect(await boxes(page)).toEqual(rest);

  // The selection fields: empty, chosen, reference lost.
  for (const state of ["empty", "lost", "chosen"]) {
    await page.getByTestId(`demo-pick-${state}`).click();
    await settle(page);
    expect(await boxes(page), `selection state ${state}`).toEqual(rest);
  }
});

test("the same in German at the width of the dialog: nothing cut, nothing moved", async ({ app }) => {
  const { page } = app;
  await app.open("?demo=feature-dialog&lang=de&theme=praezision&mode=light");
  await expect(page.getByTestId("demo-dialog")).toBeVisible();
  await settle(page);
  const rest = await boxes(page);
  await page.getByTestId("demo-toggle-problem").click();
  await expect(page.getByTestId("demo-hint")).toHaveAttribute("data-invalid", "true");
  expect(await boxes(page)).toEqual(rest);
  // The longest message fits its two lines (no scrolling, no cut): the box is not higher than its reserved room.
  const fits = await page.getByTestId("demo-hint").evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
  expect(fits).toBe(true);
  for (const state of ["lost", "empty", "chosen"]) {
    await page.getByTestId(`demo-pick-${state}`).click();
    await settle(page);
    // Everything of the row (the field and the button next to it) ends inside the window, with its padding to spare.
    const window = (await page.getByTestId("demo-dialog").boundingBox())!;
    const ends = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="demo-pick"], [data-testid="demo-pick-repick"], [data-testid="demo-edges"], [data-testid="demo-edges-clear"]')).map((el) => el.getBoundingClientRect().right));
    for (const right of ends) expect(right, `selection state ${state} stays inside its row`).toBeLessThanOrEqual(window.x + window.width - 14);
  }
});

test("the number field has the keyboard from the first moment with its text selected; Enter confirms except on a plain button", async ({ app }) => {
  const { page } = app;
  await app.open("?demo=feature-dialog&lang=en&theme=praezision&mode=light");
  const field = page.getByTestId("demo-distance");
  await expect(field).toBeFocused();
  expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd, el.value.length])).toEqual([0, 2, 2]);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("demo-last")).toHaveText("confirm");
  // On the Cancel button Enter keeps its own meaning: it cancels and does not confirm.
  await page.getByTestId("demo-cancel").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("demo-last")).toHaveText("cancel");
  // A choice of the segmented bar is a radio button: Enter there confirms.
  await page.getByTestId("demo-one-side").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("demo-last")).toHaveText("confirm");
});

test("the group menu: opens under the group name, keeps a locked tool's reason, runs a tool and closes, Esc gives the focus back", async ({ app }) => {
  const { page } = app;
  await app.open("?demo=feature-dialog&lang=en&theme=praezision&mode=light");
  const name = page.getByTestId("toolgroup-create-menu");
  await expect(name).toHaveAttribute("aria-haspopup", "menu");
  await expect(name).toHaveAttribute("aria-expanded", "false");
  // The group keeps its name for assistive technology; the button says it holds more.
  await expect(page.getByRole("group", { name: "Create" })).toBeVisible();
  await expect(name).toHaveAccessibleName("Create: more tools");
  // The group without a menu has a plain name.
  await expect(page.getByTestId("toolgroup-inspect-menu")).toHaveCount(0);

  const before = await page.getByTestId("demo-toolbar").boundingBox();
  await name.click();
  const list = page.getByTestId("toolgroup-create-list");
  await expect(list).toBeVisible();
  await expect(name).toHaveAttribute("aria-expanded", "true");
  // The menu opens under the name (below the toolbar row), and the toolbar itself stays as it was.
  const nameBox = (await name.boundingBox())!;
  const listBox = (await list.boundingBox())!;
  expect(listBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height - 1);
  expect(await page.getByTestId("demo-toolbar").boundingBox()).toEqual(before);
  await expect(page.getByTestId("toolmenu-demo-c")).toBeVisible();
  await expect(page.getByTestId("toolmenu-demo-d")).toContainText("Comes in a later version.");
  await expect(page.getByTestId("toolmenu-demo-d")).toHaveAttribute("aria-disabled", "true");

  // A locked tool does nothing and the menu stays.
  await page.getByTestId("toolmenu-demo-d").click({ force: true });
  await expect(list).toBeVisible();
  await expect(page.getByTestId("demo-last")).toHaveText("");

  // Esc closes the menu and the focus is back on the name.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-expanded", "false");

  // A tool of the menu runs and closes it.
  await name.click();
  await page.getByTestId("toolmenu-demo-c").click();
  await expect(page.getByTestId("demo-last")).toHaveText("demo-c");
  await expect(list).toHaveCount(0);
});

test("the buttons of a group are real buttons with a label; a pressed tool says so", async ({ app }) => {
  const { page } = app;
  await app.open("?demo=feature-dialog&lang=en&theme=praezision&mode=light");
  await expect(page.getByTestId("tool-demo-a")).toBeEnabled();
  await expect(page.getByTestId("tool-demo-b")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("tool-demo-e")).toBeDisabled();
  // The row keeps its 64 px height with a group that has a menu under its name.
  expect((await page.getByTestId("demo-toolbar").boundingBox())!.height).toBeCloseTo(64, 0);
});
