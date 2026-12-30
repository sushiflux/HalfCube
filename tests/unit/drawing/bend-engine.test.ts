// A section with a bend, with the real engine: its cut faces against numbers worked out by hand, at any angle and from both sides, each part against the straight section
// there, and a line that turns when the hole it runs through moves.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DrawingAnchor, DrawingCut, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { bentSection, joinBent, withinArm } from "../../../app/src/drawing/bend.ts";
import { pointsAlong } from "../../../app/src/drawing/clip.ts";
import { readSection, readViews, type SectionLines } from "../../../app/src/drawing/curves.ts";
import { viewRequestOf } from "../../../app/src/drawing/requests.ts";
import { BEHIND_ALL, followCut, type SectionRequest } from "../../../app/src/drawing/section.ts";
import type { BentJoin } from "../../../app/src/drawing/types.ts";
import { basisOf, measureDimension } from "../../../app/src/drawing/viewspace.ts";
import { ball, flange, flangeHalf, onCircle, throughMiddle } from "../../fixtures/drawing/bent-parts.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { surfaceOf } from "./bent-area.ts";

describeUnless(skipUnlessNativeRelease, "a section with a bend", () => {
  let engine: TestEngine, revision = 0;
  beforeAll(async () => void (engine = await startEngine({ kind: "native", path: nativeReleaseExe })), 60_000);
  afterAll(() => engine?.client.stop());

  const load = async (document: HalfCubeDocument): Promise<void> => {
    await engine.client.request({ type: "model.sync", revision: ++revision, document, purpose: "commit" }).reply;
  };
  const bodies = ["b2"];
  const ask = async (request: SectionRequest): Promise<SectionLines> => {
    const { message, payload } = await engine.client.request({ type: "drawing.section", bodies, ...request }).reply;
    return readSection(message, payload);
  };
  async function picture(cut: DrawingCut) {
    const section = bentSection("top", cut)!, first = await ask(section.first), second = await ask(section.second);
    return { section, first, second, lines: joinBent(first, second, section.join) };
  }
  const onBend = (lines: SectionLines, { axis, border }: BentJoin) => lines.lines.filter(({ curve }) => curve.kind !== "point" && pointsAlong(curve, 0.01).every((p) => Math.abs(p[axis] - border) < 1e-4));

  it("the flange at any angle, seen from both sides: the faces as worked out by hand, no line at the bend", async () => {
    await load(flange());
    for (const flip of [{}, { flip: true as const }]) for (const [degrees, hole] of [[1, 11], [30, 8], [60, 11], [90, 0], [120, 11], [-150, 0], [179, 11]] as const) {
      const { section, lines } = await picture(throughMiddle(onCircle(45, degrees), flip));
      expect([degrees, lines.trust, onBend(lines, section.join)]).toEqual([degrees, "exact", []]);
      // One degree beside the middle of a hole the cut is a little shorter than its diameter.
      const off = 45 * Math.sin(Math.PI / 180), wide = Math.abs(degrees) === 1 || degrees === 179 ? 2 * Math.sqrt(5.5 * 5.5 - off * off) : hole;
      expect(surfaceOf(lines.areas)).toBeCloseTo(flangeHalf(11) + flangeHalf(wide), 1);
      expect([lines.box!.minU, lines.box!.maxU, lines.box!.maxV]).toEqual([expect.closeTo(-60, 5), expect.closeTo(60, 5), expect.closeTo(30, 5)]);
    }
    expect(engine.schemaErrors).toEqual([]);
  }, 60_000);

  it("each part is the straight section there up to the bend, also beside the middle of round faces", async () => {
    await load(ball());
    const { section: { first, second, join }, lines } = await picture({ along: { u: 1, v: 0 }, legs: [{ at: 0 }], bend: { at: 11.7, to: { u: 41.7, v: 40 } } });
    const straight = (request: SectionRequest) => ask({ ...request, legs: [{ at: request.legs.find((l) => l.at !== BEHIND_ALL)!.at }] });
    const one = await straight(first), two = await straight(second);
    // A ball is counted in short straight pieces.
    expect(surfaceOf(lines.areas, "x", -Infinity, join.border) / surfaceOf(one.areas, "x", -Infinity, join.border)).toBeCloseTo(1, 3);
    expect(surfaceOf(lines.areas, "x", join.border) / surfaceOf(two.areas, "x", join.border - join.move)).toBeCloseTo(1, 3);
  });

  it("turns with the hole it runs through, measures it as it is on the part, and stays where it was when the hole is gone", async () => {
    await load(flange(30));
    const { message, payload } = await engine.client.request({ type: "drawing.views", bodies, views: [viewRequestOf("top")] }).reply;
    const [x, y] = onCircle(45, 30);
    const rim = readViews(message, payload)[0]!.lines.find(({ curve: c, visible }) => visible && c.kind === "circle" && Math.hypot(c.center.x - x, c.center.y - y) < 1e-3)!;
    const anchor: DrawingAnchor = { kind: "edge", at: { body: "b2" }, edge: rim.name };
    const made = throughMiddle([x, y]), cut: DrawingCut = { ...made, bend: { ...made.bend!, toHold: { anchor, u: 0, v: 0 } } };
    const now = async () => {
      const { message: said } = await engine.client.request({ type: "drawing.anchors", bodies, anchors: [{ kind: "edge", entry: 0, edge: rim.name }] }).reply;
      return { answer: said.anchors[0]!, ...followCut(cut, basisOf("top"), said.anchors) };
    };
    expect((await now()).states).toEqual(["ok", "ok", "ok"]);
    await load(flange(80));
    const moved = await now(), [u, v] = onCircle(45, 80);
    expect(moved.cut.bend!.to).toEqual({ u: expect.closeTo(u, 6), v: expect.closeTo(v, 6) });
    const { section, lines } = await picture(moved.cut);
    expect(surfaceOf(lines.areas)).toBeCloseTo(flangeHalf(11) + flangeHalf(8), 3);
    // The way from the middle to the hole, seen as the part behind the bend is.
    if (moved.answer.state !== "ok") throw new Error(moved.answer.state);
    const middle = { kind: "point", at: { x: 0, y: 0, z: 0 } } as const;
    const measured = measureDimension({ kind: "distance", axis: "horizontal", a: { kind: "vertex", at: { body: "b2" }, vertex: "v" }, b: anchor }, section.join.second, middle, moved.answer.shape)!;
    expect(measured.value).toBeCloseTo(45, 6);
    expect(withinArm(section.join, "second", measured.geometry)).not.toBeNull();
    // Only the block without that hole is left.
    await load(ball());
    const gone = await now();
    expect([gone.cut, gone.states]).toEqual([cut, ["ok", "ok", "lost"]]);
  });
});
