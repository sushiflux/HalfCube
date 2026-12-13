// The display checkboxes of the palette in the session: what a checkbox hides is taken out of the selection (the selection is session state),
// and the sketch itself is not touched: no edit call, so no undo step and no change of the document.
import { describe, expect, it } from "vitest";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { layerDisplayOf, SHOWN_ALL, SHOWN_ROWS, shownOf, withShown, type SketchShownKey } from "../../../app/src/screens/sketch/display-model.ts";
import type { SketchLayerOptions } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, FakeLayer } from "./fakes.ts";

/** A layer that says which ids the display leaves out, like the real one does. */
class HidingLayer extends FakeLayer {
  hidden = new Set<string>();
  hiddenIds(): ReadonlySet<string> {
    return this.hidden;
  }
}

const baseOptions: SketchLayerOptions = { highlight: "band", colour: "green", showConstraints: true, showDimensions: true };

function start() {
  const editor = new FakeEditor();
  editor.seed({ points: [["p1", 0, 0], ["p2", 10, 0], ["p3", 20, 20]], lines: [["l1", "p1", "p2"]] });
  const layer = new HidingLayer(editor);
  const session = new SketchSession({ editor, layer, options: baseOptions, reject: () => Promise.resolve("cancel"), decimalComma: false });
  return { editor, layer, session };
}

describe("a display checkbox and the selection", () => {
  it("takes what is hidden out of the selection and keeps the rest", () => {
    const { layer, session } = start();
    session.select(["l1", "p3", "p1"]);
    layer.hidden = new Set(["l1", "p1"]);
    session.setOptions({ ...baseOptions, showHelpers: false });
    expect(session.getState().selection).toEqual(["p3"]);
    expect(layer.options?.showHelpers).toBe(false);
  });

  it("leaves the selection alone when nothing selected is hidden", () => {
    const { layer, session } = start();
    session.select(["l1"]);
    layer.hidden = new Set(["p3"]);
    session.setOptions({ ...baseOptions, showPoints: false });
    expect(session.getState().selection).toEqual(["l1"]);
  });

  it("makes no edit: the document and the undo steps stay as they are", () => {
    const { editor, layer, session } = start();
    const before = editor.calls.length;
    session.select(["l1"]);
    layer.hidden = new Set(["l1"]);
    session.setOptions({ ...baseOptions, showHelpers: false, showPoints: false, showProfile: false, showProjected: false });
    session.setOptions({ ...baseOptions });
    expect(editor.calls.length).toBe(before);
  });

  it("works with a layer that does not know hiddenIds (the optional member)", () => {
    const editor = new FakeEditor();
    const layer = new FakeLayer(editor);
    const session = new SketchSession({ editor, layer, options: baseOptions, reject: () => Promise.resolve("cancel"), decimalComma: false });
    session.select(["p1"]);
    session.setOptions({ ...baseOptions, showPoints: false });
    expect(session.getState().selection).toEqual(["p1"]);
  });
});

describe("the choice of the display checkboxes (display-model.ts)", () => {
  const keys: SketchShownKey[] = ["constraints", "dimensions", "profile", "points", "helpers", "projected"];

  it("has the six rows in the order of the palette, each once, with its own test id", () => {
    expect(SHOWN_ROWS.map((r) => r.key)).toEqual(keys);
    expect(new Set(SHOWN_ROWS.map((r) => r.testId)).size).toBe(6);
    expect(SHOWN_ROWS.map((r) => r.testId)).toEqual(["show-constraints", "show-dimensions", "show-profile", "show-points", "show-helpers", "show-projected"]);
  });

  it("starts with everything on", () => {
    for (const key of keys) expect(SHOWN_ALL[key]).toBe(true);
  });

  it("changes one checkbox at a time and returns the same object when nothing changes", () => {
    expect(withShown(SHOWN_ALL, "points", true)).toBe(SHOWN_ALL);
    const off = withShown(SHOWN_ALL, "points", false);
    expect(off).toEqual({ ...SHOWN_ALL, points: false });
    expect(SHOWN_ALL.points).toBe(true);
  });

  it("maps onto the options of the layer and back, one member each", () => {
    for (const key of keys) {
      const shown = withShown(SHOWN_ALL, key, false);
      const members = layerDisplayOf(shown);
      expect(Object.values(members).filter((v) => !v)).toHaveLength(1);
      expect(shownOf({ highlight: "band", colour: "green", ...members })).toEqual(shown);
    }
  });
});
