// The column of the row names of a function dialog (label-column.ts): its width rule, and a measurement of the names the step kinds give their rows,
// with the shipped Geist font at the size the rows use (12 px, weight 500), in German and in English. The drawn result (nothing runs into its
// control) is measured in the browser by the end-to-end tests; this test keeps the rule and names the widest names.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalogues } from "../../../app/src/i18n/core.ts";
import { labelColumnWidth, MAX_LABEL_WIDTH } from "../../../app/src/ui/feature-dialog/label-column.ts";

const root = join(import.meta.dirname, "../../..");

describe("the width of the column of the row names", () => {
  it("is 78 px unless a name needs more, and never narrower than it was", () => {
    expect(labelColumnWidth([])).toBe(78);
    expect(labelColumnWidth([40, 77.9, 78])).toBe(78);
    expect(labelColumnWidth([92.93])).toBe(94);
    expect(labelColumnWidth([60], 94)).toBe(94);
  });

  it("stops at the room a pair of number fields leaves", () => {
    expect(labelColumnWidth([130])).toBe(MAX_LABEL_WIDTH);
    expect(MAX_LABEL_WIDTH + 8 + 112 + 8 + 112).toBeLessThanOrEqual(372 - 2 * 14);
  });
});

/** Every file below `dir` with the given endings. */
function files(dir: string, ends: readonly string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path, ends) : ends.some((e) => name.endsWith(e)) ? [path] : [];
  });
}

/** The keys that stand as `label: t("...")` in the dialogs of the step kinds (a template key is a dynamic one and left out). */
function labelKeys(): string[] {
  const keys = new Set<string>();
  for (const path of files(join(root, "app/src/steps"), [".ts", ".tsx"])) {
    const text = readFileSync(path, "utf8");
    for (const start of text.matchAll(/\blabel:\s*t\(/g)) {
      let depth = 1;
      let i = start.index + start[0].length;
      const from = i;
      for (; i < text.length && depth > 0; i++) depth += text[i] === "(" ? 1 : text[i] === ")" ? -1 : 0;
      for (const key of text.slice(from, i).matchAll(/"((?:steps|featureDialog)\.[A-Za-z0-9.]+)"/g)) keys.add(key[1]!);
    }
  }
  return [...keys].sort();
}

const lookup = (language: "de" | "en", key: string): string | null => {
  let node: unknown = catalogues[language];
  for (const part of key.split(".")) node = typeof node === "object" && node !== null ? (node as Record<string, unknown>)[part] : undefined;
  return typeof node === "string" ? node : null;
};

describe("the names of the rows of the step kinds", () => {
  it("every name is a word the widest column can hold, and the widest ones are the ones this test knows", async () => {
    // fontkit reads the shipped font; it is a development tool of the repository (the wordmark script uses it too).
    const { openSync } = (await import("fontkit")) as unknown as { openSync: (path: string) => { unitsPerEm: number; getVariation: (axes: Record<string, number>) => { layout: (text: string) => { positions: { xAdvance: number }[] } } } };
    const base = openSync(join(root, "app/src/assets/fonts/Geist-Variable.woff2"));
    const font = base.getVariation({ wght: 500 });
    const width = (text: string) => (font.layout(text).positions.reduce((sum, p) => sum + p.xAdvance, 0) * 12) / base.unitsPerEm;
    // A name breaks at a space, at a soft hyphen and after a hyphen; the widest piece is what the column has to hold.
    const widest = (text: string) => Math.max(...text.split(/[\s­]+|(?<=-)/).filter(Boolean).map(width));

    const keys = labelKeys();
    expect(keys.length, "the scan finds the labels of the dialogs").toBeGreaterThan(80);
    const wide: string[] = [];
    for (const language of ["de", "en"] as const) {
      for (const key of keys) {
        const text = lookup(language, key);
        if (text === null) continue;
        const w = widest(text);
        expect(w, `${language} ${key}: "${text.replaceAll("­", "|")}" is ${w.toFixed(1)} px, wider than the widest column (${MAX_LABEL_WIDTH}); break it with a soft hyphen`).toBeLessThanOrEqual(MAX_LABEL_WIDTH);
        if (w > 78) wide.push(`${language} ${key} ${w.toFixed(1)}`);
      }
    }
    // Measured on 2026-12-05 (labels given as literal keys): Werkzeugkörper 92.9 px, Ursprungspunkt 90.9, Außengewinde 83.7, Innengewinde 78.7; the names built from a
    // table of keys (Ursprungsebene, Ursprungsachse, Gesamtwinkel 80.6 and others) are not found by the scan and measured by the frame when drawn.
    expect(wide.some((w) => w.startsWith("de steps.combine.tools "))).toBe(true);
  });
});
