// A preview belongs to the document it was made for. When another document takes its place while one stands (a step dialog, a part that is about to be put in, the list
// of a take-over), the new document is what is built and shown, and what was behind the preview has nothing to end any more.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { twoBodies } from "./crash-fixture.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An engine that answers every state at once and remembers what it was asked. */
function setup() {
  const asked: { document: HalfCubeDocument; purpose: "commit" | "preview" }[] = [];
  const link: EngineLink = {
    isReady: () => true,
    onReady: () => () => undefined,
    request: ((command: { revision: number; document: HalfCubeDocument; purpose: "commit" | "preview" }) => {
      asked.push({ document: command.document, purpose: command.purpose });
      const message = { type: "modelResult", replyTo: asked.length, revision: command.revision, purpose: command.purpose, outcome: "ok", steps: [], bodies: [], timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } };
      return { id: asked.length, reply: Promise.resolve({ message, payload: null }) };
    }) as unknown as EngineLink["request"],
    cancel: () => undefined,
  };
  const store = new DocumentStore(twoBodies());
  return { store, asked, sync: new ModelSync(link, store) };
}
const other = createEmptyDocument({ rootName: "Anderes", documentId: "doc-anderes" });

describe("a document that is loaded while a preview stands", () => {
  it("is what the engine builds and the view shows", async () => {
    const { store, asked, sync } = setup();
    const planned: HalfCubeDocument = { ...store.getSnapshot(), timeline: [] };
    await sync.setPreview({ build: () => planned, features: [] });
    expect(sync.getView().purpose).toBe("preview");
    store.load(other);
    await flush();
    expect(asked.at(-1)!.purpose).toBe("commit");
    expect(asked.at(-1)!.document.documentId).toBe("doc-anderes");
    expect(sync.getView().purpose).toBe("commit");
    expect(sync.shownDocument()).toBe(other);
  });

  it("ending the old preview afterwards changes nothing", async () => {
    const { store, sync } = setup();
    await sync.setPreview({ build: (d) => d, features: ["f1"] });
    store.load(other);
    await flush();
    await sync.clearPreview();
    expect(sync.shownDocument()).toBe(other);
    expect(sync.getView().purpose).toBe("commit");
  });

  it("a change, an undo and a redo under a preview keep it: it is built on the new state", async () => {
    const { store, asked, sync } = setup();
    await sync.setPreview({ build: (d) => d, features: ["f1"] });
    asked.length = 0;
    store.commit((d) => ({ ...d, timeline: d.timeline.map((f, i) => (i === 0 ? { ...f, suppressed: true } : f)) }));
    await flush();
    store.undo();
    await flush();
    store.redo();
    await flush();
    expect(asked.map((a) => a.purpose)).toEqual(["preview", "preview", "preview"]);
  });
});
