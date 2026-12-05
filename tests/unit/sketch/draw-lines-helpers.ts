// Shared set-up of the tests of the line, rectangle and circle tools: a pointer that is where the test says and may
// lie on a curve, a tool context on the fake editor that records what the tool asked the editor to do and which action it ran, and the
// triangle of three lines that the tangent circle tests draw on.
import { vi } from "vitest";
import type { Quantity } from "../../../app/src/document/types.ts";
import type { DrawToolModule, EditAction, Pointer, Tool, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

/** A pointer at the sketch point (u, v), on a curve when `hit` says so. */
export const at = (u: number, v: number, hit: Pointer["hit"] = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });

/** A pointer on the line, circle or arc of that id at the sketch point (u, v). */
export const onCurve = (kind: "line" | "circle" | "arc", id: string, u: number, v: number): Pointer => at(u, v, { kind, id, u, v });

export interface Rig {
  editor: FakeEditor;
  ctx: ToolContext;
  /** The actions the tool ran through ctx.run, in order. */
  actions: EditAction[];
  done: ReturnType<typeof vi.fn<() => void>>;
}

/** A tool context on a fake editor; the editor accepts every shape unless a test makes it refuse. */
export function rig(seed?: Parameters<FakeEditor["seed"]>[0]): Rig {
  const editor = new FakeEditor();
  if (seed) editor.seed(seed);
  const actions: EditAction[] = [];
  const done = vi.fn<() => void>();
  const ctx: ToolContext = {
    view: () => editor.getView(),
    editor,
    run: (action, call) => {
      actions.push(action);
      return call();
    },
    done,
    selection: () => [],
    setSelection: () => undefined,
    editDimension: () => undefined,
    notify: () => undefined,
    pxPerMm: () => PX_PER_MM,
  };
  return { editor, ctx, actions, done };
}

/** The shapes the fake editor was asked to add: [shape id, input]. */
export const shapesAdded = (editor: FakeEditor): [string, unknown][] => editor.calls.filter((c) => c.name === "addShape").map((c) => c.args as [string, unknown]);

/** The tool of a module, made on a rig. */
export function toolOf<T extends Tool>(module: DrawToolModule, r: Rig): T {
  return module.create(r.ctx) as T;
}

export const mmOf = (value: number): Quantity => ({ value, unit: "mm" });

/** The triangle (0,0) (100,0) (30,80) as three lines l1, l2, l3 (a reference triangle). */
export const TRIANGLE = {
  points: [
    ["p1", 0, 0],
    ["p2", 100, 0],
    ["p3", 30, 80],
  ] as [string, number, number][],
  lines: [
    ["l1", "p1", "p2"],
    ["l2", "p2", "p3"],
    ["l3", "p3", "p1"],
  ] as [string, string, string][],
};
