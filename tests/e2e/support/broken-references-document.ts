// The document of the specs of the list of broken references (broken-references.spec.ts and the manual figure): a box, a face extrusion of its top face that makes its own body (f3), a sketch
// on that top face (f5) and a second face extrusion of it that makes a third body (f6). Everything builds. Joining f3 to the box (breakReferences) merges the top face away, so the
// sketch loses its plane and f6 its face: the two broken references, made the way a user makes them.
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { faceDisc, faceSketchDocument, mmQ } from "../../fixtures/engine/cases.ts";

export function intactReferencesDocument(): HalfCubeDocument {
  const doc = faceSketchDocument(faceDisc());
  const timeline = [...doc.timeline];
  const sketch = timeline.pop()!;
  timeline.push(
    { id: "f3", type: "extrude", name: "Extrusion2", component: "root", face: { body: "b1", face: "f2:end" }, extent: "oneSide", distance: mmQ(5), operation: "newBody", body: "b2" },
    sketch,
    { id: "f6", type: "extrude", name: "Extrusion3", component: "root", face: { body: "b1", face: "f2:end" }, extent: "oneSide", distance: mmQ(3), operation: "newBody", body: "b3" },
  );
  const root = doc.components[0]!;
  const bodies = [...root.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }, { id: "b3", name: "Körper3", createdBy: "f6", visible: true }];
  return { ...doc, components: [{ ...root, bodies }], timeline, nextId: 100 };
}

/** The command that breaks the references of intactReferencesDocument: f3 joins the box, the top face f2:end is gone. */
export const BREAK_REFERENCES = { id: "extrude.edit", params: { feature: "f3", operation: "join", target: "b1" } } as const;
/** The command that undoes it again: f3 makes its own body, the top face is back. */
export const MEND_REFERENCES = { id: "extrude.edit", params: { feature: "f3", operation: "newBody" } } as const;
