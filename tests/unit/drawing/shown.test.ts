// What a drawing shows (drawing/shown.ts): the eye decides only what a new drawing leaves out; afterwards only the lists of the drawing count.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { hiddenRefs, leftOutRefs, shownEntries } from "../../../app/src/drawing/shown.ts";

const state = { endedBodies: [], steps: [] };
const all = { kind: "component", component: "root" } as const;

/** A body in the top component, and a part placed twice of which the second place is switched off. */
function doc(hidden: { body?: boolean; place?: boolean; component?: boolean } = {}): HalfCubeDocument {
  const empty = createEmptyDocument({ rootName: "Teil", documentId: "doc-shown" });
  return {
    ...empty,
    components: [
      { id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: !hidden.body }] },
      { id: "h2", name: "Halter", ...(hidden.component ? { hidden: true } : {}), bodies: [{ id: "b3", name: "B", createdBy: "f1", visible: true }] },
    ],
    occurrences: [
      { id: "i4", component: "h2", in: "root" },
      { id: "i5", component: "h2", in: "root", ...(hidden.place ? { hidden: true } : {}) },
    ],
  };
}

const view = (id: string, omitted: DrawingView["omitted"]): DrawingView => ({ id, kind: "front", shown: [], omitted, sight: [] });

describe("what a drawing shows", () => {
  it("takes nothing away by the eye", () => {
    const hidden = doc({ body: true, place: true, component: true });
    expect(shownEntries(hidden, all, state)).toEqual(shownEntries(doc(), all, state));
    expect(shownEntries(hidden, all, state)).toHaveLength(3);
  });

  it("names what the eye hides: a body, one place of a part, a part", () => {
    expect(hiddenRefs(doc(), all)).toEqual([]);
    expect(hiddenRefs(doc({ body: true }), all)).toEqual([{ body: "b1" }]);
    expect(hiddenRefs(doc({ place: true }), all)).toEqual([{ body: "b3", path: ["i5"] }]);
    expect(hiddenRefs(doc({ component: true }), all)).toEqual([{ body: "b3", path: ["i4"] }, { body: "b3", path: ["i5"] }]);
    expect(hiddenRefs(doc({ body: true }), { kind: "body", body: "b1" })).toEqual([]);
  });

  it("leaves out what every view omits", () => {
    const lines = { kind: "body" as const, at: { body: "b3", path: ["i5"] } };
    expect(leftOutRefs({ views: [view("z1", [lines]), view("z2", [])] })).toEqual([]);
    expect(leftOutRefs({ views: [] })).toEqual([]);
    const leftOut = leftOutRefs({ views: [view("z1", [lines]), view("z2", [lines])] });
    expect(leftOut).toEqual([lines.at]);
    expect(shownEntries(doc(), all, state, leftOut).map((e) => [e.body, e.path])).toEqual([["b1", []], ["b3", ["i4"]]]);
  });
});
