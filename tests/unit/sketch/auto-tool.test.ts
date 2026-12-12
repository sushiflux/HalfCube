// The tool "auto" of the group Abhängigkeiten (screens/sketch/constraints/auto.ts): one click on its button does the work and the tool ends
// itself; the hint bar says how many constraints were set (or that none fit, that not all were checked, that the editor cannot do it); a
// refusal leaves everything as it was and the engine's dialog is the session's. Plus the words of the notices in both languages.
import { describe, expect, it, vi } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { ConstraintProposal, ProposeOutcome } from "../../../app/src/model/editors.ts";
import { noticeLines } from "../../../app/src/screens/sketch/notice-text.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { drawTools } from "../../../app/src/screens/sketch/draw-registry.ts";
import { isConstraintTool } from "../../../app/src/screens/sketch/tools.ts";
import { FakeEditor, FakeLayer } from "./fakes.ts";
import { PRESETS } from "../../../app/src/keys/presets.ts";

class ProposingEditor extends FakeEditor {
  proposals: ConstraintProposal[][] = [];
  answer: (proposals: readonly ConstraintProposal[]) => ProposeOutcome = (p) => ({ ok: true, added: p.map((_, i) => `k${i}`), dropped: [], proposalsCut: false });
  propose = (proposals: readonly ConstraintProposal[]): Promise<ProposeOutcome> => {
    this.proposals.push([...proposals]);
    return Promise.resolve(this.answer(proposals));
  };
}

function start<E extends FakeEditor>(editor: E, seed = true) {
  // Two lines that are a little off the axes: the rules find "horizontal" for both.
  if (seed) editor.seed({ points: [["p1", 0, 0], ["p2", 50, 0.2], ["p3", 0, 20], ["p4", 50, 20.1]], lines: [["l1", "p1", "p2"], ["l2", "p3", "p4"]] });
  const session = new SketchSession({
    editor,
    layer: new FakeLayer(editor),
    options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
    reject: () => Promise.resolve("cancel"),
    decimalComma: false,
  });
  return session;
}

const t = makeState("de").t;
const lines = (session: SketchSession): string[] => {
  const notice = session.getState().notice;
  return notice ? noticeLines(t, notice) : [];
};

describe("the tool auto", () => {
  it("is the last tool of the group (in its menu), without a key, repeatable and not drawing", () => {
    const module = drawTools.find((m) => m.id === "auto")!;
    expect(module).toMatchObject({ glyph: "cAuto", draws: false, repeatable: true, toolbar: { group: "constraints", family: "auto" } });
    expect(PRESETS.standard[`sketch:${module.id}`]).toBeUndefined();
    expect(isConstraintTool("auto")).toBe(true);
    const group = drawTools.filter((m) => m.toolbar.group === "constraints").sort((a, b) => a.order - b.order);
    expect(group.at(-1)!.id).toBe("auto");
  });

  it("one click proposes everything the sketch says, ends itself and says how many were set", async () => {
    const editor = new ProposingEditor();
    const session = start(editor);
    session.setTool("auto");
    await vi.waitFor(() => expect(session.getState().notice).not.toBeNull());
    expect(editor.proposals).toEqual([[{ kind: "horizontal", refs: ["l1"] }, { kind: "horizontal", refs: ["l2"] }]]);
    expect(session.getState().tool).toBe("select");
    expect(lines(session)).toEqual(["2 Abhängigkeiten gesetzt."]);
  });

  it("says one, none, and that not all were checked", async () => {
    const one = new ProposingEditor();
    one.answer = () => ({ ok: true, added: ["k0"], dropped: [{ kind: "horizontal", refs: ["l2"] }], proposalsCut: false });
    const s1 = start(one);
    s1.setTool("auto");
    await vi.waitFor(() => expect(lines(s1)).toEqual(["Eine Abhängigkeit gesetzt."]));

    const none = new ProposingEditor();
    const s2 = start(none, false);
    s2.setTool("auto");
    await vi.waitFor(() => expect(lines(s2)).toEqual(["Keine passenden Abhängigkeiten gefunden."]));
    expect(none.proposals).toEqual([]);

    const cut = new ProposingEditor();
    cut.answer = () => ({ ok: true, added: ["k0", "k1"], dropped: [], proposalsCut: true });
    const s3 = start(cut);
    s3.setTool("auto");
    await vi.waitFor(() => expect(lines(s3)).toEqual(["2 Abhängigkeiten gesetzt.", "Nicht alle geprüft, führe den Befehl erneut aus."]));
  });

  it("an editor that cannot check proposals gets a notice and nothing else happens", async () => {
    const editor = new FakeEditor();
    const session = start(editor);
    session.setTool("auto");
    await vi.waitFor(() => expect(session.getState().notice).toBe("autoUnavailable"));
    expect(session.getState().tool).toBe("select");
    expect(editor.calls.filter((c) => c.name === "addConstraint")).toEqual([]);
  });

  it("a refusal says nothing of its own (the session shows the dialog) and the tool still ends", async () => {
    const editor = new ProposingEditor();
    editor.answer = () => ({ ok: false, reason: "invalid", message: "No such reference." });
    const session = start(editor);
    session.setTool("auto");
    await vi.waitFor(() => expect(editor.proposals).toHaveLength(1));
    await vi.waitFor(() => expect(session.getState().tool).toBe("select"));
    expect(lines(session)).toEqual([]);
  });

  it("the repeat starts it again: a second run on the same sketch asks again", async () => {
    const editor = new ProposingEditor();
    const session = start(editor);
    session.setTool("auto");
    await vi.waitFor(() => expect(editor.proposals).toHaveLength(1));
    await vi.waitFor(() => expect(session.getState().tool).toBe("select"));
    session.setTool("auto");
    await vi.waitFor(() => expect(editor.proposals).toHaveLength(2));
  });
});

describe("the words of the notices", () => {
  it("are complete in German and English", () => {
    const de = makeState("de").t;
    const en = makeState("en").t;
    const set = (count: number) => ({ id: "lines" as const, lines: [{ kind: "autoSet" as const, count }, "autoCut" as const] });
    expect(noticeLines(de, set(0))[0]).toBe("Keine passenden Abhängigkeiten gefunden.");
    expect(noticeLines(en, set(0))[0]).toBe("No matching constraints found.");
    expect(noticeLines(en, set(1))[0]).toBe("One constraint added.");
    expect(noticeLines(en, set(7))[0]).toBe("7 constraints added.");
    for (const language of [de, en]) {
      expect(noticeLines(language, "autoUnavailable")[0]).not.toMatch(/sketch\.notice/);
      expect(noticeLines(language, set(2))[1]).not.toMatch(/sketch\.notice/);
    }
  });
});
