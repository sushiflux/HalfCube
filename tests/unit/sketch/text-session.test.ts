// The text tool inside the session, driven the way the page drives it: pointer positions in, the dialog's typing through the tool, the layer's
// preview out. What is new in the session for it: `activeTool` (the window finds the tool that has a dialog) and `refresh()` (the typing in
// the dialog draws the preview again), and Esc, the right mouse button and tool changes close the dialog like they close every open thing.
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TextTool } from "../../../app/src/screens/sketch/draw/text.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

beforeAll(() => registerShippedFonts());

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

async function click(u: number, v: number): Promise<void> {
  const [x, y] = px(u, v);
  session.pointerMove(x, y);
  await session.pointerDown(x, y);
  await session.pointerUp(x, y);
}

const tool = (): TextTool => {
  const t = session.activeTool;
  if (!(t instanceof TextTool)) throw new Error("The text tool is not the active tool.");
  return t;
};
const key = (k: string) => session.key({ key: k, ctrl: false, alt: false, meta: false, shift: false });

describe("the text tool in the session", () => {
  it("is the active tool once chosen, asks for the start of the baseline and has no key of its own", () => {
    expect(session.activeTool.id).toBe("select");
    session.setTool("text");
    expect(tool().id).toBe("text");
    expect(session.getState()).toMatchObject({ tool: "text", prompt: "textPlace", inProgress: false });
    // No letter starts it: the letters of the other tools still do their own things.
    expect(key("T")).toBe(false);
    expect(session.getState().tool).toBe("text");
  });

  it("a click opens the dialog (the tool is in progress, the prompt asks for the text) and shows the point in the preview", async () => {
    session.setTool("text");
    await click(10, 20);
    expect(session.getState()).toMatchObject({ prompt: "textForm", inProgress: true });
    expect(layer.preview?.points).toEqual([[10, 20]]);
    expect(layer.preview?.polylines).toBeUndefined();
  });

  it("refresh() draws the letters into the preview after the dialog typed them, and again when something else about them changed", async () => {
    session.setTool("text");
    await click(10, 20);
    tool().setText("Hallo");
    // Typing alone does not reach the layer: the dialog tells the session with refresh().
    expect(layer.preview?.polylines).toBeUndefined();
    session.refresh();
    const first = layer.preview!.polylines!;
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((l) => l.closed === true)).toBe(true);
    tool().setText("Hallo Welt");
    session.refresh();
    expect(layer.preview!.polylines!.length).toBeGreaterThan(first.length);
    tool().setText("漢");
    session.refresh();
    expect(layer.preview?.polylines).toBeUndefined();
    expect(layer.preview?.points).toEqual([[10, 20]]);
  });

  it("refresh() tells the listeners (the dialog is drawn again)", async () => {
    session.setTool("text");
    await click(1, 1);
    let heard = 0;
    session.subscribe(() => (heard += 1));
    session.refresh();
    expect(heard).toBe(1);
  });

  it("Esc closes the dialog and keeps the tool, a second Esc leaves the tool; the right mouse button closes it and never leaves the tool", async () => {
    session.setTool("text");
    await click(10, 20);
    tool().setText("Hallo");
    expect(key("Escape")).toBe(true);
    expect(session.getState()).toMatchObject({ tool: "text", inProgress: false, prompt: "textPlace" });
    expect(layer.preview).toBeNull();
    await click(10, 20);
    expect(session.cancelOpen()).toBe(true);
    expect(session.getState()).toMatchObject({ tool: "text", inProgress: false });
    expect(session.cancelOpen()).toBe(false);
    expect(key("Escape")).toBe(true);
    expect(session.getState().tool).toBe("select");
  });

  it("OK makes one text through the editor, in one undo step, and the select tool takes over", async () => {
    session.setTool("text");
    await click(10, 20);
    tool().setText("Hallo");
    session.refresh();
    const done = tool().confirm();
    session.refresh();
    await done;
    const added = editor.calls.filter((c) => c.name === "addShape");
    expect(added).toHaveLength(1);
    expect(added[0]!.args[0]).toBe("text");
    expect(editor.undoSteps).toBe(1);
    expect(session.getState().tool).toBe("select");
    expect(layer.preview).toBeNull();
  });

  it("choosing another tool while the dialog is open throws the text away", async () => {
    session.setTool("text");
    await click(10, 20);
    tool().setText("Hallo");
    session.setTool("line");
    expect(session.getState().tool).toBe("line");
    expect(editor.calls.filter((c) => c.name === "addShape")).toEqual([]);
    session.setTool("text");
    expect(tool().form.text).toBe("");
  });

  it("a drag from the first press sets the direction and a refresh shows the turned letters", async () => {
    session.setTool("text");
    const [x0, y0] = px(0, 0);
    const [x1, y1] = px(0, 30);
    session.pointerMove(x0, y0);
    await session.pointerDown(x0, y0);
    session.pointerMove(x1, y1);
    await session.pointerUp(x1, y1);
    expect(tool().direction).toBe(90);
    tool().setText("H");
    session.refresh();
    const xs = layer.preview!.polylines!.flatMap((l) => l.points.map((p) => p[0]));
    // Turned by 90 degrees the letter stands to the left of the baseline: no x above the anchor.
    expect(Math.max(...xs)).toBeLessThanOrEqual(1e-9);
    expect(Math.min(...xs)).toBeLessThan(-1);
  });
});
