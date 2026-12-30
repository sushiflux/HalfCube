// Starts the native engine as a child process and talks frames over its stdin/stdout (Node only: the Electron main
// process and the tests). Anonymous pipes: no port and no name that another process could open.
//
// With a launcher (Windows: halfcube-engine-sandbox.exe next to the engine, engine-path.ts), the child process is the
// launcher; it hands the same pipes to the engine it starts inside the sandbox, waits for it and ends with the engine's exit
// code, so everything below (frames, exit codes, kill) works the same. The launcher's stderr lines name the sandbox level
// and the engine's own process id; they are read here (the weakest level counts) and reported through onSandbox.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { dirname } from "node:path";
import { encodeFrame, FrameDecoder, type FrameLimits } from "../../app/src/engine/frame.ts";
import type { EngineTransport, ExitInfo } from "../../app/src/engine/transport.ts";

export interface NativeTransportOptions {
  /** Path of halfcube-engine(.exe). The OCCT libraries lie next to it. */
  exe: string;
  args?: string[];
  /** Start the engine through this sandbox launcher (it lies next to the engine and starts it itself). */
  launcher?: { exe: string; args: string[] };
  /** What the program is called in the sentences about its end; also the end of its name in its last line on stderr. Default "engine". */
  what?: "engine" | "render";
  /** The largest frame it may send, where that is less than the frame format allows. */
  limits?: FrameLimits;
  /** Keep at most this many characters of stderr for problem reports. */
  diagnosticsChars?: number;
}

/** What the sandbox launcher reported about the engine it started. */
export interface SandboxReport {
  /** "lpac", "appcontainer", "low-integrity" or "job-only" (engine/src/sandbox/sandbox_policy.hpp). */
  level: string;
  /** Process id of the engine itself (the child process is the launcher). */
  enginePid: number;
}

/** The launcher's line naming the level it started the engine at (it writes exactly one per run, after its probe start). */
const SANDBOX_LINE = /^halfcube-engine-sandbox: level (\S+) pid (\d+)/gm;

/** The levels from the strongest to the weakest (engine/src/sandbox/sandbox_policy.hpp); a name not in it counts as weaker than all. */
const LEVEL_ORDER = ["lpac", "appcontainer", "low-integrity", "job-only"];

function levelRank(level: string): number {
  const rank = LEVEL_ORDER.indexOf(level);
  return rank < 0 ? LEVEL_ORDER.length : rank;
}

/**
 * The weakest level line in a piece of stderr, starting from an earlier report (null: none yet), or null when there is
 * none. The engine shares stderr with the launcher, so a line in this form can also come from the engine itself; the
 * launcher writes one level line per run and never starts the engine again weaker, so a line naming a stronger (or the
 * same) level than one already seen changes nothing. A compromised engine can thus not hide a weaker level the launcher
 * reported behind a forged "lpac"; it can only make the level look weaker than it is (a false warning, no lost protection).
 */
export function parseSandboxReport(stderr: string, previous: SandboxReport | null = null): SandboxReport | null {
  let weakest = previous;
  for (const m of stderr.matchAll(SANDBOX_LINE)) {
    const report = { level: m[1]!, enginePid: Number(m[2]) };
    if (weakest === null || levelRank(report.level) > levelRank(weakest.level)) weakest = report;
  }
  return weakest;
}

/** The launcher's own exit code when it could not start the program (engine/src/sandbox/sandbox_policy.hpp, kExitStartFailed). */
const LAUNCHER_START_FAILED = 70;

/** The launcher's lines; the last one before exit code 70 says which call failed with which error. */
const LAUNCHER_LINE = /^halfcube-engine-sandbox: (?!level )(.+?)\r?$/gm;

/** Windows exit codes the engine can end with, and what they mean. */
const knownExitCodes: Record<number, string> = {
  0xc0000005: "access violation",
  0xc0000094: "integer division by zero",
  0xc00000fd: "stack overflow",
  0xc0000409: "fast-fail / buffer overrun check",
  0xc0000135: "a required DLL was not found next to the engine",
  0xc000007b: "a DLL has the wrong format (32-bit and 64-bit mixed)",
  0xc0000142: "a DLL failed to initialise",
  3: "abort()",
  2: "broken frame stream",
  // engine/src/core/exit_code.hpp
  10: "its input ended or broke while it had work to do",
  11: "its answer could not be written",
  12: "a file reader of the kernel faulted",
  13: "something inside it called exit()",
  // engine/src/render/shell.hpp
  20: "it had no memory left",
  64: "unknown command-line argument",
  [LAUNCHER_START_FAILED]: "the sandbox launcher could not start it",
};

/** The last line a program writes when it ends from the inside (engine/src/core/exit_code.hpp, kLinePrefix; engine/src/render/shell.hpp). */
const LAST_LINE = { engine: /^halfcube-engine: exits with code \d+: (.+?)\r?$/m, render: /^halfcube-render: exits with code \d+: (.+?)\r?$/m };

/**
 * What ended the engine, from its exit code and what it (or the sandbox launcher that could not start it) wrote to stderr. An exit code 0 without the engine's last line comes from outside:
 * another process ended it, or the job it ran in was closed. Without that remark it would look like an orderly end.
 */
export function describeEnd(code: number | null, signal: string | null, stderr: string, what: "engine" | "render" = "engine"): string {
  const text = describeExit(code, signal, what);
  const reason = code === LAUNCHER_START_FAILED ? [...stderr.matchAll(LAUNCHER_LINE)].at(-1)?.[1] : LAST_LINE[what].exec(stderr)?.[1];
  if (reason) return `${text.slice(0, -1)}: ${reason}.`;
  return code === 0 && !signal ? `${text.slice(0, -1)} without saying why, so it was ended from outside.` : text;
}

export function describeExit(code: number | null, signal: string | null, what: "engine" | "render" = "engine"): string {
  if (signal) return `The ${what} process was ended by signal ${signal}.`;
  if (code === null) return `The ${what} process ended without an exit code.`;
  const hex = `0x${(code >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
  const meaning = knownExitCodes[code >>> 0];
  return `The ${what} process ended with exit code ${code} (${hex}${meaning ? `, ${meaning}` : ""}).`;
}

export class NativeTransport implements EngineTransport {
  readonly kind = "native" as const;
  onMessage: ((header: string, payload: ArrayBuffer | null) => void) | null = null;
  onExit: ((info: ExitInfo) => void) | null = null;
  /** Called when the sandbox launcher names the level it started the engine at. */
  onSandbox: ((report: SandboxReport) => void) | null = null;
  private child: ChildProcessWithoutNullStreams | null = null;
  private sandboxReport: SandboxReport | null = null;
  private pendingLine = "";
  private stderr = "";
  private killed = false;
  private reported = false;
  private readonly opts: NativeTransportOptions;

  private get what(): "engine" | "render" {
    return this.opts.what ?? "engine";
  }

  private get name(): string {
    return this.what === "engine" ? "engine" : "picture program";
  }

  constructor(opts: NativeTransportOptions) {
    this.opts = opts;
  }

  /** Process id of the child process (the launcher when there is one), for diagnostics and tests. */
  get pid(): number | undefined {
    return this.child?.pid;
  }

  /** Process id of the engine itself: the one the launcher reported, else the child's. */
  get enginePid(): number | undefined {
    return this.sandboxReport?.enginePid ?? this.child?.pid;
  }

  /** The launcher's report, or null (no launcher, or not reported yet). */
  get sandbox(): SandboxReport | null {
    return this.sandboxReport;
  }

  get diagnostics(): string {
    return this.stderr;
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      // cwd = the engine's folder, so its DLLs are found first; windowsHide: no console window.
      const program = this.opts.launcher?.exe ?? this.opts.exe;
      const args = this.opts.launcher ? this.opts.launcher.args : (this.opts.args ?? []);
      const child = spawn(program, args, {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        cwd: dirname(program),
      });
      this.child = child;
      const decoder = new FrameDecoder(this.opts.limits);
      const max = this.opts.diagnosticsChars ?? 65536;
      let spawned = false;

      child.stdout.on("data", (chunk: Buffer) => {
        let frames;
        try {
          frames = decoder.push(chunk);
        } catch (e) {
          this.report({ kind: "error", message: `Reading from the ${this.name} failed: ${(e as Error).message}` }, true);
          return;
        }
        for (const f of frames) this.onMessage?.(f.header, f.payload);
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (text: string) => {
        this.stderr = (this.stderr + text).slice(-max);
        // All of stderr, not only its start: after a loader failure the launcher reports a weaker level later, and the
        // engine (which writes to the same pipe) must not push that line out of a scanned window.
        if (this.opts.launcher) this.scanSandbox(text);
      });
      child.once("spawn", () => {
        spawned = true;
        resolve();
      });
      child.on("error", (e) => {
        const message = `The ${this.name} could not be started (${this.opts.exe}): ${e.message}`;
        if (!spawned) reject(new Error(message));
        else this.report({ kind: "error", message }, true);
      });
      child.once("exit", (code, signal) => {
        // Let stderr drain before reporting.
        setImmediate(() => this.report({ kind: "exit", message: describeEnd(code, signal, this.stderr, this.what), code, signal }, false));
      });
      // Writing to a dead process raises EPIPE on stdin; the exit event reports the cause.
      child.stdin.on("error", () => {});
    });
  }

  /** Looks for the launcher's level lines in complete lines of stderr; the weakest level reported so far counts. */
  private scanSandbox(text: string): void {
    this.pendingLine += text;
    const lastBreak = this.pendingLine.lastIndexOf("\n");
    if (lastBreak < 0) {
      if (this.pendingLine.length > 4096) this.pendingLine = "";
      return;
    }
    const complete = this.pendingLine.slice(0, lastBreak + 1);
    this.pendingLine = this.pendingLine.slice(lastBreak + 1);
    if (!complete.includes("halfcube-engine-sandbox: level ")) return;
    const report = parseSandboxReport(complete, this.sandboxReport);
    if (!report || report === this.sandboxReport) return;
    this.sandboxReport = report;
    this.onSandbox?.(report);
  }

  /** Reports the end of the engine once; nothing after a deliberate kill. */
  private report(info: ExitInfo, killChild: boolean): void {
    if (this.killed || this.reported) return;
    this.reported = true;
    if (killChild) this.child?.kill();
    this.onExit?.({ ...info, diagnostics: this.stderr });
  }

  send(header: string, payload?: ArrayBuffer | null): void {
    if (!this.child || this.killed || this.reported) throw new Error(`The ${this.what} process is not running.`);
    this.child.stdin.write(encodeFrame(header, payload));
  }

  /** Ends the engine's input; the engine cancels what is running and exits, with code 0 when nothing was left to do, else with 10. */
  closeInput(): void {
    this.child?.stdin.end();
  }

  kill(): void {
    this.killed = true;
    this.child?.kill();
  }
}
