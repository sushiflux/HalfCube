// No end of the real native engine stays unexplained: every end from the inside has an exit code of its own and leaves its reason as the
// last line on stderr (engine/src/core/exit_code.hpp), and an end from outside, which can do neither, is named as one.
import { spawn } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { EngineCrashedError } from "../../../app/src/engine/errors.ts";
import { encodeFrame } from "../../../app/src/engine/frame.ts";
import { describeEnd, type NativeTransport } from "../../../desktop/src/native-transport.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { delay, startEngine } from "./helpers/harness.ts";

const native = { kind: "native" as const, path: nativeTestingExe };

/** Starts the engine without the client, writes the bytes, ends its input and returns how it ended. */
function ended(bytes?: Uint8Array): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(nativeTestingExe, [], { windowsHide: true });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (t: string) => (stderr += t));
    child.stdout.resume();
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stderr }));
    if (bytes) child.stdin.write(bytes);
    child.stdin.end();
  });
}

describeUnless(skipUnlessNativeTesting, "how the native engine ends", () => {
  afterEach(() => {
    delete process.env.HALFCUBE_TEST_END_STEP;
  });

  it("ends with 0 and says so when the input ends and nothing is left to do", async () => {
    const { code, stderr } = await ended();
    expect(stderr).toContain("halfcube-engine: exits with code 0: the parent process closed the input, nothing was left to do");
    expect(code).toBe(0);
  });

  it("ends with 10 when the input ends inside a message", async () => {
    const frame = new Uint8Array(encodeFrame('{"type":"ping","id":1}'));
    for (const part of [frame.subarray(0, 7), frame.subarray(0, 16), frame.subarray(0, 20)]) {
      const { code, stderr } = await ended(part);
      expect(stderr).toContain("halfcube-engine: exits with code 10: the input ended inside a message");
      expect(code).toBe(10);
    }
  });

  it("ends with 2 when the input is no frame stream", async () => {
    const { code, stderr } = await ended(new Uint8Array(32).fill(65));
    expect(stderr).toContain("halfcube-engine: exits with code 2: the input is not a valid frame stream");
    expect(code).toBe(2);
  });

  it("ends with 10 and names the command when the input ends while it computes", async () => {
    const e = await startEngine(native);
    const work = e.client.request({ type: "diagnostics.hang", mode: "busy" });
    const outcome = work.reply.catch((x: unknown) => x);
    await delay(100);
    (e.transports[0] as NativeTransport).closeInput();
    const error = (await outcome) as Error;
    await expect.poll(() => e.exits.length, { timeout: 15_000 }).toBe(1);
    expect(e.exits[0]).toMatchObject({ kind: "exit", code: 10 });
    expect(e.exits[0]!.message).toMatch(/exit code 10 .*: the input ended with work left to do: command "diagnostics\.hang" \(id \d+\) running for \d+ ms\.$/);
    expect(error).toBeInstanceOf(Error);
  });

  it("ends with 13 when something inside it calls exit(0)", async () => {
    process.env.HALFCUBE_TEST_END_STEP = "f2=exit";
    const e = await startEngine(native);
    const error = await e.client.request({ type: "model.sync", revision: 1, document: document(rectangle(3)), purpose: "commit" }).reply.catch((x: unknown) => x);
    expect(error).toBeInstanceOf(EngineCrashedError);
    expect((error as EngineCrashedError).info).toMatchObject({ kind: "exit", code: 13 });
    expect((error as EngineCrashedError).info.message).toContain("something inside the engine called exit()");
  });

  it("answers the command and ends with 12 when a file reader of the kernel faulted", async () => {
    process.env.HALFCUBE_TEST_END_STEP = "f2=fault";
    const e = await startEngine(native);
    const answer = (await e.client.request({ type: "model.sync", revision: 1, document: document(rectangle(3)), purpose: "commit" }).reply).message;
    expect(answer.type).toBe("modelResult");
    await expect.poll(() => e.exits.length, { timeout: 15_000 }).toBe(1);
    expect(e.exits[0]).toMatchObject({ kind: "exit", code: 12 });
    expect(e.exits[0]!.message).toContain("a file reader of the kernel faulted");
  });
});

describe("the message of an end", () => {
  it("names an end from outside, which leaves exit code 0 and no last line", () => {
    const outside = "The engine process ended with exit code 0 (0x00000000) without saying why, so it was ended from outside.";
    expect(describeEnd(0, null, "")).toBe(outside);
    expect(describeEnd(0, null, 'halfcube-engine: cancel requested for command "model.sync" (id 7), running for 12 ms\n')).toBe(outside);
  });

  it("takes the engine's own reason, also with Windows line ends, and leaves crashes as they were", () => {
    expect(describeEnd(0, null, 'halfcube-engine: exits with code 0: asked to by "shutdown"\r\n')).toBe('The engine process ended with exit code 0 (0x00000000): asked to by "shutdown".');
    expect(describeEnd(0xc0000005, null, "")).toBe("The engine process ended with exit code 3221225477 (0xC0000005, access violation).");
    expect(describeEnd(null, "SIGTERM", "")).toBe("The engine process was ended by signal SIGTERM.");
    // The sandbox launcher could not start it: its last line names the call and the error.
    const failed =
      "halfcube-engine-sandbox: lpac not used: something else\r\n" +
      "halfcube-engine-sandbox: the program could not be started (halfcube-engine.exe) at level lpac: CreateProcess failed: 32 ERROR_SHARING_VIOLATION\r\n";
    expect(describeEnd(70, null, failed)).toBe(
      "The engine process ended with exit code 70 (0x00000046, the sandbox launcher could not start it): the program could not be started (halfcube-engine.exe) at level lpac: CreateProcess failed: 32 ERROR_SHARING_VIOLATION.",
    );
    expect(describeEnd(70, null, "")).toBe("The engine process ended with exit code 70 (0x00000046, the sandbox launcher could not start it).");
  });
});
