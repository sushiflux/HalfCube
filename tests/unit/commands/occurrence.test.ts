// The commands of parts that are put in several times: answers, one undo step each, refusals with their reason, the clipboard that puts a part in again, the place
// the active component is worked on at, and that none of it runs while the switch is off.
import { describe, expect, it, vi } from "vitest";
import { clipboardKeyAction } from "../../../app/src/clipboard/keys.ts";
import { besideHome, copiedBox, homeFor, inDocument, placePart } from "../../../app/src/clipboard/part-place.ts";
import { clipboardOf } from "../../../app/src/clipboard/store.ts";
import { partToCopy } from "../../../app/src/clipboard/use-clipboard.ts";
import { partBox } from "../../../app/src/assembly/part-box.ts";
import { occurrencesOf } from "../../../app/src/document/occurrences.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { moveNeeds } from "../../../app/src/model/occurrence-edit.ts";
import { LISTED_STEPS, togetherQuestion } from "../../../app/src/screens/main/together-model.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
/** Adds steps of h5 "Stift" that work on h4 "Deckel". */
function tied(steps = 1, operation: "join" | "cut" = "join"): HalfCubeDocument {
  const doc = occurrenceBase();
  const more = Array.from({ length: steps }, (_, n) => ({ id: `f${90 + n}`, type: "extrude", name: `Extrusion${9 + n}`, component: "h5", face: { body: "b4", face: "f4:end" }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation, body: "b4" }));
  return { ...doc, components: [...doc.components, { id: "h5", name: "Stift", bodies: [] }], timeline: [...doc.timeline, ...more] } as unknown as HalfCubeDocument;
}
function loaded(doc: HalfCubeDocument = occurrenceBase()) {
  const s = setup();
  s.store.load(doc);
  return s;
}
type Setup = ReturnType<typeof setup>;
async function once<R>(s: Setup, id: string, params: object): Promise<R> {
  const depth = undoDepth(s.store);
  const result = okResult<R>(await s.commands.run(id, params));
  expect(undoDepth(s.store)).toBe(depth + 1);
  return result;
}
async function refused(s: Setup, id: string, params: object): Promise<unknown> {
  const before = s.store.getSnapshot();
  const answer = await s.commands.run(id, params);
  expect(s.store.getSnapshot()).toBe(before);
  return answer.ok ? null : (answer.error.details?.["reason"] ?? answer.error.code);
}

describe("the commands", () => {
  it("put the same part in again, at a place or beside the original", async () => {
    const s = loaded();
    const at = await once<{ occurrence: string; count: number }>(s, "occurrence.insert", { component: "h1", in: "root", move: { x: 50, y: 0, z: 0 } });
    expect(at.count).toBe(3);
    const beside = await once<{ occurrence: string }>(s, "occurrence.insert", { component: "h1", from: "i1" });
    expect(occurrencesOf(s.store.getSnapshot()).find((o) => o.id === beside.occurrence)).toMatchObject({ component: "h1", in: "root" });
  });
  it("copy a part independently, and make one place independent where it is", async () => {
    const s = loaded();
    const copy = await once<{ component: string; name: string }>(s, "occurrence.copy", { component: "h1", from: "i1" });
    expect(copy.component).not.toBe("h1");
    expect(s.store.getSnapshot().timeline.length).toBeGreaterThan(4);
    const own = await once<{ component: string; occurrence: string }>(s, "occurrence.makeIndependent", { occurrence: "i1" });
    expect(occurrencesOf(s.store.getSnapshot()).find((o) => o.id === own.occurrence)).toMatchObject({ component: own.component, in: "root" });
  });
  it("hold, name, hide, move and delete one place, each one step", async () => {
    const s = loaded();
    await once(s, "occurrence.setFixed", { occurrence: "i1", fixed: true });
    await once(s, "occurrence.setFixed", { occurrence: "i1", fixed: false });
    expect(await once(s, "occurrence.rename", { occurrence: "i1", name: "Rechts" })).toMatchObject({ name: "Rechts" });
    await once(s, "occurrence.setVisible", { occurrences: ["i1", "i3"], visible: false });
    await once(s, "occurrence.move", { occurrence: "i1", move: { x: 1, y: 2, z: 3 } });
    await once(s, "occurrence.delete", { occurrence: "i1" });
  });
  it("refuse with the reason the window has words for, and change nothing", async () => {
    const s = loaded(tied());
    expect(await refused(s, "occurrence.insert", { component: "h5" })).toBe("not_closed");
    expect(await refused(s, "occurrence.insert", { component: "h99" })).toBe("not_found");
    expect(await refused(s, "occurrence.insert", { component: "root" })).toBe("root");
    expect(await refused(s, "occurrence.insert", { component: "h3", in: "h1", move: { x: 0, y: 0, z: 0 } })).toBe("circle");
    expect(await refused(s, "occurrence.rename", { occurrence: "i3", name: "Deckel" })).toBe("name");
    expect(await refused(s, "occurrence.move", { occurrence: "i1", move: { x: 0, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 0 } })).toBe("place");
  });
  it("make parts that are built together one that can be moved", async () => {
    const s = loaded(tied());
    const result = await once<{ component: string; occurrence: string; created: boolean }>(s, "occurrence.together", { component: "h5" });
    expect(result.created).toBe(true);
    expect(s.store.getSnapshot().components.filter((c) => c.parent === result.component).map((c) => c.id)).toEqual(["h4", "h5"]);
    expect(moveNeeds(s.store.getSnapshot(), result.component)).toEqual({ kind: "ready", occurrence: result.occurrence });
  });
});

describe("the place the active component is worked on at", () => {
  it("is the one asked for, belongs to the window and is no undo step", async () => {
    const s = loaded();
    let told = 0;
    s.store.subscribeActive(() => told++);
    expect(okResult(await s.commands.run("component.activate", { component: "h3", place: "i4" }))).toMatchObject({ changed: true });
    expect(s.store.activePlace).toBe("i4");
    okResult(await s.commands.run("component.activate", { component: "h3", place: "i3" }));
    expect([s.store.activePlace, told, s.store.canUndo]).toEqual(["i3", 2, false]);
  });
});

describe("copy and paste of a part", () => {
  it("puts the same part in again, in what is worked on, with one undo step", async () => {
    const s = loaded();
    okResult(await s.commands.run("clipboard.copy", { component: "h1", place: "i1" }));
    expect(clipboardOf(s.store).get()).toMatchObject({ kind: "part", component: "h1", name: "Halter" });
    const result = await once<{ occurrence: string; in: string; count: number }>(s, "clipboard.paste", { point: { x: 100, y: 0, z: 0 } });
    expect(result).toMatchObject({ in: "root", count: 3 });
  });
  it("says when the part is gone", async () => {
    const s = loaded();
    okResult(await s.commands.run("clipboard.copy", { component: "h4" }));
    okResult(await s.commands.run("component.delete", { component: "h4" }));
    expect(await refused(s, "clipboard.paste", {})).toBe("part_gone");
  });
  it("refuses a body in another part than its own", async () => {
    const s = loaded();
    const shown = s.model.getModelView();
    const bbox = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } };
    vi.spyOn(s.model, "getModelView").mockReturnValue({ ...shown, bodies: [{ id: "b1", bbox }] as unknown as typeof shown.bodies });
    okResult(await s.commands.run("clipboard.copy", { bodies: ["b1"] }));
    expect(await refused(s, "clipboard.paste", { point: { x: 0, y: 0, z: 0 } })).toBe("other_part");
  });
  it("takes the part chosen in the view, else the one of the tree, and bodies as before", () => {
    const tree = { component: "h1", path: "i1" };
    const view = { component: "h1", path: "i2" };
    expect(partToCopy([], tree, null)).toBe(tree);
    expect(partToCopy([{ kind: "component", componentId: "h1" }], tree, view)).toBe(view);
    expect(partToCopy([{ kind: "body", bodyId: "b1" }], tree, null)).toBeNull();
  });
  it("has its keys on a row of the tree as well", () => {
    const event = { key: "c", code: "KeyC", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, repeat: false, isComposing: false, defaultPrevented: false };
    const facts = { zone: "other", keysBelongToTarget: false, inert: false, menuOpen: false } as const;
    expect(clipboardKeyAction(event, { ...facts, inTree: true })).toBe("copy");
    expect(clipboardKeyAction(event, facts)).toBeNull();
  });
});

describe("where a part goes", () => {
  const doc = occurrenceBase();
  const unit = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } };
  const box = partBox(doc, "h3", () => unit)!;
  it("has the box of everything in it, the parts placed in it included", () => {
    expect(box.max.x).toBeCloseTo(10);
    expect(box.min.z).toBeCloseTo(-5);
    expect(partBox(doc, "h3", () => undefined)).toBeNull();
  });
  it("goes into what is worked on, but never into itself", () => {
    expect(homeFor(doc, "h1", "i1", { in: "h3", path: "i4" })).toEqual({ in: "h3", path: "i4" });
    expect(homeFor(doc, "h1", "i1", { in: "h2", path: "i1" })).toEqual({ in: "root", path: "" });
    expect(besideHome(doc, "h1", "i4/i2")).toEqual({ in: "h3", path: "i4" });
  });
  it("comes beside the original without lying over it, and with its centre exactly where a point says", () => {
    const home = { in: "root", path: "" };
    const was = copiedBox(doc, "h3", "i4", box);
    const beside = placePart(doc, { component: "h3", from: "i4", box, home, to: { kind: "beside" } });
    expect(beside.placement.move[0]).toBeGreaterThanOrEqual(was.max.x - box.min.x);
    // With others in the row it goes on past them instead of lying half over one.
    const row = { ...doc, occurrences: [0, 12, 24].map((x, n) => ({ id: `i${n + 1}`, component: "h4", in: "root", place: { move: { x, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } })) };
    const fourth = placePart(row, { component: "h4", from: "i1", box: unit, home, to: { kind: "beside" } }).placement.move[0];
    for (const x of [0, 12, 24]) expect(Math.abs(fourth - x)).toBeGreaterThanOrEqual(9.999);
    const centre = placePart(doc, { component: "h3", from: "i3", box, home: { in: "h3", path: "i4" }, to: { kind: "centre", point: [0, 0, 0] } });
    const inWorld = inDocument(doc, { in: "h3", path: "i4" }, centre.placement);
    expect(inWorld.move.map((v, i) => v + ([box.min.x + box.max.x, box.min.y + box.max.y, box.min.z + box.max.z][i]! / 2))).toEqual([expect.closeTo(0), expect.closeTo(0), expect.closeTo(0)]);
  });
});

describe("the question before parts are moved that are built together", () => {
  const question = (doc: HalfCubeDocument, part: string) => {
    const needs = moveNeeds(doc, part);
    if (needs.kind !== "together") throw new Error(needs.kind);
    return togetherQuestion(de, doc, needs);
  };
  it("names the parts and what holds them, from whichever of them it is asked", () => {
    for (const part of ["h4", "h5"]) {
      const asked = question(tied(), part);
      expect(asked.text).toBe("„Deckel“ und „Stift“ sind zusammen gebaut und bewegen sich nur gemeinsam. Das hält sie zusammen:");
      expect(asked.steps).toEqual([{ id: "f90", name: "Extrusion9", reason: "verbindet sich mit „Deckel“" }]);
      expect(asked.more).toBe(0);
    }
    expect(question(tied(1, "cut"), "h4").steps[0]!.reason).toBe("schneidet in „Deckel“");
  });
  it("lists only the first steps of many and counts the rest", () => {
    const asked = question(tied(9), "h4");
    expect([asked.steps.length, asked.more]).toEqual([LISTED_STEPS, 9 - LISTED_STEPS]);
  });
  it("is not asked for a part that is closed or has places", () => {
    expect(moveNeeds(occurrenceBase(), "h4").kind).toBe("own");
    expect(moveNeeds(occurrenceBase(), "h1", "i2")).toEqual({ kind: "ready", occurrence: "i2" });
  });
});
