// Contrast of the node "Ansichten" of the browser tree in every theme, light and dark: the real, rendered colours (getComputedStyle,
// composited over the real backgrounds) of the view rows, the ten key caps, the caption, the tooltip, the rename message, the context
// menu and the key picker. Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the High-contrast theme must reach 7:1 and 4.5:1.
import type { Page } from "@playwright/test";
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
      const plain = byId("tree-row-view:v1");
      const current = byId("tree-row-view:v2");
      text("view name", plain);
      text("view name of the view the camera stands on", current);
      add("view name on the hovered row", "text", getComputedStyle(plain).color, surface2);
      add("camera icon (muted) on the row", "ui", root.getPropertyValue("--c-muted"), backgroundOf(plain));
      add("camera icon (muted) on the hovered row", "ui", root.getPropertyValue("--c-muted"), surface2);
      add("camera icon (primary) on the current row", "ui", root.getPropertyValue("--c-primary"), soft);
      add("current row line (primary) on the row", "ui", root.getPropertyValue("--c-primary"), backgroundOf(plain));
      text("node count", byId("views-count"));
      add("node count (muted) on the hovered node", "text", getComputedStyle(byId("views-count")).color, surface2);
      add("plus on the node (create) on the tree", "ui", root.getPropertyValue("--c-create"), surface);
      text("strip caption", byId("view-strip-caption"));
      text("free key digit", byId("view-key-5"));
      border("free key frame", byId("view-key-5"), backgroundOf(byId("view-key-5")));
      text("used key digit", byId("view-key-1"));
      border("used key frame (primary) on its fill", byId("view-key-1"), soft);
      text("current key digit", byId("view-key-2"));
      add("current key fill (primary) on the tree", "ui", root.getPropertyValue("--c-primary"), surface);
      add("focus ring and rename frame (primary) on the field", "ui", root.getPropertyValue("--c-primary"), surface);
    } else if (group === "tip") {
      text("tooltip under a key", byId("view-strip-tip"));
      border("tooltip frame", byId("view-strip-tip"), surface);
    } else if (group === "rename") {
      text("rename field text", byId("view-rename"));
      text("rename message (destructive)", byId("view-rename-message"));
      border("rename message frame", byId("view-rename-message"), surface);
      border("invalid rename field frame", byId("view-rename"), surface);
    } else if (group === "menu") {
      const menu = byId("view-menu");
      text("menu entry", byId("view-menu-jump"));
      text("menu shortcut (muted)", byId("view-menu-rename").querySelector("span:last-child") as Element);
      text("menu entry, delete", byId("view-menu-delete"));
      text("menu entry, disabled (remove key)", byId("view-menu-removeKey"));
      border("menu frame", menu, backgroundOf(menu));
      add("menu icon (muted) on the menu", "ui", root.getPropertyValue("--c-muted"), surface);
    } else if (group === "picker") {
      const picker = byId("view-key-picker");
      text("picker note", byId("view-picker-note"));
      text("picker key digit, free", byId("view-picker-key-9"));
      text("picker key digit, used", byId("view-picker-key-1"));
      border("picker key frame, free", byId("view-picker-key-9"), surface);
      border("picker key frame, used (primary) on its fill", byId("view-picker-key-1"), soft);
      border("picker frame", picker, backgroundOf(picker));
      text("picker button", byId("view-picker-cancel"));
    }
    return out;
  }, what);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`named views contrast: ${theme} ${mode}`, async ({ app }) => {
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("main-window")).toBeVisible();
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      // Two views: v1 (key 1) is plain, v2 (key 2) is the one the camera stands on; key 5 stays free.
      await page.getByTestId("view-key-1").click();
      await expect(page.getByTestId("tree-row-view:v1")).toBeVisible();
      await page.evaluate(async () => {
        const viewport = (window as unknown as { __halfcube: { viewport: { orbitBy(dx: number, dy: number): void; whenIdle(): Promise<void> } } }).__halfcube.viewport;
        viewport.orbitBy(160, 70);
        await viewport.whenIdle();
      });
      await page.keyboard.press("Control+2");
      await expect(page.getByTestId("tree-row-view:v2")).toBeVisible();
      await page.mouse.move(2, 2);

      const pairs: Pair[] = [];
      pairs.push(...(await readPairs(page, "tree")));

      // The tooltip of a key.
      await page.getByTestId("view-key-5").hover();
      await expect(page.getByTestId("view-strip-tip")).toBeVisible();
      pairs.push(...(await readPairs(page, "tip")));

      // The rename with a problem.
      await page.mouse.move(2, 2);
      await page.getByTestId("tree-row-view:v1").dblclick();
      await page.getByTestId("view-rename").fill("");
      await expect(page.getByTestId("view-rename-message")).toBeVisible();
      pairs.push(...(await readPairs(page, "rename")));
      await page.keyboard.press("Escape");

      // The context menu and the key picker.
      await page.getByTestId("tree-row-view:v1").click({ button: "right" });
      await expect(page.getByTestId("view-menu")).toBeVisible();
      pairs.push(...(await readPairs(page, "menu")));
      await page.getByTestId("view-menu-assignKey").click();
      await expect(page.getByTestId("view-key-picker")).toBeVisible();
      pairs.push(...(await readPairs(page, "picker")));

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
