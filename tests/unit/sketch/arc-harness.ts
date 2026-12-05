// Shared by the tests of the arc, polygon and slot tools: a tool built on a fake editor, pointer events in sketch coordinates, and what the
// tool sent to the editor (the shape input of every addShape call). The fake editor is the shared one (fakes.ts); arcs and ellipses the test
// needs in the view are pushed into editor.view directly.
import { vi } from "vitest";
import type { SketchArcView } from "../../../app/src/model/editors.ts";
import type { DrawToolId, Pointer, Tool, ToolContext } from "../../../app/src/screens/sketch/tool.ts";
import { createTool } from "../../../app/src/screens/sketch/tools.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, PX_PER_MM, type Call } from "./fakes.ts";

export const pointer = (u: number, v: number, hit: SketchHit | null = null): Pointer => ({ x: u * PX_PER_MM, y: -v * PX_PER_MM, at: [u, v], hit, shift: false });

export interface Harness<T extends Tool> {
  tool: T;
  editor: FakeEditor;
  ctx: ToolContext;
  done: ReturnType<typeof vi.fn<() => void>>;
  /** The actions the tool ran through ctx.run, in order. */
  actions: unknown[];
  /** The calls of addShape: [shape id, input]. */
  shapes(): [string, Record<string, unknown>][];
  click(u: number, v: number, hit?: SketchHit | null): Promise<void>;
  move(u: number, v: number): void;
}

/** A tool of the registry on a fresh fake editor. seed: points, lines and circles in the view before the tool starts. */
export function harness<T extends Tool>(id: DrawToolId, seed?: Parameters<FakeEditor["seed"]>[0], options: { refuse?: boolean } = {}): Harness<T> {
  const editor = new FakeEditor();
  if (seed) editor.seed(seed);
  if (options.refuse) editor.refuse = (name) => (name === "addShape" ? { ok: false, reason: "invalid", message: "Refused for the test." } : undefined);
  const done = vi.fn<() => void>();
  const actions: unknown[] = [];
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
  const tool = createTool(id, ctx) as T;
  return {
    tool,
    editor,
    ctx,
    done,
    actions,
    shapes: () => editor.calls.filter((c: Call) => c.name === "addShape").map((c) => c.args as [string, Record<string, unknown>]),
    async click(u, v, hit = null) {
      const p = pointer(u, v, hit);
      tool.hover(p);
      await tool.down(p);
      await tool.up(p);
    },
    move(u, v) {
      tool.hover(pointer(u, v));
    },
  };
}

/** An arc of the view (ids of its points are given by the caller, who also seeds the points). */
export const viewArc = (id: string, center: string, start: string, end: string): SketchArcView => ({ id, center, start, end, construction: false, state: "under" });

/** A point of the view hit by a click: the pointer lies on it. */
export const onPoint = (id: string): SketchHit => ({ kind: "point", id });
