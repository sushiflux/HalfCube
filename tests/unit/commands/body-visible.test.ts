// The eye of a body (body.setVisible): which bodies it names, one undo step, nothing when nothing changes, the refusals, and that the engine is
// asked for nothing when only an eye changes (it is display only, like the see-through value).
import { describe, expect, it } from "vitest";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { hiddenBodyIds, withBodyVisible } from "../../../app/src/document/body-visible.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import { serializeDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

function withBodies(store: DocumentStore): void {
  store.commit((d) => ({
    ...d,
    components: [
      { id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }, { id: "b2", name: "B", createdBy: "f1", visible: true }] },
      { id: "c2", name: "Halter", bodies: [{ id: "b3", name: "C", createdBy: "f2", visible: true }] },
    ],
  }));
}
const eyes = (doc: HalfCubeDocument) => allBodies(doc).map((b) => b.visible);

describe("withBodyVisible", () => {
  const { store } = setup();
  withBodies(store);
  const doc = store.getSnapshot();

  it("sets the eye of the named bodies and keeps everything else, by identity", () => {
    const next = withBodyVisible(doc, ["b2"], false);
    expect(eyes(next)).toEqual([true, false, true]);
    expect(next.components[1]).toBe(doc.components[1]);
    expect(next.components[0]!.bodies[0]).toBe(doc.components[0]!.bodies[0]);
    expect(hiddenBodyIds(next)).toEqual(["b2"]);
  });

  it("gives the same document back when nothing changes or the body is unknown", () => {
    expect(withBodyVisible(doc, ["b1"], true)).toBe(doc);
    expect(withBodyVisible(doc, ["zz"], false)).toBe(doc);
  });

  it("is saved with the document: the file text carries the eye of every body", () => {
    const back = JSON.parse(serializeDocument(withBodyVisible(doc, ["b1", "b3"], false))) as HalfCubeDocument;
    expect(eyes(back)).toEqual([false, true, false]);
  });
});

describe("body.setVisible", () => {
  it("hides bodies and components as one undo step and answers what happened", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const base = undoDepth(store);
    expect(okResult(await commands.run("body.setVisible", { visible: false, bodies: ["b1"], components: ["c2"] }))).toEqual({ visible: false, bodies: ["b1", "b3"], changed: true });
    expect(eyes(store.getSnapshot())).toEqual([false, true, false]);
    expect(undoDepth(store)).toBe(base + 1);
    expect(okResult(await commands.run("body.setVisible", { visible: false, bodies: ["b1"] }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(eyes(store.getSnapshot())).toEqual([true, true, true]);
    store.redo();
    expect(eyes(store.getSnapshot())).toEqual([false, true, false]);
    await commands.run("body.setVisible", { visible: true, bodies: ["b1", "b3"] });
    expect(eyes(store.getSnapshot())).toEqual([true, true, true]);
  });

  it("checks its parameters", async () => {
    const { commands, store } = setup();
    withBodies(store);
    expect(await commands.run("body.setVisible", { bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setVisible", { visible: false })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setVisible", { visible: false, bodies: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setVisible", { visible: "no", bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(eyes(store.getSnapshot())).toEqual([true, true, true]);
  });

  it("answers not_found for an id that is not in the document and changes nothing", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const before = store.getSnapshot();
    expect(await commands.run("body.setVisible", { visible: false, bodies: ["zz"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "zz" } } });
    expect(await commands.run("body.setVisible", { visible: false, components: ["zz"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("answers busy while a gesture of the window has an undo group open", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const group = store.beginGroup();
    expect(await commands.run("body.setVisible", { visible: false, bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(eyes(store.getSnapshot())).toEqual([true, true, true]);
  });

  it("is listed with its parameters", () => {
    const { commands } = setup();
    const info = commands.list().find((c) => c.id === "body.setVisible");
    expect(info?.undo).toBe("group");
    expect(JSON.stringify(info?.params)).toContain("components");
  });
});
