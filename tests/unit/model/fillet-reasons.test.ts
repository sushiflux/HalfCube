// The reasons of fillet_failed (protocol Problem.reason): each has a German and an English sentence with the same numbers, the protocol lists them, the
// engine sends them, the sentence is picked by the reason alone, and a refusal without a reason says the general sentence.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { FILLET_REASONS, problemKey } from "../../../app/src/model/problem-variants.ts";
import { problemText } from "../../../app/src/model/texts.ts";

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const protocol = JSON.parse(readFileSync(resolve(repoRoot, "protocol", "engine-protocol.json"), "utf8")) as { types: { Problem: { fields: { reason: { enum: string[] } } } } };
const de = makeState("de").t;
const en = makeState("en").t;

/** The numbers the engine sends with each reason. */
const EDGE = { radius: 1.2, set: 1, edge: 2, edgeLength: 64.25 };
const VALUES: Readonly<Record<string, Record<string, number>>> = {
  fillet_narrow: { ...EDGE, reach: 1.25, narrow: 9.5 },
  fillet_edge: EDGE,
  fillet_edges_together: { radius: 1.2, set: 1 },
  fillet_gap: { ...EDGE, gap: 0.14 },
};
const problemOf = (reason?: string): Problem => ({ code: "fillet_failed", message: "Fillet f9: (test).", refs: ["f9"], values: VALUES[reason ?? ""] ?? { radius: 1.2, set: 1 }, ...(reason ? { reason: reason as Problem["reason"] } : {}) });

describe("the reasons of fillet_failed", () => {
  it("are listed by the protocol and sent by the engine", () => {
    const source = readFileSync(resolve(repoRoot, "engine", "src", "features", "fillet.cpp"), "utf8");
    for (const reason of FILLET_REASONS) {
      expect(protocol.types.Problem.fields.reason.enum).toContain(reason);
      expect([reason, source.includes(`"${reason}"`)]).toEqual([reason, true]);
    }
  });

  it("have a German and an English sentence each, and no sentence is left without a reason", () => {
    for (const language of ["de", "en"] as const) {
      const problem = (catalogues[language].model as { problem: Record<string, string> }).problem;
      const sentences = Object.keys(problem)
        .filter((k) => k.startsWith("fillet_failed_"))
        .map((k) => k.slice("fillet_failed_".length))
        .sort();
      expect([language, sentences]).toEqual([language, [...FILLET_REASONS].sort()]);
    }
  });

  it("are picked by the reason alone and read as whole sentences with their numbers", () => {
    for (const reason of FILLET_REASONS) {
      expect(problemKey({ ...problemOf(reason), message: "other words" })).toBe(`model.problem.fillet_failed_${reason}`);
      for (const t of [de, en]) {
        const text = problemText(t, problemOf(reason), (id) => id, { decimalComma: t === de });
        expect([reason, /[{}]/.test(text)]).toEqual([reason, false]);
        expect(text.length).toBeGreaterThan(40);
      }
    }
    const narrow = problemText(de, problemOf("fillet_narrow"), (id) => id, { settings: { lengthUnit: "mm" }, decimalComma: true });
    for (const part of ["2. gewählte Kante", "64,25 mm", "1,25 mm", "9,5 mm"]) expect(narrow).toContain(part);
  });

  it("fall back to the general sentence without a reason or with one this version does not know", () => {
    for (const t of [de, en]) {
      const general = problemText(t, problemOf(), (id) => id);
      expect(/[{}]/.test(general)).toBe(false);
      expect(problemText(t, problemOf("a_reason_of_a_newer_engine"), (id) => id)).toBe(general);
    }
  });
});
