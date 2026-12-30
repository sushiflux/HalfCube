// The length and angle of a chamfer from the lines of the real engine: flat and round ones, from the side, in a cut, and where there is no such size.
import { afterAll, beforeAll, expect, it } from "vitest";
import { chamferFaceAt, chamferText, measureChamfer } from "../../../app/src/drawing/chamfer.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { words } from "./sheet-helpers.ts";
import { plateDocument } from "./real-parts.ts";
import { bolt, deg, hole, mm, part, points, threadShop, type Asked } from "./threaded-parts.ts";

const FRONT = { x: 0, y: -1, z: 0 }, UP = { x: 0, y: 0, z: 1 };
const chamfer = (id: string, body: string, edge: string, set: object) => ({ id, type: "chamfer", name: "Fase", component: "root", sets: [{ edges: [{ body, edge }], kind: "equal", distance: mm(2), ...set }] });

describeUnless(skipUnlessNativeRelease, "the size of a chamfer", () => {
  let shop: Awaited<ReturnType<typeof threadShop>>;
  beforeAll(async () => void (shop = await threadShop()), 60_000);
  afterAll(() => shop?.close());
  type Built = Awaited<ReturnType<typeof shop.build>>;

  const facesOf = (s: Built, body: string) => s.bodies.find((b) => b.id === body)!.faces;
  const size = (s: Built, { lines, basis }: Asked, face: string, body = "b900"): string => {
    const found = measureChamfer(lines.lines, s.bodies.findIndex((b) => b.id === body), face, facesOf(s, body), basis);
    return typeof found === "string" ? found : chamferText(found, words.number);
  };
  /** The edge between two faces of the block. */
  const block = (...sets: [string, object][]) => part([40, 30, 20], sets.map(([edge, set], i) => chamfer(`f${8 + i}`, "b900", edge, set)));
  // Along y at the right side: the upper edge.
  const RIGHT = "f2:end:l21", FACE = `f8:chamfer:${RIGHT}`;

  it("says 2 × 45° for equal legs, in the view that shows it from the side and in no other", async () => {
    const s = await shop.build(block([RIGHT, {}]));
    const front = await s.view("front");
    expect(size(s, front, FACE)).toBe("2 × 45°");
    expect(measureChamfer(front.lines.lines, 0, FACE, facesOf(s, "b900"), front.basis)).toMatchObject({ middle: { u: expect.closeTo(39, 6) as number, v: expect.closeTo(19, 6) as number } });
    expect([size(s, await s.view("top"), FACE), size(s, await s.view("left"), FACE), size(s, front, "f8:chamfer:gone")]).toEqual(["notInView", "notInView", "notInView"]);
    expect(size(s, await s.section(FRONT, UP, -10), FACE)).toBe("2 × 45°");
  });

  it("says the longer leg and its angle for two different ones", async () => {
    const s = await shop.build(block([RIGHT, { kind: "distanceAngle", distance: mm(3), angle: deg(30) }]));
    expect(size(s, await s.view("front"), FACE)).toBe("3 × 30°");
  });

  it("finds the face behind a clicked line, and nothing behind a straight edge beside it", async () => {
    const s = await shop.build(block([RIGHT, {}], ["f2:end:l23", { distance: mm(3) }]));
    const { lines, basis } = await s.view("front"), faces = facesOf(s, "b900");
    const slanted = lines.lines.filter((l) => l.visible && l.curve.kind === "line" && Math.abs(l.curve.start.x - l.curve.end.x) > 0.1 && Math.abs(l.curve.start.y - l.curve.end.y) > 0.1);
    expect(new Set(slanted.map((l) => chamferFaceAt(l, faces, basis)))).toEqual(new Set([FACE, "f9:chamfer:f2:end:l23"]));
    expect([size(s, { lines, basis } as Asked, FACE), size(s, { lines, basis } as Asked, "f9:chamfer:f2:end:l23")]).toEqual(["2 × 45°", "3 × 45°"]);
  });

  it("refuses a chamfer whose neighbours do not stand square on each other", async () => {
    // Seen from the front: a side that leans, and the chamfer at its upper end.
    const plate = plateDocument("xz", [[0, 0], [60, 0], [50, 30], [0, 30]], 20);
    const s = await shop.build({ ...plate, timeline: [...plate.timeline, chamfer("f8", "b900", "f2:lateral:p22", {}) as never] });
    const face = facesOf(s, "b900").find((f) => f.name.startsWith("f8:"))!.name;
    expect(size(s, await s.view("front"), face)).toBe("notSquare");
  });

  it("measures round chamfers on a bolt and at a hole, along the axis", async () => {
    const turned = (flip: boolean) => part([40, 40, 20], [
      points(5, [[20, 20]]), hole("f6", 5, { throughAll: true }), chamfer("f7", "b900", "f6:hole:p50:rim", { distance: mm(1) }),
      ...bolt(70, "b20", [80, 20], 6, 30), chamfer("f72", "b20", "f71:end:c70", { kind: "distanceAngle", distance: mm(2), angle: deg(60), flip }),
    ], [["b20", "f71"]]);
    // 2 along one face at 60 degrees is 3.464 along the other at 30: whichever it is, the leg along the axis is said.
    const texts: string[] = [];
    for (const flip of [false, true]) {
      const s = await shop.build(turned(flip)), round = facesOf(s, "b20").find((f) => f.surface === "cone")!.name;
      const front = await s.view("front");
      const outline = front.lines.lines.find((l) => l.name === round && l.class === "outline")!.curve;
      const upright = outline.kind === "line" ? Math.abs(outline.end.y - outline.start.y) : NaN;
      texts.push(size(s, front, round, "b20"));
      expect(texts.at(-1)!.split(" × ")[0]).toBe(words.number(upright));
      expect(size(s, await s.section(FRONT, UP, -20), round, "b20")).toBe(texts.at(-1));
    }
    expect(texts.sort()).toEqual(["2 × 60°", "3,464 × 30°"]);
    const s = await shop.build(turned(false));
    const round = facesOf(s, "b20").find((f) => f.surface === "cone")!.name, mouth = facesOf(s, "b900").find((f) => f.surface === "cone")!.name;
    expect(size(s, await s.section(FRONT, UP, -20), mouth)).toBe("1 × 45°");
    expect(size(s, await s.view("top"), round, "b20")).toBe("notInView");
  });
});
