// The polygon tool for corners on a circle ("inner"): the centre, then the size and the turn from the pointer; the number of sides and the
// diameter can be typed at the shape; six sides unless typed.
import { describe, expect, it } from "vitest";
import type { PolygonCircleTool } from "../../../app/src/screens/sketch/polygon-tools.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1], options?: Parameters<typeof harness>[2]) => harness<PolygonCircleTool>("polygonInner", seed, options);

describe("polygonInner", () => {
  it("makes a hexagon by default: the pointer sets the radius and the direction of the first corner", async () => {
    const h = setup();
    await h.click(5, 5);
    await h.click(5, 15);
    // The size comes from the pointer: it sizes the polygon and is no dimension.
    expect(h.shapes()).toEqual([["polygon", { mode: "inner", sides: 6, center: { x: 5, y: 5 }, diameter: { value: 20, unit: "mm" }, dimension: false, angle: 90 }]]);
    expect(h.actions).toEqual([{ kind: "polygonInner" }]);
    expect(h.done).toHaveBeenCalledTimes(1);
    expect(h.tool.inProgress()).toBe(false);
  });

  it("ties the first corner to an existing point under the pointer", async () => {
    const h = setup({ points: [["p1", 10, 0]] });
    await h.click(0, 0);
    await h.click(10, 0, onPoint("p1"));
    expect(h.shapes()[0]![1]).toMatchObject({ firstCorner: { snap: "p1" }, diameter: { value: 20 } });
  });

  it("a typed number of sides replaces the six, the size stays the pointer's", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    h.tool.typed.setText("sides", "8");
    await h.tool.commitTyped();
    expect(h.shapes()[0]![1]).toMatchObject({ sides: 8, diameter: { value: 20 }, angle: 0 });
  });

  it("a typed diameter is the size, in the direction of the pointer, and the first corner is then free; a formula with unknown names is refused", async () => {
    const h = setup({ points: [["p1", 10, 0]] });
    await h.click(0, 0);
    h.move(10, 0);
    h.tool.typed.setText("diameter", "d1 + 2 mm");
    // Without names in the scope the formula cannot be read: the field is wrong and nothing is made.
    expect(h.tool.typed.hasError()).toBe(true);
    await h.tool.commitTyped();
    expect(h.shapes()).toEqual([]);
    h.tool.typed.setText("diameter", "30");
    await h.tool.commitTyped();
    const input = h.shapes()[0]![1];
    expect(input).toMatchObject({ diameter: { value: 30, unit: "mm" }, dimension: true, sides: 6, angle: 0 });
    expect("firstCorner" in input).toBe(false);
  });

  it("refuses a number of sides that is no polygon: the field is wrong and Enter makes nothing", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    for (const text of ["2", "101", "5.5", "abc"]) {
      h.tool.typed.setText("sides", text);
      expect([text, h.tool.typed.hasError()]).toEqual([text, true]);
      await h.tool.commitTyped();
    }
    expect(h.shapes()).toEqual([]);
    h.tool.typed.setText("sides", "3");
    expect(h.tool.typed.hasError()).toBe(false);
    await h.tool.commitTyped();
    expect(h.shapes()[0]![1]).toMatchObject({ sides: 3 });
  });

  it("shows the corners on the circle and the radius line to a corner, with both fields", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    const preview = h.tool.preview()!;
    // Six sides and the radius line (dashed) to the first corner.
    expect(preview.lines).toHaveLength(7);
    expect(preview.lines![6]).toEqual({ a: [0, 0], b: [10, 0], construction: true });
    expect(preview.circles).toEqual([{ c: [0, 0], r: 10, construction: true }]);
    expect(h.tool.liveFields().map((f) => [f.id, f.value])).toEqual([["sides", 6], ["diameter", 20]]);
    // The first typed character goes to the number of sides.
    expect(h.tool.typed.selected).toBe("sides");
  });

  it("makes nothing from a click on the centre, and takes the click back", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(0, 0);
    expect(h.shapes()).toEqual([]);
    expect(h.tool.inProgress()).toBe(true);
    expect(h.tool.preview()).not.toBeNull();
  });

  it("walks through its prompts and does not finish when the editor refuses", async () => {
    const h = setup(undefined, { refuse: true });
    expect(h.tool.prompt()).toBe("polygonInnerCentre");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("polygonInnerSize");
    await h.click(10, 0);
    expect(h.done).not.toHaveBeenCalled();
    expect(h.tool.inProgress()).toBe(false);
  });
});
