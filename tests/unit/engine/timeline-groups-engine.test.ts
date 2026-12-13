// Groups of timeline steps (HalfCubeDocument.stepGroups) and steps moved to other places, against the real release engine and the application's file path:
// a document with groups is accepted and built like the same document without them, it survives pack and unpack unchanged, and a file from before groups
// (format 1 and 2 fixtures) has none and is not changed by opening it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const release = { kind: "native" as const, path: nativeReleaseExe };
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(repoRoot, "tests", "fixtures", "files", name)));

describeUnless(skipUnlessNativeRelease, "timeline groups against the real engine", () => {
  it("a document with a group is accepted, builds like one without, and survives saving and opening", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    const opened = await files.unpack(fixture("format-2-face-sketch.hcube"));
    expect(opened.doc.stepGroups).toBeUndefined();
    expect(opened.doc.timeline.length).toBeGreaterThanOrEqual(2);
    const ids = opened.doc.timeline.slice(0, 2).map((f) => f.id);

    const grouped = { ...opened.doc, stepGroups: [{ id: "g1", name: "Base", steps: ids }] };
    expect(documentProblems(grouped)).toEqual([]);

    const plain = await e.client.request({ type: "model.sync", revision: 1, document: opened.doc, purpose: "commit" }).reply;
    const withGroup = await e.client.request({ type: "model.sync", revision: 2, document: grouped, purpose: "commit" }).reply;
    expect(withGroup.message.outcome).toBe("ok");
    const summary = (steps: readonly { featureId: string; state: string }[]) => steps.map((s) => [s.featureId, s.state]);
    expect(summary(withGroup.message.steps)).toEqual(summary(plain.message.steps));
    expect(withGroup.message.steps.every((s) => s.cached)).toBe(true);
    expect(withGroup.message.bodies.map((b) => b.bodyId)).toEqual(plain.message.bodies.map((b) => b.bodyId));

    const saved = await files.pack(grouped);
    const reopened = await files.unpack(saved);
    expect(reopened.doc.stepGroups).toEqual(grouped.stepGroups);
    expect(reopened.doc).toEqual(grouped);
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });

  it("an old file has no groups and opening it adds none", async () => {
    const e = await startEngine(release);
    const files = createFileEngine(() => e.client);
    for (const name of ["format-1-box.hcube", "format-2-face-sketch.hcube"]) {
      const opened = await files.unpack(fixture(name));
      expect(opened.doc.stepGroups).toBeUndefined();
      const saved = await files.pack(opened.doc);
      expect((await files.unpack(saved)).doc).toEqual(opened.doc);
    }
    await e.client.stop();
    expect(e.schemaErrors).toEqual([]);
  });
});
