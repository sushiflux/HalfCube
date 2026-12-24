// The projection tools of the sketch toolbar ("Projizieren", "Schnittmenge"), what they pick in the 3D view and "Verknüpfung lösen" on the
// selection (screens/sketch/project/).
import { describe, expect, it, vi } from "vitest";
import type { ProjectionSource } from "../../../app/src/document/types.ts";
import type { BodyView, EditOutcome } from "../../../app/src/model/editors.ts";
import type { ProjectedGeometry } from "../../../app/src/engine/generated/protocol.ts";
import { drawToolOf } from "../../../app/src/screens/sketch/draw-registry.ts";
import { bodyPickOf, foreignPickOf, type BodyPick, type BodyPicker, type BodyPickWhat } from "../../../app/src/screens/sketch/project/body-pick.ts";
import { ProjectionPickTool } from "../../../app/src/screens/sketch/project/projection-tool.ts";
import projectModule from "../../../app/src/screens/sketch/project/tools/project.ts";
import intersectModule from "../../../app/src/screens/sketch/project/tools/intersect.ts";
import { deleteSelection, removeProjectedSelection } from "../../../app/src/screens/sketch/project/remove.ts";
import { unlinkableIds, unlinkSelection } from "../../../app/src/screens/sketch/project/unlink.ts";
import { sceneRefOf } from "../../../app/src/viewport/scene-id.ts";
import { pointer, setup } from "./draw-curves-fixture.ts";

const body = (id: string, preview = false): BodyView => ({
    id,
    featureId: "f2",
    meshKey: id,
    preview,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [
      { name: "f2:end", surface: "plane", triangleStart: 0, triangleCount: 2 },
      { name: "f2:lateral:l1#1", refName: "f2:lateral:l1", surface: "plane", triangleStart: 2, triangleCount: 2 },
    ],
    edges: [{ name: "f2:end:l1", pointStart: 0, pointCount: 2 }],
    mesh: {} as BodyView["mesh"],
  });

describe("what a projection tool picks in the 3D view", () => {
  const bodies = [body("b1"), body("b2", true)];

  it("takes an edge or a face by the name a reference stores, or the whole body", () => {
    expect(bodyPickOf({ kind: "edge", bodyId: "b1", edgeId: 0 }, bodies, "edgeOrFace")?.source).toEqual({ kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } });
    expect(bodyPickOf({ kind: "face", bodyId: "b1", faceId: 1 }, bodies, "edgeOrFace")?.source).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:lateral:l1" } });
    expect(bodyPickOf({ kind: "face", bodyId: "b1", faceId: 0 }, bodies, "body")).toEqual({ source: { kind: "body", body: "b1" }, ref: { kind: "body", bodyId: "b1" } });
  });

  it("takes nothing else: planes, corners, a body that is only previewed, an unknown face", () => {
    expect(bodyPickOf({ kind: "plane", plane: "xy" }, bodies, "edgeOrFace")).toBeNull();
    expect(bodyPickOf({ kind: "vertex", bodyId: "b1", vertexId: 0 }, bodies, "edgeOrFace")).toBeNull();
    expect(bodyPickOf({ kind: "face", bodyId: "b2", faceId: 0 }, bodies, "edgeOrFace")).toBeNull();
    expect(bodyPickOf({ kind: "face", bodyId: "b1", faceId: 7 }, bodies, "edgeOrFace")).toBeNull();
  });
});

/** A picker that finds the edge of b1 left of x = 50 px, the top face right of it; records what it highlights. */
function picker() {
  const hovered: (BodyPick | null)[] = [];
  const asked: BodyPickWhat[] = [];
  const bodies: BodyPicker = {
    pick: (x, _y, what) => {
      asked.push(what);
      if (what === "body") return { source: { kind: "body", body: "b1" }, ref: { kind: "body", bodyId: "b1" } };
      return x < 50
        ? { source: { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } }, ref: { kind: "edge", bodyId: "b1", edgeId: 0 } }
        : x < 200
          ? { source: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } }, ref: { kind: "face", bodyId: "b1", faceId: 0 } }
          : null;
    },
    hover: (pick) => hovered.push(pick),
  };
  return { bodies, hovered, asked };
}

function toolSetup(id: "project" | "intersect", withPicker = true) {
  const s = setup();
  const p = picker();
  const projected: [string, ProjectionSource[]][] = [];
  const project = vi.fn<(tool: "project" | "intersect", sources: readonly ProjectionSource[]) => Promise<EditOutcome>>((tool: "project" | "intersect", sources: readonly ProjectionSource[]): Promise<EditOutcome> => {
    projected.push([tool, [...sources]]);
    return Promise.resolve({ ok: true });
  });
  Object.assign(s.editor, { project });
  if (withPicker) s.ctx.bodies = p.bodies;
  return { ...s, ...p, tool: new ProjectionPickTool(s.ctx, id), projected };
}

describe("the projection tools", () => {
  it("are tools of the create group with a placeholder symbol, found by the registry", () => {
    expect(projectModule).toMatchObject({ id: "project", draws: false, repeatable: true, toolbar: { group: "create", family: "project" } });
    expect(intersectModule).toMatchObject({ id: "intersect", draws: false, repeatable: true, toolbar: { group: "create", family: "project" } });
    expect(drawToolOf("project")).toBe(projectModule);
    expect(drawToolOf("intersect")).toBe(intersectModule);
  });

  it("adds an edge, then a face, one click each, and stays active", async () => {
    const t = toolSetup("project");
    expect(t.tool.prompt()).toBe("projectPick");
    await t.tool.down(pointer(2, 0));
    await t.tool.down(pointer(10, 0));
    expect(t.projected).toEqual([
      ["project", [{ kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } }]],
      ["project", [{ kind: "bodyFace", face: { body: "b1", face: "f2:end" } }]],
    ]);
    expect(t.actions).toEqual([{ kind: "project" }, { kind: "project" }]);
    expect(t.done).not.toHaveBeenCalled();
    // Nothing is ever half made: Esc and a right-click have nothing to cancel.
    expect(t.tool.inProgress()).toBe(false);
  });

  it("takes the whole body with the switch, and the section tool cuts with the plane", async () => {
    const t = toolSetup("intersect");
    expect(t.tool.prompt()).toBe("intersectPick");
    const option = t.tool.options()[0]!;
    expect(option).toMatchObject({ id: "wholeBody", checked: false });
    option.set(true);
    expect(t.tool.options()[0]!.checked).toBe(true);
    expect(t.tool.prompt()).toBe("intersectPickBody");
    await t.tool.down(pointer(10, 0));
    expect(t.asked.at(-1)).toBe("body");
    expect(t.projected).toEqual([["intersect", [{ kind: "body", body: "b1" }]]]);
  });

  it("highlights what is under the pointer in the 3D view and clears it when it ends", () => {
    const t = toolSetup("project");
    t.tool.hover(pointer(2, 0));
    t.tool.hover(pointer(3, 0));
    t.tool.hover(pointer(30, 0));
    expect(t.hovered.map((h) => h?.ref.kind ?? null)).toEqual(["edge", null]);
    t.tool.reset();
    expect(t.hovered.at(-1)).toBeNull();
  });

  it("adds nothing where there is no body, while an undo group is open, or without a 3D view", async () => {
    const t = toolSetup("project");
    await t.tool.down(pointer(30, 0));
    const group = t.editor.beginGroup();
    await t.tool.down(pointer(2, 0));
    group.close();
    expect(t.projected).toEqual([]);
    const none = toolSetup("project", false);
    expect(none.tool.prompt()).toBe("projectNoView");
    await none.tool.down(pointer(2, 0));
    expect(none.projected).toEqual([]);
  });
});

describe("edges and faces of another part", () => {
  const at = { move: [1, 2, 3], turn: [0, 0, 0, 1] } as const;
  const shown = sceneRefOf({ kind: "face", bodyId: "b1", faceId: 1 }, "i2");
  const face = foreignPickOf({ kind: "face", bodyId: "b1", faceId: 1 }, [body("b1")], "edgeOrFace", at, shown)!;
  const whole = foreignPickOf({ kind: "face", bodyId: "b1", faceId: 1 }, [body("b1")], "body", at, shown)!;

  function foreignSetup(id: "project" | "intersect", pick: BodyPick) {
    const t = toolSetup(id);
    const others: (boolean | undefined)[] = [];
    const copied: unknown[] = [];
    const said: unknown[] = [];
    t.ctx.bodies = { pick: (_x, _y, _what, o) => { others.push(o); return o ? pick : null; }, hover: (p) => t.hovered.push(p) };
    t.ctx.notify = (n) => said.push(n);
    Object.assign(t.editor, { copyForeign: (source: unknown) => { copied.push(source); return Promise.resolve({ ok: true }); } });
    return { ...t, tool: new ProjectionPickTool(t.ctx, id), others, copied, said };
  }

  it("are named by their full names, with the place they lie at", () => {
    expect(face.foreign).toEqual({ body: "b1", kind: "face", name: "f2:lateral:l1#1", at });
    expect(whole.foreign).toBeNull();
    expect(foreignPickOf({ kind: "vertex", bodyId: "b1", vertexId: 0 }, [body("b1")], "edgeOrFace", at, shown)).toBeNull();
  });

  it("come in as a copy that says it does not follow; nothing is projected", async () => {
    const t = foreignSetup("project", face);
    t.tool.hover(pointer(2, 0));
    expect(t.tool.prompt()).toBe("projectForeign");
    expect(t.hovered.at(-1)?.shown).toBe(shown);
    await t.tool.down(pointer(2, 0));
    expect([t.copied, t.said, t.projected]).toEqual([[face.foreign], ["foreignCopied"], []]);
  });

  it("a whole body is refused with a notice, and the section tool does not ask for other parts", async () => {
    const t = foreignSetup("project", whole);
    await t.tool.down(pointer(2, 0));
    expect([t.copied, t.said]).toEqual([[], ["foreignNoBody"]]);
    const cut = foreignSetup("intersect", face);
    await cut.tool.down(pointer(2, 0));
    expect([cut.others, cut.copied, cut.projected]).toEqual([[false], [], []]);
  });
});

describe("Verknüpfung lösen on the selection", () => {
  const projected: ProjectedGeometry = {
    points: [{ id: "@vertex:f2:end:p1", x: 0, y: 0 }, { id: "@vertex:b1/a:start", x: 0, y: -5, projection: 0, source: 0 }],
    lines: [{ id: "@edge:b1/a", p1: "@vertex:f2:end:p1", p2: "@vertex:b1/a:start", projection: 0, source: 0 }],
    circles: [{ id: "@edge:b1/c", center: "@vertex:f2:end:p1", radius: 3, projection: 1, source: 0 }],
    arcs: [],
  };

  function unlinkSetup() {
    const s = setup();
    s.editor.view = { ...s.editor.view, projected };
    const unlinked: string[] = [];
    Object.assign(s.editor, {
      unlinkProjected: (id: string): Promise<EditOutcome> => {
        unlinked.push(id);
        // What it brought in is no longer projected.
        const p = s.editor.view.projected!;
        s.editor.view = {
          ...s.editor.view,
          projected: { ...p, lines: p.lines.filter((l) => l.id !== id), circles: p.circles.filter((c) => c.id !== id), points: p.points.filter((q) => !q.id.startsWith("@vertex:b1/a")) },
        };
        return Promise.resolve({ ok: true });
      },
    });
    return { ...s, unlinked };
  }

  it("offers only what came from a projection", () => {
    const s = unlinkSetup();
    expect(unlinkableIds(s.editor.getView(), ["p1", "@vertex:f2:end:p1", "@edge:b1/a", "@edge:b1/c"])).toEqual(["@edge:b1/a", "@edge:b1/c"]);
  });

  it("unlinks one source directly and several in one undo group", async () => {
    const one = unlinkSetup();
    expect(await unlinkSelection(one.editor, ["@edge:b1/a", "@vertex:b1/a:start"])).toEqual({ ok: true });
    // The end point went with its line: one call.
    expect(one.unlinked).toEqual(["@edge:b1/a"]);
    expect(one.editor.calls.some((c) => c.name === "beginGroup")).toBe(false);

    const two = unlinkSetup();
    expect(await unlinkSelection(two.editor, ["@edge:b1/a", "@edge:b1/c"])).toEqual({ ok: true });
    expect(two.unlinked).toEqual(["@edge:b1/a", "@edge:b1/c"]);
    expect(two.editor.calls.filter((c) => c.name === "beginGroup")).toHaveLength(1);
  });

  it("refuses a selection without projected geometry from a projection", async () => {
    const s = unlinkSetup();
    expect(await unlinkSelection(s.editor, ["@vertex:f2:end:p1"])).toMatchObject({ ok: false, reason: "invalid", code: "unlinkNotLinked" });
    expect(s.unlinked).toEqual([]);
  });
});

describe("Projektion entfernen and the Delete key on the selection", () => {
  const projected: ProjectedGeometry = {
    points: [{ id: "@vertex:f2:end:p1", x: 0, y: 0 }, { id: "@vertex:b1/a:start", x: 0, y: -5, projection: 0, source: 0 }],
    lines: [{ id: "@edge:b1/a", p1: "@vertex:f2:end:p1", p2: "@vertex:b1/a:start", projection: 0, source: 0 }],
    circles: [{ id: "@edge:b1/c", center: "@vertex:f2:end:p1", radius: 3, projection: 1, source: 0 }],
    arcs: [],
  };

  function removeSetup() {
    const s = setup();
    s.editor.view = { ...s.editor.view, projected };
    const removed: string[] = [];
    Object.assign(s.editor, {
      removeProjected: (id: string): Promise<EditOutcome> => {
        // As the editor: only what a projection brought in can be removed.
        if (![...s.editor.view.projected!.lines, ...s.editor.view.projected!.circles].some((c) => c.id === id)) return Promise.resolve({ ok: false, reason: "invalid", message: "No projection.", code: "removeNotProjected" });
        removed.push(id);
        const p = s.editor.view.projected!;
        s.editor.view = {
          ...s.editor.view,
          projected: { ...p, lines: p.lines.filter((l) => l.id !== id), circles: p.circles.filter((c) => c.id !== id), points: p.points.filter((q) => !q.id.startsWith("@vertex:b1/a")) },
        };
        return Promise.resolve({ ok: true });
      },
    });
    return { ...s, removed };
  }
  const groups = (editor: { calls: { name: string }[] }) => editor.calls.filter((c) => c.name === "beginGroup").length;

  it("removes one source directly and several in one undo group", async () => {
    const one = removeSetup();
    expect(await removeProjectedSelection(one.editor, ["@edge:b1/a", "@vertex:b1/a:start"])).toEqual({ ok: true });
    expect(one.removed).toEqual(["@edge:b1/a"]);
    expect(groups(one.editor)).toBe(0);

    const two = removeSetup();
    expect(await removeProjectedSelection(two.editor, ["@edge:b1/a", "@edge:b1/c"])).toEqual({ ok: true });
    expect(two.removed).toEqual(["@edge:b1/a", "@edge:b1/c"]);
    expect(groups(two.editor)).toBe(1);
  });

  it("refuses a selection without projected geometry from a projection", async () => {
    const s = removeSetup();
    expect(await removeProjectedSelection(s.editor, ["@vertex:f2:end:p1"])).toMatchObject({ ok: false, reason: "invalid", code: "removeNotProjected" });
    expect(s.removed).toEqual([]);
  });

  it("Delete takes the sketch's own elements and the projection sources in ONE undo group", async () => {
    const s = removeSetup();
    expect(await deleteSelection(s.editor, ["p1", "@edge:b1/a", "@vertex:f2:end:p1"])).toEqual({ ok: true });
    expect(s.removed).toEqual(["@edge:b1/a"]);
    // The face's own corner is left out; the own point goes in the same group.
    expect(s.editor.calls.filter((c) => c.name === "remove").map((c) => c.args)).toEqual([[["p1"]]]);
    expect(groups(s.editor)).toBe(1);
  });

  it("Delete without projected geometry is the plain removal; only the face's own edges give the refusal, never silence", async () => {
    const plain = removeSetup();
    expect(await deleteSelection(plain.editor, ["p1"])).toEqual({ ok: true });
    expect(plain.removed).toEqual([]);
    expect(groups(plain.editor)).toBe(0);

    const own = removeSetup();
    expect(await deleteSelection(own.editor, ["@vertex:f2:end:p1"])).toMatchObject({ ok: false, reason: "invalid", code: "removeNotProjected" });
  });

  it("stops at the first refusal and says so", async () => {
    const s = removeSetup();
    const refused: EditOutcome = { ok: false, reason: "invalid", message: "A formula uses it." };
    Object.assign(s.editor, { removeProjected: () => Promise.resolve(refused) });
    expect(await deleteSelection(s.editor, ["p1", "@edge:b1/a"])).toBe(refused);
    expect(s.editor.calls.some((c) => c.name === "remove")).toBe(false);
  });
});
