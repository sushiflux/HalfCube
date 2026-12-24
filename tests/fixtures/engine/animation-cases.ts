// The documents of animation-cases.json, which the engine's test reads too (engine/tests/unit/animations_test.cpp): what its "about" says, in TypeScript.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { caseDocument, type OccurrenceCase } from "./occurrence-cases.ts";

export type AnimationCase = OccurrenceCase;

const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "engine", "animation-cases.json"), "utf8")) as { base: HalfCubeDocument; cases: AnimationCase[] };
export const ANIMATION_CASES: readonly AnimationCase[] = file.cases;

/** The base document: the one of joint-cases.json with a saved view (v20), the animation z30 "Aufbau" with one move of every kind (z31 to z37) and the empty z40 "Leer". */
export const animationBase = (): HalfCubeDocument => structuredClone(file.base);

export const animationDocument = (c: Pick<AnimationCase, "patch" | "repeat">): HalfCubeDocument => caseDocument(animationBase(), c);
