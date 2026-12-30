// The picture program as a film uses it: started, given one scene, then asked for one picture after the other. The watching (limits, hangs, crashes) is that of
// RenderHost; the channel that leads to the page there ends in here instead.
import type { FromRenderHost, ToRenderHost } from "../../../app/src/render/bridge.ts";
import type { RenderFailureReason } from "../../../app/src/render/codes.ts";
import type { ErrorMessage, FromProgram, ReadyMessage, RenderMessage, SceneMessage } from "../../../app/src/render/generated/protocol.ts";
import type { RenderHost, RenderHostOptions } from "../render-host.ts";

export class FilmProgramError extends Error {
  readonly reason: RenderFailureReason;
  constructor(reason: RenderFailureReason, detail: string) {
    super(detail);
    this.reason = reason;
  }
}

const OF_PROGRAM: Readonly<Partial<Record<ErrorMessage["code"], RenderFailureReason>>> = { out_of_memory: "memory", device_failed: "device_failed", limit_exceeded: "scene_too_large" };

export interface CalculatedPicture {
  readonly pixels: Uint8Array;
}

type Answer = { message: FromProgram; payload: ArrayBuffer | null };

export class FilmProgram {
  private readonly host: Pick<RenderHost, "start" | "kill" | "pid">;
  private toHost: ((message: ToRenderHost) => void) | null = null;
  private waiting: { is: (message: FromProgram) => boolean; resolve: (answer: Answer) => void; reject: (error: FilmProgramError) => void } | null = null;
  private onPart: ((part: number) => void) | null = null;

  constructor(hostOf: (createChannel: RenderHostOptions["createChannel"]) => Pick<RenderHost, "start" | "kill" | "pid">) {
    this.host = hostOf(() => ({
      host: {
        postMessage: (message) => this.heard(message),
        onMessage: (handler) => void (this.toHost = handler),
        onClose: () => undefined,
        start: () => undefined,
        close: () => undefined,
      },
      deliver: () => undefined,
    }));
  }

  /** Process id of the program (tests). */
  get pid(): number | undefined {
    return this.host.pid;
  }

  /** Starts the program; one that runs is ended first. */
  async open(): Promise<ReadyMessage> {
    const ready = this.answer((m) => m.type === "ready");
    const started = await this.host.start();
    if (!started.ok) {
      this.waiting = null;
      // One that is there and did not start may do so at the next try: something held it for a moment.
      throw new FilmProgramError(started.reason === "missing" ? "missing" : "crashed", started.details ? `${started.message} (${started.details})` : started.message);
    }
    return (await ready).message as ReadyMessage;
  }

  async scene(message: SceneMessage, payload: ArrayBuffer): Promise<void> {
    const taken = this.answer((m) => m.type === "sceneReady" && m.scene === message.scene);
    this.send(message, payload);
    await taken;
  }

  async picture(message: RenderMessage, onPart: (part: number) => void): Promise<CalculatedPicture> {
    this.onPart = onPart;
    try {
      const end = this.answer((m) => m.type === "result" && m.job === message.job);
      this.send(message, null);
      const { message: result, payload } = await end;
      // RenderHost has checked that it is the picture that was asked for, in its whole size.
      if (result.type !== "result" || !payload) throw new FilmProgramError("internal", "The picture program answered without a picture.");
      return { pixels: new Uint8Array(payload, result.pixels.offset, result.pixels.byteLength) };
    } finally {
      this.onPart = null;
    }
  }

  /** Ends the program at once; whoever waits for an answer hears that it was ended. */
  close(): void {
    this.host.kill();
    this.toHost = null;
    this.fail(new FilmProgramError("internal", "The picture program was ended."));
  }

  private send(message: SceneMessage | RenderMessage, payload: ArrayBuffer | null): void {
    if (this.toHost) this.toHost({ kind: "msg", header: JSON.stringify(message), payload });
    else this.fail(new FilmProgramError("crashed", "The picture program is not there any more."));
  }

  private answer(is: (message: FromProgram) => boolean): Promise<Answer> {
    const answer = new Promise<Answer>((resolve, reject) => (this.waiting = { is, resolve, reject }));
    // It may fail before anyone waits for it.
    answer.catch(() => undefined);
    return answer;
  }

  private fail(error: FilmProgramError): void {
    const { waiting } = this;
    this.waiting = null;
    waiting?.reject(error);
  }

  private heard(message: FromRenderHost): void {
    if (message.kind === "end") {
      this.toHost = null;
      const { reason } = message.end;
      return this.fail(new FilmProgramError(reason === "protocol" ? "internal" : reason, message.end.message));
    }
    if (message.kind !== "msg") return;
    const read = JSON.parse(message.header) as FromProgram;
    if (read.type === "progress") return this.onPart?.(read.part);
    if (read.type === "error") return this.fail(new FilmProgramError(OF_PROGRAM[read.code] ?? "internal", read.detail ? `${read.message} ${read.detail}` : read.message));
    const { waiting } = this;
    if (!waiting?.is(read)) return;
    this.waiting = null;
    waiting.resolve({ message: read, payload: message.payload });
  }
}
