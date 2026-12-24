// A crafted file can have far more problems than are reported: the check must answer with the first ones, not fail on their number.
import { describe, expect, it } from "vitest";
import { withAnimations } from "../../../app/src/document/animations.ts";
import type { Animation } from "../../../app/src/document/types.ts";
import { documentProblems, MAX_DOCUMENT_PROBLEMS } from "../../../app/src/document/validate.ts";
import { MAX_ANIMATION_END_MS, MAX_ANIMATION_MOVES, MAX_ANIMATIONS } from "../../../app/src/engine/generated/protocol.ts";
import { animationBase } from "../../fixtures/engine/animation-cases.ts";

describe("a document with two hundred thousand problems", () => {
  it("is answered with the first ones", () => {
    // Every move has two problems: it ends after the latest moment a move may end, and its turn has not the length 1.
    const animations: Animation[] = Array.from({ length: MAX_ANIMATIONS }, (_, a) => ({
      id: `z${1000 + a}`,
      name: `A${a}`,
      moves: Array.from({ length: MAX_ANIMATION_MOVES }, (_, m) => ({ id: `z${10_000 + a * MAX_ANIMATION_MOVES + m}`, kind: "place" as const, part: "i1", offset: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 2 }, start: MAX_ANIMATION_END_MS, duration: 100 })),
    }));
    const doc = { ...withAnimations(animationBase(), animations), nextId: 1_000_000 };
    const problems = documentProblems(doc);
    expect(problems).toHaveLength(MAX_DOCUMENT_PROBLEMS);
    expect(problems[0]).toContain("ends at");
  });
});
