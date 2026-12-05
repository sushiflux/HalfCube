// A pattern whose spacing or angle is a formula follows its parameter, against the real native engine: the copies of the sketch the editor
// shows (a sketch that stays open, one that is finished and opened again, undo) lie at the new spacing and the source the user drew stays
// where it is. The document keeps the old points (a formula changes numbers, not points); what is sent to the engine and what is shown is
// the solved sketch. Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mirrorLineSketch, openWith, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

describeUnless(skipUnlessNativeRelease, "a pattern follows its parameter against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const parameterId = (s: Opened, name: string): string => s.store.getSnapshot().parameters.find((p) => p.name === name)!.id;
  const place = (view: { points: { id: string; x: number; y: number }[] }, id: string): [number, number] => {
    const p = view.points.find((q) => q.id === id)!;
    return [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6];
  };
  /** Waits for the open editor to show what the document says now (the view follows a change of the document after a solve). */
  async function until(check: () => boolean): Promise<void> {
    for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(check()).toBe(true);
  }

  async function rectangular() {
    const s = await openWith(mirrorLineSketch(), realLink(engine));
    addParameter(s.store, "b", "30 mm");
    expect(await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } })).toEqual({ ok: true });
    const source = s.now().lines.find((l) => l.id !== "l9")!;
    const spacing = { value: 30, unit: "mm" as const, expression: "b" };
    expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [source.id], count1: 3, count2: 2, spacing1: spacing })).toEqual({ ok: true });
    const copies = s.now().patterns![0]!.instances.map((i) => s.now().lines.find((l) => l.id === i.copies[0])!);
    return { s, source, copies };
  }

  it("an open sketch shows the copies at the new spacing in both directions, and undo takes them back", async () => {
    const { s, source, copies } = await rectangular();
    expect(setParameterValue(s.store, parameterId(s, "b"), "20 mm")).toMatchObject({ ok: true });
    const view = () => s.editor.getView();
    await until(() => place(view(), copies[1]!.p1)[0] === 30);
    // 3 x 2 places: [0,1] [1,0] [1,1] [2,0] [2,1]; the second direction is a quarter turn on with the same formula.
    expect(copies.map((c) => place(view(), c.p1))).toEqual([[10, 20], [30, 0], [30, 20], [50, 0], [50, 20]]);
    expect(place(view(), source.p1)).toEqual([10, 0]);
    expect(place(view(), source.p2)).toEqual([30, 5]);
    expect(view().status).toBe("solved");
    expect(s.store.undo()).toBe(true);
    await until(() => place(view(), copies[1]!.p1)[0] === 40);
    expect(copies.map((c) => place(view(), c.p1))).toEqual([[10, 30], [40, 0], [40, 30], [70, 0], [70, 30]]);
  });

  it("a sketch finished and opened again shows them at the new spacing as well", async () => {
    const { s, source, copies } = await rectangular();
    await s.editor.finish();
    expect(setParameterValue(s.store, parameterId(s, "b"), "20 mm")).toMatchObject({ ok: true });
    const again = await SketchEditorImpl.open({ link: realLink(engine), store: s.store }, "f1", () => undefined);
    const view = again.getView();
    expect(copies.map((c) => place(view, c.p1))).toEqual([[10, 20], [30, 0], [30, 20], [50, 0], [50, 20]]);
    expect(place(view, source.p1)).toEqual([10, 0]);
  });

  it("an edit after the change commits the copies at the new spacing", async () => {
    const { s, source, copies } = await rectangular();
    expect(setParameterValue(s.store, parameterId(s, "b"), "20 mm")).toMatchObject({ ok: true });
    await until(() => place(s.editor.getView(), copies[1]!.p1)[0] === 30);
    // Any edit solves and commits the sketch: now the document's points are the solved ones.
    expect(await s.editor.addShape("point", { at: { x: 0, y: 50 } })).toEqual({ ok: true });
    const sketch: SketchData = s.now();
    const at = (id: string) => sketch.points.find((p) => p.id === id)!;
    expect([at(source.p1).x, at(source.p1).y]).toEqual([10, 0]);
    expect(copies.map((c) => [Math.round(at(c.p1).x * 1e6) / 1e6, Math.round(at(c.p1).y * 1e6) / 1e6])).toEqual([[10, 20], [30, 0], [30, 20], [50, 0], [50, 20]]);
  });

  it("a circular pattern follows the formula of its angle", async () => {
    const s = await openWith(mirrorLineSketch(), realLink(engine));
    addParameter(s.store, "w", "90°", "angle");
    expect(await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } })).toEqual({ ok: true });
    const source = s.now().lines.find((l) => l.id !== "l9")!;
    expect(await s.editor.addShape("pattern", { kind: "circular", sources: [source.id], count1: 3, center: { x: 0, y: 0 }, angle: { value: 90, unit: "deg", expression: "w" } })).toEqual({ ok: true });
    const copies = s.now().patterns![0]!.instances.map((i) => s.now().lines.find((l) => l.id === i.copies[0])!);
    expect(setParameterValue(s.store, parameterId(s, "w"), "180°")).toMatchObject({ ok: true });
    await until(() => Math.abs(place(s.editor.getView(), copies[1]!.p1)[0] + 10) < 1e-6);
    // 180 degrees over three places: the copies are the source turned by 90 and by 180; the source stays.
    expect(place(s.editor.getView(), copies[0]!.p1)).toEqual([0, 10]);
    expect(place(s.editor.getView(), copies[1]!.p1)).toEqual([-10, 0]);
    expect(place(s.editor.getView(), source.p1)).toEqual([10, 0]);
  });

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
