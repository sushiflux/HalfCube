// Occurrences against the real engine (release build): its document check and the one of the app say the same of hundreds of changed documents, a project file
// keeps them, and changing them computes nothing. The shared list of documents is read by the engine's own test (engine/tests/unit/occurrences_test.cpp).
import { afterEach, beforeEach, expect, it } from "vitest";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { addOccurrence, changeOccurrence, type OccurrenceChange } from "../../../app/src/document/occurrences.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

/** Numbers from 0 to 1, the same on every run. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const done = (change: OccurrenceChange): HalfCubeDocument => {
  if (!change.ok) throw new Error(JSON.stringify(change.refusal));
  return change.doc;
};

describeUnless(skipUnlessNativeRelease, "occurrences against the real engine", () => {
  let engine: TestEngine;
  let revision = 0;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  /** What the engine says of a document sent as it is, without what the app leaves out of it. */
  const verdict = async (document: HalfCubeDocument): Promise<string | null> => {
    try {
      const sent = engine.unchecked(() => engine.client.request({ type: "model.sync", revision: ++revision, document, purpose: "commit" }));
      await sent.reply;
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  it("says the same as the app of six hundred changed documents", async () => {
    const roll = random(20261219);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    const ids = ["root", "h1", "h2", "h3", "h4"];
    const odd = [...ids, "h9", "", "b1", "i1"];
    const numbers = [0, -0, 1, -1, 0.5, Math.SQRT1_2, 1.0000009, 1.0000011, 1e200, 499999, 500001, -500001, 1e-320];
    const changes: ((doc: HalfCubeDocument, o: Record<string, unknown>) => void)[] = [
      (_d, o) => (o.component = pick(ids)),
      (_d, o) => (o.in = pick(ids)),
      (_d, o) => (o[pick(["component", "in", "id"])] = pick(odd)),
      (_d, o) => (o.id = pick(["i1/i2", "i@", "i77", "f1", "i2", "ö", "i.1"])),
      (_d, o) => (o.place = { move: { x: pick(numbers), y: 0, z: pick(numbers) }, turn: { x: 0, y: 0, z: 0, w: 1 } }),
      (_d, o) => (o.place = { move: { x: 0, y: 0, z: 0 }, turn: { x: pick(numbers), y: 0, z: pick(numbers), w: pick(numbers) } }),
      (_d, o) => (o[pick(["hidden", "fixed"])] = pick([true, false])),
      (_d, o) => (o[pick(["joint", "parent", "Place"])] = "x"),
      (_d, o) => delete o[pick(["component", "in", "id", "place", "name"])],
      (d) => (d.format = pick([3, 4, 5])),
      (d) => void d.occurrences!.push({ id: `i${100 + Math.floor(roll() * 50)}`, component: pick(ids), in: pick(ids) }),
      (d) => void d.occurrences!.splice(Math.floor(roll() * d.occurrences!.length), 1),
      (d) => {
        const c = pick(d.components);
        if (roll() < 0.4) delete c.parent;
        else c.parent = pick(ids);
      },
      (d) => (pick(d.timeline).component = pick(ids)),
      (d) => {
        const from = pick(d.components);
        const body = from.bodies.pop();
        if (body) pick(d.components).bodies.push(body);
      },
      (d) => void d.timeline.push({ id: `f${200 + d.timeline.length}`, type: "extrude", name: `E${d.timeline.length}`, component: pick(ids), face: { body: "b1", face: "f1:end" }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation: "join", body: "b1" }),
    ];
    let refused = 0;
    const differing: string[] = [];
    for (let i = 0; i < 600; i++) {
      const doc = occurrenceBase();
      const rounds = 1 + Math.floor(roll() * 3);
      for (let k = 0; k < rounds; k++) pick(changes)(doc, (pick(doc.occurrences!.length > 0 ? doc.occurrences! : [{ id: "i", component: "", in: "" }]) ?? {}) as unknown as Record<string, unknown>);
      const problems = documentProblems(doc);
      const said = await verdict(doc);
      if (problems.length > 0 !== (said !== null)) differing.push(JSON.stringify({ occurrences: doc.occurrences, components: doc.components.map((c) => [c.id, c.parent, c.bodies.map((b) => b.id)]), steps: doc.timeline.map((f) => [f.id, f.component]), problems, said }));
      if (said !== null) refused++;
    }
    expect(differing).toEqual([]);
    expect(refused).toBeGreaterThan(200);
    expect(refused).toBeLessThan(500);
  }, 120_000);

  it("finds the same steps that work in two spaces, for every kind of step", async () => {
    const differing: string[] = [];
    let compared = 0;
    for (const [kind, sample] of Object.entries(KIND_SAMPLES)) {
      const doc = withCurrentFormat(sample());
      const [root] = doc.components;
      for (const step of doc.timeline) {
        const made = (id: string) => root!.bodies.some((b) => b.id === id && b.createdBy === step.id);
        const split: HalfCubeDocument = {
          ...doc,
          format: 5,
          components: [{ ...root!, bodies: root!.bodies.filter((b) => !made(b.id)) }, { id: "h90", name: "Teil", bodies: root!.bodies.filter((b) => made(b.id)) }],
          timeline: doc.timeline.map((f) => (f === step ? { ...f, component: "h90" } : f)),
          occurrences: [{ id: "i91", component: "h90", in: "root" }],
        };
        const problems = documentProblems(split);
        const said = await verdict(split);
        compared++;
        if (problems.length === 0 ? said !== null : !problems.includes(said ?? "")) differing.push(`${kind} ${step.id}: ${said ?? "fine"} / ${problems.join(" ")}`);
      }
    }
    expect(differing).toEqual([]);
    expect(compared).toBeGreaterThan(80);
  });

  it("a project file keeps them, with format 5 in the manifest and in the history, from the engine and without it", async () => {
    const doc = occurrenceBase();
    const files = createFileEngine(() => engine.client);
    for (const bytes of [await files.pack(doc), (await packPlain(doc, "v2026.1.1"))!]) {
      const payload = new Uint8Array(Math.ceil(bytes.byteLength / 16) * 16);
      payload.set(bytes);
      const { message } = await engine.client.request({ type: "document.unpack", file: { offset: 0, byteLength: bytes.byteLength } }, { payload: payload.buffer }).reply;
      expect(message.formatVersion).toBe(5);
      expect((await files.unpack(bytes)).doc).toEqual(doc);
    }
    const without = withCurrentFormat({ ...doc, occurrences: [] });
    const plain = await files.pack(without);
    expect((await createFileEngine(() => engine.client).unpack(plain)).doc).toEqual(without);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("placing, moving and undoing compute nothing: no command goes to the engine", async () => {
    const start = withCurrentFormat({ ...occurrenceBase(), occurrences: [] });
    const asked: string[] = [];
    const link = realLink(engine);
    const request = engine.client.request.bind(engine.client);
    engine.client.request = ((command: { type: string }, options: never) => {
      asked.push(command.type);
      return request(command as never, options);
    });
    const m = new HalfCubeModelImpl(link, start, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    m.document.load(start);
    await m.sync.refresh();
    expect(m.getModelView().bodies).toHaveLength(4);
    const keys = () => m.getModelView().bodies.map((b) => b.meshKey);
    const before = keys();
    asked.length = 0;
    const commit = (change: OccurrenceChange) => m.document.commit(done(change));
    commit(addOccurrence(m.document.getSnapshot(), { component: "h1", in: "root", placement: { move: [50, 0, 0], turn: [0, 0, 0, 1] } }, () => m.document.newId("i")));
    const [, placed] = m.document.getSnapshot().occurrences!;
    commit(changeOccurrence(m.document.getSnapshot(), placed!.id, { placement: { move: [80, 0, 0], turn: [0, 0, 1, 0] }, name: "Hinten" }));
    m.document.undo();
    m.document.undo();
    m.document.redo();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(asked.filter((type) => type.startsWith("model."))).toEqual([]);
    expect(keys()).toEqual(before);
  });
});
