// The rendered pictures in a .hcube file through the real release engine: they come back byte for byte, the document keeps the format it needs by itself, and a
// file with a picture that was tampered with is refused.
import { describe, expect, it } from "vitest";
import { DEFAULT_RENDER_SETUP, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import { DOCUMENT_FORMAT_PLAIN, DOCUMENT_FORMAT_RENDER } from "../../../app/src/engine/generated/protocol.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { encodePng } from "../../../app/src/render/png.ts";
import type { ProjectPicture } from "../../../app/src/render/pictures.ts";
import { docWith } from "../render/helpers.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const release = { kind: "native" as const, path: nativeReleaseExe };

async function picture(value: number, width = 64, height = 48): Promise<ProjectPicture> {
  const bytes = await encodePng(width, height, new Uint8Array(width * height * 4).map((_, i) => (i * value) & 255));
  const checksum = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
  return { checksum, width, height, createdAt: "2026-12-24T10:00:00.000Z", mood: "evening", quality: "fine", samples: 300, transparent: true, stopped: false, bytes };
}

describeUnless(skipUnlessNativeRelease, "pictures in a project file", () => {
  it("come back as they were, in their order; without them the file is what it was before", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const doc = docWith([]);
    const pictures = [await picture(3), await picture(7, 30, 90)];
    const plain = await files.pack(doc);
    const read = await files.unpack(await files.pack(doc, undefined, pictures));
    expect(read.pictures).toEqual(pictures);
    expect(read.doc).toEqual(doc);
    expect(read.doc.format).toBe(DOCUMENT_FORMAT_PLAIN);
    const again = await files.unpack(plain);
    expect(again.pictures ?? []).toEqual([]);
    // Which state of the project this is does not depend on its pictures.
    expect(read.digest).toBe(again.digest);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("the setup of the pictures is part of the document", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const doc = withRenderSetup(docWith([]), { ...DEFAULT_RENDER_SETUP, mood: "window", focalLength: 85, blur: 10 });
    const read = await files.unpack(await files.pack(doc));
    expect(read.doc).toEqual(doc);
    expect(read.doc.format).toBe(DOCUMENT_FORMAT_RENDER);
    await e.client.stop();
  });

  it("a picture that is not what it says is refused when the file is written and when it is read", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const good = await picture(3);
    await expect(files.pack(docWith([]), undefined, [{ ...good, width: 65 }])).rejects.toMatchObject({ message: expect.stringMatching(/picture/i) });
    await expect(files.pack(docWith([]), undefined, [{ ...good, checksum: "0".repeat(64) }])).rejects.toMatchObject({ message: expect.stringMatching(/picture/i) });
    const file = await files.pack(docWith([]), undefined, [good]);
    const at = Buffer.from(file).indexOf(Buffer.from(good.bytes));
    expect(at).toBeGreaterThan(0);
    file[at + good.bytes.byteLength - 20]! ^= 1;
    await expect(files.unpack(file)).rejects.toMatchObject({ code: "damaged_project_file" });
    await e.client.stop();
  });
});

describe("the format", () => {
  it("of pictures is the highest one", () => {
    expect(DOCUMENT_FORMAT_RENDER).toBe(10);
  });
});
