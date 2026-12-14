// "Letzte Aktion wiederholen" (the Space bar): one last command per context, what counts as repeatable (declared where the tools are
// declared), when the key does nothing, and where the focus must be. The rules are pure (repeat-last-model.ts); the real window, the status line
// and the layout are in tests/e2e/specs/repeat-last.spec.ts.
import { describe, expect, it, vi } from "vitest";
import {
  RepeatMemory,
  decideRepeat,
  focusZoneOf,
  isRepeatKey,
  sketchIsBusy,
  type RepeatKeyEvent,
  type RepeatKeyFacts,
  type RepeatTarget,
} from "../../../app/src/screens/main/repeat-last-model.ts";
import { toolbarTools, toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../app/src/screens/main/toolbar-types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { isConstraintTool, isRepeatableTool, repeatableToolIds } from "../../../app/src/screens/sketch/tools.ts";
import type { ToolId } from "../../../app/src/screens/sketch/tool.ts";
import { allSteps, descriptorOf } from "../../../app/src/steps/registry.ts";
import { creatingKindOf } from "../../../app/src/steps/use-step-commands.ts";
import type { StepCommandUi } from "../../../app/src/steps/ui-types.ts";
import { FakeEditor, FakeLayer, px } from "../sketch/fakes.ts";

const target = (id: string, unavailable: string | null = null): RepeatTarget => ({ id, label: id.toUpperCase(), unavailable });

describe("the memory", () => {
  it("is empty at the start, in both contexts", () => {
    const memory = new RepeatMemory();
    expect(memory.recall("part")).toBeNull();
    expect(memory.recall("sketch")).toBeNull();
  });

  it("keeps the last command of each context and nothing else, the part's and the sketch's apart", () => {
    const memory = new RepeatMemory();
    memory.note("part", "extrude");
    expect(memory.recall("sketch")).toBeNull();
    memory.note("sketch", "line");
    memory.note("sketch", "rectangle");
    memory.note("part", "sketch");
    expect(memory.recall("part")).toBe("sketch");
    expect(memory.recall("sketch")).toBe("rectangle");
    // The same command again keeps it (the key itself notes what it starts).
    memory.note("part", "sketch");
    expect(memory.recall("part")).toBe("sketch");
  });

  it("is one memory per window: another one knows nothing of it", () => {
    const first = new RepeatMemory();
    first.note("part", "extrude");
    expect(new RepeatMemory().recall("part")).toBeNull();
  });
});

describe("what the key does", () => {
  const targets = [target("extrude"), target("sketch"), target("hole", "Kommt in einer späteren Version.")];

  it("starts the last command when it is offered and can be used", () => {
    expect(decideRepeat("extrude", false, targets)).toEqual({ kind: "start", target: target("extrude") });
  });

  it("does nothing at the start, when nothing was started yet", () => {
    expect(decideRepeat(null, false, targets)).toEqual({ kind: "idle", why: "nothing" });
  });

  it("does nothing while a command is still running, whatever was started before", () => {
    expect(decideRepeat("extrude", true, targets)).toEqual({ kind: "idle", why: "busy" });
    expect(decideRepeat(null, true, targets)).toEqual({ kind: "idle", why: "busy" });
  });

  it("does nothing when the last command is disabled now, or is not offered any more", () => {
    expect(decideRepeat("hole", false, targets)).toEqual({ kind: "idle", why: "unavailable" });
    expect(decideRepeat("measure", false, targets)).toEqual({ kind: "idle", why: "unavailable" });
    expect(decideRepeat("extrude", false, [])).toEqual({ kind: "idle", why: "unavailable" });
  });

  it("does nothing for a tool that is on already and waits for its first point", () => {
    expect(decideRepeat("line", false, [target("line")], "line")).toEqual({ kind: "idle", why: "already" });
    // Another tool is on (the select tool, a constraint): the last one starts.
    expect(decideRepeat("line", false, [target("line")], "select")).toEqual({ kind: "start", target: target("line") });
  });

  it("a sketch tool is busy once its first point is set, a value is typed or a dimension box is open, or the sketch is being finished", () => {
    const calm = { inProgress: false, dimEdit: null, typed: null };
    expect(sketchIsBusy(calm, false)).toBe(false);
    expect(sketchIsBusy({ ...calm, inProgress: true }, false)).toBe(true);
    expect(sketchIsBusy({ ...calm, dimEdit: { id: null } }, false)).toBe(true);
    expect(sketchIsBusy({ ...calm, typed: { fields: [] } }, false)).toBe(true);
    expect(sketchIsBusy(calm, true)).toBe(true);
  });
});

describe("the key and the focus", () => {
  const space: RepeatKeyEvent = { code: "Space", ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, repeat: false, isComposing: false, defaultPrevented: false };
  const page: RepeatKeyFacts = { zone: "page", inert: false, menuOpen: false };

  it("is a plain Space, on the page or in the 3D view", () => {
    expect(isRepeatKey(space, page)).toBe(true);
    expect(isRepeatKey(space, { ...page, zone: "view" })).toBe(true);
  });

  it("is no other key", () => {
    for (const code of ["Enter", "NumpadEnter", "Tab", "Escape", "KeyE", "Digit1", "Backspace", "", "space"]) expect(isRepeatKey({ ...space, code }, page)).toBe(false);
  });

  it("leaves Space with Ctrl, Alt (also AltGr), Meta or Shift to other shortcuts", () => {
    for (const mod of ["ctrlKey", "altKey", "metaKey", "shiftKey"] as const) expect(isRepeatKey({ ...space, [mod]: true }, page)).toBe(false);
    expect(isRepeatKey({ ...space, ctrlKey: true, altKey: true }, page)).toBe(false);
  });

  it("leaves a held key, a key an earlier handler took and a key of an input method alone", () => {
    expect(isRepeatKey({ ...space, repeat: true }, page)).toBe(false);
    expect(isRepeatKey({ ...space, defaultPrevented: true }, page)).toBe(false);
    expect(isRepeatKey({ ...space, isComposing: true }, page)).toBe(false);
  });

  it("is not ours while a dialog covers the window, a menu is open, or the focus is on something that uses Space itself", () => {
    expect(isRepeatKey(space, { ...page, inert: true })).toBe(false);
    expect(isRepeatKey(space, { ...page, menuOpen: true })).toBe(false);
    expect(isRepeatKey(space, { ...page, zone: "other" })).toBe(false);
  });
});

describe("where the focus is", () => {
  /** An element as the key handler sees it: it matches a selector or not. */
  const element = (matches: (selector: string) => boolean) => ({ matches });
  const body = {};
  const root = {};
  const dom = { body, documentElement: root };
  const viewOnly = (selector: string) => selector.includes("canvas") && selector.includes("[data-view-area]");

  it("nothing focused is the page: the body, the document element, no target, the window or the document", () => {
    for (const target of [body, root, null, undefined, {}]) expect(focusZoneOf(target, dom)).toBe("page");
  });

  it("the canvas of the 3D view and the area around it are the view", () => {
    expect(focusZoneOf(element(viewOnly), dom)).toBe("view");
  });

  it("every other element is something that keeps its Space: fields, selects, buttons, menu entries, tree rows, dialogs and the controls over the view", () => {
    const control = element(() => false);
    for (const name of ["a text field", "a select", "a contenteditable", "a button", "a menu entry", "a tree row", "a dialog", "the axis navigator"]) {
      expect([name, focusZoneOf(control, dom)]).toEqual([name, "other"]);
    }
  });
});

describe("what is repeatable is declared with the tools", () => {
  const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
  const command = (over: Partial<StepCommandUi> = {}): StepCommandUi => ({
    type: "extrude",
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
    commands: { list: [command()], active: null },
    pickingPlane: false,
    onNewSketch: vi.fn<() => void>(),
    analysisMenuOpen: false,
    onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
    ...over,
  });

  it("every tool of the toolbar says it, and every tool that makes a feature, a construction or a sketch is repeatable, only the menu button is not", () => {
    expect(toolbarTools().map((tool) => [tool.id, typeof tool.repeatable])).toEqual(toolbarTools().map((tool) => [tool.id, "boolean"]));
    expect(
      toolbarTools()
        .filter((tool) => tool.repeatable)
        .map((tool) => tool.id)
        .sort(),
    ).toEqual([
      "align",
      "appearance",
      "box",
      "chamfer",
      "coil",
      "combine",
      "constructionAxis-edge",
      "constructionAxis-faceAxis",
      "constructionAxis-normalToFace",
      "constructionAxis-twoPlanes",
      "constructionAxis-twoPoints",
      "constructionPlane-alongPath",
      "constructionPlane-angle",
      "constructionPlane-midplane",
      "constructionPlane-normalToCurve",
      "constructionPlane-offset",
      "constructionPlane-tangent",
      "constructionPlane-tangentAngle",
      "constructionPlane-threePoints",
      "constructionPlane-twoLines",
      "constructionPoint-alongPath",
      "constructionPoint-at",
      "constructionPoint-curvePlane",
      "constructionPoint-threePlanes",
      "constructionPoint-twoCurves",
      "constructionPoint-vertex",
      "coordinateSystem",
      "curve3d",
      "cylinder",
      "draft",
      "emboss",
      "extrude",
      "fillet",
      "hole",
      "loft",
      "material",
      "measure",
      "meshImport",
      "mirror",
      "move",
      "offsetFace",
      "pattern",
      "pipe",
      "pressPull",
      "remove",
      "replaceFace",
      "revolve",
      "rib",
      "scale",
      "shell",
      "sketch",
      "sphere",
      "splitBody",
      "splitFace",
      "splitSilhouette",
      "sweep",
      "thicken",
      "thread",
      "torus",
      "web",
    ]);    expect(toolbarTools().find((tool) => tool.id === "analysis")?.repeatable).toBe(false);
    expect(toolViews("body", context()).find((view) => view.id === "analysis")?.repeatable).toBe(false);
  });

  it("a step kind with a tool says it in its descriptor, and its tool has the same id the kind has", () => {
    expect(descriptorOf("extrude")?.toolbar?.repeatable).toBe(true);
    const kinds = allSteps().filter((s) => s.toolbar);
    expect(kinds.map((step) => [step.type, toolbarTools().find((tool) => tool.id === step.type)?.repeatable])).toEqual(kinds.map((step) => [step.type, step.toolbar?.repeatable]));
  });

  it("a click on a repeatable tool tells the window first, then starts it; a tool that is no command of its own tells nothing", () => {
    const order: string[] = [];
    const started = vi.fn<(id: string) => void>((id) => order.push(`started ${id}`));
    const onNewSketch = vi.fn<() => void>(() => order.push("new sketch"));
    const onAnalysisMenu = vi.fn<(anchor: DOMRect) => void>(() => order.push("analysis menu"));
    const views = toolViews("body", context({ onToolStarted: started, onNewSketch, onAnalysisMenu }));
    views.find((view) => view.id === "sketch")!.state.run!(new Object() as DOMRect);
    expect(order).toEqual(["started sketch", "new sketch"]);
    views.find((view) => view.id === "analysis")!.state.run!(new Object() as DOMRect);
    expect(started).toHaveBeenCalledTimes(1);
    expect(order[2]).toBe("analysis menu");
    // Without the window's callback a click is the plain start.
    const plain = toolViews("body", context({ onNewSketch })).find((view) => view.id === "sketch")!;
    plain.state.run!(new Object() as DOMRect);
    expect(onNewSketch).toHaveBeenCalledTimes(2);
  });

  it("a tool that is disabled has no click to remember, so the key never starts it", () => {
    const started = vi.fn<(id: string) => void>();
    // A tool that stays planned (not in the register yet): it has no state, so no click.
    const measure = { id: "measure", group: "inspect", rank: 90, repeatable: true, glyph: "ruler", label: () => "Messen" } as const;
    const planned = toolViews("body", context({ onToolStarted: started }), [measure]).find((view) => view.id === "measure")!;
    expect(planned.state.run).toBeUndefined();
    expect(planned.state.unavailable).toBe("Kommt in einer späteren Version.");
    expect(started).not.toHaveBeenCalled();
  });

  it("every sketch tool says it: the drawing tools and the dimension tool are repeatable, so are the constraints, selecting is not", () => {
    expect(drawTools.map((module) => [module.id, typeof module.repeatable])).toEqual(drawTools.map((module) => [module.id, "boolean"]));
    // Every registered tool that says so (the drawing, modifying and dimension tools and the constraints), in the registry's order.
    expect([...repeatableToolIds]).toEqual(drawTools.filter((module) => module.repeatable).map((module) => module.id));
    // The constraints come last: their order numbers are above those of every other tool.
    const constraints = repeatableToolIds.filter((id) => isConstraintTool(id));
    expect(constraints.length).toBeGreaterThanOrEqual(8);
    expect(repeatableToolIds.slice(-constraints.length)).toEqual(constraints);
    for (const id of ["line", "rectangle", "circle", "dimension"] as const) expect(repeatableToolIds).toContain(id);
    expect(repeatableToolIds.filter((id) => !isRepeatableTool(id))).toEqual([]);
    expect(isRepeatableTool("select")).toBe(false);
    expect(isRepeatableTool("nothing-like-this" as ToolId)).toBe(false);
  });
});

describe("the sketch tells the window which tool the user chose", () => {
  function sessionWith(onTool: (id: ToolId) => void): SketchSession {
    const editor = new FakeEditor();
    return new SketchSession({
      editor,
      layer: new FakeLayer(editor),
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: () => Promise.resolve("cancel"),
      decimalComma: false,
      onTool,
    });
  }
  const press = (session: SketchSession, key: string) => session.key({ key, ctrl: false, alt: false, meta: false, shift: false });

  it("says nothing for the tool the session starts with, and every choice after that: a button, a key, Esc and the repeat key's own start", () => {
    const chosen: ToolId[] = [];
    const session = sessionWith((id) => chosen.push(id));
    expect(chosen).toEqual([]);
    session.toggleTool("line");
    session.toggleTool("line");
    press(session, "R");
    press(session, "Escape");
    session.setTool("circle");
    expect(chosen).toEqual(["line", "select", "rectangle", "select", "circle"]);
  });

  it("the memory keeps the last repeatable one of them: choosing the select tool is no command", () => {
    const memory = new RepeatMemory();
    const session = sessionWith((id) => {
      if (isRepeatableTool(id)) memory.note("sketch", id);
    });
    session.setTool("rectangle");
    press(session, "Escape");
    expect(session.getState().tool).toBe("select");
    expect(memory.recall("sketch")).toBe("rectangle");
    // The repeat key's decision: the last one is offered, nothing is on, so it starts again.
    const targets = repeatableToolIds.map((id) => target(id));
    expect(decideRepeat(memory.recall("sketch"), sketchIsBusy(session.getState(), false), targets, session.getState().tool)).toMatchObject({ kind: "start", target: { id: "rectangle" } });
  });

  it("the key's decision waits while the tool is in the middle of its input, and starts again once it is calm", async () => {
    const memory = new RepeatMemory();
    const session = sessionWith((id) => {
      if (isRepeatableTool(id)) memory.note("sketch", id);
    });
    const targets = repeatableToolIds.map((id) => target(id));
    const decide = () => decideRepeat(memory.recall("sketch"), sketchIsBusy(session.getState(), false), targets, session.getState().tool);
    session.setTool("rectangle");
    expect(sketchIsBusy(session.getState(), false)).toBe(false);
    const [x, y] = px(10, 10);
    session.pointerMove(x, y);
    await session.pointerDown(x, y);
    await session.pointerUp(x, y);
    // The first corner is set: the tool is in the middle of an input.
    expect(session.getState().inProgress).toBe(true);
    expect(decide()).toEqual({ kind: "idle", why: "busy" });
    // Esc takes the first corner back, the tool stays on: it is the last one and it is on already, so there is nothing to start.
    press(session, "Escape");
    expect(session.getState()).toMatchObject({ tool: "rectangle", inProgress: false });
    expect(decide()).toEqual({ kind: "idle", why: "already" });
    // A second Esc leaves the tool; now the key brings it back.
    press(session, "Escape");
    expect(session.getState().tool).toBe("select");
    expect(decide()).toMatchObject({ kind: "start", target: { id: "rectangle" } });
  });
});

describe("the command the repeat key remembers when one command hands over to another", () => {
  const running = (type: string, over: { creating?: boolean; handedOver?: boolean } = {}) => ({ type, creating: over.creating ?? true, ...(over.handedOver === undefined ? {} : { handedOver: over.handedOver }) });

  it("is the kind that makes a new step, and none while nothing does", () => {
    expect(creatingKindOf([running("extrude", { creating: false }), running("fillet", { creating: false })])).toBeNull();
    expect(creatingKindOf([running("extrude", { creating: false }), running("fillet")])).toBe("fillet");
  });

  it("skips a command that another command started for the user (Drücken/Ziehen handing a sketch area to the extrusion): the command the user started stays the last", () => {
    expect(creatingKindOf([running("extrude", { handedOver: true })])).toBeNull();
    // The memory is then left as the toolbar click made it.
    const memory = new RepeatMemory();
    memory.note("part", "pressPull");
    const kind = creatingKindOf([running("extrude", { handedOver: true })]);
    if (kind !== null) memory.note("part", kind);
    expect(memory.recall("part")).toBe("pressPull");
    // A command the user starts himself (the key E, the toolbar) is still remembered.
    expect(creatingKindOf([running("extrude", { handedOver: false })])).toBe("extrude");
  });
});
