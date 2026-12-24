// A part from a file against the real engine: linked, joined four times, and given a newer state of its file. The joints hold, the report names everything the document
// loses before anything is changed, and cancelling leaves no trace. Skipped, with the reason in the name, without an engine build.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { withAnimations } from "../../../app/src/document/animations.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { linkOf, partMark } from "../../../app/src/document/links.ts";
import { jointsOf } from "../../../app/src/document/joints.ts";
import type { Feature, GeomRef, HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { createFileEngine } from "../../../app/src/files/file-engine.ts";
import { projectToInsert } from "../../../app/src/files/insert-project.ts";
import { linkProject, takeOver } from "../../../app/src/files/link-project-run.ts";
import type { SourceFile, TakeOverReport, TakeOverStep } from "../../../app/src/files/link-types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { solveJoints } from "../../../app/src/model/joint-edit.ts";
import { hostDocument, partFile, partFileWithOriginJoint } from "../../fixtures/links/linked-document.ts";
import { newer, sourceOf, withoutStep, withStep } from "../../fixtures/links/source.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const SLOW = 120_000;
type Ready = Extract<TakeOverStep, { kind: "ready" }>;

describeUnless(skipUnlessNativeRelease, "a part from a file against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  let part = "";
  let places: string[] = [];
  let count = 0;
  const file = partFile();
  const id = (inFile: string): string => `${inFile[0]}${partMark(part)!}${inFile.slice(1)}`;
  const doc = (): HalfCubeDocument => m.document.getSnapshot();
  const top = (body: string, step: string, side = "end"): GeomRef => ({ kind: "bodyFace", face: { body, face: `${step}:${side}` } });
  const target = () => ({ document: m.document, meshes: m.meshes, sync: m.sync });

  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Tisch", documentId: "doc-link" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
  }, SLOW);
  afterAll(async () => {
    await engine.client.stop();
  });

  /** A plate with the leg at four places, each held at a corner of the plate. */
  beforeEach(async () => {
    m.document.load({ ...hostDocument(), documentId: `doc-link-${count++}` });
    const outcome = await linkProject(target(), sourceOf(file), { name: "Bein", parent: "root" });
    if (outcome.kind !== "done") throw new Error(JSON.stringify(outcome) + (outcome.kind === "failed" ? String(outcome.error) : ""));
    part = outcome.component;
    places = [outcome.occurrence, ...[1, 2, 3].map(() => m.document.newId("i"))];
    await m.sync.refresh();
    const plate = m.getModelView().bodies.find((b) => b.id === "b2")!;
    const corners = plate.vertices!.filter((v) => v.point.z > 1).map((v) => v.name);
    if (corners.length !== 4) throw new Error(`The plate has ${corners.length} corners on top.`);
    m.document.commit((d) =>
      withCurrentFormat({
        ...d,
        occurrences: [...d.occurrences!, ...places.slice(1).map((o) => ({ id: o, component: part, in: "root" }))],
        joints: [
          ...jointsOf(d),
          ...places.map((o, i): Joint => ({ id: m.document.newId("j"), name: `Ecke ${i + 1}`, in: "root", kind: "rigid", a: { path: ["i3"], ref: { kind: "bodyVertex", vertex: { body: "b2", vertex: corners[i]! } } }, b: { path: [o], ref: top(id("b1"), id("f2")) }, moves: "b", values: [] })),
        ],
      }),
    );
    await m.sync.refresh();
  }, SLOW);

  async function ready(source: SourceFile): Promise<Ready> {
    const step = await takeOver(target(), part, source);
    if (step.kind !== "ready") throw new Error(JSON.stringify(step) + (step.kind === "failed" ? String(step.error) : ""));
    expect(engine.schemaErrors).toEqual([]);
    return step;
  }
  const nothing: Pick<TakeOverReport, "losses"> = { losses: [] };
  const corners = () => jointsOf(doc()).filter((j) => j.name.startsWith("Ecke"));
  async function held(): Promise<string[]> {
    const { answer } = await solveJoints(doc(), { view: m.getModelView(), link: realLink(engine) });
    return corners().map((j) => answer.joints.get(j.id)!.state);
  }

  it("a joint of the file on its origin puts the inner part where it is in the file, wherever the part stands", async () => {
    const own = partFileWithOriginJoint();
    const solved = async () => (await solveJoints(doc(), { view: m.getModelView(), link: realLink(engine) })).answer;
    m.document.load({ ...own, documentId: `doc-origin-${count++}` });
    await m.sync.refresh();
    const alone = await solved();
    expect(alone.joints.get("j21")!.state).toBe("applied");
    expect(alone.joints.get("j22")!.state).toBe("lostReference");

    m.document.load({ ...hostDocument(), documentId: `doc-origin-${count++}` });
    const outcome = await linkProject(target(), sourceOf(own), { name: "Bein", parent: "root" });
    if (outcome.kind !== "done") throw new Error(JSON.stringify(outcome));
    part = outcome.component;
    m.document.commit((d) => ({ ...d, occurrences: d.occurrences!.map((o) => (o.id === outcome.occurrence ? { ...o, place: { move: { x: 300, y: -40, z: 7 }, turn: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } } } : o)) }));
    await m.sync.refresh();
    const inPart = await solved();
    expect(inPart.joints.get(id("j21"))!.state).toBe("applied");
    expect(inPart.joints.get(id("j22"))!.state).toBe("lostReference");
    expect(inPart.placements.get(id("i5"))).toEqual(alone.placements.get("i5"));
    expect(alone.placements.get("i5")).toBeDefined();
  }, SLOW);

  it("holds all four joints when the leg is changed in its file, in one undo step", async () => {
    expect(await held()).toEqual(["applied", "applied", "applied", "applied"]);
    const before = doc();
    const volume = () => m.getModelView().bodies.find((b) => b.id === id("b1"))!.volume;
    const was = volume();
    const step = await ready(
      sourceOf(newer(file, (d) => projectToInsert({ ...withStep(d, "f13", { height: { value: 9, unit: "mm" } }), parameters: d.parameters.map((p) => (p.id === "q7" ? { ...p, value: { ...p.value, value: 80 }, expression: "80 mm" } : p)) }))),
    );
    expect(step.report).toEqual({
      state: "newer",
      file: "Bein.hcube",
      bodies: { changed: { count: 2, names: [expect.any(String), "Klotz"] }, added: { count: 0, names: [] }, removed: { count: 0, names: [] } },
      innerParts: 0,
      losses: [],
      failing: { count: 0, names: [] },
    });
    // The view shows the new state, the document is still the old one.
    expect(volume()).toBeGreaterThan(was);
    expect(doc()).toBe(before);
    expect(step.accept()).toEqual({ kind: "done", component: part });
    await m.sync.refresh();
    expect(m.getModelView().purpose).toBe("commit");
    expect(await held()).toEqual(["applied", "applied", "applied", "applied"]);
    const after = doc();
    m.document.undo();
    expect(doc()).toBe(before);
    await m.sync.refresh();
    expect(volume()).toBe(was);
    m.document.redo();
    expect(doc()).toBe(after);
    await m.sync.refresh();
    expect(volume()).toBeGreaterThan(was);
  }, SLOW);

  it("cancelling clears the preview and changes nothing, and nothing happens after that", async () => {
    const before = doc();
    const shown = m.getModelView().bodies.map((b) => b.meshKey);
    const step = await ready(sourceOf(newer(file, (d) => withoutStep({ ...d, joints: [] }, "f13"))));
    expect(m.getModelView().bodies.map((b) => b.meshKey)).not.toEqual(shown);
    step.cancel();
    await m.sync.refresh();
    expect(m.getModelView().bodies.map((b) => b.meshKey)).toEqual(shown);
    expect(step.accept()).toEqual({ kind: "changed" });
    expect(doc()).toBe(before);
    expect(m.document.canRedo).toBe(false);
  }, SLOW);

  it("does not commit a list that is no longer true", async () => {
    const step = await ready(sourceOf(newer(file, (d) => withStep(d, "f13", { name: "Anders" }))));
    m.document.commit((d) => ({ ...d, components: d.components.map((c) => (c.id === "h6" ? { ...c, name: "Umbenannt" } : c)) }));
    const now = doc();
    expect(step.accept()).toEqual({ kind: "changed" });
    step.cancel();
    expect(doc()).toBe(now);
    await m.sync.refresh();
    expect(m.getModelView().purpose).toBe("commit");
  }, SLOW);

  /** Things of the document that name what the next states of the file do not have. */
  function outside(): void {
    const [first] = corners() as [Joint];
    const at = (jointId: string, name: string, ref: GeomRef, path: string[], more: Partial<Joint> = {}): Joint => ({ ...first, id: jointId, name, b: { path, ref }, ...more });
    m.document.commit((d) =>
      withAnimations(
        withCurrentFormat({
          ...d,
          joints: [
            ...d.joints!,
            at("j9001", "Seite", { kind: "bodyFace", face: { body: id("b1"), face: `${id("f2")}:side:${id("l1")}` } }, [places[1]!]),
            at("j9002", "Klotz", top(id("b3"), id("f13"), "top"), [places[2]!]),
            at("j9003", "Innen", top(id("b2"), id("f12"), "top"), [places[3]!, id("i5")]),
            at("j9004", "Gefolgt", top(id("b1"), id("f2")), [places[1]!], { kind: "slider", values: [0], link: { joint: id("j6"), ratio: 1 } }),
          ],
          selectionSets: [{ id: "w9005", name: "Auswahl", members: [{ kind: "body", body: id("b3") }, { kind: "face", body: id("b1"), face: `${id("f2")}:side:${id("l1")}` }, { kind: "face", body: id("b1"), face: `${id("f2")}:end` }, { kind: "component", component: part }] }],
          analyses: [
            { id: "a9006", kind: "zebra", name: "Zebra", visible: false, target: { kind: "faces", faces: [{ body: id("b1"), face: `${id("f2")}:side:${id("l1")}` }] }, direction: "vertical", spacing: 10, fixedTo: "view", accuracy: "fine", showEdges: true } as never,
            { id: "a9007", kind: "section", name: "Schnitt", visible: false, target: { kind: "allBodies" }, plane: { kind: "bodyFace", face: { body: id("b3"), face: `${id("f13")}:top` } }, offset: 0, flip: false, showCap: true } as never,
            { id: "a9008", kind: "section", name: "Bleibt", visible: false, target: { kind: "allBodies" }, plane: { kind: "originPlane", plane: "xz" }, offset: 0, flip: false, showCap: true } as never,
          ],
        }),
        [{ id: "z9010", name: "Aufbau", moves: [{ id: "z9011", kind: "fade", target: id("b3"), hidden: true, start: 0, duration: 500 }, { id: "z9012", kind: "joint", joint: id("j6"), index: 0, unit: "mm", to: 3, start: 0, duration: 500 }, { id: "z9013", kind: "fade", target: places[0]!, hidden: true, start: 0, duration: 500 }] }],
      ),
    );
  }

  it("names every loss before: a face, a body, an inner place and an inner joint that are gone", async () => {
    outside();
    const before = doc();
    const gone = newer(file, (d) => {
      // Another line in place of l1, so the face it makes has another name; the block and the inner component are deleted.
      const { occurrences: _o, joints: _j, ...rest } = withoutStep(withoutStep(d, "f12"), "f13");
      const text = JSON.stringify({ ...rest, components: rest.components.filter((c) => c.id !== "h3") }).replaceAll('"l1"', '"l0"').replaceAll("l1,", "l0,");
      return projectToInsert(withCurrentFormat(JSON.parse(text) as HalfCubeDocument));
    });
    const step = await ready(sourceOf(gone));
    expect(step.report.losses).toEqual([
      { kind: "jointReference", joint: "j9001", name: "Seite", side: "b" },
      { kind: "jointReference", joint: "j9002", name: "Klotz", side: "b" },
      { kind: "jointDeleted", joint: "j9003", name: "Innen" },
      { kind: "jointLink", joint: "j9004", name: "Gefolgt" },
      { kind: "animationMove", animation: "z9010", name: "Aufbau", moves: 2 },
      { kind: "selectionSet", set: "w9005", name: "Auswahl", lost: 2, left: 2 },
      { kind: "analysis", analysis: "a9006", name: "Zebra" },
      { kind: "analysis", analysis: "a9007", name: "Schnitt" },
    ]);
    expect(step.report.bodies).toMatchObject({ removed: { count: 2, names: ["Klotz", "Stift"] }, added: { count: 0 } });
    expect(doc()).toBe(before);
    // What the report said is what happens, and no more.
    step.accept();
    await m.sync.refresh();
    expect(before.joints!.filter((j) => !j.id.startsWith(`j${partMark(part)!}`)).map((j) => j.id).filter((j) => !doc().joints!.some((x) => x.id === j))).toEqual(["j9003"]);
    expect(await held()).not.toContain("lostReference");
    m.document.undo();
    expect(doc()).toBe(before);
  }, SLOW);

  it("tells nothing twice: what was lost already is no loss of the next state", async () => {
    outside();
    const without = newer(file, (d) => withoutStep(withCurrentFormat({ ...d, joints: [] }), "f13"));
    const first = await ready(sourceOf(without));
    expect(first.report.losses.map((l) => l.kind)).toEqual(["jointReference", "jointLink", "animationMove", "selectionSet", "analysis"]);
    first.accept();
    const second = await ready(sourceOf(newer(without, (d) => withStep(d, "f12", { height: { value: 11, unit: "mm" } }))));
    expect(second.report).toMatchObject({ ...nothing, bodies: { changed: { count: 1, names: ["Stift"] } } });
    second.cancel();
  }, SLOW);

  it("another project loses every target, although its things have the same numbers", async () => {
    outside();
    const step = await ready(sourceOf(projectToInsert({ ...file, documentId: "doc-anderes" }), "Anderes.hcube"));
    expect(step.report).toMatchObject({ state: "otherProject", file: "Anderes.hcube", formerFile: "Bein.hcube", bodies: { added: { count: 3 }, removed: { count: 3 }, changed: { count: 0 } } });
    const kinds = step.report.losses.map((l) => `${l.kind} ${"name" in l ? l.name : ""}`);
    expect(kinds).toEqual(["jointReference Ecke 1", "jointReference Ecke 2", "jointReference Ecke 3", "jointReference Ecke 4", "jointReference Seite", "jointReference Klotz", "jointReference Gefolgt", "jointDeleted Innen", "jointLink Gefolgt", "animationMove Aufbau", "selectionSet Auswahl", "analysis Zebra", "analysis Schnitt"]);
    expect(step.report.losses.find((l) => l.kind === "selectionSet")).toMatchObject({ lost: 4, left: 0 });
    const end = step.accept();
    if (end.kind !== "done") throw new Error();
    expect(end.component).not.toBe(part);
    await m.sync.refresh();
    expect(await held()).toEqual(["lostReference", "lostReference", "lostReference", "lostReference"]);
    expect(m.document.canUndo).toBe(true);
  }, SLOW);

  it("tells an older state, and one that changes only the digest without a preview", async () => {
    const older = await ready(sourceOf({ ...withStep(file, "f13", { height: { value: 3, unit: "mm" } }), nextId: file.nextId - 1 }));
    expect(older.report.state).toBe("older");
    older.cancel();
    const before = doc();
    const revision = m.sync.lastRevision;
    const saved = sourceOf(newer(file), "Bein.hcube");
    await m.sync.refresh();
    const same = await ready(saved);
    expect(same.report).toMatchObject({ state: "sameContent", losses: [], bodies: { changed: { count: 0 } } });
    expect(same.accept()).toEqual({ kind: "done", component: part });
    expect(m.sync.lastRevision).toBeLessThanOrEqual(revision + 2);
    expect({ ...doc(), links: 0 }).toEqual({ ...before, links: 0 });
    expect(linkOf(doc(), part)!.digest).toBe(saved.digest);
    expect(await takeOver(target(), part, saved)).toEqual({ kind: "same", file: "Bein.hcube" });
  }, SLOW);

  it("names a step that is red in the file as well, and takes the state all the same", async () => {
    const broken = newer(file, (d) =>
      withCurrentFormat({
        ...d,
        timeline: [...d.timeline, { id: "f40", type: "fillet", name: "Rundung", component: "root", sets: [{ edges: [{ body: "b1", edge: "f2:end:l99" }], radius: { value: 2, unit: "mm" } }] } as unknown as Feature],
        nextId: 50,
      }),
    );
    const step = await ready(sourceOf(projectToInsert(broken)));
    expect(step.report).toMatchObject({ ...nothing, failing: { count: 1, names: ["Rundung"] } });
    expect(step.accept()).toMatchObject({ kind: "done" });
    // Red before, so it is no news with the next state.
    const next = await ready(sourceOf(newer(broken, (d) => withStep(d, "f13", { height: { value: 8, unit: "mm" } }))));
    expect(next.report.failing.count).toBe(0);
    next.cancel();
  }, SLOW);

  it("reads the state of a file from its bytes: the digest changes with the content and not with the picture", async () => {
    const files = createFileEngine(() => engine.client);
    const a = await files.unpack(await files.pack(file));
    const b = await files.unpack(await files.pack(newer(file)));
    expect(a.digest).toMatch(/^[0-9a-f]{64}$/);
    expect((await files.unpack(await files.pack(file))).digest).toBe(a.digest);
    expect(b.digest).not.toBe(a.digest);
  }, SLOW);
});
