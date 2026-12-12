// The engine sandbox with the real launcher and the real engine (Windows testing build with halfcube-engine-sandbox.exe next
// to it): the engine runs as a less privileged AppContainer, the probe of the testing build finds the user's files, other
// programs and the network out of reach, crash codes pass through the launcher unchanged, and killing the launcher ends the
// engine with it (the job object), so the desktop's watchdog and restart work as before.
import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { EngineCrashedError } from "../../../app/src/engine/errors.ts";
import { NativeTransport, parseSandboxReport } from "../../../desktop/src/native-transport.ts";
import { describeUnless, launcherFor, nativeTestingExe, skipUnlessSandbox } from "./helpers/builds.ts";
import { processAlive, startEngine } from "./helpers/harness.ts";

const native = { kind: "native" as const, path: nativeTestingExe };
const gone = { timeout: 15_000, interval: 50 };

it("reads the level and the engine's process id from the launcher's stderr, after the notes of its probe start", () => {
  expect(parseSandboxReport("halfcube-engine-sandbox: level lpac pid 4242 memory-mb 12288 probe-ms 20\n")).toEqual({ level: "lpac", enginePid: 4242 });
  const probed =
    "halfcube-engine-sandbox: the probe start ended while Windows loaded the engine at level lpac (0xC0000135); probing level appcontainer\n" +
    "halfcube-engine-sandbox: level appcontainer pid 11 memory-mb 1 probe-ms 31\n";
  expect(parseSandboxReport(probed)).toEqual({ level: "appcontainer", enginePid: 11 });
  expect(parseSandboxReport("halfcube-engine: something else\n")).toBeNull();
});

it("keeps the weakest level: a forged stronger line (the engine shares stderr) cannot hide a fallback", () => {
  const forged =
    "halfcube-engine-sandbox: level lpac pid 10 memory-mb 1\n" +
    "halfcube-engine-sandbox: level job-only pid 12 memory-mb 1\n" +
    "halfcube-engine-sandbox: level lpac pid 4 memory-mb 1\n";
  expect(parseSandboxReport(forged)).toEqual({ level: "job-only", enginePid: 12 });
  // Across pieces of stderr, too, and a level name the desktop does not know counts as the weakest.
  expect(parseSandboxReport("halfcube-engine-sandbox: level lpac pid 4 memory-mb 1\n", { level: "low-integrity", enginePid: 7 })).toEqual({ level: "low-integrity", enginePid: 7 });
  expect(parseSandboxReport("halfcube-engine-sandbox: level none pid 8 memory-mb 1\n", { level: "job-only", enginePid: 7 })).toEqual({ level: "none", enginePid: 8 });
});

it("sees a weaker level line that comes after a flood of stderr (no window at the start only)", async () => {
  // A stand-in launcher: the level line, 64 KiB of engine output without the prefix, then lines in the launcher's form. The real
  // launcher writes one level line and never starts the engine again weaker, but the engine shares stderr: a weaker line it
  // writes is shown (a false warning at worst), a stronger one changes nothing.
  const script = [
    'process.stderr.write("halfcube-engine-sandbox: level lpac pid 10 memory-mb 1\\n");',
    'process.stderr.write("x".repeat(65536) + "\\n");',
    'process.stderr.write("halfcube-engine-sandbox: level job-only pid 11 memory-mb 1\\n");',
    'process.stderr.write("halfcube-engine-sandbox: level lpac pid 4 memory-mb 1\\n", () => process.exit(0));',
  ].join("");
  const transport = new NativeTransport({ exe: process.execPath, launcher: { exe: process.execPath, args: ["-e", script] } });
  const reports: string[] = [];
  transport.onSandbox = (r) => reports.push(`${r.level} ${r.enginePid}`);
  const ended = new Promise<void>((resolve) => (transport.onExit = () => resolve()));
  await transport.start();
  await ended;
  expect(transport.sandbox).toEqual({ level: "job-only", enginePid: 11 });
  expect(reports).toEqual(["lpac 10", "job-only 11"]);
});

describeUnless(skipUnlessSandbox, "the engine sandbox with the real launcher", () => {
  let folder = "";
  let server: Server;
  let port = 0;
  const before: Record<string, string | undefined> = {};

  beforeAll(async () => {
    // A folder in the user's profile (the temp folder lies there) with a file only the user may read.
    folder = mkdtempSync(join(tmpdir(), "halfcube-sandbox-"));
    writeFileSync(join(folder, "probe-secret.txt"), "secret");
    server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as { port: number }).port;
    for (const k of ["HALFCUBE_TEST_SANDBOX_PROBE", "HALFCUBE_TEST_SANDBOX_PROBE_PORT"]) before[k] = process.env[k];
    process.env.HALFCUBE_TEST_SANDBOX_PROBE = folder;
    process.env.HALFCUBE_TEST_SANDBOX_PROBE_PORT = String(port);
  });

  afterAll(() => {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it("runs the engine as an LPAC that can neither read nor write the user's files, start a program nor connect", async () => {
    const e = await startEngine(native);
    const t = e.transports[0] as NativeTransport;
    expect(t.sandbox?.level).toBe("lpac");
    expect(t.enginePid).not.toBe(t.pid);
    expect(processAlive(t.enginePid!)).toBe(true);
    // The probe line is in the diagnostics of the exit report; a deliberate crash brings it out.
    const error = (await e.client.request({ type: "diagnostics.crash", mode: "abort" }).reply.catch((x: unknown) => x)) as EngineCrashedError;
    expect(error).toBeInstanceOf(EngineCrashedError);
    const probe = /halfcube-engine-probe: .*/.exec(error.info.diagnostics ?? "")?.[0] ?? "";
    expect(probe).toMatch(/appcontainer=yes/);
    expect(probe).toMatch(/integrity=low/);
    expect(probe).toMatch(/job=yes/);
    expect(probe).toMatch(/read=denied/);
    expect(probe).toMatch(/write=denied/);
    expect(probe).toMatch(/spawn=denied/);
    expect(probe).toMatch(/connect=denied/);
    expect(existsSync(join(folder, "probe-written.txt"))).toBe(false);
    expect(readFileSync(join(folder, "probe-secret.txt"), "utf8")).toBe("secret");
    await e.client.stop();
  });

  it("passes the engine's crash codes through the launcher unchanged", async () => {
    for (const [mode, code] of [
      ["abort", 3],
      ["nullcall", 0xc0000005],
      ["intdiv", 0xc0000094],
    ] as const) {
      const e = await startEngine(native);
      const error = (await e.client.request({ type: "diagnostics.crash", mode }).reply.catch((x: unknown) => x)) as EngineCrashedError;
      expect(error).toBeInstanceOf(EngineCrashedError);
      expect({ mode, code: error.info.code }).toEqual({ mode, code });
      await e.client.stop();
    }
  });

  it("ends the engine when the launcher is killed (a frozen engine, as the watchdog meets it)", async () => {
    const e = await startEngine(native);
    const t = e.transports[0] as NativeTransport;
    const launcherPid = t.pid!;
    const enginePid = t.enginePid!;
    expect(enginePid).not.toBe(launcherPid);
    e.client.request({ type: "diagnostics.hang", mode: "frozen" }).reply.catch(() => {});
    await new Promise((r) => setTimeout(r, 100));
    e.client.kill();
    await expect.poll(() => processAlive(launcherPid), gone).toBe(false);
    await expect.poll(() => processAlive(enginePid), gone).toBe(false);
  });

  it("ends with code 0 when the input ends, like the engine without the launcher", async () => {
    const launcher = launcherFor(nativeTestingExe)!;
    const t = new NativeTransport({ exe: nativeTestingExe, launcher });
    const exited = new Promise<number | null>((resolve) => {
      t.onExit = (info) => resolve(info.code ?? null);
    });
    await t.start();
    t.closeInput();
    expect(await exited).toBe(0);
  });

  it("refuses unknown launcher arguments with code 64 and says why", async () => {
    const launcher = launcherFor(nativeTestingExe)!;
    const t = new NativeTransport({ exe: nativeTestingExe, launcher: { exe: launcher.exe, args: ["--bogus"] } });
    const exited = new Promise<{ code: number | null; diagnostics: string }>((resolve) => {
      t.onExit = (info) => resolve({ code: info.code ?? null, diagnostics: info.diagnostics ?? "" });
    });
    await t.start();
    const { code, diagnostics } = await exited;
    expect(code).toBe(64);
    expect(diagnostics).toContain('unknown argument "--bogus"');
  });

  it("falls back to low integrity on request, which still cannot write the user's files or start a program", async () => {
    const launcher = launcherFor(nativeTestingExe)!;
    const t = new NativeTransport({ exe: nativeTestingExe, launcher: { exe: launcher.exe, args: ["--no-appcontainer"] } });
    const reported = new Promise<string>((resolve) => {
      t.onSandbox = (r) => resolve(r.level);
    });
    const exited = new Promise<string>((resolve) => {
      t.onExit = (info) => resolve(info.diagnostics ?? "");
    });
    await t.start();
    expect(await reported).toBe("low-integrity");
    t.closeInput();
    const diagnostics = await exited;
    const probe = /halfcube-engine-probe: .*/.exec(diagnostics)?.[0] ?? "";
    expect(probe).toMatch(/appcontainer=no/);
    expect(probe).toMatch(/integrity=low/);
    expect(probe).toMatch(/write=denied/);
    expect(probe).toMatch(/spawn=denied/);
  });
});
