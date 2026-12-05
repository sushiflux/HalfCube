// "What is still missing" for arcs, ellipses and elliptical arcs against the real native engine: a size that is dimensioned (or fixed in any
// other way) is never listed as free, and a freedom that changes the radius and the opening of an arc together is told by the size the user can
// still fix. Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import type { EditOutcome } from "../../../app/src/model/index.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith, type Opened } from "../model/copy-fixture.ts";
import { realLink } from "../model/real-engine-link.ts";

const label = { x: 5, y: 5 };

describeUnless(skipUnlessNativeRelease, "what is still missing for arcs and ellipses, real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /**
   * An arc r1 round the fixed centre p1 (0, 0) from p2 (20, 0), held on the u axis, to p3 (0, 20): the radius and the opening are free. The
   * ellipse e1 round the fixed centre p10 (100, 100), and the elliptical arc u1 round the fixed centre p14 (200, 0), both with free radii and
   * a free turn.
   */
  const sketch = (): SketchData => ({
    points: [
      { id: "p1", x: 0, y: 0 }, { id: "p2", x: 20, y: 0 }, { id: "p3", x: 0, y: 20 },
      { id: "p10", x: 100, y: 100 }, { id: "p11", x: 130, y: 100 }, { id: "p12", x: 100, y: 110 },
      { id: "p14", x: 200, y: 0 }, { id: "p15", x: 230, y: 0 }, { id: "p16", x: 200, y: 10 },
      { id: "p17", x: 200 + 30 * Math.cos(0.5), y: 10 * Math.sin(0.5) }, { id: "p18", x: 200 + 30 * Math.cos(2.5), y: 10 * Math.sin(2.5) },
    ],
    lines: [],
    circles: [],
    arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
    ellipses: [{ id: "e1", center: "p10", majorEnd: "p11", minorEnd: "p12", construction: false }],
    ellipseArcs: [{ id: "u1", center: "p14", majorEnd: "p15", minorEnd: "p16", start: "p17", end: "p18", construction: false }],
    constraints: [
      { id: "k1", kind: "fix", refs: ["p1"] },
      { id: "k2", kind: "pointOnCurve", refs: ["p2", "@axisU"] },
      { id: "k3", kind: "fix", refs: ["p10"] },
      { id: "k4", kind: "fix", refs: ["p14"] },
    ],
  });

  const ok = (outcome: EditOutcome): void => expect(outcome).toMatchObject({ ok: true });
  async function dimension(s: Opened, kind: Parameters<Opened["editor"]["addDimension"]>[0], refs: string[], value: number): Promise<void> {
    ok(await s.editor.addDimension(kind, refs, null, label, { explain: false }));
    ok(await s.editor.setDimension(s.editor.getView().dimensions.at(-1)!.id, mm(value)));
  }
  /** What the engine says is free of one curve, as "kind" words in the engine's order. */
  const kindsOf = (s: Opened, curve: string): string[] => s.editor.getView().freedom.filter((f) => f.elements.includes(curve)).map((f) => f.kind);

  it("an arc: the length dimensioned and the radius free says the radius, never the length", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await dimension(s, "arcLength", ["r1"], 30);
    expect(kindsOf(s, "r1")).toEqual(["radius"]);
  });

  it("an arc: the radius dimensioned and the length free says the length, never the radius", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await dimension(s, "radius", ["r1"], 20);
    expect(kindsOf(s, "r1")).toEqual(["arcLength"]);
  });

  it("an arc: both free are both told; both dimensioned, nothing is left", async () => {
    const s = await openWith(sketch(), realLink(engine));
    expect(kindsOf(s, "r1").sort()).toEqual(["arcLength", "radius"]);
    await dimension(s, "radius", ["r1"], 20);
    await dimension(s, "arcLength", ["r1"], 30);
    expect(kindsOf(s, "r1")).toEqual([]);
  });

  it("an arc: the diameter fixes the radius like the radius does", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await dimension(s, "diameter", ["r1"], 40);
    expect(kindsOf(s, "r1")).toEqual(["arcLength"]);
  });

  it("an ellipse: a dimensioned major radius is not free, the turn and the minor radius are; and the other way round", async () => {
    const s = await openWith(sketch(), realLink(engine));
    await dimension(s, "majorRadius", ["e1"], 40);
    expect(kindsOf(s, "e1").sort()).toEqual(["minorRadius", "rotation"]);
    await dimension(s, "minorRadius", ["e1"], 12);
    expect(kindsOf(s, "e1")).toEqual(["rotation"]);
    const t = await openWith(sketch(), realLink(engine));
    await dimension(t, "minorRadius", ["e1"], 12);
    expect(kindsOf(t, "e1").sort()).toEqual(["majorRadius", "rotation"]);
  });

  it("an elliptical arc: a dimensioned radius is not free; the extent and the place on the ellipse are told as they are", async () => {
    const s = await openWith(sketch(), realLink(engine));
    expect(kindsOf(s, "u1").sort()).toEqual(["arcLength", "majorRadius", "minorRadius", "rotation", "slide"]);
    await dimension(s, "majorRadius", ["u1"], 36);
    await dimension(s, "minorRadius", ["u1"], 8);
    expect(kindsOf(s, "u1").sort()).toEqual(["arcLength", "rotation", "slide"]);
  });
});
