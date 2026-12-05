// The words of a refused copy or paste: every reason a command gives has a calm sentence in both languages, a reason that is none of ours
// has none (the window then shows its failure dialog), and the selection of the view is turned into bodies without doubles.
import { describe, expect, it } from "vitest";
import { noticeOfError, noticeOfReason, type NoticeFacts } from "../../../app/src/clipboard/notice.ts";
import { bodiesOfSelection } from "../../../app/src/clipboard/use-clipboard.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

const facts: NoticeFacts = { content: { kind: "bodies", ids: ["b1"], names: ["Körper1"] }, sketchName: (id) => `Skizze ${id}` };
const REASONS = ["nothing_chosen", "clipboard_empty", "no_open_sketch", "sketch_open", "other_sketch", "source_gone", "on_original", "out_of_range", "not_over_view", "no_target", "projected_only", "constraints_only", "copy_source_gone"];

describe("the notice of a refusal", () => {
  it("has a sentence for every reason in both languages, never the key itself, and the sentences differ", () => {
    for (const language of ["de", "en"] as const) {
      const { t } = makeState(language);
      const words = REASONS.map((reason) => noticeOfReason(t, reason, undefined, facts));
      for (const w of words) {
        expect(w).toBeTypeOf("string");
        expect(w).not.toContain("steps.clipboard");
        expect(w).not.toMatch(/\{\w+\}/);
      }
      expect(new Set(words).size).toBe(REASONS.length);
    }
  });

  it("names the lost body and the sketch the elements belong to", () => {
    const { t } = makeState("de");
    expect(noticeOfReason(t, "source_gone", { names: ["Gehäuse"] }, facts)).toContain("„Gehäuse“");
    expect(noticeOfReason(t, "source_gone", undefined, facts)).toContain("„Körper1“");
    expect(noticeOfReason(t, "other_sketch", { sketch: "f7" }, facts)).toContain("Skizze f7");
  });

  it("says one original or several, in both languages", () => {
    const one = noticeOfReason(makeState("de").t, "source_gone", { names: ["Gehäuse"] }, facts)!;
    const several = noticeOfReason(makeState("de").t, "source_gone", { names: ["Gehäuse", "Deckel"] }, facts)!;
    expect(one).toContain("Das kopierte Original „Gehäuse“ gibt es nicht mehr");
    expect(several).toContain("Die kopierten Originale „Gehäuse“, „Deckel“ gibt es nicht mehr");
    expect(several).not.toContain("Das kopierte Original");
    const en = makeState("en").t;
    expect(noticeOfReason(en, "source_gone", { names: ["A"] }, facts)).toContain("The copied original “A” is not in the model any more");
    expect(noticeOfReason(en, "source_gone", { names: ["A", "B"] }, facts)).toContain("The copied originals “A”, “B” are not in the model any more");
  });

  it("words a copy that failed without the clipboard's old content or the word pasted", () => {
    const { t } = makeState("de");
    const text = noticeOfError(t, { code: "not_found", message: "x", details: { reason: "copy_source_gone" } }, facts)!;
    expect(text).not.toContain("Körper1");
    expect(text).not.toContain("eingefügt");
  });

  it("gives none for a reason that is not ours, and a notice for a busy answer; a failure without a reason is the failure dialog's", () => {
    const { t } = makeState("en");
    expect(noticeOfReason(t, "something_else", undefined, facts)).toBeNull();
    expect(noticeOfError(t, { code: "busy", message: "x" }, facts)).toBe(t("steps.clipboard.noticeBusy"));
    expect(noticeOfError(t, { code: "engine", message: "engine gone" }, facts)).toBeNull();
    expect(noticeOfError(t, { code: "refused", message: "x", details: { reason: "on_original" } }, facts)).toBe(t("steps.clipboard.noticeOnOriginal"));
    expect(noticeOfError(t, { code: "refused", message: "x", details: { reason: "not_copyable" } }, facts)).toBe(t("steps.clipboard.noticeNotCopyable"));
  });
});

describe("the bodies a selection stands for", () => {
  const doc = { components: [{ id: "root", name: "Teil", bodies: [{ id: "b1" }, { id: "b2" }, { id: "b3" }] }] } as never;
  it("takes a body, a face of it and a component, each body once and in the order chosen", () => {
    expect(bodiesOfSelection([{ kind: "face", bodyId: "b2", faceId: "x" }, { kind: "body", bodyId: "b2" }, { kind: "body", bodyId: "b1" }] as never, doc)).toEqual(["b2", "b1"]);
    expect(bodiesOfSelection([{ kind: "component", componentId: "root" }, { kind: "body", bodyId: "b3" }] as never, doc)).toEqual(["b1", "b2", "b3"]);
  });
  it("ignores what is no body: an edge, a sketch, nothing", () => {
    expect(bodiesOfSelection([{ kind: "edge", bodyId: "b1", edgeId: "e" }, { kind: "sketch", sketchId: "f1" }] as never, doc)).toEqual([]);
    expect(bodiesOfSelection([], doc)).toEqual([]);
  });
});
