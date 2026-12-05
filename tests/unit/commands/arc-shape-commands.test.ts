// The generic commands of the arc, polygon and slot shapes (sketch.arc.add, sketch.polygon.add, sketch.slot.add): they are defined, read their
// parameters with units and formulas, say what is missing, and make the same sketch the tools make.
import { describe, expect, it } from "vitest";
import type { SketchFeature } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

type Added = { added: Record<string, string[] | undefined> };

async function withSketchOpen() {
  const s = setup();
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  const sketchOf = () => (s.store.getSnapshot().timeline as SketchFeature[]).find((f) => f.id === sketch)!.sketch;
  return { ...s, sketch, sketchOf };
}

describe("sketch.arc.add", () => {
  it("is a command of the registry, listed with its parameters", () => {
    const { commands } = setup();
    for (const id of ["sketch.arc.add", "sketch.polygon.add", "sketch.slot.add"]) expect(commands.has(id)).toBe(true);
    expect(JSON.stringify(commands.list().find((c) => c.id === "sketch.arc.add")!.params)).toContain("tangentTo");
  });

  it("makes an arc with a radius dimension, reports what it added, and is one undo step", async () => {
    const s = await withSketchOpen();
    const before = undoDepth(s.store);
    const { added } = okResult<Added>(await s.commands.run("sketch.arc.add", { center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 0, y: 10 }, radius: "10 mm" }));
    expect(added.arcs).toHaveLength(1);
    expect(s.sketchOf().arcs).toHaveLength(1);
    expect(s.sketchOf().constraints.filter((c) => c.kind === "radius")).toHaveLength(1);
    expect(undoDepth(s.store)).toBe(before + 1);
  });

  it("refuses an arc whose end is at another distance, with the reason, and a missing point as invalid parameters", async () => {
    const s = await withSketchOpen();
    const answer = await s.commands.run("sketch.arc.add", { center: { x: 0, y: 0 }, start: { x: 10, y: 0 }, end: { x: 0, y: 4 } });
    expect(answer).toMatchObject({ ok: false });
    expect(JSON.stringify(answer)).toContain("same distance");
    expect(await s.commands.run("sketch.arc.add", { center: { x: 0, y: 0 }, start: { x: 10, y: 0 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

describe("sketch.polygon.add", () => {
  it("makes the inner, outer and edge polygons from the parameters, six sides unless given", async () => {
    const s = await withSketchOpen();
    okResult(await s.commands.run("sketch.polygon.add", { mode: "inner", center: { x: 0, y: 0 }, diameter: "20 mm" }));
    expect(s.sketchOf().lines).toHaveLength(6);
    okResult(await s.commands.run("sketch.polygon.add", { mode: "outer", sides: 5, center: { x: 50, y: 0 }, diameter: "20 mm", angle: 90 }));
    expect(s.sketchOf().lines).toHaveLength(11);
    okResult(await s.commands.run("sketch.polygon.add", { mode: "edge", sides: 4, from: { x: 0, y: 50 }, to: { x: 10, y: 50 }, length: "10 mm" }));
    expect(s.sketchOf().lines).toHaveLength(15);
    expect(s.sketchOf().steps?.map((x) => x.kind)).toEqual(["polygon", "polygon", "polygon"]);
  });

  it("says which parameter a mode needs, and refuses sides outside 3 to 100", async () => {
    const s = await withSketchOpen();
    const needsCenter = await s.commands.run("sketch.polygon.add", { mode: "inner", diameter: "20 mm" });
    expect(needsCenter).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(JSON.stringify(needsCenter)).toContain('needs \\"center\\"');
    expect(await s.commands.run("sketch.polygon.add", { mode: "edge", from: { x: 0, y: 0 }, to: { x: 1, y: 0 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.polygon.add", { mode: "inner", sides: 2, center: { x: 0, y: 0 }, diameter: "20 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.polygon.add", { mode: "inner", sides: 101, center: { x: 0, y: 0 }, diameter: "20 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(s.sketchOf().lines).toHaveLength(0);
  });
});

describe("sketch.slot.add", () => {
  it("makes a straight and an arc slot", async () => {
    const s = await withSketchOpen();
    okResult(await s.commands.run("sketch.slot.add", { kind: "straight", c1: { x: 0, y: 0 }, c2: { x: 20, y: 0 }, width: "8 mm" }));
    expect(s.sketchOf().arcs).toHaveLength(2);
    okResult(await s.commands.run("sketch.slot.add", { kind: "arc", center: { x: 0, y: 50 }, cap1: { x: 10, y: 50 }, cap2: { x: 0, y: 60 }, width: "4 mm" }));
    expect(s.sketchOf().arcs).toHaveLength(6);
    expect(s.sketchOf().steps?.map((x) => x.kind)).toEqual(["slot", "slot"]);
  });

  it("says which parameter a kind needs", async () => {
    const s = await withSketchOpen();
    expect(await s.commands.run("sketch.slot.add", { kind: "straight", c1: { x: 0, y: 0 }, width: "8 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.slot.add", { kind: "arc", center: { x: 0, y: 0 }, cap1: { x: 10, y: 0 }, width: "8 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await s.commands.run("sketch.slot.add", { kind: "straight", c1: { x: 0, y: 0 }, c2: { x: 5, y: 0 }, width: "-1 mm" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});
