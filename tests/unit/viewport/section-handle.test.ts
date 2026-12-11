// The frame and the arrow of a section's plane (where they are, what the pointer hits, at every zoom and in both projections), the spacing of the hatching, and
// the look of the closed cuts in every theme.
import type * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { themes, type Mode } from "../../../app/src/theme/themes.ts";
import { analysisStyle, colourDistance } from "../../../app/src/viewport/analysis-style.ts";
import { DEFAULT_FOV_Y, worldToScreen, type Lens, type ViewState } from "../../../app/src/viewport/camera.ts";
import { axisParameterAtPointer } from "../../../app/src/viewport/extrude-handle.ts";
import { distance, dot, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { onSectionArrow, sectionArrow, SECTION_ARROW_PX, sectionCentre, sectionFrame, sectionHandleValid, settledOffset, type SectionHandle } from "../../../app/src/viewport/section-handle.ts";
import { CapView, hatchSpacing } from "../../../app/src/viewport/three-section.ts";
import { styleFromTheme } from "../../../app/src/viewport/style.ts";

const lens: Lens = { fovY: DEFAULT_FOV_Y, width: 1000, height: 700 };
const handle: SectionHandle = { point: [5, -3, 12], normal: [0, -1, 0], offset: 8, half: [30, 18] };
const views: ViewState[] = [60, 220, 4000].flatMap((d) => [
  { target: [0, 0, 10], azimuth: 0.6, elevation: 0.4, distance: d },
  { target: [0, 0, 10], azimuth: 0.6, elevation: 0.4, distance: d, projection: "orthographic" as const },
]);

describe("the frame of the plane", () => {
  it("lies in the plane, round its middle, with the sizes that were asked for", () => {
    expect(sectionCentre(handle)).toEqual([5, -11, 12]);
    const corners = sectionFrame(handle);
    for (const c of corners) expect(dot(sub(c, [0, -11, 0]), handle.normal)).toBeCloseTo(0, 12);
    expect(distance(corners[0]!, corners[1]!)).toBeCloseTo(60, 9);
    expect(distance(corners[1]!, corners[2]!)).toBeCloseTo(36, 9);
    const middle = corners.reduce<Vec3>((m, c) => [m[0] + c[0] / 4, m[1] + c[1] / 4, m[2] + c[2] / 4], [0, 0, 0]);
    middle.forEach((v, i) => expect(v).toBeCloseTo(sectionCentre(handle)[i]!, 9));
  });

  it("is refused with a number that is none or a normal that is no unit vector", () => {
    expect(sectionHandleValid(handle)).toBe(true);
    expect(sectionHandleValid({ ...handle, offset: Number.NaN })).toBe(false);
    expect(sectionHandleValid({ ...handle, normal: [0, 2, 0] })).toBe(false);
  });
});

describe("the arrow of the plane", () => {
  it("starts in the middle of the frame, points along the normal and is hit along its whole length at every zoom, not beside it", () => {
    for (const view of views) {
      const a = sectionArrow(view, lens, handle)!;
      expect(a.from).toEqual(sectionCentre(handle));
      const way = sub(a.tip, a.from);
      expect(dot(way, handle.normal) / Math.hypot(...way)).toBeCloseTo(1, 9);
      const from = worldToScreen(view, lens, a.from)!, tip = worldToScreen(view, lens, a.tip)!;
      for (const t of [0.1, 0.5, 1]) expect(onSectionArrow(view, lens, handle, from.x + (tip.x - from.x) * t, from.y + (tip.y - from.y) * t), `${view.distance} ${view.projection}`).toBe(true);
      const px = Math.hypot(tip.x - from.x, tip.y - from.y);
      const side = { x: -(tip.y - from.y) / px, y: (tip.x - from.x) / px };
      const off = SECTION_ARROW_PX.hit + 4;
      expect(onSectionArrow(view, lens, handle, (from.x + tip.x) / 2 + side.x * off, (from.y + tip.y) / 2 + side.y * off)).toBe(false);
    }
  });

  it("is as long on the screen at every zoom", () => {
    const lengths = views.map((view) => {
      const a = sectionArrow(view, lens, handle)!;
      const from = worldToScreen(view, lens, a.from)!, tip = worldToScreen(view, lens, a.tip)!;
      return Math.hypot(tip.x - from.x, tip.y - from.y);
    });
    for (const projection of [0, 1]) {
      const same = lengths.filter((_, i) => i % 2 === projection);
      // In perspective the tip is nearer to the eye than the middle, the more so the closer the camera is.
      for (const l of same) expect(l / same.at(-1)!).toBeGreaterThan(0.7);
      for (const l of same) expect(l / same.at(-1)!).toBeLessThan(1.4);
    }
  });

  it("follows the pointer: the way along the axis is the way the plane moves, also when the plane has moved meanwhile", () => {
    for (const view of views) {
      const at = (offset: number): { x: number; y: number } => worldToScreen(view, lens, [handle.point[0], handle.point[1] - offset, handle.point[2]])!;
      const grab = at(10), now = at(17.5);
      const a = axisParameterAtPointer(view, lens, handle.point, handle.normal, grab.x, grab.y)!;
      const b = axisParameterAtPointer(view, lens, handle.point, handle.normal, now.x, now.y)!;
      expect(b - a).toBeCloseTo(7.5, 4);
    }
  });

  it("is not there while the plane is behind the camera", () => {
    expect(sectionArrow({ target: [0, 0, 0], azimuth: 0, elevation: 0, distance: 10 }, lens, { ...handle, point: [0, -500, 0], offset: 0 })).toBeNull();
  });
});

describe("the offset a drag ends at", () => {
  const round = (mm: number) => Math.round(mm * 100) / 100;
  it("is the typed one, with all its digits, after a click on the arrow and after a way back to where the drag began", () => {
    expect(settledOffset(12.3456, 12.3456, round)).toBe(12.3456);
    expect(settledOffset(12.3471, 12.3456, round)).toBe(12.3456);
  });
  it("is the round number of the place everywhere else, also right beside the start", () => {
    expect(settledOffset(12.36, 12.3456, round)).toBe(12.36);
    expect(settledOffset(-4.00499, 12.3456, round)).toBe(-4);
  });
});

describe("the hatching", () => {
  it("keeps its lines 10 to 20 px apart at every zoom, with a spacing that is a power of two", () => {
    for (let px = 0.0003; px < 5000; px *= 1.37) {
      const { spacing, finer } = hatchSpacing(px);
      expect(spacing * px).toBeGreaterThanOrEqual(10 - 1e-9);
      expect(spacing * px).toBeLessThan(20);
      expect(Number.isInteger(Math.log2(spacing))).toBe(true);
      expect(finer).toBeGreaterThanOrEqual(0);
      expect(finer).toBeLessThanOrEqual(1);
    }
  });

  it("does not jump when the spacing halves: the finer lines are fully there just before", () => {
    const before = hatchSpacing(1.2499999), after = hatchSpacing(1.25);
    const [wide, narrow] = before.spacing > after.spacing ? [before, after] : [after, before];
    const finest = hatchSpacing((20 - 1e-6) / wide.spacing);
    expect(finest.finer).toBeCloseTo(1, 3);
    expect(hatchSpacing(20 / wide.spacing).spacing).toBe(wide.spacing / 2);
    expect(hatchSpacing(20 / wide.spacing).finer).toBe(0);
    expect(narrow.spacing).toBeLessThanOrEqual(wide.spacing);
  });
});

describe("the closed cut of a faded body", () => {
  it("is faded with its faces: its colours go towards the view by the same share, and come back", () => {
    const style = styleFromTheme(themes[0]!.key, "light");
    const cap = new CapView({ edge: 1, hidden: 2 });
    const colours = () => {
      const mesh = cap.group.children.find((c) => (c as THREE.Mesh).isMesh) as THREE.Mesh;
      const m = mesh.material as unknown as { color: THREE.Color; hcHatchColor: THREE.Color };
      return [`#${m.color.getHexString()}`, `#${m.hcHatchColor.getHexString()}`];
    };
    cap.applyStyle(style, 0, true, 0);
    const own = colours();
    expect(own).toEqual([style.analysis.section.caps[0]!.fill, style.analysis.section.caps[0]!.hatch].map((c) => c.toLowerCase()));
    cap.applyStyle(style, 0, true, 0, 0.75);
    colours().forEach((c, i) => expect(colourDistance(c, style.background)).toBeLessThan(0.45 * colourDistance(own[i]!, style.background)));
    cap.applyStyle(style, 0, true, 0);
    expect(colours()).toEqual(own);
  });
});

describe("the look of a closed cut in every theme", () => {
  for (const theme of themes) {
    for (const mode of ["light", "dark"] as const satisfies readonly Mode[]) {
      it(`${theme.key}, ${mode}: the line around it keeps 3:1, the two tints differ from each other and from the faces`, () => {
        const { caps, edge } = analysisStyle(theme.key, mode).section;
        const t = theme.tokens[mode];
        expect(caps).toHaveLength(2);
        for (const cap of caps) {
          expect(contrastRatio(edge.color, cap.fill)).toBeGreaterThanOrEqual(3);
          expect(cap.hatch).not.toBe(cap.fill);
          for (const face of [t.faceTop, t.faceLeft, t.faceRight]) expect(cap.fill).not.toBe(face);
        }
        expect(colourDistance(caps[0]!.fill, caps[1]!.fill)).toBeGreaterThanOrEqual(25);
      });
    }
  }
});
