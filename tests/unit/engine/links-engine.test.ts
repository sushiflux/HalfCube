// Linked parts against the real engine (release build): its document check and the one of the app say the same of hundreds of changed documents, a project file keeps every
// link with format 9, a linked part is built like any other, and a document without links is packed to the same bytes as ever.
// The shared list of documents is read by the engine's own test (engine/tests/unit/links_test.cpp).
import { afterEach, beforeEach, expect, it } from "vitest";
import { linksOf, withLinks } from "../../../app/src/document/links.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { LINK_CASES, linkBase, linkDocument } from "../../fixtures/engine/link-cases.ts";
import { hostDocument, linkedDocument } from "../../fixtures/links/linked-document.ts";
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

describeUnless(skipUnlessNativeRelease, "linked parts against the real engine", () => {
  let engine: TestEngine;
  let revision = 0;
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  /** What the engine says of a document sent as it is. */
  const verdict = async (document: HalfCubeDocument): Promise<string | null> => {
    try {
      const sent = engine.unchecked(() => engine.client.request({ type: "model.sync", revision: ++revision, document, purpose: "commit" }));
      await sent.reply;
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  it("says of every document of the shared list what the app says", async () => {
    const other: string[] = [];
    for (const c of LINK_CASES) {
      const said = await verdict(linkDocument(c));
      if (c.expected === null ? said !== null : !said?.includes(c.expected)) other.push(`${c.name}: ${said}`);
    }
    expect(other).toEqual([]);
  }, 120_000);

  it("says the same as the app of four hundred changed documents", async () => {
    const roll = random(20261223);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    const ids = ["h1", "hbz2", "hbz3", "hbz4", "hbzez2", "h4", "h5", "root", "h99", "h01", "", "hz1", "b5"];
    const texts = ["", " ", "a", "../x", "..", "../..", "../../..", "a/../b", "con", "NUL.hcube", "a.", "a ", "a\\b", "C:", "\u202ea", "a\u0000", "ä".repeat(255), "ä".repeat(256), "\u{1F600}".repeat(200), "x/y/z", "~$a"];
    type Loose = Record<string, unknown>;
    const any = (list: readonly unknown[] | undefined): Loose => (list && list.length > 0 ? pick(list) : {}) as Loose;
    const changes: ((doc: HalfCubeDocument) => void)[] = [
      (d) => (any(d.links).component = pick(ids)),
      (d) => (any(d.links).file = pick(texts)),
      (d) => (any(d.links).folder = pick(texts)),
      (d) => (any(d.links).document = pick(texts)),
      (d) => (any(d.links).digest = pick(["", "a".repeat(64), "A".repeat(64), "a".repeat(63), "g".repeat(64)])),
      (d) => (any(d.links).counter = pick([0, 1, 1.5, -1, 9007199254740991, 9007199254740992])),
      (d) => delete any(d.links)[pick(["component", "document", "digest", "file", "counter"])],
      (d) => (any(d.links)["more"] = 1),
      (d) => void d.links!.push({ ...pick(d.links!) }),
      (d) => void d.links!.splice(0, 1),
      (d) => (any(d.occurrences).in = pick(ids)),
      (d) => (any(d.occurrences).component = pick(ids)),
      (d) => (any(d.occurrences).id = pick(["i1", "i50", "ibz50", "ibzez50"])),
      (d) => (any(d.components).parent = pick(ids)),
      (d) => (any(d.timeline).component = pick(ids)),
      (d) => (any(d.timeline).id = pick(["f50", "fbz50", "fbzez50"])),
      (d) => (any(d.joints).in = pick(ids)),
      (d) => (any(d.joints).id = pick(["j50", "jbz50", "jbzez50"])),
      (d) => (d.format = pick([6, 8, 9])),
      (d) => {
        d.materials = [{ id: pick(["x1", "xbz1", "xbzez1"]), name: "M", density: 1, source: "custom" }];
        any(d.components.flatMap((c) => c.bodies)).material = d.materials[0]!.id;
      },
      () => undefined,
    ];
    let refused = 0;
    const differing: string[] = [];
    for (let i = 0; i < 400; i++) {
      const doc = linkBase();
      pick(changes)(doc);
      if (roll() < 0.3 && doc.links!.length > 0) pick(changes)(doc);
      const problems = documentProblems(doc);
      const said = await verdict(doc);
      if (problems.length > 0 !== (said !== null)) differing.push(JSON.stringify({ links: doc.links, format: doc.format, problems, said }));
      if (said !== null) refused++;
    }
    expect(differing).toEqual([]);
    expect(refused).toBeGreaterThan(120);
    expect(refused).toBeLessThan(380);
    expect(engine.schemaErrors).toEqual([]);
  }, 120_000);

  it("a linked part is built like any part, and the project keeps it with format 9", async () => {
    const files = createFileEngine(() => engine.client);
    const { doc, id } = linkedDocument();
    const built = await engine.client.request({ type: "model.sync", revision: ++revision, document: doc, purpose: "commit" }).reply;
    expect(built.message.outcome).toBe("ok");
    expect(built.message.bodies.map((b) => b.bodyId).sort()).toEqual(["b2", "b4", "b8", id("b1"), id("b2"), id("b3")].sort());
    const opened = await files.unpack(await files.pack(doc));
    expect(opened.doc.format).toBe(9);
    expect(linksOf(opened.doc)).toEqual(linksOf(doc));
    expect(opened.doc).toEqual(doc);
    const again = await files.unpack(await files.pack(linkBase()));
    expect(again.doc).toEqual(linkBase());
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a recovery copy written without the engine opens with every link", async () => {
    const { doc } = linkedDocument();
    const copy = await packPlain(doc, "v0.0.0");
    expect((await createFileEngine(() => engine.client).unpack(copy!)).doc).toEqual(doc);
  });

  it("a document that never had links, or has none any more, is packed to the same bytes", async () => {
    const files = createFileEngine(() => engine.client);
    const doc = withLinks(linkBase(), []);
    expect(doc.format).toBe(6);
    const before = await files.pack(doc);
    const after = await files.pack(withLinks(withLinks(doc, linksOf(linkBase())), []));
    expect(Buffer.from(after).equals(Buffer.from(before))).toBe(true);
    expect(Buffer.from(before).includes("links")).toBe(false);
    expect((await files.unpack(await files.pack(hostDocument()))).doc.format).toBe(5);
  });
});
