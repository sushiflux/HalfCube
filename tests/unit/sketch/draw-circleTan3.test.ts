// The three tangent circle tool (screens/sketch/draw/circleTan3.ts): three clicks, each on a line, circle or arc of the sketch; a click on nothing,
// on a point or on a curve already picked picks nothing; the circle that touches the three at the places nearest to the clicks is shown while the
// pointer is over the third and made with its click.
import { describe, expect, it } from "vitest";
import circleTan3, { type CircleTan3Tool } from "../../../app/src/screens/sketch/draw/circleTan3.ts";
import { at, onCurve, rig, shapesAdded, toolOf, TRIANGLE } from "./draw-lines-helpers.ts";

function setup() {
  const r = rig({ ...TRIANGLE, circles: [["c1", "p3", 10]] });
  return { ...r, tool: toolOf<CircleTan3Tool>(circleTan3, r) };
}

// Places on the three sides of the triangle near where the incircle touches them.
const ON_L1 = onCurve("line", "l1", 40, 0);
const ON_L2 = onCurve("line", "l2", 60, 34);
const ON_L3 = onCurve("line", "l3", 11.5, 30.7);

describe("the module", () => {
  it("is a drawing tool of the circle family, last of the circles", () => {
    expect(circleTan3).toMatchObject({ id: "circleTan3", glyph: "toolCircle3T", draws: true, order: 34, repeatable: true, toolbar: { group: "create", family: "circle" } });
  });
});

describe("picking the curves", () => {
  it("takes a line, a circle or an arc, and nothing else", async () => {
    const { tool } = setup();
    await tool.down(at(50, 50));
    await tool.down(at(0, 0, { kind: "point", id: "p1" }));
    await tool.down(at(0, 0, { kind: "origin" }));
    await tool.down(at(0, 0, { kind: "axis", axis: "u" }));
    await tool.down(at(5, 5, { kind: "dimension", id: "d1" }));
    expect(tool.inProgress()).toBe(false);
    await tool.down(ON_L1);
    expect(tool.inProgress()).toBe(true);
    expect(tool.prompt()).toBe("circleTan3Second");
  });

  it("ignores a projected edge and a curve that is not in the sketch", async () => {
    const { tool } = setup();
    await tool.down(onCurve("line", "@edge:f1", 5, 5));
    await tool.down(onCurve("line", "l99", 5, 5));
    expect(tool.inProgress()).toBe(false);
  });

  it("takes each curve once: a second click on the same curve picks nothing", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    await tool.down(onCurve("line", "l1", 80, 0));
    expect(tool.prompt()).toBe("circleTan3Second");
    await tool.down(ON_L2);
    expect(tool.prompt()).toBe("circleTan3Third");
  });

  it("a press-drag-release picks nothing on its own: the release sets no point", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    await tool.up(at(80, 30));
    expect(tool.prompt()).toBe("circleTan3Second");
  });

  it("picks the curve at the snap point the pointer is on, with that place as the clicked one", async () => {
    const { tool, editor } = setup();
    const snapped = (id: string, u: number, v: number) => ({ ...onCurve("line", id, u + 0.2, v), fraction: { curve: id, kind: "line" as const, marks: [{ u, v }], active: { u, v } } });
    await tool.down(snapped("l1", 50, 0));
    await tool.down(ON_L2);
    await tool.down(ON_L3);
    expect((shapesAdded(editor)[0]![1] as { near: unknown[] }).near[0]).toEqual({ x: 50, y: 0 });
  });

  it("highlights the curves picked, not the one under the pointer (the view lights that itself)", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    tool.hover(ON_L2);
    expect(tool.highlight()).toEqual(["l1"]);
    await tool.down(ON_L2);
    tool.hover(at(90, 90));
    expect(tool.highlight()).toEqual(["l1", "l2"]);
  });
});

describe("the circle", () => {
  it("is shown while the pointer is over the third curve: the circle nearest to the clicks, here the incircle, with a tangent mark at each touch", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L2);
    expect(tool.preview()).toBeNull();
    tool.hover(ON_L3);
    const preview = tool.preview()!;
    expect(preview.circles).toHaveLength(1);
    expect(preview.circles![0]!.c[0]).toBeCloseTo(39.5693, 3);
    expect(preview.circles![0]!.c[1]).toBeCloseTo(27.4215, 3);
    expect(preview.circles![0]!.r).toBeCloseTo(27.4215, 3);
    expect(preview.hints!.filter((h) => h.kind === "tangent")).toHaveLength(3);
    tool.hover(at(90, 90));
    expect(tool.preview()).toBeNull();
  });

  it("is made with the third click, from the ids of the curves and the places clicked", async () => {
    const { tool, editor, actions, done } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L2);
    await tool.down(ON_L3);
    expect(shapesAdded(editor)).toEqual([
      ["circle-tan", { targets: ["l1", "l2", "l3"], near: [{ x: 40, y: 0 }, { x: 60, y: 34 }, { x: 11.5, y: 30.7 }] }],
    ]);
    expect(actions).toEqual([{ kind: "circleTan3" }]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("an excircle for clicks far out on the extensions", async () => {
    const { tool } = setup();
    await tool.down(onCurve("line", "l1", 60, 0));
    await tool.down(onCurve("line", "l2", 100 + 10, -11.4));
    tool.hover(onCurve("line", "l3", -10, -26.7));
    const circle = tool.preview()!.circles![0]!;
    expect(circle.r).not.toBeCloseTo(27.4215, 1);
  });

  it("works with a circle among the curves", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    await tool.down(onCurve("circle", "c1", 30, 70));
    tool.hover(ON_L2);
    expect(tool.preview()!.circles).toHaveLength(1);
  });

  it("a refusal of the editor starts the tool over without handing over", async () => {
    const { tool, editor, done } = setup();
    editor.refuse = () => ({ ok: false, reason: "invalid", message: "No circle touches these three curves." });
    await tool.down(ON_L1);
    await tool.down(ON_L2);
    await tool.down(ON_L3);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(false);
  });

  it("Esc (reset) forgets the picks", async () => {
    const { tool } = setup();
    await tool.down(ON_L1);
    await tool.down(ON_L2);
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("circleTan3First");
  });
});
