// Asks the engine for everything in side-table.json again and writes its answers into the file; the document and the requests stay as they are.
//
//   node tests/fixtures/drawing/record-side-table.ts [path to halfcube-engine.exe]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EngineClient } from "../../../app/src/engine/client.ts";
import { repoRoot } from "../../../config/build-info.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import type { SideTable } from "./side-table.ts";

const exe = process.argv[2] ?? join(repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-engine.exe");
const path = join(repoRoot, "tests", "fixtures", "drawing", "side-table.json");
const { about, document, bodies, requests } = JSON.parse(readFileSync(path, "utf8")) as SideTable & { readonly about: string };

const client = new EngineClient({ clientName: "fixture-recorder", createTransport: () => new NativeTransport({ exe }) });
await client.start();
try {
  await client.request({ type: "model.sync", revision: 1, document, purpose: "commit" }).reply;
  /** The answer without what differs from run to run. */
  const ask = async (command: object): Promise<{ message: object; payload: ArrayBuffer }> => {
    const { message, payload } = await client.request(command as Parameters<typeof client.request>[0]).reply;
    return { message: JSON.parse(JSON.stringify(message, (key, value: unknown) => (key === "replyTo" ? undefined : key === "timeMs" ? 1 : value))) as object, payload: payload ?? new ArrayBuffer(0) };
  };
  const all = async (commands: readonly object[]): Promise<object[]> => {
    const answers: object[] = [];
    for (const command of commands) answers.push((await ask(command)).message);
    return answers;
  };
  const views = await ask(requests.views);
  const answers = {
    views: { message: views.message, payload: Buffer.from(views.payload).toString("base64") },
    anchors: (await ask(requests.anchors)).message,
    parts: (await ask(requests.parts)).message,
    spots: await all(requests.spots),
    facts: await all(requests.facts),
    thickness: await all(requests.thickness),
  };
  /** A line for each entry of a list, so that a difference can be read. */
  const lines = (list: readonly object[]): string => `[\n${list.map((entry) => `      ${JSON.stringify(entry)}`).join(",\n")}\n    ]`;
  const listed = (message: object): string => {
    const { anchors, ...rest } = message as { anchors: readonly object[] };
    return `${JSON.stringify(rest).slice(0, -1)},"anchors":${lines(anchors)}}`;
  };
  const part = (values: Record<string, unknown>): string =>
    Object.entries(values).map(([key, value]) => `    "${key}": ${key === "anchors" ? listed(value as object) : Array.isArray(value) ? lines(value as object[]) : JSON.stringify(value)}`).join(",\n");
  writeFileSync(path, `{\n  "about": ${JSON.stringify(about)},\n  "document": ${JSON.stringify(document)},\n  "bodies": ${JSON.stringify(bodies)},\n  "requests": {\n${part(requests)}\n  },\n  "answers": {\n${part(answers)}\n  }\n}\n`);
  console.log("recorded the side table");
} finally {
  await client.stop();
}
