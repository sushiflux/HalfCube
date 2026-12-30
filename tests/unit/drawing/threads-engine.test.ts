// Threads on the sheet with the lines and places of the real engine: from above, from the side, cut, hidden, in a turned part, with a bolt, and copied.
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { bolt, hole, m8, mm, part, points, said, thread, threadShop } from "./threaded-parts.ts";

const FRONT = { x: 0, y: -1, z: 0 }, UP = { x: 0, y: 0, z: 1 };

describeUnless(skipUnlessNativeRelease, "threads on the sheet", () => {
  let shop: Awaited<ReturnType<typeof threadShop>>;
  beforeAll(async () => void (shop = await threadShop()), 60_000);
  afterAll(() => shop?.close());

  /** A block of 100 x 60 x 30 with a hole for M8 at 20, 20: 20 deep, the thread 16. */
  const blind = (...more: unknown[]) => part([100, 60, 30], [points(5, [[20, 20]]), hole("f6", 5, { ...m8(16), depth: mm(20) }), ...more]);

  it("shows M8 from above as three quarters of a circle, open at the upper right", async () => {
    const s = await shop.build(blind());
    expect(said(await s.view("top"))).toEqual(["arc 20 20 r4 90 > 0"]);
    expect(said(await s.view("top", { noThreads: true }))).toEqual([]);
    expect(said(await s.view("top", { omitted: [{ kind: "body", at: { body: "b900" } }] }))).toEqual([]);
  });

  it("draws it from the side only with the hidden edges, dashed, to the end of the thread", async () => {
    const s = await shop.build(blind());
    expect(said(await s.view("front"))).toEqual([]);
    expect(said(await s.view("front", { hidden: true }))).toEqual(["- 16 14 > 16 30", "- 16 14 > 24 14", "- 24 14 > 24 30"]);
    // From below the floor covers it.
    expect(said(await s.view("bottom"))).toEqual([]);
    expect(said(await s.view("bottom", { hidden: true }))).toEqual(["- arc 20 -20 r4 90 > 0"]);
  });

  it("draws it in a cut through the axis, with a wide line at its end", async () => {
    const s = await shop.build(blind());
    expect(said(await s.section(FRONT, UP, -20))).toEqual(["16 14 > 16 30", "24 14 > 24 30", "wide 16 14 > 24 14"]);
  });

  it("moves the lines together in a cut beside the axis, and draws none where the cut misses the hole", async () => {
    const s = await shop.build(blind());
    const half = Math.round(Math.sqrt(16 - 4) * 1000) / 1000;
    expect(said(await s.section(FRONT, UP, -18))).toEqual([`${20 - half} 14 > ${20 - half} 30`, `${20 + half} 14 > ${20 + half} 30`, `wide ${20 - half} 14 > ${20 + half} 14`]);
    expect(said(await s.section(FRONT, UP, -16.2))).toEqual([]);
  });

  it("draws the circle in a cut across the hole only where the thread is", async () => {
    const s = await shop.build(blind());
    expect(said(await s.section(UP, { x: 0, y: 1, z: 0 }, 20))).toEqual(["arc 20 20 r4 90 > 0"]);
    expect(said(await s.section(UP, { x: 0, y: 1, z: 0 }, 12))).toEqual([]);
  });

  it("does not show a thread from the far side of a hole it does not reach", async () => {
    const partly = await shop.build(part([100, 60, 30], [points(5, [[20, 20]]), hole("f6", 5, { ...m8(16), throughAll: true })]));
    expect(said(await partly.view("bottom"))).toEqual([]);
    expect(said(await partly.view("bottom", { hidden: true }))).toEqual(["- arc 20 -20 r4 90 > 0"]);
    const right = await shop.build(part([100, 60, 30], [points(5, [[20, 20]]), hole("f6", 5, { ...m8(), throughAll: true })]));
    expect(said(await right.view("bottom"))).toEqual(["arc 20 -20 r4 90 > 0"]);
    // Over the whole hole there is no end to mark.
    expect(said(await right.section(FRONT, UP, -20))).toEqual(["16 0 > 16 30", "24 0 > 24 30"]);
  });

  it("goes with a part that is turned and moved to its place", async () => {
    const s = await shop.build(blind());
    // A quarter turn about x: what was up looks to the front (-y).
    const turned = { move: { x: 5, y: 0, z: 7 }, turn: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 } };
    const shown = [{ body: "b900", path: ["i7"], name: "Teil", place: turned }];
    expect(said(await s.view("front", {}, shown))).toEqual(["arc 25 27 r4 90 > 0"]);
    expect(said(await s.view("top", { hidden: true }, shown))).toEqual(["- 21 -14 > 29 -14", "- 21 -30 > 21 -14", "- 29 -30 > 29 -14"]);
    // By 30 degrees it is seen at a slant from the front and says so, but not in the pictorial view.
    const slanted = [{ ...shown[0]!, place: { ...turned, turn: { x: Math.sin(Math.PI / 12), y: 0, z: 0, w: Math.cos(Math.PI / 12) } } }];
    const front = await s.view("front", { hidden: true }, slanted);
    expect([said(front), front.threads.slanted.map((t) => t.source.size)]).toEqual([[], ["M8"]]);
    expect((await s.view("pictorial", { hidden: true }, slanted)).threads).toEqual({ lines: [], slanted: [] });
    // Straight at the slanted face it is round again.
    const at30 = { towards: { x: 0, y: -0.5, z: Math.sqrt(3) / 2 }, up: { x: 0, y: Math.sqrt(3) / 2, z: 0.5 } };
    expect(said(await s.view(at30, {}, slanted))).toEqual([expect.stringMatching(/^arc 25 .* r4 90 > 0$/)]);
  });

  it("shows the thread of a bolt, and that of its hole only where the bolt leaves it to be seen", async () => {
    // The bolt stands in a hole right through and ends 10 above the block; its thread goes over the upper 25 of its 40.
    const doc = part([40, 40, 30], [
      points(5, [[20, 20]]), hole("f6", 5, { ...m8(), throughAll: true }),
      ...bolt(70, "b20", [20, 20], 4, 40), thread("f72", "b20", "f71:side:c70", { full: false, length: mm(25), reversed: true }),
    ], [["b20", "f71"]]);
    const s = await shop.build(doc);
    const core = 4 - 0.541265877 * 1.25, low = Math.round((20 - core) * 1000) / 1000, high = Math.round((20 + core) * 1000) / 1000;
    expect(said(await s.view("top"))).toEqual([`arc 20 20 r${Math.round(core * 1000) / 1000} 90 > 0`]);
    // In front only the part above the block is seen.
    expect(said(await s.view("front"))).toEqual([`${low} 30 > ${low} 40`, `${high} 30 > ${high} 40`]);
    // Cut with the bolt left whole: its thread with the end of it, and nothing seen of the thread of the hole behind it.
    expect(said(await s.section(FRONT, UP, -20, { whole: [1] }))).toEqual([`${low} 15 > ${low} 40`, `${high} 15 > ${high} 40`, "wide 16 15 > 24 15"]);
  });

  it("shows the threads of a pattern and of a mirror image", async () => {
    const s = await shop.build({
      ...blind(
        { id: "f7", type: "pattern", name: "Muster", component: "root", source: "steps", objects: ["f6"], layout: "rectangular", direction1: { kind: "originAxis", axis: "x" }, count1: { value: 3 }, distribution: "spacing", spacing1: mm(20), operation: "cut", body: "b900" },
        { id: "f8", type: "mirror", name: "Spiegel", component: "root", source: "bodies", objects: ["b900"], plane: { kind: "originPlane", plane: "xy" }, operation: "newBody", body: "b901" },
      ),
      components: part([1, 1, 1], [], [["b901", "f8"]]).components,
    });
    expect(said(await s.view("top"))).toEqual(["arc 20 20 r4 90 > 0", "arc 40 20 r4 90 > 0", "arc 60 20 r4 90 > 0"]);
    // The mirror image alone, whose holes go upwards from below.
    const image = [{ body: "b901", path: [], name: "Spiegel" }];
    expect(said(await s.view("top", {}, image))).toEqual([]);
    expect(said(await s.view("bottom", {}, image))).toEqual(["arc 20 -20 r4 90 > 0", "arc 40 -20 r4 90 > 0", "arc 60 -20 r4 90 > 0"]);
    expect(said(await s.view("front", { hidden: true }, image)).slice(0, 3)).toEqual(["- 16 -14 > 24 -14", "- 16 -30 > 16 -14", "- 24 -30 > 24 -14"]);
  });

  it("follows a body that was moved or turned, also where the thread ends before its hole", async () => {
    const moved = { id: "f9", type: "move", name: "Verschieben", component: "root", objects: ["b900"], transform: { kind: "translate", vector: { x: mm(0), y: mm(0), z: mm(5) } }, copy: false };
    const partly = await shop.build(blind(moved));
    expect((await partly.threads()).map((t) => [t.problem, t.axis?.at])).toEqual([[undefined, { x: 20, y: 20, z: 35 }]]);
    expect(said(await partly.view("top", { hidden: true }))).toEqual(["arc 20 20 r4 90 > 0"]);
    expect(said(await partly.view("front", { hidden: true }))).toEqual(["- 16 19 > 16 35", "- 16 19 > 24 19", "- 24 19 > 24 35"]);
    // Upside down about the x axis: the mouth looks down now.
    const turned = await shop.build(blind({ ...moved, transform: { kind: "free", matrix: [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0] } }));
    expect(said(await turned.view("front", { hidden: true }))).toEqual(["- 16 -14 > 24 -14", "- 16 -30 > 16 -14", "- 24 -30 > 24 -14"]);
    const whole = await shop.build(part([100, 60, 30], [points(5, [[20, 20]]), hole("f6", 5, { ...m8(), depth: mm(20) }), moved]));
    expect(said(await whole.view("front", { hidden: true }))).toEqual(["- 16 15 > 16 35", "- 24 15 > 24 35"]);
  });

  it("draws the thread that was put on the hole last, and says nothing about the one it took the place of", async () => {
    const s = await shop.build(blind(thread("f7", "b900", "f6:hole:p50:wall", { internal: true, fit: "6H" })));
    expect((await s.threads()).map((t) => [t.source.step, t.problem])).toEqual([["f7", undefined]]);
    expect(said(await s.view("front", { hidden: true }))).toEqual(["- 16 10 > 16 30", "- 24 10 > 24 30"]);
  });

  it("draws the threads of a hole that is cut into pieces, before its step or after it", async () => {
    const slot = { id: "f30", type: "sketch", name: "S", component: "root", visible: false, plane: { kind: "originPlane", plane: "xz" }, sketch: { points: [[-5, 18], [105, 18], [105, 22], [-5, 22]].map(([x, y], i) => ({ id: `p30${i}`, x, y })), lines: [0, 1, 2, 3].map((i) => ({ id: `l30${i}`, p1: `p30${i}`, p2: `p30${(i + 1) % 4}`, construction: false })), circles: [], constraints: [] } };
    // Open to the front only, so that the block stays in one piece.
    const cut = { id: "f31", type: "extrude", name: "E", component: "root", profile: { sketch: "f30", region: "l300,l301,l302,l303" }, extent: "oneSide", distance: mm(-40), operation: "cut", body: "b900" };
    const after = await shop.build(blind(slot, cut));
    expect(said(await after.section(FRONT, UP, -20))).toEqual(["16 14 > 16 18", "16 22 > 16 30", "24 14 > 24 18", "24 22 > 24 30", "wide 16 14 > 24 14"]);
    const drilled = (length?: number) => part([100, 60, 30], [slot, cut, points(5, [[20, 20]]), hole("f6", 5, { ...m8(length), throughAll: true })]);
    expect(said(await (await shop.build(drilled())).section(FRONT, UP, -20))).toEqual(["16 0 > 16 18", "16 22 > 16 30", "24 0 > 24 18", "24 22 > 24 30"]);
    // Drilled through the slot, tapped 16 deep: the thread is counted from the mouth, across the gap, and ends where that of the blind hole does.
    const across = await shop.build(drilled(16));
    expect((await across.threads()).map((t) => t.problem)).toEqual([undefined]);
    expect(said(await across.section(FRONT, UP, -20))).toEqual(["16 14 > 16 18", "16 22 > 16 30", "24 14 > 24 18", "24 22 > 24 30", "wide 16 14 > 24 14"]);
    expect(said(await across.view("top"))).toEqual(["arc 20 20 r4 90 > 0"]);
  });

  it("draws no line for a face that is not the one of the thread any more, or is as large as it", async () => {
    const wide = await shop.build(part([100, 60, 30], [points(5, [[20, 20]]), hole("f6", 5, { diameter: mm(8), throughAll: true, thread: m8().thread }), thread("f7", "b900", "f6:hole:p50:wall", { internal: true, fit: "6H" })]));
    expect((await wide.threads()).map((t) => t.problem)).toEqual(["noRoom"]);
    const scaled = await shop.build(blind({ id: "f9", type: "scale", name: "Skalieren", component: "root", bodies: ["b900"], point: { kind: "originPoint" }, factor: { value: 2 } }));
    expect((await scaled.threads()).map((t) => t.problem)).toEqual(["changed"]);
    expect(said(await scaled.view("top", { hidden: true }))).toEqual([]);
  });

  it("leaves modelled threads to the edges they have", async () => {
    const s = await shop.build(part([10, 10, 10], [...bolt(70, "b20", [40, 20], 4, 20), thread("f72", "b20", "f71:side:c70", { modelled: true })], [["b20", "f71"]]));
    expect((await s.threads()).every((t) => t.source.modelled)).toBe(true);
    expect(said(await s.view("top", { hidden: true }))).toEqual([]);
    // Cutting a real thread takes the engine seconds.
  }, 60_000);
});
