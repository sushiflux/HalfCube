// The list of broken references (roadmap 3.2, Konzept E150): which steps count, what they refer to, the steps that only follow, the row that is chosen after a repair, the words
// in both languages, and the drawn list as static markup (no browser in the unit tests): the table, the fixed field with the whole sentence, nothing preselected, no suggestion.
// The real window (the button in the status bar, "Zeigen", "Neu wählen", the way back, the contrast in every theme) is in tests/e2e/specs/broken-references.spec.ts.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import type { Problem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { brokenCount, brokenReferences, indexOfRow, kindOfProblem, rowToChoose, stateOfProblem, type BrokenKind, type BrokenReference } from "../../../app/src/screens/main/broken-references-model.ts";

const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { BrokenReferencesView } = await load<{ BrokenReferencesView: ComponentType<Record<string, unknown>> }>("../../../app/src/screens/main/BrokenReferencesDialog.tsx");

beforeAll(() => i18n.setLanguage("de"));

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

const problem = (code: Problem["code"], extra: Partial<Problem> = {}): Problem => ({ code, message: `engine text of ${code}`, ...extra });
const issue = (field: string, kind: "face" | "edge" | "vertex") => ({ step: "x", field, kind, body: "b1", name: "f1:end" });
const status = (featureId: string, state: StepStatus["state"], p?: Problem): StepStatus => ({ featureId, state, cached: false, ms: 1, ...(p ? { problem: p } : {}) });

/** A housing: a sketch whose plane is lost, an extrusion without its profile, a fillet on that extrusion, a hole whose face is gone, a chamfer with a lost edge, a pattern with an ambiguous face, a combine of an ended body. */
function steps(): StepStatus[] {
  return [
    status("s1", "ok"),
    status("e1", "ok"),
    status("s2", "error", problem("reference_lost", { reference: issue("plane.face", "face") })),
    status("e2", "error", problem("profile_not_found")),
    status("f1", "error", problem("upstream_failed", { refs: ["e2"] })),
    status("h1", "error", problem("face_not_found")),
    status("c1", "error", problem("reference_lost", { reference: issue("edges.0", "edge") })),
    status("p1", "error", problem("reference_ambiguous", { reference: { ...issue("face", "face"), pieces: ["f:1#1", "f:1#2"] } })),
    status("k1", "ok"),
    status("k2", "error", problem("body_ended", { refs: ["b2", "k1"] })),
    status("w1", "warning", problem("sketch_plane_turned")),
    status("m1", "error", problem("kernel_failed")),
    status("m2", "error", problem("upstream_failed", { refs: ["m1"] })),
  ];
}

describe("which steps are broken references", () => {
  const found = brokenReferences(steps());
  it("lists the steps whose own stored input is lost or ambiguous, in timeline order", () => {
    expect(found.rows.map((r) => r.featureId)).toEqual(["s2", "e2", "h1", "c1", "p1", "k2"]);
    expect(brokenCount(steps())).toBe(6);
  });
  it("names what each one refers to and what is wrong", () => {
    expect(found.rows.map((r) => [r.featureId, r.kind, r.state])).toEqual([
      ["s2", "plane", "lost"],
      ["e2", "profile", "lost"],
      ["h1", "face", "lost"],
      ["c1", "edge", "lost"],
      ["p1", "face", "ambiguous"],
      ["k2", "body", "ended"],
    ]);
  });
  it("keeps the step that only builds on a broken one apart, as a follower of that step", () => {
    expect(found.followers).toEqual([{ featureId: "f1", cause: "e2" }]);
  });
  it("leaves out a failure of another kind, a warning, and what builds on such a failure", () => {
    const ids = found.rows.map((r) => r.featureId);
    for (const id of ["m1", "m2", "w1", "s1", "e1"]) expect(ids).not.toContain(id);
    expect(found.followers.map((f) => f.featureId)).not.toContain("m2");
  });
  it("is empty for a document that builds", () => {
    expect(brokenReferences([status("s1", "ok"), status("e1", "ok")])).toEqual({ rows: [], followers: [] });
    expect(brokenReferences([])).toEqual({ rows: [], followers: [] });
  });
  it("follows a chain of upstream failures to the broken step", () => {
    const chain = [status("a", "error", problem("reference_lost")), status("b", "error", problem("upstream_failed", { refs: ["a"] })), status("c", "error", problem("upstream_failed", { refs: ["b"] }))];
    expect(brokenReferences(chain).followers).toEqual([
      { featureId: "b", cause: "a" },
      { featureId: "c", cause: "a" },
    ]);
  });
  it("tells the sketch plane from the other references by the field of the issue, and says 'reference' when the engine names none", () => {
    expect(kindOfProblem(problem("reference_lost", { reference: issue("plane.face", "face") }))).toBe("plane");
    expect(kindOfProblem(problem("reference_lost", { reference: issue("face", "face") }))).toBe("face");
    expect(kindOfProblem(problem("reference_lost", { reference: issue("edge", "edge") }))).toBe("edge");
    expect(kindOfProblem(problem("reference_lost", { reference: issue("point", "vertex") }))).toBe("vertex");
    expect(kindOfProblem(problem("reference_lost"))).toBe("reference");
    expect(stateOfProblem(problem("reference_ambiguous"))).toBe("ambiguous");
    expect(stateOfProblem(problem("body_ended"))).toBe("ended");
    expect(stateOfProblem(problem("face_not_found"))).toBe("lost");
  });
});

describe("the row that is chosen", () => {
  const rows = brokenReferences(steps()).rows;
  it("is the wanted step while it is in the list", () => {
    expect(rowToChoose(rows, "h1", 0)).toBe("h1");
  });
  it("is the row now at the place of a repaired step, else the last one, else the first", () => {
    const without = rows.filter((r) => r.featureId !== "c1");
    expect(rowToChoose(without, "c1", indexOfRow(rows, "c1"))).toBe("p1");
    expect(rowToChoose(without.slice(0, 2), "c1", 3)).toBe("e2");
    expect(rowToChoose(rows, null, 0)).toBe("s2");
  });
  it("is nothing for an empty list", () => {
    expect(rowToChoose([], "c1", 3)).toBeNull();
  });
});

describe("the words", () => {
  const kinds: BrokenKind[] = ["plane", "profile", "face", "edge", "vertex", "body", "reference"];
  for (const [name, t] of [
    ["German", de],
    ["English", en],
  ] as const) {
    it(`${name} has a text for every kind and state and for the dialog`, () => {
      for (const kind of kinds) expect(t(`main.brokenReferences.kind.${kind}`)).not.toMatch(/^main\./);
      for (const state of ["lost", "ambiguous", "ended"] as const) expect(t(`main.brokenReferences.state.${state}`)).not.toMatch(/^main\./);
      expect(t("main.brokenReferences.status", { count: 6 })).toContain("6");
      expect(t("main.brokenReferences.titleCount", { count: 6 })).toContain("6");
      expect(t("commands.brokenReferences.open")).not.toMatch(/^commands\./);
    });
  }
  it("says the German button and the way back as the mockup chose them", () => {
    expect(de("main.brokenReferences.statusOne")).toBe("1 defekter Bezug");
    expect(de("main.brokenReferences.status", { count: 6 })).toBe("6 defekte Bezüge");
    expect(de("main.brokenReferences.backLabel")).toBe("Zurück zu Defekte Bezüge");
    expect(de("main.brokenReferences.titleCount", { count: 6 })).toBe("Defekte Bezüge (6)");
  });
  it("never offers a replacement, in either language", () => {
    for (const t of [de, en]) {
      const everything = ["never", "sentenceNone", "followers", "followersOne", "firstFinding", "allGood", "allGoodSub", "gone", "show", "open", "showTip", "openTip"].map((k) => t(`main.brokenReferences.${k as "never"}`, { count: 2, steps: "a", step: "a", cause: "b" })).join(" ");
      expect(everything).not.toMatch(/vorschlag|meinten sie|ähnlich|suggest|did you mean|similar|best match/i);
    }
  });
});

describe("the drawn list", () => {
  const rows: BrokenReference[] = brokenReferences(steps()).rows;
  const props = (over: Record<string, unknown> = {}) => ({
    rows,
    followers: brokenReferences(steps()).followers,
    chosen: null,
    words: (r: BrokenReference) => ({ name: r.featureId === "s2" ? "Skizze2" : r.featureId, glyph: "linkOff", kind: de(`main.brokenReferences.kind.${r.kind}`), state: de(`main.brokenReferences.state.${r.state}`), repickOpens: r.featureId === "p1" }),
    sentence: (r: BrokenReference) => ({ head: `${r.featureId} · ${de(`main.brokenReferences.state.${r.state}`)}`, text: `Satz von ${r.featureId}` }),
    nameOf: (id: string) => (id === "f1" ? "Verrundung1" : id === "e2" ? "Extrusion2" : id),
    repickBlock: null,
    notice: null,
    onChoose: () => undefined,
    onShow: () => undefined,
    onRepick: () => undefined,
    ...over,
  });
  const html = (over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(BrokenReferencesView, props(over)));

  it("has one row per broken reference with Zeigen and Neu wählen, and Schritt öffnen for a step that chooses in its own dialog", () => {
    const out = html();
    expect(out).toContain('data-count="6"');
    for (const r of rows) expect(out).toContain(`data-testid="broken-row-${r.featureId}"`);
    expect((out.match(/Zeigen/g) ?? []).length).toBe(6);
    expect((out.match(/Neu wählen/g) ?? []).length).toBe(5);
    expect(out).toContain("Schritt öffnen");
    expect(out).toContain("Bezug verloren");
    expect(out).toContain("Mehrdeutig");
    expect(out).toContain("Körper beendet");
  });
  it("preselects nothing: no row is chosen and the field asks to choose one", () => {
    const out = html();
    expect(out).not.toContain("data-selected");
    expect(out).toContain("Wähle eine Zeile, um den ganzen Satz zu lesen.");
  });
  it("shows the whole sentence of the chosen row in the fixed field", () => {
    const out = html({ chosen: "h1" });
    expect(out).toContain('data-testid="broken-row-h1" data-selected="true"');
    expect(out).toContain("h1 · Bezug verloren");
    expect(out).toContain("Satz von h1");
  });
  it("says in the footnote which step only follows, with both names in full", () => {
    const out = html({ chosen: "e2" });
    expect(out).toContain("„Verrundung1“");
    expect(out).toContain("„Extrusion2“");
    expect(out).toContain("kommt von selbst zurück");
  });
  it("says a refusal in the field in place of the sentence", () => {
    const out = html({ chosen: "h1", notice: "Eine Skizze ist offen." });
    expect(out).toContain('data-kind="notice"');
    expect(out).toContain("Eine Skizze ist offen.");
    expect(out).not.toContain("Satz von h1");
  });
  it("lets the repair buttons say why they wait while a sketch is open", () => {
    const out = html({ repickBlock: "Eine Skizze ist offen." });
    expect(out).toContain('aria-disabled="true"');
    expect(out).toContain('data-tip="Eine Skizze ist offen."');
  });
  it("says that everything is fine instead of an empty table, and keeps the room of the field", () => {
    const out = html({ rows: [], followers: [] });
    expect(out).toContain("Alle Bezüge sind in Ordnung.");
    expect(out).toContain('data-testid="broken-empty"');
    expect(out).not.toContain("broken-table");
    expect(out).toContain('data-testid="broken-sentence"');
  });
});
