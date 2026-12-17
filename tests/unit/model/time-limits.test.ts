// The time limits of engine commands. A command the engine shows no progress on within its limit stops the engine and counts as a
// hang, and the same document is locked after two of them, so a limit must never hit work that is only slow:
//   - sketch.solve has no pieces to report, its limit bounds the whole solve. Measured sketches of 2,001 connected constraints need 13 s, and
//     the user can cancel after 2 s, so it has 60 s;
//   - the commands on the whole model report every step, body or pair, and the limit starts over each time: a document of any number of
//     steps opens, however long it takes in all.
import { describe, expect, it } from "vitest";
import { ANALYSIS_TIMEOUT_MS } from "../../../app/src/model/analysis-service.ts";
import { MODEL_STALL_TIMEOUT_MS, SKETCH_SOLVE_TIMEOUT_MS, type EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { EngineClient, type RequestOptions } from "../../../app/src/engine/client.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { FakeTransport, healthyEngine } from "../engine/helpers/fake-transport.ts";
import { ManualClock } from "../engine/helpers/manual-clock.ts";

describe("time limits of engine commands", () => {
  it("gives one sketch 60 s and one piece of work on the model 5 minutes", () => {
    expect(SKETCH_SOLVE_TIMEOUT_MS).toBe(60_000);
    expect(MODEL_STALL_TIMEOUT_MS).toBe(300_000);
    // An expired analysis takes the engine and the whole computed model with it: no shorter limit than the rebuild.
    expect(ANALYSIS_TIMEOUT_MS).toBe(MODEL_STALL_TIMEOUT_MS);
  });

  it("opens a document whose steps take hours in all, and still stops an engine that hangs in one step", async () => {
    const clock = new ManualClock();
    const transports: FakeTransport[] = [];
    const exits: string[] = [];
    const client = new EngineClient({
      clock,
      createTransport: () => {
        const t = new FakeTransport();
        t.autoReply = healthyEngine;
        transports.push(t);
        return t;
      },
      onExit: (info) => exits.push(info.message),
    });
    await client.start();
    const link: EngineLink = {
      isReady: () => true,
      onReady: () => () => {},
      request: (command, options?: RequestOptions) => client.request(command, options),
      cancel: () => {},
    };
    const sync = new ModelSync(link, new DocumentStore(document(rectangle(3))));
    const engine = transports[0]!;
    const request = engine.last("model.sync");
    for (let done = 0; done < 1000; done++) {
      engine.say({ type: "progress", replyTo: request.id, phase: "steps", done, total: 1000 });
      clock.advance(60_000); // each step a minute: nearly 17 hours
    }
    expect(exits).toEqual([]);
    clock.advance(MODEL_STALL_TIMEOUT_MS - 60_000);
    expect(exits).toHaveLength(1);
    expect(exits[0]).toContain("made no progress on model.sync");
    expect(exits[0]).toContain("999 of 1000 finished");
    sync.dispose();
  });
});
