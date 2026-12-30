// Ending the chain (Esc, right-click) while the engine still makes a segment: the segment stays, and the chain does not come back.
import { describe, expect, it } from "vitest";
import type { LineTool } from "../../../app/src/screens/sketch/draw/line.ts";
import { harness, pointer } from "./arc-harness.ts";

const setup = () => harness<LineTool>("line");

/** Holds back the answer of an editor call until `release` is called. */
function hold(h: ReturnType<typeof setup>, name: "addLine" | "addShape") {
  let release = (): void => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const editor = h.editor as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const real = editor[name]!.bind(h.editor);
  editor[name] = async (...args) => {
    const outcome = await real(...args);
    await gate;
    return outcome;
  };
  return () => release();
}

describe("the line tool ended while a segment is being made", () => {
  it("keeps the line and does not go on from its end", async () => {
    const h = setup();
    await h.click(0, 0);
    const release = hold(h, "addLine");
    const pending = h.click(20, 0);
    h.tool.reset();
    release();
    await pending;
    expect(h.editor.view.lines).toHaveLength(1);
    expect(h.tool.inProgress()).toBe(false);
  });

  it("does not go on from a tangent arc either", async () => {
    const h = setup();
    await h.click(0, 0);
    await h.click(20, 0);
    const record = h.editor.addShape.bind(h.editor);
    h.editor.addShape = async (id, input) => {
      const outcome = await record(id, input);
      const i = input as { start: { snap?: string }; end: { snap?: string } };
      h.editor.view.points.push({ id: "pc", x: 20, y: 10, state: "under" }, { id: "pe", x: 30, y: 10, state: "under" });
      h.editor.view.arcs.push({ id: "r60", center: "pc", start: i.start.snap ?? "pe", end: i.end.snap ?? "pe", construction: false, state: "under" });
      return outcome;
    };
    const release = hold(h, "addShape");
    h.tool.hover(pointer(20, 0));
    await h.tool.down(pointer(20, 0));
    h.tool.hover(pointer(30, 10));
    const pending = h.tool.up(pointer(30, 10));
    h.tool.reset();
    release();
    await pending;
    expect(h.editor.view.arcs).toHaveLength(1);
    expect(h.tool.inProgress()).toBe(false);
  });
});
