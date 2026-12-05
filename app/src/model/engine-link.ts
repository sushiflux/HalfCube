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
  };
}

/**
 * Time limits against a hung engine (they bound a single request that never answers). sketch.solve has as much as model.sync: the user can
 * cancel a slow solve after 2 s through the notice, and a solve of 2,001 connected constraints takes 13 s in all (measured),
 * so a shorter limit would stop (and, after two stops, lock) a sketch that is only slow.
 */
export const SKETCH_SOLVE_TIMEOUT_MS = 60_000;
export const MODEL_SYNC_TIMEOUT_MS = 60_000;
