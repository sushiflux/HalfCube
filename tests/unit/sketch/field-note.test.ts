// The field note of the modifying tools (Tool.fieldNote, screens/sketch/tool.ts) through the session: a value that reads fine but that the tool cannot use is
// handed to the overlay as a note (the refusal code with its numbers), live at every keystroke and every move of the pointer, separate from the error of a
// text that is no value; while it stands Enter does nothing (typed, with no field open, and the click that stands for Enter); the preview of the tool stays
// where it can be worked out; and the notice a tool sets after its step survives the return to selecting. Local stand-ins: the shared editor has no modify.
import { describe, expect, it } from "vitest";
import type { CurveOpsOutcome, EditOutcome } from "../../../app/src/model/index.ts";
import { catalogues, formatMessage, lookup } from "../../../app/src/i18n/core.ts";
import { fieldNoteOf } from "../../../app/src/screens/sketch/tool.ts";
import { Invalid } from "../../../app/src/model/sketch-shape.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import type { SketchHit } from "../../../app/src/viewport/sketch/types.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

class Editor extends FakeEditor {
  modifies: { id: string; input: Record<string, unknown> }[] = [];
  answer: CurveOpsOutcome<unknown> = { ok: false, reason: "engine", error: new Error("no answer prepared") };
  override modify = (id: string, input: unknown): Promise<EditOutcome> => {
    this.modifies.push({ id, input: input as Record<string, unknown> });
    return Promise.resolve({ ok: true });
  };
  override curveOps = (() => Promise.resolve(this.answer)) as never;
}

/** A layer that picks what the test says (the shared one picks lines and circles only). */
class Layer extends FakeLayer {
  hit: SketchHit | null = null;
  override pick(x: number, y: number, tolerancePx?: number): SketchHit | null {
    return this.hit ?? super.pick(x, y, tolerancePx);
  }
}

function started() {
  const editor = new Editor();
  // A 20 x 10 rectangle l1..l4 and an ellipse e1 above it.
  editor.seed({
    points: [["p1", 0, 0], ["p2", 20, 0], ["p3", 20, 10], ["p4", 0, 10]],
    lines: [["l1", "p1", "p2"], ["l2", "p2", "p3"], ["l3", "p3", "p4"], ["l4", "p4", "p1"]],
  });
  editor.view.points.push({ id: "c", x: 0, y: 40, state: "under" }, { id: "ma", x: 20, y: 40, state: "under" }, { id: "mi", x: 0, y: 50, state: "under" });
  editor.view.ellipses.push({ id: "e1", center: "c", majorEnd: "ma", minorEnd: "mi", construction: false, state: "under" });
  const layer = new Layer(editor);
  const session = new SketchSession({
    editor,
    layer,
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => Promise.resolve("cancel"),
    decimalComma: false,
  });
  session.setTool("offset");
  return { session, editor, layer };
}

const field = (session: SketchSession) => session.getState().typed!.fields[0]!;

/** Picks the bottom line and moves the pointer inside the rectangle, where the start distance of 10 mm does not fit. */
async function pickedInside() {
  const s = started();
  const [x, y] = px(10, 0);
  s.session.pointerMove(x, y, false);
  await s.session.pointerDown(x, y, false);
  const [ix, iy] = px(10, 4);
  s.session.pointerMove(ix, iy, false);
  return s;
}

describe("the note of a field through the session", () => {
  it("is there from the start value on, with the code, and not as an error of the text", async () => {
    const { session, layer } = await pickedInside();
    expect(field(session)).toMatchObject({ id: "offsetDistance", error: null, note: { code: "offsetTooLarge" }, locked: false });
    // The overlay draws the field and its dimension in red; the field keeps its place and its value.
    expect(layer.preview?.live?.[0]).toMatchObject({ id: "offsetDistance", tone: "invalid" });
    expect(layer.preview?.lines ?? []).toEqual([]);
  });

  it("follows every keystroke and goes when the value fits, and the preview comes back with it", async () => {
    const { session, layer } = await pickedInside();
    const seen: unknown[] = [];
    for (const text of ["6", "5", "4", "3", "0"]) {
      session.setTyped("offsetDistance", text);
      const f = field(session);
      seen.push([text, f.note?.code ?? null, f.error ? "text" : null]);
    }
    // 5 mm is exactly the rectangle's half height: the copies vanish, still too large. 4 and 3 fit. 0 is no distance: the text error, never both.
    expect(seen).toEqual([["6", "offsetTooLarge", null], ["5", "offsetTooLarge", null], ["4", null, null], ["3", null, null], ["0", null, "text"]]);
    session.setTyped("offsetDistance", "3");
    expect(layer.preview?.lines ?? []).toHaveLength(4);
    expect(layer.preview?.live?.[0]).toMatchObject({ tone: "active" });
  });

  it("follows the pointer across the curve", async () => {
    const { session } = await pickedInside();
    expect(field(session).note).not.toBeNull();
    const [ox, oy] = px(10, -4);
    session.pointerMove(ox, oy, false);
    expect(field(session).note).toBeNull();
  });

  it("blocks Enter in the field and the click that stands for it, and lets them through when the value fits", async () => {
    const { session, editor } = await pickedInside();
    session.setTyped("offsetDistance", "6");
    await session.commitTyped();
    const [cx, cy] = px(10, 4);
    await session.pointerDown(cx, cy, false);
    expect(editor.modifies).toEqual([]);
    expect(session.getState().typed!.fields[0]!.note).not.toBeNull();
    session.setTyped("offsetDistance", "4");
    await session.commitTyped();
    expect(editor.modifies).toHaveLength(1);
    expect(editor.modifies[0]!.input).toMatchObject({ distance: { value: 4, unit: "mm" } });
  });

  it("uses up Enter with no field open while the start value is red, and makes the offset when it is not", async () => {
    const red = await pickedInside();
    expect(red.session.key({ key: "Enter", ctrl: false, alt: false, meta: false, shift: false })).toBe(true);
    await Promise.resolve();
    expect(red.editor.modifies).toEqual([]);
    const fits = started();
    const [x, y] = px(10, 0);
    fits.session.pointerMove(x, y, false);
    await fits.session.pointerDown(x, y, false);
    const [ox, oy] = px(10, -4);
    fits.session.pointerMove(ox, oy, false);
    expect(fits.session.key({ key: "Enter", ctrl: false, alt: false, meta: false, shift: false })).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(fits.editor.modifies).toHaveLength(1);
  });
});

describe("fieldNoteOf", () => {
  it("takes the code and the numbers of a refusal, and nothing from a refusal without a code", () => {
    expect(fieldNoteOf(new Invalid("Too large.", "offsetTooLarge"))).toEqual({ code: "offsetTooLarge" });
    expect(fieldNoteOf(new Invalid("Few.", "splineFewFit", { min: 3, got: 2 }))).toEqual({ code: "splineFewFit", params: { min: 3, got: 2 } });
    expect(fieldNoteOf(new Invalid("No code."))).toBeNull();
  });
});

describe("the notice after a step", () => {
  const fit = { degree: 3, poles: [{ x: 23, y: 40 }, { x: 0, y: 53 }, { x: -23, y: 40 }], knots: [0, 1], mults: [4, 4], maxError: 0.0005 };

  it("stays in the status line after the tool went back to selecting", async () => {
    const { session, editor, layer } = started();
    editor.answer = { ok: true, value: fit };
    layer.hit = { kind: "ellipse", id: "e1", u: 20, v: 40 };
    const [x, y] = px(20, 40);
    session.pointerMove(x, y, false);
    await session.pointerDown(x, y, false);
    layer.hit = null;
    expect(session.getState().prompt).toBe("offsetApprox");
    const [ox, oy] = px(30, 40);
    session.pointerMove(ox, oy, false);
    expect(session.key({ key: "Enter", ctrl: false, alt: false, meta: false, shift: false })).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(editor.modifies).toHaveLength(1);
    expect(session.getState()).toMatchObject({ tool: "select", notice: "approxNotLinked" });
  });

  it("has its text in both languages", () => {
    const t = (language: "de" | "en") => formatMessage(lookup(catalogues[language], "sketch.notice.approxNotLinked"));
    expect(t("de")).toMatch(/Näherung/);
    expect(t("en")).toMatch(/approximation/);
  });
});
