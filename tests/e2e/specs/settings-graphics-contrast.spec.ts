// Contrast of the settings dialog's "Grafik" tab in every theme, light and dark: the real, rendered colours (getComputedStyle,
// composited over the real backgrounds) of its rows: names, descriptions, cost lines, the note, the level texts, the chosen and the
// other segments, the switches and the enabled reset button. Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the
// High-contrast theme must reach 7:1 and 4.5:1. The colour-state of greyed-out (disabled) controls is exempt, as in WCAG.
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

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`graphics tab contrast: ${theme} ${mode}`, async ({ app }) => {
      const { page } = app;
      await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}&settings=graphics`);
      await expect(page.getByTestId("settings-dialog")).toBeVisible();
      // The individual options are in a section that is closed at a level; the closed toggle is measured first, then the section is opened.
      await expect(page.getByTestId("graphics-individual-toggle")).toHaveAttribute("aria-expanded", "false");
      const closedToggle = await page.getByTestId("graphics-individual-toggle").evaluate((el) => ({ text: getComputedStyle(el).color, glyph: getComputedStyle(el.firstElementChild as Element).color }));
      await page.getByTestId("graphics-individual-toggle").click();
      // A custom choice enables the reset button, so its text can be measured too.
      await page.getByTestId("graphics-toneMapping").click();
      await expect(page.getByTestId("graphics-reset")).toBeEnabled();

      const pairs = await page.evaluate((closed: { text: string; glyph: string }): Pair[] => {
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
        const add = (name: string, kind: "text" | "ui", fg: Rgba, bg: Rgba) => {
          const painted = over(fg, bg);
          out.push({ name, kind, ratio: ratio(painted, bg), foreground: hex(painted), background: hex(bg) });
        };
        const byId = (id: string): Element => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          if (!el) throw new Error(`contrast target missing: ${id}`);
          return el;
        };
        const text = (name: string, el: Element) => add(name, "text", parse(getComputedStyle(el).color), backgroundOf(el));

        text("note", byId("graphics-note"));
        // The toggle of the section: its text (open now) and the chevron in front of it (a meaningful UI part).
        text("individual options toggle", byId("graphics-individual-toggle"));
        add("individual options chevron", "ui", parse(getComputedStyle(byId("graphics-individual-toggle").firstElementChild as Element).color), backgroundOf(byId("graphics-individual-toggle")));
        add("individual options toggle (closed)", "text", parse(closed.text), backgroundOf(byId("graphics-individual-toggle")));
        add("individual options chevron (closed)", "ui", parse(closed.glyph), backgroundOf(byId("graphics-individual-toggle")));
        text("level help", byId("graphics-quality-help"));
        for (const row of ["quality", "toneMapping", "environment", "groundShadow", "shadowMapSize", "resolutionScale", "restSamples", "ambientOcclusion", "reflections"]) {
          const el = byId(`setting-graphics-${row}`);
          text(`name of the ${row} row`, el.firstElementChild as Element);
          for (const [i, p] of Array.from(el.querySelectorAll("p")).entries()) if (getComputedStyle(p).visibility !== "hidden") text(`text ${i + 1} of the ${row} row`, p);
        }
        const accuracy = byId("setting-display-accuracy");
        text("name of the accuracy row", accuracy.firstElementChild as Element);
        for (const [i, p] of Array.from(accuracy.querySelectorAll("p")).entries()) text(`text ${i + 1} of the accuracy row`, p);

        // Segments: the custom (chosen) one and a plain one, in the level bar and in the accuracy bar.
        text("chosen level segment", byId("graphics-quality-custom"));
        text("other level segment", byId("graphics-quality-high"));
        text("chosen accuracy segment", byId("display-accuracy-normal"));
        text("other accuracy segment", byId("display-accuracy-fine"));
        text("chosen resolution segment", byId("graphics-resolutionScale-1"));
        text("other resolution segment", byId("graphics-resolutionScale-2"));
        text("chosen rest-image segment", byId("graphics-restSamples-0"));
        text("other rest-image segment", byId("graphics-restSamples-64"));
        text("enabled reset button", byId("graphics-reset"));

        // The switches: the visible label, and the track against the dialog (its on and off colours are the red and green of the
        // switch tokens, so the state also shows in the symbol on the thumb).
        const toggle = byId("graphics-environment");
        text("switch label", toggle.nextElementSibling as Element);
        add("switch track (on) against the dialog", "ui", parse(getComputedStyle(toggle).backgroundColor), backgroundOf(toggle.parentElement as Element));
        const off = byId("graphics-toneMapping");
        add("switch track (off) against the dialog", "ui", parse(getComputedStyle(off).backgroundColor), backgroundOf(off.parentElement as Element));
        for (const id of ["graphics-ambientOcclusion", "graphics-reflections"]) {
          const sw = byId(id);
          text(`switch label of ${id}`, sw.nextElementSibling as Element);
          add(`switch track of ${id} against the dialog`, "ui", parse(getComputedStyle(sw).backgroundColor), backgroundOf(sw.parentElement as Element));
        }
        const rootStyle = getComputedStyle(document.documentElement);
        add("accent line of the chosen segment", "ui", parse(rootStyle.getPropertyValue("--c-primary").trim()), backgroundOf(byId("graphics-quality-custom")));
        return out;
      }, { text: closedToggle.text, glyph: closedToggle.glyph });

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
