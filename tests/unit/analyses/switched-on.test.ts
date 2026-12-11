// What happens when a kind is switched on (its ready.ts): the menu order, the commands, the rules of the document and the requests take it in without a
// change of the shared code. The switches and one descriptor are replaced here; in the program a kind may be on or off.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ANALYSIS_KINDS, createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests, sameContent } from "../../../app/src/screens/main/analysis-content.ts";
import { okResult, setup } from "../commands/helpers.ts";

const on = vi.hoisted(() => () => ({ READY: true }));
const off = vi.hoisted(() => () => ({ READY: false }));
vi.mock("../../../app/src/analyses/section/ready.ts", on);
vi.mock("../../../app/src/analyses/draft/ready.ts", on);
vi.mock("../../../app/src/analyses/minRadius/ready.ts", on);
vi.mock("../../../app/src/analyses/interference/ready.ts", on);
vi.mock("../../../app/src/analyses/accessibility/ready.ts", off);
vi.mock("../../../app/src/analyses/centerOfMass/ready.ts", off);
vi.mock("../../../app/src/analyses/environmentMap/ready.ts", off);
vi.mock("../../../app/src/analyses/isocurves/ready.ts", off);
vi.mock("../../../app/src/analyses/meshFaceGroups/ready.ts", off);
// A kind with a request of its own whose answer becomes one marker.
vi.mock("../../../app/src/analyses/interference/index.ts", async () => {
  const { defineAnalysis } = await import("../../../app/src/analyses/descriptor.ts");
  const want = { channel: "pairs", key: "all", ask: () => Promise.resolve([1]) };
  return {
    default: defineAnalysis<"interference">({
      kind: "interference",
      glyph: "fnInterference",
      settings: {},
      startTarget: () => ({ kind: "allBodies" }),
      needsFaces: false,
      plan: () => [want],
      build(ctx) {
        const answer = ctx.answer(want);
        if (answer?.state !== "ready") return { status: { state: "loading", missing: 0 } };
        return { markers: [ctx.memo("marker", [answer.value], () => ({ key: "m" }) as never)], status: { state: "ready", missing: 0 } };
      },
    }),
  };
});

const common = { name: "One", visible: true } as const;
const overlap = (id: string): Analysis => ({ ...common, id, kind: "interference", target: { kind: "allBodies" }, showTouching: false });
const isocurves = (id: string, visible = true): Analysis => ({ ...common, id, kind: "isocurves", visible, target: { kind: "allBodies" }, count: 10 });

const docOf = (entries: Analysis[]): HalfCubeDocument => ({ ...createEmptyDocument({ rootName: "Part" }), analyses: entries });
const view = { revision: 1, steps: [], bodies: [], pending: false } as unknown as ModelView;

describe("the commands", () => {
  let s: ReturnType<typeof setup>;
  beforeAll(() => {
    s = setup();
    s.store.commit((d) => ({ ...d, components: d.components.map((c) => ({ ...c, bodies: ["b1", "b2"].map((id) => ({ id, name: id, createdBy: "f1", visible: true })) })) }));
  });
  const add = (params: Record<string, unknown>) => s.commands.run("analysis.add", params);
  const refused = { ok: false, error: { code: "invalid_params" } };

  it("take the kinds that are on, in the order of the menu, and refuse the others", async () => {
    expect(ANALYSIS_KINDS).toEqual(["zebra", "curvatureMap", "draft", "minRadius", "section", "interference", "curvatureComb"]);
    expect(await add({ kind: "isocurves", target: { kind: "allBodies" } })).toMatchObject(refused);
  });

  it("show one section at a time: the new one hides the other, not the colours", async () => {
    const first = okResult<{ analysis: Analysis }>(await add({ kind: "section", target: { kind: "allBodies" } }));
    expect(okResult<{ hidden: string[] }>(await add({ kind: "zebra", target: { kind: "allBodies" } })).hidden).toEqual([]);
    const plane = { kind: "free", point: { x: 0, y: 0, z: 1 }, normal: { x: 0, y: 0, z: 1 } };
    const second = okResult<{ analysis: Analysis; hidden: string[] }>(await add({ kind: "section", target: { kind: "component", component: "root" }, settings: { plane } }));
    expect(second.hidden).toEqual([first.analysis.id]);
    expect(second.analysis).toMatchObject({ plane, offset: 0 });
    const again = okResult<{ hidden: string[] }>(await s.commands.run("analysis.setVisible", { id: first.analysis.id, visible: true }));
    expect(again.hidden).toEqual([second.analysis.id]);
  });

  it("hold a list of bodies to what the kind can do with it", async () => {
    expect(await add({ kind: "interference", target: { kind: "bodies", bodies: ["b1"] } })).toMatchObject(refused);
    expect(okResult<{ analysis: Analysis }>(await add({ kind: "interference", target: { kind: "bodies", bodies: ["b1", "b2"] } })).analysis.target).toEqual({ kind: "bodies", bodies: ["b1", "b2"] });
    expect(await add({ kind: "section", target: { kind: "bodies", bodies: ["b1", "b2"] } })).toMatchObject(refused);
  });

  it("keep settings of the same name with other values apart by the kind of the entry", async () => {
    const target = { kind: "allBodies" };
    const pull = { kind: "originAxis", axis: "x" };
    const draft = okResult<{ analysis: Analysis }>(await add({ kind: "draft", target, settings: { direction: pull } }));
    expect(draft.analysis).toMatchObject({ direction: pull });
    expect(await s.commands.run("analysis.setSettings", { id: draft.analysis.id, settings: { direction: "vertical" } })).toMatchObject(refused);
    expect(await add({ kind: "zebra", target, settings: { direction: pull } })).toMatchObject(refused);
    expect(okResult<{ analysis: Analysis }>(await add({ kind: "minRadius", target, settings: { side: "convex" } })).analysis).toMatchObject({ side: "convex" });
    expect(await add({ kind: "minRadius", target, settings: { side: "outside" } })).toMatchObject(refused);
    expect(await add({ kind: "minRadius", target, settings: { side: "nowhere" } })).toMatchObject(refused);
  });
});

describe("the requests and the content", () => {
  it("a request of a kind's own is asked once, kept by its channel and reaches the kind's content", async () => {
    const doc = docOf([overlap("a1"), overlap("a2")]);
    const plan = planRequests(doc, view);
    expect(plan.surfaces).toEqual([]);
    expect(plan.others.map((w) => `${w.channel}/${w.key}`)).toEqual(["pairs/all"]);

    const store = new AnalysisStore();
    expect(buildAnalysisContent(doc, view, store, { shaded: true }).statuses.get("a1")).toMatchObject({ state: "loading" });
    store.set("pairs", "all", { state: "ready", value: await plan.others[0]!.ask({} as AnalysisService) });
    // Not colours on faces, so a wireframe shows it too.
    const built = buildAnalysisContent(doc, view, store, { shaded: false });
    expect(built.content.markers).toHaveLength(2);
    expect(built.statuses.get("a1")).toMatchObject({ state: "ready" });

    store.keepOnly(new Set(), new Set(), plan.others);
    expect(store.get("pairs", "all")).toBeDefined();
    store.keepOnly(new Set(), new Set());
    expect(store.get("pairs", "all")).toBeUndefined();
  });

  it("an entry of a kind that is off is kept, asks for nothing and says so; a hidden one is just hidden", () => {
    const doc = docOf([isocurves("a1"), isocurves("a2", false)]);
    expect(planRequests(doc, view)).toEqual({ surfaces: [], combs: [], others: [] });
    const built = buildAnalysisContent(doc, view, new AnalysisStore(), { shaded: true });
    expect(built.statuses.get("a1")).toEqual({ state: "unsupported", missing: 0 });
    expect(built.statuses.get("a2")).toEqual({ state: "hidden", missing: 0 });
    expect(built.content).toEqual({ surfaces: [], combs: [] });
  });

  it("two contents are the same only with the same lines, markers, volumes and sections", () => {
    const item = { key: "x" } as never;
    const empty = { surfaces: [], combs: [] };
    expect(sameContent(empty, { ...empty, markers: [] })).toBe(true);
    for (const list of ["lines", "markers", "volumes", "sections"] as const) {
      expect(sameContent(empty, { ...empty, [list]: [item] })).toBe(false);
      expect(sameContent({ ...empty, [list]: [item] }, { ...empty, [list]: [item] })).toBe(true);
    }
  });
});
