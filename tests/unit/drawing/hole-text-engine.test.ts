// The whole text of a hole with the facts of the real engine: threads, counterbores and countersinks, copies, and holes that were changed after their step.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { holeCallout, readHole, type Hole, type HoleWords } from "../../../app/src/drawing/hole-text.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { words } from "./sheet-helpers.ts";
import { bolt, deg, hole, m8, mm, part, points, thread, threadShop } from "./threaded-parts.ts";

const holeWords: HoleWords = {
  deep: (v) => `${v} tief`, through: "durchgehend", depthOpen: "Tiefe offen", long: (v) => `${v} lang`,
  core: (d) => `Kernloch ${d}`, bore: (size) => `Senkung ${size}`, cone: (angle, d) => `Kegel ${angle} auf ${d}`,
};

describeUnless(skipUnlessNativeRelease, "the whole text of a hole", () => {
  let shop: Awaited<ReturnType<typeof threadShop>>;
  beforeAll(async () => void (shop = await threadShop()), 60_000);
  afterAll(() => shop?.close());

  /** The text at these faces of a body, as the sheet writes it, and what is said beside it. */
  async function text(doc: HalfCubeDocument, faces: readonly string[], body = "b900", withFacts = true) {
    const s = await shop.build(doc);
    const facts = withFacts ? await s.facts(body) : undefined, threads = (await s.threads()).filter((t) => t.source.body === body);
    const holes: Hole[] = [];
    for (const face of faces) {
      const shape = await s.anchor(body, face);
      if (shape?.kind !== "cylinder") throw new Error(`${face} is ${shape?.kind}`);
      holes.push(readHole({ anchor: { kind: "face", at: { body }, face }, value: 2 * shape.radius, ...(facts ? { facts } : {}), timeline: doc.timeline, threads }));
    }
    const said = holeCallout(holes as [Hole, ...Hole[]], holeWords, words.number);
    return [`${said.head ?? `⌀${said.diameter === undefined ? "?" : words.number(said.diameter)}`}${said.suffix}`, ...said.hints];
  }
  const block = (more: object, ...steps: unknown[]) => part([100, 60, 30], [points(5, [[20, 20], [60, 20]]), hole("f6", 5, more, 2), ...steps]);
  const WALL = "f6:hole:p50:wall", SECOND = "f6:hole:p51:wall";
  /** Takes the upper 4 mm off the block. */
  const milled = [
    { id: "f20", type: "sketch", name: "S", component: "root", visible: false, plane: { kind: "originPlane", plane: "xz" }, sketch: { points: [[-5, 26], [105, 26], [105, 40], [-5, 40]].map(([x, y], i) => ({ id: `p20${i}`, x, y })), lines: [0, 1, 2, 3].map((i) => ({ id: `l20${i}`, p1: `p20${i}`, p2: `p20${(i + 1) % 4}`, construction: false })), circles: [], constraints: [] } },
    { id: "f21", type: "extrude", name: "E", component: "root", profile: { sketch: "f20", region: "l200,l201,l202,l203" }, extent: "symmetric", distance: mm(200), operation: "cut", body: "b900" },
  ];

  it("says the depth of a plain hole", async () => {
    expect(await text(block({ throughAll: true }), [WALL, SECOND])).toEqual(["⌀8,5 durchgehend"]);
    expect(await text(block({ depth: mm(12), tipAngle: deg(118) }), [WALL])).toEqual(["⌀8,5 × 12 tief"]);
  });

  it("names the thread with its depth, and the hole under it where that is deeper", async () => {
    expect(await text(block({ ...m8(16), depth: mm(20), tipAngle: deg(118) }), [WALL, SECOND])).toEqual(["M8 – 16 tief, Kernloch 20 tief"]);
    expect(await text(block({ ...m8(), depth: mm(16) }), [WALL])).toEqual(["M8 – 16 tief"]);
    expect(await text(block({ ...m8(16, 1), throughAll: true, diameter: mm(7) }), [WALL])).toEqual(["M8 × 1 – 16 tief, Kernloch durchgehend"]);
    expect(await text(block({ ...m8(), throughAll: true }), [WALL])).toEqual(["M8 durchgehend"]);
  });

  it("says counterbore and countersink, wherever on the hole the dimension hangs", async () => {
    const bore = { holeType: "counterbore", diameter: mm(9), throughAll: true, counterboreDiameter: mm(15), counterboreDepth: mm(9) };
    expect(await text(block(bore), [WALL])).toEqual(["⌀9 durchgehend, Senkung ⌀15 × 9 tief"]);
    expect(await text(block(bore), ["f6:hole:p50:cbore"])).toEqual(["⌀9 durchgehend, Senkung ⌀15 × 9 tief"]);
    const cone = { holeType: "countersink", diameter: mm(5), countersinkDiameter: mm(10), countersinkAngle: deg(90) };
    expect(await text(block({ ...cone, throughAll: true }), [WALL])).toEqual(["⌀5 durchgehend, Kegel 90° auf ⌀10"]);
    expect(await text(block({ ...cone, depth: mm(14), tipAngle: deg(118) }), [WALL])).toEqual(["⌀5 × 14 tief, Kegel 90° auf ⌀10"]);
    // Behind a counterbore the depth of a thread does not count from the face.
    expect(await text(block({ ...bore, ...m8(10), throughAll: undefined, depth: mm(25) }), [WALL])).toEqual(["M8 – 10 lang, Kernloch 25 tief, Senkung ⌀15 × 9 tief"]);
  });

  it("finds a countersink by its rim", async () => {
    const doc = block({ holeType: "countersink", diameter: mm(5), countersinkDiameter: mm(10), countersinkAngle: deg(90), throughAll: true });
    const s = await shop.build(doc), facts = await s.facts();
    const rim = facts.openings.find((o) => o.radius === 5)!.edges[0]!.edge;
    expect(readHole({ anchor: { kind: "edge", at: { body: "b900" }, edge: rim }, value: 10, facts, timeline: doc.timeline, threads: [] })).toMatchObject({ diameter: 5, through: true, sink: { kind: "cone", diameter: 10 }, hints: [] });
  });

  it("says what is there now when the block was made thinner", async () => {
    expect(await text(block({ ...m8(16), depth: mm(20) }, ...milled), [WALL])).toEqual(["M8 – 12 tief, Kernloch 16 tief"]);
    expect(await text(block({ holeType: "counterbore", diameter: mm(9), throughAll: true, counterboreDiameter: mm(15), counterboreDepth: mm(9) }, ...milled), [WALL])).toEqual(["⌀9 durchgehend, Senkung ⌀15 × 5 tief"]);
    expect(await text(block({ holeType: "countersink", diameter: mm(5), countersinkDiameter: mm(15), countersinkAngle: deg(90), throughAll: true }, ...milled), [WALL])).toEqual(["⌀5 durchgehend, Kegel 90° auf ⌀7"]);
    // The whole countersink is gone.
    expect(await text(block({ holeType: "countersink", diameter: mm(5), countersinkDiameter: mm(10), countersinkAngle: deg(90), throughAll: true }, ...milled), [WALL])).toEqual(["⌀5 durchgehend", "changed"]);
  });

  it("falls back to the measured hole when its diameter was changed", async () => {
    const wider = { id: "f22", type: "offsetFace", name: "O", component: "root", faces: [{ body: "b900", face: WALL }], distance: mm(-1), tool: "offsetFace" };
    expect(await text(block({ ...m8(16), depth: mm(20) }, wider), [WALL])).toEqual(["⌀8,75 × 20 tief", "changed"]);
    // Without the facts of the body only the diameter is compared.
    expect(await text(block({ ...m8(16), depth: mm(20) }, wider), [WALL], "b900", false)).toEqual(["⌀8,75, Tiefe offen", "changed"]);
    expect(await text(block({ ...m8(16), depth: mm(20) }), [WALL], "b900", false)).toEqual(["M8 – 16 tief, Kernloch 20 tief", "unchecked"]);
  });

  it("says the same of a hole in a body that was moved", async () => {
    const moved = { id: "f22", type: "move", name: "V", component: "root", objects: ["b900"], transform: { kind: "translate", vector: { x: mm(0), y: mm(0), z: mm(5) } }, copy: false };
    expect(await text(block({ ...m8(16), depth: mm(20) }, moved), [WALL])).toEqual(["M8 – 16 tief, Kernloch 20 tief"]);
    expect(await text(block({ ...m8(), depth: mm(20) }, moved), [WALL])).toEqual(["M8 – 20 tief"]);
  });

  it("counts only holes that are all alike", async () => {
    const other = [points(7, [[80, 40]]), hole("f8", 7, { ...m8(12), depth: mm(20) })];
    expect(await text(block({ ...m8(16), depth: mm(20) }, ...other), [WALL, "f8:hole:p70:wall"])).toEqual(["⌀?", "differ"]);
    expect(await text(block({ ...m8(16), depth: mm(20) }, points(7, [[80, 40]]), hole("f8", 7, { diameter: mm(6.75), depth: mm(20) })), [WALL, "f8:hole:p70:wall"])).toEqual(["⌀?", "differ"]);
    const copies = block({ ...m8(16), depth: mm(20) }, { id: "f9", type: "pattern", name: "M", component: "root", source: "steps", objects: ["f6"], layout: "rectangular", direction1: { kind: "originAxis", axis: "y" }, count1: { value: 2 }, distribution: "spacing", spacing1: mm(20), operation: "cut", body: "b900" });
    expect(await text(copies, [WALL, SECOND, `${WALL}@f9.1`, `${SECOND}@f9.1`])).toEqual(["M8 – 16 tief, Kernloch 20 tief"]);
  });

  it("takes the thread of a thread step, on a hole and on a bolt", async () => {
    const step = (more: object) => thread("f7", "b900", WALL, { internal: true, fit: "6H", full: false, length: mm(10), ...more });
    expect(await text(block({ diameter: mm(6.75), depth: mm(20) }, step({})), [WALL])).toEqual(["M8 – 10 tief, Kernloch 20 tief"]);
    // From the bottom upwards, or a little way in, it is no depth from the face.
    expect(await text(block({ diameter: mm(6.75), depth: mm(20) }, step({ reversed: true })), [WALL])).toEqual(["M8 – 10 lang, Kernloch 20 tief"]);
    expect(await text(block({ diameter: mm(6.75), depth: mm(20) }, step({ offset: mm(5) })), [WALL])).toEqual(["M8 – 10 lang, Kernloch 20 tief"]);
    const withBolt = part([10, 10, 10], [...bolt(70, "b20", [40, 20], 4, 40), thread("f72", "b20", "f71:side:c70", { full: false, length: mm(25) })], [["b20", "f71"]]);
    expect(await text(withBolt, ["f71:side:c70"], "b20")).toEqual(["M8 – 25 lang"]);
    const plain = part([10, 10, 10], bolt(70, "b20", [40, 20], 4, 40), [["b20", "f71"]]);
    expect(await text(plain, ["f71:side:c70"], "b20")).toEqual(["⌀8"]);
  });

  it("does not take a hole whose mouth is not flat for a measured one", async () => {
    // Across a bolt: both ends lie on the round face.
    const across = (steps: unknown[]) => part([10, 10, 10], [...bolt(70, "b20", [40, 0], 10, 40), ...steps], [["b20", "f71"]]);
    const cut = across([
      { id: "f73", type: "sketch", name: "S", component: "root", visible: false, plane: { kind: "originPlane", plane: "xz" }, sketch: { points: [{ id: "p73", x: 40, y: 20 }], lines: [], circles: [{ id: "c73", center: "p73", radius: 2.5, construction: false }], constraints: [] } },
      { id: "f74", type: "extrude", name: "E", component: "root", profile: { sketch: "f73", region: "c73" }, extent: "symmetric", distance: mm(40), operation: "cut", body: "b20" },
    ]);
    expect(cut.timeline.at(-1)!.type).toBe("extrude");
    expect(await text(cut, ["f74:side:c73"], "b20")).toEqual(["⌀5, Tiefe offen"]);
  });
});
