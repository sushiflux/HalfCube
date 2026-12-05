// The multi-view model (view-layout.ts): the five layouts and what their cells show, the coupling of top, front and right (held
// direction, shared target and millimetres per pixel, so a point lies on one line across the views), the joint fit, which running
// view sits in which cell after a change, the active view and the view a sketch opens in, the address-bar form, regions moved
// between a view and the whole area, and the contrast of the headers, the frames, the accent line and the menus of the views in every theme.
import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, standardViewOf, viewNameOfAxis, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { Bounds, Vec3 } from "../../../app/src/viewport/math.ts";
import type { PolygonRegion, RectRegion } from "../../../app/src/viewport/region-select.ts";
import {
  SINGLE_LAYOUT,
  activeAfterInput,
  assignInstances,
  contentDirection,
  coupledView,
  defaultContents,
  distanceForScale,
  fitCoupled,
  formatLayout,
  isLocked,
  layoutCells,
  layoutGrid,
  layoutKinds,
  layoutsEqual,
  lockedSlots,
  mmPerPixel,
  paneCount,
  paneTitle,
  parseLayout,
  shiftRegion,
  normalAxisOf,
  sketchSlotFor,
  soloLayout,
  viewContents,
  viewForContent,
  withContent,
  withCoupling,
  withKind,
  type ViewContent,
  type ViewLayout,
} from "../../../app/src/viewport/view-layout.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { themes } from "../../../app/src/theme/themes.ts";

const four: ViewLayout = withKind(SINGLE_LAYOUT, "four");
const lensOf = (width: number, height: number): Lens => ({ fovY: DEFAULT_FOV_Y, width, height });

describe("layouts", () => {
  it("has five layouts with one to four views, each with a grid area and a preview cell per view", () => {
    expect(layoutKinds).toEqual(["one", "twoH", "twoV", "three", "four"]);
    expect(layoutKinds.map(paneCount)).toEqual([1, 2, 2, 3, 4]);
    for (const kind of layoutKinds) {
      expect(layoutGrid(kind).areas).toHaveLength(paneCount(kind));
      expect(layoutCells(kind)).toHaveLength(paneCount(kind));
      // The preview cells stay inside the 24 px box.
      for (const [x, y, w, h] of layoutCells(kind)) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(24);
        expect(y + h).toBeLessThanOrEqual(24);
      }
    }
  });

  it("the 2 x 2 grid is the usual technical arrangement: top above front, right beside front, the perspective top right", () => {
    expect(defaultContents.four).toEqual(["top", "perspective", "front", "right"]);
    expect(layoutGrid("four").areas).toEqual(["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"]);
    // Three: the large view spans both rows on the left.
    expect(layoutGrid("three").areas[0]).toBe("1 / 1 / 3 / 2");
    expect(defaultContents.one).toEqual(["perspective"]);
  });

  it("choosing a layout gives its default contents and keeps the coupling; a content change touches one view only", () => {
    const off = withCoupling(four, false);
    expect(withKind(off, "twoH")).toEqual({ kind: "twoH", contents: ["perspective", "front"], coupled: false });
    const changed = withContent(four, 1, "back");
    expect(changed.contents).toEqual(["top", "back", "front", "right"]);
    expect(withContent(four, 9, "back")).toBe(four);
    expect(withContent(four, 0, "top")).toBe(four);
    expect(withCoupling(four, true)).toBe(four);
  });

  it("only top, front and right are held, only while coupling is on and more than one view is shown", () => {
    expect(lockedSlots(four)).toEqual([0, 2, 3]);
    expect(lockedSlots(withCoupling(four, false))).toEqual([]);
    expect(lockedSlots(withContent(four, 0, "bottom"))).toEqual([2, 3]);
    // One view alone is never held, whatever it shows.
    expect(isLocked({ kind: "one", contents: ["top"], coupled: true }, 0)).toBe(false);
    expect(isLocked(four, 1)).toBe(false);
  });
});

describe("directions and names", () => {
  it("each standard content looks from its axis end, upright, orthographic", () => {
    const base: ViewState = { target: [1, 2, 3], azimuth: 0.3, elevation: 0.4, distance: 150, roll: 0.2 };
    const persp = viewForContent(base, "perspective");
    // Perspective is the default projection, which a view state may leave out; the direction is the start direction.
    expect(persp.projection ?? "perspective").toBe("perspective");
    expect(persp.target).toEqual([1, 2, 3]);
    for (const content of viewContents.filter((c) => c !== "perspective")) {
      const v = viewForContent(base, content);
      expect(v.target).toEqual([1, 2, 3]);
      expect(v.distance).toBe(150);
      expect(v.roll ?? 0).toBe(0);
      expect(v.projection).toBe("orthographic");
      const axis = standardViewOf(v);
      expect(axis).not.toBeNull();
      expect(viewNameOfAxis[axis!]).toBe(content);
    }
  });

  it("the screen axes of the coupled views: top X right Y up, front X right Z up, right Y right Z up", () => {
    const at = (content: ViewContent) => cameraBasis({ target: [0, 0, 0], ...contentDirection(content), distance: 100 });
    const near = (a: Vec3, b: Vec3) => a.forEach((x, i) => expect(x).toBeCloseTo(b[i]!, 9));
    near(at("top").right, [1, 0, 0]);
    near(at("top").up, [0, 1, 0]);
    near(at("front").right, [1, 0, 0]);
    near(at("front").up, [0, 0, 1]);
    near(at("right").right, [0, 1, 0]);
    near(at("right").up, [0, 0, 1]);
  });

  it("the name tag follows the camera: a standard view by name, a turned one as perspective or orthographic", () => {
    expect(paneTitle(viewForContent({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 10 }, "front"))).toBe("front");
    expect(paneTitle({ target: [0, 0, 0], azimuth: 0.7, elevation: 0.3, distance: 10, projection: "perspective" })).toBe("perspective");
    expect(paneTitle({ target: [0, 0, 0], azimuth: 0.7, elevation: 0.3, distance: 10, projection: "orthographic" })).toBe("orthographic");
  });
});

describe("coupling: pan and zoom shared, direction held", () => {
  it("millimetres per pixel and the zoom value convert both ways", () => {
    const v: ViewState = { target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 240, projection: "orthographic" };
    const mm = mmPerPixel(v, 600);
    expect(distanceForScale(mm, 600)).toBeCloseTo(240, 9);
    // The same scale in a view half as high needs half the zoom value.
    expect(distanceForScale(mm, 300)).toBeCloseTo(120, 9);
  });

  it("a point keeps its column in top and front and its row in front and right, at the same scale, also for views of different sizes", () => {
    const front = viewForContent({ target: [12, -4, 7], azimuth: 0, elevation: 0, distance: 180 }, "front");
    const frontLens = lensOf(640, 420);
    const topLens = lensOf(640, 380);
    const rightLens = lensOf(500, 420);
    const top = coupledView(front, frontLens.height, "top", topLens.height);
    const right = coupledView(front, frontLens.height, "right", rightLens.height);
    expect(top.target).toEqual(front.target);
    expect(right.target).toEqual(front.target);
    expect(mmPerPixel(top, topLens.height)).toBeCloseTo(mmPerPixel(front, frontLens.height), 9);
    expect(mmPerPixel(right, rightLens.height)).toBeCloseTo(mmPerPixel(front, frontLens.height), 9);
    for (const p of [[30, 10, 5], [-20, 40, -15], [0, 0, 60]] as Vec3[]) {
      const f = worldToScreen(front, frontLens, p)!;
      const t = worldToScreen(top, topLens, p)!;
      const r = worldToScreen(right, rightLens, p)!;
      // Columns relative to each view's centre are equal in top and front (X), rows relative to the centre in front and right (Z).
      expect(t.x - topLens.width / 2).toBeCloseTo(f.x - frontLens.width / 2, 6);
      expect(r.y - rightLens.height / 2).toBeCloseTo(f.y - frontLens.height / 2, 6);
    }
  });

  it("coupling never turns a view: the target view keeps its own direction, whatever the source looks along", () => {
    const top = viewForContent({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 100 }, "top");
    const right = coupledView(top, 400, "right", 400);
    expect(viewNameOfAxis[standardViewOf(right)!]).toBe("right");
  });

  it("the joint fit centres the box and picks the scale the tightest view needs", () => {
    const box: Bounds = { min: [0, 0, 0], max: [200, 50, 20] };
    const panes = [
      { content: "top" as const, widthPx: 400, heightPx: 300 },
      { content: "front" as const, widthPx: 400, heightPx: 300 },
      { content: "right" as const, widthPx: 400, heightPx: 300 },
    ];
    const fit = fitCoupled(box, panes, 1);
    expect(fit.target).toEqual([100, 25, 10]);
    // The 200 mm along X across 400 px is the tightest: 0.5 mm per pixel.
    expect(fit.mmPerPx).toBeCloseTo(0.5, 9);
    // Every view then shows the whole box.
    for (const pane of panes) {
      const view = viewForContent({ target: fit.target, azimuth: 0, elevation: 0, distance: distanceForScale(fit.mmPerPx, pane.heightPx) }, pane.content);
      const lens = lensOf(pane.widthPx, pane.heightPx);
      for (const corner of [[0, 0, 0], [200, 50, 20], [200, 0, 20], [0, 50, 0]] as Vec3[]) {
        const s = worldToScreen(view, lens, corner)!;
        expect(s.x).toBeGreaterThanOrEqual(-1e-6);
        expect(s.x).toBeLessThanOrEqual(pane.widthPx + 1e-6);
        expect(s.y).toBeGreaterThanOrEqual(-1e-6);
        expect(s.y).toBeLessThanOrEqual(pane.heightPx + 1e-6);
      }
    }
  });

  it("an empty scene fits 200 mm round the origin", () => {
    const fit = fitCoupled({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }, [{ content: "top", widthPx: 200, heightPx: 200 }], 1);
    expect(fit.target).toEqual([0, 0, 0]);
    expect(fit.mmPerPx).toBeCloseTo(1, 9);
  });
});

describe("which running view sits in which cell", () => {
  it("the first view starts in the perspective cell, or in the first cell without one", () => {
    expect(assignInstances([], null, four, 1)).toEqual({ ids: [1, 0, 2, 3], nextId: 4 });
    expect(assignInstances([], null, SINGLE_LAYOUT, 1)).toEqual({ ids: [0], nextId: 1 });
    expect(assignInstances([], null, { kind: "twoH", contents: ["top", "front"], coupled: true }, 1).ids).toEqual([0, 1]);
  });

  it("the first view follows what it showed, the others are reused, new ones get new ids and an id is never handed out twice", () => {
    const a = assignInstances([0], SINGLE_LAYOUT, four, 1);
    expect(a.ids).toEqual([1, 0, 2, 3]);
    // Back to one view: only the first view stays.
    const b = assignInstances(a.ids, four, SINGLE_LAYOUT, a.nextId);
    expect(b).toEqual({ ids: [0], nextId: 4 });
    // Four again: new ids, never 1, 2, 3 (they may still be finishing their start).
    expect(assignInstances(b.ids, SINGLE_LAYOUT, four, b.nextId).ids).toEqual([4, 0, 5, 6]);
    // Two side by side from four: the perspective (first view) stays perspective, a further view is reused.
    expect(assignInstances(a.ids, four, withKind(four, "twoH"), a.nextId)).toEqual({ ids: [0, 1], nextId: 4 });
  });

  it("when the first view showed a standard view that the new layout also has, it moves there", () => {
    const layout: ViewLayout = { kind: "twoH", contents: ["front", "perspective"], coupled: true };
    expect(assignInstances([0, 1], layout, withKind(layout, "four"), 2).ids).toEqual([1, 2, 0, 3]);
  });
});

describe("one view shown alone", () => {
  it("is a layout of one view with the content of that cell; the coupling is carried over", () => {
    expect(soloLayout(four, 2)).toEqual({ kind: "one", contents: ["front"], coupled: true });
    expect(soloLayout({ ...four, coupled: false }, 0)).toEqual({ kind: "one", contents: ["top"], coupled: false });
    expect(soloLayout(four, 1).contents).toEqual(["perspective"]);
    // A cell that does not exist shows the perspective view (never a crash).
    expect(soloLayout(four, 9).contents).toEqual(["perspective"]);
  });

  it("a view shown alone holds no direction: it is alone, there is nothing to be coupled with", () => {
    for (let slot = 0; slot < 4; slot++) expect(isLocked(soloLayout(four, slot), 0)).toBe(false);
  });

  it("the first view goes to the cell that is asked for, wherever it was, when the others come back", () => {
    // Alone: the first view is the only one. Back in four, it sits in the cell the alone view came from (front, slot 2).
    expect(assignInstances([0], soloLayout(four, 2), four, 7, 2)).toEqual({ ids: [7, 8, 0, 9], nextId: 10 });
    // Without a preference it would go to the cell that shows what it showed before, here the same one for "front".
    expect(assignInstances([0], soloLayout(four, 2), four, 7).ids[2]).toBe(0);
    // An out-of-range preference is ignored.
    expect(assignInstances([0], soloLayout(four, 2), four, 7, 9).ids[2]).toBe(0);
    expect(assignInstances([0], soloLayout(four, 2), four, 7, -1).ids[2]).toBe(0);
  });

  it("going alone keeps the first view and sends the others away", () => {
    expect(assignInstances([5, 0, 6, 7], four, soloLayout(four, 2), 8, 0)).toEqual({ ids: [0], nextId: 8 });
  });
});

describe("the active view and the open sketch", () => {
  it("a click or a navigation makes that view active, unless a sketch holds the active view", () => {
    expect(activeAfterInput(2, null)).toBe(2);
    expect(activeAfterInput(2, 1)).toBe(1);
  });

  it("a sketch opens in the active view; a coupled active view only when it already looks along the plane's normal", () => {
    // Perspective (slot 1) active: the sketch opens there.
    expect(sketchSlotFor(four, 1, "xz")).toEqual({ slot: 1, unlock: false });
    // Front (slot 2) active, sketch on XZ (normal -Y): front looks along it, it stays.
    expect(sketchSlotFor(four, 2, "xz")).toEqual({ slot: 2, unlock: false });
    // Front active, sketch on XY: front would have to turn, the sketch goes to the free perspective view.
    expect(sketchSlotFor(four, 2, "xy")).toEqual({ slot: 1, unlock: false });
    // Without coupling every view may turn: the active one.
    expect(sketchSlotFor(withCoupling(four, false), 2, "xy")).toEqual({ slot: 2, unlock: false });
    // Every view coupled: the active one, released for the time of the sketch.
    const allCoupled: ViewLayout = { kind: "three", contents: ["top", "front", "right"], coupled: true };
    expect(sketchSlotFor(allCoupled, 1, "yz")).toEqual({ slot: 1, unlock: true });
    expect(sketchSlotFor(allCoupled, 2, "yz")).toEqual({ slot: 2, unlock: false });
  });

  it("a sketch on a body face goes by the normal of its frame: an axis normal like an origin plane, any other into the free view", () => {
    // The top face of a box (normal +Z) in the top view; its underside (-Z) too: the top view looks along the axis.
    expect(sketchSlotFor(four, 0, [0, 0, 1])).toEqual({ slot: 0, unlock: false });
    expect(sketchSlotFor(four, 0, [0, 0, -1])).toEqual({ slot: 0, unlock: false });
    // The right side (+X) from the front view: the free perspective view.
    expect(sketchSlotFor(four, 2, [1, 0, 0])).toEqual({ slot: 1, unlock: false });
    // A sloped face: no coupled view looks along it.
    const sloped: [number, number, number] = [0, -Math.SQRT1_2, Math.SQRT1_2];
    expect(sketchSlotFor(four, 0, sloped)).toEqual({ slot: 1, unlock: false });
    expect(sketchSlotFor(four, 1, sloped)).toEqual({ slot: 1, unlock: false });
    const allCoupled: ViewLayout = { kind: "three", contents: ["top", "front", "right"], coupled: true };
    expect(sketchSlotFor(allCoupled, 0, sloped)).toEqual({ slot: 0, unlock: true });
  });

  it("finds the axis a normal lies along, of any length and sign", () => {
    expect(normalAxisOf([0, 0, 5])).toBe("z");
    expect(normalAxisOf([-2, 0, 0])).toBe("x");
    expect(normalAxisOf([0, -1, 0])).toBe("y");
    expect(normalAxisOf([0, 1, 1])).toBeNull();
    expect(normalAxisOf([0, 0, 0])).toBeNull();
  });
});

describe("address bar", () => {
  it("writes and reads a layout", () => {
    expect(formatLayout(four)).toBe("four.top-perspective-front-right.k1");
    expect(parseLayout("four.top-perspective-front-right.k1")).toEqual(four);
    const custom: ViewLayout = { kind: "three", contents: ["back", "left", "bottom"], coupled: false };
    expect(parseLayout(formatLayout(custom))).toEqual(custom);
    expect(layoutsEqual(parseLayout(formatLayout(custom))!, custom)).toBe(true);
  });

  it("rejects anything that is not a whole valid layout", () => {
    for (const bad of [null, undefined, "", "four", "four.top-front.k1", "five.top.k1", "one.perspective.k2", "twoH.perspective-side.k0", "one.perspective.k1.x", "ONE.perspective.k1"]) {
      expect(parseLayout(bad)).toBeNull();
    }
  });
});

describe("regions between a view and the whole area", () => {
  it("moves a frame and a loop and back again", () => {
    const rect = { kind: "rect", minX: 10, minY: 20, maxX: 30, maxY: 50, mode: "inside" } as RectRegion;
    const moved = shiftRegion(rect, 100, 7) as RectRegion;
    expect([moved.minX, moved.minY, moved.maxX, moved.maxY]).toEqual([110, 27, 130, 57]);
    expect(shiftRegion(moved, -100, -7)).toEqual(rect);
    const loop = {
      kind: "polygon",
      points: [[0, 0], [10, 0], [0, 10]],
      bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      xs: new Float64Array([0, 10, 0]),
      ys: new Float64Array([0, 0, 10]),
      mode: "touching",
    } as unknown as PolygonRegion;
    const p = shiftRegion(loop, 5, -3) as PolygonRegion;
    expect(Array.from(p.xs)).toEqual([5, 15, 5]);
    expect(Array.from(p.ys)).toEqual([-3, -3, 7]);
    expect(p.bounds).toEqual({ minX: 5, minY: -3, maxX: 15, maxY: 7 });
    expect(p.points[1]).toEqual([15, -3]);
    expect(shiftRegion(loop, 0, 0)).toBe(loop);
  });
});

describe.each(themes.flatMap((theme) => (["light", "dark"] as const).map((mode) => [theme.key, mode] as const)))("contrast of the multi-view in %s, %s", (key, mode) => {
  const c = themes.find((t) => t.key === key)!.tokens[mode] as Record<string, string>;
  const pairs: [string, string, string, number][] = [
    ["the line between two views (muted on the view background)", "muted", "viewport", 3],
    ["the line between two views (muted on the second view background)", "muted", "viewport2", 3],
    ["the frame of the name tags, the menus and the tag of a view shown alone (muted against the view)", "muted", "viewport", 3],
    ["the frame of the menus (muted on surface)", "muted", "surface", 3],
    ["the accent line of the active view (primary on the view background)", "primary", "viewport", 3],
    ["the accent line of the active view (primary on the second view background)", "primary", "viewport2", 3],
    ["the chosen layout's frame and line (primary on primary-soft)", "primary", "primarySoft", 3],
    ["the chosen layout's frame against the card (primary on surface)", "primary", "surface", 3],
    ["the active view's cell in the layout button (fn on surface)", "fn", "surface", 3],
    ["the active view's cell under the pointer (fn on surface-2)", "fn", "surface2", 3],
    ["name tags, layout names, contents (text on surface)", "text", "surface", 4.5],
    ["the name in the active header and the entries of the menus under the pointer (text on surface-2)", "text", "surface2", 4.5],
    ["the projection and \"gekoppelt\" in the active header (muted on primary-soft)", "muted", "primarySoft", 4.5],
    ["the hints under the entries of a menu under the pointer (muted on surface-2)", "muted", "surface2", 4.5],
    ["the icon buttons of a header and the Home button (muted on the view background)", "muted", "viewport", 3],
    ["the icon button of the active header (muted on primary-soft)", "muted", "primarySoft", 3],
    ["the frame of the tag of a view shown alone and of the menus of the views (muted on the view background)", "muted", "viewport", 3],
    ["the frame of the menus of the views (muted on the second view background)", "muted", "viewport2", 3],
    ["the check mark and the left line of the chosen entry (primary on surface-2)", "primary", "surface2", 3],
    ["the chosen layout name (text on primary-soft)", "text", "primarySoft", 4.5],
    ["\"gekoppelt\", projections, headings (muted on surface)", "muted", "surface", 4.5],
    ["the number of the active view (on-primary on primary)", "onPrimary", "primary", 4.5],
  ];
  it.each(pairs)("%s", (_what, fg, bg, min) => {
    expect(contrastRatio(c[fg]!, c[bg]!)).toBeGreaterThanOrEqual(min);
  });
});
