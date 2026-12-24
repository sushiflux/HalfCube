// Animations against the real engine (release build): its document check and the one of the app say the same of hundreds of changed documents, a project file keeps
// every animation with format 8, also with moves whose target is gone, and a document without animations is packed to the same bytes as ever.
// The shared list of documents is read by the engine's own test (engine/tests/unit/animations_test.cpp).
import { afterEach, beforeEach, expect, it } from "vitest";
import { animationsOf, withAnimations } from "../../../app/src/document/animations.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { animationBase } from "../../fixtures/engine/animation-cases.ts";
import { jointBase } from "../../fixtures/engine/joint-cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

/** Numbers from 0 to 1, the same on every run. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describeUnless(skipUnlessNativeRelease, "animations against the real engine", () => {
  let engine: TestEngine;
  let revision = 0;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  /** What the engine says of a document sent as it is. */
  const verdict = async (document: HalfCubeDocument): Promise<string | null> => {
    try {
      const sent = engine.unchecked(() => engine.client.request({ type: "model.sync", revision: ++revision, document, purpose: "commit" }));
      await sent.reply;
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  it("says the same as the app of four hundred changed documents", async () => {
    const roll = random(20261222);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    const numbers = [0, -0, 1, -1, 0.5, 99, 100, 60000, 60001, 600000, 499999, 500001, -500001, 1e6, 1e200, Math.SQRT1_2, 1.0000011];
    const texts = ["", " ", "a", "ä".repeat(80), "ä".repeat(81), "\u{1F600}".repeat(200), "x".repeat(201)];
    type Loose = Record<string, unknown>;
    const changes: ((doc: HalfCubeDocument, a: Loose, m: Loose) => void)[] = [
      (_d, _a, m) => (m.start = pick(numbers)),
      (_d, _a, m) => (m.duration = pick(numbers)),
      (_d, _a, m) => (m[pick(["to", "from", "by", "index"])] = pick(numbers)),
      (_d, _a, m) => (m.even = pick([true, false])),
      (_d, _a, m) => (m.unit = pick(["mm", "deg", "in"])),
      (_d, _a, m) => (m.kind = pick(["joint", "place", "explode", "fade", "view", "turntable", "text", "hop"])),
      (_d, _a, m) => (m.offset = { x: pick(numbers), y: 0, z: pick(numbers) }),
      (_d, _a, m) => (m.turn = { x: 0, y: 0, z: pick(numbers), w: pick(numbers) }),
      (_d, _a, m) => (m.text = pick(texts)),
      (_d, _a, m) => (m[pick(["joint", "part", "target", "view"])] = pick(["j10", "i1", "b99", "v20", ""])),
      (_d, _a, m) => (m.id = pick(["z31", "z77", "j10", "", "z@"])),
      (_d, _a, m) => delete m[pick(["id", "kind", "start", "duration", "to", "text", "even"])],
      (_d, a) => (a.name = pick(texts)),
      (_d, a) => (a.id = pick(["z30", "z40", "z78", "i1", ""])),
      (_d, a) => (a.startView = { target: { x: 0, y: 0, z: 0 }, eye: { x: pick([0, 1]), y: 0, z: pick([0, 1]) }, up: { x: 0, y: 0, z: pick([0, 1]) }, projection: "perspective", orthoHeight: pick([0, 1, -1]) }),
      (d) => (d.format = pick([6, 7, 8])),
      (d) => delete d[pick(["views", "joints"] as const)],
    ];
    let refused = 0;
    const differing: string[] = [];
    for (let i = 0; i < 400; i++) {
      const doc = animationBase();
      const rounds = 1 + Math.floor(roll() * 2);
      for (let k = 0; k < rounds; k++) {
        const animation = pick(doc.animations!);
        pick(changes)(doc, animation as unknown as Loose, (animation.moves.length > 0 ? pick(animation.moves) : {}) as unknown as Loose);
      }
      const problems = documentProblems(doc);
      const said = await verdict(doc);
      if (problems.length > 0 !== (said !== null)) differing.push(JSON.stringify({ animations: doc.animations, format: doc.format, problems, said }));
      if (said !== null) refused++;
    }
    expect(differing).toEqual([]);
    expect(refused).toBeGreaterThan(120);
    expect(refused).toBeLessThan(380);
    expect(engine.schemaErrors).toEqual([]);
  }, 120_000);

  it("a project file keeps every animation with format 8, also the moves whose target is gone", async () => {
    const files = createFileEngine(() => engine.client);
    const { views: _views, ...doc } = animationBase();
    const opened = await files.unpack(await files.pack(doc));
    expect(opened.doc.format).toBe(8);
    expect(animationsOf(opened.doc)).toEqual(animationsOf(doc));
    expect(opened.doc).toEqual(doc);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a recovery copy written without the engine opens with every animation", async () => {
    const doc = animationBase();
    const copy = await packPlain(doc, "v0.0.0");
    expect((await createFileEngine(() => engine.client).unpack(copy!)).doc).toEqual(doc);
  });

  it("a document that never had animations, or has none any more, is packed to the same bytes", async () => {
    const files = createFileEngine(() => engine.client);
    const doc = jointBase();
    const before = await files.pack(doc);
    const after = await files.pack(withAnimations(withAnimations(doc, animationsOf(animationBase())), []));
    expect(Buffer.from(after).equals(Buffer.from(before))).toBe(true);
    expect((await files.unpack(before)).doc.format).toBe(6);
  });
});
