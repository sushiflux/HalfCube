// The two legs of a table as a user draws them, against the real native engine: a rounded rectangle each, its wall made with the tool "Offset",
// every side held by its distance from the origin as a formula of one parameter. A far change of the parameter carries both legs along, the wall
// stays a wall on its side, and the first value gives the first figure again. A wall without room is a conflict of its own offset, not of another.
// Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import type { Quantity, SketchData } from "../../../app/src/document/types.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

const WALL = 3;
const formula = (value: number, expression: string): Quantity => ({ value, unit: "mm", expression });

describeUnless(skipUnlessNativeRelease, "an offset wall follows a far change of a parameter against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** One leg about (centre, 0), 64 x 94 mm with 6 mm corners; side -1 the left one, 1 the right one. Returns the ids of its offset dimension and of the lines of its wall (bottom, right, top, left). */
  async function leg(s: Opened, centre: number, side: -1 | 1, inside: boolean): Promise<{ offset: string; wall: string[]; corners: string[] }> {
    const ok = async (done: Promise<unknown>): Promise<void> => expect(await done).toEqual({ ok: true });
    const lines = new Set(s.now().lines.map((l) => l.id));
    await ok(s.editor.addShape("rectangle", { corner1: { x: centre - 32, y: -47 }, corner2: { x: centre + 32, y: 47 } }));
    const [bottom, right, top, left] = s.now().lines.filter((l) => !lines.has(l.id)).map((l) => l.id) as [string, string, string, string];
    const radii = new Set(s.now().constraints.map((c) => c.id));
    for (const [a, b] of [[bottom, right], [right, top], [top, left], [left, bottom]] as const) {
      await ok(s.editor.modify("fillet", { corners: [{ a, b }], radius: mm(6) }));
    }
    const corners = s.now().constraints.filter((c) => c.kind === "radius" && !radii.has(c.id)).map((c) => c.id);
    const outline = new Set(s.now().lines.map((l) => l.id));
    await ok(s.editor.modify("offset", { curve: bottom, distance: mm(WALL), toward: { x: centre, y: inside ? 0 : -90 } }));
    const copies = s.now().lines.filter((l) => !outline.has(l.id)).map((l) => l.id);
    const sides: [string, Quantity][] = [
      [bottom, mm(47)],
      [top, mm(47)],
      [left, formula(Math.abs(centre - 32), `Breite / 2 - 280 mm ${side < 0 ? "+" : "-"} 32 mm`)],
      [right, formula(Math.abs(centre + 32), `Breite / 2 - 280 mm ${side < 0 ? "-" : "+"} 32 mm`)],
    ];
    for (const [line, value] of sides) await ok(s.editor.addDimension("distance", ["@origin", line], value, { x: centre, y: 0 }));
    return { offset: s.now().constraints.filter((c) => c.kind === "offset").at(-1)!.id, wall: copies, corners };
  }

  async function table(inside: boolean) {
    const empty: SketchData = { points: [], lines: [], circles: [], constraints: [] };
    const s = await openWith(empty, realLink(engine));
    addParameter(s.store, "Breite", "1600 mm");
    const left = await leg(s, -520, -1, inside);
    const right = await leg(s, 520, 1, inside);
    expect(s.editor.getView()).toMatchObject({ status: "solved", dof: 0 });
    await s.editor.finish();
    return { s, left, right, breite: s.store.getSnapshot().parameters.find((p) => p.name === "Breite")!.id };
  }

  /** The box of the wall lines of a leg, as the sketch opened now shows them. */
  async function shown(s: Opened, ids: readonly string[]) {
    const editor = await SketchEditorImpl.open({ link: realLink(engine), store: s.store }, "f1", () => undefined);
    const view = editor.getView();
    const at = ids.flatMap((id) => {
      const l = view.lines.find((x) => x.id === id)!;
      return [l.p1, l.p2].map((p) => view.points.find((q) => q.id === p)!);
    });
    const round = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
    return { view, box: [Math.min(...at.map((p) => p.x)), Math.min(...at.map((p) => p.y)), Math.max(...at.map((p) => p.x)), Math.max(...at.map((p) => p.y))].map(round) };
  }

  for (const inside of [true, false]) {
    it(`the wall ${inside ? "inside" : "outside"}: every width up and down, and back to the first`, async () => {
      const { s, left, right, breite } = await table(inside);
      const half = 32 - (inside ? WALL : -WALL);
      const high = 47 - (inside ? WALL : -WALL);
      for (const width of [1500, 1400, 1200, 2000, 900, 2600, 1600]) {
        expect(setParameterValue(s.store, breite, `${width} mm`)).toMatchObject({ ok: true });
        const l = width / 2 - 280;
        const a = await shown(s, left.wall);
        const b = await shown(s, right.wall);
        expect([width, a.view.status, a.view.dof, a.box]).toEqual([width, "solved", 0, [-l - half, -high, -l + half, high]]);
        expect([width, b.box]).toEqual([width, [l - half, -high, l + half, high]]);
      }
    }, 60_000);
  }

  it("a corner smaller than the wall is a conflict that names the offset of that leg", async () => {
    const { s, right, breite } = await table(true);
    const doc = s.store.getSnapshot();
    const timeline = doc.timeline.map((f) =>
      f.type === "sketch" ? { ...f, sketch: { ...f.sketch, constraints: f.sketch.constraints.map((c) => (right.corners.includes(c.id) ? { ...c, value: mm(2) } : c)) } } : f,
    );
    s.store.commit({ ...doc, timeline });
    expect(setParameterValue(s.store, breite, "2000 mm")).toMatchObject({ ok: true });
    const { view } = await shown(s, right.wall);
    expect(view.status).toBe("conflicting");
    expect(view.problem).toMatchObject({ code: "sketch_conflicting", refs: [right.offset] });
  });

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
