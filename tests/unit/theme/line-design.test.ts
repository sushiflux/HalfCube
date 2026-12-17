// Line design values: every line kind has a colour, a weight and a dash pattern in every theme and mode, every
// translucent area its opacity, and the viewport's sizes and factors come from the theme. The renderer reads these and owns none.
import { describe, expect, it } from "vitest";
import { getTheme, lineTypeNames, modes, opacityNames, themeKeys, themes, viewportDesign, type ViewportDesign } from "../../../app/src/theme/themes.ts";
import { parseDash, styleFromTheme } from "../../../app/src/viewport/style.ts";

const hex = /^#[0-9a-f]{6}$/;
const dashFields = ["guideDash", "previewEdgeDash", "previewOutlineDash", "axisDash", "datumHiddenDash"] as const satisfies readonly (keyof ViewportDesign)[];

describe("line design values of every theme", () => {
  for (const theme of themes) {
    for (const mode of modes) {
      it(`${theme.key} ${mode}: every line kind has a colour, a weight and a usable dash pattern`, () => {
        const tokens = theme.tokens[mode] as Record<string, string>;
        for (const kind of lineTypeNames) {
          expect(tokens[kind], `${kind} colour`).toMatch(hex);
          expect(Number.isFinite(theme.weights[kind]) && theme.weights[kind] > 0, `${kind} weight`).toBe(true);
          expect(typeof theme.dashes[kind], `${kind} dash`).toBe("string");
          const dash = parseDash(theme.dashes[kind]);
          expect(dash.length % 2, `${kind} dash pairs`).toBe(0);
          for (const d of dash) expect(d, `${kind} dash value`).toBeGreaterThan(0);
        }
      });
    }

    it(`${theme.key}: every opacity lies in (0, 1]`, () => {
      for (const name of opacityNames) {
        const o = theme.opacity[name];
        expect(Number.isFinite(o) && o > 0 && o <= 1, `${name} = ${o}`).toBe(true);
      }
    });

    it(`${theme.key}: every viewport design value is a positive number and the dash patterns parse`, () => {
      const isDash = (name: string) => (dashFields as readonly string[]).includes(name);
      for (const [name, value] of Object.entries(theme.viewport).filter(([n]) => !isDash(n) && n !== "lighting")) {
        expect(Number.isFinite(value) && (value as number) > 0, `${name} = ${String(value)}`).toBe(true);
      }
      for (const name of dashFields) {
        const dash = parseDash(theme.viewport[name]);
        expect(dash.length, `${name}`).toBeGreaterThan(0);
        expect(dash.length % 2, `${name}`).toBe(0);
      }
    });
  }

  it("the lighting of every theme has a full set per mode: strengths positive, roughness, opacity and tint in (0, 1]", () => {
    for (const theme of themes) {
      for (const mode of modes) {
        const l = theme.viewport.lighting[mode];
        for (const [name, value] of Object.entries(l)) expect(Number.isFinite(value) && value > 0, `${theme.key} ${mode} ${name} = ${value}`).toBe(true);
        for (const name of ["roughness", "shadowOpacity", "shadowTint"] as const) expect(l[name], `${theme.key} ${mode} ${name}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it("the viewport style carries the lighting of its mode, and the design values are the defaults", () => {
    for (const key of themeKeys) {
      for (const mode of modes) expect(styleFromTheme(key, mode).lighting).toEqual(getTheme(key).viewport.lighting[mode]);
    }
    // Sky 1.9, key 1.0, ground grey 0.3 and exposure 1.3 light a picked body colour close to itself (white about 240 of 255 on the top face, a
    // mid grey 128); before 2026-12-16 they were sky 1.5, key 1.6, ground grey 0.45 and exposure 1, with the sky shining from the back.
    // The roughness is unchanged.
    for (const mode of modes) expect(viewportDesign.lighting[mode]).toMatchObject({ sky: 1.9, key: 1.0, roughness: 0.62, skyGround: 0.3, exposure: 1.3 });
  });

  it("hidden edges are dashed and visible edges and silhouettes solid in every theme (dashes only for construction, centre, projected and hidden lines)", () => {
    for (const theme of themes) {
      expect(parseDash(theme.dashes.hiddenEdge).length, `${theme.key}`).toBeGreaterThan(0);
      for (const kind of ["bodyEdge", "silhouette", "sketchUnder", "sketchFull", "sketchOver"] as const) expect(parseDash(theme.dashes[kind]), `${theme.key} ${kind}`).toEqual([]);
    }
  });

  it("the viewport style takes every size, factor and opacity from the theme", () => {
    for (const key of themeKeys) {
      for (const mode of modes) {
        const theme = getTheme(key);
        const d = theme.viewport;
        const tokens = theme.tokens[mode];
        const s = styleFromTheme(key, mode);
        expect(s.opacity).toEqual(theme.opacity);
        expect(s.sketch.pointRadiusPx).toBe(d.pointRadius);
        expect(s.sketch.pointStrokePx).toBe(d.pointStroke);
        expect(s.sketch.pointHaloRadiusPx).toBe(d.pointHaloRadius);
        expect(s.sketch.haloWidthPx).toBe(d.haloWidth);
        expect(s.sketch.haloOpacity).toBe(theme.opacity.halo);
        expect(s.sketch.bandWidthPx).toBe(d.bandWidth);
        expect(s.sketch.bandOpacity).toBe(theme.opacity.sketchBand);
        expect(s.sketch.fillOpacity).toBe(theme.opacity.sketchFill);
        expect(s.sketch.originCrossPx).toBe(d.originCrossSize);
        expect(s.sketch.originCross).toEqual({ color: tokens.bodyEdge, width: d.originCrossWeight, dash: [] });
        expect(s.sketch.guide.width).toBe(d.guideWeight);
        expect(s.sketch.guide.dash).toEqual(parseDash(d.guideDash));
        expect(s.sketch.hint.width).toBe(d.hintWeight);
        expect(s.sketch.liveInvalid).toBe(tokens.error);
        expect(s.preview.edge.dash).toEqual(parseDash(d.previewEdgeDash));
        expect(s.handle.haloPx).toBe(d.handleHalo);
        expect(s.handle.hoverGrow).toBe(d.handleHoverGrow);
        expect(s.handle.hoverExtraWidth).toBe(d.handleHoverExtraWidth);
        expect(s.axis).toEqual({ restWidthFactor: d.axisRestWidthFactor, restOpacity: theme.opacity.axisRest, hoverWidthFactor: d.axisHoverWidthFactor, hoverFadeBoost: d.axisHoverFadeBoost });
        expect(s.axisDashed).toEqual({ dash: parseDash(d.axisDash), widthFactor: d.axisDashWidthFactor, negativeOpacity: d.axisNegativeOpacity, negativeHoverOpacity: d.axisNegativeHoverOpacity });
        expect(s.plane.rest).toEqual({ fillOpacity: theme.opacity.plane, lineWidth: theme.weights.plane, lineOpacity: d.planeRestLineOpacity });
        expect(s.plane.choose.lineWidth).toBeCloseTo(theme.weights.plane * d.planeChooseWidthFactor, 9);
        expect(s.plane.hover.lineOpacity).toBe(d.planeHoverLineOpacity);
        expect(s.originPoint).toEqual({ radiusPx: d.originPointRadius, haloRadiusPx: d.originPointRadius + d.originPointHaloWidth, color: tokens.bodyEdge, haloColor: tokens.viewport, haloOpacity: d.originPointHaloOpacity });
      }
    }
  });

  it("a theme with other design values gives another style (nothing is read from a fixed default)", () => {
    const theme = getTheme("graphit") as { viewport: ViewportDesign; opacity: Record<string, number> };
    const savedViewport = theme.viewport, savedOpacity = theme.opacity;
    try {
      theme.viewport = { ...viewportDesign, pointRadius: 11, bandWidth: 3, previewEdgeDash: "7 2", axisHoverFadeBoost: 2 };
      theme.opacity = { ...savedOpacity, sketchBand: 0.5, halo: 0.7 };
      const s = styleFromTheme("graphit", "dark");
      expect(s.sketch.pointRadiusPx).toBe(11);
      expect(s.sketch.bandWidthPx).toBe(3);
      expect(s.sketch.bandOpacity).toBe(0.5);
      expect(s.sketch.haloOpacity).toBe(0.7);
      expect(s.preview.edge.dash).toEqual([7, 2]);
      expect(s.axis.hoverFadeBoost).toBe(2);
    } finally {
      theme.viewport = savedViewport;
      theme.opacity = savedOpacity;
    }
  });
});
