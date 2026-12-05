// The commands of the parameter dialog: the note and the favourite mark of a parameter, a value of the model set from outside its step, and the
// request to open the dialog. Run through the real model layer against the stand-in engine (helpers.ts).
import { afterEach, describe, expect, it } from "vitest";
import { OPEN_PARAMETERS_EVENT, requestParametersDialog, type OpenParametersRequest } from "../../../app/src/commands/builtin-parameters.ts";
import type { Dimension, SketchFeature } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const dimsOf = (store: ReturnType<typeof setup>["store"], id: string) =>
  (store.getSnapshot().timeline.find((f) => f.id === id) as SketchFeature).sketch.constraints.filter((c): c is Dimension => "driving" in c);

describe("parameter.comment and parameter.favorite", () => {
  it("set the note and the mark, each one undo step, and the document keeps them", async () => {
    const { commands, store } = setup();
    const { parameter } = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "40" }));
    const before = undoDepth(store);
    okResult(await commands.run("parameter.comment", { id: parameter.id, comment: "Außenmaß" }));
    okResult(await commands.run("parameter.favorite", { id: parameter.id, favorite: true }));
    expect(store.getSnapshot().parameters[0]).toMatchObject({ comment: "Außenmaß", favorite: true });
    expect(undoDepth(store)).toBe(before + 2);
    okResult(await commands.run("edit.undo"));
    expect(store.getSnapshot().parameters[0]!.favorite).toBeUndefined();
    expect(store.getSnapshot().parameters[0]!.comment).toBe("Außenmaß");
  });

  it("refuse a note of more than 500 characters with the code tooLong, an unknown parameter, and a document without parameters", async () => {
    const { commands, store } = setup();
    expect(await commands.run("parameter.comment", { id: "q1", comment: "x" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_parameters" } } });
    const { parameter } = okResult<{ parameter: { id: string } }>(await commands.run("parameter.add", { name: "Breite", value: "40" }));
    const before = store.getSnapshot();
    expect(await commands.run("parameter.comment", { id: parameter.id, comment: "x".repeat(501) })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "comment", code: "tooLong" }] } },
    });
    expect(store.getSnapshot()).toBe(before);
    expect(await commands.run("parameter.favorite", { id: "q99", favorite: true })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "q99" } } });
  });
});

describe("parameter.setModelValue", () => {
  it("sets a dimension of a finished sketch from a formula over a parameter, in one undo step", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("parameter.add", { name: "Breite", value: "30" }));
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" }));
    okResult(await commands.run("sketch.finish"));
    const d0 = dimsOf(store, sketch)[0]!;
    const before = undoDepth(store);
    okResult(await commands.run("parameter.setModelValue", { slot: `dimension:${sketch}/${d0.id}`, value: "Breite * 2" }));
    expect(dimsOf(store, sketch)[0]!.value).toEqual({ value: 60, unit: "mm", expression: "Breite * 2" });
    expect(undoDepth(store)).toBe(before + 1);
  });

  it("is unavailable while a sketch is open, and answers a bad text and an unknown value with their reasons", async () => {
    const { commands, store } = setup();
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { plane: "xy" }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 0, y: 0 }, diameter: "40" }));
    const d0 = dimsOf(store, sketch)[0]!;
    const slot = `dimension:${sketch}/${d0.id}`;
    expect(await commands.run("parameter.setModelValue", { slot, value: "50" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
    okResult(await commands.run("sketch.finish"));
    expect(await commands.run("parameter.setModelValue", { slot, value: "abc" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("parameter.setModelValue", { slot: "dimension:f9/d9", value: "5" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("parameters.open", () => {
  const original = (globalThis as { window?: unknown }).window;
  afterEach(() => {
    if (original === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = original;
  });

  it("is unavailable when no window listens, and opens the dialog when one takes the request", async () => {
    const { commands } = setup();
    expect(requestParametersDialog()).toEqual({ ok: false, reason: "No main window is listening." });
    const target = new EventTarget();
    (globalThis as { window?: unknown }).window = target;
    expect(await commands.run("parameters.open", {})).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_window" } } });
    target.addEventListener(OPEN_PARAMETERS_EVENT, (event) => {
      (event as CustomEvent<OpenParametersRequest>).detail.handled = true;
    });
    okResult(await commands.run("parameters.open", {}));
  });

  it("passes on why a window refused", async () => {
    const { commands } = setup();
    const target = new EventTarget();
    (globalThis as { window?: unknown }).window = target;
    target.addEventListener(OPEN_PARAMETERS_EVENT, (event) => {
      (event as CustomEvent<OpenParametersRequest>).detail.refused = "A function is open: confirm or cancel it first.";
    });
    expect(await commands.run("parameters.open", {})).toMatchObject({ ok: false, error: { code: "unavailable", message: expect.stringContaining("confirm or cancel it first") } });
  });
});
