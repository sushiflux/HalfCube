// A scriptable engine transport for unit tests: the test sees every command the client sends and plays the engine's
// answers by hand, without any engine process.
import { DOCUMENT_FORMAT, PROTOCOL_ID, PROTOCOL_VERSION } from "../../../../app/src/engine/generated/protocol.ts";
import type { EngineTransport, ExitInfo } from "../../../../app/src/engine/transport.ts";

export interface SentCommand {
  id: number;
  type: string;
  raw: Record<string, unknown>;
  /** The binary payload that came with the command, or null. */
  payload: ArrayBuffer | null;
}

export class FakeTransport implements EngineTransport {
  readonly kind = "native" as const;
  onMessage: ((header: string, payload: ArrayBuffer | null) => void) | null = null;
  onExit: ((info: ExitInfo) => void) | null = null;
  diagnostics = "";
  sent: SentCommand[] = [];
  killed = false;
  /** Set to make start() fail with this error. */
  startError: Error | null = null;
  /** Called for every command; return true when the test answered it itself. */
  autoReply: ((cmd: SentCommand, transport: FakeTransport) => void) | null = null;

  start(): Promise<void> {
    return this.startError ? Promise.reject(this.startError) : Promise.resolve();
  }

  send(header: string, payload?: ArrayBuffer | null): void {
    if (this.killed) throw new Error("The fake engine was killed.");
    const raw = JSON.parse(header) as Record<string, unknown>;
    const cmd: SentCommand = { id: raw.id as number, type: raw.type as string, raw, payload: payload ?? null };
    this.sent.push(cmd);
    this.autoReply?.(cmd, this);
  }

  /** Targets the client announced as user cancels (watchCancel), in order. */
  watched: number[] = [];

  kill(): void {
    this.killed = true;
  }

  watchCancel(target: number): void {
    this.watched.push(target);
  }

  /** The engine says something. */
  say(message: Record<string, unknown>, payload: ArrayBuffer | null = null): void {
    this.onMessage?.(JSON.stringify(message), payload);
  }

  /** The engine dies. */
  die(info: ExitInfo): void {
    this.onExit?.(info);
  }

  last(type?: string): SentCommand {
    const list = type ? this.sent.filter((s) => s.type === type) : this.sent;
    const cmd = list.at(-1);
    if (!cmd) throw new Error(`No command${type ? ` of type ${type}` : ""} was sent.`);
    return cmd;
  }
}

/** The answer of a healthy engine to hello. */
export function helloResult(replyTo: number): Record<string, unknown> {
  return {
    type: "helloResult",
    replyTo,
    protocol: PROTOCOL_VERSION,
    protocolId: PROTOCOL_ID,
    documentFormat: DOCUMENT_FORMAT,
    engine: {
      name: "halfcube-engine",
      version: "v2026.11.5",
      versionFull: "v2026.11.5.13.12369",
      buildType: "Release",
      platform: "native",
      os: "windows-x64",
      compiler: "fake 1.0",
      testCommands: false,
    },
    components: {
      occt: "8.0.2",
      planegcs: { source: "FreeCAD 1.1.4", commit: "4fd3bf32" },
      eigen: "3.4.0",
      boost: "1.86",
      nlohmannJson: "3.11.3",
    },
    capabilities: { pingWhileBusy: true, cancelWhileBusy: true },
    limits: { maxHeaderBytes: 16777216, maxPayloadBytes: 1073741824, payloadAlignment: 16, maxRequestId: 2147483647 },
  };
}

export const kernelResult = (replyTo: number, passed = true): Record<string, unknown> => ({
  type: "kernelSelftestResult",
  replyTo,
  passed,
  ...(passed ? {} : { problem: "step hole: volume 1 differs from the expected 2" }),
  volume: 73587.3,
  expectedVolume: 73587.3,
  faceCount: 8,
  expectedFaceCount: 8,
  volumeTolerance: 1e-6,
  steps: [],
  timeMs: 5.8,
});

export const solverResult = (replyTo: number, passed = true): Record<string, unknown> => ({
  type: "solverSelftestResult",
  replyTo,
  passed,
  ...(passed ? {} : { problem: "solver reported conflicting constraints" }),
  status: passed ? "solved" : "conflicting",
  algorithm: "DogLeg",
  dof: 0,
  expectedDof: 0,
  conflicting: [],
  redundant: [],
  maxResidual: 1e-14,
  residualTolerance: 1e-9,
  maxDeviation: 1e-14,
  reference: {},
  parameterCount: 12,
  constraintCount: 14,
  timeMs: 0.6,
});

/** Answers hello and both self-tests like a healthy engine. */
export function healthyEngine(cmd: SentCommand, t: FakeTransport): void {
  if (cmd.type === "hello") t.say(helloResult(cmd.id));
  else if (cmd.type === "diagnostics.kernelSelftest") t.say(kernelResult(cmd.id));
  else if (cmd.type === "diagnostics.solverSelftest") t.say(solverResult(cmd.id));
  else if (cmd.type === "ping") t.say({ type: "pong", replyTo: cmd.id, busyWith: null, queued: 0 });
  else if (cmd.type === "shutdown") t.say({ type: "bye", replyTo: cmd.id });
}
