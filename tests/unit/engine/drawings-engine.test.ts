// Drawings through the real release engine: its document check and the application's say the same of any damaged drawing, and a project file brings them back with the logo.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";
import { DRAWING_MODELS, drawingAnswers } from "../../fixtures/drawing/drawing-answers.ts";
import { asFile, checker } from "../../fixtures/surfaces/patterns.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

type Node = Record<string, unknown>;

/** Every object and list inside a value, with the keys to change in it. */
function nodesOf(value: unknown, into: Node[] = []): Node[] {
  if (value === null || typeof value !== "object") return into;
  into.push(value as Node);
  for (const inner of Object.values(value)) nodesOf(inner, into);
  return into;
}

describeUnless(skipUnlessNativeRelease, "drawings and the engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  }, 60_000);
  afterAll(async () => {
    await engine.client.stop();
  });

  let revision = 0;
  /** The code the engine refuses the document with, null when it takes it. Sent as it is: the application leaves drawings out of what it sends. */
  const verdict = async (document: HalfCubeDocument): Promise<string | null> => {
    const sent = engine.unchecked(() => engine.client.request({ type: "model.sync", revision: ++revision, document, purpose: "commit" }));
    return sent.reply.then(() => null, (error: { code?: string }) => error.code ?? "no code");
  };

  it("says the same as the application of every case of the shared list", async () => {
    const differing: string[] = [];
    for (const c of DRAWING_CASES) if (((await verdict(drawingDocument(c))) === null) !== (c.expected === null)) differing.push(c.name);
    expect(differing).toEqual([]);
  }, 60_000);

  it("says the same as the application of drawings damaged at random, and stays alive", async () => {
    let seed = 20261227;
    const roll = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    const values: readonly unknown[] = [null, true, false, 0, -1, 1, 0.5, 1e300, -1e300, 2000, 2001, 1e7, "", " ", "z30", "z32", "z33", "z36", "b5", "b1", "i1", "root", "edge", "face", "body", "row", "leader", "distance", "radius", "chamfer", "auxiliary", "p1", "l1", "@origin", "@edge:r1", "coincident", "arc", "custom", "H7", "A", 90, 100, "low", "a\u0000b", "a\u2028b", "x".repeat(201), [], {}, [[]], [""], { x: 1, y: 1 }];
    const differing: string[] = [];
    let refused = 0;
    // By turns the document of the list and those that have everything a sheet can have.
    const everything = ["one of everything views, dimensions and sheets can say of themselves", "one of everything that is filled, bent, counted and changed", "one of everything a sketch on a sheet can say"].map((name) => DRAWING_CASES.find((c) => c.name === name)!);
    for (let i = 0; i < 6000; i++) {
      const doc = i % 4 ? drawingDocument(everything[(i % 4) - 1]!) : drawingBase();
      const node = pick(nodesOf(doc.drawings)), key = pick(Object.keys(node).length > 0 ? Object.keys(node) : ["0"]);
      if (roll() < 0.2 && !Array.isArray(node)) delete node[key];
      else if (roll() < 0.1 && !Array.isArray(node)) node["extra"] = pick(values);
      else node[key] = pick(values);
      const problems = documentProblems(doc), said = await verdict(doc);
      if ((problems.length > 0) !== (said !== null)) differing.push(JSON.stringify({ key, value: node[key], problems, said }));
      if (said !== null) refused++;
    }
    expect(differing).toEqual([]);
    expect(refused).toBeGreaterThan(900);
    expect(refused).toBeLessThan(6000);
  }, 120_000);

  it("says the same as the application of outlines drawn at random", async () => {
    let seed = 20261228;
    const roll = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
    const differing: string[] = [];
    let refused = 0;
    for (let i = 0; i < 1000; i++) {
      // Few places, so that corners lie on lines and on each other; every second outline is moved off the whole numbers.
      const corners = 3 + Math.floor(roll() * 4), step = i % 2 ? 0.1 : 1;
      const outline = Array.from({ length: corners }, () => ({ u: Math.floor(roll() * 8) * step, v: Math.floor(roll() * 8) * step }));
      const doc = drawingBase();
      doc.drawings![0]!.sheets[0]!.views[0]!.brokenOut = [{ outline, depth: 0 }];
      const problems = documentProblems(doc), said = await verdict(doc);
      if ((problems.length > 0) !== (said !== null)) differing.push(JSON.stringify({ outline, problems, said }));
      if (said !== null) refused++;
    }
    expect(differing).toEqual([]);
    expect(refused).toBeGreaterThan(200);
    expect(refused).toBeLessThan(900);
  }, 120_000);

  it("a project file brings the drawings back with their logo, written by the engine and by the application", async () => {
    const logo = await asFile(checker()), doc = drawingBase();
    doc.drawings![0]!.sheets[0]!.title.logo = logo.picture;
    const files = createFileEngine(() => engine.client, (checksum) => (checksum === logo.picture.checksum ? logo.bytes : undefined));
    for (const file of [await files.pack(doc), (await packPlain(doc, "1", () => logo.bytes))!]) {
      const read = await files.unpack(file);
      expect(read.doc).toEqual(doc);
      expect(read.meshes!.map((m) => m.checksum)).toEqual([logo.picture.checksum]);
    }
    // The same with a picture on the sheet; the file lies in the project once when both are the same.
    const other = await asFile(checker(48)), sheet = doc.drawings![0]!.sheets[0]!;
    const on = (id: string, picture: typeof logo.picture) => ({ id, picture, at: { x: 20, y: 20 }, width: 40 });
    sheet.pictures = [on("z800", other.picture), on("z801", logo.picture)];
    const bytesOf = (checksum: string) => [logo, other].find((p) => p.picture.checksum === checksum)?.bytes;
    const both = createFileEngine(() => engine.client, bytesOf);
    for (const file of [await both.pack(doc), (await packPlain(doc, "1", bytesOf))!]) {
      const read = await both.unpack(file);
      expect(read.doc).toEqual(doc);
      expect(read.meshes!.map((m) => m.checksum).sort()).toEqual([logo.picture.checksum, other.picture.checksum].sort());
    }
    await expect(createFileEngine(() => engine.client).pack(doc)).rejects.toMatchObject({ name: "MeshFileMissing" });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("the models of the stored answers have the bodies and the measures the answers speak of", async () => {
    for (const model of DRAWING_MODELS) {
      const { document, answers } = drawingAnswers(model);
      const { message } = await engine.client.request({ type: "model.sync", revision: ++revision, document, purpose: "commit" }).reply;
      const keys = new Map(message.bodies.map((b) => [b.bodyId, b.meshKey]));
      expect(answers.views.message.bodies.map((b) => keys.get(b.body))).toEqual(answers.views.message.bodies.map((b) => b.meshKey));
    }
  });
});
