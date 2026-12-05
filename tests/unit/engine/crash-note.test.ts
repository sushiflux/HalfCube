// The crash note of the engine: reading the step out of the end of the engine's stderr, and what the client does with it: it
// reports the step in the exit info, counts no strike for a model.sync it can answer by leaving the step out, and counts as before for every
// other crash. A scripted fake transport plays the engine; tests/unit/engine/crash-note-native.test.ts runs the real one.
import { describe, expect, it, vi } from "vitest";
import { EngineClient, type CommandInput } from "../../../app/src/engine/client.ts";
import { parseCrashNote } from "../../../app/src/engine/crash-note.ts";
import { EngineCrashedError, EngineRefusedError } from "../../../app/src/engine/errors.ts";
import { CRASH_NOTE_PREFIX } from "../../../app/src/engine/generated/protocol.ts";
import { EngineSession } from "../../../app/src/engine/session.ts";
import type { ExitInfo } from "../../../app/src/engine/transport.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { FakeTransport, healthyEngine } from "./helpers/fake-transport.ts";
import { ManualClock } from "./helpers/manual-clock.ts";

describe("parseCrashNote", () => {
  it("reads the step the engine was building, and the body it was meshing", () => {
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}f2 (building it)\n`)).toEqual({ id: "f2", body: null });
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}f12 (meshing body b3)\n`)).toEqual({ id: "f12", body: "b3" });
  });

  it("ends the step id at the first space and takes the last note of the output", () => {
    const text = `warm-up line\n${CRASH_NOTE_PREFIX}f1 (building it)\nsomething else\r\n${CRASH_NOTE_PREFIX}f7 (meshing body b9)\r\n`;
    expect(parseCrashNote(text)).toEqual({ id: "f7", body: "b9" });
  });

  it("reads a note without a trailing newline, with CR LF, and one the engine's buffer cut short", () => {
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}f2 (building it)`)).toEqual({ id: "f2", body: null });
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}f2 (building it)\r\n`)).toEqual({ id: "f2", body: null });
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}f2 (meshing body b`)).toEqual({ id: "f2", body: "b" });
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}f2`)).toEqual({ id: "f2", body: null });
  });

  it("finds no note where there is none, and none that names no step", () => {
    expect(parseCrashNote(undefined)).toBeNull();
    expect(parseCrashNote("")).toBeNull();
    expect(parseCrashNote("halfcube-engine: the null call returned 1\n")).toBeNull();
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX}`)).toBeNull();
    expect(parseCrashNote(`${CRASH_NOTE_PREFIX} (building it)\n`)).toBeNull();
  });

  it("keeps working when the note is the end of a long output", () => {
    const noise = "halfcube-engine: a line of the engine\n".repeat(2000);
    expect(parseCrashNote(`${noise}${CRASH_NOTE_PREFIX}f3 (building it)\n`)).toEqual({ id: "f3", body: null });
  });
});

function setup() {
  const transports: FakeTransport[] = [];
  const exits: ExitInfo[] = [];
  const client = new EngineClient({
    createTransport: () => {
      const t = new FakeTransport();
      t.autoReply = healthyEngine;
      transports.push(t);
      return t;
    },
    clock: new ManualClock(),
    clientName: "unit-test",
    onExit: (i) => exits.push(i),
  });
  return { client, exits, current: () => transports.at(-1)! };
}

const sync = (extra: Record<string, unknown> = {}): CommandInput =>
  ({ type: "model.sync", revision: 1, document: document(rectangle(3)), purpose: "commit", ...extra });
const note = (step: string, what = "building it") => `${CRASH_NOTE_PREFIX}${step} (${what})\n`;
const dies = (diagnostics: string): ExitInfo => ({ kind: "exit", message: "The engine process ended with exit code 3221225477.", code: 0xc0000005, diagnostics });

/** Starts the engine, sends the command, lets the engine die with these diagnostics and returns what the request was rejected with. */
async function crash(s: ReturnType<typeof setup>, command: CommandInput, diagnostics: string): Promise<ExitInfo> {
  await s.client.start();
  s.current().autoReply = null;
  const request = s.client.request(command);
  const outcome = request.reply.catch((x: unknown) => x);
  s.current().die(dies(diagnostics));
  const error = await outcome;
  expect(error).toBeInstanceOf(EngineCrashedError);
  return (error as EngineCrashedError).info;
}

describe("EngineClient and the crash note", () => {
  it("reports the step of the note in the exit info and counts no strike for a step the application can leave out", async () => {
    const s = setup();
    const info = await crash(s, sync(), note("f2"));
    expect(info.crashedStep).toEqual({ id: "f2", body: null });
    expect(info.culprit).toMatchObject({ type: "model.sync", strikes: 0, userCancelled: false, stepLeftOut: true });
    expect(s.exits).toEqual([info]);
    expect(s.client.hangGuard.empty).toBe(true);
  });

  it("never locks the same state however often it crashes with a note: the next command differs by the listed step", async () => {
    const s = setup();
    for (let i = 0; i < 6; i++) await crash(s, sync(), note("f2"));
    expect(s.client.refusal(sync())).toBeNull();
    // The document goes out with the step listed: another content, which the engine does not crash on.
    expect(s.client.refusal(sync({ crashedSteps: ["f2"] }))).toBeNull();
    await s.client.start();
    expect(s.client.request(sync()).id).toBeGreaterThan(0);
  });

  it("counts a crash as before when the command already listed the step (the engine ended although it was not to build it)", async () => {
    const s = setup();
    const command = sync({ crashedSteps: ["f2"] });
    const first = await crash(s, command, note("f2"));
    expect(first.culprit).toMatchObject({ strikes: 1 });
    expect(first.culprit?.stepLeftOut).toBeUndefined();
    await crash(s, command, note("f2"));
    const refusal = s.client.refusal(command);
    expect(refusal).toBeInstanceOf(EngineRefusedError);
    expect(refusal!.strikes).toBe(2);
  });

  it("counts a crash as before when the note names a step the document does not have", async () => {
    const s = setup();
    const info = await crash(s, sync(), note("f99"));
    expect(info.crashedStep).toEqual({ id: "f99", body: null });
    expect(info.culprit).toMatchObject({ strikes: 1 });
    expect(info.culprit?.stepLeftOut).toBeUndefined();
    await crash(s, sync(), note("f99"));
    expect(s.client.refusal(sync())).toBeInstanceOf(EngineRefusedError);
  });

  it("keeps the old behaviour without a note: the second crash of the same state locks it", async () => {
    const s = setup();
    const first = await crash(s, sync(), "halfcube-engine: something printed before dying\n");
    expect(first.crashedStep).toBeUndefined();
    expect(first.culprit).toMatchObject({ strikes: 1 });
    expect(s.client.refusal(sync())).toBeNull();
    await crash(s, sync(), "");
    const refusal = s.client.refusal(sync());
    expect(refusal).toBeInstanceOf(EngineRefusedError);
    expect(refusal!.strikes).toBe(2);
  });

  it("counts a note on another command as before: only a model.sync can be answered by a list of steps", async () => {
    const s = setup();
    const info = await crash(s, { type: "diagnostics.kernelSelftest" }, note("f2"));
    expect(info.crashedStep).toEqual({ id: "f2", body: null });
    expect(info.culprit).toMatchObject({ type: "diagnostics.kernelSelftest", strikes: 1 });
  });

  it("names the body when the engine was meshing one", async () => {
    const s = setup();
    const info = await crash(s, sync(), note("f2", "meshing body b1"));
    expect(info.crashedStep).toEqual({ id: "f2", body: "b1" });
    expect(info.culprit?.stepLeftOut).toBe(true);
  });

  it("counts a hang as a strike: nothing names a step", async () => {
    const s = setup();
    await s.client.start();
    s.current().autoReply = null;
    const request = s.client.request(sync(), { timeoutMs: 1000 });
    const outcome = request.reply.catch((x: unknown) => x);
    s.current().die({ kind: "hang", message: "stopped", stuckRequest: request.id });
    const info = ((await outcome) as EngineCrashedError).info;
    expect(info.crashedStep).toBeUndefined();
    expect(info.culprit).toMatchObject({ strikes: 1 });
  });
});

describe("the engine session and the crash note", () => {
  it("keeps the step in the problem of the restart, names it in the report and restarts the engine", async () => {
    const transports: FakeTransport[] = [];
    const session = new EngineSession({
      createTransport: () => {
        const t = new FakeTransport();
        t.autoReply = healthyEngine;
        transports.push(t);
        return t;
      },
      restartDelayMs: 0,
      startupSelftests: false,
      appVersion: "HalfCube v2026.1.2.3.4 (</>)",
    });
    await session.start();
    expect(session.getStatus().phase).toBe("ready");
    const request = session.client.request(sync());
    const outcome = request.reply.catch((x: unknown) => x);
    transports[0]!.autoReply = null;
    transports[0]!.die(dies(note("f2", "meshing body b1")));
    await outcome;
    const status = session.getStatus();
    expect(status.phase).toBe("restarting");
    expect(status.problem).toMatchObject({ code: "engine_crashed", crashedStep: { id: "f2", body: "b1" } });
    // The cause stays the engine's own (no step id in the headline text); the copyable report names the note and why it was no strike.
    expect(status.problem?.message).toBe("The engine stopped unexpectedly. The engine process ended with exit code 3221225477.");
    expect(status.problem?.details).toContain("Crash note: the engine was working on step f2 (meshing body b1, which it left)");
    expect(status.problem?.details).toContain("no strike: the crash note names a step that the application leaves out of the next rebuild");
    expect(status.problem?.details).toContain("crashed in step f2 (meshing body b1)");
    await vi.waitFor(() => expect(session.getStatus().phase).toBe("ready"));
    expect(transports).toHaveLength(2);
    await session.stop();
  });

  it("a crash without a note leaves the problem without a step", async () => {
    const transports: FakeTransport[] = [];
    const session = new EngineSession({
      createTransport: () => {
        const t = new FakeTransport();
        t.autoReply = healthyEngine;
        transports.push(t);
        return t;
      },
      restartDelayMs: 0,
      startupSelftests: false,
    });
    await session.start();
    const outcome = session.client.request(sync()).reply.catch((x: unknown) => x);
    transports[0]!.autoReply = null;
    transports[0]!.die(dies("halfcube-engine: something printed before dying\n"));
    await outcome;
    expect(session.getStatus().problem?.crashedStep).toBeUndefined();
    expect(session.getStatus().problem?.details).not.toContain("Crash note:");
    await session.stop();
  });
});
