// The marks at points (viewport/analysis-marker.ts and its layout): what each look is, that a mark keeps its size in pixels at every zoom and in both projections,
// where the card of text stands and when it changes sides, that nothing behind the camera is drawn, the part's bookkeeping of what it holds (without a
// canvas, as in Node), and that the colours keep their contrast in every theme and mode.
import { describe, expect, it } from "vitest";
import { cameraBasis, DEFAULT_FOV_Y, withProjection, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { layoutMarker, markCanvasPx, markSpec, pointOnScreen, CARD_EDGE_PX, CARD_GAP_PX, type LayoutCamera } from "../../../app/src/viewport/analysis-marker-layout.ts";
import { createMarkersPart } from "../../../app/src/viewport/analysis-marker.ts";
import type { AnalysisFrame } from "../../../app/src/viewport/analysis-part.ts";
import { analysisStyle } from "../../../app/src/viewport/analysis-style.ts";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { themes, type Mode } from "../../../app/src/theme/themes.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";
import type { AnalysisMarker } from "../../../app/src/viewport/types.ts";
import { testHost } from "./analysis-host.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 600 };
const front = (distance: number, projection: "perspective" | "orthographic" = "perspective"): ViewState => withProjection({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance }, projection);

function cameraOf(view: ViewState): LayoutCamera {
  const b = cameraBasis(view);
  return { eye: b.eye, right: b.right, up: b.up, forward: b.forward, view, lens };
}

const marker = (over: Partial<AnalysisMarker> = {}): AnalysisMarker => ({ key: "m", look: "centerOfMass", point: [0, 0, 0], text: [], ...over });

describe("the looks", () => {
  it("are four sizes in a fixed order: the whole is larger than a lone centre, that larger than one of several, a touching ring is the smallest", () => {
    const small = markSpec(marker());
    const lone = markSpec(marker({ prominent: true }));
    const whole = markSpec(marker({ look: "centerOfMassTotal" }));
    const touching = markSpec(marker({ look: "touching" }));
    expect([touching.diameterPx, small.diameterPx, lone.diameterPx, whole.diameterPx]).toEqual([10, 16, 24, 28]);
    expect(whole.dottedRingPx).toBeGreaterThan(whole.diameterPx);
    expect([small.dottedRingPx, lone.dottedRingPx, touching.dottedRingPx]).toEqual([0, 0, 0]);
    // The ones that stand out are drawn later, so they lie over the small ones.
    expect(small.order).toBeLessThan(lone.order);
    expect(lone.order).toBe(whole.order);
  });

  it("a centre is a quartered circle and a place where bodies touch is a plain ring, so the two cannot be confused", () => {
    expect(markSpec(marker()).shape).toBe("quartered");
    expect(markSpec(marker({ look: "centerOfMassTotal" })).shape).toBe("quartered");
    expect(markSpec(marker({ look: "touching" })).shape).toBe("ring");
    expect(markSpec(marker({ look: "touching", prominent: true })).order).toBe(markSpec(marker({ prominent: true })).order);
  });

  it("have a canvas that holds the mark and its halo, and the dotted ring when there is one", () => {
    for (const m of [marker(), marker({ prominent: true }), marker({ look: "centerOfMassTotal" }), marker({ look: "touching" })]) {
      const spec = markSpec(m);
      expect(markCanvasPx(spec)).toBeGreaterThanOrEqual(spec.diameterPx + 6);
      expect(markCanvasPx(spec)).toBeGreaterThanOrEqual(spec.dottedRingPx + 4);
    }
  });
});

describe("where a point is on the screen", () => {
  it("the target is in the middle of the view, a point to the right of it to the right, a point above it above", () => {
    const camera = cameraOf(front(100));
    const middle = pointOnScreen(camera, [0, 0, 0])!;
    expect([middle.x, middle.y]).toEqual([500, 300]);
    expect(middle.depth).toBeCloseTo(100, 9);
    const right = pointOnScreen(camera, [10, 0, 0])!;
    const above = pointOnScreen(camera, [0, 0, 10])!;
    expect(right.x).toBeGreaterThan(500);
    expect(right.y).toBeCloseTo(300, 9);
    expect(above.y).toBeLessThan(300);
    expect(above.x).toBeCloseTo(500, 9);
    // 10 mm at 100 mm is the same number of pixels to the right as above.
    expect(right.x - 500).toBeCloseTo(300 - above.y, 9);
  });

  it("a point behind the camera and one on its plane are nowhere", () => {
    const camera = cameraOf(front(100));
    expect(pointOnScreen(camera, [0, -500, 0])).toBeNull();
    expect(pointOnScreen(camera, [0, -100, 0])).toBeNull();
  });
});

describe("the size of a mark", () => {
  const canvas = markCanvasPx(markSpec(marker()));

  it("is the same number of pixels at every zoom in perspective: twice as far is twice as large in mm", () => {
    const near = layoutMarker(cameraOf(front(100)), marker(), null)!;
    const far = layoutMarker(cameraOf(front(200)), marker(), null)!;
    expect(far.mark.width / near.mark.width).toBeCloseTo(2, 9);
    expect(near.mark.width / near.screen.wpp).toBeCloseTo(canvas, 9);
    expect(far.mark.width / far.screen.wpp).toBeCloseTo(canvas, 9);
    expect(near.mark.width).toBe(near.mark.height);
  });

  it("is the same in mm at every depth in orthographic, and follows the zoom only", () => {
    const view = front(100, "orthographic");
    const camera = cameraOf(view);
    const here = layoutMarker(camera, marker({ point: [0, 0, 0] }), null)!;
    const behind = layoutMarker(camera, marker({ point: [0, 300, 0] }), null)!;
    expect(behind.mark.width).toBeCloseTo(here.mark.width, 9);
    const zoomed = layoutMarker(cameraOf(front(50, "orthographic")), marker(), null)!;
    expect(zoomed.mark.width / here.mark.width).toBeCloseTo(0.5, 9);
  });

  it("stands on the point", () => {
    const layout = layoutMarker(cameraOf(front(100)), marker({ point: [3, 4, 5] }), null)!;
    expect(layout.mark.centre).toEqual([3, 4, 5]);
  });

  it("a point behind the camera has no layout", () => {
    expect(layoutMarker(cameraOf(front(100)), marker({ point: [0, -400, 0] }), { width: 100, height: 40 })).toBeNull();
  });
});

describe("the card", () => {
  const card = { width: 200, height: 60 };
  const text = ["Titel", "X 1 · Y 2 · Z 3 mm", "Volumen 4 mm³"];

  /** Where the centre of the card is on the screen, from its world position. */
  function cardOnScreen(camera: LayoutCamera, point: [number, number, number], cardPx = card) {
    const layout = layoutMarker(camera, marker({ point, text }), cardPx)!;
    const centre = pointOnScreen(camera, layout.card!.centre)!;
    return { layout, centre, origin: layout.screen };
  }

  it("has no card without text or without a size", () => {
    const camera = cameraOf(front(100));
    expect(layoutMarker(camera, marker({ text: [] }), card)!.card).toBeUndefined();
    expect(layoutMarker(camera, marker({ text }), null)!.card).toBeUndefined();
  });

  it("stands up and to the right of the mark, clear of it by the gap, with the size it has in pixels", () => {
    const camera = cameraOf(front(100));
    const { layout, centre, origin } = cardOnScreen(camera, [0, 0, 0]);
    const reach = markSpec(marker({ text })).diameterPx / 2 + CARD_GAP_PX;
    expect(layout.cardSide).toEqual({ right: true, above: true });
    expect(centre.x - origin.x).toBeCloseTo(reach + card.width / 2, 6);
    expect(origin.y - centre.y).toBeCloseTo(reach + card.height / 2, 6);
    expect(layout.card!.width / origin.wpp).toBeCloseTo(card.width, 9);
    expect(layout.card!.height / origin.wpp).toBeCloseTo(card.height, 9);
  });

  it("stands further out beside the larger mark of a whole, with its dotted ring", () => {
    const camera = cameraOf(front(100));
    const small = layoutMarker(camera, marker({ look: "centerOfMass", prominent: true, text }), card)!;
    const whole = layoutMarker(camera, marker({ look: "centerOfMassTotal", text }), card)!;
    const edge = (l: typeof small) => pointOnScreen(camera, l.card!.centre)!.x - l.screen.x - card.width / 2;
    expect(edge(small)).toBeCloseTo(12 + CARD_GAP_PX, 6);
    expect(edge(whole)).toBeCloseTo(21 + CARD_GAP_PX, 6);
  });

  it("turns to the left of the mark near the right edge, and below it near the top, and stays where it is when neither fits", () => {
    const camera = cameraOf(front(100));
    // Screen x of a point on the x axis: find the world x that lies 40 px from the right edge and 30 px from the top.
    const wpp = pointOnScreen(camera, [0, 0, 0])!.wpp;
    const nearRight = cardOnScreen(camera, [(1000 / 2 - 40) * wpp, 0, 0]);
    expect(nearRight.layout.cardSide).toEqual({ right: false, above: true });
    expect(nearRight.centre.x).toBeLessThan(nearRight.origin.x);
    expect(nearRight.centre.x + card.width / 2).toBeLessThanOrEqual(1000);
    const nearTop = cardOnScreen(camera, [0, 0, (600 / 2 - 30) * wpp]);
    expect(nearTop.layout.cardSide).toEqual({ right: true, above: false });
    expect(nearTop.centre.y).toBeGreaterThan(nearTop.origin.y);
    expect(nearTop.centre.y + card.height / 2).toBeLessThanOrEqual(600 - CARD_EDGE_PX);
    // A card wider than the view fits on neither side: it stays on the right.
    const huge = cardOnScreen(camera, [0, 0, 0], { width: 1400, height: 60 });
    expect(huge.layout.cardSide!.right).toBe(true);
  });

  it("keeps its size in pixels when the view zooms", () => {
    for (const distance of [20, 100, 900]) {
      const camera = cameraOf(front(distance));
      const layout = layoutMarker(camera, marker({ text }), card)!;
      expect(layout.card!.width / layout.screen.wpp).toBeCloseTo(card.width, 9);
    }
  });

  it("follows the camera: seen from the right the card still stands to the right of the mark on the screen", () => {
    const view: ViewState = { target: [0, 0, 0], azimuth: Math.PI / 2, elevation: 0.4, distance: 100 };
    const camera = cameraOf(view);
    const { centre, origin, layout } = cardOnScreen(camera, [0, 7, 3]);
    expect(layout.cardSide).toEqual({ right: true, above: true });
    expect(centre.x).toBeGreaterThan(origin.x);
    expect(centre.y).toBeLessThan(origin.y);
  });
});

/** The part without a canvas (Node): it keeps its quads, its sizes and its counts; the textures are left out. */
describe("the part", () => {
  const { host } = testHost({ style: styleFromTheme("praezision", "light") });
  const frameOf = (view: ViewState): AnalysisFrame => ({ ...cameraOf(view) });

  it("holds what it is given, counts it, and lets everything go on an empty list", () => {
    const part = createMarkersPart(host);
    expect(part.info()).toEqual({});
    part.set([marker({ key: "a" }), marker({ key: "b", point: [10, 0, 0] }), marker({ key: "t", look: "centerOfMassTotal", point: [5, 0, 0], text: ["Titel", "Zeile"] })]);
    expect(part.group.children).toHaveLength(4);
    expect(part.info()).toMatchObject({ marks: 3, cards: 1 });
    part.set([]);
    expect(part.group.children).toHaveLength(0);
    expect(part.info()).toEqual({});
    part.dispose();
  });

  it("places each quad on its point, faces the camera and keeps the pixel size at every zoom", () => {
    const part = createMarkersPart(host);
    part.set([marker({ key: "a", point: [3, 0, 4] })]);
    part.updateFrame(frameOf(front(100)));
    const mesh = part.group.children[0] as unknown as { position: { x: number; y: number; z: number }; scale: { x: number; y: number }; visible: boolean };
    expect([mesh.position.x, mesh.position.y, mesh.position.z]).toEqual([3, 0, 4]);
    const canvas = markCanvasPx(markSpec(marker()));
    const wpp100 = pointOnScreen(cameraOf(front(100)), [3, 0, 4])!.wpp;
    expect(mesh.scale.x).toBeCloseTo(canvas * wpp100, 9);
    part.updateFrame(frameOf(front(300)));
    expect(mesh.scale.x).toBeCloseTo(canvas * pointOnScreen(cameraOf(front(300)), [3, 0, 4])!.wpp, 9);
    expect(mesh.visible).toBe(true);
    part.dispose();
  });

  it("hides a touching mark whose place a section hides with a body it lies on; a centre of mass is no place on a body and stays", () => {
    const { host: h, state } = testHost({ style: styleFromTheme("praezision", "light") });
    const part = createMarkersPart(h);
    part.set([marker({ key: "t", look: "touching", point: [5, 0, 0], bodies: ["a", "b"], text: ["a / b"] }), marker({ key: "c", point: [5, 0, 0] })]);
    const shown = () => {
      part.updateFrame(frameOf(front(100)));
      return part.info().shown;
    };
    expect(shown()).toBe(2);
    expect(part.cards!()).toHaveLength(1);
    Object.assign(state, { plane: { point: [0, 0, 0], normal: [1, 0, 0] }, cut: ["c"] });
    expect(shown()).toBe(2);
    state.cut = ["b"];
    expect(shown()).toBe(1);
    expect(part.cards!()).toEqual([]);
    state.plane = { point: [0, 0, 0], normal: [-1, 0, 0] };
    expect(shown()).toBe(2);
    part.dispose();
  });

  it("says where its cards lie on the screen", () => {
    const part = createMarkersPart(host);
    part.set([marker({ key: "c", point: [0, 0, 0], text: ["Titel", "Zeile"] })]);
    part.updateFrame(frameOf(front(100)));
    const [box] = part.cards!();
    const layout = layoutMarker(cameraOf(front(100)), marker({ text: ["Titel", "Zeile"] }), { width: box!.right - box!.left, height: box!.bottom - box!.top })!;
    const centre = pointOnScreen(cameraOf(front(100)), layout.card!.centre)!;
    expect((box!.left + box!.right) / 2).toBeCloseTo(centre.x, 6);
    expect((box!.top + box!.bottom) / 2).toBeCloseTo(centre.y, 6);
    part.set([]);
    part.updateFrame(frameOf(front(100)));
    expect(part.cards!()).toEqual([]);
    part.dispose();
  });

  it("hides a mark that goes behind the camera and shows it again", () => {
    const part = createMarkersPart(host);
    part.set([marker({ key: "a", point: [0, -500, 0], text: ["Titel"] })]);
    part.updateFrame(frameOf(front(100)));
    const [mark, cardMesh] = part.group.children as unknown as { visible: boolean }[];
    expect([mark!.visible, cardMesh!.visible]).toEqual([false, false]);
    part.updateFrame(frameOf(front(1000)));
    expect([mark!.visible, cardMesh!.visible]).toEqual([true, true]);
    part.dispose();
  });

  it("turns the quads to face the camera: their normal is the way back to the eye", () => {
    const part = createMarkersPart(host);
    part.set([marker({ key: "a" })]);
    const view: ViewState = { target: [0, 0, 0], azimuth: 0.8, elevation: 0.5, distance: 100 };
    part.updateFrame(frameOf(view));
    const mesh = part.group.children[0] as unknown as { quaternion: { x: number; y: number; z: number; w: number } };
    const q = mesh.quaternion;
    // Rotate the local +Z axis by the quaternion: v' = v + 2w(u x v) + 2u x (u x v) with v = (0, 0, 1).
    const u = [q.x, q.y, q.z] as const;
    const v = [0, 0, 1] as const;
    const uxv = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] as const;
    const uxuxv = [u[1] * uxv[2] - u[2] * uxv[1], u[2] * uxv[0] - u[0] * uxv[2], u[0] * uxv[1] - u[1] * uxv[0]] as const;
    const normal = [0, 1, 2].map((k) => v[k]! + 2 * q.w * uxv[k]! + 2 * uxuxv[k]!);
    const toEye = cameraBasis(view).forward.map((c) => -c);
    normal.forEach((c, k) => expect(c).toBeCloseTo(toEye[k]!, 9));
    part.dispose();
  });

  it("paints again after a new theme and still holds the same marks", () => {
    const part = createMarkersPart(host);
    part.set([marker({ key: "a", text: ["x"] })]);
    part.updateFrame(frameOf(front(100)));
    part.restyle();
    expect(part.info()).toMatchObject({ marks: 1, cards: 1 });
    expect((part.group.children[0] as unknown as { visible: boolean }).visible).toBe(true);
    part.dispose();
  });
});

describe("the colours", () => {
  const modes: readonly Mode[] = ["light", "dark"];
  for (const theme of themes) {
    for (const mode of modes) {
      it(`keep their contrast against the view in ${theme.key}, ${mode}: the mark and the first line ${theme.highContrast ? "7" : "4.5"}:1, the rest of the card 3:1`, () => {
        const { ink, muted, ground } = analysisStyle(theme.key, mode).marker;
        expect(contrastRatio(ink, ground)).toBeGreaterThanOrEqual(theme.highContrast ? 7 : 4.5);
        expect(contrastRatio(muted, ground)).toBeGreaterThanOrEqual(3);
        // The ring and the quarters are different colours, so the mark shows over any ground.
        expect(ink).not.toBe(ground);
      });
    }
  }
});
