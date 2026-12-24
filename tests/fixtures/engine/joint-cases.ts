// The documents of joint-cases.json, which the engine's test reads too (engine/tests/unit/joints_test.cpp): what its "about" says, in TypeScript.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { caseDocument, type OccurrenceCase } from "./occurrence-cases.ts";

export type JointCase = OccurrenceCase;

const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "engine", "joint-cases.json"), "utf8")) as { base: HalfCubeDocument; cases: JointCase[] };
export const JOINT_CASES: readonly JointCase[] = file.cases;

/** The base document: the one of occurrence-cases.json (h1 "Halter" with h2 in it, at i1 in root and at i2 in h3 "Baugruppe", which is at i3 and i4 in root) with one joint of every kind. */
export const jointBase = (): HalfCubeDocument => structuredClone(file.base);

export const jointDocument = (c: Pick<JointCase, "patch" | "repeat">): HalfCubeDocument => caseDocument(jointBase(), c);
