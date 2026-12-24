// Where the files of linked parts lie, written into the document (DocumentStore.settleLinkFolders, links.ts withLinkFolders): only that changes, in every state of the
// history, and nobody has to save or undo anything because of it.
import { describe, expect, it } from "vitest";
import { directLinks, linkOf, linksOf, withLinkFolders } from "../../../app/src/document/links.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { SketchHistory } from "../../../app/src/model/sketch-history.ts";
import { planLink } from "../../../app/src/files/link-project.ts";
import { planOptions, sourceOf } from "../../fixtures/links/source.ts";
import { linkedDocument, partFile } from "../../fixtures/links/linked-document.ts";

const L = linkedDocument();
const folderIn = (store: DocumentStore) => linkOf(store.getSnapshot(), L.part)?.folder;
const unit = (lengthUnit: "mm" | "cm" | "m") => (d: HalfCubeDocument): HalfCubeDocument => ({ ...d, settings: { ...d.settings, lengthUnit } });

/** `file` linked into `doc` the way the program does it. */
function linked(doc: HalfCubeDocument, file: HalfCubeDocument, name: string): HalfCubeDocument {
  const plan = planLink(doc, sourceOf(file, `${name}.hcube`), { ...planOptions(new DocumentStore(doc)), name, parent: "root" });
  if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
  return plan.doc;
}

describe("the folders of linked parts", () => {
  it("change nothing else, stay out of a part inside a part, and leave out what the document check would refuse", () => {
    const inner = linked(partFile(), { ...partFile(), documentId: "doc-inner" }, "Schraube");
    const nested = linked(L.doc, { ...inner, documentId: "doc-outer" }, "Tür");
    const next = withLinkFolders(nested, () => "../Teile");
    expect(linksOf(nested).length).toBeGreaterThan(directLinks(nested).length);
    expect(linksOf(next).map((l) => l.folder)).toEqual(linksOf(nested).map((l) => (directLinks(nested).includes(l) ? "../Teile" : undefined)));
    expect({ ...next, links: null }).toEqual({ ...nested, links: null });
    expect(documentProblems(next)).toEqual([]);
    expect(withLinkFolders(next, (l) => l.folder)).toBe(next);
    expect(withLinkFolders(nested, () => "../../../weit")).toBe(nested);
    expect(withLinkFolders(next, () => undefined)).toEqual(nested);
  });

  it("are in every state undo and redo bring back, and the saved one stays the saved one", () => {
    const store = new DocumentStore(L.doc);
    store.commit(unit("cm"));
    store.markSaved();
    store.commit(unit("m"));
    store.undo();
    const changes: boolean[] = [];
    store.subscribeDirty(() => changes.push(store.isDirty));
    store.settleLinkFolders(() => "../Teile");
    expect([store.isDirty, store.canUndo, store.canRedo, folderIn(store)]).toEqual([false, true, true, "../Teile"]);
    expect(changes).toEqual([]);
    store.redo();
    expect([store.isDirty, folderIn(store)]).toEqual([true, "../Teile"]);
    store.undo();
    expect(store.isDirty).toBe(false);
    store.undo();
    expect([store.isDirty, store.canUndo, folderIn(store)]).toEqual([true, false, "../Teile"]);
  });

  it("a document that was changed, and one that is in no file, stay so", () => {
    const store = new DocumentStore(L.doc);
    store.commit(unit("cm"));
    store.settleLinkFolders(() => "Teile");
    expect(store.isDirty).toBe(true);
    store.undo();
    expect(store.isDirty).toBe(false);
    store.markUnsaved();
    store.settleLinkFolders(() => "Andere");
    expect(store.isDirty).toBe(true);
  });

  it("fit into an open group and into the steps of an open sketch without being one", () => {
    const store = new DocumentStore(L.doc);
    store.commit(unit("cm"));
    store.undo();
    const sketch = new SketchHistory(store);
    const group = store.beginGroup();
    store.settleLinkFolders(() => "Teile");
    expect(sketch.getState().canUndo).toBe(false);
    store.commit(unit("m"));
    store.settleLinkFolders(() => "Andere");
    store.commit(unit("cm"));
    group.cancel();
    expect([store.canUndo, store.canRedo, store.getSnapshot().settings.lengthUnit, folderIn(store)]).toEqual([false, true, "mm", "Andere"]);
    store.redo();
    expect([store.getSnapshot().settings.lengthUnit, folderIn(store)]).toEqual(["cm", "Andere"]);
    sketch.dispose();
  });
});
