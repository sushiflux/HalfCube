// The page side of the close question (app/src/files/close-responder.ts): what the page answers, and when it says that nobody
// decided about the unsaved work (the main process then keeps the autosave entries).
import { describe, expect, it } from "vitest";
import { createCloseResponder } from "../../../app/src/files/close-responder.ts";

function setup() {
  const calls: string[] = [];
  const responder = createCloseResponder({
    ack: (id) => calls.push(`ack ${id}`),
    answer: (id, allow, keep) => calls.push(`answer ${id} allow=${allow} keep=${keep}`),
  });
  const settle = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  return { responder, calls, settle };
}

describe("close responder", () => {
  it("a page without a handler answers allow at once and asks to keep the backups", () => {
    const { responder, calls } = setup();
    responder.onQuery("r1");
    expect(calls).toEqual(["answer r1 allow=true keep=true"]);
  });

  it("with a handler: acks first, then answers what the handler decided, backups not kept (the user decided)", async () => {
    const { responder, calls, settle } = setup();
    responder.setHandler(() => true);
    responder.onQuery("r1");
    await settle();
    expect(calls).toEqual(["ack r1", "answer r1 allow=true keep=false"]);
  });

  it("false keeps the window open; a handler that throws, or answers with something else, lets it close", async () => {
    const { responder, calls, settle } = setup();
    responder.setHandler(() => false);
    responder.onQuery("r1");
    responder.setHandler(() => {
      throw new Error("boom");
    });
    responder.onQuery("r2");
    responder.setHandler(() => undefined as unknown as boolean);
    responder.onQuery("r3");
    await settle();
    expect(calls).toContain("answer r1 allow=false keep=false");
    expect(calls).toContain("answer r2 allow=true keep=false");
    expect(calls).toContain("answer r3 allow=true keep=false");
  });

  it("a crashed page never waits for its handler (its dialog is gone) and keeps the backups", async () => {
    const { responder, calls, settle } = setup();
    let asked = 0;
    responder.setHandler(() => {
      asked += 1;
      return new Promise<boolean>(() => undefined); // a "Save changes?" question nobody can answer any more
    });
    responder.markCrashed();
    responder.onQuery("r1");
    await settle();
    expect(calls).toEqual(["answer r1 allow=true keep=true"]);
    expect(asked).toBe(0);
  });

  it("removing the handler goes back to the no-handler answer; a replaced handler's remover does not remove the new one", async () => {
    const { responder, calls, settle } = setup();
    const off = responder.setHandler(() => true);
    off();
    responder.onQuery("r1");
    expect(calls).toEqual(["answer r1 allow=true keep=true"]);
    const first = responder.setHandler(() => false);
    responder.setHandler(() => true);
    first();
    responder.onQuery("r2");
    await settle();
    expect(calls).toContain("answer r2 allow=true keep=false");
  });
});
