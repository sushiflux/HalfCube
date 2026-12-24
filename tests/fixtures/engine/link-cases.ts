// The documents of link-cases.json, which the engine's test reads too (engine/tests/unit/links_test.cpp): what its "about" says, in TypeScript.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { caseDocument, type OccurrenceCase } from "./occurrence-cases.ts";

export type LinkCase = OccurrenceCase;

const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "engine", "link-cases.json"), "utf8")) as { base: HalfCubeDocument; cases: LinkCase[] };
export const LINK_CASES: readonly LinkCase[] = file.cases;

/**
 * The base document: the linked part h1 "Bein" (its things carry the mark bz) at i1, i2 and, in h5, at i4. In it hbz2, which shares its space, hbz3 at ibz1 and ibz2, and
 * the linked part hbz4 "Fuss" (mark bzez) with hbzez2. The joint j10 holds it from outside, jbz1 is one of its own. h4, h5, b5 belong to no linked part.
 */
export const linkBase = (): HalfCubeDocument => structuredClone(file.base);

export const linkDocument = (c: Pick<LinkCase, "patch" | "repeat">): HalfCubeDocument => caseDocument(linkBase(), c);
