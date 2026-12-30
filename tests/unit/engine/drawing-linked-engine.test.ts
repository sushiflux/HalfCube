// A linked part in a drawing against the real engine: its file changes and the new state is taken over. A dimension stays, shows its new value, or is lost; it never
// goes to another place of the part. Skipped, with the reason in the name, without an engine build.
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { partMark } from "../../../app/src/document/links.ts";
import type { DrawingAnchor, DrawingDimension, Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { linkProject, takeOver } from "../../../app/src/files/link-project-run.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { hostDocument, partFile } from "../../fixtures/links/linked-document.ts";
import { newer, sourceOf, withoutStep, withStep } from "../../fixtures/links/source.ts";
import { okResult } from "../commands/helpers.ts";
import { measure } from "../drawing/sheet-helpers.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const SLOW = 120_000;

describeUnless(skipUnlessNativeRelease, "a linked part in a drawing", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  let part = "";
  let places: string[] = [];
  let drawing = "";
  let onBlock = "";
  let onLeg = "";
  let count = 0;
  /** The file without its joint, so that its bodies can be moved and removed freely. */
  const file: HalfCubeDocument = { ...partFile(), joints: [] };
  const id = (inFile: string): string => `${inFile[0]}${partMark(part)!}${inFile.slice(1)}`;
  const doc = (): HalfCubeDocument => m.document.getSnapshot();
  const dimension = (of: string): DrawingDimension => doc().drawings![0]!.sheets[0]!.dimensions.find((d) => d.id === of)!;
  const pathsOf = (of: string) => [dimension(of).a, dimension(of).b!].map((a: DrawingAnchor) => (a.kind === "extent" ? undefined : a.at.path));

  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Tisch", documentId: "doc-drawn-link" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
      drawings: { measure: async () => measure },
    });
  }, SLOW);
  afterAll(async () => {
    m.dispose();
    await engine.client.stop();
  });

  /** The height of a body at one place, dimensioned in the front view. */
  async function heightOf(view: string, body: string, place: string): Promise<string> {
    const vertices = m.getModelView().bodies.find((b) => b.id === body)!.vertices!;
    const [low, high] = vertices
      .flatMap((a) => vertices.filter((b) => a.point.x === b.point.x && a.point.y === b.point.y && b.point.z > a.point.z).map((b) => [a, b] as const))[0]!;
    const at = { body, path: [place] };
    const made = okResult<{ dimension: DrawingDimension }>(
      await m.commands.run("drawing.dimension.add", { id: drawing, view, kind: "distance", axis: "vertical", a: { kind: "vertex", at, vertex: low.name }, b: { kind: "vertex", at, vertex: high.name }, place: { kind: "row", side: "right", row: 3 } }),
    );
    return made.dimension.id;
  }

  /** The leg at two places, with the height of its block and of its leg dimensioned at the second one. */
  beforeEach(async () => {
    m.document.load({ ...hostDocument(), documentId: `doc-drawn-link-${count++}` });
    const outcome = await linkProject({ document: m.document, meshes: m.meshes, sync: m.sync }, sourceOf(file), { name: "Bein", parent: "root" });
    if (outcome.kind !== "done") throw new Error(JSON.stringify(outcome));
    part = outcome.component;
    places = [outcome.occurrence, m.document.newId("i")];
    m.document.commit((d) =>
      withCurrentFormat({ ...d, occurrences: [...d.occurrences!, { id: places[1]!, component: part, in: "root", place: { move: { x: 300, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } }] }),
    );
    await m.sync.refresh();
    const created = okResult<{ drawing: { id: string; sheets: { views: { id: string; kind: string }[] }[] } }>(await m.commands.run("drawing.create", {})).drawing;
    drawing = created.id;
    const front = created.sheets[0]!.views.find((v) => v.kind === "front")!.id;
    onBlock = await heightOf(front, id("b3"), places[1]!);
    onLeg = await heightOf(front, id("b1"), places[1]!);
  }, SLOW);

  async function take(change: (d: HalfCubeDocument) => HalfCubeDocument): Promise<void> {
    const step = await takeOver({ document: m.document, meshes: m.meshes, sync: m.sync }, part, sourceOf(newer(file, change)));
    if (step.kind !== "ready") throw new Error(JSON.stringify(step));
    expect(step.accept()).toEqual({ kind: "done", component: part });
    await m.sync.refresh();
    expect(engine.schemaErrors).toEqual([]);
  }

  /** State and value of the two dimensions as the sheet shows them. */
  async function shown(): Promise<{ block: [string, number]; leg: [string, number] }> {
    m.drawings.open(drawing);
    await vi.waitFor(() => expect(m.drawings.getState()).toMatchObject({ drawing, phase: "ready", scene: { pending: false } }), { timeout: 60_000 });
    const found = m.drawings.getState().scene!.dimensions;
    const of = (d: string): [string, number] => [found.get(d)!.state, Math.round(found.get(d)!.value * 100) / 100];
    return { block: of(onBlock), leg: of(onLeg) };
  }

  it("keeps the dimensions, shows a changed size, and follows a rename and an added step", async () => {
    const was = await shown();
    expect([was.block[0], was.leg[0]]).toEqual(["ok", "ok"]);
    await take((d) => {
      const changed = withStep(d, "f13", { height: { value: 9, unit: "mm" } });
      const block = d.timeline.find((f) => f.id === "f13") as Extract<Feature, { type: "box" }>;
      return {
        ...changed,
        nextId: 100,
        timeline: [...changed.timeline, { ...block, id: "f20", name: "Neu", center: { x: 140, y: 0 }, body: "b20" }],
        components: changed.components.map((c) =>
          c.id === "root" ? { ...c, bodies: [...c.bodies.map((b) => (b.id === "b3" ? { ...b, name: "Anders" } : b)), { id: "b20", name: "Zusatz", createdBy: "f20", visible: true }] } : c,
        ),
      };
    });
    expect(pathsOf(onBlock)).toEqual([[places[1]], [places[1]]]);
    expect(pathsOf(onLeg)).toEqual([[places[1]], [places[1]]]);
    expect(await shown()).toEqual({ block: ["changed", 9], leg: was.leg });
  }, SLOW);

  it("loses the dimension of a body that is gone and leaves it at its place", async () => {
    const was = await shown();
    await take((d) => withoutStep(d, "f13"));
    expect(pathsOf(onBlock)).toEqual([[places[1]], [places[1]]]);
    const now = await shown();
    expect(now.block[0]).toBe("lost");
    expect(now.leg).toEqual(was.leg);
    m.document.undo();
    await m.sync.refresh();
    expect(await shown()).toEqual(was);
  }, SLOW);

  it("follows a body its file moves into an inner component, at the same place", async () => {
    const was = await shown();
    await take((d) => ({
      ...d,
      timeline: d.timeline.map<Feature>((f) => (f.id === "f13" ? { ...f, component: "h3" } : f)),
      components: d.components.map((c) => {
        const block = d.components.flatMap((o) => o.bodies).find((b) => b.id === "b3")!;
        if (c.id === "root") return { ...c, bodies: c.bodies.filter((b) => b.id !== "b3") };
        return c.id === "h3" ? { ...c, bodies: [...c.bodies, block] } : c;
      }),
    }));
    expect(pathsOf(onBlock)).toEqual([
      [places[1], id("i5")],
      [places[1], id("i5")],
    ]);
    expect(await shown()).toEqual(was);
  }, SLOW);
});
