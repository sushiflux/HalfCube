// The toolbar register: the tools of the body tab come from the step kinds' slots and the modules in toolbar/, the groups of both tabs are
// built by the same rules (most used tools as buttons up to what the row holds, the others in the group's menu, empty groups left out), and
// a tool that is planned stays visible and disabled with its reason. Drawn markup and the real window are in tests/e2e.
import { describe, expect, it, vi } from "vitest";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { bodyGroups, buildToolbarTools, layoutGroups, menuSections, stepTool, toolbarTools, toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import { MAX_COMPACT_BUTTONS, MAX_GROUP_BUTTONS, TAB_GROUPS, type ToolbarContext, type ToolView } from "../../../app/src/screens/main/toolbar-types.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import extrudeStep from "../../../app/src/steps/extrude/index.ts";
import { allSteps } from "../../../app/src/steps/registry.ts";
import sketchStep from "../../../app/src/steps/sketch/index.ts";
import type { StepCommandUi } from "../../../app/src/steps/ui-types.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

function command(over: Partial<StepCommandUi> = {}): StepCommandUi {
  return { type: "extrude", active: false, isActive: () => false, unavailable: null, creating: false, start: vi.fn<() => void>(), edit: vi.fn<(featureId: string) => void>(), cancel: vi.fn<() => void>(), draft: null, editingId: null, editingName: null, overlay: null, ...over };
}

function context(over: Partial<ToolbarContext> & { extrude?: Partial<StepCommandUi> | null } = {}): ToolbarContext {
  const { extrude, ...rest } = over;
  const list = extrude === null ? [] : [command(extrude)];
  return {
    t: german,
    engineReady: true,
    commands: { list, active: list.find((c) => c.active) ?? null },
    pickingPlane: false,
    onNewSketch: vi.fn<() => void>(),
    analysisMenuOpen: false,
    onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
    ...rest,
  };
}

const view = (id: string, group: ToolView["group"], rank: number, button: boolean, compact = false, family?: string): ToolView => ({
  id,
  testId: `tool-${id}`,
  glyph: "check",
  label: id,
  variant: "tool",
  compact,
  group,
  rank,
  button,
  ...(family !== undefined ? { family } : {}),
  repeatable: false,
  state: {},
});

/** The view of a tool of the sketch registry as the sketch toolbar builds it: the constraints are small icon buttons. */
const toolView = (m: (typeof drawTools)[number]): ToolView => view(m.id, m.toolbar.group, m.order, m.toolbar.button === true, m.toolbar.group === "constraints", m.toolbar.family);

describe("the register", () => {
  it("holds the tools of the body tab today, each in its group and rank", () => {
    const tools = toolbarTools();
    const place = Object.fromEntries(tools.map((tool) => [tool.id, `${tool.tab ?? "body"}/${tool.group}/${tool.rank}`]));
    expect(place).toEqual({
      newComponent: "body/assembly/10",
      joint: "body/assembly/20",
      sketch: "body/create/10",
      extrude: "body/create/20",
      revolve: "body/create/30",
      hole: "body/create/40",
      sweep: "body/create/45",
      loft: "body/create/50",
      box: "body/create/60",
      cylinder: "body/create/61",
      sphere: "body/create/62",
      torus: "body/create/63",
      coil: "body/create/70",
      pipe: "body/create/71",
      pattern: "body/create/75",
      mirror: "body/create/77",
      rib: "body/create/80",
      web: "body/create/81",
      emboss: "body/create/85",
      thread: "body/create/90",
      thicken: "body/create/95",
      // The group Ändern: Drücken/Ziehen, Abrunden, Fase and Schale are its four buttons, the rest of the tools its menu, in the order of
      // the ranks (the step kinds have their slot in their descriptor; Drücken/Ziehen, Löschen and Alle berechnen are tools of their own, in toolbar/).
      pressPull: "body/modify/5",
      fillet: "body/modify/10",
      chamfer: "body/modify/20",
      shell: "body/modify/30",
      draft: "body/modify/40",
      scale: "body/modify/50",
      combine: "body/modify/60",
      offsetFace: "body/modify/70",
      replaceFace: "body/modify/80",
      splitFace: "body/modify/90",
      splitBody: "body/modify/100",
      splitSilhouette: "body/modify/110",
      move: "body/modify/120",
      align: "body/modify/130",
      remove: "body/modify/140",
      delete: "body/modify/150",
      recompute: "body/modify/160",
      // The construction group: planes first, then axes, then points; the offset plane is the group's button.
      // The twelve extended ways and the coordinate system are switched on (ready-*.ts, coordinateSystem/ready.ts): they sit between the basic ways.
      "constructionPlane-offset": "body/construct/10",
      "constructionPlane-angle": "body/construct/20",
      "constructionPlane-midplane": "body/construct/30",
      "constructionPlane-tangent": "body/construct/31",
      "constructionPlane-tangentAngle": "body/construct/32",
      "constructionPlane-normalToCurve": "body/construct/33",
      "constructionPlane-twoLines": "body/construct/34",
      "constructionPlane-threePoints": "body/construct/35",
      "constructionPlane-alongPath": "body/construct/36",
      "constructionAxis-faceAxis": "body/construct/40",
      "constructionAxis-edge": "body/construct/50",
      "constructionAxis-twoPoints": "body/construct/55",
      "constructionAxis-normalToFace": "body/construct/56",
      "constructionAxis-twoPlanes": "body/construct/57",
      "constructionPoint-vertex": "body/construct/60",
      "constructionPoint-at": "body/construct/61",
      "constructionPoint-twoCurves": "body/construct/62",
      "constructionPoint-threePlanes": "body/construct/63",
      "constructionPoint-curvePlane": "body/construct/64",
      "constructionPoint-alongPath": "body/construct/65",
      // The 3D curve is an entry of the group menu after the points, before the coordinate system.
      curve3d: "body/construct/68",
      coordinateSystem: "body/construct/70",
      measure: "body/inspect/10",
      analysis: "body/inspect/20",
      // The parameter dialog: one entry in the Ändern group of each tab, at the end of its menu.
      parameters: "body/modify/900",
      // The material dialog: an entry of the Ändern menu after the parameter dialog.
      material: "body/modify/910",
      // The appearance dialog: the entry after the physical material.
      appearance: "body/modify/915",
      // The dialog "Materialien verwalten": the entry after the appearance dialog.
      materials: "body/modify/920",
      // The bill of materials: the last entry of the Ändern menu.
      bom: "body/modify/940",
      "sketch-parameters": "sketch/modify/900",
      // The animation tab: the templates, then what is added one by one.
      animOpenClose: "animation/templates/10",
      animExplode: "animation/templates/20",
      animAssemble: "animation/templates/30",
      animTurntable: "animation/templates/40",
      animView: "animation/add/10",
      animText: "animation/add/20",
      animFade: "animation/add/30",
      // The render tab.
      drawingPaper: "drawing/sheet/10",
      drawingScale: "drawing/sheet/20",
      drawingViews: "drawing/sheet/30",
      drawingSection: "drawing/sheet/40",
      drawingDetail: "drawing/sheet/50",
      drawingPartsList: "drawing/list/10",
      drawingDimension: "drawing/measures/5",
      drawingAuto: "drawing/measures/10",
      drawingSight: "drawing/marks/10",
      drawingGrain: "drawing/marks/20",
      drawingNote: "drawing/marks/30",
      drawingByHand: "drawing/marks/40",
      renderView: "render/camera/10",
      renderFormat: "render/camera/20",
      renderLens: "render/camera/30",
      renderAppearance: "render/look/10",
    });
  });

  it("no two tools of one group of a tab share a rank, so their order never depends on the id", () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const tool of toolbarTools()) {
      const place = `${tool.tab ?? "body"}/${tool.group}/${tool.rank}`;
      const other = seen.get(place);
      if (other !== undefined) clashes.push(`${place}: ${other} and ${tool.id}`);
      seen.set(place, tool.id);
    }
    expect(clashes).toEqual([]);
  });

  it("the step kinds with a tool have it in their own descriptor, the sketch step has none (the sketch is started by its own tool)", () => {
    expect(extrudeStep.toolbar).toMatchObject({ group: "create", rank: 20, button: true });
    expect(sketchStep.toolbar).toBeUndefined();
    // The construction kinds have their tools in toolbar/construction.ts (one kind, several methods), not in a descriptor.
    expect(
      allSteps()
        .filter((s) => s.toolbar)
        .map((s) => s.type),
    ).toEqual([
      "align",
      "box",
      "chamfer",
      "coil",
      "combine",
      "cylinder",
      "draft",
      "emboss",
      "extrude",
      "fillet",
      "hole",
      "loft",
      "mirror",
      "move",
      "offsetFace",
      "pattern",
      "pipe",
      "remove",
      "replaceFace",
      "revolve",
      "rib",
      "scale",
      "shell",
      "sphere",
      "splitBody",
      "splitFace",
      "splitSilhouette",
      "sweep",
      "thicken",
      "thread",
      "torus",
      "web",
    ]);
  });

  it("every group of every tool belongs to the tab of the tool, and every group has its name in both languages", () => {
    for (const tool of toolbarTools()) expect(TAB_GROUPS[tool.tab ?? "body"].map((g) => g.id)).toContain(tool.group);
    for (const tab of ["body", "sketch"] as const) {
      for (const group of TAB_GROUPS[tab]) {
        expect(lookup(catalogues.de, group.labelKey)).not.toBe("");
        expect(lookup(catalogues.en, group.labelKey)).not.toBe("");
      }
    }
  });

  it("the groups of the body tab are Baugruppe, Erstellen, Ändern, Konstruktion, Prüfen, Einfügen, those of the sketch tab Erstellen, Ändern, Bemaßen, Abhängigkeiten", () => {
    expect(TAB_GROUPS.body.map((g) => lookup(catalogues.de, g.labelKey))).toEqual(["Baugruppe", "Erstellen", "Ändern", "Konstruktion", "Prüfen", "Einfügen"]);
    expect(TAB_GROUPS.sketch.map((g) => lookup(catalogues.de, g.labelKey))).toEqual(["Erstellen", "Ändern", "Bemaßen", "Abhängigkeiten"]);
    expect(TAB_GROUPS.body.map((g) => lookup(catalogues.en, g.labelKey))).toEqual(["Assembly", "Create", "Modify", "Construct", "Inspect", "Insert"]);
    expect(TAB_GROUPS.sketch.map((g) => lookup(catalogues.en, g.labelKey))).toEqual(["Create", "Modify", "Dimension", "Constraints"]);
  });

  it("every tool has its words in both languages (label and tip)", () => {
    for (const t of [german, english]) {
      for (const v of toolViews("body", context({ t }))) {
        expect(v.label).not.toBe("");
        expect(`${v.label} ${v.tip ?? ""}`).not.toMatch(/\{\w+\}/);
      }
    }
    // The key comes from the key map and ends the tooltip ("… · Taste E"); a tool without a key has none.
    const extrude = toolViews("body", context()).find((v) => v.id === "extrude");
    expect([extrude?.key, extrude?.tip?.endsWith(" · Taste E")]).toEqual(["E", true]);
    expect(toolViews("body", context()).find((v) => v.id === "hole")?.key).toBeUndefined();
  });

  it("refuses an id used twice, a group the tab does not have and a module that exports no tool, naming it", () => {
    const tool = { id: "x", group: "create", rank: 1, repeatable: false, glyph: "check", label: () => "X" } as const;
    expect(() => buildToolbarTools([], [{ file: "./toolbar/a.ts", tools: tool }, { file: "./toolbar/b.ts", tools: [tool] }])).toThrow(/"x" is registered twice/);
    expect(() => buildToolbarTools([], [{ file: "./toolbar/a.ts", tools: { ...tool, group: "dimension" } }])).toThrow(/"x" is in the group "dimension", which the body tab does not have/);
    expect(() => buildToolbarTools([], [{ file: "./toolbar/a.ts", tools: { nothing: true } }])).toThrow(/\.\/toolbar\/a\.ts does not default-export a toolbar tool/);
    expect(() => buildToolbarTools([], [{ file: "./toolbar/a.ts", tools: undefined }])).toThrow(/does not default-export/);
    // A tool that does not say whether the repeat key may start it is a mistake as well: nothing is repeatable by accident.
    const { repeatable: _repeatable, ...unsaid } = tool;
    expect(() => buildToolbarTools([], [{ file: "./toolbar/a.ts", tools: unsaid }])).toThrow(/"x" does not say whether it is repeatable/);
    // A kind whose id a module uses too is the same mistake.
    expect(() => buildToolbarTools([extrudeStep], [{ file: "./toolbar/a.ts", tools: { ...tool, id: "extrude" } }])).toThrow(/"extrude" is registered twice/);
  });

  it("sorts what it collects by rank, then by id", () => {
    const a = { id: "a", group: "create", rank: 5, repeatable: false, glyph: "check", label: () => "A" } as const;
    const b = { id: "b", group: "create", rank: 5, repeatable: false, glyph: "check", label: () => "B" } as const;
    const c = { id: "c", group: "create", rank: 1, repeatable: false, glyph: "check", label: () => "C" } as const;
    expect(buildToolbarTools([], [{ file: "f", tools: [b, a, c] }]).map((t) => t.id)).toEqual(["c", "a", "b"]);
  });
});

describe("the body tab", () => {
  const groups = (over: Parameters<typeof context>[0] = {}) => bodyGroups(context(over));
  const ids = (list: readonly ToolView[]) => list.map((v) => v.id);

  it("shows the same tools in the same groups as the fixed toolbar did, empty groups left out", () => {
    const [assembly, ...built] = groups();
    // Baugruppe: two buttons on the far left, no menu.
    expect([assembly!.id, ids(assembly!.buttons), ids(assembly!.menu)]).toEqual(["assembly", ["newComponent", "joint"], []]);
    expect(built.map((g) => g.id)).toEqual(["create", "modify", "construct", "inspect"]);
    // Erstellen: the four most used are the buttons, every other kind is in the menu in the order of its rank.
    expect(ids(built[0]!.buttons)).toEqual(["sketch", "extrude", "revolve", "hole"]);
    expect(ids(built[0]!.menu)).toEqual(["sweep", "loft", "box", "cylinder", "sphere", "torus", "coil", "pipe", "pattern", "mirror", "rib", "web", "emboss", "thread", "thicken"]);
    // Ändern: at most four buttons (A10), the others in the menu in the order of their ranks; the parameter dialog stays last.
    expect(ids(built[1]!.buttons)).toEqual(["pressPull", "fillet", "chamfer", "shell"]);
    // Konstruktion: the offset plane is the one button (a second one does not fit the row at the narrowest width in German); the other planes,
    // the axes, the points, the 3D curve and the coordinate system are in the menu.
    expect(ids(built[2]!.buttons)).toEqual(["constructionPlane-offset"]);
    expect(ids(built[2]!.menu)).toEqual([
      "constructionPlane-angle",
      "constructionPlane-midplane",
      "constructionPlane-tangent",
      "constructionPlane-tangentAngle",
      "constructionPlane-normalToCurve",
      "constructionPlane-twoLines",
      "constructionPlane-threePoints",
      "constructionPlane-alongPath",
      "constructionAxis-faceAxis",
      "constructionAxis-edge",
      "constructionAxis-twoPoints",
      "constructionAxis-normalToFace",
      "constructionAxis-twoPlanes",
      "constructionPoint-vertex",
      "constructionPoint-at",
      "constructionPoint-twoCurves",
      "constructionPoint-threePlanes",
      "constructionPoint-curvePlane",
      "constructionPoint-alongPath",
      "curve3d",
      "coordinateSystem",
    ]);
    expect(ids(built[3]!.buttons)).toEqual(["measure", "analysis"]);
    expect(ids(built[1]!.menu)).toEqual([
      "draft",
      "scale",
      "combine",
      "offsetFace",
      "replaceFace",
      "splitFace",
      "splitBody",
      "splitSilhouette",
      "move",
      "align",
      "remove",
      "delete",
      "recompute",
      "parameters",
      "material",
      "appearance",
      "materials",
      "bom",
    ]);
    // Prüfen has no menu. The group Einfügen has no tool: STL, OBJ and 3MF files come in through the import dialog.
    expect(built[3]!.menu).toEqual([]);
  });

  it("keeps the test ids the tests and the manual use", () => {
    expect(
      toolViews("body", context())
        .map((v) => v.testId)
        .sort(),
    ).toEqual(
      [
        "tool-align",
        "tool-analysis",
        "tool-appearance",
        "tool-bom",
        "tool-box",
        "tool-chamfer",
        "tool-coil",
        "tool-combine",
        "tool-constructionAxis-edge",
        "tool-constructionAxis-faceAxis",
        "tool-constructionAxis-normalToFace",
        "tool-constructionAxis-twoPlanes",
        "tool-constructionAxis-twoPoints",
        "tool-constructionPlane-alongPath",
        "tool-constructionPlane-angle",
        "tool-constructionPlane-midplane",
        "tool-constructionPlane-normalToCurve",
        "tool-constructionPlane-offset",
        "tool-constructionPlane-tangent",
        "tool-constructionPlane-tangentAngle",
        "tool-constructionPlane-threePoints",
        "tool-constructionPlane-twoLines",
        "tool-constructionPoint-alongPath",
        "tool-constructionPoint-at",
        "tool-constructionPoint-curvePlane",
        "tool-constructionPoint-threePlanes",
        "tool-constructionPoint-twoCurves",
        "tool-constructionPoint-vertex",
        "tool-coordinateSystem",
        "tool-curve3d",
        "tool-cylinder",
        "tool-delete",
        "tool-draft",
        "tool-emboss",
        "tool-extrude",
        "tool-fillet",
        "tool-hole",
        "tool-joint",
        "tool-loft",
        "tool-material",
        "tool-materials",
        "tool-measure",
        "tool-mirror",
        "tool-move",
        "tool-newComponent",
        "tool-offsetFace",
        "tool-parameters",
        "tool-pattern",
        "tool-pipe",
        "tool-pressPull",
        "tool-recompute",
        "tool-remove",
        "tool-replaceFace",
        "tool-revolve",
        "tool-rib",
        "tool-scale",
        "tool-shell",
        "tool-sketch",
        "tool-sphere",
        "tool-splitBody",
        "tool-splitFace",
        "tool-splitSilhouette",
        "tool-sweep",
        "tool-thicken",
        "tool-thread",
        "tool-torus",
        "tool-web",
      ].sort(),
    );
  });

  it("the planned tools stay visible and disabled with their reason, with no click", () => {
    // Every tool is built: the step kinds have their command, the others (Drücken/Ziehen, Löschen, Alle berechnen) their own module; a tool
    // without a state (toolbar/planned.ts, now empty) is the one that is only planned.
    const plannedTools = toolbarTools().filter((tool) => !("state" in tool));
    expect(plannedTools.map((tool) => tool.id)).toEqual([]);
    // A tool that stays planned (not in the register yet): a tool without a state says so in both languages, and has no click.
    const measure = { id: "measure", group: "inspect", rank: 90, repeatable: true, glyph: "ruler", label: () => "Messen" } as const;
    const later = toolViews("body", context(), [measure]).find((v) => v.id === "measure")!;
    expect(later.state.unavailable).toBe("Kommt in einer späteren Version.");
    expect(later.state.run).toBeUndefined();
    expect(toolViews("body", context({ t: english }), [measure]).find((v) => v.id === "measure")?.state.unavailable).toBe("Comes in a later version.");
  });

  it("extrude is the state of its function command: its reason, its running state and its start", () => {
    const start = vi.fn<() => void>();
    const ready = toolViews("body", context({ extrude: { start } })).find((v) => v.id === "extrude")!;
    expect(ready.state.unavailable).toBeUndefined();
    expect(ready.state.active).toBe(false);
    ready.state.run!(new Object() as DOMRect);
    expect(start).toHaveBeenCalledTimes(1);
    const why = "Zum Extrudieren braucht es eine fertige Skizze.";
    const blocked = toolViews("body", context({ extrude: { unavailable: why } })).find((v) => v.id === "extrude")!;
    expect(blocked.state.unavailable).toBe(why);
    const running = toolViews("body", context({ extrude: { active: true } })).find((v) => v.id === "extrude")!;
    expect(running.state.active).toBe(true);
  });

  it("a step kind with a slot but no function command is shown disabled, never missing", () => {
    const view = toolViews("body", context({ extrude: null })).find((v) => v.id === "extrude")!;
    expect(view.state.unavailable).toBe("Kommt in einer späteren Version.");
    expect(view.state.run).toBeUndefined();
  });

  it("the new sketch: disabled while the engine is not ready or a function dialog is open, highlighted while the plane is chosen", () => {
    const sketch = (over: Parameters<typeof context>[0]) => toolViews("body", context(over)).find((v) => v.id === "sketch")!;
    expect(sketch({}).state.unavailable).toBeUndefined();
    expect(sketch({ engineReady: false }).state.unavailable).toBe("Die Engine ist gerade nicht bereit.");
    expect(sketch({ extrude: { active: true } }).state.unavailable).toBe("Bestätige oder beende zuerst die offene Funktion.");
    // Not ready wins over a running command: the reason that cannot be fixed by the user's own dialog comes first.
    expect(sketch({ engineReady: false, extrude: { active: true } }).state.unavailable).toBe("Die Engine ist gerade nicht bereit.");
    expect(sketch({ pickingPlane: true }).state.active).toBe(true);
    expect(sketch({}).state.active).toBe(false);
    const onNewSketch = vi.fn<() => void>();
    sketch({ onNewSketch }).state.run!(new Object() as DOMRect);
    expect(onNewSketch).toHaveBeenCalledTimes(1);
  });

  it("the analysis tool is a menu button: its open state and its click hand over the rectangle of the button", () => {
    const onAnalysisMenu = vi.fn<(anchor: DOMRect) => void>();
    const analysis = toolViews("body", context({ analysisMenuOpen: true, onAnalysisMenu })).find((v) => v.id === "analysis")!;
    expect(analysis.variant).toBe("menu");
    expect(analysis.state.open).toBe(true);
    const rect = { left: 1 } as DOMRect;
    analysis.state.run!(rect);
    expect(onAnalysisMenu).toHaveBeenCalledWith(rect);
    expect(toolViews("body", context()).filter((v) => v.variant === "menu").map((v) => v.id)).toEqual(["analysis"]);
  });

  it("a new step kind with a slot appears in its group without a change to the toolbar", () => {
    const extra = { ...extrudeStep, toolbar: { group: "construct", rank: 10, button: true, repeatable: true, label: () => "Ebene" } } as const;
    const tool = stepTool(extra)!;
    expect(tool).toMatchObject({ id: "extrude", group: "construct", glyph: "fnExtrude" });
    const views = toolViews("body", context(), buildToolbarTools([extra], []));
    expect(layoutGroups("body", views).map((g) => g.id)).toEqual(["construct"]);
    expect(stepTool(sketchStep)).toBeNull();
  });
});

describe("the groups of a tab", () => {
  const ids = (list: readonly ToolView[]) => list.map((v) => v.id);

  it("show the tools marked as buttons and put the others into the menu, in rank order", () => {
    const [g] = layoutGroups("body", [view("c", "create", 30, false), view("a", "create", 10, true), view("b", "create", 20, true), view("d", "create", 40, false)]);
    expect(ids(g!.buttons)).toEqual(["a", "b"]);
    expect(ids(g!.menu)).toEqual(["c", "d"]);
  });

  it("never show more buttons than the row holds: the ones beyond that, by rank, go to the menu", () => {
    const many = Array.from({ length: MAX_GROUP_BUTTONS + 3 }, (_, i) => view(`t${i}`, "modify", i, true));
    const [g] = layoutGroups("body", many);
    expect(g!.buttons).toHaveLength(MAX_GROUP_BUTTONS);
    expect(ids(g!.buttons)).toEqual(["t0", "t1", "t2", "t3"]);
    expect(ids(g!.menu)).toEqual(["t4", "t5", "t6"]);
  });

  it("a group of small icon buttons holds two rows of four", () => {
    const many = Array.from({ length: MAX_COMPACT_BUTTONS + 2 }, (_, i) => view(`c${i}`, "constraints", i, true, true));
    const [g] = layoutGroups("sketch", many);
    expect(g!.compact).toBe(true);
    expect(g!.buttons).toHaveLength(8);
    expect(g!.menu).toHaveLength(2);
    expect(MAX_COMPACT_BUTTONS).toBe(8);
  });

  it("a group none of whose tools is marked still shows its first one, so it is never only a name", () => {
    const [g] = layoutGroups("body", [view("b", "inspect", 20, false), view("a", "inspect", 10, false)]);
    expect(ids(g!.buttons)).toEqual(["a"]);
    expect(ids(g!.menu)).toEqual(["b"]);
  });

  it("leave a group without a tool out and keep the order of the tab, whatever order the tools come in", () => {
    const built = layoutGroups("body", [view("i", "insert", 1, true), view("c", "create", 1, true), view("k", "construct", 1, true)]);
    expect(built.map((g) => g.id)).toEqual(["create", "construct", "insert"]);
    expect(layoutGroups("body", [])).toEqual([]);
  });

  it("break ties of the rank by id", () => {
    const [g] = layoutGroups("body", [view("b", "create", 1, true), view("a", "create", 1, true)]);
    expect(ids(g!.buttons)).toEqual(["a", "b"]);
  });
});

describe("the sketch tab", () => {
  it("every drawing tool says its group and the group is one of the sketch tab", () => {
    expect(drawTools.length).toBeGreaterThan(0);
    for (const m of drawTools) expect(TAB_GROUPS.sketch.map((g) => g.id)).toContain(m.toolbar.group);
  });

  it("builds Erstellen, Ändern, Bemaßen and Abhängigkeiten from the sketch tools, in their order", () => {
    const built = layoutGroups("sketch", drawTools.map(toolView));
    expect(built.map((g) => g.id)).toEqual(["create", "modify", "dimension", "constraints"]);
    expect(built[0]!.buttons.map((v) => v.id)).toEqual(["line", "rectangle", "circle"]);
    // Ändern: the buttons are fillet, trim and offset; the others are in the menu in their order, the tools of a family side by side.
    expect(built[1]!.buttons.map((v) => v.id)).toEqual(["fillet", "trim", "offset"]);
    expect(built[1]!.menu.map((v) => v.id)).toEqual(["chamferEqual", "chamferDistAngle", "chamferTwoDist", "extend", "break", "blend", "move", "scale", "patternEdit"]);
    expect(menuSections(built[1]!.menu).map((s) => s.map((v) => v.id))).toEqual([
      ["chamferEqual", "chamferDistAngle", "chamferTwoDist"],
      ["extend", "break"],
      ["blend"],
      ["move", "scale", "patternEdit"],
    ]);
    expect(built[2]!.buttons.map((v) => v.id)).toEqual(["dimension"]);
    // Abhängigkeiten: the constraint tools of the modules in constraints/, small icon buttons in the order of their numbers.
    const constraintIds = drawTools.filter((m) => m.toolbar.group === "constraints").map((m) => m.id);
    expect(built[3]!.buttons.map((v) => v.id)).toEqual(constraintIds.slice(0, MAX_COMPACT_BUTTONS));
    expect(built[3]!.compact).toBe(true);
    // The menu of a group holds the registered tools that are not its buttons, in their order (the order number, then the id).
    for (const g of built) {
      const expected = drawTools
        .filter((m) => m.toolbar.group === g.id && !g.buttons.some((b) => b.id === m.id))
        .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
        .map((m) => m.id);
      expect([g.id, g.menu.map((v) => v.id)]).toEqual([g.id, expected]);
    }
  });

  it("finds the constraint tools as modules of constraints/, in the group Abhängigkeiten, in their order; the eight most used are the buttons", () => {
    const modules = drawTools.filter((m) => m.toolbar.group === "constraints");
    // Row one: where things lie (coincident, horizontal, vertical, fix); row two: what two things do to each other (tangent, parallel, perpendicular, equal).
    const eight = ["coincident", "horizontal", "vertical", "fix", "tangent", "parallel", "perpendicular", "equal"];
    expect(modules.map((m) => m.id).slice(0, 8)).toEqual(eight);
    // The rest, in the menu in three sections: points, relations, and the command that sets constraints for the whole sketch.
    expect(modules.slice(8).map((m) => [m.id, m.toolbar.family])).toEqual([
      ["pointOnCurve", "point"],
      ["midpoint", "point"],
      ["concentric", "relation"],
      ["collinear", "relation"],
      ["symmetric", "relation"],
      ["curvature", "relation"],
      ["auto", "auto"],
    ]);
    expect(modules.filter((m) => m.toolbar.button === true).map((m) => m.id)).toEqual(eight);
    const grouped = layoutGroups("sketch", drawTools.map(toolView)).find((g) => g.id === "constraints")!;
    expect(grouped.buttons.map((v) => v.id)).toEqual(eight);
    expect(grouped.menu.map((v) => v.id)).toEqual(modules.slice(8).map((m) => m.id));
    for (const m of modules) {
      // Normal pointer (draws nothing), started again with the space bar, no key of its own (F13).
      expect([m.id, m.draws, m.repeatable, PRESETS.standard[`sketch:${m.id}`]]).toEqual([m.id, false, true, undefined]);
    }
    expect(Object.fromEntries(modules.map((m) => [m.id, m.glyph]))).toMatchObject({
      coincident: "cCoincident",
      horizontal: "cHorizontal",
      vertical: "cVertical",
      fix: "cFix",
      parallel: "cParallel",
      perpendicular: "cPerpendicular",
      equal: "cEqual",
      pointOnCurve: "cOnCurve",
      tangent: "cTangent",
      midpoint: "cMidpoint",
      concentric: "cConcentric",
      collinear: "cCollinear",
      symmetric: "cSymmetric",
      curvature: "cCurvature",
    });
    // They come after every drawing and modifying tool in the registry (and so in the order of the repeat key).
    const lastOther = Math.max(...drawTools.filter((m) => m.toolbar.group !== "constraints").map((m) => m.order));
    expect(Math.min(...modules.map((m) => m.order))).toBeGreaterThan(lastOther);
  });

  it("every sketch tool has its label in both languages (the toolbar and its menus read sketch.tools.<id>)", () => {
    for (const catalogue of [catalogues.de, catalogues.en]) {
      for (const m of drawTools) {
        const text = lookup(catalogue, `sketch.tools.${m.id}`);
        expect([m.id, text.trim() === "", /\{\w+\}/.test(text)]).toEqual([m.id, false, false]);
      }
    }
  });

  it("every tool of Ändern keeps the normal pointer (draws nothing) and starts again with the space bar", () => {
    const modify = drawTools.filter((m) => m.toolbar.group === "modify");
    expect(modify.map((m) => m.id).sort()).toEqual(["blend", "break", "chamferDistAngle", "chamferEqual", "chamferTwoDist", "extend", "fillet", "move", "offset", "patternEdit", "scale", "trim"]);
    for (const m of modify) expect([m.id, m.draws, m.repeatable]).toEqual([m.id, false, true]);
  });

  it("puts the parameter dialog of the register at the end of the Ändern menu, after the tools of the sketch tools, and keeps the three buttons", () => {
    const registry = toolViews("sketch", context());
    expect(registry.map((v) => v.id)).toEqual(["sketch-parameters"]);
    const views: ToolView[] = [...drawTools.map(toolView), ...registry];
    const modify = layoutGroups("sketch", views).find((g) => g.id === "modify")!;
    expect(modify.buttons.map((v) => v.id)).toEqual(["fillet", "trim", "offset"]);
    expect(modify.menu.at(-1)!.id).toBe("sketch-parameters");
    expect(modify.menu).toHaveLength(drawTools.filter((m) => m.toolbar.group === "modify").length - 3 + 1);
  });

  it("keeps the three buttons of the create group whatever else is registered, and the others are in its menu", () => {
    const built = layoutGroups("sketch", drawTools.map(toolView));
    const create = built.find((g) => g.id === "create")!;
    expect(create.buttons.map((v) => v.id)).toEqual(["line", "rectangle", "circle"]);
    for (const m of drawTools.filter((t) => t.toolbar.group === "create" && t.toolbar.button !== true)) expect(create.menu.map((v) => v.id)).toContain(m.id);
  });

  it("every tool in a group's menu says its family, and the tools of a family stand together in the order", () => {
    for (const group of TAB_GROUPS.sketch.map((g) => g.id)) {
      const inMenu = drawTools.filter((m) => m.toolbar.group === group && m.toolbar.button !== true);
      // Every tool of the menu says its family (the tool and the group are named in the failure).
      expect(inMenu.filter((m) => typeof m.toolbar.family !== "string").map((m) => `${group}/${m.id}`)).toEqual([]);
      const families = inMenu.map((m) => m.toolbar.family);
      const runs = families.filter((f, i) => f !== families[i - 1]);
      // No family comes twice: the order numbers keep the tools of a family in one run.
      expect([group, runs.length - new Set(runs).size]).toEqual([group, 0]);
    }
  });
});

describe("the families in a group's menu", () => {
  const menuOf = (views: ToolView[]) => layoutGroups("sketch", views)[0]!.menu;

  it("separate the entries into one section per family, where the family changes", () => {
    const views = [
      view("line", "create", 10, true, false, "line"),
      view("rectangle", "create", 20, true, false, "rectangle"),
      view("circle", "create", 30, true, false, "circle"),
      view("centerline", "create", 11, false, false, "line"),
      view("lineMidpoint", "create", 12, false, false, "line"),
      view("rectangle3p", "create", 21, false, false, "rectangle"),
      view("rectangleCenter", "create", 22, false, false, "rectangle"),
      view("circle2p", "create", 31, false, false, "circle"),
      view("arc3p", "create", 40, false, false, "arc"),
      view("arcCenter", "create", 41, false, false, "arc"),
    ];
    const menu = menuOf(views);
    // The order of the menu is the order numbers, so the families come out together.
    expect(menu.map((v) => v.id)).toEqual(["centerline", "lineMidpoint", "rectangle3p", "rectangleCenter", "circle2p", "arc3p", "arcCenter"]);
    expect(menuSections(menu).map((s) => s.map((v) => v.id))).toEqual([["centerline", "lineMidpoint"], ["rectangle3p", "rectangleCenter"], ["circle2p"], ["arc3p", "arcCenter"]]);
  });

  it("make one section when there is one family or none, and none for an empty menu", () => {
    expect(menuSections([])).toEqual([]);
    const one = [view("a", "create", 1, false, false, "arc"), view("b", "create", 2, false, false, "arc")];
    expect(menuSections(one)).toHaveLength(1);
    const none = [view("a", "create", 1, false), view("b", "create", 2, false)];
    expect(menuSections(none)).toHaveLength(1);
  });

  it("never put an entry with a family into a section of another family, with or without one", () => {
    const mixed = [view("a", "create", 1, false), view("b", "create", 2, false, false, "arc"), view("c", "create", 3, false, false, "arc"), view("d", "create", 4, false)];
    expect(menuSections(mixed).map((s) => s.map((v) => v.id))).toEqual([["a"], ["b", "c"], ["d"]]);
  });

  it("keep the family when two tools of different families have the same order number: the id decides, and the sections follow it", () => {
    const tie = [view("button", "create", 0, true), view("b", "create", 1, false, false, "circle"), view("a", "create", 1, false, false, "arc")];
    expect(menuSections(menuOf(tie)).map((s) => s.map((v) => v.id))).toEqual([["a"], ["b"]]);
  });
});
