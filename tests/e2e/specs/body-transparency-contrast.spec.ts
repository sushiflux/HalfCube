// Contrast of everything the see-through value of bodies adds, in every theme, light and dark: the real, rendered colours (getComputedStyle,
// composited over the real backgrounds) of the sign in the browser tree (on a plain, a hovered and a selected row, and collapsed), the menu
// entry, the block with its header, slider (track, filled part, thumb, scale, marks, focus ring), readout, quick steps and note.
// Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the High-contrast theme must reach 7:1 and 4.5:1. The thin hairlines that only
// separate (above the note, between the quick steps) are decoration like every divider of the program and are not measured.
import type { Page } from "@playwright/test";
import { expect, extrudeWithDialog, test } from "../support/files.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Pair {
  name: string;
  kind: "text" | "ui";
  ratio: number;
  foreground: string;
  background: string;
}

function readPairs(page: Page, what: string, bodyId: string): Promise<Pair[]> {
  return page.evaluate(([group, body]): Pair[] => {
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
    const text = (name: string, el: Element, bg: Rgba = backgroundOf(el)) => add(name, "text", getComputedStyle(el).color, bg);
    const border = (name: string, el: Element, bg: Rgba) => add(name, "ui", getComputedStyle(el).borderTopColor, bg);
    const fill = (name: string, el: Element, bg: Rgba) => add(name, "ui", getComputedStyle(el).backgroundColor, bg);
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => parse(root.getPropertyValue(name).trim());
    const surface = token("--c-surface");
    const surface2 = token("--c-surface-2");
    const soft = token("--c-primary-soft");

    if (group === "tree") {
      const mark = byId(`tree-transparency-body:${body}`);
      const percent = mark.querySelector(".mono") as Element;
      const drop = mark.querySelector("svg") as Element;
      const rowBg = backgroundOf(mark);
      text("percentage next to the drop on the row", percent);
      add("drop (muted) on the row", "ui", getComputedStyle(mark).color, rowBg);
      add("drop (muted) on the hovered row", "ui", getComputedStyle(mark).color, surface2);
      add("percentage on the hovered row", "text", getComputedStyle(percent).color, surface2);
      add("drop (muted) on the selected row", "ui", getComputedStyle(mark).color, surface);
      add("percentage on the selected row", "text", getComputedStyle(percent).color, surface);
      add("drop stroke", "ui", getComputedStyle(drop).color, rowBg);
    } else if (group === "collapsed") {
      const mark = byId("tree-transparency-component:root");
      add("drop of a collapsed component (muted) on its row", "ui", getComputedStyle(mark).color, backgroundOf(mark));
    } else if (group === "menu") {
      const entry = byId("transparency-entry");
      const menu = byId("transparency-menu");
      const block = byId("transparency-submenu");
      const slider = byId("transparency-slider");
      const track = slider.querySelectorAll("i");
      border("menu frame", menu, backgroundOf(menu));
      border("block frame", block, backgroundOf(block));
      text("entry label", entry, surface2);
      text("entry value", byId("transparency-entry-value"), surface2);
      add("entry drop (primary) on the entry", "ui", root.getPropertyValue("--c-primary"), surface2);
      add("entry chevron (muted) on the entry", "ui", root.getPropertyValue("--c-muted"), surface2);
      add("entry accent line (primary) on the entry", "ui", root.getPropertyValue("--c-primary"), surface2);
      text("block title", block.querySelector("b") as Element, surface);
      text("block target (muted)", byId("transparency-target"), surface);
      fill("slider track (line-strong) on the block", track[0] as Element, surface);
      fill("slider filled part (primary) on the block", track[1] as Element, surface);
      const thumb = track[track.length - 1] as Element;
      border("slider thumb outline (primary) on the block", thumb, surface);
      for (const s of Array.from(slider.querySelectorAll("span"))) text(`slider scale "${s.textContent}"`, s, surface);
      add("slider mark (text colour) on the block", "ui", root.getPropertyValue("--c-text"), surface);
      add("slider focus ring (primary) on the block", "ui", root.getPropertyValue("--c-primary"), surface);
      text("readout", byId("transparency-value"), surface);
      border("quick step bar frame", byId("transparency-quick-0").parentElement as Element, surface);
      text("quick step, off (muted)", byId("transparency-quick-0"), surface);
      text("quick step, on", byId("transparency-quick-25"), soft);
      add("quick step accent line (primary) on its fill", "ui", root.getPropertyValue("--c-primary"), soft);
      text("note under the slider (muted)", byId("transparency-note"), surface);
    } else if (group === "navmenu") {
      // The quick option "All opaque" of the display menu on the navigation bar (switched on: a body is see-through), and its tooltip.
      const entry = byId("nav-all-opaque");
      const menuBg = backgroundOf(byId("nav-display-menu"));
      text("quick option label", entry, menuBg);
      add("quick option drop (muted) on the menu", "ui", getComputedStyle(entry.firstElementChild as Element).color, menuBg);
      text("quick option label on hover", entry, surface2);
      add("quick option drop (muted) on hover", "ui", getComputedStyle(entry.firstElementChild as Element).color, surface2);
      const after = getComputedStyle(entry.closest(".hc-tip") as Element, "::after");
      add("quick option tooltip text", "text", after.color, parse(after.backgroundColor));
    } else if (group === "mixed") {
      text("readout while mixed (muted, italic)", byId("transparency-value"), surface);
      text("entry value while mixed", byId("transparency-entry-value"), surface2);
      text("mixed note", byId("transparency-note"), surface);
    }
    return out;
  }, [what, bodyId] as const);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`body transparency contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      await expect(page.getByTestId("main-window")).toBeVisible();
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      // Two bodies, one at 35 %, so the row sign, the block and (later) the mixed state have something to show.
      const makeBody = async (x0: number, x1: number) => {
        await page.getByTestId("tool-sketch").click();
        await page.getByTestId("tree-row-plane:xy").click();
        await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
        await page.evaluate(([a, b]) => (window as unknown as { __halfcube: { editor: { addRectangle(p: object, q: object): unknown } } }).__halfcube.editor.addRectangle({ x: a, y: 0 }, { x: b, y: 25 }), [x0, x1] as const);
        await page.getByTestId("finish-sketch").click();
        await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
        await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
        await extrudeWithDialog(page, "12.5");
      };
      await makeBody(0, 40);
      await makeBody(60, 100);
      const ids = await page.evaluate(() =>
        (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { components: { bodies: { id: string }[] }[] } } } } }).__halfcube.model.document.getSnapshot().components.flatMap((c) => c.bodies.map((b) => b.id)),
      );
      expect(ids).toHaveLength(2);
      const run = (list: string[], value: number) =>
        page.evaluate(([l, v]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: object): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run("body.setTransparency", { value: v, bodies: l }), [list, value] as const);
      expect((await run([ids[0]!], 35)).ok).toBe(true);

      const pairs: Pair[] = [];
      await page.mouse.move(2, 2);
      pairs.push(...(await readPairs(page, "tree", ids[0]!)));

      // Collapsed component: the drop alone.
      await page.getByTestId("tree-row-component:root").getByRole("button", { name: "Collapse" }).click();
      await expect(page.getByTestId("tree-transparency-component:root")).toBeVisible();
      pairs.push(...(await readPairs(page, "collapsed", ids[0]!)));
      await page.getByTestId("tree-row-component:root").getByRole("button", { name: "Expand" }).click();

      // The menu of the body at 35 %, then the same menu for both bodies (mixed).
      await page.getByTestId(`tree-row-body:${ids[0]}`).click({ button: "right" });
      await expect(page.getByTestId("transparency-menu")).toBeVisible();
      await expect(page.getByTestId("transparency-slider")).toBeFocused();
      pairs.push(...(await readPairs(page, "menu", ids[0]!)));
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("transparency-menu")).toHaveCount(0);
      await page.getByTestId("tree-row-component:root").click({ button: "right" });
      await expect(page.getByTestId("transparency-menu")).toBeVisible();
      await expect(page.getByTestId("transparency-entry-value")).toHaveText("mixed");
      pairs.push(...(await readPairs(page, "mixed", ids[0]!)));
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("transparency-menu")).toHaveCount(0);

      // The display menu of the navigation bar with the quick option switched on (one body is see-through).
      await page.getByTestId("nav-display").click();
      await expect(page.getByTestId("nav-all-opaque")).toHaveAttribute("aria-disabled", "false");
      pairs.push(...(await readPairs(page, "navmenu", ids[0]!)));
      await page.keyboard.press("Escape");

      const high = theme === "kontrast";
      const failures: string[] = [];
      for (const p of pairs) {
        const need = p.kind === "text" ? (high ? 7 : 4.5) : high ? 4.5 : 3;
        if (p.ratio < need) failures.push(`${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      }
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      test.info().annotations.push({ type: "lowest", description: pairs.length ? `${Math.min(...pairs.map((p) => p.ratio)).toFixed(2)}` : "none" });
      expect(failures).toEqual([]);
    });
  }
}
