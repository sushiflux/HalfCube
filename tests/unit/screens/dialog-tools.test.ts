// The tools that open a dialog (physical material, appearance, materials, bill of materials, parameters) and the window events they send. A dialog that
// holds the model preview locks the tools of the toolbar (with the reason, so nothing runs into the void), a refusal is said in the status line in the
// right words, and the repeat key reports only what happens. The hosts' answers are the pure functions of commands/dialog-request.ts, run here on a real
// command workspace; the drawn dialogs and the real window are in tests/e2e.
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestAppearanceDialog } from "../../../app/src/commands/builtin-appearance.ts";
import { OPEN_MATERIAL_EVENT, requestMaterialDialog, type OpenMaterialRequest } from "../../../app/src/commands/builtin-material.ts";
import { answerClaiming, answerReading, claimBlockText, type DialogAnswer, type DialogRequest } from "../../../app/src/commands/dialog-request.ts";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { decideRepeat, type RepeatTarget } from "../../../app/src/screens/main/repeat-last-model.ts";
import { dialogLockReason, openDialogTool, refusalLine } from "../../../app/src/screens/main/toolbar-dialog.ts";
import { toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../app/src/screens/main/toolbar-types.ts";
import type { StepCommandUi } from "../../../app/src/steps/ui-types.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

function workspace() {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-dialog" }));
  return { store, workspace: new CommandWorkspace(store) };
}

function command(over: Partial<StepCommandUi> = {}): StepCommandUi {
  return { type: "extrude", active: false, isActive: () => false, unavailable: null, creating: false, start: vi.fn<() => void>(), edit: vi.fn<(featureId: string) => void>(), cancel: vi.fn<() => void>(), draft: null, editingId: null, editingName: null, overlay: null, ...over };
}

function context(over: Partial<ToolbarContext> = {}): ToolbarContext {
  const list = [command()];
  return {
    t: german,
    engineReady: true,
    commands: { list, active: list.find((c) => c.active) ?? null },
    pickingPlane: false,
    onNewSketch: vi.fn<() => void>(),
    analysisMenuOpen: false,
    onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
    ...over,
  };
}

describe("what keeps a dialog from taking the window", () => {
  it("names the dialog that holds the preview, an open sketch and an open undo group, in that order", () => {
    const { store, workspace: ws } = workspace();
    expect(ws.claimBlock).toBeNull();
    const group = store.beginGroup();
    expect(ws.claimBlock).toEqual({ kind: "gesture" });
    expect(ws.claimDialog("material")).toBeNull();
    group.close();
    const release = ws.claimDialog("material");
    expect(release).not.toBeNull();
    expect(ws.claimBlock).toEqual({ kind: "dialog", dialog: "material" });
    // The dialog is named first, also while a group is open too.
    const again = store.beginGroup();
    expect(ws.claimBlock).toEqual({ kind: "dialog", dialog: "material" });
    again.close();
    release!();
    expect(ws.claimBlock).toBeNull();
  });

  it("says in English what is in the way and what to do, and a dialog is not called a function", () => {
    expect(claimBlockText({ kind: "dialog", dialog: "material" })).toBe("The material dialog is open: confirm or close it first.");
    expect(claimBlockText({ kind: "sketch" })).toBe("A sketch is open: finish it first.");
    expect(claimBlockText({ kind: "gesture" })).toBe("Another change is in progress: try again in a moment.");
    for (const block of [{ kind: "dialog", dialog: "material" }, { kind: "sketch" }, { kind: "gesture" }] as const) expect(claimBlockText(block)).not.toContain("A function is open");
  });
});

describe("the host's answer to a request for a dialog", () => {
  it("a dialog that takes the preview opens and holds it, and is refused with the reason while something else holds the window", () => {
    const { store, workspace: ws } = workspace();
    let release: (() => void) | null = null;
    const claim = () => {
      release = ws.claimDialog("appearance");
      return release !== null;
    };
    const first = { handled: false };
    expect(answerClaiming(first, ws, claim)).toBe(true);
    expect(first).toEqual({ handled: true });
    expect(ws.dialog).toBe("appearance");
    // Another dialog of the same kind is refused, naming the dialog (not "a function").
    const second: DialogRequest = { handled: false };
    expect(answerClaiming(second, ws, () => ws.claimDialog("material") !== null)).toBe(false);
    expect(second).toEqual({ handled: false, refused: "The appearance dialog is open: confirm or close it first.", refusedBy: "dialog" });
    release!();
    const group = store.beginGroup();
    const third: DialogRequest = { handled: false };
    expect(answerClaiming(third, ws, claim)).toBe(false);
    expect(third).toEqual({ handled: false, refused: "Another change is in progress: try again in a moment.", refusedBy: "gesture" });
    group.close();
  });

  it("a dialog that only reads opens during a sketch or a gesture, and is refused only while a dialog or function holds the preview", () => {
    const { store, workspace: ws } = workspace();
    const group = store.beginGroup();
    const open = { handled: false };
    expect(answerReading(open, ws)).toBe(true);
    expect(open.handled).toBe(true);
    group.close();
    const release = ws.claimDialog("extrude")!;
    const refused: DialogRequest = { handled: false };
    expect(answerReading(refused, ws)).toBe(false);
    expect(refused.refused).toBe("The extrude dialog is open: confirm or close it first.");
    expect(refused.refusedBy).toBe("dialog");
    release();
  });
});

describe("asking the window for a dialog", () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  function listen(answer: (request: OpenMaterialRequest) => void): void {
    const target = new EventTarget();
    target.addEventListener(OPEN_MATERIAL_EVENT, (event) => answer((event as CustomEvent<OpenMaterialRequest>).detail));
    (globalThis as { window?: unknown }).window = target;
  }

  it("carries what kept the dialog from opening, so the interface says it in its own words", () => {
    expect(requestMaterialDialog()).toEqual({ ok: false, reason: "No main window is listening." });
    const { workspace: ws } = workspace();
    const hold = ws.claimDialog("appearance")!;
    listen((request) => {
      answerClaiming(request, ws, () => ws.claimDialog("material") !== null);
    });
    const answer = requestMaterialDialog();
    expect(answer).toEqual({ ok: false, reason: "The appearance dialog is open: confirm or close it first.", by: "dialog" });
    hold();
    expect(requestMaterialDialog()).toEqual({ ok: true });
    expect(ws.dialog).toBe("material");
  });

  it("every dialog of the toolbar answers the same way when no window listens", () => {
    expect(requestAppearanceDialog()).toEqual({ ok: false, reason: "No main window is listening." });
  });
});

describe("the toolbar while a dialog holds the window", () => {
  const find = (views: ReturnType<typeof toolViews>, id: string) => views.find((v) => v.id === id)!;
  const DIALOG_OPEN = "Ein Dialog ist offen. Bestätige oder schließe ihn zuerst.";

  it("locks every tool that is not on with the reason, so a click or the repeat key does not start into the void", () => {
    const views = toolViews("body", context({ dialog: "material" }));
    for (const id of ["extrude", "sketch", "material", "appearance", "bom", "materials", "parameters"]) {
      const view = find(views, id);
      expect({ id, unavailable: view.state.unavailable, run: view.state.run }).toEqual({ id, unavailable: DIALOG_OPEN, run: undefined });
    }
    // Without a dialog the same tools can be used.
    const free = toolViews("body", context({ dialog: null }));
    expect(find(free, "material").state.unavailable).toBeUndefined();
    expect(find(free, "material").state.run).toBeTypeOf("function");
    expect(toolViews("body", context()).every((v) => v.state.unavailable !== DIALOG_OPEN)).toBe(true);
  });

  it("says it in English too", () => {
    expect(find(toolViews("body", context({ dialog: "appearance", t: english })), "bom").state.unavailable).toBe("A dialog is open. Confirm or close it first.");
  });

  it("leaves a function's own text and its own running tool alone: the function says what is open, and its tool ends it", () => {
    const running = command({ active: true });
    const views = toolViews("body", context({ dialog: "extrude", commands: { list: [running], active: running } }));
    expect(find(views, "extrude").state.unavailable).toBeUndefined();
    expect(find(views, "extrude").state.active).toBe(true);
    expect(find(views, "material").state.unavailable).toBe("Bestätige oder beende zuerst die offene Funktion.");
    expect(dialogLockReason(context({ dialog: "extrude", commands: { list: [running], active: running } }))).toBeUndefined();
  });

  it("the repeat key does nothing for a locked dialog tool, in particular not for the dialog that is open itself", () => {
    const targetsOf = (ctx: ToolbarContext): RepeatTarget[] =>
      toolViews("body", ctx)
        .filter((v) => v.repeatable)
        .map((v) => ({ id: v.id, label: v.label, unavailable: v.state.unavailable ?? (v.state.run ? null : "not yet") }));
    // The material dialog is open and the user pressed Space: the last command is that very dialog.
    expect(decideRepeat("material", false, targetsOf(context({ dialog: "material" })))).toEqual({ kind: "idle", why: "unavailable" });
    // Closed: it starts again.
    expect(decideRepeat("material", false, targetsOf(context({ dialog: null })))).toMatchObject({ kind: "start", target: { id: "material" } });
  });
});

describe("a tool that asks for its dialog", () => {
  it("says in the status line why it was refused, in the words of the interface, and answers false", () => {
    for (const [by, text] of [
      ["dialog", "Ein Dialog ist offen. Bestätige oder schließe ihn zuerst."],
      ["sketch", "Beende zuerst die Skizze."],
      ["gesture", "Eine Änderung läuft gerade. Versuche es gleich noch einmal."],
    ] as const) {
      const onToolRefused = vi.fn<(text: string) => void>();
      const answer: DialogAnswer = { ok: false, reason: "english", by };
      expect(openDialogTool({ t: german, onToolRefused }, () => answer)).toBe(false);
      expect(onToolRefused).toHaveBeenCalledWith(text);
    }
    expect(refusalLine(german, { ok: false, reason: "No main window is listening." })).toBe("Der Dialog konnte nicht geöffnet werden.");
    expect(refusalLine(english, { ok: false, reason: "x", by: "gesture" })).toBe("A change is in progress. Try again in a moment.");
  });

  it("says nothing and answers true when the dialog opened", () => {
    const onToolRefused = vi.fn<(text: string) => void>();
    expect(openDialogTool({ t: german, onToolRefused }, () => ({ ok: true }))).toBe(true);
    expect(onToolRefused).not.toHaveBeenCalled();
  });

  it("the tools of the register hand a refusal to the window and the click's answer to the repeat key", () => {
    const onToolRefused = vi.fn<(text: string) => void>();
    const { workspace: ws } = workspace();
    const target = new EventTarget();
    target.addEventListener(OPEN_MATERIAL_EVENT, (event) => {
      answerClaiming((event as CustomEvent<OpenMaterialRequest>).detail, ws, () => ws.claimDialog("material") !== null);
    });
    (globalThis as { window?: unknown }).window = target;
    try {
      const material = toolViews("body", context({ onToolRefused })).find((v) => v.id === "material")!;
      const hold = ws.claimDialog("appearance")!;
      expect(material.state.run!(new Object() as DOMRect)).toBe(false);
      expect(onToolRefused).toHaveBeenCalledWith("Ein Dialog ist offen. Bestätige oder schließe ihn zuerst.");
      hold();
      expect(material.state.run!(new Object() as DOMRect)).toBe(true);
      expect(onToolRefused).toHaveBeenCalledTimes(1);
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});
