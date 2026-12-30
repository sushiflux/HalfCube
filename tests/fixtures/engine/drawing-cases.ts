// The documents of drawing-cases.json, which the engine's test reads too (engine/tests/unit/drawings_test.cpp): what its "about" says, in TypeScript.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { caseDocument, type OccurrenceCase } from "./occurrence-cases.ts";

export type DrawingCase = OccurrenceCase;

const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "engine", "drawing-cases.json"), "utf8")) as { base: HalfCubeDocument; cases: DrawingCase[] };
export const DRAWING_CASES: readonly DrawingCase[] = file.cases;

/** The base document: two drawings, z30 with one of everything and the empty z42 of the body b4, and the projection method "third". */
export const drawingBase = (): HalfCubeDocument => structuredClone(file.base);

export const drawingDocument = (c: Pick<DrawingCase, "patch" | "repeat">): HalfCubeDocument => caseDocument(drawingBase(), c);
