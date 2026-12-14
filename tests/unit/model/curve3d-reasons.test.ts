// The reasons of curve3d_empty (protocol Problem.reason): each has a German and an English sentence, the protocol lists them, the engine sends them,
// the sentence is picked by the reason alone, and a refusal without a reason says the general sentence.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { CURVE3D_EMPTY_REASONS, problemKey } from "../../../app/src/model/problem-variants.ts";
import { problemText } from "../../../app/src/model/texts.ts";

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const protocol = JSON.parse(readFileSync(resolve(repoRoot, "protocol", "engine-protocol.json"), "utf8")) as { types: { Problem: { fields: { reason: { enum: string[] } } } } };
const de = makeState("de").t;
const en = makeState("en").t;
const problemOf = (reason?: string): Problem => ({ code: "curve3d_empty", message: "3D curve f9: (test).", refs: ["f9"], ...(reason ? { reason: reason as Problem["reason"] } : {}) });

describe("the reasons of curve3d_empty", () => {
  it("are listed by the protocol and sent by the engine", () => {
    const source = readFileSync(resolve(repoRoot, "engine", "src", "features", "curve3d_ops.cpp"), "utf8");
    for (const reason of CURVE3D_EMPTY_REASONS) {
      expect(protocol.types.Problem.fields.reason.enum).toContain(reason);
      expect([reason, source.includes(`"${reason}"`)]).toEqual([reason, true]);
    }
  });

  it("have a German and an English sentence each, and no sentence is left without a reason", () => {
    for (const language of ["de", "en"] as const) {
      const problem = (catalogues[language].model as { problem: Record<string, string> }).problem;
      const sentences = Object.keys(problem)
        .filter((k) => k.startsWith("curve3d_empty_"))
        .map((k) => k.slice("curve3d_empty_".length))
        .sort();
      expect([language, sentences]).toEqual([language, [...CURVE3D_EMPTY_REASONS].sort()]);
    }
  });

  it("are picked by the reason alone and read as whole sentences", () => {
    for (const reason of CURVE3D_EMPTY_REASONS) {
      expect(problemKey(problemOf(reason))).toBe(`model.problem.curve3d_empty_${reason}`);
      expect(problemKey({ ...problemOf(reason), message: "other words" })).toBe(`model.problem.curve3d_empty_${reason}`);
      for (const t of [de, en]) {
        const text = problemText(t, problemOf(reason), (id) => id);
        expect(/[{}]/.test(text)).toBe(false);
        expect(text.length).toBeGreaterThan(40);
      }
    }
    expect(problemText(de, problemOf("surfaces_miss"), (id) => id)).toContain("schneiden sich nicht");
  });

  it("fall back to the general sentence without a reason or with one this version does not know", () => {
    for (const t of [de, en]) {
      expect(problemText(t, problemOf(), (id) => id)).toBe(t("model.problem.curve3d_empty"));
      expect(problemText(t, problemOf("a_reason_of_a_newer_engine"), (id) => id)).toBe(t("model.problem.curve3d_empty"));
    }
  });
});
