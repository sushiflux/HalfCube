// The meshes the window holds against the real engine (the build named by HC_ENGINE_TESTING_EXE): a change of one body brings only its own triangles over, a
// undo only what changed. Skipped when the engine build is missing or does not know the list. An engine that does not know it still shows the right bodies:
// every other test against a real engine runs through the same ModelSync.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { DisplayAccuracy } from "../../../app/src/model/display-accuracy.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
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
    link.request = ((command: { type: string; heldMeshes?: unknown; omitHeldBodies?: boolean }, options: never) => {
      const { heldMeshes: _left, omitHeldBodies: _omit, ...without } = command;
      const at = performance.now();
      const handle = request((names ? command : without) as never, options);
      if (command.type !== "model.sync") return handle;
      const reply = handle.reply.then((r) => {
        const message = r.message as ModelResult;
        // With its mesh a body leaves its names and values out, too.
        for (const b of message.bodies) expect(b.held).toBe(b.mesh.held);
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

  /**
   * Two windows on two engines that do the same: one names what it holds, the other never does and gets everything every time. After every change both
   * show the same bodies, in the same order, with the same names, values and triangles.
   */
  it("over a row of changes the shown bodies are those of a window that gets everything each time", async ({ skip }) => {
    if (!(await knowsList())) skip("this engine build does not know model.sync.heldMeshes");
    const { model: start } = await scene(true);
    const twoBoxes = start.document.getSnapshot();
    await engine.client.stop();

    interface Window { model: HalfCubeModelImpl; engine: TestEngine; ready(): void; left: string[]; whole: string[]; accuracy(level: DisplayAccuracy): void }
    const open = async (names: boolean): Promise<Window> => {
      const own = await startEngine({ kind: "native", path: nativeTestingExe });
      const link = testLink(own);
      const request = link.request.bind(link);
      let level: DisplayAccuracy = "normal";
      const listeners = new Set<() => void>();
      const displayAccuracy = { get: () => level, subscribe: (l: () => void) => (listeners.add(l), () => listeners.delete(l)) };
      const w: Window = {
        engine: own,
        ready: () => link.ready(),
        left: [],
        whole: [],
        accuracy: (next) => {
          level = next;
          for (const l of listeners) l();
        },
        model: null as never,
      };
      link.request = ((command: { type: string; heldMeshes?: unknown; omitHeldBodies?: boolean }, options: never) => {
        const { heldMeshes: _left, omitHeldBodies: _omit, ...without } = command;
        const handle = request((names ? command : without) as never, options);
        if (command.type !== "model.sync") return handle;
        const reply = handle.reply.then((r) => {
          for (const b of (r.message as ModelResult).bodies) (b.held ? w.left : w.whole).push(b.bodyId);
          return r;
        });
        return { ...handle, reply };
      });
      w.model = new HalfCubeModelImpl(link, meshDocument([]), { displayAccuracy, names: { sketch: (i) => `S${i}`, extrude: (i) => `E${i}`, body: (i) => `B${i}` } });
      return w;
    };
    const windows = [await open(true), await open(false)] as const;
    const [sparing, whole] = windows;

    /** Does the same in both windows and compares. The bodies that came with everything in the window that names what it holds (each once). */
    const step = async (what: string, act: (w: Window) => unknown): Promise<string[]> => {
      for (const w of windows) {
        w.left = [];
        w.whole = [];
      }
      const views = [];
      for (const w of windows) {
        const before = w.model.getModelView().revision;
        await act(w);
        views.push(await until(w.model.subscribeModel, () => w.model.getModelView(), (v) => !v.pending && v.revision > before, what, SLOW));
      }
      const [a, b] = views as [(typeof views)[number], (typeof views)[number]];
      expect(a.bodies.map((x) => x.id)).toEqual(b.bodies.map((x) => x.id));
      expect(a.bodies).toEqual(b.bodies);
      expect(a.steps.map((s) => [s.featureId, s.state])).toEqual(b.steps.map((s) => [s.featureId, s.state]));
      expect(whole.left).toEqual([]);
      return [...new Set(sparing.whole)].sort();
    };
    const run = (id: string, params: object) => async (w: Window) => expect(await w.model.commands.run(id, params as never)).toMatchObject({ ok: true });
    const bodiesNow = () => sparing.model.getModelView().bodies;
    const solid = () => bodiesNow().filter((b) => b.kind !== "mesh").map((b) => b.id);

    // Without the mesh body of the other test (its file is not in the new engines): boxes, and what is done to them.
    const boxes = { ...twoBoxes, timeline: twoBoxes.timeline.filter((f) => f.type !== "meshImport") };
    const kept = new Set(boxes.timeline.map((f) => f.id));
    const document = { ...boxes, components: boxes.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => kept.has(b.createdBy)) })) };
    expect(await step("a document opened", (w) => w.model.document.load(document))).toEqual(solid());
    const box = (width: string) => run("box.create", { plane: "xy", width, depth: "10", height: "10" });
    expect(await step("a second box", box("20"))).toEqual(solid().slice(1));
    expect(await step("a third box of the same size as the second", box("20"))).toEqual(solid().slice(2));
    const [first, second, third] = solid() as [string, string, string];
    const stepOf = (body: string) => sparing.model.document.getSnapshot().components.flatMap((c) => c.bodies).find((b) => b.id === body)!.createdBy;

    expect(await step("a box changed", run("box.edit", { feature: stepOf(second), height: { value: 15, unit: "mm" } }))).toEqual([second]);
    expect(await step("undone", (w) => w.model.document.undo())).toEqual([second]);
    expect(await step("redone", (w) => w.model.document.redo())).toEqual([second]);
    expect(await step("undone again", (w) => w.model.document.undo())).toEqual([second]);
    // Steps that change their place: the bodies come in another order, each with its own names.
    await step("the first step moved to the end", run("timeline.move", { steps: [stepOf(first)] }));
    expect(solid()[0]).not.toBe(first);

    const face = bodiesNow().find((b) => b.id === second)!.faces.find((f) => f.plane?.normal.z === 1)!.name;
    expect(await step("a face pulled", run("extrude.create", { face: { body: second, face }, distance: "5", operation: "join" }))).toEqual([second]);
    expect(bodiesNow().find((b) => b.id === second)!.faces.length).toBeGreaterThan(0);
    const pulled = sparing.model.document.getSnapshot().timeline.at(-1)!.id;
    expect(await step("switched off", run("timeline.setSuppressed", { steps: [pulled], suppressed: true }))).toEqual([second]);
    expect(await step("switched on", run("timeline.setSuppressed", { steps: [pulled], suppressed: false }))).toEqual([second]);
    expect(await step("rolled back", run("timeline.rollTo", { before: stepOf(first) }))).toEqual([second]);
    expect(await step("rolled to the end", run("timeline.rollTo", {}))).toEqual([first, second]);

    // A preview that is given up: the document's own bodies are still held.
    const preview = { features: [pulled], build: (doc: typeof document) => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === pulled && f.type === "extrude" ? { ...f, distance: { value: 7, unit: "mm" as const } } : f)) }) };
    expect(await step("a preview", (w) => void w.model.sync.setPreview(preview))).toEqual([second]);
    expect(await step("given up", (w) => void w.model.sync.clearPreview())).toEqual([]);

    // The names the user gives are not those of the engine.
    for (const w of windows) await run("body.rename", { body: third, name: "Lid" })(w);
    expect(await step("asked again after a rename", (w) => void w.model.sync.refresh())).toEqual([]);

    expect(await step("finer", (w) => w.accuracy("fine"))).toEqual([first, second, third]);
    expect(await step("normal again", (w) => w.accuracy("normal"))).toEqual([first, second, third]);
    await step("everything computed anew", (w) => void w.model.sync.recomputeAll());

    // Another document whose steps and bodies have the same ids, then the first one again.
    const now = sparing.model.document.getSnapshot();
    const other = { ...document, documentId: "00000000-0000-4000-8000-000000000002" };
    await step("another document", (w) => w.model.document.load(other));
    await step("the first document again", (w) => w.model.document.load(now));

    // A new engine has given nothing yet, so it leaves nothing out.
    expect(
      await step("the engine started again", async (w) => {
        await w.engine.client.request({ type: "diagnostics.crash", mode: "abort" }).reply.catch(() => null);
        await w.engine.client.restart();
        w.ready();
      }),
    ).toEqual([first, second, third]);
    expect(await step("and asked again", (w) => void w.model.sync.refresh())).toEqual([]);

    for (const w of windows) {
      w.model.dispose();
      await w.engine.client.stop();
      expect(w.engine.schemaErrors).toEqual([]);
    }
    engine = await startEngine({ kind: "native", path: nativeTestingExe });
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
