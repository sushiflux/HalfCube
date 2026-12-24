// The documents of occurrence-cases.json, which the engine's test reads too (engine/tests/unit/occurrences_test.cpp): what its "about" says, in TypeScript.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";

interface Patch {
  op: "add" | "replace" | "remove";
  path: string;
  value?: unknown;
}
export interface OccurrenceCase {
  name: string;
  expected: string | null;
  code?: string;
  patch?: Patch[];
  repeat?: { list: string; from: number; to: number; entry: object }[];
}

const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "engine", "occurrence-cases.json"), "utf8")) as { base: HalfCubeDocument; cases: OccurrenceCase[] };
export const OCCURRENCE_CASES: readonly OccurrenceCase[] = file.cases;

/**
 * The base document: h1 "Halter" (with h2 in it) in root and in h3 "Baugruppe", which is in root twice; h4 "Deckel" and the body of root have no occurrence.
 * Every body is a box of its own.
 */
export const occurrenceBase = (): HalfCubeDocument => structuredClone(file.base);

type Node = Record<string, unknown> & unknown[];

function at(doc: object, path: string): { holder: Node; key: string } {
  const keys = path.split("/").slice(1);
  const key = keys.pop()!;
  return { holder: keys.reduce((node, k) => node[k as never] as Node, doc as Node), key };
}

export const occurrenceDocument = (c: Pick<OccurrenceCase, "patch" | "repeat">): HalfCubeDocument => caseDocument(occurrenceBase(), c);

/** A base document with the patch and the repeats of a case (the rules of the "about" of the case files); the base is changed and returned. */
export function caseDocument(doc: HalfCubeDocument, c: Pick<OccurrenceCase, "patch" | "repeat">): HalfCubeDocument {
  for (const { op, path, value } of structuredClone(c.patch ?? [])) {
    const { holder, key } = at(doc, path);
    if (!Array.isArray(holder)) {
      if (op === "remove") delete holder[key as never];
      else holder[key as never] = value as never;
    } else if (op === "add") holder.splice(key === "-" ? holder.length : Number(key), 0, value);
    else holder.splice(Number(key), 1, ...(op === "replace" ? [value] : []));
  }
  for (const { list, from, to, entry } of c.repeat ?? []) {
    const { holder, key } = at(doc, list);
    const text = JSON.stringify(entry);
    for (let n = from; n <= to; n++) (holder[key as never] as unknown[]).push(JSON.parse(text.replaceAll("{n}", String(n)).replaceAll("{n-1}", String(n - 1))));
  }
  return doc;
}
