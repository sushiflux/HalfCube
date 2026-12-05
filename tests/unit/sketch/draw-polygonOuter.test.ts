// The polygon tool for sides that touch a circle ("outer"): the pointer sets the circle that touches the sides and the direction of the middle
// of a side. The helper circles differ from the inner polygon's: the circle the sides touch, and the larger one through the corners.
import { describe, expect, it } from "vitest";
import type { PolygonCircleTool } from "../../../app/src/screens/sketch/polygon-tools.ts";
import { harness, onPoint } from "./arc-harness.ts";

const setup = (seed?: Parameters<typeof harness>[1]) => harness<PolygonCircleTool>("polygonOuter", seed);

describe("polygonOuter", () => {
  it("makes the polygon whose sides touch the circle of the pointer's radius, and never ties a corner to the pointer", async () => {
    const h = setup({ points: [["p1", 10, 0]] });
    await h.click(0, 0);
    await h.click(10, 0, onPoint("p1"));
    const [id, input] = h.shapes()[0]!;
    expect(id).toBe("polygon");
    expect(input).toEqual({ mode: "outer", sides: 6, center: { x: 0, y: 0 }, diameter: { value: 20, unit: "mm" }, dimension: false, angle: 0 });
    expect(h.actions).toEqual([{ kind: "polygonOuter" }]);
  });

  it("shows both circles and the radius line to the middle of a side", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(0, 10);
    const preview = h.tool.preview()!;
    expect(preview.lines).toHaveLength(7);
    expect(preview.lines![6]).toMatchObject({ a: [0, 0], construction: true });
    const tip = preview.lines![6]!.b;
    expect(tip[0]).toBeCloseTo(0, 9);
    expect(tip[1]).toBeCloseTo(10, 9);
    expect(preview.circles).toHaveLength(2);
    expect(preview.circles![0]!.r).toBeCloseTo(10 / Math.cos(Math.PI / 6), 9);
    expect(preview.circles![1]!.r).toBeCloseTo(10, 9);
    // The radius line ends on the middle of a side: the polygon's side through that point is square to it.
    const side = preview.lines!.find((l) => Math.abs((l.a[0] + l.b[0]) / 2) < 1e-9 && Math.abs((l.a[1] + l.b[1]) / 2 - 10) < 1e-9);
    expect(side).toBeDefined();
  });

  it("the typed diameter is the diameter of the circle the sides touch", async () => {
    const h = setup();
    await h.click(0, 0);
    h.move(10, 0);
    h.tool.typed.setText("diameter", "40");
    await h.tool.commitTyped();
    expect(h.shapes()[0]![1]).toMatchObject({ mode: "outer", diameter: { value: 40 } });
  });

  it("uses its own prompts", async () => {
    const h = setup();
    expect(h.tool.prompt()).toBe("polygonOuterCentre");
    await h.click(0, 0);
    expect(h.tool.prompt()).toBe("polygonOuterSize");
  });

  it("is told apart from the inner tool: a different symbol and its place in the menu", async () => {
    const outer = (await import("../../../app/src/screens/sketch/draw/polygonOuter.ts")).default;
    const inner = (await import("../../../app/src/screens/sketch/draw/polygonInner.ts")).default;
    const edge = (await import("../../../app/src/screens/sketch/draw/polygonEdge.ts")).default;
    expect([outer, inner, edge].map((m) => [m.id, m.glyph, m.order, m.toolbar.family])).toEqual([
      ["polygonOuter", "toolPolygonOuter", 50, "polygon"],
      ["polygonInner", "toolPolygonInner", 51, "polygon"],
      ["polygonEdge", "toolPolygonEdge", 52, "polygon"],
    ]);
  });
});
