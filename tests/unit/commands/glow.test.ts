// The command body.setGlow and what stands behind it: whole bodies, components and single faces give off light or stop, each one undo step; the light colours and the
// warmth read back from a stored colour; what the preview of a slider shows.
import { describe, expect, it } from "vitest";
import { allBodies } from "../../../app/src/document/body-transparency.ts";
import { addMaterial, appearancesOf, findAppearance } from "../../../app/src/document/materials.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import type { Appearance } from "../../../app/src/document/types.ts";
import { catalogues, lookup } from "../../../app/src/i18n/core.ts";
import { GLOW_COLOURS, GLOW_DEFAULT_STRENGTH, glowInView, KELVIN_DEFAULT, KELVIN_MAX, KELVIN_MIN, KELVIN_STEP, kelvinColor, kelvinOfColor } from "../../../app/src/materials/glow.ts";
import { glowOfTarget } from "../../../app/src/materials/surface-edit.ts";
import { SurfaceEditor } from "../../../app/src/materials/surface-editor.ts";
import { GLOW_STEPS, glowScale } from "../../../app/src/screens/main/surfaces/glow-model.ts";
import { marksOf, surfaceSections } from "../../../app/src/screens/main/surfaces/surface-catalogue.ts";
import { shippedLibrary } from "../../../app/src/materials/shipped.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const WARM = kelvinColor(KELVIN_DEFAULT);

function ready() {
  const s = setup();
  s.store.commit((d) => ({ ...d, components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }, { id: "b2", name: "B", createdBy: "f1", visible: true }] }] }));
  return s;
}
const body = (store: DocumentStore, id = "b1") => allBodies(store.getSnapshot()).find((b) => b.id === id)!;
const own = (store: DocumentStore, id = "b1"): Appearance | undefined => {
  const b = body(store, id);
  return b.appearance === undefined ? undefined : findAppearance(store.getSnapshot(), b.appearance);
};
const onFace = (store: DocumentStore, face: string): Appearance | undefined => {
  const id = body(store).faceAppearances?.find((f) => f.face === face)?.appearance;
  return id === undefined ? undefined : findAppearance(store.getSnapshot(), id);
};
const faces = (names: string[]) => ({ kind: "faces" as const, body: "b1", faces: names });
const whole = { kind: "bodies" as const, targets: { bodies: ["b1"] } };

describe("the light colours", () => {
  it("every step of the warmth is read back, and no coloured light is read as white", () => {
    for (let k = KELVIN_MIN; k <= KELVIN_MAX; k += KELVIN_STEP) expect(Math.abs(kelvinOfColor(kelvinColor(k))! - k)).toBeLessThanOrEqual(KELVIN_STEP);
    for (const k of [1900, 2700, 4000, 6500]) expect(kelvinOfColor(kelvinColor(k))).toBe(k);
    for (const c of GLOW_COLOURS) expect(kelvinOfColor(c.color)).toBeNull();
  });

  it("runs from warm to cold", () => {
    const blue = (k: number) => Number.parseInt(kelvinColor(k).slice(5), 16);
    expect(kelvinColor(2700)).toMatch(/^#ff[0-9a-f]{4}$/);
    expect(blue(1900)).toBeLessThan(blue(2700));
    expect(blue(2700)).toBeLessThan(blue(6500));
    expect(blue(6500)).toBeGreaterThan(240);
  });

  it("the brightness slider reaches every step with the keyboard and stops at both ends", () => {
    let v = GLOW_STEPS[0]!;
    for (const step of GLOW_STEPS.slice(1)) expect((v = glowScale.key("ArrowRight", v)!)).toBe(step);
    expect(glowScale.key("ArrowRight", v)).toBe(v);
    expect(glowScale.key("Home", v)).toBe(GLOW_STEPS[0]);
    expect(glowScale.at(glowScale.share(GLOW_DEFAULT_STRENGTH))).toBe(GLOW_DEFAULT_STRENGTH);
    expect(glowScale.key("a", v)).toBeNull();
  });
});

describe("body.setGlow", () => {
  it("lets a part without an appearance glow and takes everything away again, one step each", async () => {
    const { commands, store } = ready(), base = undoDepth(store), before = store.getSnapshot();
    expect(okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, language: "de" }))).toMatchObject({ changed: true, bodies: ["b1"] });
    expect(own(store)).toMatchObject({ name: "Leuchtend", glow: { color: WARM, strength: GLOW_DEFAULT_STRENGTH } });
    expect(body(store, "b2").appearance).toBeUndefined();
    expect(undoDepth(store)).toBe(base + 1);
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, strength: 4 }));
    expect(own(store)!.glow).toEqual({ color: WARM, strength: 4 });
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, color: "#2F7BFF" }));
    expect(own(store)!.glow).toEqual({ color: "#2f7bff", strength: 4 });
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
    expect(okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, color: "#2f7bff" }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(base + 3);
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: false }));
    expect(body(store).appearance).toBeUndefined();
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
    expect(store.getSnapshot().format).toBe(before.format);
    expect(undoDepth(store)).toBe(base + 4);
    for (let i = 0; i < 4; i++) store.undo();
    expect(store.getSnapshot()).toEqual(before);
  });

  it("changes only the part it is given when two share an appearance, and goes back to the shared one", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setAppearance", { bodies: ["b1", "b2"], library: "steel" }));
    const shared = body(store).appearance!;
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true }));
    expect(body(store).appearance).not.toBe(shared);
    expect(own(store, "b2")!.glow).toBeUndefined();
    expect(own(store)).toMatchObject({ name: own(store, "b2")!.name, baseColor: own(store, "b2")!.baseColor, glow: { strength: GLOW_DEFAULT_STRENGTH } });
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: false }));
    expect(body(store).appearance).toBe(shared);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
  });

  it("single faces glow and the rest does not; switched off, the faces follow the body again", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setAppearance", { bodies: ["b1"], library: "steel" }));
    const steel = body(store).appearance!;
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], faces: ["f1:top", "f1:side"], on: true }));
    expect(onFace(store, "f1:top")!.glow).toBeDefined();
    expect(onFace(store, "f1:side")).toBe(onFace(store, "f1:top"));
    expect(own(store)!.glow).toBeUndefined();
    expect(glowOfTarget(store.getSnapshot(), whole)).toMatchObject({ state: "some", strength: GLOW_DEFAULT_STRENGTH, color: WARM });
    expect(glowOfTarget(store.getSnapshot(), faces(["f1:top"])).state).toBe("all");
    expect(glowOfTarget(store.getSnapshot(), faces(["f1:top", "f1:end"])).state).toBe("some");
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], faces: ["f1:top", "f1:side"], on: false }));
    expect(body(store).faceAppearances).toBeUndefined();
    expect(body(store).appearance).toBe(steel);
    expect(appearancesOf(store.getSnapshot())).toHaveLength(1);
  });

  it("a whole body includes its faces; with onlyGlowing only what glows gets the value", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], faces: ["f1:top"], on: true }));
    expect(body(store).appearance).toBeUndefined();
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, strength: 3, onlyGlowing: true }));
    expect(body(store).appearance).toBeUndefined();
    expect(onFace(store, "f1:top")!.glow!.strength).toBe(3);
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, strength: 3 }));
    expect(glowOfTarget(store.getSnapshot(), whole)).toMatchObject({ state: "all", strength: 3 });
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: false }));
    expect(body(store).appearance).toBeUndefined();
    expect(body(store).faceAppearances).toBeUndefined();
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
  });

  it("a component lets every body in it glow, and the appearance of a material stays the material's", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setAppearance", { bodies: ["b2"], library: "brass" }));
    const brass = body(store, "b2").appearance!;
    const material = addMaterial(store, { name: "Messing", density: 8, source: "custom", appearance: brass });
    if (!material.ok) throw new Error("refused");
    okResult(await commands.run("body.setMaterial", { bodies: ["b1", "b2"], material: material.id }));
    okResult(await commands.run("body.setAppearance", { bodies: ["b1", "b2"] }));
    okResult(await commands.run("body.setGlow", { components: ["root"], on: true }));
    expect(own(store)!.glow).toBeDefined();
    expect(own(store, "b2")!.glow).toBeDefined();
    expect(findAppearance(store.getSnapshot(), brass)!.glow).toBeUndefined();
    okResult(await commands.run("body.setGlow", { components: ["root"], on: false }));
    expect(body(store).appearance).toBeUndefined();
    expect(body(store, "b2").appearance).toBeUndefined();
    expect(appearancesOf(store.getSnapshot()).map((a) => a.id)).toEqual([brass]);
  });

  it("keeps the pictures of a surface, and choosing another one leaves no lit copy behind", async () => {
    const { commands, store } = ready();
    const texture = { color: { checksum: "a".repeat(64), type: "png" as const, width: 4, height: 4, bytes: 50 }, tileWidth: 10, tileHeight: 10, rotation: 0 };
    store.commit((d) => ({ ...d, format: 11, nextId: 901, appearances: [{ id: "y900", name: "Mine", baseColor: "#808080", metalness: 0, roughness: 0.5, source: "custom", texture }], components: [{ ...d.components[0]!, bodies: d.components[0]!.bodies.map((b) => ({ ...b, appearance: "y900" })) }] }));
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true }));
    expect(own(store)).toMatchObject({ texture, glow: { color: WARM } });
    okResult(await commands.run("body.setAppearance", { bodies: ["b1"], library: "steel" }));
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true }));
    okResult(await commands.run("body.setSurface", { bodies: ["b1"], appearance: "y900" }));
    expect(body(store).appearance).toBe("y900");
    expect(appearancesOf(store.getSnapshot()).filter((a) => a.glow && a.libraryId === undefined && a.texture === undefined)).toEqual([]);
  });

  it("many parts at once: one step, each keeps its colour when only the brightness changes, and the panel says what differs", async () => {
    const { commands, store } = ready(), both = { kind: "bodies" as const, targets: { bodies: ["b1", "b2"] } };
    const shown = () => glowOfTarget(store.getSnapshot(), both);
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, color: "#ff3b30", strength: 5 }));
    okResult(await commands.run("body.setGlow", { bodies: ["b2"], on: true, color: "#2f7bff", strength: 20 }));
    expect(shown()).toMatchObject({ state: "all", color: undefined, strength: undefined, tone: "coloured" });
    let steps = undoDepth(store);
    okResult(await commands.run("body.setGlow", { bodies: ["b1", "b2"], on: true, strength: 40, onlyGlowing: true }));
    expect(undoDepth(store)).toBe(++steps);
    expect([own(store, "b1")!.glow, own(store, "b2")!.glow]).toEqual([{ color: "#ff3b30", strength: 40 }, { color: "#2f7bff", strength: 40 }]);
    okResult(await commands.run("body.setGlow", { bodies: ["b2"], on: true, color: WARM }));
    expect(shown()).toMatchObject({ color: undefined, strength: 40, tone: "mixed" });
    // Ticking "all of them" again levels nothing.
    expect(okResult(await commands.run("body.setGlow", { bodies: ["b1", "b2"], on: true }))).toMatchObject({ changed: false });
    steps = undoDepth(store);
    okResult(await commands.run("body.setGlow", { bodies: ["b1", "b2"], on: false }));
    expect(undoDepth(store)).toBe(++steps);
    expect(appearancesOf(store.getSnapshot())).toEqual([]);
  });

  it("what only carries a light has no tile, and a part with it is marked as having no surface of its own", async () => {
    const { commands, store } = ready();
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true, language: "de" }));
    const doc = store.getSnapshot(), id = body(store).appearance!;
    const project = surfaceSections(doc, shippedLibrary(), { query: "", kind: "", language: "de", noneName: "Keine eigene" }).find((x) => x.id === "project")!;
    expect(project.tiles.map((t) => t.name)).toEqual(["Keine eigene"]);
    expect([...marksOf(doc, `doc:${id}`)]).toEqual(["none"]);
  });

  it("says when a part is or would be glass", async () => {
    const { commands, store } = ready();
    expect(glowOfTarget(store.getSnapshot(), whole).glass).toBe(false);
    okResult(await commands.run("body.setAppearance", { bodies: ["b1"], library: "glass" }));
    expect(glowOfTarget(store.getSnapshot(), whole)).toMatchObject({ state: "none", glass: true });
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true }));
    expect(glowOfTarget(store.getSnapshot(), whole)).toMatchObject({ state: "all", glass: true });
  });

  it("checks its parameters and says what is not there", async () => {
    const { commands, store } = ready(), before = store.getSnapshot();
    const code = async (p: object): Promise<string> => {
      const r = await commands.run("body.setGlow", p);
      return r.ok ? "ok" : r.error.code;
    };
    expect(await code({ on: true })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"] })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"], on: false, strength: 3 })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"], on: true, strength: 101 })).toBe("invalid_params");
    expect(await code({ bodies: ["b1"], on: true, color: "warmwhite" })).toBe("invalid_params");
    expect(await code({ bodies: ["b9"], on: true })).toBe("not_found");
    expect(await code({ bodies: ["b1"], faces: [], on: true })).toBe("invalid_params");
    expect(store.getSnapshot()).toBe(before);
    for (const l of ["de", "en"] as const) expect(lookup(catalogues[l], "commands.body.setGlow")).toBeTruthy();
  });
});

describe("a slider of the light that is dragged", () => {
  it("shows every value without a step and stores the last one as one", async () => {
    const { commands, store } = ready(), editor = new SurfaceEditor(store, { take: () => Promise.reject(new Error("no pictures")) }, (id, params) => commands.run(id, params));
    okResult(await commands.run("body.setGlow", { bodies: ["b1"], on: true }));
    const stored = store.getSnapshot(), base = undoDepth(store);
    for (const strength of [2, 5, 20]) {
      expect(editor.previewGlow(whole, { on: true, strength, onlyGlowing: true })).toBeNull();
      expect(glowOfTarget(editor.shown(stored), whole).strength).toBe(strength);
    }
    expect(store.getSnapshot()).toBe(stored);
    await editor.commit();
    expect(own(store)!.glow!.strength).toBe(20);
    expect(undoDepth(store)).toBe(base + 1);
    editor.previewGlow(whole, { on: true, strength: 1 });
    editor.cancel();
    expect(editor.shown(store.getSnapshot())).toBe(store.getSnapshot());
  });
});

describe("how strongly the view draws a glow", () => {
  it("leaves faint light as it is, and stronger light stays brighter without running to white", () => {
    expect(glowInView(0.5)).toBe(0.5);
    expect(glowInView(1)).toBe(1);
    const steps = [0.5, 1, 2, 10, 50, 100].map(glowInView);
    expect(steps).toEqual([...new Set(steps)].toSorted((a, b) => a - b));
    expect(steps.at(-1)).toBeLessThan(3);
  });
});
