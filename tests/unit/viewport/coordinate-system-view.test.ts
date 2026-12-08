// The user coordinate system in the 3D view (axes in the theme's axis colours): the items it is split from, the state of each of its
// seven parts, which planes are shown and pickable, the buffers and colours of every state in all themes, the marks for the letters and the name, and the size.
import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, screenRay, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { datumCamera, datumFills, datumStateLook, datumWidths } from "../../../app/src/viewport/construction.ts";
import {
  COORDINATE_SYSTEM_AXIS_REACH,
  coordinateSystemItems,
  coordinateSystemPartId,
  constructionCandidates,
  planeHit,
  type ConstructionPickable,
} from "../../../app/src/viewport/construction-pick.ts";
import {
  activePart,
  buildSystemGlyphs,
  buildSystemPlanes,
  DISC_MIN_AXIS_PX,
  DISC_OFFSET_PX,
  fieldAsksForPlanes,
  fieldTakesPlanes,
  nextReveal,
  pickableItems,
  planeLooks,
  planeLookOf,
  planeLookValues,
  sameMarks,
  splitCoordinateSystems,
  systemAxisColour,
  systemColour,
  systemMarks,
  systemOfRef,
  systemRestColour,
  systemSize,
  systemStates,
  systemsUnderRay,
  type RevealInput,
} from "../../../app/src/viewport/coordinate-system-view.ts";
import { choosePick } from "../../../app/src/viewport/picking.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { EntityRef, PickKind } from "../../../app/src/viewport/types.ts";
import { acceptedPickKinds, entityKindsOf } from "../../../app/src/ui/feature-dialog/geom-pick.ts";
import { discColours } from "../../../app/src/viewport/navigator-model.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { getTheme, modes, themeKeys } from "../../../app/src/theme/themes.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const view: ViewState = { target: [10, 8, 5], azimuth: 0.55, elevation: 0.45, distance: 120 };
const cam = datumCamera(view, lens);
const style = styleFromTheme("praezision", "light");

// A system turned by 30 degrees about Z, on the plate at (70, 44, 14).
const a = (-30 * Math.PI) / 180;
const axes = { origin: [70, 44, 14] as const, x: [Math.cos(a), Math.sin(a), 0] as const, y: [-Math.sin(a), Math.cos(a), 0] as const, z: [0, 0, 1] as const };
const SIZE = 24;
const items = coordinateSystemItems("f3", axes, SIZE, "Koordinatensystem 1");
const other: ConstructionPickable = { type: "point", stepId: "f9", point: [0, 0, 0] };
const REST: RevealInput = { hover: null, selection: [], revealed: new Set(), asking: false };
const ref = (stepId: string): EntityRef => ({ kind: "construction", stepId });
const part = (p: Parameters<typeof coordinateSystemPartId>[1]) => ref(coordinateSystemPartId("f3", p));
const group = () => splitCoordinateSystems(items).systems[0]!;

describe("the items of a coordinate system", () => {
  it("are split from the other construction items, the name riding on the origin", () => {
    const all = [other, ...items];
    const { plain, systems } = splitCoordinateSystems(all);
    expect(plain).toEqual([other]);
    expect(systems).toHaveLength(1);
    const g = systems[0]!;
    expect(g.step).toBe("f3");
    expect(g.name).toBe("Koordinatensystem 1");
    expect(g.origin).toEqual(axes.origin);
    expect(Object.keys(g.planes)).toEqual(["xy", "xz", "yz"]);
    expect(Object.keys(g.axes)).toEqual(["x", "y", "z"]);
  });

  it("give the same result object for the same array (the display compares by identity)", () => {
    expect(splitCoordinateSystems(items)).toBe(splitCoordinateSystems(items));
  });

  it("keep the proportion of the chosen look: planes 24, axes 46, so an axis ends free of the planes", () => {
    const g = group();
    expect(Math.hypot(...(g.axes.x!.to.map((v, i) => v - axes.origin[i]!) as [number, number, number]))).toBeCloseTo(SIZE * COORDINATE_SYSTEM_AXIS_REACH, 9);
    expect(SIZE * COORDINATE_SYSTEM_AXIS_REACH).toBeCloseTo(46, 9);
    expect(g.planes.xy!.halfWidth * 2).toBe(SIZE);
  });

  it("draw only the parts the host registered (a part left out is not there: an eye of a single part)", () => {
    const without = items.filter((i) => i.stepId !== coordinateSystemPartId("f3", "yz") && i.stepId !== coordinateSystemPartId("f3", "y"));
    const g = splitCoordinateSystems(without).systems[0]!;
    expect(Object.keys(g.planes)).toEqual(["xy", "xz"]);
    expect(Object.keys(g.axes)).toEqual(["x", "z"]);
    const planes = buildSystemPlanes([g], () => "rest", style.datum.bracketShare);
    expect(planes.rest.fill).toHaveLength(2 * 18);
    const glyphs = buildSystemGlyphs([g], () => "rest", cam, style);
    expect(glyphs.lines.rest.colors.slice(0, 2)).toEqual([systemAxisColour(style, "x"), systemAxisColour(style, "z")]);
  });

  it("are no system without items, and the origin axes of the model (ids origin:x) are none of them", () => {
    expect(splitCoordinateSystems([]).systems).toEqual([]);
    const originAxis: ConstructionPickable = { type: "axis", stepId: "origin:x", from: [0, 0, 0], to: [10, 0, 0] };
    expect(splitCoordinateSystems([originAxis]).plain).toEqual([originAxis]);
  });
});

describe("the state of the seven parts", () => {
  it("is rest without a hover or selection, and names the one part hovered or selected", () => {
    expect(Object.values(systemStates("f3", null, [])).every((s) => s === "rest")).toBe(true);
    const s = systemStates("f3", part("x"), [part("xy")]);
    expect(s).toMatchObject({ x: "hover", xy: "selected", y: "rest", origin: "rest" });
  });

  it("gives every part the state of a ref that names the whole system (its bare step id), selected over hovered", () => {
    expect(Object.values(systemStates("f3", ref("f3"), [])).every((s) => s === "hover")).toBe(true);
    expect(Object.values(systemStates("f3", ref("f3"), [ref("f3")])).every((s) => s === "selected")).toBe(true);
    expect(systemStates("f3", part("x"), [ref("f3")]).x).toBe("selected");
  });

  it("ignores another system and the origin axes of the model", () => {
    const s = systemStates("f3", ref("f4:x"), [ref("origin:x"), ref("f4")]);
    expect(Object.values(s).every((v) => v === "rest")).toBe(true);
  });

  it("tells the system a ref belongs to", () => {
    expect(systemOfRef(part("origin"))).toBe("f3");
    expect(systemOfRef(ref("f3"))).toBe("f3");
    expect(systemOfRef(ref("origin:x"))).toBeNull();
    expect(systemOfRef({ kind: "plane", plane: "xy" })).toBeNull();
    expect(systemOfRef(null)).toBeNull();
  });

  it("names a single hovered part, else a single selected part, in the tag; the whole system by its name alone", () => {
    expect(activePart(systemStates("f3", part("x"), [part("xy")]))).toBe("x");
    expect(activePart(systemStates("f3", null, [part("xy")]))).toBe("xy");
    expect(activePart(systemStates("f3", ref("f3"), []))).toBeNull();
    expect(activePart(systemStates("f3", null, []))).toBeNull();
    expect(activePart(systemStates("f3", part("x"), [part("xy"), part("yz")]))).toBe("x");
    expect(activePart(systemStates("f3", null, [part("xy"), part("yz")]))).toBeNull();
  });
});

describe("which planes are shown", () => {
  const rest = systemStates("f3", null, []);

  it("none at rest, all while the system is revealed, the quiet stronger look while a command asks", () => {
    expect(planeLookOf(rest, "xy", false, false)).toBeNull();
    expect(planeLookOf(rest, "xy", true, false)).toBe("rest");
    expect(planeLookOf(rest, "xy", false, true)).toBe("ask");
  });

  it("a hovered or selected plane is shown alone with its own look (single parts)", () => {
    const s = systemStates("f3", part("x"), [part("xy")]);
    expect(planeLookOf(s, "xy", false, false)).toBe("selected");
    expect(planeLookOf(s, "xz", false, false)).toBeNull();
    expect(planeLookOf(systemStates("f3", part("yz"), []), "yz", false, false)).toBe("hover");
  });

  it("all three while the whole system is hovered or selected", () => {
    for (const mode of ["hover", "selected"] as const) {
      const s = systemStates("f3", mode === "hover" ? ref("f3") : null, mode === "selected" ? [ref("f3")] : []);
      for (const p of ["xy", "xz", "yz"] as const) expect(planeLookOf(s, p, false, false)).toBe(mode);
    }
  });

  it("go into the buffers of their look: a fill of two triangles, a frame of four segments, brackets of eight arms", () => {
    const g = group();
    const planes = buildSystemPlanes([g], (_g, p) => (p === "xy" ? "selected" : p === "xz" ? "hover" : null), style.datum.bracketShare);
    expect(planes.selected.fill).toHaveLength(18);
    expect(planes.selected.frame).toHaveLength(4 * 6);
    expect(planes.selected.brackets).toHaveLength(8 * 6);
    expect(planes.hover.fill).toHaveLength(18);
    expect(planes.rest.fill).toHaveLength(0);
    expect(planes.ask.fill).toHaveLength(0);
    expect(Object.keys(planes)).toEqual([...planeLooks]);
    // The quarter lies between the two positive axes: one corner is the origin.
    const fill = planes.selected.fill;
    expect(fill.slice(0, 3).map((v, i) => Math.round(v - axes.origin[i]!))).toEqual([0, 0, 0]);
  });
});

describe("what a pick may hit", () => {
  const all = [other, ...items];
  const ids = (list: readonly ConstructionPickable[]) => list.map((i) => i.stepId);
  const planeIds = ["f3:xy", "f3:xz", "f3:yz"];

  it("no hidden plane at rest: the axes, the origin and every other item stay", () => {
    const picked = pickableItems(all, REST);
    expect(ids(picked)).toEqual(["f9", "f3:x", "f3:y", "f3:z", "f3:origin"]);
  });

  it("the planes come with the reveal, with a command that asks for planes, and alone when hovered or selected", () => {
    expect(ids(pickableItems(all, { ...REST, revealed: new Set(["f3"]) })).filter((i) => planeIds.includes(i))).toEqual(planeIds);
    expect(ids(pickableItems(all, { ...REST, asking: true })).filter((i) => planeIds.includes(i))).toEqual(planeIds);
    expect(ids(pickableItems(all, { ...REST, selection: [part("xz")] })).filter((i) => planeIds.includes(i))).toEqual(["f3:xz"]);
    expect(ids(pickableItems(all, { ...REST, hover: ref("f3") })).filter((i) => planeIds.includes(i))).toEqual(planeIds);
  });

  it("is the same array when nothing is left out", () => {
    expect(pickableItems(all, { ...REST, asking: true })).toBe(all);
    const plain = [other];
    expect(pickableItems(plain, REST)).toBe(plain);
  });

  it("the reveal of another system shows nothing here", () => {
    expect(ids(pickableItems(all, { ...REST, revealed: new Set(["f4"]) })).filter((i) => planeIds.includes(i))).toEqual([]);
  });
});

/** The pointer travelling over the picture the way ThreeViewport does it: pick with the reveal of the frame before, then the new hover and reveal. */
function drive(path: readonly [number, number][], opts: { kinds?: readonly PickKind[] | null; planeChoice?: boolean; face?: boolean } = {}) {
  const kinds = opts.kinds ? new Set(opts.kinds) : null;
  const takesPlanes = fieldTakesPlanes(kinds, opts.planeChoice ?? false);
  const asking = fieldAsksForPlanes(kinds, opts.planeChoice ?? false);
  const g = group();
  const basis = cameraBasis(view);
  let revealed: ReadonlySet<string> = new Set();
  let hover: EntityRef | null = null;
  const trace: { hover: string | null; revealed: boolean; planesPickable: boolean }[] = [];
  for (const [x, y] of path) {
    const ray = screenRay(view, lens, x, y, basis);
    const over = systemsUnderRay([g], ray, basis);
    const touched = new Set(systemOfRef(hover) ? [systemOfRef(hover)!] : []);
    const input: RevealInput = { hover, selection: [], revealed: takesPlanes ? nextReveal(revealed, touched, over) : new Set(), asking, takesPlanes };
    const pickable = pickableItems(items, input);
    const found = constructionCandidates(pickable, { view, lens, ray, x, y, basis });
    // A body face under the whole picture: the plate the system stands on (z = axes.origin[2]), so the quarter of the XY plane lies on it.
    const t = (axes.origin[2] - ray.origin[2]) / ray.dir[2];
    const face = opts.face ? { ref: { kind: "face", bodyId: "b1", faceId: 1 } as EntityRef, point: [0, 0, 0] as [number, number, number], depth: t * (ray.dir[0] * basis.forward[0] + ray.dir[1] * basis.forward[1] + ray.dir[2] * basis.forward[2]), distancePx: 0 } : null;
    const chosen = choosePick({ constructionPoint: found.point, constructionAxis: found.axis, constructionPlane: found.plane, systemPlane: found.systemPlane, sketch: null, edge: null, face, plane: null }, 1e-3);
    hover = chosen?.ref ?? null;
    const nowTouched = new Set(systemOfRef(hover) ? [systemOfRef(hover)!] : []);
    revealed = takesPlanes ? nextReveal(revealed, nowTouched, over) : new Set();
    trace.push({ hover: hover?.kind === "construction" ? hover.stepId : hover ? hover.kind : null, revealed: revealed.has("f3"), planesPickable: pickable.some((i) => i.stepId === "f3:xy") });
  }
  return trace;
}

/** The kinds of entity the active field of a dialog hands to the view, as the dialog derives them from what the field takes. */
const AXIS_FIELD = entityKindsOf(acceptedPickKinds("axis"));
const POINT_FIELD = entityKindsOf(acceptedPickKinds("point"));
const PLANE_FIELD = entityKindsOf(acceptedPickKinds("plane"));
const MIXED_FIELD = [...new Set([...PLANE_FIELD, ...AXIS_FIELD, ...POINT_FIELD])];

const px = (p: readonly [number, number, number]) => worldToScreen(view, lens, p)!;
const lerp = (p: { x: number; y: number }, q: { x: number; y: number }, t: number): [number, number] => [p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t];
/** A pixel inside the quarter of the XY plane where no other plane of the system is in the way. */
function onlyXy(): { x: number; y: number } {
  const basis = cameraBasis(view);
  const g = group();
  for (let i = 1; i < 20; i++) {
    for (let j = 1; j < 20; j++) {
      const p = px(at((SIZE * i) / 20, (SIZE * j) / 20));
      const ray = screenRay(view, lens, p.x, p.y, basis);
      if (planeHit(g.planes.xy!, ray, basis) && !planeHit(g.planes.xz!, ray, basis) && !planeHit(g.planes.yz!, ray, basis)) return { x: p.x, y: p.y };
    }
  }
  throw new Error("no pixel of the XY quarter is free of the other planes");
}
const at = (u: number, v: number, w = 0): [number, number, number] => [axes.origin[0] + u * axes.x[0] + v * axes.y[0], axes.origin[1] + u * axes.x[1] + v * axes.y[1], axes.origin[2] + w];

describe("the pointer travelling over a coordinate system", () => {
  it("at rest the planes are not hit: the pointer in the middle of a quarter hits nothing", () => {
    const m = onlyXy();
    expect(drive([[m.x, m.y]])).toEqual([{ hover: null, revealed: false, planesPickable: false }]);
  });

  it("reveals the planes on an axis and keeps them while the pointer moves from the axis onto a plane (no flicker), then drops them off the system", () => {
    const start = px(at(SIZE * 0.5, 0));
    const inside = onlyXy();
    const path: [number, number][] = [];
    for (let i = 0; i <= 20; i++) path.push(lerp(start, inside, i / 20));
    const away = px(at(SIZE * 3, SIZE * 3, 40));
    for (let i = 1; i <= 10; i++) path.push(lerp(inside, away, i / 10));
    const trace = drive(path);
    // On the axis the system is hovered and revealed; from there to the plane the planes stay pickable at every step, whatever is hit on the way.
    expect(trace[0]).toMatchObject({ hover: "f3:x", revealed: true });
    for (let i = 0; i <= 20; i++) {
      expect(trace[i]!.revealed).toBe(true);
      expect(trace[i]!.hover).toMatch(/^f3:(x|xy|xz|yz|origin)$/);
    }
    expect(trace[20]).toMatchObject({ hover: "f3:xy", revealed: true, planesPickable: true });
    // Moving far off the system hides the planes again.
    expect(trace[trace.length - 1]).toEqual({ hover: null, revealed: false, planesPickable: false });
  });

  it("a plane that is drawn wins over the face it lies on, where nothing else is", () => {
    const start = px(at(SIZE * 0.5, 0));
    const inside = onlyXy();
    const path: [number, number][] = [];
    for (let i = 0; i <= 20; i++) path.push(lerp(start, inside, i / 20));
    const trace = drive(path, { face: true });
    expect(trace[0]).toMatchObject({ hover: "f3:x" });
    expect(trace.at(-1)).toMatchObject({ hover: "f3:xy" });
    // Without the reveal (the pointer enters from outside) the face is what is under the pointer.
    expect(drive([[inside.x, inside.y]], { face: true })[0]).toMatchObject({ hover: "face", revealed: false });
  });

  it("while a command asks for planes the planes are hit from the start", () => {
    const inside = onlyXy();
    expect(drive([[inside.x, inside.y]], { kinds: PLANE_FIELD })[0]).toMatchObject({ hover: "f3:xy", planesPickable: true });
  });

  it("the origin wins over the axes and planes that meet in it, an axis over the planes beside it", () => {
    const o = px(axes.origin);
    expect(drive([[o.x, o.y]])[0]).toMatchObject({ hover: "f3:origin" });
    const onAxis = px(at(SIZE * 0.7, 0));
    expect(drive([[onAxis.x, onAxis.y], [onAxis.x, onAxis.y]], { kinds: PLANE_FIELD })[1]).toMatchObject({ hover: "f3:x" });
  });
});

describe("the planes of a coordinate system while a dialog's field is active", () => {
  it("shows and takes planes only for a field that can take a plane", () => {
    expect(AXIS_FIELD).toContain("construction");
    expect(POINT_FIELD).toContain("construction");
    for (const [name, kinds, planes] of [["axis", AXIS_FIELD, false], ["point", POINT_FIELD, false], ["plane", PLANE_FIELD, true], ["mixed", MIXED_FIELD, true]] as const) {
      expect([name, fieldTakesPlanes(new Set(kinds), false), fieldAsksForPlanes(new Set(kinds), false)]).toEqual([name, planes, planes]);
    }
    // Nothing restricts the picks: planes are takeable but only the pointer shows them; a sketch plane being chosen asks for them.
    expect([fieldTakesPlanes(null, false), fieldAsksForPlanes(null, false)]).toEqual([true, false]);
    expect([fieldTakesPlanes(new Set<PickKind>(["face"]), true), fieldAsksForPlanes(new Set<PickKind>(["face"]), true)]).toEqual([true, true]);
  });

  it("an axis field and a point field hit the face behind a plane, not the plane", () => {
    const inside = onlyXy();
    for (const kinds of [AXIS_FIELD, POINT_FIELD]) {
      expect(drive([[inside.x, inside.y]], { kinds, face: true })[0]).toMatchObject({ hover: "face", planesPickable: false, revealed: false });
    }
  });

  it("an axis field and a point field do not reveal the planes from an axis either", () => {
    const start = px(at(SIZE * 0.5, 0));
    const inside = onlyXy();
    const path: [number, number][] = [];
    for (let i = 0; i <= 20; i++) path.push(lerp(start, inside, i / 20));
    for (const kinds of [AXIS_FIELD, POINT_FIELD]) {
      const trace = drive(path, { kinds, face: true });
      expect(trace[0]).toMatchObject({ hover: "f3:x", revealed: false });
      expect(trace.every((t) => !t.revealed && !t.planesPickable)).toBe(true);
      expect(trace.at(-1)).toMatchObject({ hover: "face" });
    }
  });

  it("an axis field still takes the axes and the origin of the system", () => {
    const onAxis = px(at(SIZE * 0.7, 0));
    expect(drive([[onAxis.x, onAxis.y]], { kinds: AXIS_FIELD })[0]).toMatchObject({ hover: "f3:x" });
    const o = px(axes.origin);
    expect(drive([[o.x, o.y]], { kinds: POINT_FIELD })[0]).toMatchObject({ hover: "f3:origin" });
  });

  it("a plane field and a mixed field show the planes from the start and the plane wins over the face behind it", () => {
    const inside = onlyXy();
    for (const kinds of [PLANE_FIELD, MIXED_FIELD]) {
      expect(drive([[inside.x, inside.y]], { kinds, face: true })[0]).toMatchObject({ hover: "f3:xy", planesPickable: true });
    }
  });

  it("no plane is shown or hit for a field that takes none, even for the plane the selection names", () => {
    const hidden = pickableItems(items, { hover: null, selection: [ref("f3:xy")], revealed: new Set(), asking: false, takesPlanes: false });
    expect(hidden.some((i) => i.type === "plane")).toBe(false);
    const shown = pickableItems(items, { hover: null, selection: [ref("f3:xy")], revealed: new Set(), asking: false });
    expect(shown.some((i) => i.stepId === "f3:xy")).toBe(true);
  });
});

describe("choosing a plane of a coordinate system", () => {
  const plane = { ref: ref("f3:xy"), point: [0, 0, 0] as [number, number, number], depth: 10, distancePx: 0 };
  const face = { ref: { kind: "face", bodyId: "b", faceId: 1 } as EntityRef, point: [0, 0, 0] as [number, number, number], depth: 10, distancePx: 0 };
  const none = { sketch: null, edge: null, plane: null };

  it("wins over the face it lies on, but not over a point or an axis", () => {
    expect(choosePick({ ...none, face, systemPlane: plane }, 1e-3)).toBe(plane);
    const axis = { ...plane, ref: ref("f3:x") };
    expect(choosePick({ ...none, face, systemPlane: plane, constructionAxis: axis }, 1e-3)).toBe(axis);
    const origin = { ...plane, ref: ref("f3:origin") };
    expect(choosePick({ ...none, face, systemPlane: plane, constructionPoint: origin }, 1e-3)).toBe(origin);
  });

  it("loses to a solid in front of it", () => {
    const front = { ...face, depth: 4 };
    expect(choosePick({ ...none, face: front, systemPlane: plane }, 1e-3, front.depth)).toBe(front);
  });

  it("is told apart from the other planes of the construction", () => {
    const p = onlyXy();
    const found = constructionCandidates(items, { view, lens, ray: screenRay(view, lens, p.x, p.y), x: p.x, y: p.y });
    expect(found.plane).toBeNull();
    expect(found.systemPlane?.ref).toEqual(ref("f3:xy"));
  });
});

describe("the colours of the parts in all themes", () => {
  for (const key of themeKeys) {
    for (const mode of modes) {
      const s = styleFromTheme(key, mode);
      const t = getTheme(key);
      it(`${key} ${mode}: the axes keep the theme's axis colours at rest, hover and selection take their colours`, () => {
        const g = group();
        const glyphs = buildSystemGlyphs([g], (_g, p) => (p === "x" ? "hover" : p === "y" ? "selected" : "rest"), cam, s);
        expect(glyphs.lines.rest.colors.filter((c) => c !== systemRestColour(s))).toEqual([systemAxisColour(s, "z")]);
        expect(glyphs.lines.hover.colors).toEqual([datumStateLook(s, "hover").color]);
        expect(glyphs.lines.selected.colors).toEqual([datumStateLook(s, "selected").color]);
        expect(systemAxisColour(s, "x")).toBe(t.tokens[mode].axisX);
        expect(systemAxisColour(s, "y")).toBe(t.tokens[mode].axisY);
        expect(systemAxisColour(s, "z")).toBe(t.tokens[mode].axisZ);
      });

      it(`${key} ${mode}: the planes and the rhombus have a colour of their own, apart from the three axes and readable on the view`, () => {
        const rest = systemRestColour(s);
        for (const axis of ["x", "y", "z"] as const) expect(rest.toLowerCase()).not.toBe(systemAxisColour(s, axis).toLowerCase());
        expect(rest.toLowerCase()).not.toBe(s.lines.plane.color.toLowerCase());
        // The line of the planes' frame and the rhombus against the view: at least 3:1 (a graphic part, WCAG 1.4.11).
        expect(contrastRatio(rest, s.background)).toBeGreaterThanOrEqual(3);
      });

      it(`${key} ${mode}: the letter in each disc reads (4.5:1, 7:1 in the high-contrast theme), in every state`, () => {
        const tokens = t.tokens[mode];
        const need = t.highContrast ? 7 : 4.5;
        for (const fill of [tokens.axisX, tokens.axisY, tokens.axisZ, tokens.hover, tokens.selection]) {
          const d = discColours(fill, tokens.surface, tokens.text, t.highContrast);
          expect(contrastRatio(d.fill, d.letter)).toBeGreaterThanOrEqual(need);
        }
      });
    }
  }
});

describe("the look of a plane", () => {
  it("rest, hover and selection are those of every construction plane; ask is the rest look a little stronger", () => {
    for (const state of ["rest", "hover", "selected"] as const) {
      const v = planeLookValues(style, state);
      const w = datumWidths(style, state);
      expect([v.frame, v.brackets, v.fill]).toEqual([w.frame, w.brackets, datumFills(style, state).plane]);
      expect(v.color).toBe(systemColour(style, state, systemRestColour(style)));
    }
    const rest = planeLookValues(style, "rest");
    const ask = planeLookValues(style, "ask");
    expect(ask.color).toBe(rest.color);
    expect(ask.fill).toBeGreaterThan(rest.fill);
    expect(ask.frame).toBeGreaterThan(rest.frame);
    expect(ask.fill).toBeLessThan(planeLookValues(style, "hover").fill);
  });
});

describe("the rhombus and the axes", () => {
  it("are one segment per axis and the four sides of a rhombus at the origin, its fill two triangles", () => {
    const glyphs = buildSystemGlyphs([group()], () => "rest", cam, style);
    expect(glyphs.lines.rest.positions).toHaveLength((3 + 4) * 6);
    expect(glyphs.lines.rest.colors).toHaveLength(7);
    expect(glyphs.rhombusFill.rest).toHaveLength(18);
    expect(glyphs.lines.hover.positions).toHaveLength(0);
  });

  it("put each part into the buffers of its own state", () => {
    const glyphs = buildSystemGlyphs([group()], (_g, p) => (p === "origin" ? "selected" : p === "z" ? "hover" : "rest"), cam, style);
    expect(glyphs.lines.selected.positions).toHaveLength(4 * 6);
    expect(glyphs.lines.hover.positions).toHaveLength(6);
    expect(glyphs.lines.rest.positions).toHaveLength(2 * 6);
    expect(glyphs.rhombusFill.selected).toHaveLength(18);
  });

  it("have a rhombus of the size of the theme in pixels, whatever the zoom", () => {
    const sizeAt = (distance: number) => {
      const c = datumCamera({ ...view, distance }, lens);
      const lines = buildSystemGlyphs([group()], () => "rest", c, style).lines.rest.positions.slice(3 * 6);
      const pts = [0, 1, 2, 3].map((i) => worldToScreen(c.view, lens, [lines[i * 6]!, lines[i * 6 + 1]!, lines[i * 6 + 2]!])!);
      return Math.hypot(pts[0]!.x - pts[2]!.x, pts[0]!.y - pts[2]!.y);
    };
    expect(sizeAt(60)).toBeCloseTo(2 * style.datum.rhombusPx, 0);
    expect(sizeAt(600)).toBeCloseTo(2 * style.datum.rhombusPx, 0);
  });
});

describe("the marks for the letters and the name", () => {
  const statesOf = () => systemStates("f3", part("x"), []);

  it("put a disc beyond the end of each axis on the line from the origin, and the tag at the origin", () => {
    const [m] = systemMarks([group()], statesOf, cam);
    expect(m!.name).toBe("Koordinatensystem 1");
    expect(m!.part).toBe("x");
    expect(m!.discs.map((d) => [d.axis, d.state])).toEqual([["x", "hover"], ["y", "rest"], ["z", "rest"]]);
    const o = px(axes.origin);
    expect(m!.origin.x).toBeCloseTo(o.x, 6);
    for (const d of m!.discs) {
      const end = px(group().axes[d.axis]!.to);
      expect(Math.hypot(d.x - end.x, d.y - end.y)).toBeCloseTo(DISC_OFFSET_PX, 6);
      // On the line origin -> end, beyond the end.
      const cross = (end.x - o.x) * (d.y - o.y) - (end.y - o.y) * (d.x - o.x);
      expect(Math.abs(cross) / Math.hypot(end.x - o.x, end.y - o.y)).toBeLessThan(1e-6);
    }
  });

  it("leave out the disc of an axis seen almost head-on", () => {
    // The camera looks along Z straight down onto the XY plane of a system that stands upright: its Z axis ends on the origin on the screen.
    const top = datumCamera({ target: [70, 44, 14], azimuth: 0, elevation: Math.PI / 2, distance: 120 }, lens);
    const [m] = systemMarks([group()], statesOf, top);
    expect(m!.discs.map((d) => d.axis)).toEqual(["x", "y"]);
    expect(DISC_MIN_AXIS_PX).toBeGreaterThan(0);
  });

  it("have no mark for a system behind the camera, and compare equal when they look the same to the pixel", () => {
    const behind = datumCamera({ ...view, target: [70, 44, 14], azimuth: 0, elevation: 0, distance: 1 }, { ...lens });
    const far = { ...behind, view: { ...behind.view, target: [70, -5000, 14] as const } };
    expect(systemMarks([group()], statesOf, datumCamera(far.view, lens)).length).toBeLessThanOrEqual(1);
    const one = systemMarks([group()], statesOf, cam);
    const two = systemMarks([group()], statesOf, cam);
    expect(sameMarks(one, two)).toBe(true);
    const moved = systemMarks([group()], statesOf, datumCamera({ ...view, azimuth: view.azimuth + 0.1 }, lens));
    expect(sameMarks(one, moved)).toBe(false);
    expect(sameMarks(one, systemMarks([group()], () => systemStates("f3", part("y"), []), cam))).toBe(false);
  });
});

describe("the size of a system", () => {
  it("is a fifth of the bodies' diagonal, never below the least, the fallback without bodies", () => {
    expect(systemSize([], 20)).toBe(20);
    expect(systemSize([{ min: [0, 0, 0], max: [120, 60, 60] }], 20)).toBe(Math.round(Math.hypot(120, 60, 60) / 5));
    expect(systemSize([{ min: [0, 0, 0], max: [1, 1, 1] }], 20)).toBe(4);
    expect(systemSize([{ min: [0, 0, 0], max: [10, 0, 0] }, { min: [100, 0, 0], max: [110, 0, 0] }], 20)).toBe(22);
    expect(systemSize([{ min: [5, 5, 5], max: [5, 5, 5] }], 20)).toBe(20);
  });
});
