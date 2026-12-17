// The kept project files of every document format version (tests/fixtures/files, written by make-files.ts) through the real
// release engine and the application's file path: files of format 1 (the first Nightly), 2 and 3 open, are built and are saved
// with the current format; a file of format 5 is refused as written by a newer version (HC-FILE-005), never as damaged.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { problemFromPack, problemFromUnpack, problemText } from "../../../app/src/files/problem.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const release = { kind: "native" as const, path: nativeReleaseExe };
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(repoRoot, "tests", "fixtures", "files", name)));

describeUnless(skipUnlessNativeRelease, "project files of every format version against the real engine", () => {
  it("the engine writes format 4 and names it in hello", async () => {
    expect(DOCUMENT_FORMAT).toBe(4);
    const e = await startEngine(release);
    expect(e.client.hello?.documentFormat).toBe(4);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it.each([
    ["format-1-box.hcube", 1, "fixture-format-1", ["b1"]],
    ["format-2-face-sketch.hcube", 2, "fixture-format-2", ["b1"]],
    ["format-3-pattern.hcube", 3, "fixture-format-3", ["b1", "b2", "b3", "b4"]],
  ] as const)("%s opens, is built, and is saved again with format 4", async (name, format, documentId, bodies) => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const raw = fixture(name);

    // The file names its own version; the opened document carries the current one and is otherwise as stored.
    const payload = new Uint8Array(Math.ceil(raw.byteLength / 16) * 16);
    payload.set(raw);
    const unpacked = await e.client.request({ type: "document.unpack", file: { offset: 0, byteLength: raw.byteLength } }, { payload: payload.buffer }).reply;
    expect(unpacked.message.formatVersion).toBe(format);
    const opened = await files.unpack(raw);
    expect(opened.doc.format).toBe(4);
    expect(opened.doc.documentId).toBe(documentId);
    expect(documentProblems(opened.doc)).toEqual([]);

    // It is built like any current document: every body is there.
    const built = await e.client.request({ type: "model.sync", revision: 1, document: opened.doc, purpose: "commit" }).reply;
    expect(built.message.outcome).toBe("ok");
    expect(built.message.bodies.map((b) => b.bodyId)).toEqual(bodies);

    // Saved again, the file has format 4 in the manifest and in history.json, and opens with the same document.
    const saved = await files.pack(opened.doc);
    const savedPayload = new Uint8Array(Math.ceil(saved.byteLength / 16) * 16);
    savedPayload.set(saved);
    const again = await e.client.request({ type: "document.unpack", file: { offset: 0, byteLength: saved.byteLength } }, { payload: savedPayload.buffer }).reply;
    expect(again.message.formatVersion).toBe(4);
    const reopened = await files.unpack(saved);
    expect(reopened.doc).toEqual(opened.doc);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("a file of the current format with an indented history, as earlier versions wrote it, opens the same and is saved without the indentation", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const { doc } = await files.unpack(fixture("format-3-pattern.hcube"));
    const pack = async (text: string): Promise<Uint8Array> => {
      const history = new TextEncoder().encode(text);
      const payload = new Uint8Array(Math.ceil(history.byteLength / 16) * 16);
      payload.set(history);
      const { message, payload: answer } = await e.client.request({ type: "document.pack", history: { offset: 0, byteLength: history.byteLength } }, { payload: payload.buffer }).reply;
      return new Uint8Array(answer!.slice(message.file.offset, message.file.offset + message.file.byteLength));
    };
    const indented = await pack(JSON.stringify(doc, null, 2));
    expect((await files.unpack(indented)).doc).toEqual(doc);
    const saved = await files.pack(doc);
    expect(saved.byteLength).toBeLessThan(indented.byteLength);
    expect((await files.unpack(saved)).doc).toEqual(doc);
    await e.client.stop();
  });

  it("a document whose file the program would refuse to open is not handed out for saving", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const { doc } = await files.unpack(fixture("format-1-box.hcube"));
    // Five million equal letters pack better than 1000 : 1, which the reader takes for a decompression bomb.
    const odd = { ...doc, components: doc.components.map((c) => ({ ...c, name: "x".repeat(5_000_000) })) };
    const error = await files.pack(odd).catch((reason: unknown) => reason);
    const state = makeState("en");
    const shown = problemText(state.t, "en", problemFromPack(error, "odd.hcube"));
    expect(shown.code).toBe("HC-FILE-015");
    expect(shown.text).toContain("Nothing was written");
    await e.client.stop();
  });

  it("format-5-newer.hcube is refused as written by a newer version (HC-FILE-005), with both versions in the message", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const error = await files.unpack(fixture("format-5-newer.hcube")).then(
      () => null,
      (x: unknown) => x,
    );
    expect(error).toMatchObject({ code: "newer_format", fileFormat: 5 });
    const problem = problemFromUnpack(error, "format-5-newer.hcube", files.supportedFormat());
    expect(problem).toMatchObject({ code: "HC-FILE-005", fileFormat: 5, supportedFormat: 4, writtenBy: "v2099.1.1" });
    const de = problemText(makeState("de").t, "de", problem);
    expect(de.text).toContain("Dateiformat 5");
    expect(de.text).toContain("bis 4");
    const en = problemText(makeState("en").t, "en", problem);
    expect(en.text).toContain("file format 5");
    expect(en.text).toContain("up to 4");
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });
});
