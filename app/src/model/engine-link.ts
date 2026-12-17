// What the model layer needs from the engine: send a command, cancel one, and learn when an engine is ready (at the
// first start and after every automatic restart). The real link wraps the engine session; tests and the UI's replay
// stub provide their own.
import type { CommandInput, RequestHandle, RequestOptions } from "../engine/client.ts";
import type { EngineRefusedError } from "../engine/errors.ts";
import type { EngineSession } from "../engine/session.ts";
import { forEngine } from "./engine-input.ts";

export interface EngineLink {
  isReady(): boolean;
  /** Called every time an engine becomes ready (first start and each restart). Returns the function that removes it. */
  onReady(listener: () => void): () => void;
  request<C extends CommandInput>(command: C, options?: RequestOptions): RequestHandle<C["type"]>;
  cancel(id: number): void;
  /** The refusal the engine client would answer this command with (the same work stopped the engine twice), or null. */
  refusal?(command: CommandInput): EngineRefusedError | null;
  /** The next model.sync is the first one of this document on this engine: use what an earlier run computed for it, when there is anything. */
  loadSteps?(documentId: string, accuracy: string): void;
  /** Keep what the engine computed for this document, the one of the last model.sync, for its next opening. */
  saveSteps?(documentId: string, accuracy: string): void;
}

/** The link to a running engine session. */
export function linkSession(session: EngineSession): EngineLink {
  return {
    isReady: () => session.getStatus().phase === "ready",
    onReady(listener) {
      let wasReady = session.getStatus().phase === "ready";
      return session.subscribe(() => {
        const ready = session.getStatus().phase === "ready";
        if (ready && !wasReady) listener();
        wasReady = ready;
      });
    },
    // The engine reads numbers only: a quantity's formula stays in the application (engine-input.ts).
    request: (command, options) => session.client.request(forEngine(command), options),
    cancel: (id) => {
      session.client.cancel(id).reply.catch(() => undefined);
    },
    refusal: (command) => session.client.refusal(forEngine(command)),
    loadSteps: (documentId, accuracy) => session.client.loadSteps(documentId, accuracy),
    saveSteps: (documentId, accuracy) => session.client.saveSteps(documentId, accuracy),
  };
}

/**
 * Limit against a hung engine for the solve of one sketch, which has no pieces to report. The user can cancel a slow solve after 2 s through
 * the notice, and a solve of 2,001 connected constraints takes 13 s in all (measured), so a shorter limit would stop (and, after two
 * stops, lock) a sketch that is only slow.
 */
export const SKETCH_SOLVE_TIMEOUT_MS = 60_000;

/**
 * Limit against a hung engine for the commands that work on the whole model (model.sync, export, analyses): how long the engine may
 * go without finishing a piece of the work (one timeline step, one body, one pair of bodies), never how long the command takes in all. A
 * healthy document may have any number of steps, so a limit on the whole would lock users out of their own work.
 *
 * Why 5 minutes: measured in a heavy document on a fast desktop PC, the slowest step (fusing a row of belt teeth) takes 9 s and the slowest
 * piece of all (the curvature of one body at the finest accuracy) 29 s. An old laptop that is busy with other things may need ten times
 * that. A long limit costs little: from 2 s on the notice offers to cancel, and work that does not obey the cancel is ended with the
 * engine 3 s later.
 */
export const MODEL_STALL_TIMEOUT_MS = 300_000;
