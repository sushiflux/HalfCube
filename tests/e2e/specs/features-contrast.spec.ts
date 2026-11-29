// Contrast of the feature overview in every theme, light and dark: the real, rendered colours (getComputedStyle, composited over the real
// backgrounds) of page 2 of the welcome screen (kicker, title, lead, version line, cards, link) and of the dialog "Was kann HalfCube?" (title, version
// line, search field, hit line, area list with counts, entries, key caps, hit marker, link). Targets: 4.5:1 for text and 3:1 for meaningful UI
// parts; the High-contrast theme must reach 7:1 and 4.5:1. A greyed-out area (no hit) is exempt (WCAG 1.4.3, inactive component).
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

function readPairs(page: Page, group: "welcome" | "dialog"): Promise<Pair[]> {
  return page.evaluate((what): Pair[] => {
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
      out.push({ name: `${what}: ${name}`, kind, ratio: ratio(fg, bg), foreground: hex(fg), background: hex(bg) });
    };
    const q = (selector: string): Element => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`contrast target missing: ${selector}`);
      return el;
    };
    const text = (name: string, el: Element) => add(name, "text", getComputedStyle(el).color, backgroundOf(el));
    const border = (name: string, el: Element, bg: Rgba) => add(name, "ui", getComputedStyle(el).borderTopColor, bg);
    const root = getComputedStyle(document.documentElement);
    const token = (name: string) => parse(root.getPropertyValue(name).trim());

    if (what === "welcome") {
      const page = q("[data-testid=welcome-features]");
      const card = q("[data-testid=welcome-area-sketch]");
      const cardBg = backgroundOf(card);
      text("kicker (primary)", page.children[0] as Element);
      text("title", q("[data-testid=welcome-features] h2"));
      text("lead (muted)", page.children[2] as Element);
      text("version line (muted)", q("[data-testid=welcome-features-version]"));
      text("version (mono)", q("[data-testid=welcome-features-version] .mono"));
      text("card title", card.querySelector("b") as Element);
      add("card summary (muted) on the card", "text", getComputedStyle(card.querySelector("span.col-span-2") as Element).color, cardBg);
      add("card chevron (muted) on the card", "ui", root.getPropertyValue("--c-muted"), cardBg);
      text("link (primary)", q("[data-testid=welcome-all-features]"));
    } else {
      const dialog = q("[data-testid=features-dialog]");
      const surface = token("--c-surface");
      // The dialog's surface is the fill of its drawn outline, not a CSS background, so text without a background of its own sits on the surface token.
      const onSurface = (name: string, el: Element) => add(name, "text", getComputedStyle(el).color, surface);
      onSurface("title", q("[data-testid=features-dialog] h2"));
      onSurface("version line (muted)", q("[data-testid=features-version]"));
      onSurface("version (mono)", q("[data-testid=features-version] .mono"));
      const input = q("[data-testid=features-search]");
      onSurface("search text", input);
      add("search placeholder (muted)", "text", root.getPropertyValue("--c-muted"), surface);
      border("search field frame", input.closest("label") as Element, surface);
      onSurface("hit line (muted)", q("[data-testid=features-hits]"));
      add("area label (muted)", "text", root.getPropertyValue("--c-muted"), surface);
      const first = q("[data-testid=features-area-sketch]");
      const second = q("[data-testid=features-area-body]");
      text("selected area", first);
      add("selected area count (muted) on its fill", "text", root.getPropertyValue("--c-muted"), backgroundOf(first));
      text("other area", second);
      add("other area count (muted)", "text", getComputedStyle(second.querySelector("[data-testid=features-area-count]") as Element).color, backgroundOf(second));
      add("selection line (primary) on the area", "ui", root.getPropertyValue("--c-primary"), backgroundOf(second));
      onSurface("area title", q("[data-testid=features-area-title]"));
      onSurface("area meta (muted)", q("[data-testid=features-area-meta]"));
      const entry = q("[data-testid=feature-entry]");
      onSurface("entry title", entry.querySelector("div > span") as Element);
      const note = entry.querySelector("p");
      if (note) onSurface("entry note (muted)", note);
      const sub = document.querySelector("[data-testid=feature-subentry]");
      if (sub) {
        onSurface("sub-entry title", sub.querySelector("div > span") as Element);
        const subNote = sub.querySelector("p");
        if (subNote) onSurface("sub-entry note (muted)", subNote);
      }
      const cap = document.querySelector("[data-testid=feature-key]");
      if (cap) {
        text("key cap text", cap);
        border("key cap frame", cap, backgroundOf(cap));
      }
      const mark = document.querySelector("[data-testid=feature-hit]");
      if (mark) text("hit marker text", mark);
      onSurface("all-changes link (primary)", q("[data-testid=features-dialog] [data-testid=all-changes-link]"));
      add("dialog frame", "ui", getComputedStyle(dialog.querySelector("svg path") as Element).stroke, surface);
      add("area list frame (line-strong)", "ui", getComputedStyle(first.parentElement as Element).borderTopColor, surface);
    }
    return out;
  }, group);
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`feature overview contrast: ${theme} ${mode}`, async ({ app }) => {
      const { page } = app;
      const pairs: Pair[] = [];

      // Page 2 of the welcome screen.
      await app.open(`?demo=welcome&lang=en&theme=${theme}&mode=${mode}`);
      await page.getByRole("dialog", { name: "Sketch first, then build." }).getByRole("button", { name: "Next" }).click();
      await expect(page.getByTestId("welcome-features")).toBeVisible();
      await page.mouse.move(2, 2);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      });
      pairs.push(...(await readPairs(page, "welcome")));

      // The dialog with a search typed, so that the hit marker and the greyed-out areas are on screen.
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}&features=sketch`);
      await expect(page.getByTestId("features-dialog")).toBeVisible({ timeout: 60_000 });
      await page.getByTestId("features-search").fill("dimension");
      await expect(page.getByTestId("feature-hit").first()).toBeVisible();
      await page.mouse.move(2, 2);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined)));
      });
      pairs.push(...(await readPairs(page, "dialog")));

      const high = theme === "kontrast";
      const failures: string[] = [];
      for (const p of pairs) {
        const need = p.kind === "text" ? (high ? 7 : 4.5) : high ? 4.5 : 3;
        if (p.ratio < need) failures.push(`${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      }
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      expect(failures).toEqual([]);
    });
  }
}
