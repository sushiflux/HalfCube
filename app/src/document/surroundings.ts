// The picture of the user that gives the light of the pictures of a document (RenderSetup.surroundings). Its file lies with the other files of the document
// (model/meshes.ts); the document only has the facts about it. Pure functions.
import { MAX_SURROUNDINGS_NAME_CHARS } from "../engine/generated/protocol.ts";
import { HIDDEN_CHARACTERS, withoutHidden } from "./links.ts";
import { shortened, withoutHalves } from "./text.ts";
import { withRenderSetup, renderSetupOf } from "./render-setup.ts";
import { DOCUMENT_FORMAT_SURFACES, type HalfCubeDocument, type Surroundings } from "./types.ts";

export const surroundingsOf = (doc: Pick<HalfCubeDocument, "render">): Surroundings | undefined => doc.render?.surroundings;

const nameLength = (text: string): number => Array.from(text).length;

/** The name of a picture from that of its file; empty when nothing is left of it. */
export function surroundingsNameFrom(fileName: string): string {
  const name = withoutHidden(withoutHalves(fileName).replace(/\.(hdr|exr|pic|rgbe)$/i, ""));
  return shortened(name, MAX_SURROUNDINGS_NAME_CHARS, nameLength).trim();
}

export const surroundingsNameFits = (name: string): boolean => name.trim() !== "" && !HIDDEN_CHARACTERS.test(name) && nameLength(name) <= MAX_SURROUNDINGS_NAME_CHARS;

/** The document without its picture of the surroundings: the mood it had before gives the light again. */
export function withoutSurroundings(doc: HalfCubeDocument): HalfCubeDocument {
  const { surroundings, ...setup } = renderSetupOf(doc);
  return surroundings === undefined ? doc : withRenderSetup(doc, setup);
}

/** What the schema cannot say about it (empty: nothing is wrong). */
export function surroundingsProblems(doc: Pick<HalfCubeDocument, "format" | "render">): string[] {
  const picture = surroundingsOf(doc), path = "document.render.surroundings", out: string[] = [];
  if (!picture) return out;
  if (doc.format < DOCUMENT_FORMAT_SURFACES) out.push(`${path} belongs to the format version ${DOCUMENT_FORMAT_SURFACES}, but the document has the version ${doc.format}.`);
  if (!/^[0-9a-f]{64}$/.test(picture.checksum)) out.push(`${path}.checksum is no checksum.`);
  if (!surroundingsNameFits(picture.name)) out.push(`${path}.name must have 1 to ${MAX_SURROUNDINGS_NAME_CHARS} characters, all of them visible.`);
  return out;
}
