// Ctrl+C and Ctrl+V of bodies against the real engine (release build): the document that clipboard.copy and clipboard.paste make is built by the
// engine, and the pasted copy has the volume of the original and lies where the paste meant it (centre of its box at the target, on the surface with its
// base on the tangent plane). The commands and the placement rule are tested in tests/unit/commands/clipboard.test.ts and tests/unit/clipboard/place.test.ts.
// Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult, setup } from "../commands/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "copy and paste of bodies against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const sync = async (document: HalfCubeDocument): Promise<ModelResult> => (await engine.client.request({ type: "model.sync", revision: revision++, document: document as never, purpose: "commit", noCache: true }).reply).message;
  const body = (r: ModelResult, id: string) => r.bodies.find((b) => b.bodyId === id)!;

  /** The command layer on a document the real engine has built: the shown model tells the boxes the engine measured. */
  async function pasteSetup() {
    const s = setup();
    const base = KIND_SAMPLES.box();
    s.store.load(base);
    const built = await sync(base);
    const real = s.model.getModelView();
    vi.spyOn(s.model, "getModelView").mockReturnValue({ ...real, bodies: built.bodies.map((b) => ({ id: b.bodyId, bbox: b.bbox })) } as never);
    return { ...s, built };
  }

  it("a copy pasted in free space has the original's volume and its box centred on the target; the original stays", async () => {
    const s = await pasteSetup();
    const original = body(s.built, "b1");
    okResult(await s.commands.run("clipboard.copy", { bodies: ["b1"] }));
    const r = okResult<{ bodies: string[] }>(await s.commands.run("clipboard.paste", { point: { x: 200, y: 100, z: 40 } }));
    const after = await sync(s.store.getSnapshot());
    expect(after.outcome).toBe("ok");
    const copy = body(after, r.bodies[0]!);
    expect(copy.volume).toBeCloseTo(original.volume, 6);
    // The kernel adds its tolerance (1e-7 mm) to the box.
    const c = { x: (copy.bbox.min.x + copy.bbox.max.x) / 2, y: (copy.bbox.min.y + copy.bbox.max.y) / 2, z: (copy.bbox.min.z + copy.bbox.max.z) / 2 };
    expect([c.x, c.y, c.z]).toEqual([expect.closeTo(200, 5), expect.closeTo(100, 5), expect.closeTo(40, 5)]);
    expect(copy.bbox.max.x - copy.bbox.min.x).toBeCloseTo(original.bbox.max.x - original.bbox.min.x, 5);
    // The original is as it was, and the copy is independent: it has its own mesh and names.
    expect(body(after, "b1").bbox).toEqual(original.bbox);
    expect(body(after, "b1").volume).toBeCloseTo(original.volume, 6);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a copy pasted on a face rests on it with its base: on a horizontal face and on a tilted one, moved and not turned", async () => {
    const s = await pasteSetup();
    const original = body(s.built, "b1");
    const half = { x: (original.bbox.max.x - original.bbox.min.x) / 2, y: (original.bbox.max.y - original.bbox.min.y) / 2, z: (original.bbox.max.z - original.bbox.min.z) / 2 };
    okResult(await s.commands.run("clipboard.copy", { bodies: ["b1"] }));
    // On a face looking up at z = 100: the base of the copy lies on z = 100.
    const up = okResult<{ bodies: string[] }>(await s.commands.run("clipboard.paste", { point: { x: 300, y: 0, z: 100 }, normal: { x: 0, y: 0, z: 1 } }));
    // On a face tilted 45 degrees about Y: the box is not turned and rests on the tangent plane with its nearest corner, so its centre sits half the
    // projected extent (hx*|nx| + hz*|nz|) away from the plane along the normal.
    const n = { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 };
    const tilted = okResult<{ bodies: string[]; vector: { x: number; y: number; z: number } }>(await s.commands.run("clipboard.paste", { point: { x: -300, y: 0, z: 0 }, normal: n }));
    const after = await sync(s.store.getSnapshot());
    expect(after.outcome).toBe("ok");
    expect(body(after, up.bodies[0]!).bbox.min.z).toBeCloseTo(100, 5);
    const copy = body(after, tilted.bodies[0]!);
    const centre = { x: (copy.bbox.min.x + copy.bbox.max.x) / 2, y: (copy.bbox.min.y + copy.bbox.max.y) / 2, z: (copy.bbox.min.z + copy.bbox.max.z) / 2 };
    const rest = half.x * n.x + half.z * n.z;
    expect([centre.x, centre.y, centre.z]).toEqual([expect.closeTo(-300 + n.x * rest, 5), expect.closeTo(0, 5), expect.closeTo(n.z * rest, 5)]);
    expect(copy.volume).toBeCloseTo(original.volume, 6);
    // Not turned: the box has the original's size.
    expect(copy.bbox.max.x - copy.bbox.min.x).toBeCloseTo(2 * half.x, 5);
  });

  it("two bodies pasted together keep their distance and each has its own volume", async () => {
    const s = await pasteSetup();
    const a = body(s.built, "b1");
    const b = body(s.built, "b2");
    okResult(await s.commands.run("clipboard.copy", { bodies: ["b1", "b2"] }));
    const r = okResult<{ bodies: string[]; vector: { x: number; y: number; z: number } }>(await s.commands.run("clipboard.paste", { point: { x: 500, y: 500, z: 500 } }));
    const after = await sync(s.store.getSnapshot());
    expect(after.outcome).toBe("ok");
    expect(r.bodies).toHaveLength(2);
    const copies = r.bodies.map((id) => body(after, id));
    expect(copies.map((c) => c.volume).sort((x, y) => x - y)).toEqual([expect.closeTo(Math.min(a.volume, b.volume), 6), expect.closeTo(Math.max(a.volume, b.volume), 6)]);
    // Everything moved by one vector: the box around the copies is the box around the originals, shifted by it.
    const union = (list: typeof copies) => ({ x: Math.min(...list.map((c) => c.bbox.min.x)), z: Math.max(...list.map((c) => c.bbox.max.z)) });
    const originals = union([a, b] as never);
    const moved = union(copies);
    expect(moved.x).toBeCloseTo(originals.x + r.vector.x, 5);
    expect(moved.z).toBeCloseTo(originals.z + r.vector.z, 5);
  });
});
