// What the engine answers to the two requests of a section with a bend, stored so that their pictures can be laid together without it. The parts and lines are in
// bent-parts.ts. Asking again, after a change of the kernel, the naming or the messages; then the differences are looked at:
//
//   node tests/fixtures/drawing/record-bent.ts [path to halfcube-engine.exe]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { SectionRequest } from "../../../app/src/drawing/section.ts";
import { readSection, type SectionLines } from "../../../app/src/drawing/curves.ts";
import type { StoredSection } from "./section-answers.ts";
import { BENT_CASES, type BentCase } from "./bent-parts.ts";

/** One of the two parts: what was asked, and the answer. */
export interface StoredArm {
  readonly request: SectionRequest;
  readonly answer: StoredSection["answer"];
}
export interface StoredBent {
  readonly name: string;
  readonly first: StoredArm;
  readonly second: StoredArm;
}

export const bentFile = join(repoRoot, "tests", "fixtures", "drawing", "bent-sections.json");

export interface BentAnswer extends BentCase {
  readonly asked: readonly [SectionRequest, SectionRequest];
  readonly first: SectionLines;
  readonly second: SectionLines;
}

/** A case by its name with its answers, read anew each time. */
export function bentAnswer(name: string): BentAnswer {
  const of = BENT_CASES.find((c) => c.name === name), stored = (JSON.parse(readFileSync(bentFile, "utf8")) as { sections: StoredBent[] }).sections.find((s) => s.name === name);
  if (!of || !stored) throw new Error(`There is no answer "${name}".`);
  const read = ({ answer }: StoredArm): SectionLines => readSection(answer.message, new Uint8Array(Buffer.from(answer.payload, "base64")).buffer);
  return { ...of, asked: [stored.first.request, stored.second.request], first: read(stored.first), second: read(stored.second) };
}
