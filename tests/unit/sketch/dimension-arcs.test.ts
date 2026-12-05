// The dimension tool on arcs, ellipses and elliptical arcs: what is clicked is what is measured, and where the label is held decides between
// radius, diameter and arc length (arc) or between the semi-axes (ellipse). The session, the tool and the editor are the fakes of fakes.ts;
// what the engine really does with the dimensions is in dimension-arcs-engine.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import type { NameScope } from "../../../app/src/document/expression-input.ts";
import { nameKey } from "../../../app/src/document/expressions.ts";
import type { DocumentSettings } from "../../../app/src/document/types.ts";
import type { EditOutcome } from "../../../app/src/model/index.ts";
import { arcDimensionKind, ellipseAxisKind } from "../../../app/src/screens/sketch/measure.ts";
import { SketchSession, type RejectChoice, type Rejection } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

const OPTIONS = { highlight: "band", colour: "green", showConstraints: true, showDimensions: true } as const;
const settings: DocumentSettings = { lengthUnit: "mm", lengthDecimals: 3, angleDecimals: 3 };
const names = new Map([[nameKey("Radius"), { value: 12, kind: "length" as const }]]);
const scope: NameScope = { resolve: (key) => names.get(key), closesLoop: () => false, editedLabel: "d0" };

const rejected = (code: "sketch_conflicting" | "sketch_redundant" = "sketch_conflicting"): EditOutcome => ({
  ok: false,
  reason: "rejected",
  problem: { code, message: "The sketch was not solved." },
  conflicting: code === "sketch_conflicting" ? ["k9"] : [],
  redundant: code === "sketch_redundant" ? ["d3"] : [],
});

let editor: FakeEditor;
let layer: FakeLayer;
let session: SketchSession;
let rejections: Rejection[];
let choice: RejectChoice;

function start(): void {
  editor = new FakeEditor();
  layer = new FakeLayer(editor);
  rejections = [];
  choice = "cancel";
  session = new SketchSession({
    editor,
    layer,
    options: OPTIONS,
    reject: (r) => {
      rejections.push(r);
      return Promise.resolve(choice);
    },
    decimalComma: false,
    settings: () => settings,
    scope: () => scope,
  });
}

async function move(u: number, v: number): Promise<void> {
  const [x, y] = px(u, v);
  session.pointerMove(x, y, false);
}
async function click(u: number, v: number): Promise<void> {
  const [x, y] = px(u, v);
  session.pointerMove(x, y, false);
  await session.pointerDown(x, y, false);
  await session.pointerUp(x, y, false);
}
const calls = (name: string) => editor.calls.filter((c) => c.name === name);
const order = () => editor.calls.map((c) => c.name).filter((n) => ["beginGroup", "addDimension", "setDimension", "setDriving", "closeGroup"].includes(n));
const placed = () => calls("addDimension").at(-1)!.args.slice(0, 2);

/**
 * A quarter arc r1 round p1 (0, 0) from p2 (20, 0) to p3 (0, 20): 20 mm radius, 90 degrees, its middle at 45 degrees. A line, a point, a circle and a
 * second arc to pair with, and an ellipse (centre p9 at 100, 0; semi-axes 30 along u and 10 along v) with its elliptical arc over the right half.
 */
function seedAll(): void {
  editor.seed({
    points: [
      ["p1", 0, 0], ["p2", 20, 0], ["p3", 0, 20],
      ["p4", 60, 0], ["p5", 60, 40], ["p6", 40, -30],
      ["p7", 0, -40], ["p8", 10, -40],
      ["p9", 100, 0], ["p10", 130, 0], ["p11", 100, 10],
      ["p12", 100, 60], ["p13", 130, 60], ["p14", 100, 70], ["p15", 100, 50], ["p16", 130, 60],
    ],
    lines: [["l1", "p4", "p5"]],
    circles: [["c1", "p6", 5]],
    arcs: [["r1", "p1", "p2", "p3"]],
    ellipses: [["e1", "p9", "p10", "p11"]],
    ellipseArcs: [["u1", "p12", "p13", "p14", "p15", "p16"]],
  });
  layer.setSketch(editor.view, OPTIONS);
}

beforeEach(() => {
  start();
  seedAll();
  session.setTool("dimension");
});

describe("the label decides between radius, diameter and arc length", () => {
  const arc = { c: [0, 0] as const, r: 20, start: 0, sweep: Math.PI / 2 };

  it("inside the wedge of the arc, up to a little beyond its rim: the radius", () => {
    expect(arcDimensionKind(arc, [8, 8], 0.8)).toBe("radius");
    expect(arcDimensionKind(arc, [20 * Math.SQRT1_2, 20 * Math.SQRT1_2], 0.8)).toBe("radius"); // on the rim, as right after the click
    expect(arcDimensionKind(arc, [20.5 * Math.SQRT1_2, 20.5 * Math.SQRT1_2], 0.8)).toBe("radius"); // 0.5 mm beyond: still the radius
    expect(arcDimensionKind(arc, [0, 0], 0.8)).toBe("radius");
  });

  it("beyond the rim in the wedge: the length of the arc", () => {
    expect(arcDimensionKind(arc, [18, 18], 0.8)).toBe("arcLength");
  });

  it("on the side without the arc: the diameter, also beyond the rim", () => {
    expect(arcDimensionKind(arc, [-10, -10], 0.8)).toBe("diameter");
    expect(arcDimensionKind(arc, [30, -5], 0.8)).toBe("diameter");
    expect(arcDimensionKind(arc, [-40, 5], 0.8)).toBe("diameter");
  });

  it("an arc that starts across the half turn (the wedge wraps) and a full turn work the same", () => {
    const wrapped = { c: [0, 0] as const, r: 10, start: (350 * Math.PI) / 180, sweep: (20 * Math.PI) / 180 }; // from -10 to +10 degrees
    expect(arcDimensionKind(wrapped, [5, 0], 0.5)).toBe("radius");
    expect(arcDimensionKind(wrapped, [15, 1], 0.5)).toBe("arcLength");
    expect(arcDimensionKind(wrapped, [-15, 0], 0.5)).toBe("diameter");
    expect(arcDimensionKind({ c: [0, 0], r: 10, start: 1, sweep: 2 * Math.PI }, [-30, 4], 0.5)).toBe("arcLength");
  });
});

describe("the semi-axis of an ellipse: the click decides, the label where the click does not", () => {
  const e = { c: [0, 0] as const, a: 30, b: 10, angle: 0 };

  it("a click near an end of the major axis is the major radius, near an end of the minor axis the minor radius", () => {
    expect(ellipseAxisKind(e, [30, 0], [0, 50])).toBe("majorRadius");
    expect(ellipseAxisKind(e, [-30, 0], [0, 50])).toBe("majorRadius");
    expect(ellipseAxisKind(e, [0, 10], [50, 0])).toBe("minorRadius");
    expect(ellipseAxisKind(e, [0, -10], [50, 0])).toBe("minorRadius");
  });

  it("a click about as far from both ends is decided by the direction the label is held along", () => {
    // On the curve at the parameter 1 rad, where both ends are equally far away (about 11.6 mm each)
    const between: [number, number] = [30 * Math.cos(1), 10 * Math.sin(1)];
    expect(ellipseAxisKind(e, between, [40, 3])).toBe("majorRadius");
    expect(ellipseAxisKind(e, between, [3, 40])).toBe("minorRadius");
    expect(ellipseAxisKind(e, undefined, [40, 3])).toBe("majorRadius");
    expect(ellipseAxisKind(e, undefined, [3, 40])).toBe("minorRadius");
  });

  it("follows the turn of the ellipse", () => {
    const turned = { c: [0, 0] as const, a: 30, b: 10, angle: Math.PI / 2 }; // the major axis points along +v
    expect(ellipseAxisKind(turned, [0, 30], [50, 0])).toBe("majorRadius");
    expect(ellipseAxisKind(turned, [10, 0], [0, 50])).toBe("minorRadius");
  });
});

describe("an arc alone", () => {
  it("a click on the arc picks it and lights it; the prompt names the three results", async () => {
    expect(session.getState().prompt).toBe("dimensionFirst");
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    expect(session.getState().prompt).toBe("dimensionArc");
    expect(layer.selection).toContain("r1");
  });

  it("the radius is the standard: at the rim and inside the wedge", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    expect(session.getState().ghost).toMatchObject({ dimKind: "radius", refs: ["r1"] });
    expect(session.getState().ghost!.value).toBeCloseTo(20, 9);
    await move(8, 8);
    expect(session.getState().ghost).toMatchObject({ dimKind: "radius", value: 20 });
    expect(layer.preview?.dimension).toMatchObject({ kind: "radius", refs: ["r1"], label: [8, 8] });
    await click(8, 8);
    expect(placed()).toEqual(["radius", ["r1"]]);
    expect(session.getState().dimEdit).toMatchObject({ dimKind: "radius", text: "20" });
  });

  it("beyond the rim in the wedge it is the length of the arc, measured along the arc", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await move(18, 18);
    expect(session.getState().ghost).toMatchObject({ dimKind: "arcLength", refs: ["r1"] });
    expect(session.getState().ghost!.value).toBeCloseTo(10 * Math.PI, 9);
    expect(layer.preview?.dimension).toMatchObject({ kind: "arcLength", refs: ["r1"], label: [18, 18] });
    await click(18, 18);
    expect(placed()).toEqual(["arcLength", ["r1"]]);
    expect(session.getState().dimEdit).toMatchObject({ dimKind: "arcLength", text: "31.416" });
  });

  it("on the side without the arc it is the diameter of its circle", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await move(-12, -12);
    expect(session.getState().ghost).toMatchObject({ dimKind: "diameter", value: 40 });
    await click(-12, -12);
    expect(placed()).toEqual(["diameter", ["r1"]]);
    expect(session.getState().dimEdit).toMatchObject({ dimKind: "diameter", text: "40" });
  });

  it("the value is typed at the label and committed as one undo step", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(8, 8);
    expect(editor.grouping).toBe(true);
    const id = session.getState().dimEdit!.id;
    session.setDimText("25");
    expect(calls("previewDimension").at(-1)!.args).toEqual([id, { value: 25, unit: "mm" }]);
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args).toEqual([id, { value: 25, unit: "mm" }]);
    expect(order()).toEqual(["beginGroup", "addDimension", "setDimension", "closeGroup"]);
    expect(editor.undoSteps).toBe(1);
    expect(editor.grouping).toBe(false);
  });

  it("the same for the arc length", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(18, 18);
    session.setDimText("40");
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args[1]).toEqual({ value: 40, unit: "mm" });
    expect(editor.undoSteps).toBe(1);
  });

  it("a value that contradicts the sketch opens the dialog; \"Als Referenzmaß anlegen\" makes the placed dimension a reference, still one step", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(18, 18);
    session.setDimText("5");
    editor.refuse = (name) => (name === "setDimension" ? rejected() : undefined);
    choice = "reference";
    await session.commitDimEdit();
    expect(rejections).toHaveLength(1);
    expect(rejections[0]!.action).toMatchObject({ kind: "dimension", dimension: { dimKind: "arcLength", refs: ["r1"] } });
    expect(order()).toEqual(["beginGroup", "addDimension", "setDimension", "setDriving", "closeGroup"]);
    expect(editor.undoSteps).toBe(1);
  });

  it("\"Abbrechen\" keeps the placed dimension with its measured value", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(8, 8);
    session.setDimText("5");
    editor.refuse = (name) => (name === "setDimension" ? rejected() : undefined);
    choice = "cancel";
    await session.commitDimEdit();
    expect(rejections).toHaveLength(1);
    expect(calls("setDriving")).toHaveLength(0);
    expect(editor.view.dimensions.at(-1)).toMatchObject({ kind: "radius", driving: true });
    expect(editor.undoSteps).toBe(1);
  });

  it("a quantity the sketch already fixes becomes a reference dimension at once, with a calm notice", async () => {
    editor.refuse = (name, args) => (name === "addDimension" && (args[4] as { driving?: boolean } | undefined)?.driving !== false ? rejected("sketch_redundant") : undefined);
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(18, 18);
    expect(rejections).toHaveLength(0);
    expect(session.getState().dimEdit).toBeNull();
    expect(session.getState().notice).toBe("alreadyFixed");
    expect(editor.view.dimensions.at(-1)).toMatchObject({ kind: "arcLength", refs: ["r1"], driving: false });
    expect(editor.undoSteps).toBe(1);
  });

  it("the right button (like Esc) takes the pick back, and a value being edited keeps the measured one", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    expect(session.getState().inProgress).toBe(true);
    expect(session.cancelOpen()).toBe(true);
    expect(session.getState().inProgress).toBe(false);
    expect(session.getState().tool).toBe("dimension");
    expect(session.getState().ghost).toBeNull();
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(18, 18);
    session.setDimText("99");
    expect(session.cancelOpen()).toBe(true);
    expect(session.getState().dimEdit).toBeNull();
    expect(calls("setDimension")).toHaveLength(0);
    expect(editor.view.dimensions.at(-1)).toMatchObject({ kind: "arcLength", value: { unit: "mm" } });
    expect(editor.grouping).toBe(false);
  });

  it("a formula with a name of the document is read for every kind, and kept as the formula", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(8, 8);
    session.setDimText("Radius * 2");
    expect(session.getState().dimEdit?.error).toBeNull();
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args[1]).toEqual({ value: 24, unit: "mm", expression: "Radius * 2" });
  });

  it("a value of 0 or a negative one is no value of an arc dimension", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(18, 18);
    session.setDimText("-3");
    expect(session.getState().dimEdit?.error).not.toBeNull();
    await session.commitDimEdit();
    expect(calls("setDimension")).toHaveLength(0);
  });
});

describe("an arc with a partner: the same as for a circle", () => {
  it("the rim and a point: the distance from the rim", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(60, 0); // the point p4
    await move(40, 10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distance", refs: ["r1", "p4"] });
    expect(session.getState().ghost!.value).toBeCloseTo(40, 9);
    await click(40, 10);
    expect(placed()).toEqual(["distance", ["r1", "p4"]]);
  });

  it("the centre (a point) and a line: the distance from the centre, perpendicular to the line", async () => {
    await click(0, 0); // the centre p1
    await click(60, 20); // the line l1
    await move(30, 10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distance", value: 60, refs: ["p1", "l1"] });
    await click(30, 10);
    expect(placed()).toEqual(["distance", ["p1", "l1"]]);
  });

  it("the rim and a line, the rim and a circle's rim, the rim and a second arc's rim", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(60, 20); // the line l1 (x = 60): the rim is 40 mm from it
    await move(40, 10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distance", refs: ["r1", "l1"] });
    expect(session.getState().ghost!.value).toBeCloseTo(40, 9);
    session.cancelOpen();

    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(40 + 5, -30); // the rim of the circle c1 (centre 40,-30 radius 5)
    await move(30, -10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distance", refs: ["r1", "c1"] });
    expect(session.getState().ghost!.value).toBeCloseTo(Math.hypot(40, 30) - 20 - 5, 9);
    session.cancelOpen();

    // A circle first, then the arc: the other way round
    await click(45, -30);
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await move(30, -10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distance", refs: ["c1", "r1"] });
    expect(session.getState().ghost!.value).toBeCloseTo(Math.hypot(40, 30) - 20 - 5, 9);
  });

  it("the own points of the arc (centre, start, end) are no partners: the click places what the arc alone means", async () => {
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await click(20, 0); // the start point p2
    expect(placed()).toEqual(["radius", ["r1"]]);
  });

  it("a point first and then the arc's rim measures to the rim too, an arc's end point stays a point", async () => {
    await click(60, 0); // p4
    await click(20 * Math.SQRT1_2, 20 * Math.SQRT1_2);
    await move(40, 10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distance", refs: ["p4", "r1"] });
    session.cancelOpen();
    await click(20, 0); // the start point of the arc is a point of its own
    await click(60, 0);
    await move(40, 10);
    expect(session.getState().ghost).toMatchObject({ dimKind: "distanceX", value: 40, refs: ["p2", "p4"] });
  });
});

describe("an ellipse and an elliptical arc", () => {
  // On the ellipse (centre 100,0, semi-axes 30 and 10) a little off the points p10 and p11, which would be picked first.
  const nearMajor: [number, number] = [100 + 30 * Math.cos(0.2), 10 * Math.sin(0.2)];
  const nearMinor: [number, number] = [100 + 30 * Math.sin(0.2), 10 * Math.cos(0.2)];

  it("a click near the end of the major axis: the major radius; near the end of the minor axis: the minor radius", async () => {
    await click(...nearMajor); // on the curve close to the end of the major axis p10
    expect(session.getState().prompt).toBe("dimensionEllipse");
    expect(layer.selection).toContain("e1");
    await move(140, 5);
    expect(session.getState().ghost).toMatchObject({ dimKind: "majorRadius", value: 30, refs: ["e1"] });
    expect(layer.preview?.dimension).toMatchObject({ kind: "majorRadius", refs: ["e1"] });
    await click(140, 5);
    expect(placed()).toEqual(["majorRadius", ["e1"]]);
    expect(session.getState().dimEdit).toMatchObject({ dimKind: "majorRadius", text: "30" });
    session.cancelOpen();

    await click(...nearMinor); // on the curve close to the end of the minor axis p11
    await move(105, 20);
    expect(session.getState().ghost).toMatchObject({ dimKind: "minorRadius", value: 10, refs: ["e1"] });
    await click(105, 20);
    expect(placed()).toEqual(["minorRadius", ["e1"]]);
  });

  it("the value is typed at the label and committed as one undo step, a contradiction opens the dialog", async () => {
    await click(...nearMinor);
    await click(105, 20);
    session.setDimText("12");
    await session.commitDimEdit();
    expect(calls("setDimension")[0]!.args[1]).toEqual({ value: 12, unit: "mm" });
    expect(editor.undoSteps).toBe(1);
    expect(order()).toEqual(["beginGroup", "addDimension", "setDimension", "closeGroup"]);

    await click(...nearMajor);
    await click(140, 5);
    session.setDimText("2");
    editor.refuse = (name) => (name === "setDimension" ? rejected() : undefined);
    choice = "reference";
    await session.commitDimEdit();
    expect(rejections[0]!.action).toMatchObject({ kind: "dimension", dimension: { dimKind: "majorRadius", refs: ["e1"] } });
    expect(calls("setDriving").at(-1)!.args[1]).toBe(false);
  });

  it("on the curve between the two ends the label decides: held along the major axis, the major radius; along the minor axis, the minor radius", async () => {
    await click(100 + 30 * Math.cos(1), 10 * Math.sin(1)); // at the parameter 1 rad, as far from the one end as from the other
    await move(140, 2);
    expect(session.getState().ghost).toMatchObject({ dimKind: "majorRadius" });
    await move(103, 25);
    expect(session.getState().ghost).toMatchObject({ dimKind: "minorRadius" });
  });

  it("an elliptical arc is measured by the ellipse it is cut from", async () => {
    await click(100 + 30 * Math.cos(0.3), 60 + 10 * Math.sin(0.3));
    expect(session.getState().prompt).toBe("dimensionEllipse");
    await move(140, 64);
    expect(session.getState().ghost).toMatchObject({ dimKind: "majorRadius", value: 30, refs: ["u1"] });
    await click(140, 64);
    expect(placed()).toEqual(["majorRadius", ["u1"]]);
  });

  it("an ellipse has no partner: another click places the semi-axis, an ellipse as a partner of a line places the line's length", async () => {
    await click(...nearMajor);
    await click(60, 20); // the line l1: no distance to an ellipse
    expect(placed()).toEqual(["majorRadius", ["e1"]]);
    session.cancelOpen();
    session.setTool("dimension");
    await click(60, 20); // the line first
    await click(...nearMajor); // the ellipse as partner: refused, the line's length is placed
    expect(placed()).toEqual(["distance", ["l1"]]);
  });
});

describe("what the tool does not take", () => {
  it("a spline or a conic is no dimension target: the click picks nothing", async () => {
    // The fake layer picks no splines; the tool reads the hit kind, so a hit of that kind is handed to the session through the layer.
    layer.pick = () => ({ kind: "spline", id: "n1", u: 5, v: 5 });
    await click(5, 5);
    expect(session.getState().prompt).toBe("dimensionFirst");
    layer.pick = () => ({ kind: "conic", id: "o1", u: 5, v: 5 });
    await click(5, 5);
    expect(session.getState().prompt).toBe("dimensionFirst");
  });
});
