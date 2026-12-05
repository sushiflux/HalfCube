// The tools trim, extend and break against the real native engine and the real editor: the pointer shows what the click would do from the cuts the
// engine reports, and the click changes the sketch as ONE undo step with the sketch still solved. Skipped, with the reason in the name, when the engine
// build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { EditOutcome } from "../../../app/src/model/index.ts";
import { BreakTool } from "../../../app/src/screens/sketch/modify/break.ts";
import { ExtendTool } from "../../../app/src/screens/sketch/modify/extend.ts";
import { TrimTool } from "../../../app/src/screens/sketch/modify/trim.ts";
import type { Pointer, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { openWith, type Opened } from "../model/copy-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";
import { PX_PER_MM } from "./fakes.ts";

const pointer = (u: number, v: number, hit: SketchHit | null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });
const onLine = (id: string, u: number, v: number): SketchHit => ({ kind: "line", id, u, v });
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

describeUnless(skipUnlessNativeRelease, "the cut tools against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** l1 from (0,0) to (20,0) held horizontal; l2 across it at u = 10 (from (10,-10) to (10,10)); l3 a short line from (30,0) to (35,0) in line with l1's far side, and a vertical l4 at u = 45. */
  const sketch = (): SketchData => ({
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: 20, y: 0 },
      { id: "p3", x: 10, y: -10 },
      { id: "p4", x: 10, y: 10 },
      { id: "p5", x: 30, y: 20 },
      { id: "p6", x: 35, y: 20 },
      { id: "p7", x: 45, y: 10 },
      { id: "p8", x: 45, y: 30 },
    ],
    lines: [
      { id: "l1", p1: "p1", p2: "p2", construction: false },
      { id: "l2", p1: "p3", p2: "p4", construction: false },
      { id: "l3", p1: "p5", p2: "p6", construction: false },
      { id: "l4", p1: "p7", p2: "p8", construction: false },
    ],
    circles: [],
    constraints: [
      { id: "k1", kind: "horizontal", refs: ["l1"] },
      { id: "k2", kind: "vertical", refs: ["l2"] },
      { id: "k3", kind: "horizontal", refs: ["l3"] },
      { id: "k4", kind: "vertical", refs: ["l4"] },
    ],
  });

  function contextOf(s: Opened) {
    const outcomes: EditOutcome[] = [];
    const ctx: ToolContext = {
      view: () => s.editor.getView(),
      editor: s.editor,
      run: async (_action, call) => {
        const outcome = await call();
        outcomes.push(outcome);
        return outcome;
      },
      done: vi.fn<() => void>(),
      selection: () => [],
      setSelection: () => undefined,
      editDimension: () => undefined,
      notify: () => undefined,
      pxPerMm: () => PX_PER_MM,
    };
    return { ctx, outcomes };
  }
  const endOf = (s: Opened, line: string, which: "p1" | "p2"): [number, number] => {
    const id = s.now().lines.find((l) => l.id === line)![which];
    const p = s.editor.getView().points.find((q) => q.id === id)!;
    return [Math.round(p.x * 1e6) / 1e6 + 0, Math.round(p.y * 1e6) / 1e6 + 0];
  };

  it("trim: the pointer shows the piece, the click removes it as one undo step, the sketch stays solved, and the tool is ready for the next piece", async () => {
    const s = await openWith(sketch(), realLink(engine));
    const before = s.now();
    const { ctx, outcomes } = contextOf(s);
    const tool = new TrimTool(ctx);
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    await settle();
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    const [shown] = tool.preview()!.removing!.lines!;
    expect(shown!.a[0]).toBeCloseTo(10, 9);
    expect(shown!.b[0]).toBeCloseTo(20, 9);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes).toEqual([{ ok: true }]);
    expect(s.editor.getView().status).toBe("solved");
    expect(endOf(s, "l1", "p2")[0]).toBeCloseTo(10, 6);
    // The next piece: the lower half of l2 now ends at the crossing and the upper half too, one click each.
    await settle();
    tool.hover(pointer(10, 5, onLine("l2", 10, 5)));
    expect(tool.prompt()).toBe("trimPick");
    s.store.undo();
    expect(s.now()).toEqual(before);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("trim: a line that nothing cuts says so at the pointer and is refused at the click", async () => {
    const s = await openWith(sketch(), realLink(engine));
    const { ctx, outcomes } = contextOf(s);
    const tool = new TrimTool(ctx);
    tool.hover(pointer(32, 20, onLine("l3", 32, 20)));
    await settle();
    tool.hover(pointer(32, 20, onLine("l3", 32, 20)));
    expect(tool.prompt()).toBe("trimNothing");
    await tool.down(pointer(32, 20, onLine("l3", 32, 20)));
    expect(outcomes[0]).toMatchObject({ ok: false, reason: "invalid", code: "trimNoCut" });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("extend: the pointer shows the stretch up to the line it meets, the click lengthens the nearer end onto it", async () => {
    const s = await openWith(sketch(), realLink(engine));
    const { ctx, outcomes } = contextOf(s);
    const tool = new ExtendTool(ctx);
    // l3 ends at (35, 20); its extension beyond the end meets l4 at (45, 20).
    tool.hover(pointer(34, 20, onLine("l3", 34, 20)));
    await settle();
    tool.hover(pointer(34, 20, onLine("l3", 34, 20)));
    expect(tool.prompt()).toBe("extendPick");
    expect(tool.preview()!.points).toEqual([[45, 20]]);
    await tool.down(pointer(34, 20, onLine("l3", 34, 20)));
    expect(outcomes).toEqual([{ ok: true }]);
    expect(s.editor.getView().status).toBe("solved");
    const end = endOf(s, "l3", "p2");
    expect(end[0]).toBeCloseTo(45, 6);
    expect(end[1]).toBeCloseTo(20, 6);
    expect(s.now().constraints.some((c) => c.kind === "pointOnCurve" && c.refs[1] === "l4")).toBe(true);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("break: the pointer shows the piece between the cuts, the click divides the line there, one undo step", async () => {
    const s = await openWith(sketch(), realLink(engine));
    const before = s.now();
    const { ctx, outcomes } = contextOf(s);
    const tool = new BreakTool(ctx);
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    await settle();
    tool.hover(pointer(15, 0, onLine("l1", 15, 0)));
    expect(tool.preview()!.points).toHaveLength(2);
    await tool.down(pointer(15, 0, onLine("l1", 15, 0)));
    expect(outcomes).toEqual([{ ok: true }]);
    expect(s.editor.getView().status).toBe("solved");
    expect(s.now().lines.filter((l) => l.id !== "l2" && l.id !== "l3" && l.id !== "l4")).toHaveLength(2);
    expect(s.now().constraints.some((c) => c.kind === "collinear")).toBe(true);
    s.store.undo();
    expect(s.now()).toEqual(before);
    expect(engine.schemaErrors).toEqual([]);
  });
});
