// The column under the axis navigator of an open sketch (palette, "what is still missing", the note "partly determined already"): one scroll area from the top of
// the column down to the bottom margin of the view (above the navigation bar where that reaches under it), the note last so that its appearing moves nothing, and no
// inner scroll areas or fixed height caps that would cut the lists. The real sizes are measured in the E2E test of sketch-constraints-diagnosis.spec.ts; this one holds the structure.
// The column is SketchColumn.tsx (also drawn inside a panel when the palette is docked or floating); SketchMode.tsx places it at its home place.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../app/src/screens/sketch");
const read = (name: string) => readFileSync(join(dir, name), "utf8");

describe("the column under the axis navigator", () => {
  const mode = read("SketchMode.tsx");
  const column = read("SketchColumn.tsx");
  it("is one scroll area (overlay bar, no gutter) with the palette, the list of what is missing and the note, in this order", () => {
    expect(column).toContain('import { ScrollArea } from "../../ui/ScrollArea.tsx"');
    // The list and the note are one block (`below`) that the scroll area puts after the palette, in both placements.
    const missing = column.indexOf("<SketchMissing");
    const partly = column.indexOf("<SketchPartlyFixed");
    expect(partly).toBeGreaterThan(missing);
    const area = column.indexOf("<ScrollArea");
    const palette = column.indexOf("<SketchPalette");
    expect(palette).toBeGreaterThan(area);
    const afterPalette = column.slice(palette, column.indexOf("</ScrollArea>"));
    expect(afterPalette.match(/\bbelow\b/g)?.length).toBe(2);
    expect(mode).toMatch(/<SketchColumn[\s\S]*placement=\{\{ kind: "home", bottom: columnBottom, belowBadge: badgeHere, top: sheet\?\.top \}\}/);
  });
  it("starts at the top of the palette column and ends where the view's bottom margin or the navigation bar says, never at a fixed bottom", () => {
    // The column starts at COLUMN_TOP_PX; only in the view that carries the context badge it moves below a taller (wrapped) badge.
    expect(column).toMatch(/top: placement\.belowBadge \? `max\(\$\{COLUMN_TOP_PX\}px, var\(--badge-clear, 0px\)\)` : \(placement\.top \?\? COLUMN_TOP_PX\)/);
    expect(column).toMatch(/bottom: placement\.bottom/);
    expect(mode).toMatch(/bottom: columnBottom/);
    expect(mode).toContain("[data-testid='navbar']");
    // The old column was pinned by bottom-3 and let its children overflow it.
    expect(column).not.toMatch(/absolute top-\[152px\] right-3 bottom-3/);
  });
  it("brings the list into sight when the user opens it", () => {
    expect(column).toMatch(/if \(!missingOpen\) return;\s*showList\(host\.document\);/);
  });
  it("has no inner scroll areas or height caps in the list and the note (the column scrolls as a whole, nothing is cut)", () => {
    for (const name of ["SketchMissing.tsx", "SketchPartlyFixed.tsx"]) {
      const source = read(name);
      expect(source, `${name} has a height cap`).not.toMatch(/max-h-\[/);
      expect(source, `${name} scrolls inside`).not.toMatch(/overflow-(auto|y-auto)/);
    }
    expect(read("SketchMissing.tsx")).toContain("shrink-0 overflow-hidden");
  });
  it("lets the chip's hint stand outside the scroll area (a fixed tooltip), so the column does not clip it", () => {
    expect(read("SketchMissing.tsx")).toMatch(/<Tip\s+align="end"\s+fixed/);
  });
});
