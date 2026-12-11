// The meshes the window holds against the real engine (the build named by HC_ENGINE_TESTING_EXE): a change of one body brings only its own triangles over, a
// undo only what changed. Skipped when the engine build is missing or does not know the list. An engine that does not know it still shows the right bodies:
// every other test against a real engine runs through the same ModelSync.
import { afterEach, beforeEach, expect, it } from "vitest";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { binaryStl, boxTriangles, meshDocument } from "../model/mesh-fixture.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { testLink, until } from "./helpers/model-contract.ts";

const SLOW = 120_000;
/** How many triangles the mesh file has; HALFCUBE_MESH_TIMES=<count> measures with a larger one and prints the times. */
const measured = Number(process.env["HALFCUBE_MESH_TIMES"] ?? 0);
const TRIANGLES = measured || 12_000;

describeUnless(skipUnlessNativeTesting, "the meshes the window holds, against the real engine", () => {
  let engine: TestEngine;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeTestingExe });
  });
  afterEach(() => engine.client.stop());

  /** A large mesh body and what every model.sync brought over the line. */
  async function scene(names: boolean) {
    const answers: { bytes: number; held: string[]; ms: number; refused?: true }[] = [];
    const link = testLink(engine);
    const request = link.request.bind(link);
    link.request = ((command: { type: string; heldMeshes?: unknown }, options: never) => {
      const { heldMeshes: _left, ...without } = command;
      const at = performance.now();
      const handle = request((names ? command : without) as never, options);
      if (command.type !== "model.sync") return handle;
      const reply = handle.reply.then((r) => {
        const message = r.message as { bodies: { bodyId: string; mesh: { held?: boolean } }[] };
        answers.push({ bytes: r.payload?.byteLength ?? 0, held: message.bodies.filter((b) => b.mesh.held).map((b) => b.bodyId), ms: performance.now() - at });
        return r;
      });
      return { ...handle, reply };
    });
    const model = new HalfCubeModelImpl(link, meshDocument([]), { names: { sketch: (i) => `S${i}`, extrude: (i) => `E${i}`, body: (i) => `B${i}` } });
    const boxes = Array.from({ length: TRIANGLES / 12 }, (_, k) => boxTriangles(1, 1, 1).map((t) => t.map(([x, y, z]) => [x + 2 * (k % 100), y + 2 * Math.floor(k / 100), z] as const))).flat();
    const facts = await model.meshes.read("stl", binaryStl(boxes as never));
    const release = model.meshes.hold(facts.checksum);
    expect(await model.commands.run("meshImport.create", { checksum: facts.checksum, format: "stl", unit: "mm", z: "50 mm" })).toMatchObject({ ok: true });
    release();
    expect(await model.commands.run("box.create", { plane: "xy", width: "10", depth: "10", height: "10" })).toMatchObject({ ok: true });
    const settled = (volume: number) => until(model.subscribeModel, () => model.getModelView(), (v) => !v.pending && v.purpose === "commit" && v.bodies.some((b) => b.kind !== "mesh" && Math.abs(b.volume - volume) < 1e-6), `a box of ${volume}`, SLOW);
    const bodies = (await settled(1000)).bodies;
    const step = model.document.getSnapshot().timeline.at(-1)!.id;
    const edit = (height: number) => model.commands.run("box.edit", { feature: step, height: { value: height, unit: "mm" } });
    return { model, answers, settled, edit, mesh: bodies.find((b) => b.kind === "mesh")! };
  }

  /** Whether this build knows the list; one that does not refuses the command with bad_message. */
  const knowsList = () => engine.client.request({ type: "model.sync", revision: 1, document: meshDocument([]), purpose: "commit", heldMeshes: [{ meshKey: "none", revision: 1 }] }).reply.then(
    () => true,
    (error: unknown) => {
      expect(error).toMatchObject({ code: "bad_message", message: expect.stringContaining('has no field "heldMeshes"') });
      return false;
    },
  );

  it("a change of another body does not bring the mesh again, and what is shown is the same mesh", async ({ skip }) => {
    if (!(await knowsList())) skip("this engine build does not know model.sync.heldMeshes");
    const s = await scene(true);
    s.answers.length = 0;
    expect(await s.edit(20)).toMatchObject({ ok: true });
    const after = (await s.settled(2000)).bodies;
    const large = after.find((b) => b.kind === "mesh")!;
    expect(large.meshKey).toBe(s.mesh.meshKey);
    expect(large.mesh).toBe(s.mesh.mesh);
    expect(large.mesh.triangleFace).toHaveLength(TRIANGLES);
    for (const a of s.answers) {
      expect(a.held).toContain(large.id);
      expect(a.bytes).toBeLessThan(20_000);
    }
    // Undo goes back to the shape before: only the box comes over.
    s.answers.length = 0;
    s.model.document.undo();
    await s.settled(1000);
    expect(s.answers.every((a) => a.bytes < 20_000)).toBe(true);
    // Everything is computed anew: whether the mesh comes again is the engine's business, the picture is the same.
    await s.model.sync.recomputeAll();
    expect((await s.settled(1000)).bodies.find((b) => b.kind === "mesh")!.mesh.positions).toEqual(s.mesh.mesh.positions);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it.runIf(measured > 0)("times", async () => {
    for (const names of [false, true]) {
      // Revisions only grow in one engine: each model has its own.
      await engine.client.stop();
      engine = await startEngine({ kind: "native", path: nativeTestingExe });
      const s = await scene(names);
      const rows: { change: number; bytes: number; sync: number }[] = [];
      for (const height of [20, 30, 40, 50, 60]) {
        s.answers.length = 0;
        const at = performance.now();
        await s.edit(height);
        await s.settled(100 * height);
        rows.push({ change: performance.now() - at, bytes: s.answers.reduce((n, a) => n + a.bytes, 0), sync: s.answers.reduce((n, a) => n + a.ms, 0) });
      }
      expect(rows).toHaveLength(5);
      const median = (of: (r: (typeof rows)[number]) => number) => rows.map(of).sort((a, b) => a - b)[2]!;
      console.info(`${names ? "held" : "in full"}: ${TRIANGLES} triangles, change ${median((r) => r.change).toFixed(1)} ms, answers ${s.answers.length}, ${(median((r) => r.bytes) / 1e6).toFixed(3)} MB, waiting for the engine ${median((r) => r.sync).toFixed(1)} ms`);
    }
  }, SLOW);
});
