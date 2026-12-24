// Engine client against a scripted fake transport: correlation, errors, interim messages, superseding, crash and hang
// handling, restart. No engine process involved; the contract tests (native.test.ts) cover the real ones.
import { describe, expect, it } from "vitest";
import { ENGINE_START_LIMIT_MS } from "../../../app/src/engine/bridge.ts";
import { EngineClient, protocolRefusal, type EngineClientOptions } from "../../../app/src/engine/client.ts";
import {
  EngineCommandError,
  EngineCrashedError,
  EngineNotRunningError,
  EngineRefusedError,
  EngineRequestTooLargeError,
  EngineSupersededError,
  EngineUserCancelledError,
  isCancelled,
  tooLargeForMessage,
} from "../../../app/src/engine/errors.ts";
import { fingerprint } from "../../../app/src/engine/hang-guard.ts";
import { DOCUMENT_FORMAT, PROTOCOL_ID, PROTOCOL_VERSION, type EngineMessage } from "../../../app/src/engine/generated/protocol.ts";
import type { ExitInfo } from "../../../app/src/engine/transport.ts";
import { FakeTransport, healthyEngine, helloResult } from "./helpers/fake-transport.ts";
import { ManualClock } from "./helpers/manual-clock.ts";

function setup(extra: Partial<EngineClientOptions> = {}) {
  const transports: FakeTransport[] = [];
  const clock = new ManualClock();
  const exits: ExitInfo[] = [];
  const unsolicited: EngineMessage[] = [];
  const client = new EngineClient({
    createTransport: () => {
      const t = new FakeTransport();
      t.autoReply = healthyEngine;
      transports.push(t);
      return t;
    },
    clock,
    clientName: "unit-test",
    onExit: (i) => exits.push(i),
    onUnsolicited: (m) => unsolicited.push(m),
    ...extra,
  });
  return { client, transports, clock, exits, unsolicited, current: () => transports.at(-1)! };
}

describe("the handshake check", () => {
  it("takes an engine of the same protocol that reads the document format this program writes", () => {
    expect(protocolRefusal({ protocol: PROTOCOL_VERSION, protocolId: PROTOCOL_ID, documentFormat: DOCUMENT_FORMAT })).toBeUndefined();
  });
  it("refuses one of the same protocol that is older than the documents, with both versions named", () => {
    const said = protocolRefusal({ protocol: PROTOCOL_VERSION, protocolId: PROTOCOL_ID, documentFormat: DOCUMENT_FORMAT - 1 });
    expect(said).toContain(`format version ${DOCUMENT_FORMAT}`);
    expect(said).toContain(`up to version ${DOCUMENT_FORMAT - 1}`);
    expect(said).toContain("different builds");
  });
});

describe("EngineClient start", () => {
  it("performs the hello handshake with the current protocol and the client name", async () => {
    const { client, current } = setup();
    const hello = await client.start();
    expect(hello.engine.name).toBe("halfcube-engine");
    expect(current().sent[0]).toMatchObject({ type: "hello", id: 1, raw: { protocol: PROTOCOL_VERSION, protocolId: PROTOCOL_ID, client: "unit-test" } });
    expect(client.state).toBe("running");
    expect(client.hello).toBe(hello);
    expect(client.transportKind).toBe("native");
  });

  it("rejects with the engine's own text when the handshake is refused, and stops that engine", async () => {
    let refusing!: FakeTransport;
    const client = new EngineClient({
      createTransport: () => {
        refusing = new FakeTransport();
        refusing.autoReply = (cmd, t) =>
          t.say({ type: "error", replyTo: cmd.id, code: "protocol_mismatch", message: "The engine speaks protocol version 1, the client asked for 99.", command: "hello" });
        return refusing;
      },
    });
    await expect(client.start()).rejects.toMatchObject({ name: "EngineCommandError", code: "protocol_mismatch" });
    expect(refusing.killed).toBe(true);
    expect(client.state).toBe("down");
  });

  it("refuses an engine that answers with another protocol id and names both ids", async () => {
    let other!: FakeTransport;
    const client = new EngineClient({
      createTransport: () => {
        other = new FakeTransport();
        other.autoReply = (cmd, t) => t.say({ ...helloResult(cmd.id), protocolId: "0123456789abcdef" });
        return other;
      },
    });
    const refusal = client.start().catch((e: unknown) => e);
    const error = (await refusal) as { name: string; code: string; message: string };
    expect(error).toMatchObject({ name: "EngineCommandError", code: "protocol_mismatch" });
    expect(error.message).toContain(`This program speaks protocol "${PROTOCOL_ID}" (version ${PROTOCOL_VERSION})`);
    expect(error.message).toContain(`answered with protocol "0123456789abcdef" (version ${PROTOCOL_VERSION})`);
    expect(other.killed).toBe(true);
    expect(client.state).toBe("down");
  });

  it("refuses an engine whose answer carries no protocol id", async () => {
    const client = new EngineClient({
      createTransport: () => {
        const t = new FakeTransport();
        t.autoReply = (cmd, tr) => {
          const { protocolId: _omitted, ...old } = helloResult(cmd.id);
          tr.say(old);
        };
        return t;
      },
    });
    await expect(client.start()).rejects.toThrow("nothing (no protocolId in the answer)");
  });

  it("gives an engine the time Windows takes to check its files, and stops one that never answers", async () => {
    const { client, transports, clock } = setup({
      createTransport: () => {
        const t = new FakeTransport(); // answers nothing by itself
        transports.push(t);
        return t;
      },
    });
    const start = client.start();
    await Promise.resolve();
    clock.advance(60_000); // the first start after an update took 43 s where it was measured
    expect(transports[0]!.killed).toBe(false);
    transports[0]!.say(helloResult(1));
    await expect(start).resolves.toMatchObject({ type: "helloResult" });

    client.kill();
    const silent = client.start();
    await Promise.resolve();
    clock.advance(ENGINE_START_LIMIT_MS);
    expect(transports[1]!.killed).toBe(false); // the main process ends it first, with the fuller report
    clock.advance(10_000);
    await expect(silent).rejects.toMatchObject({ info: { kind: "hang", message: expect.stringContaining("hello (request 1) within 130 s") } });
  });

  it("rejects with the transport's cause when the engine cannot be started", async () => {
    const t = new FakeTransport();
    t.startError = new Error("The engine could not be started (C:\\x\\engine.exe): spawn ENOENT");
    const client = new EngineClient({ createTransport: () => t });
    await expect(client.start()).rejects.toThrow(/spawn ENOENT/);
    expect(client.state).toBe("down");
    expect(t.killed).toBe(true);
  });

  it("refuses a second start while an engine runs", async () => {
    const { client } = setup();
    await client.start();
    await expect(client.start()).rejects.toThrow(/already started/);
  });
});

describe("EngineClient requests", () => {
  it("correlates answers by replyTo, also when they arrive out of order", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const a = client.request({ type: "ping" });
    const b = client.request({ type: "diagnostics.kernelSelftest" });
    expect([a.id, b.id]).toEqual([2, 3]);
    current().say({ type: "kernelSelftestResult", replyTo: 3, passed: true });
    current().say({ type: "pong", replyTo: 2, busyWith: null, queued: 0 });
    expect((await b.reply).message.type).toBe("kernelSelftestResult");
    expect((await a.reply).message.type).toBe("pong");
    expect(client.pendingCount).toBe(0);
  });

  it("rejects with EngineCommandError carrying code, text, detail and command", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = (cmd, t) =>
      t.say({ type: "error", replyTo: cmd.id, code: "internal", message: "Command failed inside the engine.", detail: "std::bad_alloc", command: cmd.type });
    const err = await client.request({ type: "diagnostics.solverSelftest" }).reply.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineCommandError);
    expect(err).toMatchObject({ code: "internal", message: "Command failed inside the engine.", detail: "std::bad_alloc", command: "diagnostics.solverSelftest" });
  });

  it("carries the size of an answer that was too large to be sent, and goes on", async () => {
    const { client, current, exits } = setup();
    await client.start();
    current().autoReply = (cmd, t) =>
      t.say({ type: "error", replyTo: cmd.id, code: "answer_too_large", message: "too large", command: cmd.type, answer: { part: "header", bytes: 300, allowed: 200 } });
    const err = await client.request({ type: "diagnostics.solverSelftest" }).reply.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineCommandError);
    expect(tooLargeForMessage(err)).toEqual({ direction: "answer", bytes: 300, allowed: 200 });
    expect(client.state).toBe("running");
    expect(exits).toEqual([]);
  });

  it("does not send a request that is too large, and the connection stays", async () => {
    const { client, current, exits } = setup({ maxHeaderBytes: 1000 });
    await client.start();
    const sent = current().sent.length;
    // Counted in bytes as sent: 400 characters of three bytes each.
    const err = await client.request({ type: "cad.read", file: { offset: 0, byteLength: 1 }, format: "\u20ac".repeat(400) } as never).reply.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EngineRequestTooLargeError);
    expect(tooLargeForMessage(err)).toMatchObject({ direction: "request", allowed: 1000 });
    expect((err as EngineRequestTooLargeError).bytes).toBeGreaterThan(1200);
    expect(current().sent).toHaveLength(sent);
    expect(client.pendingCount).toBe(0);
    expect(client.state).toBe("running");
    expect(exits).toEqual([]);
    expect(tooLargeForMessage(new Error("other"))).toBeNull();
  });

  it("recognises a cancelled command", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = (cmd, t) => t.say({ type: "error", replyTo: cmd.id, code: "cancelled", message: "cancelled" });
    const err = await client.request({ type: "diagnostics.hang", mode: "busy" }).reply.catch((e: unknown) => e);
    expect(isCancelled(err)).toBe(true);
  });

  it("hands messages without an open request to onUnsolicited", async () => {
    const { client, current, unsolicited } = setup();
    await client.start();
    current().say({ type: "error", replyTo: null, code: "bad_message", message: "not JSON" });
    current().say({ type: "pong", replyTo: 999, busyWith: null, queued: 0 });
    expect(unsolicited.map((m) => m.type)).toEqual(["error", "pong"]);
  });

  it("routes interim messages to onProgress and keeps the request open", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const seen: string[] = [];
    const h = client.request({ type: "diagnostics.hang", mode: "busy", ms: 100 }, { onProgress: (m) => seen.push(`${m.type}`) });
    current().say({ type: "progress", replyTo: h.id, done: 1, of: 4 });
    current().say({ type: "progress", replyTo: h.id, done: 2, of: 4 });
    expect(client.pendingCount).toBe(1);
    current().say({ type: "hangResult", replyTo: h.id, mode: "busy", ms: 100 });
    expect((await h.reply).message.type).toBe("hangResult");
    expect(seen).toEqual(["progress", "progress"]);
  });

  it("rejects at once when no engine is running", async () => {
    const { client } = setup();
    await expect(client.request({ type: "ping" }).reply).rejects.toBeInstanceOf(EngineNotRunningError);
  });

  it("rejects when the transport throws on send", async () => {
    const { client, current } = setup();
    await client.start();
    current().killed = true;
    await expect(client.request({ type: "ping" }).reply).rejects.toThrow(/Sending ping \(request 2\) to the engine failed/);
    expect(client.pendingCount).toBe(0);
  });
});

describe("EngineClient cancel and superseding", () => {
  it("sends the cancel command for the target request", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const work = client.request({ type: "diagnostics.hang", mode: "busy" });
    client.cancel(work.id);
    expect(current().last("cancel").raw).toMatchObject({ target: work.id });
  });

  it("drops the answer of a superseded request, cancels it in the engine and delivers the newer one", async () => {
    const { client, current, unsolicited } = setup();
    await client.start();
    current().autoReply = null;
    const first = client.request({ type: "diagnostics.hang", mode: "busy", ms: 50 }, { supersedeKey: "drag" });
    const second = client.request({ type: "diagnostics.hang", mode: "busy", ms: 50 }, { supersedeKey: "drag" });
    await expect(first.reply).rejects.toBeInstanceOf(EngineSupersededError);
    const cancel = current().last("cancel");
    expect(cancel.raw).toMatchObject({ target: first.id });
    // The engine still answers everything it was sent; none of that may leak.
    current().say({ type: "cancelResult", replyTo: cancel.id, target: first.id, state: "running" });
    current().say({ type: "error", replyTo: first.id, code: "cancelled", message: "cancelled" });
    current().say({ type: "hangResult", replyTo: second.id, mode: "busy", ms: 50 });
    expect((await second.reply).message).toMatchObject({ type: "hangResult" });
    expect(unsolicited).toEqual([]);
    expect(client.pendingCount).toBe(0);
  });

  it("does not cancel a superseded request when asked not to", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const first = client.request({ type: "diagnostics.hang", mode: "busy" }, { supersedeKey: "k" });
    client.request({ type: "diagnostics.hang", mode: "busy" }, { supersedeKey: "k", cancelSuperseded: false });
    await expect(first.reply).rejects.toBeInstanceOf(EngineSupersededError);
    expect(current().sent.filter((s) => s.type === "cancel")).toHaveLength(0);
  });

  it("does not supersede requests with other keys", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const a = client.request({ type: "ping" }, { supersedeKey: "a" });
    client.request({ type: "ping" }, { supersedeKey: "b" });
    current().say({ type: "pong", replyTo: a.id, busyWith: null, queued: 0 });
    await expect(a.reply).resolves.toBeDefined();
  });
});

describe("EngineClient crash handling", () => {
  it("rejects every open request with the exit info and reports once", async () => {
    const { client, current, exits } = setup();
    await client.start();
    current().autoReply = null;
    const a = client.request({ type: "diagnostics.kernelSelftest" });
    const b = client.request({ type: "diagnostics.solverSelftest" });
    const info: ExitInfo = { kind: "exit", message: "The engine process ended with exit code 3221225477 (0xC0000005, access violation).", code: 0xc0000005 };
    current().die(info);
    // The report names the request the engine was on: the oldest open request of the serial lane.
    const reported: ExitInfo = { ...info, culprit: { id: a.id, type: "diagnostics.kernelSelftest", fingerprint: fingerprint({ type: "diagnostics.kernelSelftest" }), strikes: 1, userCancelled: false } };
    for (const r of [a, b]) {
      const e = await r.reply.catch((x: unknown) => x);
      expect(e).toBeInstanceOf(EngineCrashedError);
      expect((e as EngineCrashedError).info).toEqual(reported);
    }
    expect(exits).toEqual([reported]);
    expect(client.state).toBe("down");
    expect(client.hello).toBeNull();
    await expect(client.request({ type: "ping" }).reply).rejects.toBeInstanceOf(EngineNotRunningError);
  });

  it("closes the connection when the engine sends a header that is not JSON", async () => {
    const { client, current, exits } = setup();
    await client.start();
    current().autoReply = null;
    const pending = client.request({ type: "ping" });
    current().onMessage?.("{not json", null);
    await expect(pending.reply).rejects.toBeInstanceOf(EngineCrashedError);
    expect(exits).toHaveLength(1);
    expect(exits[0]!.kind).toBe("error");
    expect(exits[0]!.message).toMatch(/cannot be read/);
    expect(current().killed).toBe(true);
  });

  it("ignores late events of an engine that was replaced", async () => {
    const { client, transports, exits } = setup();
    await client.start();
    const old = transports[0]!;
    await client.restart();
    expect(old.killed).toBe(true);
    old.die({ kind: "exit", message: "late" });
    old.say({ type: "pong", replyTo: 1, busyWith: null, queued: 0 });
    expect(exits).toEqual([]);
    expect(client.state).toBe("running");
  });
});

describe("EngineClient restart and stop", () => {
  it("restart() replaces the engine, rejects open requests and starts ids at 1 again", async () => {
    const { client, transports, current } = setup();
    await client.start();
    current().autoReply = null;
    const open = client.request({ type: "diagnostics.hang", mode: "busy" });
    current().autoReply = healthyEngine;
    const restarted = client.restart();
    await expect(open.reply).rejects.toThrow(/restarted/);
    await restarted;
    expect(transports).toHaveLength(2);
    expect(transports[1]!.sent[0]).toMatchObject({ type: "hello", id: 1 });
  });

  it("stop() sends shutdown, waits for bye, kills the engine and makes no exit report", async () => {
    const { client, current, exits } = setup();
    await client.start();
    await client.stop();
    expect(current().sent.at(-1)).toMatchObject({ type: "shutdown" });
    expect(current().killed).toBe(true);
    expect(client.state).toBe("idle");
    current().die({ kind: "exit", message: "exit 0", code: 0 });
    expect(exits).toEqual([]);
  });

  it("stop() kills an engine that does not say goodbye", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    await client.stop(20);
    expect(current().killed).toBe(true);
  });
});

describe("EngineClient hang watchdog", () => {
  it("does not limit compute commands on the native engine by default (the main process pings it)", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    client.request({ type: "diagnostics.hang", mode: "busy" }).reply.catch(() => {});
    clock.advance(10 * 60_000);
    expect(exits).toEqual([]);
  });

  it("applies a per-request limit, stops the engine and reports a complete hang message with its diagnostics", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    current().diagnostics = "[stderr] diagnostics.hang frozen requested";
    const r = client.request({ type: "diagnostics.hang", mode: "busy" }, { timeoutMs: 2000 });
    const outcome = r.reply.catch((e: unknown) => e);
    clock.advance(1999);
    expect(exits).toEqual([]);
    clock.advance(1);
    const e = (await outcome) as EngineCrashedError;
    expect(e).toBeInstanceOf(EngineCrashedError);
    expect(e.info.kind).toBe("hang");
    expect(e.info.message).toBe("The engine did not answer diagnostics.hang (request 2) within 2 s (waited 2.0 s) and was stopped.");
    expect(e.info.diagnostics).toContain("frozen requested");
    expect(current().killed).toBe(true);
    expect(exits).toHaveLength(1);
    expect(client.state).toBe("down");
  });

  it("applies defaultTimeoutMs to commands without a limit of their own", async () => {
    const { client, current, clock, exits } = setup({ defaultTimeoutMs: 3000 });
    await client.start();
    current().autoReply = null;
    const r = client.request({ type: "diagnostics.hang", mode: "busy" });
    const outcome = r.reply.catch((e: unknown) => e);
    clock.advance(3000);
    expect(((await outcome) as EngineCrashedError).info.kind).toBe("hang");
    expect(exits).toHaveLength(1);
  });

  it("does not count the time a compute command waits behind a long one (serial lane)", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    const long = client.request({ type: "diagnostics.hang", mode: "busy", ms: 50_000 }, { timeoutMs: 100_000 });
    const next = client.request({ type: "diagnostics.hang", mode: "busy", ms: 10 }, { timeoutMs: 5000 });
    clock.advance(50_000);
    current().say({ type: "hangResult", replyTo: long.id, mode: "busy", ms: 50_000 });
    await long.reply;
    // The second command has waited 50 s, but its 5 s only start now.
    clock.advance(4999);
    expect(exits).toEqual([]);
    current().say({ type: "hangResult", replyTo: next.id, mode: "busy", ms: 10 });
    await next.reply;
    clock.advance(60_000);
    expect(exits).toEqual([]);
  });

  it("lets an interim message keep a long command alive", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    const r = client.request({ type: "diagnostics.hang", mode: "busy" }, { timeoutMs: 1000 });
    for (let i = 0; i < 5; i++) {
      clock.advance(900);
      current().say({ type: "progress", replyTo: r.id });
    }
    expect(exits).toEqual([]);
    clock.advance(1000);
    expect(exits).toHaveLength(1);
    await r.reply.catch(() => {});
  });

  it("bounds the time without progress, never the whole command, and names the last progress when the engine hangs", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    const r = client.request({ type: "diagnostics.hang", mode: "busy" }, { timeoutMs: 1000, busy: { kind: "open" } });
    const outcome = r.reply.catch((e: unknown) => e);
    let told = 0;
    client.subscribeBusy(() => told++);
    expect(client.getBusy()?.progress).toBeUndefined();
    // 545 steps of 900 ms each: more than 8 minutes with a limit of 1 s.
    for (let done = 0; done < 545; done++) {
      current().say({ type: "progress", replyTo: r.id, phase: "steps", done, total: 545 });
      expect(client.getBusy()?.progress).toEqual({ phase: "steps", done, total: 545 });
      clock.advance(900);
    }
    expect(told).toBe(545);
    expect(exits).toEqual([]);
    expect(client.pendingCount).toBe(1);
    clock.advance(100);
    const info = ((await outcome) as EngineCrashedError).info;
    expect(info.kind).toBe("hang");
    expect(info.message).toBe(
      `The engine made no progress on diagnostics.hang (request ${r.id}) for 1 s (last report: steps, 544 of 545 finished; waited 490.6 s in all) and was stopped.`,
    );
    expect(info.culprit).toMatchObject({ id: r.id, strikes: 1 });
    expect(client.getBusy()).toBeNull();
  });

  it("answers ping on the native engine even while it computes (direct lane, 5 s limit)", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    client.request({ type: "diagnostics.hang", mode: "frozen" }).reply.catch(() => {});
    const ping = client.request({ type: "ping" });
    const outcome = ping.reply.catch((e: unknown) => e);
    clock.advance(5000);
    expect(((await outcome) as EngineCrashedError).info.kind).toBe("hang");
    expect(exits).toHaveLength(1);
  });
});

describe("EngineClient hello details", () => {
  it("keeps the hello result readable after the handshake", async () => {
    const { client } = setup();
    const hello = await client.start();
    expect(hello).toMatchObject({ protocol: PROTOCOL_VERSION, engine: { platform: "native" } });
    expect(helloResult(1)).toMatchObject({ type: "helloResult" });
  });
});

describe("EngineClient user cancel and the busy notice", () => {
  it("announces a user cancel to the supervisor before the cancel itself and rejects with EngineUserCancelledError", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const r = client.request({ type: "diagnostics.hang", mode: "busy" }, { busy: { kind: "other" } });
    const outcome = r.reply.catch((e: unknown) => e);
    client.cancel(r.id, { user: true }).reply.catch(() => {});
    expect(current().watched).toEqual([r.id]);
    expect(current().last().raw).toMatchObject({ type: "cancel", target: r.id });
    current().say({ type: "error", replyTo: r.id, code: "cancelled", message: "diagnostics.hang \"busy\" was cancelled after 3 ms." });
    const e = (await outcome) as EngineUserCancelledError;
    expect(e).toBeInstanceOf(EngineUserCancelledError);
    expect(e.restarted).toBe(false);
    expect(e.requestId).toBe(r.id);
  });

  it("does not announce internal cancels (superseded work)", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    client.request({ type: "diagnostics.hang", mode: "busy" }, { supersedeKey: "k" }).reply.catch(() => {});
    client.request({ type: "diagnostics.hang", mode: "busy" }, { supersedeKey: "k" }).reply.catch(() => {});
    const plain = client.request({ type: "diagnostics.hang", mode: "busy" });
    plain.reply.catch(() => {});
    client.cancel(plain.id).reply.catch(() => {});
    expect(current().sent.filter((c) => c.type === "cancel")).toHaveLength(2);
    expect(current().watched).toEqual([]);
  });

  it("uses an answer that arrives after a user cancel as is", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    const r = client.request({ type: "diagnostics.hang", mode: "busy", ms: 5 }, { busy: { kind: "other" } });
    client.cancel(r.id, { user: true }).reply.catch(() => {});
    current().say({ type: "hangResult", replyTo: r.id, mode: "busy", ms: 5 });
    await expect(r.reply).resolves.toMatchObject({ message: { type: "hangResult" } });
  });

  it("rejects the cancelled request with EngineUserCancelledError(restarted) and the others as crashed when the engine is stopped", async () => {
    const { client, current, exits } = setup();
    await client.start();
    current().autoReply = null;
    const stuck = client.request({ type: "diagnostics.hang", mode: "ignoreCancel" }, { busy: { kind: "other" } });
    const behind = client.request({ type: "diagnostics.kernelSelftest" });
    const stuckOutcome = stuck.reply.catch((e: unknown) => e);
    const behindOutcome = behind.reply.catch((e: unknown) => e);
    client.cancel(stuck.id, { user: true }).reply.catch(() => {});
    current().die({ kind: "hang", message: "did not stop within 3 s", stuckRequest: stuck.id });
    const e = (await stuckOutcome) as EngineUserCancelledError;
    expect(e).toBeInstanceOf(EngineUserCancelledError);
    expect(e.restarted).toBe(true);
    // A stop the user asked for is named, but it is no strike (the cancelled state is never sent again by itself anyway).
    expect(e.info?.culprit).toMatchObject({ id: stuck.id, type: "diagnostics.hang", strikes: 0, userCancelled: true });
    expect(await behindOutcome).toBeInstanceOf(EngineCrashedError);
    expect(exits[0]!.culprit?.id).toBe(stuck.id);
  });

  it("reports busy work with its context and start time, and cancelBusy cancels it once", async () => {
    const { client, current, clock } = setup();
    await client.start();
    current().autoReply = null;
    const seen: number[] = [];
    client.subscribeBusy(() => seen.push(1));
    expect(client.getBusy()).toBeNull();
    clock.advance(100);
    const r = client.request({ type: "diagnostics.hang", mode: "busy" }, { busy: { kind: "open", name: "Teil.hcube" } });
    r.reply.catch(() => {});
    expect(seen.length).toBeGreaterThan(0);
    expect(client.getBusy()).toEqual({ id: r.id, runningId: r.id, context: { kind: "open", name: "Teil.hcube" }, since: 100, cancelling: false });
    expect(client.cancelBusy()).toBe(true);
    expect(client.getBusy()?.cancelling).toBe(true);
    expect(client.cancelBusy()).toBe(false);
    expect(current().watched).toEqual([r.id]);
    current().say({ type: "error", replyTo: r.id, code: "cancelled", message: "cancelled" });
    await expect(r.reply).rejects.toBeInstanceOf(EngineUserCancelledError);
    expect(client.getBusy()).toBeNull();
  });

  it("offers no notice for work without a busy context, also when busy work waits behind it", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    client.request({ type: "diagnostics.hang", mode: "busy" }).reply.catch(() => {});
    client.request({ type: "diagnostics.hang", mode: "busy" }, { busy: { kind: "model" } }).reply.catch(() => {});
    expect(client.getBusy()).toBeNull();
    expect(client.cancelBusy()).toBe(false);
  });

  it("names the waiting busy request when the engine still finishes an abandoned one, and cancels both", async () => {
    const { client, current, clock } = setup();
    await client.start();
    current().autoReply = null;
    clock.advance(50);
    const old = client.request({ type: "diagnostics.hang", mode: "busy", ms: 1 }, { supersedeKey: "s", busy: { kind: "sketch" } });
    old.reply.catch(() => {});
    clock.advance(50);
    const fresh = client.request({ type: "diagnostics.hang", mode: "busy", ms: 2 }, { supersedeKey: "s", busy: { kind: "sketch", name: "Skizze1" } });
    fresh.reply.catch(() => {});
    expect(client.getBusy()).toMatchObject({ id: fresh.id, runningId: old.id, since: 50, context: { name: "Skizze1" } });
    client.cancelBusy();
    expect(current().watched).toEqual([old.id, fresh.id]);
  });
});

describe("EngineClient hang guard", () => {
  const hang = { type: "diagnostics.hang", mode: "ignoreCancel", ms: 9 } as const;

  it("counts the oldest serial request as the culprit of a crash and the expired one of a time limit", async () => {
    const { client, current, clock, exits } = setup();
    await client.start();
    current().autoReply = null;
    client.request({ type: "ping" }).reply.catch(() => {});
    const first = client.request({ type: "diagnostics.solverSelftest" });
    first.reply.catch(() => {});
    client.request({ type: "diagnostics.kernelSelftest" }).reply.catch(() => {});
    current().die({ kind: "exit", message: "crashed" });
    expect(exits[0]!.culprit).toMatchObject({ id: first.id, type: "diagnostics.solverSelftest", strikes: 1, userCancelled: false });

    await client.start();
    current().autoReply = null;
    const limited = client.request(hang, { timeoutMs: 1000 });
    limited.reply.catch(() => {});
    clock.advance(1000);
    expect(exits[1]!.culprit).toMatchObject({ id: limited.id, type: "diagnostics.hang", fingerprint: fingerprint(hang), strikes: 1 });
  });

  it("refuses the same work after two strikes without sending it; other work still goes out", async () => {
    const { client, current } = setup();
    for (let round = 1; round <= 2; round++) {
      await client.start();
      current().autoReply = null;
      const r = client.request(hang);
      r.reply.catch(() => {});
      current().die({ kind: "hang", message: `round ${round}`, stuckRequest: r.id });
    }
    await client.start();
    current().autoReply = null;
    const sentBefore = current().sent.length;
    const refused = client.request(hang);
    expect(refused.id).toBe(0);
    const e = (await refused.reply.catch((x: unknown) => x)) as EngineRefusedError;
    expect(e).toBeInstanceOf(EngineRefusedError);
    expect(e.strikes).toBe(2);
    expect(e.commandType).toBe("diagnostics.hang");
    expect(e.causes.map((c) => c.message)).toEqual(["round 1", "round 2"]);
    expect(current().sent.length).toBe(sentBefore);
    const other = client.request({ ...hang, ms: 10 });
    expect(other.id).toBeGreaterThan(0);
    other.reply.catch(() => {});
  });

  it("counts no strike for work the user cancelled: it is sent again at any time, and a later hang of it counts as usual", async () => {
    const { client, current } = setup();
    for (let round = 1; round <= 3; round++) {
      await client.start();
      current().autoReply = null;
      const r = client.request(hang, { busy: { kind: "other" } });
      const outcome = r.reply.catch((x: unknown) => x);
      client.cancel(r.id, { user: true }).reply.catch(() => {});
      current().die({ kind: "hang", message: `round ${round}`, stuckRequest: r.id });
      expect(await outcome).toBeInstanceOf(EngineUserCancelledError);
    }
    await client.start();
    current().autoReply = null;
    expect(client.refusal(hang)).toBeNull();
    const again = client.request(hang);
    expect(again.id).toBeGreaterThan(0);
    again.reply.catch(() => {});
    // The first hang nobody asked for is the first strike, the second one locks it; the three cancels are in the report.
    current().die({ kind: "hang", message: "own 1", stuckRequest: again.id });
    await client.start();
    current().autoReply = null;
    expect(client.refusal(hang)).toBeNull();
    const last = client.request(hang);
    last.reply.catch(() => {});
    current().die({ kind: "hang", message: "own 2", stuckRequest: last.id });
    const refusal = client.refusal(hang);
    expect(refusal).toBeInstanceOf(EngineRefusedError);
    expect(refusal!.strikes).toBe(2);
    expect(refusal!.causes.map((c) => [c.userCancelled, c.message])).toEqual([
      [true, "round 1"],
      [true, "round 2"],
      [true, "round 3"],
      [false, "own 1"],
      [false, "own 2"],
    ]);
  });

  it("ignores id and revision in the fingerprint and includes the payload", () => {
    const a = fingerprint({ type: "model.sync", id: 3, revision: 1, purpose: "commit", document: { x: 1 } });
    const b = fingerprint({ type: "model.sync", id: 9, revision: 7, purpose: "commit", document: { x: 1 } });
    const c = fingerprint({ type: "model.sync", id: 9, revision: 7, purpose: "commit", document: { x: 2 } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    const p1 = new Uint8Array([1, 2, 3]).buffer;
    const p2 = new Uint8Array([1, 2, 4]).buffer;
    expect(fingerprint({ type: "document.unpack" }, p1)).not.toBe(fingerprint({ type: "document.unpack" }, p2));
  });

  it("counts no strike for a deliberate stop and for shutdown", async () => {
    const { client, current } = setup();
    await client.start();
    current().autoReply = null;
    client.request(hang).reply.catch(() => {});
    client.kill();
    expect(client.hangGuard.empty).toBe(true);
    await client.start();
    current().autoReply = null;
    client.request({ type: "shutdown" }).reply.catch(() => {});
    current().die({ kind: "exit", message: "gone" });
    expect(client.hangGuard.empty).toBe(true);
  });
});
