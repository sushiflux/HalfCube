// The linked parts of the document (HalfCubeDocument.links): components that were put in from another project file and stay the part of that file. Everything of the
// file is embedded, so nothing here ever needs it: the document opens, computes and exports without it.
//
// What belongs to a linked part is told by its ids. When a project is put in, all its ids get a mark made of the number of the new component (id-number.ts markOf):
// component h12 makes the mark mz, so its step 3 is fmz3. The mark is not stored, it follows from the component, and the same thing of the file has the same id again
// whenever a newer state is taken over. A linked part inside a linked part has the marks of both (component hmz4, steps fmzez3), so of two parts that hold an id the
// one with the longer mark is the inner one.
//
// Here: reading and storing the list, what belongs to which part, and the rules of the document check. The engine checks the same rules with the same sentences
// (engine/src/model/links.cpp); both are held against one list of documents, tests/fixtures/engine/link-cases.json. What keeps a linked part from being changed is
// in link-lock.ts.
//
// What is NOT wrong: two components linked to the same project (each is a copy with a mark of its own), and a material or parameter with the mark of a part that is
// gone. A project that would hold itself is refused where it is put in; the documents of the chain are only known there.
import { MAX_DOCUMENT_LINKS, MAX_LINK_DOCUMENT_ID_CHARS, MAX_LINK_FILE_NAME_CHARS, MAX_LINK_FOLDER_CHARS } from "../engine/generated/protocol.ts";
import { hasComponent, ROOT_COMPONENT } from "./components.ts";
import { withCurrentFormat } from "./create.ts";
import { markOf } from "./id-number.ts";
import { DOCUMENT_FORMAT_LINKS, type FileLink, type HalfCubeDocument } from "./types.ts";

export { MAX_DOCUMENT_LINKS, MAX_LINK_DOCUMENT_ID_CHARS, MAX_LINK_FILE_NAME_CHARS, MAX_LINK_FOLDER_CHARS };

type Linked = Pick<HalfCubeDocument, "links">;

export const linksOf = (doc: Linked): readonly FileLink[] => doc.links ?? [];

/** The link of a component, or undefined for one that is no linked part (also for one inside a linked part). */
export const linkOf = (doc: Linked, component: string): FileLink | undefined => doc.links?.find((l) => l.component === component);

/** The document with this list of links, in the form it is stored: no empty list, and the format version that goes with it. */
export const withLinks = (doc: HalfCubeDocument, links: readonly FileLink[]): HalfCubeDocument => withCurrentFormat({ ...doc, links: [...links] });

/** The document without the links of components it does not have any more: a deleted part takes its link with it. The same object when none is lost. */
export function settleLinks(doc: HalfCubeDocument): HalfCubeDocument {
  if (doc.links === undefined) return doc;
  const kept = doc.links.filter((l) => hasComponent(doc, l.component));
  return kept.length === doc.links.length ? doc : withLinks(doc, kept);
}

// ------------------------------------------------------------------------------------------------ what belongs to which part

/** An id a mark can be made of: letter, marks, and a number written the usual way (with a zero in front two ids would make one mark). */
const COMPONENT_ID = /^[a-z]((?:[a-y]+z)*)(0|[1-9]\d{0,14})$/;

/** The mark of everything that belongs to the part of this component, or null for an id that makes none. */
export function partMark(component: string): string | null {
  const m = COMPONENT_ID.exec(component);
  return m ? `${m[1]}${markOf(Number(m[2]))}` : null;
}

export interface LinkedParts {
  /** The linked component an id belongs to by its marks, the innermost one, or null. Null for the id of the linked component itself: it belongs to what is around it. */
  owner: (id: string) => string | null;
  /** The outermost of them: the part that is linked by this document itself. */
  outer: (id: string) => string | null;
  /** The part whose content lies in the component: the component itself when it is linked, else its owner. */
  home: (component: string) => string | null;
}

const NONE: LinkedParts = { owner: () => null, outer: () => null, home: () => null };

const Z = 122;

const PARTS = new WeakMap<readonly FileLink[], LinkedParts>();

/** Who belongs to which linked part. Worked out once per list of links. */
export function linkedParts(doc: Linked): LinkedParts {
  const { links } = doc;
  if (links === undefined || links.length === 0) return NONE;
  const known = PARTS.get(links);
  if (known) return known;
  const byMark = new Map<string, string>();
  for (const { component } of links) {
    const mark = partMark(component);
    if (mark !== null) byMark.set(mark, component);
  }
  const linked = new Set(byMark.values());
  // A mark stands right behind the kind letter and ends with a z. Only the lengths marks really have are tried: an id from a file can be millions of letters long, and
  // trying every z in it would take hours.
  const lengths = [...new Set([...byMark.keys()].map((mark) => mark.length))].sort((a, b) => a - b);
  const longestFirst = lengths.toReversed();
  const find = (id: string, first: boolean): string | null => {
    for (const length of first ? lengths : longestFirst) {
      const component = id.charCodeAt(length) === Z ? byMark.get(id.slice(1, length + 1)) : undefined;
      if (component !== undefined) return component;
    }
    return null;
  };
  const parts: LinkedParts = {
    owner: (id) => find(id, false),
    outer: (id) => find(id, true),
    home: (component) => (linked.has(component) ? component : find(component, false)),
  };
  PARTS.set(links, parts);
  return parts;
}

/**
 * The linked part of this document that a component, or anything in it, belongs to: itself when it is one, else the outermost it lies in; null when it can be
 * changed here. `id` is any id of the document.
 */
export function linkedPartOf(doc: Linked, id: string): string | null {
  const parts = linkedParts(doc);
  return parts.outer(id) ?? (parts.home(id) === id ? id : null);
}

/** The links this document made itself: not those that came in with another linked part and change only with it. */
export const directLinks = (doc: Linked): FileLink[] => linksOf(doc).filter((l) => linkedParts(doc).owner(l.component) === null);

/**
 * The document with what `folderOf` says about the folders of the files (FileLink.folder), for the links it made itself; undefined: only the name of the file stands
 * there. A folder the document check would refuse is left out. The same object when nothing is different.
 */
export function withLinkFolders(doc: HalfCubeDocument, folderOf: (link: FileLink) => string | undefined): HalfCubeDocument {
  if (doc.links === undefined) return doc;
  const own = new Set(directLinks(doc));
  let changed = false;
  const links = doc.links.map((link): FileLink => {
    if (!own.has(link)) return link;
    const asked = folderOf(link);
    const folder = asked !== undefined && folderFault(asked) === null ? asked : undefined;
    if (folder === link.folder) return link;
    changed = true;
    const { component, document, digest, file, counter } = link;
    return { component, document, digest, file, ...(folder === undefined ? {} : { folder }), counter };
  });
  return changed ? { ...doc, links } : doc;
}

// ------------------------------------------------------------------------------------------------ the rules of the document

/** Control characters, line separators, halves of a character, and the characters that turn the direction of writing: a name with one of them shows as another name than it is. */
// eslint-disable-next-line no-control-regex -- finding control characters is what it is for
export const HIDDEN_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069\p{Cs}]/u;
/** The text without them, on one line: what a name becomes that is typed, pasted or taken from a file. */
export const withoutHidden = (text: string): string => text.replace(new RegExp(HIDDEN_CHARACTERS.source, "gu"), " ").replace(/ {2,}/g, " ").trim();
const PATH_CHARACTERS = /[/\\:*?"<>|]/;
/** Windows opens the device whatever folder or extension stands around the name. */
const DEVICE = /^(?:CON|PRN|AUX|NUL|(?:COM|LPT)[0-9\u00b9\u00b2\u00b3]) *(?:\.|$)/i;
const DIGEST = /^[0-9a-f]{64}$/;

/** Whether the text can be the historyDigest of a project file. */
export const isDigest = (text: string): boolean => DIGEST.test(text);

const characters = (text: string): number => Array.from(text).length;
const tooMany = (text: string, allowed: number): string | null => {
  const chars = characters(text);
  return chars > allowed ? `it has ${chars} characters, at most ${allowed} are allowed` : null;
};

/** Why the text is no name of one file or folder, as the end of a sentence, or null. The name decides where the program looks, so it can only name one thing in one folder. */
export function fileNameFault(name: string): string | null {
  if (name === "") return "it is empty";
  const long = tooMany(name, MAX_LINK_FILE_NAME_CHARS);
  if (long) return long;
  if (PATH_CHARACTERS.test(name)) return 'it holds one of / \\ : * ? " < > |';
  if (HIDDEN_CHARACTERS.test(name)) return "it holds a control or direction character";
  if (/[. ]$/.test(name)) return "it ends with a dot or a space";
  return DEVICE.test(name) ? "it is a device name of Windows" : null;
}

/** How far up a folder may lead before it goes down. */
const MAX_FOLDERS_UP = 2;

/** Why the text is no folder near the project (FileLink.folder), as the end of a sentence, or null: at most two steps up, then only down. */
export function folderFault(folder: string): string | null {
  if (folder === "") return "it is empty";
  const long = tooMany(folder, MAX_LINK_FOLDER_CHARS);
  if (long) return long;
  const names = folder.split("/");
  const down = names.findIndex((n) => n !== "..");
  if ((down < 0 ? names.length : down) > MAX_FOLDERS_UP) return "it leads up more than twice, or up again after a folder";
  for (const name of down < 0 ? [] : names.slice(down)) {
    if (name === "..") return "it leads up more than twice, or up again after a folder";
    const fault = fileNameFault(name);
    if (fault) return `one of its names cannot be used: ${fault}`;
  }
  return null;
}

const named = (part: string | null): string => (part === null ? "no linked part" : `the linked part "${part}"`);

/**
 * What is wrong with the links of the document (empty = valid): an older format version, too many, a component that cannot be linked or is linked twice, a project
 * id, a digest, a file name or a folder that is none, and parts that are mixed with the rest of the document: everything with the mark of a linked part lies in it,
 * nothing else does, and neither uses a material of the other. For a document whose components, occurrences and joints are right.
 */
export function linkProblems(doc: HalfCubeDocument): string[] {
  const { links } = doc;
  if (links === undefined) return [];
  if (doc.format < DOCUMENT_FORMAT_LINKS) return [`document.links belongs to the format version ${DOCUMENT_FORMAT_LINKS}, but the document has the version ${doc.format}.`];
  if (links.length > MAX_DOCUMENT_LINKS) return [`document.links has ${links.length} entries; a document has at most ${MAX_DOCUMENT_LINKS} links.`];
  const out: string[] = [];
  const parts = linkedParts(doc);
  const components = new Set(doc.components.map((c) => c.id));
  const placed = new Set((doc.occurrences ?? []).map((o) => o.component));
  const seen = new Set<string>();
  links.forEach((link, i) => {
    const where = `document.links[${i}] (${link.component})`;
    if (!components.has(link.component)) return void out.push(`${where} names a component the document does not have.`);
    if (link.component === ROOT_COMPONENT) return void out.push(`${where} names the top component, which is no part of a file.`);
    if (partMark(link.component) === null) return void out.push(`${where} names a component whose id has no number, so its part cannot be told from the rest.`);
    if (seen.has(link.component)) return void out.push(`${where} is the second link of this component.`);
    seen.add(link.component);
    const chars = characters(link.document);
    if (chars === 0) out.push(`${where}.document is empty.`);
    if (chars > MAX_LINK_DOCUMENT_ID_CHARS) out.push(`${where}.document has ${chars} characters, at most ${MAX_LINK_DOCUMENT_ID_CHARS} are allowed.`);
    if (HIDDEN_CHARACTERS.test(link.document)) out.push(`${where}.document holds a control or direction character.`);
    if (!isDigest(link.digest)) out.push(`${where}.digest is not 64 lowercase hex characters.`);
    const file = fileNameFault(link.file);
    if (file) out.push(`${where}.file is no file name: ${file}.`);
    if (link.folder !== undefined) {
      if (parts.owner(link.component) !== null) out.push(`${where}.folder stands on a link that came in with another part.`);
      const folder = folderFault(link.folder);
      if (folder) out.push(`${where}.folder is no folder near the project: ${folder}.`);
    }
    if (!placed.has(link.component)) out.push(`${where} has no occurrence; a linked part has a space of its own.`);
  });
  if (out.length > 0) return out;

  // Everything lies where its id says it belongs.
  const lies = (path: string, id: string, container: string): void => {
    const belongs = parts.owner(id);
    const home = components.has(container) ? parts.home(container) : null;
    if (belongs !== home) out.push(`${path} (${id}) belongs to ${named(belongs)} by its id but lies in ${named(home)}.`);
  };
  // A material or an appearance belongs to a part like the bodies that use it: shared with the rest of the document, changing it there would change the part.
  const uses = (path: string, id: string, look: string | undefined): void => {
    if (look === undefined) return;
    const belongs = parts.owner(id);
    const of = parts.owner(look);
    if (belongs !== of) out.push(`${path} (${id}) belongs to ${named(belongs)} by its id but uses "${look}", which belongs to ${named(of)}.`);
  };
  doc.components.forEach((c, i) => {
    if (c.id !== ROOT_COMPONENT && !placed.has(c.id)) lies(`document.components[${i}]`, c.id, c.parent ?? ROOT_COMPONENT);
    c.bodies.forEach((b, k) => {
      const path = `document.components[${i}].bodies[${k}]`;
      lies(path, b.id, c.id);
      uses(path, b.id, b.material);
      uses(path, b.id, b.appearance);
      for (const f of b.faceAppearances ?? []) uses(path, b.id, f.appearance);
    });
  });
  (doc.materials ?? []).forEach((m, i) => uses(`document.materials[${i}]`, m.id, m.appearance));
  doc.timeline.forEach((f, i) => lies(`document.timeline[${i}]`, f.id, f.component));
  (doc.occurrences ?? []).forEach((o, i) => {
    const path = `document.occurrences[${i}]`;
    lies(path, o.id, o.in);
    // A part inside a linked one is shown only there: placed outside as well, it would be something of the part outside of it.
    const of = parts.owner(o.component);
    const belongs = parts.owner(o.id);
    if (of !== belongs) out.push(`${path} (${o.id}) belongs to ${named(belongs)} by its id but places a component of ${named(of)}.`);
  });
  (doc.joints ?? []).forEach((j, i) => lies(`document.joints[${i}]`, j.id, j.in));
  return out;
}
