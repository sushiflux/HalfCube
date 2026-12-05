// A sketch whose numbers changed under its points (a dimension that follows a parameter) is shown as the solver has it, and every edit, drag
// and measurement starts from that sketch, not from the older points the document still holds: against the real native engine. Opening alone
// changes nothing in the document. Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mirrorLineSketch, mm, openWith, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

describeUnless(skipUnlessNativeRelease, "an edit starts from the sketch the user sees (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const at = (s: Opened, id: string): [number, number] => {
    const p = s.now().points.find((q) => q.id === id)!;
    return [p.x, p.y];
  };
  const viewAt = (editor: SketchEditorImpl, id: string): [number, number] => {
    const p = editor.getView().points.find((q) => q.id === id)!;
    return [p.x, p.y];
  };
  const near = (a: [number, number], b: [number, number]) => {
    expect(a[0]).toBeCloseTo(b[0], 6);
    expect(a[1]).toBeCloseTo(b[1], 6);
  };

  /** A free line whose length is the formula b (30 mm, then 40 mm): the document keeps the points of the 30 mm line. */
  async function changed() {
    const s = await openWith(mirrorLineSketch(), realLink(engine));
    addParameter(s.store, "b", "30 mm");
    expect(await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 40, y: 0 }, opts: { length: { value: 30, unit: "mm", expression: "b" } } })).toEqual({ ok: true });
    const line = s.now().lines.find((l) => l.id !== "l9")!;
    await s.editor.finish();
    expect(setParameterValue(s.store, s.store.getSnapshot().parameters.find((p) => p.name === "b")!.id, "40 mm")).toMatchObject({ ok: true });
    const before = s.store.getSnapshot();
    const editor = await SketchEditorImpl.open({ link: realLink(engine), store: s.store }, "f1", () => undefined);
    return { s, line, before, editor };
  }

  it("opening alone shows the solved line and changes nothing in the document", async () => {
    const { s, line, before, editor } = await changed();
    const [a, b] = [viewAt(editor, line.p1), viewAt(editor, line.p2)];
    expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(40, 6);
    // The document still holds the points of the 30 mm line, and it is the very same document: no edit, no undo step.
    expect(Math.hypot(at(s, line.p2)[0] - at(s, line.p1)[0], at(s, line.p2)[1] - at(s, line.p1)[1])).toBeCloseTo(30, 6);
    expect(s.store.getSnapshot()).toBe(before);
    await editor.finish();
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("dragging the whole line moves it as it is shown: both points by the same offset, the length stays 40", async () => {
    const { s, line, before, editor } = await changed();
    const [a, b] = [viewAt(editor, line.p1), viewAt(editor, line.p2)];
    const drag = editor.beginDrag([line.p1, line.p2]);
    drag.moveTo(a[0] + 10, a[1] + 7);
    expect(await drag.end()).toEqual({ ok: true });
    near(at(s, line.p1), [a[0] + 10, a[1] + 7]);
    near(at(s, line.p2), [b[0] + 10, b[1] + 7]);
    expect(s.store.getSnapshot()).not.toBe(before);
  });

  it("a line drawn from the end of the shown line, 10 mm long, is 10 mm long and moves nothing", async () => {
    const { s, line, editor } = await changed();
    const end = viewAt(editor, line.p2);
    const start = viewAt(editor, line.p1);
    expect(await editor.addShape("line", { a: { snap: line.p2 }, b: { x: end[0] + 10, y: end[1] }, opts: { length: mm(10) } })).toEqual({ ok: true });
    const added = s.now().lines.find((l) => l.id !== "l9" && l.id !== line.id)!;
    const [from, to] = [at(s, added.p1), at(s, added.p2)];
    expect(Math.hypot(to[0] - from[0], to[1] - from[1])).toBeCloseTo(10, 6);
    near(at(s, line.p1), start);
    near(at(s, line.p2), end);
  });

  it("a mirror of the shown line leaves the line where it is", async () => {
    const { s, line, editor } = await changed();
    const [a, b] = [viewAt(editor, line.p1), viewAt(editor, line.p2)];
    expect(await editor.addShape("mirror", { sources: [line.id], axis: "l9" })).toEqual({ ok: true });
    near(at(s, line.p1), a);
    near(at(s, line.p2), b);
    const copy = s.now().lines.find((l) => l.id !== "l9" && l.id !== line.id)!;
    near(at(s, copy.p1), [-a[0], a[1]]);
    near(at(s, copy.p2), [-b[0], b[1]]);
  });

  it("a dimension set between the shown line and the mirror line measures what is shown, and nothing moves", async () => {
    const { s, line, editor } = await changed();
    const [a, b] = [viewAt(editor, line.p1), viewAt(editor, line.p2)];
    const axis = viewAt(editor, "p8");
    expect(await editor.addDimension("distanceX", ["p8", line.p2], null, { x: (axis[0] + b[0]) / 2, y: 6 })).toEqual({ ok: true });
    const dimension = s.now().constraints.find((c) => c.kind === "distanceX")!;
    expect("value" in dimension && dimension.value.value).toBeCloseTo(b[0] - axis[0], 6);
    near(at(s, line.p1), a);
    near(at(s, line.p2), b);
  });

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
