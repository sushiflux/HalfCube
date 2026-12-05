// The square pointer as the session reports it: shown only while a drawing tool is active and the pointer is over the bare view,
// centred on the snapped point (origin, point, curve, direction).
import { beforeEach, describe, expect, it } from "vitest";
import { glyphData } from "../../../app/src/ui/glyph-data.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { drawToolGlyph } from "../../../app/src/screens/sketch/tools.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

let editor: FakeEditor;
let layer: FakeLayer;
let session: SketchSession;

beforeEach(() => {
  editor = new FakeEditor();
  layer = new FakeLayer(editor);
  session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => Promise.resolve("cancel"),
    decimalComma: false,
  });
});

const move = (u: number, v: number, dx = 0, dy = 0): void => {
  const [x, y] = px(u, v);
  session.pointerMove(x + dx, y + dy);
};
const click = async (u: number, v: number): Promise<void> => {
  const [x, y] = px(u, v);
  session.pointerMove(x, y);
  await session.pointerDown(x, y);
  await session.pointerUp(x, y);
};
const type = (k: string): boolean => session.key({ key: k, ctrl: false, alt: false, meta: false, shift: false });
const pointer = () => session.getState().cursor;

describe("when the square shows", () => {
  it("not with the select tool, not with the dimension tool, not before the pointer moved", () => {
    expect(pointer()).toBeNull();
    move(5, 5);
    expect(pointer()).toBeNull();
    session.setTool("dimension");
    move(5, 5);
    expect(pointer()).toBeNull();
  });

  it.each(["line", "rectangle", "circle"] as const)("with the %s tool, on the pointer while nothing snaps", (tool) => {
    session.setTool(tool);
    expect(pointer()).toBeNull();
    move(5, 5, 3, 4);
    expect(pointer()).toMatchObject({ snapped: false });
    expect(pointer()!.at[0]).toBeCloseTo(5.3, 6);
    expect(pointer()!.at[1]).toBeCloseTo(4.6, 6);
  });

  it("is gone when the pointer leaves the view or moves onto the palette and the bars (clearHover)", () => {
    session.setTool("line");
    move(5, 5, 20, 20);
    expect(pointer()).not.toBeNull();
    session.clearHover();
    expect(pointer()).toBeNull();
    move(6, 6, 20, 20);
    expect(pointer()).not.toBeNull();
  });

  it("a tool chosen while the pointer rests over the view shows the square at once", () => {
    move(5, 5, 20, 20);
    expect(pointer()).toBeNull();
    session.setTool("rectangle");
    expect(pointer()).toMatchObject({ snapped: false });
    session.setTool("select");
    expect(pointer()).toBeNull();
  });

  it("is gone again after the rectangle is finished (the select tool takes over)", async () => {
    session.setTool("rectangle");
    await click(0, 0);
    await click(10, 10);
    expect(session.getState().tool).toBe("select");
    expect(pointer()).toBeNull();
  });
});

describe("the centre", () => {
  it("sits exactly on the origin while the pointer is a few pixels beside it", () => {
    session.setTool("line");
    move(0, 0, 3, -4);
    expect(pointer()).toMatchObject({ at: [0, 0], snapped: true });
  });

  it("sits on an existing point and on a curve", async () => {
    session.setTool("line");
    await click(10, 30);
    await click(10, 50);
    session.setTool("line");
    move(10, 50, 3, 0);
    expect(pointer()).toMatchObject({ at: [10, 50], snapped: true });
    // On the line between (10,30) and (10,50), 2 px beside it.
    move(10, 40, 2, 0);
    expect(pointer()).toMatchObject({ snapped: true });
    expect(pointer()!.at[0]).toBeCloseTo(10, 6);
    expect(pointer()!.at[1]).toBeCloseTo(40, 6);
  });

  it("sits on the horizontal through the line's start when the end is taken as horizontal", async () => {
    session.setTool("line");
    await click(20, 20);
    move(40, 20, 0, 4);
    expect(pointer()).toMatchObject({ at: [40, 20], snapped: true });
    // Far from the direction: free again, on the pointer.
    move(40, 20, 0, 40);
    expect(pointer()).toMatchObject({ snapped: false });
  });

  it("is not moved by typed values: it follows the mouse", async () => {
    session.setTool("line");
    await click(20, 20);
    move(40, 30);
    expect(type("5")).toBe(true);
    expect(session.getState().typed?.typing).toBe(true);
    expect(pointer()).toMatchObject({ at: [40, 30], snapped: false });
  });
});

describe("the tool symbol", () => {
  it("is the toolbar icon of every drawing tool, from our own glyph set (the tool* symbols, never a general UI icon)", () => {
    const drawing = drawTools.filter((m) => m.draws);
    expect(drawing.map((m) => m.id)).toEqual(expect.arrayContaining(["line", "rectangle", "circle"]));
    expect(Object.keys(drawToolGlyph).sort()).toEqual(drawing.map((m) => m.id).sort());
    for (const module of drawing) {
      expect(drawToolGlyph[module.id]).toBe(module.glyph);
      expect(module.glyph, `the symbol of the ${module.id} tool`).toMatch(/^tool[A-Z]/);
      expect(glyphData[module.glyph].length).toBeGreaterThan(0);
    }
  });

  it("is absent for the select, dimension and constraint tools, which show no pointer square at all", () => {
    for (const tool of ["select", "dimension", "coincident", "horizontal", "fix"] as const) {
      expect(drawToolGlyph[tool]).toBeUndefined();
      session.setTool(tool);
      move(5, 5, 20, 20);
      expect(pointer()).toBeNull();
    }
  });

  it.each(["line", "rectangle", "circle"] as const)("the state carries the %s tool next to the pointer, so the symbol follows the active tool", (tool) => {
    session.setTool(tool);
    move(5, 5, 20, 20);
    expect(session.getState().tool).toBe(tool);
    expect(pointer()).not.toBeNull();
  });
});
