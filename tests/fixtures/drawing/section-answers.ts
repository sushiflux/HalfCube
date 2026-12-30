// What the engine answers to drawing.section for two small models, stored so that sections can be worked out and drawn without it: the corner of a cabinet with dowels
// (cut along, across and with steps, with the dowels left whole and cut) and a table with a tilted leg. The documents, the shown bodies and the answers for the ordinary
// views of the same models are in the files without "-sections" (drawing-answers.ts).
//
// Writing the answers again, after a change of the kernel, the naming or the messages; then the differences are looked at:
//
//   node tests/fixtures/drawing/record-sections.ts [path to halfcube-engine.exe]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import { readSection, type SectionLines } from "../../../app/src/drawing/curves.ts";
import type { DrawingSectionCommand, DrawingSectionResult } from "../../../app/src/engine/generated/protocol.ts";

export const SECTION_MODELS = ["cabinet-corner", "small-table"] as const;
export type SectionModel = (typeof SECTION_MODELS)[number];

/** One section as the files hold it. */
export interface StoredSection {
  readonly name: string;
  /** What is cut and what is to be seen. */
  readonly about: string;
  readonly request: Omit<DrawingSectionCommand, "id">;
  readonly answer: { readonly message: Omit<DrawingSectionResult, "replyTo">; readonly payload: string };
}

export interface SectionFile {
  readonly about: string;
  readonly sections: readonly StoredSection[];
}

export const sectionFile = (model: SectionModel): string => join(repoRoot, "tests", "fixtures", "drawing", `${model}-sections.json`);

export interface SectionAnswer extends StoredSection {
  readonly payload: ArrayBuffer;
  /** The answer, read. */
  readonly lines: SectionLines;
}

/** The sections of a model in the order of the file, new copies each time, so that a test may change them. */
export const sectionAnswers = (model: SectionModel): SectionAnswer[] =>
  (JSON.parse(readFileSync(sectionFile(model), "utf8")) as SectionFile).sections.map((s) => {
    const payload = new Uint8Array(Buffer.from(s.answer.payload, "base64")).buffer;
    return { ...s, payload, lines: readSection(s.answer.message, payload) };
  });

/** One of them by its name. */
export function sectionAnswer(model: SectionModel, name: string): SectionAnswer {
  const found = sectionAnswers(model).find((s) => s.name === name);
  if (!found) throw new Error(`${model} has no section "${name}".`);
  return found;
}
