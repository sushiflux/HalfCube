// The engine of the browser demo: the real WebAssembly module, through the worker and the host the page uses. Skipped, with the reason in the name, when the
// module is not built (engine/scripts/build-wasm.ps1 -Demo, with and without -TestCommands).
import { afterEach, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { exampleDocument, examplePacked } from "../../../app/src/demo/examples.ts";
import { EXAMPLE_IDS } from "../../../app/src/demo/files.ts";
import { EngineCrashedError } from "../../../app/src/engine/errors.ts";
import { PROTOCOL_VERSION } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { okResult } from "../commands/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { demoEngine, demoTestingEngine, skipUnless, startDemoEngine } from "./helpers/wasm-engine.ts";

const SLOW = 120_000;
const running: TestEngine[] = [];
const keep = (e: TestEngine): TestEngine => {
  running.push(e);
  return e;
};
afterEach(async () => {
  for (const e of running.splice(0)) {
    await e.client.stop();
    if (e.schemaErrors.length > 0) throw new Error(e.schemaErrors.join("\n"));
  }
});

const modelOf = (engine: TestEngine, doc: HalfCubeDocument): HalfCubeModelImpl =>
  new HalfCubeModelImpl(realLink(engine), doc, { names: { sketch: (i) => `Sketch${i}`, extrude: (i) => `Extrude${i}`, body: (i) => `Body${i}` } });

/** Computes the whole document; every step has to be fine. The volumes of its bodies. */
async function volumes(model: HalfCubeModelImpl): Promise<number[]> {
  const done = await model.sync.refresh();
  if (done.kind !== "done") throw new Error(done.kind);
  expect(done.value.message.steps.filter((s) => s.state === "error")).toEqual([]);
  expect(documentProblems(model.document.getSnapshot())).toEqual([]);
  return model.getModelView().bodies.map((b) => b.volume);
}

describeUnless(skipUnless(demoEngine), "the engine of the demo", () => {
  it("says what it is, and passes both self-tests", async () => {
    const { client } = keep(await startDemoEngine(demoEngine));
    expect(client.hello).toMatchObject({ protocol: PROTOCOL_VERSION, engine: { platform: "wasm", testCommands: false }, capabilities: { pingWhileBusy: false, cancelWhileBusy: false } });
    expect((await client.request({ type: "diagnostics.kernelSelftest" }).reply).message.passed).toBe(true);
    expect((await client.request({ type: "diagnostics.solverSelftest" }).reply).message.passed).toBe(true);
  }, SLOW);

  it.each(EXAMPLE_IDS)("opens and computes the example %s in both languages", async (id) => {
    const results: number[][] = [];
    for (const language of ["de", "en"] as const) {
      const engine = keep(await startDemoEngine(demoEngine));
      const { doc } = await createFileEngine(() => engine.client).unpack(await examplePacked(id, language));
      expect(doc).toEqual(exampleDocument(id, language));
      results.push(await volumes(modelOf(engine, doc)));
    }
    expect(results[0]!.length).toBeGreaterThan(0);
    expect(results[1]).toEqual(results[0]);
  }, SLOW);

  it("follows a changed parameter: the shelf has one, two and three compartments", async () => {
    const engine = keep(await startDemoEngine(demoEngine));
    const model = modelOf(engine, exampleDocument("shelf", "en"));
    const width = model.document.getSnapshot().parameters.find((p) => p.name === "Width")!;
    const depth = 80;
    const solid = (w: number, n: number) => (w * 100 - (w - 20 - (n - 1) * 5) * 80) * depth;
    for (const [w, n] of [[300, 3], [200, 2], [100, 1]] as const) {
      okResult(await model.commands.run("parameter.set", { id: width.id, value: `${w} mm` }));
      const [volume] = await volumes(model);
      expect(volume).toBeCloseTo(solid(w, n), 3);
    }
  }, SLOW);

  it("computes parts at several places, and keeps them in the file it saves and opens again", async () => {
    const engine = keep(await startDemoEngine(demoEngine));
    const doc = occurrenceBase();
    const placed = await volumes(modelOf(engine, doc));
    // Each body is computed once, whatever number of places its part has; no step fails.
    expect(placed).toHaveLength(doc.components.reduce((n, c) => n + c.bodies.length, 0));
    const files = createFileEngine(() => engine.client);
    expect((await files.unpack(await files.pack(doc))).doc).toEqual(doc);
  }, SLOW);

  it("does not contain the import and export of other file formats", async () => {
    const { client } = keep(await startDemoEngine(demoEngine));
    const read = client.request({ type: "cad.read", file: { offset: 0, byteLength: 84 } }, { payload: new ArrayBuffer(84) });
    expect(await read.reply.catch((e: unknown) => e)).toMatchObject({ code: "unknown_command" });
  }, SLOW);
});

describeUnless(skipUnless(demoEngine) || skipUnlessNativeRelease, "the demo and the program", () => {
  it.each(EXAMPLE_IDS)("compute the example %s alike, and the program reads what the demo saves", async (id) => {
    const demo = keep(await startDemoEngine(demoEngine));
    const program = keep(await startEngine({ kind: "native", path: nativeReleaseExe }));
    const doc = exampleDocument(id, "de");
    const inDemo = await volumes(modelOf(demo, doc));
    const saved = await createFileEngine(() => demo.client).pack(doc);
    const { doc: read } = await createFileEngine(() => program.client).unpack(saved);
    expect(read).toEqual(doc);
    const inProgram = await volumes(modelOf(program, read));
    expect(inDemo).toHaveLength(inProgram.length);
    inDemo.forEach((v, i) => expect(Math.abs(v / inProgram[i]! - 1)).toBeLessThan(1e-9));
  }, SLOW);
});

describeUnless(skipUnless(demoTestingEngine), "the demo's engine when it fails", () => {
  it.each([
    ["abort", /^The WebAssembly engine crashed: RuntimeError: (Aborted\(|unreachable)/],
    ["nullcall", /^The WebAssembly engine crashed: RuntimeError: .*function/],
    ["intdiv", /^The WebAssembly engine crashed: RuntimeError: divide by zero/],
  ] as const)("a crash (%s) ends the engine with its reason, and a new one starts", async (mode, reason) => {
    const { client } = keep(await startDemoEngine(demoTestingEngine));
    const failed = await client.request({ type: "diagnostics.crash", mode }).reply.catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(EngineCrashedError);
    expect((failed as EngineCrashedError).info).toMatchObject({ kind: "error", message: expect.stringMatching(reason) as unknown });
    await client.restart();
    expect((await client.request({ type: "ping" }).reply).message.type).toBe("pong");
  }, SLOW);

  it("a silent engine is ended after the limit", async () => {
    const { client } = keep(await startDemoEngine(demoTestingEngine, { silenceMs: 400 }));
    const failed = await client.request({ type: "diagnostics.hang", mode: "frozen" }).reply.catch((e: unknown) => e);
    expect((failed as EngineCrashedError).info).toMatchObject({ kind: "hang", message: "The engine gave no sign of life for 0.4 s. The engine worker was ended." });
    await client.restart();
    expect((await client.request({ type: "ping" }).reply).message.type).toBe("pong");
  }, SLOW);

  it("a cancelled request that does not end stops the engine after the grace time", async () => {
    const { client } = keep(await startDemoEngine(demoTestingEngine, { cancelGraceMs: 200 }));
    const request = client.request({ type: "diagnostics.hang", mode: "frozen" });
    const failed = request.reply.catch((e: unknown) => e);
    client.cancel(request.id, { user: true }).reply.catch(() => undefined);
    expect((await failed as EngineCrashedError).info).toMatchObject({ kind: "hang", stuckRequest: request.id });
  }, SLOW);
});

describe("an engine that is not there", () => {
  it("is told with its address", async () => {
    await expect(startDemoEngine("/nowhere/halfcube-engine.mjs")).rejects.toThrow(/The WebAssembly engine could not be started from file:\/\/\/.*nowhere\/halfcube-engine\.mjs: /);
  });
  it("an empty document needs nothing of it", () => {
    expect(documentProblems(createEmptyDocument({ rootName: "Part", documentId: "d" }))).toEqual([]);
  });
});
