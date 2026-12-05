// What the tests of the copy tools (mirror, rectangular and circular pattern) share: a fake editor holding a rectangle and a vertical line,
// a tool context with a given selection, and pointers. The fakes of fakes.ts are used as they are.
import { vi } from "vitest";
import type { Pointer, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

export const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });
export const onLine = (id: string, u = 0, v = 0): SketchHit => ({ kind: "line", id, u, v });

/** A rectangle l1..l4 from (0, 0) to (10, 5) and a vertical line l9 at x = 20. */
export function setup(selection: readonly string[] = []) {
  const editor = new FakeEditor();
  editor.seed({
    points: [["p1", 0, 0], ["p2", 10, 0], ["p3", 10, 5], ["p4", 0, 5], ["p8", 20, -10], ["p9", 20, 10]],
    lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"], ["l3", "p3", "p4"], ["l4", "p4", "p1"], ["l9", "p8", "p9"]],
    circles: [["c1", "p2", 2]],
  });
  const done = vi.fn<() => void>();
  const runs: string[] = [];
  const ctx: ToolContext = {
    view: () => editor.getView(),
    editor,
    run: (action, call) => {
      runs.push(action.kind);
      return call();
    },
    done,
    selection: () => selection,
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: () => undefined,
    pxPerMm: () => PX_PER_MM,
  };
  return { editor, ctx, done, runs };
}

/** The recorded addShape calls of the editor. */
export const shapeCalls = (editor: FakeEditor) => editor.calls.filter((c) => c.name === "addShape").map((c) => c.args);
