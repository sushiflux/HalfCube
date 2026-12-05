// The quick option "Alle undurchsichtig" of the navigation bar runs body.setTransparency with value 0 on every see-through body: one undo
// step for any number of bodies and components, bodies that are opaque already stay untouched, nothing to do is no step at all.
import { describe, expect, it } from "vitest";
import { allBodies, transparencyOf } from "../../../app/src/document/body-transparency.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

function withBodies(store: DocumentStore): void {
  store.commit((d) => ({
    ...d,
    components: [
      {
        id: "root",
        name: "Teil",
        bodies: [
          { id: "b1", name: "A", createdBy: "f1", visible: true, transparency: 25 },
          { id: "b2", name: "B", createdBy: "f1", visible: true },
        ],
      },
      { id: "c2", name: "Halter", bodies: [{ id: "b3", name: "C", createdBy: "f2", visible: true, transparency: 90 }] },
    ],
  }));
}
const values = (store: DocumentStore) => allBodies(store.getSnapshot()).map(transparencyOf);
const seeThrough = (store: DocumentStore) =>
  allBodies(store.getSnapshot())
    .filter((b) => transparencyOf(b) > 0)
    .map((b) => b.id);

describe("all opaque", () => {
  it("sets every see-through body of every component to 0 as ONE undo step, and undo brings the values back", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const base = undoDepth(store);
    expect(values(store)).toEqual([25, 0, 90]);
    const answer = okResult(await commands.run("body.setTransparency", { value: 0, bodies: seeThrough(store) }));
    expect(answer).toEqual({ value: 0, bodies: ["b1", "b3"], changed: true });
    expect(values(store)).toEqual([0, 0, 0]);
    // The stored form of "opaque" is the missing field, never a 0.
    for (const body of allBodies(store.getSnapshot())) expect("transparency" in body).toBe(false);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(values(store)).toEqual([25, 0, 90]);
  });

  it("naming every body, opaque ones included, gives the same result in one step", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const base = undoDepth(store);
    await commands.run("body.setTransparency", { value: 0, bodies: allBodies(store.getSnapshot()).map((b) => b.id) });
    expect(values(store)).toEqual([0, 0, 0]);
    expect(undoDepth(store)).toBe(base + 1);
  });

  it("when nothing is see-through the command changes nothing and makes no undo step", async () => {
    const { commands, store } = setup();
    withBodies(store);
    await commands.run("body.setTransparency", { value: 0, bodies: ["b1", "b3"] });
    const base = undoDepth(store);
    expect(seeThrough(store)).toEqual([]);
    expect(okResult(await commands.run("body.setTransparency", { value: 0, bodies: ["b1", "b2", "b3"] }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(base);
  });
});
