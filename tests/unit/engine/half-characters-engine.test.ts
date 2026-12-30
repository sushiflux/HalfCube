// Half of a character in a text (a lone surrogate) and the real engine: whatever document holds one can be computed, saved, backed up and opened again, and a message
// the engine cannot read ends the request that waits for it.
import { expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { DOCUMENT_FORMAT_ID } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { historyDigestOf, packPlain, storedZip } from "../../../app/src/files/plain-pack.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, transportFor } from "./helpers/harness.ts";

const release = { kind: "native" as const, path: nativeReleaseExe };
const withName = (name: string): HalfCubeDocument => {
  const doc = document(rectangle(3));
  return { ...doc, components: doc.components.map((c, i) => (i === 0 ? { ...c, name } : c)) };
};

describeUnless(skipUnlessNativeRelease, "half of a character in a text", () => {
  it("a document that already holds one is computed, saved, backed up and opened again", async () => {
    const e = await startEngine(release), files = createFileEngine(() => e.client);
    for (const [i, half] of ["\ud83d", "\ude00", "\ude00\ud83d"].entries()) {
      const doc = withName(`Teil ${half}`), whole = withName(`Teil ${half.replace(/./gs, "\ufffd")}`);
      expect((await e.client.request(forEngine({ type: "model.sync", revision: i + 1, document: doc, purpose: "commit" })).reply).message.bodies).toHaveLength(1);
      expect((await files.unpack(await files.pack(doc))).doc.components).toEqual(whole.components);
      expect((await files.unpack((await packPlain(doc, "1", () => undefined))!)).doc.components).toEqual(whole.components);
      // Through the store, as every change goes: what is saved is what is shown.
      const store = new DocumentStore(document(rectangle(3)));
      store.commit(doc);
      expect(store.getSnapshot().components).toEqual(whole.components);
      expect((await files.unpack(await files.pack(store.getSnapshot()))).doc.components).toEqual(whole.components);
    }
    const smile = withName("Teil \u{1f600}");
    expect((await files.unpack(await files.pack(smile))).doc.components).toEqual(smile.components);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  }, 60_000);

  it("a backup of an older version that holds one is opened with the character replaced; any other damage stays refused", async () => {
    const e = await startEngine(release), files = createFileEngine(() => e.client);
    // As such a version wrote it: the plain container, its checksums right, an escape for the half in the text. The backslash of a user is no escape.
    const old = async (name: string, digest?: string) => {
      const history = new TextEncoder().encode(JSON.stringify(withCurrentFormat(withName(name))));
      const manifest = { format: DOCUMENT_FORMAT_ID, formatVersion: withCurrentFormat(withName(name)).format, generator: { name: "HalfCube", version: "1" }, documentId: withName(name).documentId, historyDigest: digest ?? (await historyDigestOf(history)) };
      return storedZip([{ name: "manifest.json", data: new TextEncoder().encode(JSON.stringify(manifest)) }, { name: "history.json", data: history }]);
    };
    const name = "\\ud83d Teil \ud83d \u{1f600}", broken = await old(name), read = await files.unpack(broken);
    expect(read.repaired).toBe(true);
    expect(read.doc.components[0]!.name).toBe("\\ud83d Teil \ufffd \u{1f600}");
    expect(read.doc.components).toEqual(withName("\\ud83d Teil \ufffd \u{1f600}").components);
    expect((await files.unpack(await old("Teil \u{1f600}"))).repaired).toBeUndefined();
    const cut = broken.slice(0, -5), other = broken.slice();
    other[other.length >> 1]! ^= 1;
    for (const damaged of [cut, other, await old(name, "0".repeat(64)), await old("Teil", "0".repeat(64))]) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      await expect(files.unpack(damaged)).rejects.toMatchObject({ name: "EngineCommandError" });
    }
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  }, 60_000);

  it("a message the engine cannot read ends its request with the engine's whole answer, and the next one is answered", async () => {
    let damage = false;
    const e = await startEngine(release, {
      createTransport: () => {
        const t = transportFor(release), send = t.send.bind(t);
        t.send = (header, payload) => send(damage ? header.replace("Teil", "Teil \\ud83d") : header, payload);
        return t;
      },
    });
    const store = new DocumentStore(withName("Teil")), sync = new ModelSync({ isReady: () => true, onReady: () => () => undefined, request: e.client.request.bind(e.client), cancel: (id) => void e.client.cancel(id).reply.catch(() => undefined) }, store), told: Error[] = [];
    sync.onUnreadable(({ error }) => told.push(error));
    damage = true;
    const refused = await sync.refresh();
    expect(refused).toMatchObject({ kind: "failed", error: { name: "EngineCommandError", code: "bad_message" } });
    expect(told).toHaveLength(1);
    expect(told[0]!.message).toMatch(/not valid JSON/);
    expect((told[0] as { detail?: string }).detail).toMatch(/surrogate/);
    damage = false;
    expect(await sync.refresh()).toMatchObject({ kind: "done" });
    sync.dispose();
    await e.client.stop();
  }, 60_000);
});
