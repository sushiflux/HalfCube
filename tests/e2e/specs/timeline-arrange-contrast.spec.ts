// Contrast of everything the playback bar, moving and grouping add to the timeline, in two themes (Präzision and the High-contrast one), light and dark: the
// real, rendered colours (getComputedStyle, composited over the real backgrounds) of the transport buttons (muted, running, off), the tempo text, the group strip
// (name, count, frame, the red frame and dot of a failed step), the insert mark in the accent colour and in the red of a refusal, the bubble with the sentence, the ghost,
// the picked steps and the entries of the group menu. Targets: 4.5:1 for text and 3:1 for meaningful UI parts; the High-contrast theme must reach 7:1 and 4.5:1.
import type { Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { GROUPS_ON, lostFaceDocument, openWithDocument, timelineDocument } from "../support/timeline-document.ts";

const THEMES = ["praezision", "kontrast"] as const;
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


const run = (page: Page, id: string, params: object) =>
  page.evaluate(([c, p]) => (window as unknown as { __halfcube: { model: { commands: { run(id: string, p: object): Promise<{ ok: boolean }> } } } }).__halfcube.model.commands.run(c, p), [id, params] as const);

for (const theme of THEMES) {
  for (const mode of MODES) {
    test(`timeline arranging contrast: ${theme} ${mode}`, async ({ app }) => {
      test.setTimeout(180_000);
      const query = `?screen=main&lang=en&theme=${theme}&mode=${mode}`;
      const page = await openWithDocument(app, timelineDocument(), query, undefined, GROUPS_ON);
      const track = tid("timeline-track");
      expect((await run(page, "timeline.group", { steps: ["f7", "f8"], name: "Blech" })).ok).toBe(true);
      const group = (await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { stepGroups: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().stepGroups[0]!.id));
      await page.locator(tid(`timeline-group-expand-${group}`)).click();
      await page.mouse.move(2, 2);

      const pairs: Pair[] = [];
      // The playback bar: the buttons (muted on the bar), the one that is off (it is meant to look off: no target), the tempo text.
      for (const id of ["timeline-play-first", "timeline-play-back", "timeline-play-toggle"]) pairs.push(...(await measure(page, [{ name: `transport: ${id} icon`, kind: "ui", fg: tid(id), prop: "color", bg: tid(id) }])));
      pairs.push(...(await measure(page, [{ name: "transport: tempo text", kind: "text", fg: tid("timeline-play-speed"), prop: "color", bg: tid("timeline-play-speed") }])));
      // The group strip: the name and the count on the strip, the plus or minus, the frame of the open strip.
      const head = tid(`timeline-group-${group}`);
      pairs.push(
        ...(await measure(page, [
          { name: "group: name", kind: "text", fg: `${head} > span:nth-child(2)`, prop: "color", bg: head },
          { name: "group: count", kind: "text", fg: tid(`timeline-group-count-${group}`), prop: "color", bg: tid(`timeline-group-count-${group}`) },
          { name: "group: icon", kind: "ui", fg: `${head} > span:first-child`, prop: "color", bg: head },
          { name: "group: expander", kind: "ui", fg: tid(`timeline-group-expand-${group}`), prop: "color", bg: tid(`timeline-group-expand-${group}`) },
          { name: "group: frame of an open strip", kind: "ui", fg: tid(`timeline-group-strip-${group}`), prop: "borderTopColor", bg: track },
          { name: "group: a step inside the strip", kind: "ui", fg: tid("timeline-step-f7"), prop: "color", bg: tid("timeline-step-f7") },
        ])),
      );

      // Steps chosen for grouping (Shift + click): the accent frame on the step.
      await page.locator(tid("timeline-step-f1")).click();
      await page.locator(tid("timeline-step-f2")).click({ modifiers: ["Shift"] });
      await expect(page.locator(tid("timeline-step-f2"))).toHaveAttribute("data-picked", "true");
      pairs.push(...(await measure(page, [{ name: "picked step: outline", kind: "ui", fg: tid("timeline-step-f2"), prop: "borderTopColor", bg: track }])));

      // The drag: insert mark (accent), ghost, and a refused place (red mark and the bubble with the sentence).
      // The group "Blech" (an independent chain) dragged to the front is allowed; Extrusion3 in front of its sketch is refused.
      const from = await page.locator(head).boundingBox();
      const to = await page.locator(tid("timeline-step-f1")).boundingBox();
      if (!from || !to) throw new Error("no box");
      const y = from.y + from.height / 2;
      await page.mouse.move(from.x + from.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(to.x - 1, y, { steps: 12 });
      await expect(page.locator(tid("timeline-insert-mark"))).toBeVisible();
      await expect(page.locator(tid("timeline-insert-mark"))).not.toHaveAttribute("data-refused", /.*/);
      pairs.push(
        ...(await measure(page, [
          { name: "drag: insert mark", kind: "ui", fg: tid("timeline-insert-mark"), prop: "backgroundColor", bg: track },
          { name: "drag: ghost text", kind: "text", fg: tid("timeline-drag-ghost"), prop: "color", bg: tid("timeline-drag-ghost") },
          { name: "drag: ghost frame", kind: "ui", fg: tid("timeline-drag-ghost"), prop: "borderTopColor", bg: "token:--c-bg" },
        ])),
      );
      // Skizze2 in front of Skizze1 is allowed; in front of its own Extrusion... go to the gap before Extrusion3's sketch chain: f6 before f5 is refused.
      await page.keyboard.press("Escape");
      await page.mouse.up();
      const f6 = await page.locator(tid("timeline-step-f6")).boundingBox();
      const f5 = await page.locator(tid("timeline-step-f5")).boundingBox();
      if (!f6 || !f5) throw new Error("no box");
      await page.mouse.move(f6.x + f6.width / 2, y);
      await page.mouse.down();
      await page.mouse.move(f5.x - 1, y, { steps: 12 });
      await expect(page.locator(tid("timeline-move-refusal"))).toBeVisible();
      await expect(page.locator(tid("timeline-insert-mark"))).toHaveAttribute("data-refused", "true");
      pairs.push(
        ...(await measure(page, [
          { name: "refusal: red insert mark", kind: "ui", fg: tid("timeline-insert-mark"), prop: "backgroundColor", bg: track },
          { name: "refusal: sentence", kind: "text", fg: tid("timeline-move-refusal"), prop: "color", bg: tid("timeline-move-refusal") },
          { name: "refusal: frame", kind: "ui", fg: tid("timeline-move-refusal"), prop: "borderTopColor", bg: "token:--c-bg" },
        ])),
      );
      await page.keyboard.press("Escape");
      await page.mouse.up();

      // The menu of the group.
      await page.locator(head).click({ button: "right" });
      await expect(page.locator(tid("group-menu"))).toBeVisible();
      const menu = tid("group-menu");
      pairs.push(...(await measure(page, [{ name: "group menu: frame", kind: "ui", fg: menu, prop: "borderTopColor", bg: menu }])));
      for (const entry of ["group-menu-rename", "group-menu-toggle", "group-menu-ungroup"]) {
        const e = tid(entry);
        pairs.push(
          ...(await measure(page, [
            { name: `${entry}: text`, kind: "text", fg: `${e} > span:nth-child(2)`, prop: "color", bg: menu },
            { name: `${entry}: icon`, kind: "ui", fg: `${e} > span:first-child`, prop: "color", bg: menu },
            { name: `${entry}: text on hover`, kind: "text", fg: `${e} > span:nth-child(2)`, prop: "color", bg: "token:--c-primary-soft" },
          ])),
        );
      }
      await page.keyboard.press("Escape");
      await expect(page.locator(menu)).toHaveCount(0);

      // A second document: a failed step on a folded group (red frame and dot).
      await openWithDocument(app, lostFaceDocument(), query, 1, GROUPS_ON);
      await expect(page.locator(tid("timeline-step-f3"))).toHaveAttribute("data-state", "error", { timeout: 30_000 });
      expect((await run(page, "timeline.group", { steps: ["f2", "f3"], name: "Kasten" })).ok).toBe(true);
      const failed = (await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): { stepGroups: { id: string }[] } } } } }).__halfcube.model.document.getSnapshot().stepGroups[0]!.id));
      const strip = tid(`timeline-group-strip-${failed}`);
      await expect(page.locator(strip)).toHaveAttribute("data-state", "error");
      await page.mouse.move(2, 2);
      pairs.push(
        ...(await measure(page, [
          { name: "failed group: red frame", kind: "ui", fg: strip, prop: "borderTopColor", bg: track },
          { name: "failed group: red dot", kind: "ui", fg: `${strip} span.rounded-full.bg-error`, prop: "backgroundColor", bg: tid(`timeline-group-${failed}`) },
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
