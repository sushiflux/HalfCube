// An EngineLink to the real native engine, for the tests that want the sketch solved by the solver and not by the stand-in (solve-link.ts).
// The engine process is started by startEngine (tests/unit/engine/helpers/harness.ts), which also checks every command and answer against the
// protocol schema; a test asserts engine.schemaErrors stays empty.
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import type { TestEngine } from "../engine/helpers/harness.ts";

export function realLink(engine: TestEngine): EngineLink {
  return {
    isReady: () => engine.client.state === "running",
    onReady: () => () => undefined,
    // The engine reads numbers only: a quantity's formula stays in the application (the same step the session's link takes).
    request: (command, options) => engine.client.request(forEngine(command), options),
    cancel: (id) => {
      engine.client.cancel(id).reply.catch(() => undefined);
    },
    refusal: (command) => engine.client.refusal(forEngine(command)),
  };
}
