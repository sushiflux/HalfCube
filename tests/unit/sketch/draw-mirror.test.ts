// The mirror tool (screens/sketch/draw/mirror.ts): what was selected when it starts is mirrored, otherwise the user clicks the elements and
// then empty space; a click on a line that is not itself mirrored makes the mirror. The tool only hands sources and line to the editor.
import { describe, expect, it } from "vitest";
import mirror, { MirrorTool } from "../../../app/src/screens/sketch/draw/mirror.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { onLine, pointer, setup, shapeCalls } from "./relation-fixture.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

describe("the mirror tool module", () => {
  it("is registered in the create group, family relation, with its symbol, a pointer symbol and the key M of the HalfCube preset", () => {
    expect(drawToolOf("mirror")).toBe(mirror);
    expect(mirror).toMatchObject({ id: "mirror", glyph: "toolSketchMirror", draws: true, order: 90, repeatable: true, toolbar: { group: "create", family: "relation" } });
    expect(PRESETS.standard["sketch:mirror"]).toBe("M");
  });
});

describe("mirroring what was selected", () => {
  it("takes the selection as the sources, ignoring what cannot be copied, and asks for the line", () => {
    const { ctx } = setup(["l1", "p1", "k1", "@origin", "l2"]);
    const tool = new MirrorTool(ctx);
    expect(tool.highlight()).toEqual(["l1", "l2"]);
    expect(tool.prompt()).toBe("mirrorLine");
    expect(tool.inProgress()).toBe(true);
    // A set from the selection is final, no open step (Esc would leave the tool).
    expect(tool.hasOpenStep()).toBe(false);
  });

  it("makes the mirror with a click on a line and ends the tool", async () => {
    const { ctx, editor, done, runs } = setup(["l1", "l2"]);
    const tool = new MirrorTool(ctx);
    await tool.down(pointer(20, 3, onLine("l9", 20, 3)));
    expect(shapeCalls(editor)).toEqual([["mirror", { sources: ["l1", "l2"], axis: "l9" }]]);
    expect(runs).toEqual(["mirror"]);
    expect(done).toHaveBeenCalledOnce();
    expect(tool.inProgress()).toBe(false);
  });

  it("does not take a line that is mirrored itself, nor a click on empty space, nor a point, as the mirror line", async () => {
    const { ctx, editor, done } = setup(["l1", "l9"]);
    const tool = new MirrorTool(ctx);
    await tool.down(pointer(5, 0, onLine("l9")));
    await tool.down(pointer(50, 50));
    await tool.down(pointer(0, 0, { kind: "point", id: "p1" }));
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
  });

  it("shows the mirror image over the line under the pointer, and the line as a guide", () => {
    const { ctx } = setup(["l1"]);
    const tool = new MirrorTool(ctx);
    expect(tool.preview()).toBeNull();
    tool.hover(pointer(20, 3, onLine("l9")));
    const preview = tool.preview()!;
    expect(preview.lines).toEqual([{ a: [40, 0], b: [30, 0], construction: false }]);
    expect(preview.guides).toEqual([{ a: [20, -10], b: [20, 10] }]);
    tool.hover(pointer(5, 5));
    expect(tool.preview()).toBeNull();
  });

  it("mirrors a circle and a point in the preview", () => {
    const { ctx } = setup(["c1", "p1"]);
    const tool = new MirrorTool(ctx);
    // c1 is on p2 (10, 0), which is not an end point of any listed curve; p1 is listed itself.
    tool.hover(pointer(20, 0, onLine("l9")));
    const preview = tool.preview()!;
    expect(preview.circles).toEqual([{ c: [30, 0], r: 2, construction: false }]);
    expect(preview.points).toEqual([[40, 0]]);
  });

  it("holds a click back while an undo group is open", async () => {
    const { ctx, editor, done } = setup(["l1"]);
    const tool = new MirrorTool(ctx);
    const group = editor.beginGroup();
    await tool.down(pointer(20, 3, onLine("l9")));
    expect(shapeCalls(editor)).toEqual([]);
    expect(done).not.toHaveBeenCalled();
    expect(tool.inProgress()).toBe(true);
    group.close();
  });

  it("goes back to the start on reset and forgets the sources", () => {
    const { ctx } = setup(["l1"]);
    const tool = new MirrorTool(ctx);
    tool.reset();
    expect(tool.inProgress()).toBe(false);
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("mirrorChoose");
  });
});

describe("choosing the sources in the tool", () => {
  it("adds the elements that are clicked, takes one out with a second click, and goes on with a click on empty space", async () => {
    const { ctx, editor } = setup();
    const tool = new MirrorTool(ctx);
    expect(tool.prompt()).toBe("mirrorChoose");
    await tool.down(pointer(5, 0, onLine("l1")));
    await tool.down(pointer(10, 2, onLine("l2")));
    await tool.down(pointer(5, 5, onLine("l3")));
    await tool.down(pointer(10, 2, onLine("l2")));
    expect(tool.highlight()).toEqual(["l1", "l3"]);
    expect(tool.prompt()).toBe("mirrorChoose");
    await tool.down(pointer(30, 30));
    expect(tool.prompt()).toBe("mirrorLine");
    await tool.down(pointer(20, 0, onLine("l9")));
    expect(shapeCalls(editor)).toEqual([["mirror", { sources: ["l1", "l3"], axis: "l9" }]]);
  });

  it("leaves out an end point of a chosen line, a dimension and projected geometry, and ignores empty space while nothing is chosen", async () => {
    const { ctx } = setup();
    const tool = new MirrorTool(ctx);
    await tool.down(pointer(30, 30));
    expect(tool.prompt()).toBe("mirrorChoose");
    await tool.down(pointer(0, 0, { kind: "point", id: "p1" }));
    await tool.down(pointer(5, 0, onLine("l1")));
    await tool.down(pointer(0, 0, { kind: "dimension", id: "d1" }));
    await tool.down(pointer(0, 0, { kind: "line", id: "@edge:3", u: 0, v: 0 }));
    expect(tool.highlight()).toEqual(["l1"]);
  });
});

describe("Esc and the right mouse button (cancelStep): a final set is kept, a set being picked is taken back", () => {
  it("keeps a set from the selection: nothing is open, so cancelStep changes nothing and the tool still asks for the line", () => {
    const { ctx } = setup(["l1", "l2"]);
    const tool = new MirrorTool(ctx);
    expect(tool.hasOpenStep()).toBe(false);
    tool.cancelStep();
    expect(tool.highlight()).toEqual(["l1", "l2"]);
    expect(tool.prompt()).toBe("mirrorLine");
  });

  it("keeps a set closed by a click on empty space, and a click on a line still makes the mirror afterwards", async () => {
    const { ctx, editor } = setup();
    const tool = new MirrorTool(ctx);
    await tool.down(pointer(5, 0, onLine("l1")));
    expect(tool.hasOpenStep()).toBe(true);
    await tool.down(pointer(30, 30));
    expect(tool.hasOpenStep()).toBe(false);
    tool.cancelStep();
    expect(tool.highlight()).toEqual(["l1"]);
    await tool.down(pointer(20, 3, onLine("l9")));
    expect(shapeCalls(editor)).toEqual([["mirror", { sources: ["l1"], axis: "l9" }]]);
  });

  it("takes back a set that is still being picked", async () => {
    const { ctx } = setup();
    const tool = new MirrorTool(ctx);
    await tool.down(pointer(5, 0, onLine("l1")));
    await tool.down(pointer(10, 2, onLine("l2")));
    expect(tool.hasOpenStep()).toBe(true);
    tool.cancelStep();
    expect(tool.hasOpenStep()).toBe(false);
    expect(tool.highlight()).toEqual([]);
    expect(tool.prompt()).toBe("mirrorChoose");
  });
});
