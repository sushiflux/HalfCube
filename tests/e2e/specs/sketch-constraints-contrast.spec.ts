// contrast of the constraint symbols in every theme, light and dark, with the colours that are really painted (getComputedStyle,
// composited over the real backgrounds): the accent part of the glyph on the ground of the symbol (3:1, a meaningful part of the interface) in the states
// ok, partial (notice colour), conflict (error colour), selected and hover; the rim of every state on the view behind it (3:1: the plain rim, the dashed
// notice rim, the heavy error rim and its corner mark, the selection ring, the dark rim of hover); the accent on the toolbar buttons (idle, tool on) and
// the texts of the new surfaces (the hint line, the box "partly determined" under the palette, the menu entries), 4.5:1 (7:1 in the high-contrast theme).
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { document as sampleDocument, rectangle } from "../../fixtures/engine/cases.ts";
import { readContrast, type ContrastResult, type ContrastTarget } from "../support/contrast.ts";
import { settleMotion } from "../support/layout.ts";
import { command, openSketch } from "../support/sketch-drive.ts";
import { chooseConstraint, pickPoint, symbolList } from "../support/sketch-constraints.ts";
import { hoverAt, readSketch } from "../support/sketch-modify.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

interface Measured {
  name: string;
  ratio: number;
  need: number;
}

/**
 * What a symbol paints, as ratios: the accent nodes of its glyph (the nodes whose stroke or fill is the constraint accent of this very button) on the button's
 * own ground, its rim (border) and its ring or dark inner rim (box-shadow) on the view behind it, and the corner mark of a conflict.
 */
async function measureSymbol(page: Page, testId: string, label: string, parts: { accent?: boolean; rim?: boolean; ring?: boolean; corner?: boolean }): Promise<Measured[]> {
  return page.evaluate(
    ([id, what, wanted]) => {
      const button = document.querySelector<HTMLElement>(`[data-testid='${id}']`);
      if (!button) throw new Error(`no symbol ${id}`);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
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
      const lum = (c: Rgba): number => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
      };
      const ratio = (a: Rgba, b: Rgba): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
      const root = getComputedStyle(document.documentElement);
      const token = (name: string): Rgba => parse(root.getPropertyValue(name).trim());
      // The view behind the symbol (the plain view colour) and the ground of the symbol itself (composited over the view).
      const viewColour = over(token("--c-viewport"), [255, 255, 255, 1]);
      const ground = over(parse(getComputedStyle(button).backgroundColor), viewColour);
      const out: { name: string; ratio: number; need: number }[] = [];
      if (wanted.accent) {
        // The accent of this button (a notice or an error sets the custom property on the button itself).
        const probe = document.createElement("span");
        probe.style.color = "var(--c-constraint-accent)";
        button.appendChild(probe);
        const accent = parse(getComputedStyle(probe).color);
        probe.remove();
        const same = (css: string): boolean => {
          if (css === "none" || css === "") return false;
          const c = parse(css);
          return Math.abs(c[0] - accent[0]) < 1.5 && Math.abs(c[1] - accent[1]) < 1.5 && Math.abs(c[2] - accent[2]) < 1.5;
        };
        const nodes = [...button.querySelectorAll("svg *")].filter((n) => same(getComputedStyle(n).stroke) || same(getComputedStyle(n).fill));
        if (nodes.length === 0) throw new Error(`${what}: no accent part in the glyph`);
        out.push({ name: `${what}: accent of the glyph on the symbol ground`, ratio: ratio(over(accent, ground), ground), need: 3 });
        out.push({ name: `${what}: accent of the glyph on the view`, ratio: ratio(over(accent, viewColour), viewColour), need: 3 });
      }
      const style = getComputedStyle(button);
      if (wanted.rim) out.push({ name: `${what}: rim on the view`, ratio: ratio(over(parse(style.borderTopColor), viewColour), viewColour), need: 3 });
      if (wanted.ring) {
        const m = /(rgba?\([^)]*\)|color\([^)]*\)|oklch\([^)]*\)|lab\([^)]*\)|#[0-9a-f]{3,8})/i.exec(style.boxShadow);
        if (!m) throw new Error(`${what}: no ring (box-shadow ${style.boxShadow})`);
        out.push({ name: `${what}: ring or dark rim (${m[1]}) on the view`, ratio: ratio(over(parse(m[1]!), viewColour), viewColour), need: 3 });
      }
      if (wanted.corner) {
        const corner = button.querySelector<HTMLElement>("[data-testid='constraint-corner']");
        if (!corner) throw new Error(`${what}: no corner mark`);
        out.push({ name: `${what}: corner mark on the view`, ratio: ratio(over(parse(getComputedStyle(corner).borderTopColor), viewColour), viewColour), need: 3 });
      }
      return out;
    },
    [testId, label, parts] as const,
  );
}

/** The accent nodes of a toolbar button's glyph on the button's own ground (as painted: idle, hovered, tool on). */
async function measureToolAccent(page: Page, testId: string, label: string): Promise<Measured> {
  return page.evaluate(
    ([id, what]) => {
      const button = document.querySelector<HTMLElement>(`[data-testid='${id}']`);
      if (!button) throw new Error(`no button ${id}`);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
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
      const lum = (c: Rgba): number => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
      };
      const ratio = (a: Rgba, b: Rgba): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
      let ground: Rgba = [0, 0, 0, 0];
      for (let n: Element | null = button; n; n = n.parentElement) {
        ground = over(ground, parse(getComputedStyle(n).backgroundColor));
        if (ground[3] >= 0.999) break;
      }
      ground = over(ground, [255, 255, 255, 1]);
      const probe = document.createElement("span");
      probe.style.color = "var(--c-constraint-accent)";
      button.appendChild(probe);
      const accent = parse(getComputedStyle(probe).color);
      probe.remove();
      return { name: what, ratio: ratio(over(accent, ground), ground), need: 3 };
    },
    [testId, label] as const,
  );
}

const sketchDocument = (): string => {
  // The rectangle of the engine fixtures with two opposite corners made one point: that contradicts its horizontal and vertical sides.
  const doc = sampleDocument(rectangle(3));
  const feature = doc.timeline[0] as { sketch: { constraints: unknown[] } };
  feature.sketch.constraints.push({ id: "k8", kind: "coincident", refs: ["p3", "p1"] });
  return serializeDocument(doc);
};

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`contrast of the constraint symbols (ok, partial, conflict, selected, hover), their toolbar buttons and the hint boxes: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(180_000);
      const page = await openSketch(app, `lang=en&theme=${theme}&mode=${mode}`);
      const text = theme === "kontrast" ? 7 : 4.5;
      const measured: Measured[] = [];
      const texts: ContrastResult[] = [];
      const measureTexts = async (targets: ContrastTarget[]): Promise<void> => void texts.push(...(await readContrast(page, targets)));

      // A horizontal line (an ok symbol) and an ellipse with three fixed points (the third fix is only partly determined: the notice state).
      await command(page, "sketch.line.add", { start: { x: -250, y: -40 }, end: { x: -150, y: -40 } });
      const line = (await readSketch(page)).lines[0]!;
      await command(page, "sketch.constraint.add", { kind: "horizontal", refs: [line.id] });
      await command(page, "sketch.ellipse.add", { center: { x: -100, y: 30 }, majorEnd: { x: -60, y: 30 }, minorRadius: "15 mm" });
      const e = (await readSketch(page)).ellipses[0]!;
      for (const p of [e.center, e.majorEnd, e.minorEnd]) await command(page, "sketch.constraint.add", { kind: "fix", refs: [p] });
      await expect.poll(async () => (await symbolList(page)).filter((s) => s.state === "partial").length).toBe(1);
      const symbols = await symbolList(page);
      const ok = symbols.find((s) => s.kind === "horizontal" && s.state === "ok")!;
      const partial = symbols.find((s) => s.state === "partial")!;
      expect(ok, "an ok symbol").toBeDefined();

      // 1. The states ok and partial, as they rest.
      measured.push(...(await measureSymbol(page, ok.testId, "ok", { accent: true, rim: true })));
      measured.push(...(await measureSymbol(page, partial.testId, "partial", { accent: true, rim: true })));
      await expect(page.getByTestId("sketch-status-partial")).toBeVisible();
      await measureTexts([{ name: "the box \"partly determined\" under the palette", selector: "[data-testid='sketch-status-partial']", need: text }]);

      // 2. Hover on a symbol: the dark rim.
      await page.getByTestId(partial.testId).hover();
      measured.push(...(await measureSymbol(page, partial.testId, "partial, hovered", { accent: true, rim: true, ring: true })));
      // 3. The pointer on a curve lights its symbols (the same dark rim).
      await page.mouse.move(2, 2);
      await hoverAt(page, -200, -40);
      await expect(page.getByTestId(ok.testId)).toHaveAttribute("data-lit", "true");
      measured.push(...(await measureSymbol(page, ok.testId, "ok, lit by the pointer on its line", { accent: true, rim: true, ring: true })));
      await page.mouse.move(2, 2);
      // 4. Selected: the ring.
      await page.getByTestId(ok.testId).click();
      await expect(page.getByTestId(ok.testId)).toHaveAttribute("aria-pressed", "true");
      await page.mouse.move(2, 2);
      measured.push(...(await measureSymbol(page, ok.testId, "ok, selected", { accent: true, rim: true, ring: true })));
      await page.getByTestId(partial.testId).click();
      await page.mouse.move(2, 2);
      measured.push(...(await measureSymbol(page, partial.testId, "partial, selected", { accent: true, rim: true, ring: true })));
      await page.keyboard.press("Escape");

      // 5. The accent on the toolbar buttons: idle and with the tool on.
      for (const id of ["tangent", "coincident", "fix"]) measured.push(await measureToolAccent(page, `tool-${id}`, `toolbar button ${id}, idle`));
      await chooseConstraint(page, "tangent");
      await expect(page.getByTestId("tool-tangent")).toHaveAttribute("aria-pressed", "true");
      await page.mouse.move(2, 2);
      measured.push(await measureToolAccent(page, "tool-tangent", "toolbar button tangent, tool on"));
      await page.getByTestId("tool-fix").hover();
      measured.push(await measureToolAccent(page, "tool-fix", "toolbar button fix, hovered"));
      await page.getByTestId("toolgroup-constraints-menu").click();
      await expect(page.getByTestId("toolgroup-constraints-list")).toBeVisible();
      measured.push(await measureToolAccent(page, "toolmenu-curvature", "menu entry curvature"));
      await measureTexts([{ name: "menu entry (Curvature)", selector: "[data-testid='toolmenu-curvature']", need: text }]);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("toolgroup-constraints-list")).toHaveCount(0);

      // 6. The hint line after a refused pick (a text at once).
      await chooseConstraint(page, "curvature");
      await pickPoint(page, e.center).catch(() => undefined);
      await measureTexts([{ name: "hint line of the constraint tool", selector: "[data-testid='sketch-prompt']", need: text }]);
      await page.keyboard.press("Escape");

      // 7. The state conflict: a sketch whose two constraints contradict each other (a stored session document; the editor never commits one itself).
      await page.evaluate(([key, doc]) => sessionStorage.setItem(key!, doc!), ["halfcube.session.document.2", sketchDocument()]);
      await page.goto(app.url(`/index.html?screen=main&lang=en&theme=${theme}&mode=${mode}&sketch=f1`));
      await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
      await expect.poll(async () => (await symbolList(page)).filter((s) => s.state === "conflict").length, { timeout: 30_000 }).toBeGreaterThan(0);
      const conflict = (await symbolList(page)).find((s) => s.state === "conflict")!;
      await settleMotion(page);
      measured.push(...(await measureSymbol(page, conflict.testId, "conflict", { accent: true, rim: true, corner: true })));
      await page.getByTestId(conflict.testId).click();
      await page.mouse.move(2, 2);
      measured.push(...(await measureSymbol(page, conflict.testId, "conflict, selected", { accent: true, rim: true, ring: true, corner: true })));

      if (process.env.HALFCUBE_CONTRAST_REPORT) {
        console.log(`CONTRAST ${theme} ${mode}: ${[...measured.map((m) => `${m.ratio.toFixed(2)} ${m.name}`), ...texts.map((m) => `${m.ratio.toFixed(2)} ${m.name}`)].join(" | ")}`);
      }
      const failures = [
        ...measured.filter((m) => m.ratio < m.need).map((m) => `${m.name}: ${m.ratio.toFixed(2)}, needs ${m.need}`),
        ...texts.filter((r) => !r.reportOnly && r.ratio < r.need).map((r) => `${r.name}: ${r.ratio.toFixed(2)} (${r.foreground} on ${r.background}), needs ${r.need}`),
      ];
      test.info().annotations.push({ type: "pairs", description: String(measured.length + texts.length) });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
