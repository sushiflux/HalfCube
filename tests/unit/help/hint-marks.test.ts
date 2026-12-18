// Every hint of the live helper points at a control that carries its mark (data-hint="..."). A mark that is renamed or dropped in the page would leave the hint
// without a control: the helper would skip it silently, so this test keeps the two lists together.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HINT_ORDER, type HintId } from "../../../app/src/help/live-helper-model.ts";

const roots = ["app/src/screens", "app/src/viewport"];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) ? [readFileSync(path, "utf8")] : [];
  });
}

describe("the marks of the hints in the page", () => {
  const lines = roots.flatMap((root) => sources(root)).flatMap((text) => text.split("\n"));
  const ids = [...new Set(Object.values(HINT_ORDER).flat())] as HintId[];

  it.each(ids)("the control of the hint %s carries its mark", (id) => {
    // data-hint="id" itself, or a line that sets a hint prop / property to the id (Toolbar.tsx hands it on, also from a condition).
    const marked = lines.some((line) => /\bhint\b/i.test(line) && line.includes(`"${id}"`));
    expect(marked).toBe(true);
  });
});
