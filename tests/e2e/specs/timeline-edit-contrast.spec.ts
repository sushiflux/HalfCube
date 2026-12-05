// Contrast of everything timeline editing adds, in every theme, light and dark: the real, rendered colours (getComputedStyle, composited over the
// real backgrounds) of a step that is switched off or behind the rollback marker (outline, icon, sign) in the timeline and in the tree, the
// marker and its ghost while dragged, the entries of the menus (also the destructive one and the repair entry of a step whose face is lost), the
// name field with its message, the lines of the delete question, and the note of an analysis whose body is not built. Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the High-contrast theme must reach 7:1 and 4.5:1. Thin hairlines that
// only separate are decoration like every divider of the program and are not measured.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { lostFaceDocument, openWithDocument, timelineDocument } from "../support/timeline-document.ts";

const THEMES = ["praezision", "skizze", "graphit", "blaupause", "kontrast", "farbsicher", "daemmerung"] as const;
const MODES = ["light", "dark"] as const;

type Prop = "color" | "borderTopColor" | "borderLeftColor" | "backgroundColor";

/** One thing to measure: the colour `prop` of the element `fg` against the background of `bg` (a selector, or "token:--c-name"). */
interface Probe {
  name: string;
  kind: "text" | "ui";
  fg: string;
  prop: Prop;
  bg: string;
}

interface Pair {
  name: string;
  kind: "text" | "ui";
  ratio: number;
  foreground: string;
  background: string;
}

const tid = (id: string): string => `[data-testid="${id}"]`;

function measure(page: Page, probes: readonly Probe[]): Promise<Pair[]> {
  return page.evaluate((list): Pair[] => {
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
    const root = getComputedStyle(document.documentElement);
    const find = (selector: string): Element => {
      const el = document.querySelector(selector);
      if (!el) throw new Error(`contrast target missing: ${selector}`);
      return el;
    };
    return list.map((p) => {
      const bg = p.bg.startsWith("token:") ? parse(root.getPropertyValue(p.bg.slice(6)).trim()) : backgroundOf(find(p.bg));
      const fg = over(parse(getComputedStyle(find(p.fg))[p.prop]), bg);
      return { name: p.name, kind: p.kind, ratio: ratio(fg, bg), foreground: hex(fg), background: hex(bg) };
    });
  }, probes);
}

async function dragMarkerGhost(page: Page): Promise<void> {
  const marker = await page.locator(tid("timeline-marker")).boundingBox();
  const target = await page.locator(tid("timeline-step-f5")).boundingBox();
  if (!marker || !target) throw new Error("the marker or the step has no box");
  const y = marker.y + marker.height / 2;
  await page.mouse.move(marker.x + marker.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2 - 4, y, { steps: 8 });
  await expect(page.locator(tid("timeline-marker-ghost"))).toBeVisible();
}

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`timeline editing contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(180_000);
      const page = await openWithDocument(app, timelineDocument(), `?screen=main&lang=en&theme=${theme}&mode=${mode}`);
      const run = (id: string, params: object) =>
        page.evaluate(([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: object): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(c, p), [id, params] as const);
      // f2, f5 and f6 are switched off (one itself, two because of it); f7 (a sketch) and f8 lie behind the marker.
      expect((await run("timeline.setSuppressed", { steps: ["f2"], suppressed: true })).ok).toBe(true);
      expect((await run("timeline.rollTo", { before: "f7" })).ok).toBe(true);
      await expect(page.locator(tid("timeline-step-f8"))).toHaveAttribute("data-look", "rolledBack");
      await expect(page.locator(tid("tree-row-sketch:f5"))).toHaveAttribute("data-look", "suppressed");
      await page.mouse.move(2, 2);

      const probes: Probe[] = [];
      const track = tid("timeline-track");
      // The timeline: icon and outline of a step that is switched off (a plain button and a sketch in its frame), one behind the marker, the signs.
      for (const [id, framed, what] of [
        ["f2", false, "suppressed step"],
        ["f5", true, "suppressed sketch"],
        ["f7", true, "sketch behind the marker"],
        ["f8", false, "step behind the marker"],
      ] as const) {
        const button = tid(`timeline-step-${id}`);
        probes.push({ name: `timeline, ${what}: icon`, kind: "ui", fg: button, prop: "color", bg: button });
        // A sketch has its outline on the group around the button, a plain step on the button itself.
        probes.push({ name: `timeline, ${what}: dashed outline`, kind: "ui", fg: framed ? `[role="group"]:has(${button})` : button, prop: "borderTopColor", bg: track });
      }
      for (const id of ["f2", "f5"]) probes.push({ name: `timeline, sign of ${id}`, kind: "ui", fg: `${tid(`timeline-step-${id}`)} [data-mark]`, prop: "color", bg: `${tid(`timeline-step-${id}`)} [data-mark]` });
      probes.push({ name: "timeline, the marker", kind: "ui", fg: tid("timeline-marker"), prop: "backgroundColor", bg: track });
      probes.push({ name: "timeline, position text (muted)", kind: "text", fg: tid("timeline-position"), prop: "color", bg: tid("timeline-position") });

      // The tree: the label and the sign of a step that is switched off, on the row, the hovered row and the selected row.
      const rowF5 = tid("tree-row-sketch:f5");
      probes.push({ name: "tree, label of a suppressed sketch (muted) on its row", kind: "text", fg: `${rowF5} span.min-w-0`, prop: "color", bg: rowF5 });
      probes.push({ name: "tree, label (muted) on the hovered row", kind: "text", fg: `${rowF5} span.min-w-0`, prop: "color", bg: "token:--c-surface-2" });
      probes.push({ name: "tree, label (muted) on the selected row", kind: "text", fg: `${rowF5} span.min-w-0`, prop: "color", bg: "token:--c-surface" });
      probes.push({ name: "tree, sign of a suppressed sketch on its row", kind: "ui", fg: `${rowF5} ${tid("step-look-mark")}`, prop: "color", bg: rowF5 });
      probes.push({ name: "tree, sign on the hovered row", kind: "ui", fg: `${rowF5} ${tid("step-look-mark")}`, prop: "color", bg: "token:--c-surface-2" });
      probes.push({ name: "tree, sign on the selected row", kind: "ui", fg: `${rowF5} ${tid("step-look-mark")}`, prop: "color", bg: "token:--c-surface" });
      const pairs: Pair[] = [...(await measure(page, probes))];

      // The ghost of the marker while it is dragged (Esc takes the drag back).
      await dragMarkerGhost(page);
      pairs.push(...(await measure(page, [{ name: "timeline, ghost of the marker while dragged", kind: "ui", fg: tid("timeline-marker-ghost"), prop: "borderLeftColor", bg: track }])));
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(page.locator(tid("timeline-marker-ghost"))).toHaveCount(0);
      await page.mouse.move(2, 2);

      // The menu of a sketch in the tree: the entries, the one that deletes, the frame.
      const menuProbes = (menu: string, label: string, actions: readonly string[] = ["rename", "suppress", "rollBefore", "rollEnd", "delete"]): Probe[] => {
        const out: Probe[] = [{ name: `${label}: frame`, kind: "ui", fg: menu, prop: "borderTopColor", bg: menu }];
        for (const action of actions) {
          const entry = tid(`edit-menu-${action}`);
          out.push({ name: `${label}: ${action} text`, kind: "text", fg: `${entry} > span:last-child`, prop: "color", bg: menu });
          out.push({ name: `${label}: ${action} icon`, kind: "ui", fg: `${entry} > span:first-child`, prop: "color", bg: menu });
          out.push({ name: `${label}: ${action} icon on hover`, kind: "ui", fg: `${entry} > span:first-child`, prop: "color", bg: "token:--c-primary-soft" });
          out.push({ name: `${label}: ${action} text on hover`, kind: "text", fg: `${entry} > span:last-child`, prop: "color", bg: "token:--c-primary-soft" });
        }
        return out;
      };
      await page.locator(tid("tree-row-sketch:f1")).click({ button: "right" });
      await expect(page.locator(tid("sketch-plane-menu"))).toBeVisible();
      pairs.push(...(await measure(page, menuProbes(tid("sketch-plane-menu"), "sketch menu"))));
      await page.keyboard.press("Escape");
      await expect(page.locator(tid("sketch-plane-menu"))).toHaveCount(0);
      await page.locator(tid("timeline-step-f6")).click({ button: "right" });
      await expect(page.locator(tid("step-menu"))).toBeVisible();
      pairs.push(...(await measure(page, menuProbes(tid("step-menu"), "step menu"))));
      await page.keyboard.press("Escape");
      await expect(page.locator(tid("step-menu"))).toHaveCount(0);

      // The name field with its message (a name that is taken), in the tree.
      await page.locator(tid("tree-row-sketch:f1")).focus();
      await page.keyboard.press("F2");
      const field = page.locator(tid("tree-rename"));
      await expect(field).toBeFocused();
      await field.fill("skizze2");
      await expect(page.locator(tid("tree-rename-message"))).toBeVisible();
      pairs.push(
        ...(await measure(page, [
          { name: "name field: typed text", kind: "text", fg: tid("tree-rename"), prop: "color", bg: tid("tree-rename") },
          { name: "name field: outline of a refused name", kind: "ui", fg: tid("tree-rename"), prop: "borderTopColor", bg: "token:--c-surface" },
          { name: "name field: message", kind: "text", fg: tid("tree-rename-message"), prop: "color", bg: tid("tree-rename-message") },
          { name: "name field: message frame", kind: "ui", fg: tid("tree-rename-message"), prop: "borderTopColor", bg: "token:--c-bg" },
        ])),
      );
      await field.press("Escape");
      await expect(field).toHaveCount(0);

      // The question before a delete: its lines on the dialog.
      await page.locator(tid("timeline-step-f2")).focus();
      await page.keyboard.press("Delete");
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await expect(page.locator(tid("delete-dependents"))).toBeVisible();
      const dialogSel = '[role="alertdialog"]';
      pairs.push(
        ...(await measure(page, [
          { name: "delete question: first line", kind: "text", fg: `${tid("delete-steps-dialog")} p:first-child`, prop: "color", bg: dialogSel },
          { name: "delete question: list of steps", kind: "text", fg: `${tid("delete-dependents")} li`, prop: "color", bg: dialogSel },
          { name: "delete question: the undo line (muted)", kind: "text", fg: `${tid("delete-steps-dialog")} p.text-muted`, prop: "color", bg: dialogSel },
        ])),
      );
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      // A second document in the same window: a step whose face is lost has the repair entry first in its menu, and an analysis whose body
      // is not built (its step switched off) has a note in its reserved area.
      const query = `?screen=main&lang=en&theme=${theme}&mode=${mode}`;
      await openWithDocument(app, lostFaceDocument(), query, 1);
      await expect(page.locator(tid("timeline-step-f3"))).toHaveAttribute("data-state", "error", { timeout: 30_000 });
      await page.locator(tid("timeline-step-f3")).click({ button: "right" });
      await expect(page.locator(tid("step-menu"))).toBeVisible();
      await expect(page.locator(tid("edit-menu-repick"))).toBeVisible();
      pairs.push(...(await measure(page, menuProbes(tid("step-menu"), "step menu of a lost face", ["repick", "rename"]))));
      await page.keyboard.press("Escape");
      await expect(page.locator(tid("step-menu"))).toHaveCount(0);
      expect((await run("analysis.add", { kind: "zebra", name: "Zebra 1", target: { kind: "component", component: "root" } })).ok).toBe(true);
      await page.locator("[data-testid^='tree-row-analysis:'][data-kind='zebra']").click();
      await expect(page.locator(tid("analysis-properties"))).toBeVisible();
      expect((await run("timeline.setSuppressed", { steps: ["f2"], suppressed: true })).ok).toBe(true);
      await expect(page.locator(tid("analysis-hint-unbuilt"))).toBeVisible({ timeout: 30_000 });
      await page.mouse.move(2, 2);
      pairs.push(
        ...(await measure(page, [
          { name: "analysis note, body not built: text", kind: "text", fg: `${tid("analysis-hint-unbuilt")} > span:last-child`, prop: "color", bg: tid("analysis-hint") },
          { name: "analysis note, body not built: icon", kind: "ui", fg: `${tid("analysis-hint-unbuilt")} > span:first-child`, prop: "color", bg: tid("analysis-hint") },
        ])),
      );

      const high = theme === "kontrast";
      const failures: string[] = [];
      for (const p of pairs) {
        const need = p.kind === "text" ? (high ? 7 : 4.5) : high ? 4.5 : 3;
        if (p.ratio < need) failures.push(`${p.name}: ${p.ratio.toFixed(2)} (${p.foreground} on ${p.background}), needs ${need}`);
      }
      test.info().annotations.push({ type: "pairs", description: String(pairs.length) });
      test.info().annotations.push({ type: "lowest", description: pairs.length ? `${Math.min(...pairs.map((p) => p.ratio)).toFixed(2)}` : "none" });
      expect(failures).toEqual([]);
      expect(app.errors).toEqual([]);
    });
  }
}
