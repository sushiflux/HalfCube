// What a workshop would build from the sheet, on answers of the real engine: how deep each hole and pocket is stands with it, an opening is dimensioned in a view that
// looks at it, the table never calls a size in the plane a depth, a step in line with a pocket keeps its place, and a pictorial view shows no number.
import { afterAll, beforeAll, expect, it } from "vitest";
import { carriesDimensions, measureDimension } from "../../../app/src/drawing/viewspace.ts";
import { buildScene } from "../../../app/src/drawing/scene.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { clashes, outsideFrame, textBox } from "./scene-geometry.ts";
import { workshop, type Cut, type Finished, type Side, type Workshop } from "./real-parts.ts";
import { textsOf } from "./sheet-helpers.ts";

const PLATE = [100, 60, 20] as const;
const hole = (x: number, y: number, depth?: number, side: Side = "top", r = 4): Cut => ({ kind: "hole", side, at: [x, y], r, ...(depth === undefined ? {} : { depth }) });
const pocket = (side: Side, from: readonly [number, number], to: readonly [number, number], depth?: number): Cut => ({ kind: "pocket", side, from, to, ...(depth === undefined ? {} : { depth }) });

const NOTE = "Ausschnitte gehen ganz durch.";
const diameters = (f: Finished) => f.stated().filter((s) => s.text.includes("⌀")).map((s) => `${s.view}: ${s.text}`).sort();
const written = (f: Finished, view: string) => {
  const id = f.sheet.views.find((v) => v.kind === view)?.id;
  return f.scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "view" && m.owner.id === id ? [m.text] : []));
};
const distances = (f: Finished, view: string) => f.stated().filter((s) => s.view === view && s.dimension.kind === "distance").map((s) => s.text.replace(/[()]/g, ""));
const sound = (f: Finished) => {
  expect(f.scene.warnings).toEqual([]);
  expect([...f.scene.dimensions.values()].filter((d) => d.state !== "ok")).toEqual([]);
  expect(clashes(f.scene)).toEqual([]);
  expect(outsideFrame(f.scene)).toEqual([]);
};

describeUnless(skipUnlessNativeRelease, "holes and pockets of a built part", () => {
  let shop: Workshop;
  beforeAll(async () => {
    shop = await workshop();
  }, 60_000);
  afterAll(async () => {
    await shop.close();
  });

  it("counts holes together only where they are equally deep, and says how deep", async () => {
    const f = await shop.sheet(PLATE, [hole(15, 15), hole(40, 15, 5), hole(65, 15, 12), hole(85, 45, 5)]);
    expect(diameters(f)).toEqual(["top: 2× ⌀8 × 5 tief", "top: ⌀8 durch", "top: ⌀8 × 12 tief"]);
    expect(textsOf(f.scene)).not.toContain(NOTE);
    // The depth stands with the hole, not as a height in another view that says of no hole which it is.
    expect(distances(f, "front")).not.toContain("5");
    sound(f);
  });

  it("writes one note and no word at the holes where all of them go through", async () => {
    const f = await shop.sheet(PLATE, [hole(15, 15), hole(40, 15), hole(65, 45)]);
    expect(diameters(f)).toEqual(["top: 3× ⌀8"]);
    expect(textsOf(f.scene)).toContain(NOTE);
    sound(f);
  });

  it("dimensions a hole from below in a view from below, which the sheet gets for it", async () => {
    const f = await shop.sheet(PLATE, [hole(20, 20, 8, "bottom"), hole(70, 40)]);
    expect(f.sheet.views.map((v) => v.kind)).toEqual(["top", "front", "left", "bottom"]);
    expect(diameters(f)).toEqual(["bottom: ⌀8 × 8 tief", "top: ⌀8 durch"]);
    // Its place from the left and from the front edge of the part stands in that view.
    expect(distances(f, "bottom")).toEqual(expect.arrayContaining(["20", "20"]));
    expect(distances(f, "top")).toEqual(expect.arrayContaining(["70", "40"]));
    // In first angle projection the view from below lies above the front view.
    const box = (kind: string) => f.scene.views.get(f.sheet.views.find((v) => v.kind === kind)!.id)!;
    expect(box("bottom").y + box("bottom").height).toBeLessThan(box("front").y);
    expect(box("bottom").x).toBeCloseTo(box("front").x, 6);
    sound(f);
  });

  it.each([
    ["front", "front"],
    ["back", "back"],
    ["left", "left"],
    ["right", "right"],
    ["top", "top"],
    ["bottom", "bottom"],
  ] as const)("dimensions a blind hole cut from %s in the view that looks at it", async (side, view) => {
    const f = await shop.sheet([100, 80, 60], [hole(30, 20, 7, side)]);
    expect(diameters(f)).toEqual([`${view}: ⌀8 × 7 tief`]);
    expect(distances(f, view)).toEqual(expect.arrayContaining(["30", "20"]));
    sound(f);
  });

  it("says the depth of a counterbore and that the hole in it goes through, from whichever side", async () => {
    const top = await shop.sheet(PLATE, [hole(30, 30, 6, "top", 7), hole(30, 30)]);
    expect(diameters(top)).toEqual(["top: ⌀14 × 6 tief", "top: ⌀8 durch"]);
    sound(top);
    const below = await shop.sheet(PLATE, [hole(30, 30, 6, "bottom", 7), hole(30, 30)]);
    expect(diameters(below)).toEqual(["bottom: ⌀14 × 6 tief", "top: ⌀8 durch"]);
    sound(below);
  });

  it("states the depth at each pocket, also where a hole goes on through its floor", async () => {
    const f = await shop.sheet([200, 100, 20], [pocket("top", [20, 20], [80, 70], 6), hole(50, 45), pocket("top", [110, 20], [170, 70])]);
    expect(written(f, "top").filter((t) => t.includes("tief") || t === "durch").sort()).toEqual(["6 tief", "durch"]);
    expect(diameters(f)).toEqual(["top: ⌀8 durch"]);
    expect(textsOf(f.scene)).not.toContain(NOTE);
    sound(f);
  });

  it("keeps pockets from above and below apart, and takes two that meet as one that goes through", async () => {
    const apart = await shop.sheet([200, 100, 20], [pocket("top", [20, 20], [80, 70], 6), pocket("bottom", [20, 20], [80, 70], 9)]);
    expect([written(apart, "top").filter((t) => t.endsWith("tief")), written(apart, "bottom").filter((t) => t.endsWith("tief"))]).toEqual([["6 tief"], ["9 tief"]]);
    sound(apart);
    const met = await shop.sheet([200, 100, 20], [pocket("top", [20, 20], [80, 70], 11), pocket("bottom", [20, 20], [80, 70], 9)]);
    expect(textsOf(met.scene)).toContain(NOTE);
    expect(met.sheet.views.map((v) => v.kind)).toEqual(["top", "front", "left"]);
    sound(met);
  });

  it("states a hole through one wall of a hollow part as deep as the wall, seen from outside", async () => {
    // A tunnel from the front to the back leaves walls of 5 below and above.
    const f = await shop.sheet([100, 60, 40], [pocket("front", [10, 5], [90, 35]), hole(50, 30, 5, "bottom")]);
    expect(diameters(f)).toEqual(["bottom: ⌀8 × 5 tief"]);
  });

  it("lists in the table the size in the plane in one column and only the depth of the cut as depth", async () => {
    const f = await shop.sheet([200, 100, 20], [pocket("top", [20, 20], [80, 70], 6), hole(120, 50), hole(160, 50, 8), hole(40, 40, 3, "bottom")], "table");
    const cells = (id: string) => f.scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "table" && m.owner.id === id ? [m.text] : []));
    expect(cells("head")).toEqual(["Nr.", "Ausschnitt", "ab links", "ab vorn", "Größe", "Tiefe", "Ecken"]);
    const rows = ["1", "2", "3"].map((id) => cells(id).join(" | "));
    expect(rows.join("\n")).toContain("20 | 20 | 60 × 50 | 6 | eckig");
    expect(rows.join("\n")).toContain("120 | 50 | ⌀8 | durch | –");
    expect(rows.join("\n")).toContain("160 | 50 | ⌀8 | 8 | –");
    // What only the view from below shows is not in the table of the view from above.
    expect(cells("4")).toEqual([]);
    expect(diameters(f)).toEqual(["bottom: ⌀8 × 3 tief"]);
    sound(f);
  });

  it("never puts the word for a depth on the height of a number right beside it, where both would read as one", async () => {
    const f = await shop.sheet([260, 140, 30], [
      pocket("top", [20, 20], [80, 70], 6), hole(50, 45, undefined, "top", 5), pocket("top", [110, 20], [170, 70]), pocket("top", [200, 90], [230, 110], 14),
      pocket("bottom", [30, 90], [90, 120], 9), pocket("back", [120, 8], [160, 22], 10),
    ]);
    const flat = f.scene.marks.flatMap((m) => (m.kind === "text" && !m.upright ? [{ text: m.text, box: textBox(m) }] : []));
    const depths = flat.filter((t) => t.text.includes("tief") || t.text.includes("durch"));
    expect(depths.length).toBeGreaterThanOrEqual(5);
    const runningOn = depths.flatMap((d) =>
      flat
        .filter((t) => t !== d && /^\(?[\d,.]+\)?$/.test(t.text) && Math.abs(t.box.y - d.box.y) < 2)
        .filter((t) => Math.max(t.box.x - d.box.x - d.box.width, d.box.x - t.box.x - t.box.width) < 6)
        .map((t) => `${t.text} ${d.text}`),
    );
    expect(runningOn).toEqual([]);
    sound(f);
  });

  it("leaves a hole smaller than its number visible and keeps the numbers apart", async () => {
    const f = await shop.sheet([300, 160, 30], [pocket("top", [20, 20], [80, 70], 6), hole(120, 50), hole(160, 50, 8), pocket("top", [200, 40], [240, 80])], "table");
    const circles = f.scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "table" ? m.curves.flatMap((c) => (c.kind === "circle" ? [c] : [])) : []));
    const leaders = f.scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "table" && /^\d+$/.test(m.owner.id) ? m.curves.flatMap((c) => (c.kind === "line" ? [c] : [])) : []));
    expect(circles).toHaveLength(4);
    // Each pocket holds its number; the two holes have theirs beside them, with a line that starts at the hole.
    expect(leaders).toHaveLength(2);
    for (const line of leaders) for (const circle of circles) expect(Math.hypot(line.start.x - circle.center.x, line.start.y - circle.center.y)).toBeGreaterThan(circle.radius);
    for (const [i, a] of circles.entries()) for (const b of circles.slice(i + 1)) expect(Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y)).toBeGreaterThan(a.radius + b.radius);
    sound(f);
  });

  it("keeps the place of a step in line with the wall of a pocket", async () => {
    const f = await shop.sheet([100, 60, 30], [pocket("top", [40, 20], [60, 40], 20), pocket("bottom", [60, -5], [105, 65], 8)]);
    expect(f.stated().map((s) => s.text.replace(/[()]/g, ""))).toContain("60");
  });

  it("sends the engine nothing but what the protocol describes", () => {
    expect(shop.engine.schemaErrors).toEqual([]);
  });

  it("measures nothing in a pictorial view", async () => {
    const f = await shop.sheet(PLATE, [hole(30, 30)]);
    expect([carriesDimensions({ kind: "pictorial" }), carriesDimensions({ kind: "top" })]).toEqual([false, true]);
    const width = f.sheet.dimensions.find((d) => d.kind === "distance")!;
    const shapes = f.input.answers.anchors.get(width.id)!;
    expect(shapes.a.state === "ok" && shapes.b?.state === "ok" && measureDimension(width, "pictorial", shapes.a.shape, shapes.b.shape)).toBeNull();
    const views = [...f.sheet.views, { id: "pv", kind: "pictorial" as const, shown: [], omitted: [], sight: [] }];
    const scene = buildScene({ ...f.input, sheet: { ...f.sheet, views, dimensions: [{ ...width, view: "pv" }] } });
    expect([scene.dimensions.get(width.id)!.state, scene.dimensions.get(width.id)!.text]).toEqual(["unknown", "?"]);
    expect(scene.marks.filter((m) => m.owner.kind === "dimension" && !m.screenOnly)).toEqual([]);
    expect(scene.warnings).toContainEqual({ kind: "dimensionUnknown", dimension: width.id });
  });
});
