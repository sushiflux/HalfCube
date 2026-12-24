// What one model.sync costs without the program around the engine: the engine is started as the program starts it, gets the assembly once, then the same
// state again (everything from its cache), then several times with one dimension changed.
//
//   node tests/perf/engine-timing.ts [a|b|c] [engine.exe]
//
// With the engine of build-marked-engine.ps1 as second argument, the times of the stations inside the engine are added (lines "hcperf ..." of its stderr).
import { dirname, join } from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { EngineClient } from "../../app/src/engine/client.ts";
import type { ModelResult } from "../../app/src/engine/generated/protocol.ts";
import type { HalfCubeDocument } from "../../app/src/document/types.ts";
import { forEngine } from "../../app/src/model/engine-input.ts";
import { NativeTransport } from "../../desktop/src/native-transport.ts";
import { repoRoot } from "../e2e/support/paths.ts";
import { assembly, withLongerExtrusion, type CaseName } from "./scenes.ts";
import { table } from "./stats.ts";

const kind = (process.argv[2] ?? "a") as CaseName;
const exe = process.argv[3] ?? join(repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-engine.exe");
/** Names and values of every body in every answer, as without model.sync.omitHeldBodies. */
const fullBodies = process.env.HALFCUBE_LOAD_FULL_BODIES === "1";
const repeats = Number(process.env.HALFCUBE_LOAD_REPEAT ?? 3);
const launcher = join(dirname(exe), "halfcube-engine-sandbox.exe");

let marks: Record<string, number> = {};
let pending = "";
const readMarks = (chunk: Buffer): void => {
  const lines = (pending + chunk.toString("utf8")).split("\n");
  pending = lines.pop()!;
  for (const line of lines) {
    const m = /^hcperf (\S+) ([\d.]+)/.exec(line.trim());
    if (m) marks[m[1]!] = (marks[m[1]!] ?? 0) + Number(m[2]);
  }
};

const client = new EngineClient({
  clientName: "load-test",
  maxHeaderBytes: 64 * 1024 * 1024,
  createTransport: () => {
    const transport = new NativeTransport({ exe, ...(existsSync(launcher) ? { launcher: { exe: launcher, args: [] } } : {}) });
    const start = transport.start.bind(transport);
    transport.start = async () => {
      await start();
      (transport as unknown as { child: { stderr: NodeJS.ReadableStream } }).child.stderr.on("data", readMarks);
    };
    return transport;
  },
});
await client.start();

const results: Record<string, Record<string, number[]>> = {};
let revision = 1;
let held: { meshKey: string; revision: number }[] = [];
async function sync(label: string, document: HalfCubeDocument): Promise<ModelResult> {
  marks = {};
  const t0 = performance.now();
  const command = forEngine({ type: "model.sync" as const, revision: revision++, document, purpose: "commit" as const, ...(held.length > 0 ? { heldMeshes: held, ...(fullBodies ? {} : { omitHeldBodies: true }) } : {}) });
  const t1 = performance.now();
  const header = JSON.stringify(command);
  const t2 = performance.now();
  const reply = await client.request(command, { timeoutMs: 600_000 }).reply;
  const t3 = performance.now();
  // The marks of stderr and the answer on stdout are two pipes; give the last lines a moment.
  await new Promise((done) => setTimeout(done, 100));
  const m = reply.message;
  held = m.bodies.map((b) => ({ meshKey: b.meshKey, revision: m.revision }));
  const built = m.steps.filter((s) => !s.cached && s.state !== "suppressed");
  const row: Record<string, number> = {
    "request: forEngine (ms)": t1 - t0,
    "request: JSON.stringify (ms)": t2 - t1,
    "request size (MB)": header.length / 1e6,
    "round trip (ms)": t3 - t2,
    "engine timings.totalMs": m.timings.totalMs,
    "  of it rebuild": m.timings.rebuildMs,
    "  of it built steps": built.reduce((sum, s) => sum + s.ms, 0),
    "  of it tessellate": m.timings.meshMs,
    "  of it encode": m.timings.encodeMs,
    "round trip outside timings.totalMs": t3 - t2 - m.timings.totalMs,
    "steps built": built.length,
    "answer text (MB)": JSON.stringify(m).length / 1e6,
    "answer payload (MB)": (reply.payload?.byteLength ?? 0) / 1e6,
    ...Object.fromEntries(Object.entries(marks).map(([name, value]) => [`mark ${name}${/Bytes$/.test(name) ? " (MB)" : ""}`, /Bytes$/.test(name) ? value / 1e6 : value])),
  };
  const into = (results[label] ??= {});
  for (const [name, value] of Object.entries(row)) (into[name] ??= []).push(value);
  if (m.outcome === "error") {
    const bad = m.steps.filter((s) => s.state === "error").slice(0, 5);
    throw new Error(`The assembly does not build: ${JSON.stringify(bad)}`);
  }
  return m;
}

const made = assembly(kind);
const first = await sync("first rebuild", made.document);
console.log(`case ${kind}: ${made.document.timeline.length} steps, ${first.bodies.length} bodies in the engine, outcome ${first.outcome}, engine ${exe}`);
// Where the first rebuild goes: the sum per type of step and the slowest single steps.
const typeOf = new Map(made.document.timeline.map((f) => [f.id, f.type]));
const byType = new Map<string, { steps: number; ms: number }>();
for (const s of first.steps) {
  const type = typeOf.get(s.featureId) ?? "?";
  const sum = byType.get(type) ?? { steps: 0, ms: 0 };
  byType.set(type, { steps: sum.steps + 1, ms: sum.ms + s.ms });
}
console.log("\nfirst rebuild by type of step (ms):");
for (const [type, sum] of [...byType].sort((a, b) => b[1].ms - a[1].ms)) console.log(`  ${type.padEnd(20)} ${String(sum.steps).padStart(5)} steps ${sum.ms.toFixed(0).padStart(7)}`);
const slowest = [...first.steps].sort((a, b) => b.ms - a.ms);
console.log(`slowest: ${slowest.slice(0, 10).map((s) => `${s.featureId} ${typeOf.get(s.featureId)} ${s.ms.toFixed(0)}`).join(", ")}`);
console.log(`the 20 slowest together: ${slowest.slice(0, 20).reduce((a, s) => a + s.ms, 0).toFixed(0)} ms`);
for (let i = 0; i < repeats; i++) await sync("unchanged state (all from cache)", made.document);
for (let i = 1; i <= repeats; i++) await sync("one dimension changed", withLongerExtrusion(made.document, made.changeStep, i));

for (const [label, rows] of Object.entries(results)) console.log(`\n== ${label} ==\n${table(rows)}`);
const out = join(repoRoot, "_build", "perf", "assemblies");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `engine-${kind}${process.argv[3] ? "-marked" : ""}${fullBodies ? "-full-bodies" : ""}.json`), JSON.stringify(results, null, 1));
client.kill("done");
process.exit(0);
