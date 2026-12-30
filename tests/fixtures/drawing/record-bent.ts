// Asks the engine for the sections of bent-parts.ts and writes their answers into bent-sections.json.
//
//   node tests/fixtures/drawing/record-bent.ts [path to halfcube-engine.exe]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { bentSection } from "../../../app/src/drawing/bend.ts";
import type { SectionRequest } from "../../../app/src/drawing/section.ts";
import { EngineClient } from "../../../app/src/engine/client.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { bentFile, type StoredArm, type StoredBent } from "./bent-answers.ts";
import { BENT_CASES } from "./bent-parts.ts";

const exe = process.argv[2] ?? join(repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-engine.exe");
const client = new EngineClient({ clientName: "fixture-recorder", createTransport: () => new NativeTransport({ exe }) });
await client.start();
try {
  const sections: StoredBent[] = [];
  for (const [i, { name, document, from, cut, whole }] of BENT_CASES.entries()) {
    await client.request({ type: "model.sync", revision: i + 1, document, purpose: "commit" }).reply;
    const bodies = document.components[0]!.bodies.map((b) => b.id), asked = bentSection(from, cut, whole);
    if (!asked) throw new Error(`The line of "${name}" does not turn off.`);
    const ask = async (request: SectionRequest): Promise<StoredArm> => {
      const { message, payload } = await client.request({ type: "drawing.section", bodies, ...request }).reply;
      const { replyTo: _replyTo, ...rest } = message;
      // Without what differs from run to run.
      return { request, answer: { message: { ...rest, revision: 1, view: { ...rest.view, timeMs: 1 }, timeMs: 1 }, payload: Buffer.from(payload ?? new ArrayBuffer(0)).toString("base64") } };
    };
    sections.push({ name, first: await ask(asked.first), second: await ask(asked.second) });
  }
  writeFileSync(bentFile, `{\n  "sections": [\n${sections.map((s) => `    ${JSON.stringify(s)}`).join(",\n")}\n  ]\n}\n`);
  console.log(`recorded ${sections.length} sections with a bend`);
} finally {
  await client.stop();
}
