// The set-up the tests of the curve tools share: a fake editor, a tool context that runs every edit at once, and pointers on the 10 px per mm
// map of the fake layer. (A helper file, not a test.)
import { vi } from "vitest";
import type { EditAction, Pointer, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM } from "./fakes.ts";

export const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });

export function setup() {
  const editor = new FakeEditor();
  editor.seed({ points: [["p1", 5, 5]] });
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
  /** The shapes the editor was asked for, as [shape id, input]. */
  const shapes = () => editor.calls.filter((c) => c.name === "addShape").map((c) => c.args as [string, Record<string, unknown>]);
  return { editor, ctx, done, actions, shapes };
}
