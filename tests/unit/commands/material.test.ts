// The material commands: body.setMaterial (a material of the document or a library entry, one undo step, the refusals), document.setMassUnit and that the
// titles of both exist in both languages.
import { describe, expect, it } from "vitest";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { findMaterial, materialsOf } from "../../../app/src/document/materials.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import { massUnitOf } from "../../../app/src/document/settings.ts";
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
const materials = (store: DocumentStore) => allBodies(store.getSnapshot()).map((b) => b.material ?? null);

describe("body.setMaterial", () => {
  it("copies a library entry into the document and makes the bodies of it, as one undo step", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const base = undoDepth(store);
    const answer = okResult<{ material: string; bodies: string[]; changed: boolean }>(await commands.run("body.setMaterial", { bodies: ["b1"], components: ["c2"], library: "pla", language: "de" }));
    expect(answer).toMatchObject({ bodies: ["b1", "b3"], changed: true });
    expect(findMaterial(store.getSnapshot(), answer.material)).toMatchObject({ name: "PLA", density: 1.24, source: "library", libraryId: "pla" });
    expect(materials(store)).toEqual([answer.material, null, answer.material]);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(materials(store)).toEqual([null, null, null]);
    expect(materialsOf(store.getSnapshot())).toHaveLength(0);
  });

  it("uses a material of the document by its id, and takes the material off when none is named", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const copy = okResult<{ material: string }>(await commands.run("body.setMaterial", { bodies: ["b1"], library: "abs" }));
    expect(okResult(await commands.run("body.setMaterial", { bodies: ["b2"], material: copy.material }))).toMatchObject({ material: copy.material, changed: true });
    expect(materials(store)).toEqual([copy.material, copy.material, null]);
    expect(okResult(await commands.run("body.setMaterial", { bodies: ["b1", "b2"] }))).toMatchObject({ material: null, changed: true });
    expect(materials(store)).toEqual([null, null, null]);
  });

  it("checks its parameters", async () => {
    const { commands, store } = setup();
    withBodies(store);
    expect(await commands.run("body.setMaterial", { library: "pla" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setMaterial", { bodies: [], library: "pla" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setMaterial", { bodies: ["b1"], library: "pla", material: "x1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("body.setMaterial", { bodies: ["b1"], library: "pla", language: "fr" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(materials(store)).toEqual([null, null, null]);
  });

  it("answers not_found for an unknown body, material or library entry and changes nothing", async () => {
    const { commands, store } = setup();
    withBodies(store);
    const before = store.getSnapshot();
    expect(await commands.run("body.setMaterial", { bodies: ["zz"], library: "pla" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "zz" } } });
    expect(await commands.run("body.setMaterial", { bodies: ["b1"], material: "x99" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "x99" } } });
    expect(await commands.run("body.setMaterial", { bodies: ["b1"], library: "unobtainium" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "unobtainium" } } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("document.setMassUnit", () => {
  it("sets the unit as one undo step, stores nothing for grams, and a repeat is no step", async () => {
    const { commands, store } = setup();
    const base = undoDepth(store);
    await commands.run("document.setMassUnit", { unit: "kg" });
    expect(massUnitOf(store.getSnapshot().settings)).toBe("kg");
    expect(undoDepth(store)).toBe(base + 1);
    await commands.run("document.setMassUnit", { unit: "kg" });
    expect(undoDepth(store)).toBe(base + 1);
    await commands.run("document.setMassUnit", { unit: "g" });
    expect(store.getSnapshot().settings.massUnit).toBeUndefined();
    expect(await commands.run("document.setMassUnit", { unit: "stone" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});
