// Move, copy and scale against the real native engine: what the model lets through arrives where it was put (the solver finds nothing to repair),
// what it refuses is refused before the solver is asked, and a copy and a scaled sketch are solved. Skipped, with the reason in the name, when the
// engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Quantity, SketchData } from "../../../app/src/document/types.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

const dimension = (id: string, number: number, refs: string[], value: Quantity, kind: "distance" | "distanceX" = "distance") =>
  ({ id, kind, refs, number, value, driving: true, label: { x: 0, y: 1 } }) as const;

/** A rectangle 20 x 10 with its horizontals and verticals, the two lengths, and its first corner on the origin (a coincident constraint). */
function rectangle(withOrigin: boolean): SketchData {
  return {
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 20, y: 0 }, { id: "p3", x: 20, y: 10 }, { id: "p4", x: 0, y: 10 }],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p2", p2: "p3", construction: false },
      { id: "l3", p1: "p3", p2: "p4", construction: false },
      { id: "l4", p1: "p4", p2: "p1", construction: false },
    ],
    circles: [],
    constraints: [
      { id: "k1", kind: "horizontal", refs: ["l1"] },
      { id: "k2", kind: "vertical", refs: ["l2"] },
      { id: "k3", kind: "horizontal", refs: ["l3"] },
      { id: "k4", kind: "vertical", refs: ["l4"] },
      dimension("d0", 0, ["l1"], mm(20)),
      ...(withOrigin ? [{ id: "k5", kind: "coincident" as const, refs: ["p1", "@origin"] }, dimension("d1", 1, ["l2"], mm(10))] : []),
    ],
  };
}

describeUnless(skipUnlessNativeRelease, "move, copy and scale against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  async function open(data: SketchData) {
    const s = await openWith(data, realLink(engine));
    const modify = (id: string, input: Record<string, unknown>) => (s.editor as unknown as { modify(id: string, input: unknown): Promise<unknown> }).modify(id, input);
    const at = (id: string): [number, number] => {
      const p = s.now().points.find((q) => q.id === id)!;
      return [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6];
    };
    return { ...s, modify, at };
  }

  it("moves the whole rectangle and the solver finds nothing to repair: the corners are where they were put", async () => {
    const s = await open(rectangle(false));
    expect(await s.modify("move", { ids: ["l1", "l2", "l3", "l4"], dx: 5, dy: 3 })).toEqual({ ok: true });
    expect(["p1", "p2", "p3", "p4"].map(s.at)).toEqual([[5, 3], [25, 3], [25, 13], [5, 13]]);
    expect(s.editor.getView().status).toBe("solved");
  });

  it("moves one line along the others: the line arrives where it was put, the neighbours stretch", async () => {
    const s = await open(rectangle(false));
    expect(await s.modify("move", { ids: ["l3"], dx: 0, dy: 2 })).toEqual({ ok: true });
    expect([s.at("p3"), s.at("p4")]).toEqual([[20, 12], [0, 12]]);
    expect([s.at("p1"), s.at("p2")]).toEqual([[0, 0], [20, 0]]);
  });

  it("refuses to move a corner that sits on the origin, naming the constraint, and to move a line whose length is a dimension", async () => {
    const s = await open(rectangle(true));
    expect(await s.modify("move", { ids: ["l1", "l2", "l3", "l4"], dx: 5, dy: 0 })).toMatchObject({ ok: false, code: "moveBound", params: { name: "k5" } });
    expect(await s.modify("move", { ids: ["l3"], dx: 0, dy: 2 })).toMatchObject({ ok: false, code: "moveBound", params: { name: "d1" } });
    expect(s.store.canUndo).toBe(false);
  });

  it("scales the rectangle about its corner on the origin, with its lengths", async () => {
    const s = await open(rectangle(true));
    expect(await s.modify("scale", { ids: ["l1", "l2", "l3", "l4"], factor: 1.5 })).toEqual({ ok: true });
    expect(["p1", "p2", "p3", "p4"].map(s.at)).toEqual([[0, 0], [30, 0], [30, 15], [0, 15]]);
    expect(s.now().constraints.filter((c) => c.kind === "distance").map((c) => (c as { value: Quantity }).value.value)).toEqual([30, 15]);
    expect(s.editor.getView().status).toBe("solved");
  });

  it("copies the rectangle turned by 30 degrees: solved, the copy has the lengths and no horizontal or vertical constraint", async () => {
    const s = await open(rectangle(true));
    expect(await s.modify("copy", { ids: ["l1", "l2", "l3", "l4"], dx: 40, dy: 0, angle: 30, pivot: { x: 0, y: 0 } })).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.lines).toHaveLength(8);
    expect(sk.constraints.filter((c) => c.kind === "horizontal" || c.kind === "vertical")).toHaveLength(4);
    expect(sk.constraints.filter((c) => c.kind === "distance")).toHaveLength(4);
    expect(s.editor.getView().status).toBe("solved");
    const [a, b] = [s.at(sk.lines[4]!.p1), s.at(sk.lines[4]!.p2)];
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(20, 4);
    expect(s.at("p1")).toEqual([0, 0]);
  });
});
