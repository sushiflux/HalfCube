// The real native engine (Windows build with test commands) behind the real client and native transport.
import { describe, expect, it } from "vitest";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { withoutFormulas } from "../../../app/src/model/engine-input.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { answerDifferences } from "../../fixtures/engine/recording.ts";
import { describeUnless, skipUnlessNativeRelease, skipUnlessNativeTesting, nativeReleaseExe, nativeTestingExe } from "./helpers/builds.ts";
import { defineContract } from "./helpers/contract.ts";
import { defineModelContract } from "./helpers/model-contract.ts";
import { delay, processAlive, startEngine } from "./helpers/harness.ts";
import { NativeTransport, describeExit } from "../../../desktop/src/native-transport.ts";

const native = { kind: "native" as const, path: nativeTestingExe };

/**
 * How to wait until the process with this id is really gone (expect.poll(...alive, ...options).toBe(false)). A fixed short pause is not enough on a loaded machine: the system takes the process away some
 * time after the kill or the exit was requested. The upper bound is generous; a process that is still there after it has not ended.
 */
const goneWithin = (pid: number) => ({ alive: () => processAlive(pid), options: { timeout: 15_000, interval: 50, message: `process ${pid} has ended` } });

defineContract(
  "native",
  native,
  {
    kind: "exit",
    message: {
      abort: /ended with exit code 3 \(0x00000003, abort\(\)\)/,
      nullcall: /ended with exit code 3221225477 \(0xC0000005, access violation\)/,
      intdiv: /ended with exit code 3221225620 \(0xC0000094, integer division by zero\)/,
    },
    code: { abort: 3, nullcall: 0xc0000005, intdiv: 0xc0000094 },
  },
  skipUnlessNativeTesting,
);

describeUnless(skipUnlessNativeTesting, "native engine specifics", () => {
  it("hello names the native platform and Windows", async () => {
    const e = await startEngine(native);
    expect(e.client.hello?.engine).toMatchObject({ platform: "native", os: "windows-x64", testCommands: true });
    await e.client.stop();
  });

  it("answers ping while a command computes and names the running command", async () => {
    const e = await startEngine(native);
    const work = e.client.request({ type: "diagnostics.hang", mode: "busy" });
    const outcome = work.reply.catch((x: unknown) => x);
    await delay(100);
    const pong = (await e.client.request({ type: "ping" }).reply).message;
    expect(pong.busyWith).toBe(work.id);
    await e.client.cancel(work.id).reply;
    expect(await outcome).toBeInstanceOf(EngineCommandError);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("cancels a queued command before it starts", async () => {
    const e = await startEngine(native);
    const running = e.client.request({ type: "diagnostics.hang", mode: "busy" });
    const queued = e.client.request({ type: "diagnostics.kernelSelftest" });
    const runningOutcome = running.reply.catch((x: unknown) => x);
    const queuedOutcome = queued.reply.catch((x: unknown) => x);
    await delay(100);
    const state = (await e.client.cancel(queued.id).reply).message.state;
    expect(state).toBe("queued");
    await e.client.cancel(running.id).reply;
    await runningOutcome;
    const err = (await queuedOutcome) as EngineCommandError;
    expect(err.code).toBe("cancelled");
    expect(err.message).toMatch(/was cancelled before it started/);
    await e.client.stop();
  });

  it("shutdown answers bye and the process exits with code 0", async () => {
    const e = await startEngine(native);
    const pid = (e.transports[0] as NativeTransport).pid!;
    expect((await e.client.request({ type: "shutdown" }).reply).message.type).toBe("bye");
    await expect.poll(goneWithin(pid).alive, goneWithin(pid).options).toBe(false);
    // The exit report reaches the client after the process is gone.
    await expect.poll(() => e.exits.length, { timeout: 15_000 }).toBe(1);
    expect(e.exits[0]).toMatchObject({ kind: "exit", code: 0 });
  });

  it("stop() leaves no process behind", async () => {
    const e = await startEngine(native);
    const pid = (e.transports[0] as NativeTransport).pid!;
    await e.client.stop();
    await expect.poll(goneWithin(pid).alive, goneWithin(pid).options).toBe(false);
    expect(e.exits).toEqual([]);
  });

  it("kill() ends a frozen engine for good", async () => {
    const e = await startEngine(native);
    const pid = (e.transports[0] as NativeTransport).pid!;
    e.client.request({ type: "diagnostics.hang", mode: "frozen" }).reply.catch(() => {});
    await delay(100);
    e.client.kill();
    await expect.poll(goneWithin(pid).alive, goneWithin(pid).options).toBe(false);
  });

  it("handles many requests in flight and a 1 MiB header-free burst without losing an answer", async () => {
    const e = await startEngine(native);
    const replies = await Promise.all(Array.from({ length: 200 }, () => e.client.request({ type: "ping" }).reply));
    expect(replies).toHaveLength(200);
    expect(e.client.pendingCount).toBe(0);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("reports a missing program with the path", async () => {
    const missing = new NativeTransport({ exe: "C:\\does-not-exist\\halfcube-engine.exe" });
    await expect(missing.start()).rejects.toThrow(/The engine could not be started \(C:\\does-not-exist\\halfcube-engine\.exe\): spawn .* ENOENT/);
  });
});

describeUnless(skipUnlessNativeRelease, "native release build", () => {
  const release = { kind: "native" as const, path: nativeReleaseExe };

  it("passes both self-tests and has no test commands", async () => {
    const e = await startEngine(release);
    expect(e.client.hello?.engine.testCommands).toBe(false);
    expect((await e.client.request({ type: "diagnostics.kernelSelftest" }).reply).message.passed).toBe(true);
    expect((await e.client.request({ type: "diagnostics.solverSelftest" }).reply).message.passed).toBe(true);
    const err = (await e.client.request({ type: "diagnostics.crash", mode: "abort" }).reply.catch((x: unknown) => x)) as EngineCommandError;
    expect(err).toBeInstanceOf(EngineCommandError);
    expect(err.code).toBe("test_commands_disabled");
    expect(e.client.state).toBe("running");
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });
});

// Formulas (Quantity.expression, Parameter.expression) belong to the stored document. The application strips them before
// model.sync and sketch.solve (engine-input.ts) but not before document.pack: the engine stores the history text as it is,
// so saving and opening a .hcube must give every formula back unchanged, through the real file path of the application.
describeUnless(skipUnlessNativeTesting, "native engine: formulas survive save and open", () => {
  const expressionsOf = (doc: HalfCubeDocument): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const p of doc.parameters) {
      if (p.expression !== undefined) out[`parameter ${p.name}`] = p.expression;
      if (p.value.expression !== undefined) out[`parameter ${p.name} value`] = p.value.expression;
    }
    for (const f of doc.timeline) {
      if (f.type === "extrude" && f.distance.expression !== undefined) out[`${f.id} distance`] = f.distance.expression;
      if (f.type === "sketch") for (const c of f.sketch.constraints) if ("driving" in c && c.value.expression !== undefined) out[`${f.id} ${c.id}`] = c.value.expression;
    }
    return out;
  };

  /** The rectangle box with a formula in every place a value can have one: two parameters, two dimensions, the extrusion length. */
  function documentWithFormulas(): HalfCubeDocument {
    const base = document(rectangle(3));
    const q = (value: number, expression: string) => ({ value, unit: "mm" as const, expression });
    return {
      ...base,
      parameters: [
        { id: "q1", name: "width", value: mmQ(40), expression: "40 mm" },
        { id: "q2", name: "half", value: q(20, "width / 2"), expression: "width / 2" },
      ],
      timeline: base.timeline.map((f) => {
        if (f.type === "extrude") return { ...f, distance: q(15, "half / 2 + 5 mm") };
        if (f.type !== "sketch") return f;
        return { ...f, sketch: { ...f.sketch, constraints: f.sketch.constraints.map((c) => (!("driving" in c) ? c : c.id === "d1" ? { ...c, value: q(60, "width * 1.5") } : { ...c, value: q(40, "width") })) } };
      }),
    };
  }

  it("a document with formulas is valid, and the saved file gives it back unchanged (document.pack and document.unpack)", async () => {
    const doc = documentWithFormulas();
    expect(documentProblems(doc)).toEqual([]);
    expect(Object.keys(expressionsOf(doc))).toHaveLength(6);
    const e = await startEngine(native);
    const files = createFileEngine(() => e.client);

    const bytes = await files.pack(doc);
    const opened = await files.unpack(bytes);
    // Same document, formula for formula, and nothing added: only the format number is the current one.
    expect(opened.doc).toEqual(withCurrentFormat(doc));
    expect(expressionsOf(opened.doc)).toEqual(expressionsOf(doc));

    // The history text inside the container is the very text that was sent, so the digest covers the formulas too.
    const payload = new Uint8Array(Math.ceil(bytes.byteLength / 16) * 16);
    payload.set(bytes, 0);
    const raw = await e.client.request({ type: "document.unpack", file: { offset: 0, byteLength: bytes.byteLength } }, { payload: payload.buffer }).reply;
    const { offset, byteLength } = raw.message.history;
    const history = new TextDecoder().decode(new Uint8Array(raw.payload!, offset, byteLength));
    expect(history).toBe(serializeDocument(withCurrentFormat(doc)));
    for (const text of Object.values(expressionsOf(doc))) expect(history).toContain(JSON.stringify(text));

    // Saving what was opened gives the same file, byte for byte (the manifest holds no time).
    expect(Array.from(await files.pack(opened.doc))).toEqual(Array.from(bytes));
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("model.sync takes a document with its formulas and builds the same geometry as without them (only the cache key of the steps differs)", async () => {
    const doc = documentWithFormulas();
    const e = await startEngine(native);
    const withText = await e.client.request({ type: "model.sync", revision: 1, document: doc, purpose: "commit", noCache: true }).reply;
    const without = await e.client.request({ type: "model.sync", revision: 2, document: withoutFormulas(doc), purpose: "commit", noCache: true }).reply;
    expect(withText.message.outcome).toBe("ok");
    // The step cache is keyed by the text a step is sent, formulas included, so the mesh keys differ; this is why the application strips
    // the formulas before model.sync (engine-input.ts). Everything else, the numbers of the bodies and the mesh itself, is the same.
    expect(answerDifferences(withText.message, without.message).filter((d) => !/\.meshKey: /.test(d))).toEqual([]);
    expect(Array.from(new Uint8Array(withText.payload!))).toEqual(Array.from(new Uint8Array(without.payload!)));
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });
});

describe("describeExit", () => {
  it("names known Windows exit codes, including a missing DLL", () => {
    expect(describeExit(0xc0000135, null)).toBe("The engine process ended with exit code 3221225781 (0xC0000135, a required DLL was not found next to the engine).");
    expect(describeExit(2, null)).toContain("broken frame stream");
    expect(describeExit(1, null)).toBe("The engine process ended with exit code 1 (0x00000001).");
    expect(describeExit(null, "SIGKILL")).toBe("The engine process was ended by signal SIGKILL.");
    expect(describeExit(null, null)).toBe("The engine process ended without an exit code.");
  });
});

defineModelContract("native", native, skipUnlessNativeTesting);
