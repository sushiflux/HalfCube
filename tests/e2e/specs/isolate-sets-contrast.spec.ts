// Contrast of the node "Auswahlsätze" and of isolating in the browser tree in every theme, light and dark: the real, rendered colours (getComputedStyle,
// composited over the real backgrounds) of the set rows, their counts, the bar of the isolation, the isolate button, the name message and the context menu. Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the High-contrast theme must reach 7:1 and 4.5:1.
import type { Page } from "@playwright/test";
import { boxOn, documentWith, openScene } from "../support/inspect.ts";
import { expect, test } from "../support/fixtures.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Pair {
  name: string;
  kind: "text" | "ui";
  ratio: number;
  foreground: string;
  background: string;
}

/** Reads the contrast pairs of what is on the page right now; `what` names the group for the report. */
function readPairs(page: Page, what: string): Promise<Pair[]> {
  return page.evaluate((group): Pair[] => {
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
    const out: Pair[] = [];
    const add = (name: string, kind: "text" | "ui", fgCss: string, bg: Rgba) => {
      const fg = over(parse(fgCss), bg);
      out.push({ name: `${group}: ${name}`, kind, ratio: ratio(fg, bg), foreground: hex(fg), background: hex(bg) });
    };
    const byId = (id: string): Element => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) throw new Error(`contrast target missing: ${id}`);
      return el;
    };
    const text = (name: string, el: Element) => add(name, "text", getComputedStyle(el).color, backgroundOf(el));
    const border = (name: string, el: Element, bg: Rgba) => add(name, "ui", getComputedStyle(el).borderTopColor, bg);
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => parse(root.getPropertyValue(name).trim());
    const surface = token("--c-surface");
    const surface2 = token("--c-surface-2");
    const soft = token("--c-primary-soft");

    if (group === "tree") {
      const plain = byId("tree-row-set:w2");
      const marked = byId("tree-row-set:w1");
      const countOf = (row: Element, missing: boolean): Element => {
        const el = row.querySelector(`[data-testid='set-count'][data-missing='${missing}']`);
        if (!el) throw new Error("contrast target missing: set-count");
        return el;
      };
      text("set name", plain.querySelector("[data-testid='set-name']") as Element);
      add("set name on the hovered row", "text", getComputedStyle(plain).color, surface2);
      add("set name on the selected row", "text", getComputedStyle(marked).color, soft);
      text("set count (muted)", countOf(plain, false));
      add("set count (muted) on the hovered row", "text", getComputedStyle(countOf(plain, false)).color, surface2);
      text("count of a set with missing objects (warning)", countOf(byId("tree-row-set:w3"), true));
      add("set icon (muted) on the row", "ui", root.getPropertyValue("--c-muted"), backgroundOf(plain));
      add("set icon (primary) on the selected row", "ui", root.getPropertyValue("--c-primary"), soft);
      add("selected row line (primary) on the row", "ui", root.getPropertyValue("--c-primary"), backgroundOf(plain));
      text("node count", byId("sets-count"));
      add("plus on the node (create) on the tree", "ui", root.getPropertyValue("--c-create"), surface);
      add("row action (muted) on the hovered row", "ui", root.getPropertyValue("--c-muted"), surface2);
    } else if (group === "isolate") {
      text("bar text", byId("iso-strip-text"));
      add("bar bar-mark (primary) on the bar", "ui", root.getPropertyValue("--c-primary"), soft);
      text("bar button", byId("iso-end"));
      border("bar button frame", byId("iso-end"), backgroundOf(byId("iso-end")));
      const active = byId("tree-isolate-body:b1");
      text("isolate button, active (text on primary)", active);
      add("isolate button, active (primary) on the row", "ui", root.getPropertyValue("--c-primary"), backgroundOf(byId("tree-row-body:b1")));
      add("isolate button (muted) on the row", "ui", root.getPropertyValue("--c-muted"), backgroundOf(byId("tree-row-body:b2")));
    } else if (group === "rename") {
      text("name field text", byId("set-rename"));
      text("name message (destructive)", byId("set-rename-message"));
      border("name message frame", byId("set-rename-message"), surface);
      border("invalid name field frame", byId("set-rename"), surface);
    } else if (group === "menu") {
      const menu = byId("set-menu");
      text("menu entry", byId("set-menu-select"));
      text("menu shortcut (muted)", byId("set-menu-rename").querySelector("span:last-child") as Element);
      text("menu entry, delete", byId("set-menu-delete"));
      text("menu entry, disabled (all occurrences)", byId("set-menu-all"));
      border("menu frame", menu, backgroundOf(menu));
      add("menu icon (muted) on the menu", "ui", root.getPropertyValue("--c-muted"), surface);
    }
    return out;
  }, what);
}

const twoBoxes = () => {
  const doc = documentWith(
    [boxOn("f1", "Left", [-30, 0], [20, 20, 20], { body: "b1" }), boxOn("f2", "Right", [30, 0], [20, 20, 20], { body: "b2" })],
    [{ id: "b1", name: "Left", createdBy: "f1" }, { id: "b2", name: "Right", createdBy: "f2" }],
  );
  return {
    ...doc,
    nextId: 1010,
    selectionSets: [
      { id: "w1", name: "Left side", members: [{ kind: "body" as const, body: "b1" }] },
      { id: "w2", name: "Right side", members: [{ kind: "body" as const, body: "b2" }] },
      { id: "w3", name: "Half gone", members: [{ kind: "body" as const, body: "b1" }, { kind: "body" as const, body: "gone" }] },
    ],
  };
};

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`selection sets and isolating contrast: ${theme} ${mode}`, async ({ app }) => {
      const { page } = app;
      await openScene(app, await page.context().newCDPSession(page), twoBoxes(), 2, { renderer: "auto", scale: 1, lang: "en", theme, mode });
      // w1 is the selected set (its objects are selected in the view); w2 is plain, w3 has lost an object.
      await page.getByTestId("tree-row-set:w1").click();
      await expect(page.getByTestId("tree-row-set:w1")).toHaveAttribute("data-selected", "true");
      await page.getByTestId("tree-row-set:w2").hover();
      const pairs: Pair[] = [];
      // The hovered row is w2: its hover colours are read while the pointer stays on it.
      pairs.push(...(await readPairs(page, "tree")));

      // The isolation: w1 selected the body b1; isolate it from the row of the tree.
      await page.getByTestId("tree-row-body:b1").hover();
      await page.getByTestId("tree-isolate-body:b1").click();
      await expect(page.getByTestId("iso-strip")).toBeVisible();
      await page.mouse.move(2, 2);
      pairs.push(...(await readPairs(page, "isolate")));
      await page.getByTestId("iso-end").click();

      // The name field with a problem.
      await page.getByTestId("tree-row-set:w2").dblclick();
      await page.getByTestId("set-rename").fill("");
      await expect(page.getByTestId("set-rename-message")).toBeVisible();
      pairs.push(...(await readPairs(page, "rename")));
      await page.getByTestId("set-rename").press("Escape");

      // The context menu.
      await page.getByTestId("tree-row-set:w2").click({ button: "right" });
      await expect(page.getByTestId("set-menu")).toBeVisible();
      pairs.push(...(await readPairs(page, "menu")));

      const high = theme === "kontrast";
      const failures: string[] = [];
      for (const p of pairs) {
        const need = p.kind === "text" ? (high ? 7 : 4.5) : high ? 4.5 : 3;
        // A disabled entry is exempt from the contrast rules (WCAG 1.4.3), it is still readable text in the theme's muted colour.
        if (p.name.includes("disabled")) continue;
        if (p.ratio < need) failures.push(`${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      }
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      expect(failures).toEqual([]);
    });
  }
}
