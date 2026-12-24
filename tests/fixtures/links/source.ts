// A project file as it is read for a linked part, and the states it can have.
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import type { InsertOptions } from "../../../app/src/files/insert-project.ts";
import type { LinkIds, SourceFile } from "../../../app/src/files/link-types.ts";
import { sha256 } from "./digest.ts";

/** The document as a chosen file. Its digest follows from its content, as in a real file. */
export const sourceOf = (doc: HalfCubeDocument, file = "Bein.hcube", files: SourceFile["files"] = []): SourceFile => ({ doc, files, file, digest: sha256(JSON.stringify(doc)) });

/** A newer state: changed, with a counter that went on. */
export const newer = (doc: HalfCubeDocument, change: (doc: HalfCubeDocument) => HalfCubeDocument = (d) => d): HalfCubeDocument => {
  const next = change(doc);
  return { ...next, nextId: Math.max(next.nextId, doc.nextId) + 1 };
};

export const withStep = <T extends Feature>(doc: HalfCubeDocument, id: string, change: Partial<T>): HalfCubeDocument => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === id ? { ...f, ...change } : f)) });

/** The document without a step and the bodies it makes. */
export const withoutStep = (doc: HalfCubeDocument, id: string): HalfCubeDocument => ({
  ...doc,
  timeline: doc.timeline.filter((f) => f.id !== id),
  components: doc.components.map((c) => ({ ...c, bodies: c.bodies.filter((b) => b.createdBy !== id) })),
});

export const planOptions = (store: DocumentStore): LinkIds & Pick<InsertOptions, "nextId" | "nextParameter"> => ({ newId: (kind) => store.newId(kind), nextId: store.nextIdValue, nextParameter: store.nextParameterValue });
