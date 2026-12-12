// The engine sandbox (roadmap 1.4 "Engine abschotten") in the real program: the program starts the engine through the sandbox
// launcher, the engine runs as a less privileged AppContainer and cannot read or write a folder in the user's home, start a
// program or open a loopback connection; after a crash the program gets a new engine in the same sandbox. At lpac the window
// shows no notice; at a weaker level (HALFCUBE_ENGINE_SANDBOX=low) the status bar and "About" say so. A control run with
// HALFCUBE_ENGINE_SANDBOX=0 shows that the probe really sees a difference.
//
// Needs an engine built with test commands (the probe runs at engine start when HALFCUBE_TEST_SANDBOX_PROBE is set, see
// engine/src/sandbox/probe.hpp): HALFCUBE_E2E_ENGINE_EXE=<...>\windows-release-testing\bin\halfcube-engine.exe, with
// halfcube-engine-sandbox.exe next to it.
import { test as base, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";
import { engineChildren, engineExecutable, launchElectron, processAlive, sandboxLaunchers, type LaunchedElectron } from "../support/electron-app.ts";
import { startMain } from "../support/files.ts";

interface Hooks {
  __halfcubeSession?: {
    client: {
      request(command: unknown): { id: number; reply: Promise<unknown> };
      hello: { engine: { testCommands: boolean } } | null;
    };
  };
}

interface Probe {
  folder: string;
  server: Server;
  port: number;
}

const test = base.extend<{ probe: Probe }>({
  // oxlint-disable-next-line no-empty-pattern
  probe: async ({}, provide) => {
    // A folder directly in the user's home, readable and writable for the user: what a parser exploit would go after.
    const folder = join(homedir(), `halfcube-sandbox-e2e-${randomBytes(6).toString("hex")}`);
    mkdirSync(folder);
    writeFileSync(join(folder, "probe-secret.txt"), "secret");
    const server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    await provide({ folder, server, port });
    server.close();
    rmSync(folder, { recursive: true, force: true });
  },
});

async function launch(probe: Probe, extra: Record<string, string> = {}): Promise<LaunchedElectron> {
  return launchElectron({
    language: "en",
    env: { HALFCUBE_TEST_SANDBOX_PROBE: probe.folder, HALFCUBE_TEST_SANDBOX_PROBE_PORT: String(probe.port), ...extra },
  });
}

/** Crashes the engine on purpose and returns the probe line of its stderr (it travels in the exit report). */
async function probeLine(program: LaunchedElectron): Promise<string> {
  const diagnostics = await program.page.evaluate(async () => {
    const session = (window as unknown as Hooks).__halfcubeSession!;
    try {
      await session.client.request({ type: "diagnostics.crash", mode: "abort" }).reply;
      return "";
    } catch (e) {
      return (e as { info?: { diagnostics?: string } }).info?.diagnostics ?? "";
    }
  });
  return /halfcube-engine-probe: .*/.exec(diagnostics)?.[0] ?? `(no probe line in: ${diagnostics.slice(-400)})`;
}

async function requireTestCommands(program: LaunchedElectron): Promise<void> {
  const testCommands = await program.page.evaluate(() => (window as unknown as Hooks).__halfcubeSession?.client.hello?.engine.testCommands ?? false);
  test.skip(!testCommands, "the engine of this run has no test commands (set HALFCUBE_E2E_ENGINE_EXE to a -TestCommands build)");
}

test("the engine runs sandboxed: no access to the user's home, no programs, no network, and a crash brings a new sandboxed engine", async ({ probe }) => {
  const program = await launch(probe);
  try {
    await startMain(program);
    await requireTestCommands(program);
    const launchers = sandboxLaunchers(program.pid);
    test.skip(launchers.length === 0, "the engine of this run has no sandbox launcher next to it (build older than the sandbox)");
    expect(launchers, "one sandbox launcher belongs to the program").toHaveLength(1);
    const engines = engineChildren(program.pid);
    expect(engines, "one engine, started by the launcher").toHaveLength(1);

    // The strongest level: no notice in the status bar.
    await expect(program.page.getByTestId("status-bar")).toBeVisible();
    await expect(program.page.getByTestId("status-sandbox")).toHaveCount(0);

    const line = await probeLine(program);
    expect(line).toMatch(/appcontainer=yes/);
    expect(line).toMatch(/integrity=low/);
    expect(line).toMatch(/job=yes/);
    expect(line, "reading a file in the user's home").toMatch(/read=denied/);
    expect(line, "writing into the user's home").toMatch(/write=denied/);
    expect(line, "starting a program").toMatch(/spawn=denied/);
    expect(line, "a loopback connection").toMatch(/connect=denied/);
    expect(existsSync(join(probe.folder, "probe-written.txt"))).toBe(false);

    // Crash recovery: the program starts a new engine by itself, again behind a launcher, and the old processes are gone.
    await expect(program.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await expect.poll(() => engineChildren(program.pid).length, { timeout: 30_000 }).toBe(1);
    const [next] = engineChildren(program.pid);
    expect(next).not.toBe(engines[0]);
    expect(sandboxLaunchers(program.pid)).toHaveLength(1);
    await expect.poll(() => processAlive(engines[0]!), { timeout: 10_000 }).toBe(false);
    await expect.poll(() => processAlive(launchers[0]!), { timeout: 10_000 }).toBe(false);
    expect(await probeLine(program)).toMatch(/appcontainer=yes .*read=denied.*write=denied.*spawn=denied.*connect=denied/);
    await expect(program.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  } finally {
    await program.close();
  }
});

test("a level weaker than an AppContainer is shown: the status bar chip opens About with what it means", async ({ probe }) => {
  const program = await launch(probe, { HALFCUBE_ENGINE_SANDBOX: "low" });
  try {
    await startMain(program);
    test.skip(sandboxLaunchers(program.pid).length === 0, "the engine of this run has no sandbox launcher next to it (build older than the sandbox)");
    const chip = program.page.getByTestId("status-sandbox");
    await expect(chip).toBeVisible({ timeout: 30_000 });
    await expect(chip).toHaveAttribute("data-level", "low-integrity");
    await expect(chip).toHaveText("Less protection");
    await chip.click();
    const notice = program.page.getByTestId("about-sandbox-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("The geometry kernel runs with less protection");
    await expect(notice).toContainText("it cannot change your files, but it can read them");
    await expect(program.page.getByTestId("about-sandbox")).toHaveAttribute("data-level", "low-integrity");
    await expect(program.page.getByTestId("about-sandbox")).toHaveText("Reduced: low integrity");
  } finally {
    await program.close();
  }
});

test("control: with HALFCUBE_ENGINE_SANDBOX=0 the same probe can write into the home folder (the check is not vacuous)", async ({ probe }) => {
  const program = await launch(probe, { HALFCUBE_ENGINE_SANDBOX: "0" });
  try {
    await startMain(program);
    await requireTestCommands(program);
    expect(sandboxLaunchers(program.pid), "no launcher when the sandbox is off").toHaveLength(0);
    expect(engineChildren(program.pid)).toHaveLength(1);
    const line = await probeLine(program);
    expect(line).toMatch(/appcontainer=no/);
    expect(line).toMatch(/integrity=medium/);
    expect(line).toMatch(/read=allowed/);
    expect(line).toMatch(/write=allowed/);
  } finally {
    await program.close();
  }
});

test("the first start with a new AppContainer profile reaches a ready engine and keeps it (the launcher's first probe start takes about a second longer)", async ({ probe }) => {
  const exe = engineExecutable();
  const launcherExe = join(dirname(exe), "halfcube-engine-sandbox.exe");
  test.skip(!existsSync(launcherExe), "the engine of this run has no sandbox launcher next to it (build older than the sandbox)");
  // Development runs use the profile "<product>.Engine.Dev"; deleting it makes this start create it again.
  const deleted = spawnSync(launcherExe, ["--delete-profile"], { encoding: "utf8", windowsHide: true });
  expect(deleted.stderr, "deleting the development profile").toContain("deleted");
  const program = await launch(probe);
  const hostLog: string[] = [];
  program.app.process().stderr?.on("data", (chunk: Buffer) => hostLog.push(chunk.toString("utf8")));
  try {
    // The program's own first page, as a user's first start has it (no navigation by the test).
    await expect(program.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(program.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    const engines = engineChildren(program.pid);
    expect(engines, "one engine, started by the launcher").toHaveLength(1);
    // The engine stays: same process after the slow start, a request is answered, no stop in the host's log.
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(engineChildren(program.pid)).toEqual(engines);
    const pong = await program.page.evaluate(async () => {
      const session = (window as unknown as Hooks).__halfcubeSession!;
      return ((await session.client.request({ type: "ping" }).reply) as { message: { type: string } }).message.type;
    });
    expect(pong).toBe("pong");
    const text = hostLog.join("");
    expect(text).toContain("runs in the sandbox at level lpac");
    expect(text).not.toMatch(/engine \d+ (stopped|ended|could not be started)/);
  } finally {
    await program.close();
  }
});
