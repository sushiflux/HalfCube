// Contrast of what the selection draws, in every theme, light and dark: the real, rendered colours (getComputedStyle, composited over the real
// backgrounds) of the frame and its hatching, the freehand and brush lines, the tag at the pointer, the badge of "Durch auswählen" and the
// filter count on the bar. Targets: 3:1 for lines, borders and icons (the frame is a line, the hatching are lines), 4.5:1 for text; the
// High-contrast theme must reach 4.5:1 and 7:1. Lines are measured over the view colour and over the lit top of a body.
import type { Page } from "@playwright/test";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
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

interface Hooks {
  __halfcube: { viewport: { setBodies(b: unknown[]): void; setView(v: unknown, a?: boolean): void; fitAll(a?: boolean): void; whenIdle(): Promise<void>; setOriginVisible(v: boolean): void; worldToClient(p: number[]): { x: number; y: number } | null } };
}

async function putScene(page: Page): Promise<void> {
  const make = (id: string, component: string, min: [number, number, number], max: [number, number, number]) => {
    const b = boxBody(id, min, max);
    return { id, component, positions: Array.from(b.positions), normals: Array.from(b.normals), indices: Array.from(b.indices), faceIds: Array.from(b.faceIds), edges: { positions: Array.from(b.edges!.positions), offsets: Array.from(b.edges!.offsets), ids: Array.from(b.edges!.ids) } };
  };
  const bodies = [make("wall", "c1", [-60, -40, 0], [60, -20, 80]), make("hidden", "c2", [-10, 40, 10], [10, 60, 30])];
  await page.evaluate(async (list) => {
    const vp = (window as unknown as Hooks).__halfcube.viewport;
    vp.setOriginVisible(false);
    vp.setBodies(list.map((b) => ({ ...b, positions: Float32Array.from(b.positions), normals: Float32Array.from(b.normals), indices: Uint32Array.from(b.indices), faceIds: Uint32Array.from(b.faceIds), edges: { positions: Float32Array.from(b.edges.positions), offsets: Uint32Array.from(b.edges.offsets), ids: Uint32Array.from(b.edges.ids) } })));
    vp.setView({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 300 }, false);
    vp.fitAll(false);
    await vp.whenIdle();
  }, bodies);
}

/** Reads the contrast pairs of what is on the page right now; `group` names which part of the selection is shown. */
function readPairs(page: Page, group: string, faceTop: string): Promise<Pair[]> {
  return page.evaluate(
    ([what, top]): Pair[] => {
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
      const over = (a: Rgba, b: Rgba): Rgba => {
        const alpha = a[3] + b[3] * (1 - a[3]);
        if (alpha === 0) return [0, 0, 0, 0];
        const mix = (i: 0 | 1 | 2) => (a[i] * a[3] + b[i] * b[3] * (1 - a[3])) / alpha;
        return [mix(0), mix(1), mix(2), alpha];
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
        out.push({ name: `${what}: ${name}`, kind, ratio: ratio(fg, bg), foreground: hex(fg), background: hex(bg) });
      };
      const byId = (id: string): Element => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        if (!el) throw new Error(`contrast target missing: ${id}`);
        return el;
      };
      const root = getComputedStyle(document.documentElement);
      const token = (name: string) => parse(root.getPropertyValue(name).trim());
      const view = token("--c-viewport");
      const bodyTop = parse(top);
      const surface = token("--c-surface");
      const stroke = (el: Element) => getComputedStyle(el).stroke;
      // A line is measured over the view colour and over the lit top of a body.
      const line = (name: string, css: string) => {
        add(`${name} over the view`, "ui", css, view);
        add(`${name} over a body`, "ui", css, bodyTop);
      };

      if (what === "bar") {
        const badge = byId("nav-filter-badge");
        add("filter count (text) on its fill", "text", getComputedStyle(badge).color, backgroundOf(badge));
        const mode = byId("nav-select-mode");
        add("mode icon (primary) on the pressed button", "ui", getComputedStyle(mode).color, backgroundOf(mode));
        const through = byId("nav-through");
        add("through icon (primary) on the pressed button", "ui", getComputedStyle(through).color, backgroundOf(through));
        add("pressed line (primary) on the bar", "ui", root.getPropertyValue("--c-primary"), surface);
      } else if (what === "frame") {
        line("frame line (right to left, dashed)", stroke(byId("select-frame")));
        const hatch = document.querySelector("pattern line");
        if (!hatch) throw new Error("no hatching");
        line("hatching line", getComputedStyle(hatch).stroke);
        const tag = byId("select-tag");
        add("tag text", "text", getComputedStyle(tag).color, backgroundOf(tag));
        add("tag result (bold)", "text", getComputedStyle(byId("select-tag-result")).color, backgroundOf(tag));
        add("tag frame on the view", "ui", getComputedStyle(tag).borderTopColor, view);
        add("tag icon (primary) on the tag", "ui", root.getPropertyValue("--c-primary"), backgroundOf(tag));
      } else if (what === "brush") {
        line("brush ring", stroke(byId("select-brush")));
        line("brush trace (dotted)", stroke(byId("select-trace")));
        const tag = byId("select-tag");
        add("tag text", "text", getComputedStyle(tag).color, backgroundOf(tag));
        const key = tag.querySelector("kbd");
        if (key) add("tag key cap frame on the tag", "ui", getComputedStyle(key).borderTopColor, backgroundOf(tag));
        if (key) add("tag key cap text (muted) on the tag", "text", getComputedStyle(key).color, backgroundOf(tag));
      } else if (what === "loop") {
        line("freehand line", stroke(document.querySelector("[data-testid='select-shape'] path:nth-of-type(2)") as Element));
      } else if (what === "hit") {
        const badge = byId("select-hit");
        add("badge title", "text", getComputedStyle(byId("select-hit-title")).color, backgroundOf(badge));
        add("badge text (muted)", "text", getComputedStyle(byId("select-hit-what")).color, backgroundOf(badge));
        add("badge frame on the view", "ui", getComputedStyle(badge).borderTopColor, view);
        add("badge arrow (muted) on the badge", "ui", getComputedStyle(byId("select-hit-next")).color, backgroundOf(badge));
        const key = badge.querySelector("kbd");
        if (key) {
          add("badge key cap text (muted) on the badge", "text", getComputedStyle(key).color, backgroundOf(badge));
          add("badge key cap frame on the badge", "ui", getComputedStyle(key).borderTopColor, backgroundOf(badge));
        }
        add("badge icon (primary) on the badge", "ui", root.getPropertyValue("--c-primary"), backgroundOf(badge));
      }
      return out;
    },
    [group, faceTop] as const,
  );
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`selection contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
      await putScene(page);
      const faceTop = getTheme(theme).tokens[mode].faceTop;
      const box = (await page.getByTestId("viewport").boundingBox())!;
      const start = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.3 };
      const end = { x: box.x + box.width * 0.6, y: box.y + box.height * 0.6 };
      const pairs: Pair[] = [];

      // The bar: one filter off (the count shows), "Durch auswählen" on (pressed).
      await page.getByTestId("nav-filter").click();
      await page.getByTestId("nav-filter-sketch").click();
      await page.keyboard.press("Escape");
      await page.getByTestId("nav-through").click();
      await expect(page.getByTestId("nav-filter-badge")).toBeVisible();
      pairs.push(...(await readPairs(page, "bar", faceTop)));

      // A frame from right to left (dashed, hatched), still held down.
      await page.mouse.move(end.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x, end.y, { steps: 6 });
      await expect(page.getByTestId("select-frame")).toBeVisible();
      pairs.push(...(await readPairs(page, "frame", faceTop)));
      await page.mouse.up();

      // The freehand line.
      await page.getByTestId("nav-select-mode").click();
      await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", "freehand");
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      for (const [x, y] of [[end.x, start.y], [end.x, end.y], [start.x, end.y]] as const) await page.mouse.move(x, y, { steps: 5 });
      await expect(page.getByTestId("select-loop")).toBeVisible();
      pairs.push(...(await readPairs(page, "loop", faceTop)));
      await page.mouse.up();

      // The brush.
      await page.getByTestId("nav-select-mode").click();
      await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", "paint");
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await expect(page.getByTestId("select-brush")).toBeVisible();
      pairs.push(...(await readPairs(page, "brush", faceTop)));
      await page.mouse.up();

      // The badge of "Durch auswählen" over the wall.
      const wall = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.worldToClient([0, 50, 20]));
      await page.mouse.move(wall!.x + 1, wall!.y + 1);
      await page.mouse.move(wall!.x, wall!.y);
      await expect(page.getByTestId("select-hit")).toBeVisible();
      pairs.push(...(await readPairs(page, "hit", faceTop)));

      const high = theme === "kontrast";
      const failures: string[] = [];
      for (const p of pairs) {
        const need = p.kind === "text" ? (high ? 7 : 4.5) : high ? 4.5 : 3;
        if (p.ratio < need) failures.push(`${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      }
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
