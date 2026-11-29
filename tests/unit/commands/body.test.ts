// The command behind the body menu entry "Durchsichtigkeit" (body.setTransparency): parameters, answers, one undo step, the refusals.
import { describe, expect, it } from "vitest";
import { allBodies, transparencyOf } from "../../../app/src/document/body-transparency.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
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
const values = (store: DocumentStore) => allBodies(store.getSnapshot()).map(transparencyOf);

describe("body.setTransparency", () => {
  it("sets bodies and components as one undo step and answers what happened", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const base = undoDepth(store);
    expect(okResult(await commands.run("body.setTransparency", { value: 40, bodies: ["b1"], components: ["c2"] }))).toEqual({ value: 40, bodies: ["b1", "b3"], changed: true });
    expect(values(store)).toEqual([40, 0, 40]);
    expect(undoDepth(store)).toBe(base + 1);
    expect(okResult(await commands.run("body.setTransparency", { value: 40, bodies: ["b1"] }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(values(store)).toEqual([0, 0, 0]);
  });

  it("checks its parameters", async () => {
    const { commands, store } = setup();
    withBodies(store);
    expect(await commands.run("body.setTransparency", { value: 95, bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setTransparency", { value: 12, bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setTransparency", { value: 12.5, bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setTransparency", { bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setTransparency", { value: 10 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setTransparency", { value: 10, bodies: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(values(store)).toEqual([0, 0, 0]);
  });

  it("answers not_found for an id that is not in the document and changes nothing", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const before = store.getSnapshot();
    expect(await commands.run("body.setTransparency", { value: 10, bodies: ["zz"] })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "zz" } } });
    expect(await commands.run("body.setTransparency", { value: 10, components: ["zz"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("answers busy while a gesture of the window has an undo group open", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const group = store.beginGroup();
    expect(await commands.run("body.setTransparency", { value: 10, bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(values(store)).toEqual([0, 0, 0]);
  });

  it("is listed with its parameters", () => {
    const { commands } = setup();
    const info = commands.list().find((c) => c.id === "body.setTransparency");
    expect(info?.undo).toBe("group");
    expect(JSON.stringify(info?.params)).toContain("components");
  });
});
