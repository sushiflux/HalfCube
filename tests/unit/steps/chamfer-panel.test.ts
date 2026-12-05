// The chamfer dialog as the frame draws it: the rows of each kind of a set (the fields of another kind take no room), the sets with their own titles, the
// pick fields with their words, the messages in both languages, and that a failed step says which set it is about. Static markup of the real panel over a
// made-up state (a frame that gets an invalid field set throws, so rendering also checks the field list).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { ChamferCommand, ChamferState, SetState } from "../../../app/src/steps/chamfer/command.ts";
import { ChamferPanel } from "../../../app/src/steps/chamfer/Dialog.tsx";
import { defaultSetForm } from "../../../app/src/steps/chamfer/form.ts";
import { failureText } from "../../../app/src/steps/chamfer/messages.ts";
import type { ChamferKind } from "../../../app/src/steps/chamfer/spec.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const doc = KIND_SAMPLES.box();
const form = defaultSetForm({ settings: doc.settings, decimalComma: true });
const set = (key: number, kind: ChamferKind = "equal", edges = [{ body: "b1", edge: "f2:end:l1" }], flip = false): SetState => ({ key, edges, kind, flip, form, errors: {} });
const base: ChamferState = {
  phase: "dialog",
  mode: "create",
  featureId: "f11",
  name: "Fase1",
  sets: [set(1)],
  active: 0,
  touched: false,
  baseReady: true,
  invalid: null,
  pending: false,
  confirming: false,
  failure: null,
};

const command = new Proxy({}, { get: (_t, name) => (name === "hasErrors" ? () => false : () => undefined) }) as unknown as ChamferCommand;
const html = (state: ChamferState) => renderToStaticMarkup(createElement(ChamferPanel, { command, state, doc }));
/** The message line as the user sees it (the reserved copies of every other message are invisible and not part of it). */
const hintOf = (markup: string): string => /data-testid="chamfer-hint"[^>]*>([^<]*)</.exec(markup)?.[1] ?? "";
/** The test ids of the number fields in the order of the page. */
const fieldIds = (markup: string) => [...markup.matchAll(/data-testid="(chamfer-(?:distance2?|angle)-\d+)"/g)].map((m) => m[1]);

describe("the chamfer dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  it("draws the number rows of the kind of each set and no room for the fields of another kind", () => {
    expect(fieldIds(html(base))).toEqual(["chamfer-distance-1"]);
    expect(fieldIds(html({ ...base, sets: [set(1, "twoDistances")] }))).toEqual(["chamfer-distance-1", "chamfer-distance2-1"]);
    expect(fieldIds(html({ ...base, sets: [set(1, "distanceAngle")] }))).toEqual(["chamfer-distance-1", "chamfer-angle-1"]);
    expect(fieldIds(html({ ...base, sets: [set(1), set(2, "distanceAngle")], active: 1 }))).toEqual(["chamfer-distance-1", "chamfer-distance-2", "chamfer-angle-2"]);
  });

  it("names the kinds, the sets and the chosen edges by their words, never by an id", () => {
    const out = html({ ...base, sets: [set(1), set(2, "twoDistances", [{ body: "b1", edge: "f2:end:l2" }], true)] });
    expect(out).toContain("Satz 1");
    expect(out).toContain("Satz 2");
    expect(out).toContain("Gleicher Abstand");
    expect(out).toContain("Zwei Abstände");
    expect(out).toContain("Abstand und Winkel");
    expect(out).toContain("Seiten tauschen");
    expect(out).toContain("Abstand 1");
    expect(out).toContain("Abstand 2");
    expect(out).not.toContain(">b1<");
    expect(out).not.toContain("f2:end:l1");
    // A set that has no edge says so quietly.
    expect(html({ ...base, sets: [set(1, "equal", [])], invalid: { kind: "noEdges" } })).toContain("Keine Kante gewählt");
  });

  it("says the hint of the active set's kind while nothing is wrong, and what is missing quietly", () => {
    expect(hintOf(html(base))).toContain("gleichen Abstand");
    expect(hintOf(html({ ...base, sets: [set(1, "twoDistances")] }))).toContain("Abstand 1 misst auf der ersten Fläche");
    expect(hintOf(html({ ...base, sets: [set(1, "distanceAngle")] }))).toContain("im Winkel dazu");
    // Nothing chosen yet is said by the pick field, not scolded in the message line.
    expect(hintOf(html({ ...base, sets: [set(1, "equal", [])], invalid: { kind: "noEdges" } }))).toContain("gleichen Abstand");
    expect(hintOf(html({ ...base, sets: [set(1), set(2, "equal", [])], invalid: { kind: "emptySet", set: 2 } }))).toBe("Satz 2 hat keine Kanten. Wähle seine Kanten oder entferne den Satz.");
  });

  it("says a number that does not read once it was used, in the words of its field, with the set when there are several", () => {
    const bad = (kind: ChamferKind, field: "distance" | "distance2" | "angle", error: SetState["errors"]["distance"]): SetState => ({ ...set(1, kind), errors: { [field]: error } });
    expect(hintOf(html({ ...base, touched: true, sets: [bad("equal", "distance", { kind: "tooShort" })] }))).toBe("Abstand muss mindestens 0,001 mm betragen.");
    expect(hintOf(html({ ...base, touched: true, sets: [bad("twoDistances", "distance", { kind: "tooShort" })] }))).toBe("Abstand 1 muss mindestens 0,001 mm betragen.");
    expect(hintOf(html({ ...base, touched: true, sets: [bad("distanceAngle", "angle", { kind: "angleRange" })] }))).toBe("Winkel muss größer als 0° und kleiner als 90° sein.");
    expect(hintOf(html({ ...base, touched: true, sets: [set(1), bad("twoDistances", "distance2", { kind: "tooShort" })].map((s, i) => ({ ...s, key: i + 1 })) }))).toBe("Satz 2: Abstand 2 muss mindestens 0,001 mm betragen.");
    // Before a field was used it stays calm.
    expect(hintOf(html({ ...base, touched: false, sets: [bad("equal", "distance", { kind: "tooShort" })] }))).toContain("gleichen Abstand");
  });

  it("says the failure of a preview with its code and the set it is about", () => {
    const failed = html({
      ...base,
      sets: [set(1), set(2)],
      failure: { kind: "preview", problem: { code: "chamfer_failed", message: "The kernel cannot chamfer the edges of set 2.", refs: ["f2:end:l1"], values: { set: 2, distance: 45, distance2: 45 } } },
    });
    expect(failed).toContain("Vorschau nicht möglich");
    expect(failed).toContain("HC-CHAMFER-CHAMFER_FAILED");
    // The reason sits in the folded details; its words are the headline of the engine's problem and the set it names.
    const words = failureText(makeState("de").t, { kind: "preview", problem: { code: "chamfer_failed", message: "m", refs: [], values: { set: 2, distance: 45, distance2: 45 } } }, doc, true);
    expect(words.reason).toContain("mit dem Abstand 45");
    expect(words.reason).toContain("Betroffen ist Satz 2.");
    expect(words.code).toBe("HC-CHAMFER-CHAMFER_FAILED");
    const shared = html({ ...base, failure: { kind: "preview", problem: { code: "chamfer_chain_shared", message: "a chain in two sets", refs: ["f2:end:l1"], values: { set: 2, otherSet: 1 } } } });
    expect(shared).toContain("HC-CHAMFER-CHAMFER_CHAIN_SHARED");
    // The engine did not answer: the values stay and the preview comes back.
    expect(html({ ...base, failure: { kind: "engine", error: new Error("gone") } })).toContain("Die Engine hat die Vorschau nicht berechnet");
  });

  it("says a lost edge at its set's pick field, and only there", () => {
    const lost = html({
      ...base,
      sets: [set(1), set(2)],
      failure: { kind: "preview", problem: { code: "reference_lost", message: "gone", refs: ["b1"], reference: { field: "sets[1].edges[0]" } as never } },
    });
    expect(lost.match(/Neu wählen/g)?.length).toBe(1);
    expect(lost).toContain("Wähle die Kanten neu");
  });

  it("renders in English too", () => {
    i18n.setLanguage("en");
    try {
      const out = html({ ...base, sets: [set(1, "distanceAngle")] });
      expect(out).toContain("Chamfer");
      expect(out).toContain("Distance and angle");
      expect(out).toContain("Angle");
      expect(hintOf(html({ ...base, touched: true, sets: [{ ...set(1, "distanceAngle"), errors: { angle: { kind: "angleRange" } } }] }))).toBe("Angle must be greater than 0° and less than 90°.");
    } finally {
      i18n.setLanguage("de");
    }
  });
});
