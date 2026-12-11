// The kept project files of every document format version (tests/fixtures/files, written by make-files.ts) through the real
// release engine and the application's file path: files of format 1 (the first Nightly) and 2 open, are built and are saved
// with the current format; a file of format 4 is refused as written by a newer version (HC-FILE-005), never as damaged.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { problemFromUnpack, problemText } from "../../../app/src/files/problem.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const release = { kind: "native" as const, path: nativeReleaseExe };
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(repoRoot, "tests", "fixtures", "files", name)));

describeUnless(skipUnlessNativeRelease, "project files of every format version against the real engine", () => {
  it("the engine writes format 3 and names it in hello", async () => {
    expect(DOCUMENT_FORMAT).toBe(3);
    const e = await startEngine(release);
    expect(e.client.hello?.documentFormat).toBe(3);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it.each([
    ["format-1-box.hcube", 1, "fixture-format-1"],
    ["format-2-face-sketch.hcube", 2, "fixture-format-2"],
  ] as const)("%s opens, is built, and is saved again with format 3", async (name, format, documentId) => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const raw = fixture(name);

    // The file names its own version; the opened document carries the current one and is otherwise as stored.
    const payload = new Uint8Array(Math.ceil(raw.byteLength / 16) * 16);
    payload.set(raw);
    const unpacked = await e.client.request({ type: "document.unpack", file: { offset: 0, byteLength: raw.byteLength } }, { payload: payload.buffer }).reply;
    expect(unpacked.message.formatVersion).toBe(format);
    const opened = await files.unpack(raw);
    expect(opened.doc.format).toBe(3);
    expect(opened.doc.documentId).toBe(documentId);
    expect(documentProblems(opened.doc)).toEqual([]);

    // It is built like any current document: every body is there.
    const built = await e.client.request({ type: "model.sync", revision: 1, document: opened.doc, purpose: "commit" }).reply;
    expect(built.message.outcome).toBe("ok");
    expect(built.message.bodies.map((b) => b.bodyId)).toEqual(["b1"]);

    // Saved again, the file has format 3 in the manifest and in history.json, and opens with the same document.
    const saved = await files.pack(opened.doc);
    const savedPayload = new Uint8Array(Math.ceil(saved.byteLength / 16) * 16);
    savedPayload.set(saved);
    const again = await e.client.request({ type: "document.unpack", file: { offset: 0, byteLength: saved.byteLength } }, { payload: savedPayload.buffer }).reply;
    expect(again.message.formatVersion).toBe(3);
    const reopened = await files.unpack(saved);
    expect(reopened.doc).toEqual(opened.doc);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("format-4-newer.hcube is refused as written by a newer version (HC-FILE-005), with both versions in the message", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const error = await files.unpack(fixture("format-4-newer.hcube")).then(
      () => null,
      (x: unknown) => x,
    );
    expect(error).toMatchObject({ code: "newer_format", fileFormat: 4 });
    const problem = problemFromUnpack(error, "format-4-newer.hcube", files.supportedFormat());
    expect(problem).toMatchObject({ code: "HC-FILE-005", fileFormat: 4, supportedFormat: 3, writtenBy: "v2099.1.1" });
    const de = problemText(makeState("de").t, "de", problem);
    expect(de.text).toContain("Dateiformat 4");
    expect(de.text).toContain("bis 3");
    const en = problemText(makeState("en").t, "en", problem);
    expect(en.text).toContain("file format 4");
    expect(en.text).toContain("up to 3");
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });
});
