// The reasons of reference_unsuitable (protocol Problem.reason): every one the engine can send has a German and an English sentence, none is left
// without a reason, the lists of the app, the protocol and the engine agree, the sentence is picked by the reason alone, and a refusal without a
// reason (or with one of another code) says the general sentence. The dialogs say the reason's sentence where they used to say their own general words.
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { problemKey, referenceReasonOf, REFERENCE_REASONS } from "../../../app/src/model/problem-variants.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { unsuitableWords } from "../../../app/src/steps/common/reference-problem.ts";

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const protocol = JSON.parse(readFileSync(resolve(repoRoot, "protocol", "engine-protocol.json"), "utf8")) as { types: { Problem: { fields: { reason: { enum: string[] } } } } };

/** The numbers each reason's sentence names (the problem's values; the engine sends them with the reason). */
const VALUES: Readonly<Record<string, Record<string, number>>> = {
  revolve_axis_tilted: { angle: 12.5 },
  curve3d_points_coincide: { first: 2, second: 4 },
};

const keyOf = (reason: string) => `model.problem.reference_unsuitable_${reason}`;
const problemOf = (reason: string | undefined, code = "reference_unsuitable"): Problem =>
  ({ code, message: "Revolution f2: (test).", refs: ["f1"], ...(VALUES[reason ?? ""] ? { values: VALUES[reason ?? ""] } : {}), ...(reason ? { reason } : {}) }) as Problem;

const de = makeState("de").t;
const en = makeState("en").t;
const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();

/** The sources of the engine's features: where a reason has to be sent from. */
const engineSources = (): string => {
  const dir = resolve(repoRoot, "engine", "src", "features");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".cpp"))
    .map((f) => readFileSync(resolve(dir, f), "utf8"))
    .join("\n");
};

describe("the reasons of reference_unsuitable", () => {
  it("are listed by the protocol next to the reasons of datum_degenerate, none twice", () => {
    const all = protocol.types.Problem.fields.reason.enum;
    expect(new Set(all).size).toBe(all.length);
    for (const reason of REFERENCE_REASONS) expect(all).toContain(reason);
    expect(REFERENCE_REASONS.length).toBeGreaterThan(10);
  });

  it("have a German and an English sentence each, none of them empty or left as a key", () => {
    for (const reason of REFERENCE_REASONS) {
      for (const [language, t] of [["de", de], ["en", en]] as const) {
        const text = t(keyOf(reason) as Parameters<typeof t>[0]);
        expect([language, reason, text.trim() === "" || text.startsWith("model.problem.")]).toEqual([language, reason, false]);
      }
    }
  });

  it("have no sentence without a reason, in either language", () => {
    for (const language of ["de", "en"] as const) {
      const problem = (catalogues[language].model as { problem: Record<string, string> }).problem;
      const sentences = Object.keys(problem)
        .filter((k) => k.startsWith("reference_unsuitable_"))
        .map((k) => k.slice("reference_unsuitable_".length))
        .sort();
      expect([language, sentences]).toEqual([language, [...REFERENCE_REASONS].sort()]);
    }
  });

  it("name the same numbers in both languages, and only numbers the engine sends with that reason", () => {
    for (const reason of REFERENCE_REASONS) {
      const german = placeholders(de(keyOf(reason) as Parameters<typeof de>[0]));
      const english = placeholders(en(keyOf(reason) as Parameters<typeof en>[0]));
      expect([reason, german]).toEqual([reason, english]);
      for (const name of german) expect([reason, name, Object.keys(VALUES[reason] ?? {}).includes(name)]).toEqual([reason, name, true]);
    }
  });

  it("are picked by the reason alone, never by the words of the English message", () => {
    for (const reason of REFERENCE_REASONS) {
      expect(problemKey(problemOf(reason))).toBe(keyOf(reason));
      expect(problemKey({ ...problemOf(reason), message: "something else entirely" })).toBe(keyOf(reason));
      expect(referenceReasonOf(problemOf(reason))).toBe(reason);
    }
  });

  it("read as whole sentences with their numbers, in both languages", () => {
    for (const reason of REFERENCE_REASONS) {
      for (const [language, t] of [["de", de], ["en", en]] as const) {
        const text = problemText(t, problemOf(reason), (id) => id, { decimalComma: language === "de" });
        expect([language, reason, /[{}]/.test(text)]).toEqual([language, reason, false]);
        expect(text.length).toBeGreaterThan(25);
      }
    }
    expect(problemText(de, problemOf("revolve_axis_tilted"), (id) => id, { settings: { lengthUnit: "mm" }, decimalComma: true })).toContain("12,5°");
    expect(problemText(en, problemOf("revolve_axis_tilted"), (id) => id, { settings: { lengthUnit: "mm" }, decimalComma: false })).toContain("12.5°");
  });

  it("say the general sentence when the engine names no reason, a reason of another code or one this version does not know", () => {
    for (const t of [de, en]) {
      const general = t("model.problem.reference_unsuitable");
      expect(problemText(t, problemOf(undefined), (id) => id)).toBe(general);
      expect(problemText(t, problemOf("planes_parallel"), (id) => id)).toBe(general);
      expect(problemText(t, problemOf("a_reason_of_a_newer_engine"), (id) => id)).toBe(general);
    }
    expect(referenceReasonOf(problemOf("chain_gap", "datum_degenerate"))).toBeNull();
    expect(problemKey(problemOf("chain_gap", "datum_degenerate"))).not.toBe(keyOf("chain_gap"));
  });

  it("are worded by a dialog, which keeps its own words for a cause the engine does not name", () => {
    expect(unsuitableWords(de, problemOf("chain_gap"), "eigene Worte")).toBe(de(keyOf("chain_gap") as Parameters<typeof de>[0]));
    expect(unsuitableWords(en, problemOf("revolve_axis_tilted"), "own words", { decimalComma: false })).toContain("12.5°");
    expect(unsuitableWords(de, problemOf(undefined), "eigene Worte")).toBe("eigene Worte");
    expect(unsuitableWords(de, problemOf("a_reason_of_a_newer_engine"), "eigene Worte")).toBe("eigene Worte");
    expect(unsuitableWords(de, null, "eigene Worte")).toBe("eigene Worte");
  });

  it("are the ones the engine sends: every reason of the app is named in a source of the engine's features", () => {
    const source = engineSources();
    for (const reason of REFERENCE_REASONS) expect([reason, source.includes(`"${reason}"`)]).toEqual([reason, true]);
  });
});
