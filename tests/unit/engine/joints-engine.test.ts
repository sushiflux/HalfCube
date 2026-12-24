// Joints against the real engine (release build): its document check and the one of the app say the same of hundreds of changed documents, a project file keeps
// the joints with format 6, and the loops of a cabinet door on two hinges and a drawer on two slides are solved by the engine as the hinge axis and the slide say.
// The shared list of documents is read by the engine's own test (engine/tests/unit/joints_test.cpp).
import { afterEach, beforeEach, expect, it } from "vitest";
import { applyJoints } from "../../../app/src/assembly/apply-joints.ts";
import { viewJointFrames } from "../../../app/src/assembly/joint-frames.ts";
import { jointsOf } from "../../../app/src/document/joints.ts";
import { placementOf } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { jointBase } from "../../fixtures/engine/joint-cases.ts";
import { addJoint, changeJoint, type JointSolver } from "../../../app/src/model/joint-edit.ts";
import { aboutZ, cabinet, cabinetView, HINGE_1, HINGE_2, SLIDE_L, SLIDE_R } from "../assembly/joint-scene.ts";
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

describeUnless(skipUnlessNativeRelease, "joints against the real engine", () => {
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

  it("says the same as the app of four hundred changed documents", async () => {
    const roll = random(20261221);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    const occurrences = ["i1", "i2", "i3", "i4", "i9", ""];
    const components = ["root", "h1", "h2", "h3", "h4", "h9"];
    const numbers = [0, -0, 1, -1, 30, 1e200, 499999, 500001, -500001, Math.SQRT1_2, 1.0000011];
    const changes: ((doc: HalfCubeDocument, j: Record<string, unknown>) => void)[] = [
      (_d, j) => (j.in = pick(components)),
      (_d, j) => (j.kind = pick(["rigid", "revolute", "slider", "cylindrical", "pinSlot", "planar", "ball", "hinge"])),
      (_d, j) => (j.values = Array.from({ length: Math.floor(roll() * 4) }, () => pick(numbers))),
      (_d, j) => (j.offset = pick(numbers)),
      (_d, j) => (j.angle = pick(numbers)),
      (_d, j) => (j.asBuilt = { move: { x: pick(numbers), y: 0, z: 0 }, turn: { x: 0, y: 0, z: pick(numbers), w: pick(numbers) } }),
      (_d, j) => (j.flip = pick([true, false])),
      (_d, j) => (j.moves = pick(["a", "b", "c"])),
      (_d, j) => (j.id = pick(["j10", "j77", "i1", "", "j@"])),
      (_d, j) => {
        const side = j[pick(["a", "b"])] as { path: string[] };
        side.path = Array.from({ length: Math.floor(roll() * 4) }, () => pick(occurrences));
      },
      (_d, j) => ((j[pick(["a", "b"])] as Record<string, unknown>).x = pick([{ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: pick(numbers), y: 0, z: 0 }])),
      (_d, j) => delete j[pick(["id", "name", "in", "kind", "a", "b", "moves", "values"])],
      (_d, j) => (j[pick(["limits", "suppressed", "joint"])] = 1),
      (d) => (d.format = pick([4, 5, 6])),
      (d) => void d.joints!.splice(Math.floor(roll() * d.joints!.length), 1),
      (d) => void d.occurrences!.splice(Math.floor(roll() * d.occurrences!.length), 1),
    ];
    let refused = 0;
    const differing: string[] = [];
    for (let i = 0; i < 400; i++) {
      const doc = jointBase();
      const rounds = 1 + Math.floor(roll() * 3);
      for (let k = 0; k < rounds; k++) pick(changes)(doc, (pick<object>(doc.joints!.length > 0 ? doc.joints! : [{}]) ?? {}) as unknown as Record<string, unknown>);
      const problems = documentProblems(doc);
      const said = await verdict(doc);
      if (problems.length > 0 !== (said !== null)) differing.push(JSON.stringify({ joints: doc.joints, occurrences: doc.occurrences, format: doc.format, problems, said }));
      if (said !== null) refused++;
    }
    expect(differing).toEqual([]);
    expect(refused).toBeGreaterThan(150);
    expect(refused).toBeLessThan(380);
    expect(engine.schemaErrors).toEqual([]);
  }, 120_000);

  it("a project file keeps every joint, with format 6", async () => {
    const files = createFileEngine(() => engine.client);
    const doc = jointBase();
    const opened = await files.unpack(await files.pack(doc));
    expect(opened.doc.format).toBe(6);
    expect(jointsOf(opened.doc)).toEqual(jointsOf(doc));
    expect(engine.schemaErrors).toEqual([]);
  });

  it("solves the two loops of the cabinet: the door turns about the hinge axis, the drawer slides out, a changed hinge takes the other one along", async () => {
    const link = realLink(engine);
    const solver: JointSolver = { view: cabinetView(), link };
    const store = new DocumentStore(cabinet([]));
    const made = async (joint: Joint, values: boolean) => {
      const { id: _id, values: asked, asBuilt: _asBuilt, ...rest } = joint;
      const done = await addJoint(store, { ...rest, ...(values ? { values: asked } : {}) }, solver);
      if (!done.ok) throw new Error(JSON.stringify(done.refusal));
      return done;
    };
    // The first hinge and the first slide are a tree; the second ones close a loop and take the values the loop gives them.
    await made(HINGE_1, true);
    await made(SLIDE_L, true);
    const second = await made(HINGE_2, false);
    await made(SLIDE_R, false);
    expect(second.state?.state).toBe("applied");
    const doc = store.getSnapshot();
    expect(documentProblems(doc)).toEqual([]);
    const at = (id: string) => placementOf(store.getSnapshot().occurrences!.find((o) => o.id === id)!);
    const sameTurn = (turn: readonly number[], degrees: number) => turn.forEach((v, i) => expect(Math.abs(v)).toBeCloseTo(Math.abs(aboutZ(degrees)[i]!), 6));
    sameTurn(at("i1").turn, 30);
    at("i1").move.forEach((v) => expect(v).toBeCloseTo(0, 6));
    at("i5").move.forEach((v, i) => expect(v).toBeCloseTo([50, 0, 0][i]!, 6));
    const [h1, , h2, s2] = jointsOf(doc);
    expect(h2!.values[0]).toBeCloseTo(30, 6);
    expect(s2!.values[0]).toBeCloseTo(50, 6);

    // A new value of the first hinge is driven through the loop: the door turns on, the second hinge follows.
    const changed = await changeJoint(store, h1!.id, { values: [75] }, solver);
    expect(changed).toMatchObject({ ok: true, changed: true });
    sameTurn(at("i1").turn, 75);
    expect(jointsOf(store.getSnapshot()).find((j) => j.id === h2!.id)!.values[0]).toBeCloseTo(75, 6);

    // Without a driven value a loop closes from where the parts lie: a document whose stored loop values do not fit the places keeps the places.
    const stale = cabinet();
    const answer = await applyJoints(stale, viewJointFrames({ doc: stale, view: cabinetView() }, jointsOf(stale)), link);
    expect(answer.placements.has("i1")).toBe(false);
    expect(answer.joints.get("j31")).toMatchObject({ state: "applied" });
    expect(["solved", "redundant"]).toContain(answer.spaces.get("root")?.status);
    expect(engine.schemaErrors).toEqual([]);
  });
});
