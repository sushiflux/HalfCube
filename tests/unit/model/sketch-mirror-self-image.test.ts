// Mirroring what lies on its own mirror image (model/sketch-relations.ts, ownMirrorImage): a line across the mirror line, a symmetric arc, an
// ellipse whose major axis is across the mirror line, a symmetric spline or conic. Such a curve gets no copy and no symmetric constraint; the
// copy would lie exactly on the source and the solver would have the same curve twice. Also the refusal to mirror the copy of a pattern, in
// the words of the language of the interface, and the full-turn border of a circular pattern.
import { describe, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { circularInstances, circularStep, copyGroups, FULL_TURN_TOLERANCE_RAD } from "../../../app/src/model/sketch-relations.ts";
import type { Rejection } from "../../../app/src/screens/sketch/session.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import { FakeEditor } from "../sketch/fakes.ts";
import { addFitSpline, mirrorLineSketch, mm, openWith, type Opened } from "./copy-fixture.ts";

const open = (): Promise<Opened> => openWith(mirrorLineSketch());
const symmetrics = (s: Opened) => s.now().constraints.filter((c) => c.kind === "symmetric");
const nearly = (n: number) => expect.closeTo(n, 9);

describe("a curve that is its own mirror image gets no copy and no constraint", () => {
  it("a line across the mirror line (its ends swap)", async () => {
    const s = await open();
    await s.editor.addShape("line", { a: { x: -10, y: 5 }, b: { x: 10, y: 5 } });
    const line = s.now().lines.find((l) => l.id !== "l9")!.id;
    expect(await s.editor.addShape("mirror", { sources: [line], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("its own mirror image") });
    expect(s.now().lines).toHaveLength(2);
    expect(symmetrics(s)).toEqual([]);
  });

  it("the others chosen with it are mirrored as usual", async () => {
    const s = await open();
    await s.editor.addShape("line", { a: { x: -10, y: 5 }, b: { x: 10, y: 5 } });
    await s.editor.addShape("line", { a: { x: 20, y: 0 }, b: { x: 30, y: 8 } });
    const [across, side] = s.now().lines.filter((l) => l.id !== "l9").map((l) => l.id);
    expect(await s.editor.addShape("mirror", { sources: [across!, side!], axis: "l9" })).toEqual({ ok: true });
    expect(s.now().lines).toHaveLength(4);
    expect(symmetrics(s).map((c) => c.refs[0])).toEqual([side]);
  });

  it("a line that is only nearly across the mirror line has a copy; one within a micrometre does not", async () => {
    const s = await open();
    await s.editor.addShape("line", { a: { x: -10, y: 5 }, b: { x: 10.0001, y: 5 } });
    const near = s.now().lines.find((l) => l.id !== "l9")!.id;
    expect(await s.editor.addShape("mirror", { sources: [near], axis: "l9" })).toEqual({ ok: true });
    const t = await open();
    await t.editor.addShape("line", { a: { x: -10, y: 5 }, b: { x: 10 + 1e-7, y: 5 } });
    const close = t.now().lines.find((l) => l.id !== "l9")!.id;
    expect(await t.editor.addShape("mirror", { sources: [close], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("an arc that is symmetric about the mirror line (its start and end swap), but not one that is not", async () => {
    const s = await open();
    const at = (deg: number, r = 10) => ({ x: r * Math.cos((deg * Math.PI) / 180), y: r * Math.sin((deg * Math.PI) / 180) });
    await s.editor.addShape("arc", { center: { x: 0, y: 0 }, start: at(30), end: at(150) });
    const symmetric = s.now().arcs![0]!.id;
    expect(await s.editor.addShape("mirror", { sources: [symmetric], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
    await s.editor.addShape("arc", { center: { x: 0, y: 0 }, start: at(30, 20), end: at(100, 20) });
    const lopsided = s.now().arcs![1]!.id;
    expect(await s.editor.addShape("mirror", { sources: [lopsided], axis: "l9" })).toEqual({ ok: true });
    expect(s.now().arcs).toHaveLength(3);
    expect(symmetrics(s)).toHaveLength(1);
  });

  it("an ellipse whose major axis lies across the mirror line, and one along it; not one that is turned", async () => {
    const s = await open();
    await s.editor.addShape("ellipse", { center: { x: 0, y: 0 }, majorEnd: { x: 20, y: 0 }, minor: { radius: mm(10) } });
    await s.editor.addShape("ellipse", { center: { x: 0, y: 50 }, majorEnd: { x: 0, y: 70 }, minor: { radius: mm(10) } });
    await s.editor.addShape("ellipse", { center: { x: 0, y: -50 }, majorEnd: { x: 14, y: -64 }, minor: { radius: mm(10) } });
    const [across, along, turned] = s.now().ellipses!.map((e) => e.id);
    expect(await s.editor.addShape("mirror", { sources: [across!], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.editor.addShape("mirror", { sources: [along!], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
    expect(await s.editor.addShape("mirror", { sources: [turned!], axis: "l9" })).toEqual({ ok: true });
    expect(s.now().ellipses).toHaveLength(4);
  });

  it("a fit point spline and a control point spline whose points are symmetric, but not a lopsided one", async () => {
    const s = await open();
    const symmetricFit = await addFitSpline(s, [{ x: -30, y: 0 }, { x: -10, y: 20 }, { x: 10, y: 20 }, { x: 30, y: 0 }]);
    expect(await s.editor.addShape("mirror", { sources: [symmetricFit], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
    await s.editor.addShape("spline", { kind: "control", points: [{ x: -30, y: 40 }, { x: -10, y: 60 }, { x: 10, y: 60 }, { x: 30, y: 40 }] });
    const symmetricControl = s.now().splines!.find((n) => n.id !== symmetricFit)!.id;
    expect(await s.editor.addShape("mirror", { sources: [symmetricControl], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
    const lopsided = await addFitSpline(s, [{ x: -30, y: -40 }, { x: -10, y: -20 }, { x: 25, y: -20 }, { x: 30, y: -40 }]);
    expect(await s.editor.addShape("mirror", { sources: [lopsided], axis: "l9" })).toEqual({ ok: true });
    expect(s.now().splines).toHaveLength(4);
    expect(copyGroups(s.now())).toEqual([[lopsided, s.now().splines![3]!.id]]);
  });

  it("a conic that is symmetric about the mirror line", async () => {
    const s = await open();
    await s.editor.addShape("conic", { start: { x: -10, y: 0 }, apex: { x: 0, y: 10 }, end: { x: 10, y: 0 }, rho: { value: 0.5 } });
    const id = s.now().conics![0]!.id;
    expect(await s.editor.addShape("mirror", { sources: [id], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
  });

  it("a circle centred on the mirror line, as before", async () => {
    const s = await open();
    await s.editor.addShape("circle", { center: { x: 0, y: 30 }, diameter: mm(10) });
    expect(await s.editor.addShape("mirror", { sources: [s.now().circles[0]!.id], axis: "l9" })).toMatchObject({ ok: false, reason: "invalid" });
  });
});

describe("mirroring a copy of a pattern", () => {
  async function patterned() {
    const s = await open();
    await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 20, y: 5 } });
    const source = s.now().lines.find((l) => l.id !== "l9")!.id;
    await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 2, spacing1: mm(30) });
    return { s, source, copy: s.now().patterns![0]!.instances[0]!.copies[0]! };
  }

  it("is refused with advice that works for a mirror: mirror the source and make a pattern of its own", async () => {
    const { s, copy } = await patterned();
    const out = await s.editor.addShape("mirror", { sources: [copy], axis: "l9" });
    expect(out).toMatchObject({ ok: false, reason: "invalid", code: "mirrorPatternCopy", message: expect.stringContaining("mirror the source and make a pattern of its own") });
    expect((out as { message: string }).message).not.toContain("copy its sources");
  });

  it("a pattern of a copy of a pattern keeps its own advice", async () => {
    const { s, copy } = await patterned();
    const out = await s.editor.addShape("pattern", { kind: "rectangular", sources: [copy], count1: 2, spacing1: mm(10) });
    expect(out).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("copy its sources instead"), code: "patternPatternCopy" });
  });

  it("the dialog says it in German and in English, never with the English sentence or an id", async () => {
    const { s, copy } = await patterned();
    const outcome = (await s.editor.addShape("mirror", { sources: [copy], axis: "l9" })) as Rejection["outcome"];
    const rejection: Rejection = { action: { kind: "mirror" }, outcome, view: new FakeEditor().getView() };
    const de = rejectText(makeState("de").t, rejection, true).blocks.map((b) => b.text).join("\n");
    expect(de).toContain("Diese Änderung ist nicht möglich: Kopien einer Anordnung lassen sich nicht spiegeln. Spiegle die Quelle und lege auf der anderen Seite eine eigene Anordnung an.");
    expect(de).not.toMatch(/copy|mirror/i);
    const en = rejectText(makeState("en").t, rejection, false).blocks.map((b) => b.text).join("\n");
    expect(en).toContain("This change is not possible: Copies of a pattern cannot be mirrored. Mirror the source and make a pattern of its own on the other side.");
  });
});

describe("the full turn of a circular pattern", () => {
  it("takes the border like the engine does, in radians: 359.99999995 degrees is still a full turn", () => {
    expect(FULL_TURN_TOLERANCE_RAD).toBe(1e-9);
    // 5e-8 degrees is 8.7e-10 rad: inside the border, a full turn (the step is a quarter of 360 for four copies).
    expect(circularStep(4, 359.99999995)).toBe(90);
    expect(circularStep(4, 360)).toBe(90);
    // 1e-7 degrees is 1.7e-9 rad: outside, so the copies run from the first to the last.
    expect(circularStep(4, 359.9999999)).toBeCloseTo(359.9999999 / 3, 12);
    expect(circularStep(4, 270)).toBe(90);
  });

  it("lays the copies of an angle on the border at the quarter turns of a full circle", () => {
    const copies = circularInstances(4, 359.99999995, [0, 0]);
    expect(copies.map((c) => (c.transform as { angle: number }).angle)).toEqual([nearly(Math.PI / 2), nearly(Math.PI), nearly(1.5 * Math.PI)]);
  });
});
