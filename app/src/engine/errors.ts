// Errors the engine client rejects with. Every one carries the complete cause in message; raw engine text is in
// detail / info.diagnostics and meant for "technical details", never as the headline.
import type { AnswerSize, ErrorMessage, LimitDetail } from "./generated/protocol.ts";
import type { StrikeCause, StrikeRecord } from "./hang-guard.ts";
import type { ExitInfo } from "./transport.ts";

/** The engine answered a command with an error message. */
export class EngineCommandError extends Error {
  readonly code: ErrorMessage["code"];
  readonly detail: string | undefined;
  readonly command: string | undefined;
  readonly requestId: number;
  /** limit_exceeded only: which limit, what was found, what is allowed. */
  readonly limit: LimitDetail | undefined;
  /** answer_too_large only: how large the answer is that could not be sent. */
  readonly answer: AnswerSize | undefined;
  /** newer_format only: the format version the file names. */
  readonly fileFormat: number | undefined;
  /** mesh_unreadable only: what is wrong with the file. */
  readonly reason: ErrorMessage["reason"];

  constructor(message: ErrorMessage, requestId: number) {
    super(message.message);
    this.name = "EngineCommandError";
    this.code = message.code;
    this.detail = message.detail;
    this.command = message.command;
    this.requestId = requestId;
    this.limit = message.limit;
    this.answer = message.answer;
    this.fileFormat = message.fileFormat;
    this.reason = message.reason;
  }
}

/** The engine ended, hung or lost its connection while the request was open (or the engine was restarted). */
export class EngineCrashedError extends Error {
  readonly info: ExitInfo;

  constructor(info: ExitInfo) {
    super(info.message);
    this.name = "EngineCrashedError";
    this.info = info;
  }
}

/** A newer request with the same supersede key replaced this one; its answer is dropped. */
export class EngineSupersededError extends Error {
  readonly requestId: number;
  readonly key: string;

  constructor(requestId: number, key: string) {
    super(`Request ${requestId} was replaced by a newer request with the key "${key}"; its answer is not used.`);
    this.name = "EngineSupersededError";
    this.requestId = requestId;
    this.key = key;
  }
}

/** The request could not be sent because no engine connection is open. */
export class EngineNotRunningError extends Error {
  constructor(message = "The engine is not running.") {
    super(message);
    this.name = "EngineNotRunningError";
  }
}

/** The engine did not come: its download stood still, or the browser did not get done compiling it (browser demo). */
export class EngineStalledError extends Error {
  readonly stage: "download" | "compile";

  constructor(message: string, stage: "download" | "compile") {
    super(message);
    this.name = "EngineStalledError";
    this.stage = stage;
  }
}

/** The request was not sent: it is larger than one message to the engine may be. The engine goes on. */
export class EngineRequestTooLargeError extends Error {
  readonly bytes: number;
  readonly allowed: number;

  constructor(label: string, part: "header" | "payload", bytes: number, allowed: number) {
    super(`${label} was not sent: its ${part === "header" ? "text" : "binary data"} has ${bytes} bytes; one message may carry at most ${allowed} bytes.`);
    this.name = "EngineRequestTooLargeError";
    this.bytes = bytes;
    this.allowed = allowed;
  }
}

/** The sizes when a request or its answer was too large for one message to or from the engine, else null. */
export function tooLargeForMessage(e: unknown): { direction: "request" | "answer"; bytes: number; allowed: number } | null {
  if (e instanceof EngineRequestTooLargeError) return { direction: "request", bytes: e.bytes, allowed: e.allowed };
  if (e instanceof EngineCommandError && e.code === "answer_too_large" && e.answer) return { direction: "answer", bytes: e.answer.bytes, allowed: e.answer.allowed };
  return null;
}

export const isCommandError = (e: unknown): e is EngineCommandError => e instanceof EngineCommandError;
export const isCrashed = (e: unknown): e is EngineCrashedError => e instanceof EngineCrashedError;
export const isSuperseded = (e: unknown): e is EngineSupersededError => e instanceof EngineSupersededError;
/** The command was cancelled (by cancel() or because the engine stopped it). */
export const isCancelled = (e: unknown): boolean => e instanceof EngineCommandError && e.code === "cancelled";

/**
 * The client did not send the request: work with exactly this content hung or ended the engine HANG_GUARD_THRESHOLD
 * times in this program run (hang-guard.ts). Sending it again would only restart the engine again.
 */
export class EngineRefusedError extends Error {
  readonly commandType: string;
  readonly fingerprint: string;
  readonly strikes: number;
  readonly causes: StrikeCause[];

  constructor(record: StrikeRecord) {
    const causes = record.causes.map((c, i) => `(${i + 1}) ${c.kind}${c.userCancelled ? " after a cancel" : ""}: ${c.message}`).join(" ");
    super(
      `The command "${record.type}" with content checksum ${record.fingerprint} was not sent: the same work stopped the engine ` +
        `${record.strikes} times in this program run. ${causes}`,
    );
    this.name = "EngineRefusedError";
    this.commandType = record.type;
    this.fingerprint = record.fingerprint;
    this.strikes = record.strikes;
    this.causes = record.causes;
  }
}

/**
 * The user cancelled the request (EngineClient.cancel with user: true). restarted: the engine did not stop it in time and
 * was restarted (info is the exit report); otherwise the engine stopped it itself.
 */
export class EngineUserCancelledError extends Error {
  readonly requestId: number;
  readonly restarted: boolean;
  readonly info: ExitInfo | undefined;

  constructor(requestId: number, info?: ExitInfo) {
    super(
      info
        ? `Request ${requestId} was cancelled by the user; the engine did not stop it in time and was restarted (${info.message})`
        : `Request ${requestId} was cancelled by the user.`,
    );
    this.name = "EngineUserCancelledError";
    this.requestId = requestId;
    this.restarted = info !== undefined;
    this.info = info;
  }
}

export const isRefused = (e: unknown): e is EngineRefusedError => e instanceof EngineRefusedError;
export const isUserCancelled = (e: unknown): e is EngineUserCancelledError => e instanceof EngineUserCancelledError;
