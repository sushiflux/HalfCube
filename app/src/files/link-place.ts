// What a project says about the folder of the file a linked part comes from (FileLink.folder): asked from the main process, which alone knows the places, and told to
// the user before he links a file. Only a hint for the case that the project and its files are moved together; without it the part works just the same.
import { directLinks, MAX_DOCUMENT_LINKS } from "../document/links.ts";
import type { FileLink, HalfCubeDocument } from "../document/types.ts";
import type { SourceFile } from "./link-types.ts";
import type { SourceFolder, SourceLink, SourcesBridge } from "./source-types.ts";

/** The fields of a link that name its file. */
export const sourceLink = ({ document, file, folder }: SourceLink): SourceLink => ({ document, file, ...(folder === undefined ? {} : { folder }) });

/** One text for the file a link names; two parts from the same file have the same one. */
export const fileKey = ({ document, file, folder }: SourceLink): string => JSON.stringify([document, file, folder ?? null]);

/** What to write into the link for this answer; undefined: only the name of the file. `unknown` is for the case that this computer does not know the place. */
export const folderText = (answer: SourceFolder | undefined, unknown: string | undefined): string | undefined => (answer === undefined || answer.kind === "unknown" ? unknown : answer.kind === "folder" ? answer.folder : undefined);

/**
 * The folders of the links after the project was saved as another file: `from` is the file it was before, null for one that was never saved. It asks for the links of
 * all `states`, those undo and redo can bring back included: their folders are told from the old place just the same. A folder this computer cannot work out again
 * goes; without an answer that is every one of them. A link nobody asked about keeps what it says.
 */
export async function foldersElsewhere(sources: Pick<SourcesBridge, "folders"> | undefined, states: () => readonly HalfCubeDocument[], token: string, from: string | null): Promise<(link: FileLink) => string | undefined> {
  const told = new Map<string, string | undefined>();
  const unasked = (): SourceLink[] => [...new Map(states().flatMap(directLinks).flatMap((l) => (told.has(fileKey(l)) ? [] : [[fileKey(l), sourceLink(l)] as const]))).values()];
  // Until there is none left: a part can be linked while the answer is on its way. One request takes the links of one document, and the states together can have more.
  for (let links = unasked().slice(0, MAX_DOCUMENT_LINKS); links.length > 0; links = unasked().slice(0, MAX_DOCUMENT_LINKS)) {
    const answers = await sources?.folders({ token, from, files: links }).catch(() => []);
    links.forEach((l, i) => told.set(fileKey(l), folderText(answers?.[i], undefined)));
  }
  return (link) => (told.has(fileKey(link)) ? told.get(fileKey(link)) : link.folder);
}

/**
 * What will stand in the project about the place of a file that is to be linked. Always its name; `folder` only when it stands there as well.
 * - near: the folder, told from the one of the project;
 * - same: the file lies next to the project, so its name is enough;
 * - later: the project was never saved. Its first save decides whether a folder is added;
 * - elsewhere, tooFar, private: only the name, because the file is on another drive or a share, too far away, or the folder would give the name of the user or the
 *   computer away;
 * - unknown: only the name; the place could not be found out.
 */
export interface WrittenPlace {
  file: string;
  folder?: string;
  why: "near" | "same" | "later" | "elsewhere" | "tooFar" | "private" | "unknown";
}

export function writtenPlace({ file, place }: Pick<SourceFile, "file" | "place">): WrittenPlace {
  switch (place?.kind) {
    case "folder":
      return { file, folder: place.folder, why: "near" };
    case "same":
      return { file, why: "same" };
    case "nameOnly":
      return { file, why: place.why === "unsaved" ? "later" : place.why };
    case "unknown":
    case undefined:
      return { file, why: "unknown" };
  }
}
