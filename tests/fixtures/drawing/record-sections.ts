// Asks the engine for the sections of section-answers.ts again and writes their answers into the files; the requests stay as they are.
//
//   node tests/fixtures/drawing/record-sections.ts [path to halfcube-engine.exe]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EngineClient } from "../../../app/src/engine/client.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { DrawingSectionResult } from "../../../app/src/engine/generated/protocol.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { SECTION_MODELS, sectionFile, type SectionFile, type StoredSection } from "./section-answers.ts";

const exe = process.argv[2] ?? join(repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-engine.exe");

/** The answer as it is stored, without what differs from run to run. */
const timeless = ({ replyTo: _replyTo, ...message }: DrawingSectionResult): StoredSection["answer"]["message"] => ({ ...message, revision: 1, view: { ...message.view, timeMs: 1 }, timeMs: 1 });

const client = new EngineClient({ clientName: "fixture-recorder", createTransport: () => new NativeTransport({ exe }) });
await client.start();
try {
  for (const [i, model] of SECTION_MODELS.entries()) {
    const file = JSON.parse(readFileSync(sectionFile(model), "utf8")) as SectionFile;
    const { document } = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", `${model}.json`), "utf8")) as { document: HalfCubeDocument };
    await client.request({ type: "model.sync", revision: i + 1, document, purpose: "commit" }).reply;
    const sections: StoredSection[] = [];
    for (const s of file.sections) {
      const { message, payload } = await client.request(s.request).reply;
      sections.push({ ...s, answer: { message: timeless(message), payload: Buffer.from(payload ?? new ArrayBuffer(0)).toString("base64") } });
    }
    writeFileSync(sectionFile(model), `{\n  "about": ${JSON.stringify(file.about)},\n  "sections": [\n${sections.map((s) => `    ${JSON.stringify(s)}`).join(",\n")}\n  ]\n}\n`);
    console.log(`recorded ${sections.length} sections of ${model}`);
  }
} finally {
  await client.stop();
}
