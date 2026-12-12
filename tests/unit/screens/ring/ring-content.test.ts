// What the ring menu holds (E138, mockup variant 2) and what choosing an entry runs: the fields are the toolbar's own tools and the sketch's own tools, with the
// reasons they give; the centre is the repeat key's decision; the lists call what the body menu and the sketch palette call. Pure (ring-content.ts).
import { describe, expect, it, vi } from "vitest";
import { catalogues, formatMessage, lookup, type Translate } from "../../../../app/src/i18n/core.ts";
import { peekOf, type RepeatPeek } from "../../../../app/src/screens/main/repeat-last-model.ts";
import { BODY_FIELD_IDS, SKETCH_FIELD_IDS, buildBodyRing, buildSketchRing, repeatEntry } from "../../../../app/src/screens/main/ring/ring-content.ts";
import type { RingTarget } from "../../../../app/src/screens/main/ring/ring-model.ts";
import { toolViews } from "../../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext, ToolView } from "../../../../app/src/screens/main/toolbar-types.ts";
import type { StepCommandUi } from "../../../../app/src/steps/ui-types.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

const command = (type: string, over: Partial<StepCommandUi> = {}): StepCommandUi => ({
  type,
  active: false,
  isActive: () => false,
  unavailable: null,
  creating: false,
  start: vi.fn<() => void>(),
  edit: vi.fn<(featureId: string) => void>(),
  cancel: vi.fn<() => void>(),
  draft: null,
  editingId: null,
  editingName: null,
  overlay: null,
  ...over,
});
const context = (over: Partial<ToolbarContext> = {}): ToolbarContext => ({
  t: german,
  engineReady: true,
  commands: { list: ["extrude", "fillet", "hole", "measure"].map((type) => command(type)), active: null },
  pickingPlane: false,
  onNewSketch: vi.fn<() => void>(),
  analysisMenuOpen: false,
  onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
  ...over,
});
const READY: RepeatPeek = { ready: true, label: "Verrunden", why: null };

function bodyRing(over: { views?: readonly ToolView[]; target?: { name: string; kind: string; transparency: string } | null; repeat?: RepeatPeek; t?: Translate } = {}) {
  const actions = { transparency: vi.fn<(at: { x: number; y: number }) => void>(), dialog: vi.fn<(kind: "material" | "appearance") => void>(), repeat: vi.fn<() => void>(), search: vi.fn<(at: { x: number; y: number }) => void>() };
  const t = over.t ?? german;
  const ring = buildBodyRing({
    t,
    views: over.views ?? toolViews("body", context({ t })),
    repeat: over.repeat ?? READY,
    target: over.target === undefined ? { name: "Boden", kind: "Körper", transparency: "50 %" } : over.target,
    listReason: null,
    anchorAt: (p) => ({ x: p.x, y: p.y, width: 0, height: 0 }) as DOMRect,
    actions,
  });
  return { ring, actions };
}
const where = { ring: { x: 400, y: 300 }, list: { x: 300, y: 450 } };
const field = (index: number): RingTarget => ({ kind: "field", index });

describe("the body ring", () => {
  it("six fields in the mockup's order, each the toolbar's own tool with its icon and name", () => {
    const { ring } = bodyRing();
    expect(ring.content.fields.map((f) => f.id)).toEqual(BODY_FIELD_IDS);
    expect(ring.content.fields.map((f) => f.label)).toEqual(["Extrudieren", "Skizze", "Drücken/Ziehen", "Abrunden", "Bohrung", "Messen"]);
    const views = toolViews("body", context());
    for (const f of ring.content.fields) expect(f.glyph).toBe(views.find((v) => v.id === f.id)!.glyph);
  });

  it("a field says why its tool cannot be used, in the registry's words (the same text as the toolbar's tooltip)", () => {
    const wiring = context({ commands: { list: [command("extrude", { unavailable: "Wähle zuerst eine Skizze." }), command("fillet"), command("hole"), command("measure")], active: null } });
    const { ring } = bodyRing({ views: toolViews("body", wiring) });
    expect(ring.content.fields[0]!.unavailable).toBe("Wähle zuerst eine Skizze.");
    expect(ring.content.fields[3]!.unavailable).toBeNull();
    // A tool that is planned and not built says so, like the toolbar does.
    const planned = bodyRing({ views: toolViews("body", context({ commands: { list: [], active: null } })) });
    expect(planned.ring.content.fields.find((f) => f.id === "fillet")!.unavailable).toBe(german("main.toolbar.notYet"));
  });

  it("while a function dialog holds the window the tools that are not its own are locked, as in the toolbar", () => {
    const { ring } = bodyRing({ views: toolViews("body", context({ dialog: "extrude" })) });
    const hole = ring.content.fields.find((f) => f.id === "hole")!;
    expect(hole.unavailable).not.toBeNull();
  });

  it("choosing a field runs the tool's own start (so it is remembered for the Space bar too); a locked tool is never run", () => {
    const start = vi.fn<() => void>();
    const noted = vi.fn<(id: string) => void>();
    const views = toolViews("body", context({ commands: { list: [command("extrude", { start }), command("fillet"), command("hole"), command("measure")], active: null }, onToolStarted: noted }));
    const { ring } = bodyRing({ views });
    ring.run(field(0), where);
    expect(start).toHaveBeenCalledTimes(1);
    expect(noted).toHaveBeenCalledWith("extrude");
  });

  it("the list is the body menu: the name and kind, transparency with its value, material, appearance, then the search; over empty space only the search", () => {
    const { ring } = bodyRing();
    expect(ring.content.head).toEqual({ name: "Boden", kind: "Körper" });
    expect(ring.content.rows.map((r) => r.id)).toEqual(["transparency", "material", "appearance", "search"]);
    expect(ring.content.rows[0]).toMatchObject({ label: "Durchsichtigkeit", value: "50 %", submenu: true });
    expect(ring.content.rows[3]).toMatchObject({ label: "Alle Befehle suchen", keys: "S", unavailable: null, separator: true });
    const empty = bodyRing({ target: null }).ring.content;
    expect(empty.rows.map((r) => r.id)).toEqual(["search"]);
    expect(empty.rows[0]!.separator).toBe(false);
    expect(empty.head).toBeNull();
  });

  it("the search row opens the command search at the ring, in both languages", () => {
    const { ring, actions } = bodyRing({ target: null });
    ring.run({ kind: "row", id: "search" }, where);
    expect(actions.search).toHaveBeenCalledWith(where.ring);
    expect(bodyRing({ t: english, target: null, views: toolViews("body", context({ t: english })) }).ring.content.rows[0]!.label).toBe("Search all commands");
  });

  it("the rows call the menu's own entries; transparency opens at the list", () => {
    const { ring, actions } = bodyRing();
    ring.run({ kind: "row", id: "transparency" }, where);
    expect(actions.transparency).toHaveBeenCalledWith(where.list);
    ring.run({ kind: "row", id: "material" }, where);
    ring.run({ kind: "row", id: "appearance" }, where);
    expect(actions.dialog.mock.calls).toEqual([["material"], ["appearance"]]);
  });

  it("the centre is the repeat key: it repeats; its name is the last action's", () => {
    const { ring, actions } = bodyRing();
    expect(ring.content.repeat).toEqual({ label: "Verrunden", unavailable: null });
    ring.run({ kind: "centre" }, where);
    expect(actions.repeat).toHaveBeenCalledTimes(1);
  });

  it("is German and English from the same catalogue", () => {
    expect(bodyRing({ t: english, views: toolViews("body", context({ t: english })) }).ring.content.fields[0]!.label).toBe("Extrude");
  });
});

describe("the centre says why it cannot repeat, in both languages", () => {
  it("nothing yet, busy, already on, not offered now", () => {
    for (const t of [german, english]) {
      const reasons = [
        repeatEntry(t, { ready: false, label: null, why: "nothing" }).unavailable,
        repeatEntry(t, { ready: false, label: null, why: "busy" }).unavailable,
        repeatEntry(t, { ready: false, label: "Linie", why: "already" }).unavailable,
        repeatEntry(t, { ready: false, label: "Linie", why: "unavailable" }).unavailable,
      ];
      expect(new Set(reasons).size).toBe(4);
      for (const r of reasons) expect(r).toBeTruthy();
      expect(reasons[2]).toContain("Linie");
    }
  });

  it("is the same decision as the Space bar's (peekOf of decideRepeat's answer)", () => {
    expect(peekOf({ kind: "idle", why: "busy" }, "Extrudieren")).toEqual({ ready: false, label: "Extrudieren", why: "busy" });
    expect(peekOf({ kind: "start", target: { id: "x", label: "X", unavailable: null } }, null)).toEqual({ ready: true, label: "X", why: null });
  });
});

describe("the sketch ring", () => {
  const actions = () => ({ finish: vi.fn<() => void>(), lineType: vi.fn<(ids: string[], type: string) => void>(), align: vi.fn<() => void>(), undo: vi.fn<() => void>(), repeat: vi.fn<() => void>(), search: vi.fn<(at: { x: number; y: number }) => void>() });
  const make = (over: { session?: { setTool: (id: never) => void } | null; lineType?: { ids: string[]; current: "normal" | "construction" | "centerline" | "mixed"; canCenterline: boolean } | null; undoReason?: string | null } = {}) => {
    const a = actions();
    const session = over.session === undefined ? { setTool: vi.fn<(id: never) => void>() } : over.session;
    const ring = buildSketchRing({
      t: german,
      session: session as never,
      repeat: READY,
      lineType: over.lineType === undefined ? null : over.lineType,
      undoReason: over.undoReason === undefined ? null : over.undoReason,
      actions: a,
    });
    return { ring, a, session };
  };

  it("six sketch tools in the mockup's order, with the sketch tools' own icons and names", () => {
    const { ring } = make();
    expect(ring.content.fields.map((f) => f.id)).toEqual(SKETCH_FIELD_IDS);
    expect(ring.content.fields.map((f) => f.label)).toEqual(["Linie", "Rechteck", "Kreis", "Maß", "Stutzen", "Koinzident"]);
    expect(ring.content.head).toBeNull();
  });

  it("a field chooses its tool in the session (a line in progress is given up by that, like any tool change)", () => {
    const { ring, session } = make();
    ring.run(field(2), where);
    expect((session as { setTool: ReturnType<typeof vi.fn> }).setTool).toHaveBeenCalledWith("circle");
  });

  it("without a ready sketch every field says the engine is not ready", () => {
    const { ring } = make({ session: null });
    for (const f of ring.content.fields) expect(f.unavailable).toBe(german("main.toolbar.engineNotReady"));
  });

  it("the list: finish the sketch, construction line (greyed with the reason without a selection), look at the sketch, undo, search", () => {
    const { ring, a } = make();
    expect(ring.content.rows.map((r) => r.id)).toEqual(["finish", "construction", "align", "undo", "search"]);
    ring.run({ kind: "row", id: "search" }, where);
    expect(a.search).toHaveBeenCalledWith(where.ring);
    expect(ring.content.rows[1]!.unavailable).toBe(german("main.ring.constructionNone"));
    ring.run({ kind: "row", id: "finish" }, where);
    ring.run({ kind: "row", id: "align" }, where);
    ring.run({ kind: "row", id: "undo" }, where);
    ring.run({ kind: "row", id: "construction" }, where);
    expect([a.finish.mock.calls.length, a.align.mock.calls.length, a.undo.mock.calls.length, a.lineType.mock.calls.length]).toEqual([1, 1, 1, 0]);
  });

  it("construction line turns the selected elements into construction lines, and back when they all are", () => {
    const normal = make({ lineType: { ids: ["l1", "l2"], current: "normal", canCenterline: true } });
    expect(normal.ring.content.rows[1]!.unavailable).toBeNull();
    expect(normal.ring.content.rows[1]!.label).toBe(german("main.ring.construction"));
    normal.ring.run({ kind: "row", id: "construction" }, where);
    expect(normal.a.lineType).toHaveBeenCalledWith(["l1", "l2"], "construction");
    const construction = make({ lineType: { ids: ["l1"], current: "construction", canCenterline: true } });
    expect(construction.ring.content.rows[1]!.label).toBe(german("main.ring.constructionOff"));
    construction.ring.run({ kind: "row", id: "construction" }, where);
    expect(construction.a.lineType).toHaveBeenCalledWith(["l1"], "normal");
  });

  it("undo says why it cannot (the sketch's own steps are used up)", () => {
    const { ring } = make({ undoReason: "Skizze beenden, um weiter rückgängig zu machen." });
    expect(ring.content.rows[3]!.unavailable).toBe("Skizze beenden, um weiter rückgängig zu machen.");
  });
});
