// Colour themes: seven themes, each in light and dark. Generated once from a theme table; edit the values
// here from now on. Every value is a token that reaches the UI as a CSS custom property (see css.ts), components never
// carry their own colours.

/**
 * Colour tokens of one theme in one mode. cornerTab, cornerTabHover and onCornerTab are the corner action of windows, dialogs and cards (ui/CornerTabFrame.tsx):
 * the fill, the fill under the pointer and the symbol. The symbol is light in every theme and mode, so a dark theme needs a deeper red here than its
 * destructive colour (a light red made for words on a dark surface); under the pointer the fill gets darker in light mode and lighter in dark mode.
 */
export const colourTokenNames = ["bg","surface","surface2","line","lineStrong","text","muted","primary","onPrimary","primarySoft","create","onCreate","destructive","onDestructive","cornerTab","cornerTabHover","onCornerTab","toggleOn","toggleOff","accent1","accent2","fn","viewport","viewport2","faceTop","faceLeft","faceRight","sketchUnder","sketchFull","sketchFullBlue","sketchOver","construction","centre","dimLine","dimText","constraint","constraintAccent","projected","profileFill","bodyEdge","silhouette","hiddenEdge","isocurveU","isocurveV","gridMajor","gridMinor","axisX","axisY","axisZ","plane","datum","curve3d","selection","hover","error","warning"] as const;
export type ColourTokenName = (typeof colourTokenNames)[number];
export type ColourTokens = Record<ColourTokenName, string>;

/** Line types that carry a weight (px at the 1600 x 900 design size) and a dash pattern ("" = solid). */
export const lineTypeNames = ["sketchUnder","sketchFull","sketchOver","construction","centre","dimLine","constraint","projected","bodyEdge","silhouette","hiddenEdge","gridMajor","gridMinor","axisX","axisY","axisZ","plane","datum","curve3d","selection","hover","error","isocurveU","isocurveV"] as const;
export type LineTypeName = (typeof lineTypeNames)[number];

/**
 * Fill opacities (0..1, encoded as in CSS) of the 3D view, per theme:
 * - profileFill, profileHover, profileSelected: the pickable profiles of a command (extrude) at rest, hovered and selected;
 * - plane, selection, hover: the origin planes and the fill of a selected or hovered face or region;
 * - sketchFill: the full fill of determined regions (25 %); sketchBand: the inner band of determined regions (34 %);
 * - halo: the band on a hovered or selected sketch line and the halo of a point;
 * - previewFill: the translucent body of a command's preview;
 * - axisRest: the origin axes at rest (full opacity under the pointer);
 * - seeThrough: the faces of every body in the see-through look while the right Alt key is held (75 % transparency; a body that is more
 *   transparent itself keeps its own value);
 * - datumFill: the fill of a construction plane at rest (the own colour of construction geometry; hover and selection add to it, see
 *   ViewportDesign.datumHoverFillAdd).
 */
export const opacityNames = ["profileFill","profileHover","profileSelected","plane","selection","hover","sketchFill","sketchBand","halo","previewFill","axisRest","seeThrough","datumFill"] as const;
export type OpacityName = (typeof opacityNames)[number];

/**
 * Design values of the 3D view that are sizes and factors rather than colours: the renderer reads them from the theme
 * and owns none of its own. Sizes are CSS pixels and stay the same on the screen at every zoom; they are the same in light and dark,
 * except the lighting, which has a set per mode.
 */
export interface ViewportDesign {
  /** Sketch points: radius of the disc and stroke width of the ring around it. */
  pointRadius: number;
  pointStroke: number;
  /** The halo of a hovered or selected point (radius) and the band on a hovered or selected sketch line (full width). */
  pointHaloRadius: number;
  haloWidth: number;
  /** The inner band along determined loops ("narrow" look). */
  bandWidth: number;
  /** The origin cross of a sketch: length of each arm and the line weight (drawn in the bodyEdge colour). */
  originCrossSize: number;
  originCrossWeight: number;
  /** A tool's guide lines (weight and dash pattern) and its hint strokes (weight); both in the primary colour. */
  guideWeight: number;
  guideDash: string;
  hintWeight: number;
  /** Dash pattern of the edges of a command's preview body (weight: bodyEdge, colour: primary). */
  previewEdgeDash: string;
  /** Dash pattern of a preview body drawn as an outline only (a copy left out of a pattern): finer than previewEdgeDash, same colour and weight. */
  previewOutlineDash: string;
  /** Origin axes: share of their line weight at rest, factor under the pointer, and how much steeper the fade is under the pointer. */
  axisRestWidthFactor: number;
  axisHoverWidthFactor: number;
  axisHoverFadeBoost: number;
  /**
   * The dashed part of an axis (the positive half behind the plane edge and the whole negative half): the dash pattern in px, its
   * width as a share of the solid part's, and the opacity of the negative half as a share of the positive one at rest and under the
   * pointer.
   */
  axisDash: string;
  axisDashWidthFactor: number;
  axisNegativeOpacity: number;
  axisNegativeHoverOpacity: number;
  /**
   * The origin planes in their three states, as factors of the theme's plane values: the fill opacity is the theme's plane opacity
   * times planeChooseFactor / planeHoverFactor (at most planeFillMax), the frame is the plane weight times the width factor, drawn
   * with the opacity given. At rest the planes are quiet; while a plane is chosen for a new sketch they are stronger; under the pointer
   * the plane that would be chosen is the strongest.
   */
  planeChooseFactor: number;
  planeHoverFactor: number;
  planeFillMax: number;
  planeRestLineOpacity: number;
  planeChooseWidthFactor: number;
  planeChooseLineOpacity: number;
  planeHoverWidthFactor: number;
  planeHoverLineOpacity: number;
  /** The origin point: radius of the dark disc and width of the light ring around it (CSS px), and the ring's opacity. */
  originPointRadius: number;
  originPointHaloWidth: number;
  originPointHaloOpacity: number;
  /**
   * Construction planes, axes and points (own colour): the line weight is the theme's datum weight; under the pointer and when selected
   * every line is this much wider and a plane's fill this much stronger (added to datumFill; the colour is then the hover or selection colour).
   * The frame of a plane is datumPlaneFrameFactor, its corner brackets datumBracketFactor of the weight; a bracket arm is datumBracketShare of the
   * edge it lies on. An axis end carries a tick and a point is a rhombus: sizes in CSS px (the tick grows with the state like the lines).
   */
  datumHoverWidthFactor: number;
  datumSelectedWidthFactor: number;
  datumHoverFillAdd: number;
  datumSelectedFillAdd: number;
  datumPlaneFrameFactor: number;
  datumBracketFactor: number;
  datumBracketShare: number;
  datumTickPx: number;
  datumRhombusPx: number;
  /** The fill of a construction point's rhombus at rest (0..1; hover and selection add datumHoverFillAdd and datumSelectedFillAdd). */
  datumPointFill: number;
  /** The part of an axis inside a body: shown dotted behind the solid, as a share of the line's opacity, with this dash pattern. */
  datumHiddenOpacity: number;
  datumHiddenDash: string;
  /**
   * The cosmetic thread (drawing standard): its fine lines in the theme's muted colour, this thick (CSS px); the open three-quarter circle
   * leaves a gap of threadGapDegrees. In the styles with hidden lines the part behind a solid is dotted like that of construction geometry (datumHiddenOpacity, datumHiddenDash).
   */
  threadWeight: number;
  threadGapDegrees: number;
  /** The extrude arrow: shaft width, head length and radius, the halo beyond it, how much the head grows and the shaft widens under the pointer. */
  handleWidth: number;
  handleHeadLength: number;
  handleHeadRadius: number;
  handleHalo: number;
  handleHoverGrow: number;
  handleHoverExtraWidth: number;
  /** Light and shadow of the shaded bodies, per mode (the only design values that differ between light and dark). */
  lighting: Record<Mode, ViewportLighting>;
}

/**
 * How the bodies of the 3D view are lit (strengths are three.js light intensities; the light colours are neutral, the surfaces take
 * their colours from the theme tokens). The graphics options switch the environment light, the tone curve and the ground
 * shadow; their strengths are here.
 */
export interface ViewportLighting {
  /** Sky light from above, and the share of it that comes from below (a neutral grey). */
  sky: number;
  skyGround: number;
  /** The key light that travels with the camera (from the upper left of the view). */
  key: number;
  /** Surface roughness of bodies, 0 (mirror) to 1 (matt). */
  roughness: number;
  /**
   * Environment light (RoomEnvironment) and what the sky and key light keep beside it while it is on. Measured 2026-12-16 in the
   * program (Präzision, a box seen from three views, white, grey and the default colour): with these values the lit top, front and right
   * faces stay within 6 of 255 per channel of their colours without the environment, so switching it on changes shading on curved faces,
   * not the colours. Black gains about 12 levels from the reflections of the environment.
   */
  environment: number;
  environmentSky: number;
  environmentKey: number;
  /**
   * Multiplier of the lit colour before the tone curve (1 = colours as lit). With the light strengths of the theme it makes a colour
   * picked for a body come out close to itself on a face that faces the light: the top face of a white body about 240 of 255, a mid
   * grey 128. It also applies while the tone curve is off, where brighter light is cut at 1.
   */
  exposure: number;
  /** Ground shadow: opacity of its core, the share of the view colour its colour keeps (0 would be black), edge softness in texels. */
  shadowOpacity: number;
  shadowTint: number;
  shadowRadius: number;
  /**
   * Ambient occlusion (graphics option): the share of the soft light (sky and environment, never the key light) that a fully
   * enclosed point loses, 0 .. 1 (0.5 darkens an inner corner by about 9 levels, as the former, dimmer light did at 0.8), and the reach of the occlusion as a share of the camera distance (so it has the same size on the
   * screen at every zoom).
   */
  aoStrength: number;
  aoRadius: number;
  /**
   * Reflections (graphics option): how much of the reflected picture a body face and the ground show at most (0 .. 1, falling off
   * towards a head-on view and with the distance), and how far a reflected ray reaches as a share of the bodies' size.
   */
  reflectionBody: number;
  reflectionGround: number;
  reflectionReach: number;
}

/** The viewport design values every theme starts from. */
export const viewportDesign: ViewportDesign = {
  pointRadius: 4.6,
  pointStroke: 1.8,
  pointHaloRadius: 9,
  haloWidth: 7,
  bandWidth: 6,
  originCrossSize: 8,
  originCrossWeight: 1.2,
  guideWeight: 1,
  guideDash: "5 4",
  hintWeight: 1.4,
  previewEdgeDash: "5 3",
  previewOutlineDash: "1.5 4",
  axisRestWidthFactor: 0.7,
  axisHoverWidthFactor: 1.5,
  axisHoverFadeBoost: 1.6,
  axisDash: "7 5",
  axisDashWidthFactor: 0.85,
  axisNegativeOpacity: 0.55,
  axisNegativeHoverOpacity: 0.85,
  planeChooseFactor: 1.7,
  planeHoverFactor: 2.8,
  planeFillMax: 0.5,
  planeRestLineOpacity: 0.8,
  planeChooseWidthFactor: 1.5,
  planeChooseLineOpacity: 0.95,
  planeHoverWidthFactor: 2.4,
  planeHoverLineOpacity: 1,
  originPointRadius: 4.2,
  originPointHaloWidth: 2.3,
  originPointHaloOpacity: 0.9,
  datumHoverWidthFactor: 1.55,
  datumSelectedWidthFactor: 2.1,
  datumHoverFillAdd: 0.07,
  datumSelectedFillAdd: 0.13,
  datumPlaneFrameFactor: 0.56,
  datumBracketFactor: 1.17,
  datumBracketShare: 0.14,
  datumTickPx: 5,
  datumRhombusPx: 6.8,
  datumPointFill: 0.3,
  datumHiddenOpacity: 0.32,
  datumHiddenDash: "2 4",
  threadWeight: 1,
  threadGapDegrees: 90,
  handleWidth: 2,
  handleHeadLength: 20,
  handleHeadRadius: 8,
  handleHalo: 1.75,
  handleHoverGrow: 1.25,
  handleHoverExtraWidth: 1,
  lighting: {
    // Lit so that a colour picked for a body comes out close to itself on the faces that face the light (white about 240 of 255 on the top
    // face, a mid grey 128), and the three visible faces of a white box stay apart. The sky is the larger part, so the top is the brightest face.
    light: {
      sky: 1.9, skyGround: 0.3, key: 1.0, roughness: 0.62, environment: 0.1, environmentSky: 1.6, environmentKey: 0.6, exposure: 1.3, shadowOpacity: 0.32, shadowTint: 0.3, shadowRadius: 3,
      aoStrength: 0.5, aoRadius: 0.035, reflectionBody: 0.04, reflectionGround: 0.02, reflectionReach: 0.6,
    },
    dark: {
      sky: 1.9, skyGround: 0.3, key: 1.0, roughness: 0.62, environment: 0.1, environmentSky: 1.6, environmentKey: 0.6, exposure: 1.3, shadowOpacity: 0.5, shadowTint: 0.15, shadowRadius: 3,
      aoStrength: 0.5, aoRadius: 0.035, reflectionBody: 0.005, reflectionGround: 0.002, reflectionReach: 0.6,
    },
  },
};

/** The opacities that are the same in every theme today (the others are set per theme below). */
export const sharedOpacity = {
  profileFill: 0.2,
  profileHover: 0.34,
  profileSelected: 0.5,
  sketchFill: 0.25,
  sketchBand: 0.34,
  halo: 0.4,
  previewFill: 0.34,
  axisRest: 0.65,
  seeThrough: 0.25,
  datumFill: 0.13,
} as const satisfies Partial<Record<OpacityName, number>>;

export const themeKeys = ["praezision","skizze","graphit","blaupause","kontrast","farbsicher","daemmerung"] as const;
export type ThemeKey = (typeof themeKeys)[number];

export type Mode = "light" | "dark";
export const modes: readonly Mode[] = ["light", "dark"];

export interface Theme {
  key: ThemeKey;
  /** German name; the localized names live in the message catalogues. */
  name: string;
  isDefault: boolean;
  /** Stricter contrast targets (7:1 text, 4.5:1 everything else). */
  highContrast: boolean;
  /** Uses blue/orange instead of red/green for paired states. */
  colourSafe: boolean;
  weights: Record<LineTypeName, number>;
  dashes: Record<LineTypeName, string>;
  /** Sizes and factors of the 3D view (points, halos, bands, the extrude arrow, the axes). */
  viewport: ViewportDesign;
  opacity: Record<OpacityName, number>;
  tokens: Record<Mode, ColourTokens>;
}

/** The paper of a drawing sheet on the screen: white in every theme, like the print. */
export const paperColour = "#ffffff";

/** Fixed brand colours of the wordmark: independent of the theme, they only follow light or dark. */
export const wordmarkColours: Record<Mode, { half: string; cube: string }> = {
  light: { half: "#16476e", cube: "#1f75ae" },
  dark: { half: "#ffffff", cube: "#4cd1e0" },
};

/**
 * Fixed colours of the symbols that need colours of their own. They are the same in every theme and only follow light or dark (like the
 * wordmark), reach the UI as custom properties (css.ts) and are used by the symbols in ui/glyphs/ only:
 * - pal*: the four paint dabs of the appearance symbol (red, yellow, green, blue) and, per dab, the thin rim that keeps it visible on
 *   every surface (the yellow alone would vanish on a light one);
 * - overlap: the shared strip of the overlap symbol, a red that stays 3:1 clear of the toolbar, its hover and selected surfaces and the
 *   background in every theme (a dark red in light mode, a light one in dark mode, so it also differs by lightness for colour-blind users).
 */
export const symbolColourNames = ["palRed", "palYellow", "palGreen", "palBlue", "palRedRim", "palYellowRim", "palGreenRim", "palBlueRim", "overlap"] as const;
export type SymbolColourName = (typeof symbolColourNames)[number];
export const symbolColours: Record<Mode, Record<SymbolColourName, string>> = {
  light: {
    palRed: "#d8281f",
    palYellow: "#ffc400",
    palGreen: "#1fab54",
    palBlue: "#1b4fbf",
    palRedRim: "#a3150e",
    palYellowRim: "#7a5000",
    palGreenRim: "#0b6b31",
    palBlueRim: "#123a94",
    overlap: "#b3261e",
  },
  dark: {
    palRed: "#ff5a4e",
    palYellow: "#ffd12e",
    palGreen: "#34c46b",
    palBlue: "#3b78ea",
    palRedRim: "#ff9a90",
    palYellowRim: "#ffe27a",
    palGreenRim: "#7fe0a3",
    palBlueRim: "#8fbaff",
    overlap: "#ff8c7e",
  },
};

export const defaultThemeKey: ThemeKey = "praezision";

export const themes: readonly Theme[] = [
  {
    key: "praezision",
    name: "Präzision",
    isDefault: true,
    highContrast: false,
    colourSafe: false,
    weights: { sketchUnder: 1.6, sketchFull: 1.6, sketchOver: 2.2, construction: 1.2, centre: 1.2, dimLine: 1.1, constraint: 1.3, projected: 1.4, bodyEdge: 1.5, silhouette: 1.1, hiddenEdge: 1.1, gridMajor: 1, gridMinor: 0.6, axisX: 1.6, axisY: 1.6, axisZ: 1.6, plane: 1, datum: 1.5, curve3d: 2.6, selection: 3, hover: 2.2, error: 3, isocurveU: 1, isocurveV: 1 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "8 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "",
      axisZ: "",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "",
      error: "",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.1, selection: 0.22, hover: 0.14, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#f5f7f9",
        surface: "#ffffff",
        surface2: "#edf1f5",
        line: "#dde3e9",
        lineStrong: "#8794a1",
        text: "#0f1d2a",
        muted: "#526170",
        primary: "#1f75ae",
        onPrimary: "#ffffff",
        primarySoft: "#e3eff8",
        create: "#0b7a5c",
        onCreate: "#ffffff",
        destructive: "#c42b2b",
        onDestructive: "#ffffff",
        cornerTab: "#c42b2b",
        cornerTabHover: "#b42828",
        onCornerTab: "#ffffff",
        toggleOn: "#16803c",
        toggleOff: "#c42b2b",
        accent1: "#4cd1e0",
        accent2: "#6a3fd0",
        viewport: "#e8edf2",
        viewport2: "#f8fafb",
        faceTop: "#e9eef3",
        faceLeft: "#c7d2dc",
        faceRight: "#a9b8c6",
        sketchUnder: "#b94e46",
        sketchFull: "#117837",
        sketchFullBlue: "#094ae1",
        fn: "#1f75ae",
        sketchOver: "#c91d28",
        construction: "#5d6b7a",
        centre: "#0e7c8a",
        dimLine: "#6a3fd0",
        dimText: "#6a3fd0",
        constraint: "#4a5f75",
        constraintAccent: "#6a3fd0",
        projected: "#1b7a4b",
        profileFill: "#1f75ae",
        bodyEdge: "#2b3a48",
        silhouette: "#2b3a48",
        hiddenEdge: "#526170",
        isocurveU: "#0a56b5",
        isocurveV: "#8c3006",
        gridMajor: "#49525b",
        gridMinor: "#55606a",
        axisX: "#c8431f",
        axisY: "#2b8a3e",
        axisZ: "#1f75ae",
        plane: "#1f75ae",
        datum: "#b0229a",
        curve3d: "#5c3ab7",
        selection: "#1f75ae",
        hover: "#b05f00",
        error: "#b0124a",
        warning: "#8a5200",
      },
      dark: {
        bg: "#0e1317",
        surface: "#151b20",
        surface2: "#1d252c",
        line: "#29333c",
        lineStrong: "#6b7a87",
        text: "#e7edf2",
        muted: "#9babb8",
        primary: "#4cd1e0",
        onPrimary: "#05252c",
        primarySoft: "#123139",
        create: "#3cc79c",
        onCreate: "#05251b",
        destructive: "#f06a62",
        onDestructive: "#2a0705",
        cornerTab: "#c33128",
        cornerTabHover: "#d53d34",
        onCornerTab: "#ffffff",
        toggleOn: "#3fcf74",
        toggleOff: "#f06a62",
        accent1: "#4cd1e0",
        accent2: "#b9a2ff",
        viewport: "#1a2128",
        viewport2: "#10151a",
        faceTop: "#56687a",
        faceLeft: "#3d4c5a",
        faceRight: "#2f3b47",
        sketchUnder: "#d59590",
        sketchFull: "#3be378",
        sketchFullBlue: "#4f81f8",
        fn: "#217dba",
        sketchOver: "#f06a62",
        construction: "#8d9cab",
        centre: "#4cd1e0",
        dimLine: "#b9a2ff",
        dimText: "#b9a2ff",
        constraint: "#9db3c8",
        constraintAccent: "#b9a2ff",
        projected: "#5fd39a",
        profileFill: "#4cd1e0",
        bodyEdge: "#b9c9d6",
        silhouette: "#b9c9d6",
        hiddenEdge: "#b2bec9",
        isocurveU: "#a9d2ff",
        isocurveV: "#ffbe8a",
        gridMajor: "#6c7c8b",
        gridMinor: "#6c7c8b",
        axisX: "#ff7a59",
        axisY: "#4ade80",
        axisZ: "#5ab0ec",
        plane: "#4cd1e0",
        datum: "#f27fd9",
        curve3d: "#c0adfd",
        selection: "#4cd1e0",
        hover: "#ffd166",
        error: "#ffa1bb",
        warning: "#f0b84a",
      },
    },
  },
  {
    key: "skizze",
    name: "Skizze → Körper",
    isDefault: false,
    highContrast: false,
    colourSafe: false,
    weights: { sketchUnder: 1.6, sketchFull: 1.6, sketchOver: 2.2, construction: 1.2, centre: 1.2, dimLine: 1.1, constraint: 1.3, projected: 1.4, bodyEdge: 1.5, silhouette: 1.1, hiddenEdge: 1.1, gridMajor: 1, gridMinor: 0.6, axisX: 1.6, axisY: 1.6, axisZ: 1.6, plane: 1, datum: 1.5, curve3d: 2.6, selection: 3, hover: 2.2, error: 3, isocurveU: 1, isocurveV: 1 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "8 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "",
      axisZ: "",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "",
      error: "",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.1, selection: 0.22, hover: 0.14, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#f2f6f8",
        surface: "#ffffff",
        surface2: "#e9f0f3",
        line: "#d4e0e6",
        lineStrong: "#7f97a3",
        text: "#0b2230",
        muted: "#4a6170",
        primary: "#0d7895",
        onPrimary: "#ffffff",
        primarySoft: "#dff1f6",
        create: "#0d7895",
        onCreate: "#ffffff",
        destructive: "#c4283a",
        onDestructive: "#ffffff",
        cornerTab: "#c4283a",
        cornerTabHover: "#b42535",
        onCornerTab: "#ffffff",
        toggleOn: "#13844a",
        toggleOff: "#c4283a",
        accent1: "#4cd1e0",
        accent2: "#16476e",
        viewport: "#fbfdfe",
        viewport2: "#f1f7fa",
        faceTop: "#e2f6f9",
        faceLeft: "#b9e3ee",
        faceRight: "#8fc6db",
        sketchUnder: "#bd5851",
        sketchFull: "#12813b",
        sketchFullBlue: "#094ae1",
        fn: "#0d7895",
        sketchOver: "#c41c38",
        construction: "#4a6170",
        centre: "#0d7895",
        dimLine: "#0e3450",
        dimText: "#0e3450",
        constraint: "#0d7895",
        constraintAccent: "#9a5a00",
        projected: "#1b7f8f",
        profileFill: "#16476e",
        bodyEdge: "#0e3450",
        silhouette: "#0e3450",
        hiddenEdge: "#3f6a80",
        isocurveU: "#0a56b5",
        isocurveV: "#a63b08",
        gridMajor: "#465861",
        gridMinor: "#526671",
        axisX: "#c4283a",
        axisY: "#13844a",
        axisZ: "#0d7895",
        plane: "#0d7895",
        datum: "#b0229a",
        curve3d: "#144165",
        selection: "#0d7895",
        hover: "#7a4fd0",
        error: "#b0124a",
        warning: "#7d5a00",
      },
      dark: {
        bg: "#0c1215",
        surface: "#131b1f",
        surface2: "#1b252a",
        line: "#25333a",
        lineStrong: "#66808c",
        text: "#e2f0f4",
        muted: "#94acb6",
        primary: "#4cd1e0",
        onPrimary: "#04262d",
        primarySoft: "#113038",
        create: "#4cd1e0",
        onCreate: "#04262d",
        destructive: "#ff6f7a",
        onDestructive: "#2d0509",
        cornerTab: "#c72935",
        cornerTabHover: "#d63844",
        onCornerTab: "#ffffff",
        toggleOn: "#41d37f",
        toggleOff: "#ff6f7a",
        accent1: "#4cd1e0",
        accent2: "#9fe6ef",
        viewport: "#0f191e",
        viewport2: "#0a1114",
        faceTop: "#2f6676",
        faceLeft: "#22505e",
        faceRight: "#1a404c",
        sketchUnder: "#d59590",
        sketchFull: "#3be378",
        sketchFullBlue: "#457af7",
        fn: "#0e809f",
        sketchOver: "#ff6f7a",
        construction: "#7fa3b0",
        centre: "#4cd1e0",
        dimLine: "#c9f4fa",
        dimText: "#c9f4fa",
        constraint: "#6fc6d4",
        constraintAccent: "#f0b44a",
        projected: "#41d37f",
        profileFill: "#9fe6ef",
        bodyEdge: "#c9f4fa",
        silhouette: "#c9f4fa",
        hiddenEdge: "#9bb7c1",
        isocurveU: "#8cc2ff",
        isocurveV: "#ffac6b",
        gridMajor: "#5f7f8c",
        gridMinor: "#5f7f8c",
        axisX: "#ff7a85",
        axisY: "#41d37f",
        axisZ: "#4cd1e0",
        plane: "#4cd1e0",
        datum: "#f27fd9",
        curve3d: "#a9e8f0",
        selection: "#4cd1e0",
        hover: "#bba5ff",
        error: "#ff92b9",
        warning: "#f2cf4a",
      },
    },
  },
  {
    key: "graphit",
    name: "Graphit",
    isDefault: false,
    highContrast: false,
    colourSafe: false,
    weights: { sketchUnder: 1.6, sketchFull: 1.6, sketchOver: 2.2, construction: 1.2, centre: 1.2, dimLine: 1.1, constraint: 1.3, projected: 1.4, bodyEdge: 1.5, silhouette: 1.1, hiddenEdge: 1.1, gridMajor: 1, gridMinor: 0.6, axisX: 1.6, axisY: 1.6, axisZ: 1.6, plane: 1, datum: 1.5, curve3d: 2.6, selection: 3, hover: 2.2, error: 3, isocurveU: 1, isocurveV: 1 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "8 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "",
      axisZ: "",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "",
      error: "",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.1, selection: 0.22, hover: 0.14, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#e8e8ea",
        surface: "#f8f8f9",
        surface2: "#efeff1",
        line: "#cfcfd4",
        lineStrong: "#7e7e87",
        text: "#17171a",
        muted: "#53535b",
        primary: "#b4540a",
        onPrimary: "#ffffff",
        primarySoft: "#f3e7dc",
        create: "#2e6b4e",
        onCreate: "#ffffff",
        destructive: "#b3261e",
        onDestructive: "#ffffff",
        cornerTab: "#b3261e",
        cornerTabHover: "#a5231c",
        onCornerTab: "#ffffff",
        toggleOn: "#2f7a47",
        toggleOff: "#b3261e",
        accent1: "#b4540a",
        accent2: "#5a6573",
        viewport: "#dcdce0",
        viewport2: "#ececef",
        faceTop: "#eeeef0",
        faceLeft: "#c4c4ca",
        faceRight: "#a0a0a8",
        sketchUnder: "#aa4841",
        sketchFull: "#107033",
        sketchFullBlue: "#094ae1",
        fn: "#b4540a",
        sketchOver: "#bb301b",
        construction: "#6d6d76",
        centre: "#0f766e",
        dimLine: "#6b4fb8",
        dimText: "#694db7",
        constraint: "#555560",
        constraintAccent: "#8a3fa8",
        projected: "#0f7b5f",
        profileFill: "#2563a8",
        bodyEdge: "#232328",
        silhouette: "#232328",
        hiddenEdge: "#51515a",
        isocurveU: "#084a9c",
        isocurveV: "#732805",
        gridMajor: "#4a4a50",
        gridMinor: "#57575d",
        axisX: "#c8402a",
        axisY: "#2e8d45",
        axisZ: "#2563a8",
        plane: "#2563a8",
        datum: "#b0229a",
        curve3d: "#505966",
        selection: "#ad510a",
        hover: "#2563a8",
        error: "#a3123a",
        warning: "#6f5700",
      },
      dark: {
        bg: "#121214",
        surface: "#1b1b1e",
        surface2: "#242428",
        line: "#303036",
        lineStrong: "#74747e",
        text: "#e8e8ea",
        muted: "#a0a0a8",
        primary: "#f2a03d",
        onPrimary: "#1f1200",
        primarySoft: "#33271a",
        create: "#5fc38a",
        onCreate: "#06210f",
        destructive: "#f27066",
        onDestructive: "#2a0705",
        cornerTab: "#c33328",
        cornerTabHover: "#d53f34",
        onCornerTab: "#ffffff",
        toggleOn: "#55c27f",
        toggleOff: "#f27066",
        accent1: "#f2a03d",
        accent2: "#9aa3b2",
        viewport: "#1d1d20",
        viewport2: "#141416",
        faceTop: "#5d5d66",
        faceLeft: "#44444b",
        faceRight: "#33333a",
        sketchUnder: "#d59590",
        sketchFull: "#3be378",
        sketchFullBlue: "#4f81f8",
        fn: "#b8560a",
        sketchOver: "#f27066",
        construction: "#8e8e98",
        centre: "#4fd1c5",
        dimLine: "#b49cf5",
        dimText: "#b49cf5",
        constraint: "#a4a4ae",
        constraintAccent: "#d29cf0",
        projected: "#5fd39a",
        profileFill: "#6aa8f0",
        bodyEdge: "#d4d4da",
        silhouette: "#d4d4da",
        hiddenEdge: "#b1b1b7",
        isocurveU: "#8cc2ff",
        isocurveV: "#ffac6b",
        gridMajor: "#6d6d77",
        gridMinor: "#6d6d77",
        axisX: "#ff7b5c",
        axisY: "#5fd39a",
        axisZ: "#6aa8f0",
        plane: "#6aa8f0",
        datum: "#f27fd9",
        curve3d: "#a6adba",
        selection: "#f2a03d",
        hover: "#81b6f2",
        error: "#ff8faf",
        warning: "#f1d94a",
      },
    },
  },
  {
    key: "blaupause",
    name: "Blaupause",
    isDefault: false,
    highContrast: false,
    colourSafe: false,
    weights: { sketchUnder: 1.6, sketchFull: 1.6, sketchOver: 2.2, construction: 1.2, centre: 1.2, dimLine: 1.1, constraint: 1.3, projected: 1.4, bodyEdge: 1.5, silhouette: 1.2, hiddenEdge: 1.1, gridMajor: 0.9, gridMinor: 0.5, axisX: 1.6, axisY: 1.6, axisZ: 1.6, plane: 1, datum: 1.5, curve3d: 2.6, selection: 3, hover: 2.2, error: 3, isocurveU: 1, isocurveV: 1 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "8 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "",
      axisZ: "",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "",
      error: "",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.12, selection: 0.22, hover: 0.14, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#dde8f3",
        surface: "#f6f9fd",
        surface2: "#e8f0f8",
        line: "#bfd2e6",
        lineStrong: "#5f83a8",
        text: "#0c2340",
        muted: "#43607f",
        primary: "#1b4f9c",
        onPrimary: "#ffffff",
        primarySoft: "#dbe8f7",
        create: "#0b7a6a",
        onCreate: "#ffffff",
        destructive: "#b42318",
        onDestructive: "#ffffff",
        cornerTab: "#b42318",
        cornerTabHover: "#a62016",
        onCornerTab: "#ffffff",
        toggleOn: "#17803d",
        toggleOff: "#b42318",
        accent1: "#4cd1e0",
        accent2: "#1b4f9c",
        viewport: "#e6eff8",
        viewport2: "#f6f9fd",
        faceTop: "#e9f1f9",
        faceLeft: "#bcd0e4",
        faceRight: "#9bb6d0",
        sketchUnder: "#ba514a",
        sketchFull: "#117837",
        sketchFullBlue: "#094ae1",
        fn: "#1b4f9c",
        sketchOver: "#c2410c",
        construction: "#5b7ea6",
        centre: "#0e7490",
        dimLine: "#12407a",
        dimText: "#12407a",
        constraint: "#3f6590",
        constraintAccent: "#6d3fb8",
        projected: "#0b7a6a",
        profileFill: "#2a6fd6",
        bodyEdge: "#0c2340",
        silhouette: "#0c2340",
        hiddenEdge: "#446185",
        isocurveU: "#0a56b5",
        isocurveV: "#8c3006",
        gridMajor: "#3b536e",
        gridMinor: "#456180",
        axisX: "#c2410c",
        axisY: "#0b7a6a",
        axisZ: "#1b4f9c",
        plane: "#1b4f9c",
        datum: "#b0229a",
        curve3d: "#19488e",
        selection: "#1b4f9c",
        hover: "#b45309",
        error: "#b0124a",
        warning: "#8a5200",
      },
      dark: {
        bg: "#0a2745",
        surface: "#0f3459",
        surface2: "#143f6b",
        line: "#24578a",
        lineStrong: "#7fb0dd",
        text: "#eaf4ff",
        muted: "#a9c8e8",
        primary: "#9fd8ff",
        onPrimary: "#06223c",
        primarySoft: "#164a7a",
        create: "#6fe3c1",
        onCreate: "#04271e",
        destructive: "#ff8d7a",
        onDestructive: "#33100a",
        cornerTab: "#de4834",
        cornerTabHover: "#e75743",
        onCornerTab: "#ffffff",
        toggleOn: "#6fe3a0",
        toggleOff: "#ff8d7a",
        accent1: "#4cd1e0",
        accent2: "#b8d4f5",
        viewport: "#0c2d52",
        viewport2: "#082240",
        faceTop: "#2a669e",
        faceLeft: "#1c4f82",
        faceRight: "#133c68",
        sketchUnder: "#f07d75",
        sketchFull: "#3be378",
        sketchFullBlue: "#5d8ef9",
        fn: "#6297e4",
        sketchOver: "#f57242",
        construction: "#7fb0dd",
        centre: "#9ee8f2",
        dimLine: "#cfe5ff",
        dimText: "#cfe5ff",
        constraint: "#a9c8e8",
        constraintAccent: "#c9a0ff",
        projected: "#6fe3c1",
        profileFill: "#9fd8ff",
        bodyEdge: "#ffffff",
        silhouette: "#e6f1ff",
        hiddenEdge: "#95bce2",
        isocurveU: "#a9d2ff",
        isocurveV: "#ffac6b",
        gridMajor: "#4f86bd",
        gridMinor: "#4f86bd",
        axisX: "#ff9a85",
        axisY: "#7fe5b0",
        axisZ: "#9fd8ff",
        plane: "#9fd8ff",
        datum: "#f27fd9",
        curve3d: "#c0d9f7",
        selection: "#9fd8ff",
        hover: "#ffd23f",
        error: "#ff9bb0",
        warning: "#ffd34d",
      },
    },
  },
  {
    key: "kontrast",
    name: "Hoher Kontrast",
    isDefault: false,
    highContrast: true,
    colourSafe: false,
    weights: { sketchUnder: 2.4, sketchFull: 2.4, sketchOver: 3.2, construction: 2, centre: 2, dimLine: 1.8, constraint: 2, projected: 2.2, bodyEdge: 2.4, silhouette: 1.8, hiddenEdge: 1.8, gridMajor: 1.4, gridMinor: 1, axisX: 2.4, axisY: 2.4, axisZ: 2.4, plane: 1.5, datum: 2.2, curve3d: 3.2, selection: 4.5, hover: 3.4, error: 4.5, isocurveU: 1.6, isocurveV: 1.6 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "8 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "",
      axisZ: "",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "",
      error: "",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.14, selection: 0.34, hover: 0.22, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#ececec",
        surface: "#ffffff",
        surface2: "#e2e2e2",
        line: "#4d4d4d",
        lineStrong: "#000000",
        text: "#000000",
        muted: "#383838",
        primary: "#0026c0",
        onPrimary: "#ffffff",
        primarySoft: "#dbe3ff",
        create: "#005a2b",
        onCreate: "#ffffff",
        destructive: "#a80000",
        onDestructive: "#ffffff",
        cornerTab: "#a80000",
        cornerTabHover: "#9b0000",
        onCornerTab: "#ffffff",
        toggleOn: "#005a2b",
        toggleOff: "#a80000",
        accent1: "#0026c0",
        accent2: "#6b0aa8",
        viewport: "#ffffff",
        viewport2: "#f4f4f4",
        faceTop: "#ffffff",
        faceLeft: "#d4d4d4",
        faceRight: "#a8a8a8",
        sketchUnder: "#8d3b35",
        sketchFull: "#0d5e2b",
        sketchFullBlue: "#084cbd",
        fn: "#0026c0",
        sketchOver: "#c40000",
        construction: "#555555",
        centre: "#00606b",
        dimLine: "#5a0a9a",
        dimText: "#5a0a9a",
        constraint: "#222244",
        constraintAccent: "#6b0aa8",
        projected: "#006b3c",
        profileFill: "#0026c0",
        bodyEdge: "#000000",
        silhouette: "#000000",
        hiddenEdge: "#3c3c3c",
        isocurveU: "#052c60",
        isocurveV: "#5a1f04",
        gridMajor: "#404040",
        gridMinor: "#4d4d4d",
        axisX: "#b00000",
        axisY: "#006b3c",
        axisZ: "#0a3fd0",
        plane: "#0026c0",
        datum: "#b0229a",
        curve3d: "#5b098f",
        selection: "#0026c0",
        hover: "#a64b00",
        error: "#8a0044",
        warning: "#633a00",
      },
      dark: {
        bg: "#000000",
        surface: "#101010",
        surface2: "#1c1c1c",
        line: "#9a9a9a",
        lineStrong: "#ffffff",
        text: "#ffffff",
        muted: "#d6d6d6",
        primary: "#ffe14d",
        onPrimary: "#000000",
        primarySoft: "#3a3300",
        create: "#5cf08c",
        onCreate: "#000000",
        destructive: "#ff7b7b",
        onDestructive: "#000000",
        cornerTab: "#d42b2b",
        cornerTabHover: "#e03030",
        onCornerTab: "#ffffff",
        toggleOn: "#5cf08c",
        toggleOff: "#ff7b7b",
        accent1: "#4de1ff",
        accent2: "#d8a8ff",
        viewport: "#000000",
        viewport2: "#0b0b0b",
        faceTop: "#555555",
        faceLeft: "#3f3f3f",
        faceRight: "#2e2e2e",
        sketchUnder: "#d59590",
        sketchFull: "#3be378",
        sketchFullBlue: "#6793f9",
        fn: "#4d70ff",
        sketchOver: "#ff6b6b",
        construction: "#c0c0c0",
        centre: "#4de1ff",
        dimLine: "#d8a8ff",
        dimText: "#e4c4ff",
        constraint: "#ffd0a0",
        constraintAccent: "#b49cff",
        projected: "#5cf08c",
        profileFill: "#ffe14d",
        bodyEdge: "#ffffff",
        silhouette: "#ffffff",
        hiddenEdge: "#d0d0d0",
        isocurveU: "#c4e0ff",
        isocurveV: "#ffd0a8",
        gridMajor: "#8a8a8a",
        gridMinor: "#7a7a7a",
        axisX: "#ff6b6b",
        axisY: "#5cf08c",
        axisZ: "#6fb3ff",
        plane: "#ffe14d",
        datum: "#f27fd9",
        curve3d: "#deb5ff",
        selection: "#ffe14d",
        hover: "#4de1ff",
        error: "#ffb6da",
        warning: "#ffb061",
      },
    },
  },
  {
    key: "farbsicher",
    name: "Farbsicher",
    isDefault: false,
    highContrast: false,
    colourSafe: true,
    weights: { sketchUnder: 2, sketchFull: 2, sketchOver: 3.2, construction: 1.2, centre: 1.2, dimLine: 1.1, constraint: 1.3, projected: 1.4, bodyEdge: 1.5, silhouette: 1.1, hiddenEdge: 1.1, gridMajor: 1, gridMinor: 0.6, axisX: 1.6, axisY: 1.6, axisZ: 1.6, plane: 1, datum: 1.5, curve3d: 2.6, selection: 3.6, hover: 2.6, error: 3.6, isocurveU: 1, isocurveV: 1 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "5 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "10 4",
      axisZ: "2 4",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "6 3",
      error: "2 2",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.1, selection: 0.26, hover: 0.14, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#f4f5f7",
        surface: "#ffffff",
        surface2: "#ebedf0",
        line: "#d3d7dd",
        lineStrong: "#7b8491",
        text: "#14181d",
        muted: "#4f5864",
        primary: "#0072b2",
        onPrimary: "#ffffff",
        primarySoft: "#dcebf5",
        create: "#0072b2",
        onCreate: "#ffffff",
        destructive: "#b34a00",
        onDestructive: "#ffffff",
        cornerTab: "#b34a00",
        cornerTabHover: "#a54400",
        onCornerTab: "#ffffff",
        toggleOn: "#0072b2",
        toggleOff: "#b34a00",
        accent1: "#56b4e9",
        accent2: "#cc79a7",
        viewport: "#eceff3",
        viewport2: "#fafbfc",
        faceTop: "#eef1f5",
        faceLeft: "#cdd3db",
        faceRight: "#aab3be",
        sketchUnder: "#b8430a",
        sketchFull: "#0d7a52",
        sketchFullBlue: "#094ae1",
        fn: "#0072b2",
        sketchOver: "#5e2a8a",
        construction: "#5f6b7a",
        centre: "#a24d80",
        dimLine: "#2f4f6f",
        dimText: "#2f4f6f",
        constraint: "#4f5864",
        constraintAccent: "#a24d80",
        projected: "#004d3a",
        profileFill: "#0072b2",
        bodyEdge: "#1a1a1a",
        silhouette: "#1a1a1a",
        hiddenEdge: "#555e6b",
        isocurveU: "#0a56b5",
        isocurveV: "#8c3006",
        gridMajor: "#4c535c",
        gridMinor: "#59616c",
        axisX: "#b37c00",
        axisY: "#1a8ccb",
        axisZ: "#6a284d",
        plane: "#10557c",
        datum: "#b0229a",
        curve3d: "#b06a92",
        selection: "#10557c",
        hover: "#b37c00",
        error: "#7a1010",
        warning: "#7a5800",
      },
      dark: {
        bg: "#101317",
        surface: "#171b21",
        surface2: "#1f252d",
        line: "#2c333c",
        lineStrong: "#7d8896",
        text: "#eceff3",
        muted: "#a3adba",
        primary: "#56b4e9",
        onPrimary: "#04202f",
        primarySoft: "#14303f",
        create: "#56b4e9",
        onCreate: "#04202f",
        destructive: "#ff8a4d",
        onDestructive: "#2a1000",
        cornerTab: "#b34a00",
        cornerTabHover: "#c25000",
        onCornerTab: "#ffffff",
        toggleOn: "#56b4e9",
        toggleOff: "#ff8a4d",
        accent1: "#56b4e9",
        accent2: "#cc79a7",
        viewport: "#1a1f26",
        viewport2: "#12161b",
        faceTop: "#4a5666",
        faceLeft: "#3c4654",
        faceRight: "#2e3642",
        sketchUnder: "#e8742a",
        sketchFull: "#52ffc5",
        sketchFullBlue: "#4f81f8",
        fn: "#007cc2",
        sketchOver: "#d070ff",
        construction: "#9aa6b5",
        centre: "#e08fbd",
        dimLine: "#b9c4d2",
        dimText: "#b9c4d2",
        constraint: "#a3adba",
        constraintAccent: "#cc79a7",
        projected: "#1f9f7a",
        profileFill: "#56b4e9",
        bodyEdge: "#e6ebf0",
        silhouette: "#e6ebf0",
        hiddenEdge: "#a3b0c0",
        isocurveU: "#6fb1ff",
        isocurveV: "#ff9a4d",
        gridMajor: "#6b7888",
        gridMinor: "#6b7888",
        axisX: "#ffb81a",
        axisY: "#2f9bdc",
        axisZ: "#ba4b89",
        plane: "#88caef",
        datum: "#f27fd9",
        curve3d: "#d18bb2",
        selection: "#88caef",
        hover: "#f0e442",
        error: "#ffa07a",
        warning: "#f0b84a",
      },
    },
  },
  {
    key: "daemmerung",
    name: "Dämmerung",
    isDefault: false,
    highContrast: false,
    colourSafe: false,
    weights: { sketchUnder: 1.6, sketchFull: 1.6, sketchOver: 2.2, construction: 1.2, centre: 1.2, dimLine: 1.1, constraint: 1.3, projected: 1.4, bodyEdge: 1.5, silhouette: 1.1, hiddenEdge: 1.1, gridMajor: 1, gridMinor: 0.6, axisX: 1.6, axisY: 1.6, axisZ: 1.6, plane: 1, datum: 1.5, curve3d: 2.6, selection: 2.8, hover: 2.2, error: 3, isocurveU: 1, isocurveV: 1 },
    dashes: {
      sketchUnder: "",
      sketchFull: "",
      sketchOver: "",
      construction: "8 5",
      centre: "14 4 3 4",
      dimLine: "",
      constraint: "",
      projected: "1.5 4",
      bodyEdge: "",
      silhouette: "",
      hiddenEdge: "5 4",
      isocurveU: "",
      isocurveV: "",
      gridMajor: "",
      gridMinor: "",
      axisX: "",
      axisY: "",
      axisZ: "",
      plane: "",
      datum: "",
      curve3d: "",
      selection: "",
      hover: "",
      error: "",
    },
    viewport: viewportDesign,
    opacity: { plane: 0.1, selection: 0.2, hover: 0.14, ...sharedOpacity },
    tokens: {
      light: {
        bg: "#d5dbe5",
        surface: "#f2f5f9",
        surface2: "#e4e9f0",
        line: "#b8c1cf",
        lineStrong: "#5f6b80",
        text: "#1c2330",
        muted: "#46516a",
        primary: "#3c5a9e",
        onPrimary: "#f1f4fa",
        primarySoft: "#cdd7ea",
        create: "#2f6b60",
        onCreate: "#f1f4fa",
        destructive: "#a63a35",
        onDestructive: "#f8f1f0",
        cornerTab: "#a63a35",
        cornerTabHover: "#993531",
        onCornerTab: "#f8f1f0",
        toggleOn: "#2f7a52",
        toggleOff: "#a63a35",
        accent1: "#3c5a9e",
        accent2: "#6a58a8",
        viewport: "#cbd2de",
        viewport2: "#d8dee8",
        faceTop: "#dde2ea",
        faceLeft: "#b3bccb",
        faceRight: "#97a3b7",
        sketchUnder: "#9b413b",
        sketchFull: "#0f672f",
        sketchFullBlue: "#0949dc",
        fn: "#3c5a9e",
        sketchOver: "#b31924",
        construction: "#5c6880",
        centre: "#2f6b60",
        dimLine: "#5a4a98",
        dimText: "#5a4a98",
        constraint: "#46516a",
        constraintAccent: "#0e7377",
        projected: "#2f7a52",
        profileFill: "#3c5a9e",
        bodyEdge: "#232b3a",
        silhouette: "#232b3a",
        hiddenEdge: "#485367",
        isocurveU: "#084a9c",
        isocurveV: "#732805",
        gridMajor: "#3f4754",
        gridMinor: "#4a5362",
        axisX: "#a63a35",
        axisY: "#2f7a52",
        axisZ: "#3c5a9e",
        plane: "#3c5a9e",
        datum: "#b0229a",
        curve3d: "#5e5096",
        selection: "#3c5a9e",
        hover: "#8a5f10",
        error: "#a3205f",
        warning: "#744e05",
      },
      dark: {
        bg: "#080a10",
        surface: "#0e1118",
        surface2: "#151923",
        line: "#222836",
        lineStrong: "#5a6478",
        text: "#b9c1cf",
        muted: "#8b94a6",
        primary: "#7f9bd8",
        onPrimary: "#0a1020",
        primarySoft: "#161f36",
        create: "#6fb0a0",
        onCreate: "#07140f",
        destructive: "#d9807a",
        onDestructive: "#200806",
        cornerTab: "#ac4139",
        cornerTabHover: "#bb463e",
        onCornerTab: "#f8f1f0",
        toggleOn: "#69b38a",
        toggleOff: "#d9807a",
        accent1: "#7f9bd8",
        accent2: "#a99ad6",
        viewport: "#0c0f16",
        viewport2: "#07090e",
        faceTop: "#3a4254",
        faceLeft: "#2b3241",
        faceRight: "#1f2430",
        sketchUnder: "#d59590",
        sketchFull: "#3be378",
        sketchFullBlue: "#3b73f7",
        fn: "#4567b5",
        sketchOver: "#e06c6c",
        construction: "#7c8699",
        centre: "#5fa8a0",
        dimLine: "#a99ad6",
        dimText: "#a99ad6",
        constraint: "#8b94a6",
        constraintAccent: "#5ccfc6",
        projected: "#68b08a",
        profileFill: "#7f9bd8",
        bodyEdge: "#aeb8c8",
        silhouette: "#aeb8c8",
        hiddenEdge: "#838fa2",
        isocurveU: "#6fb1ff",
        isocurveV: "#ff9a4d",
        gridMajor: "#5d6980",
        gridMinor: "#5d6980",
        axisX: "#d9807a",
        axisY: "#68b08a",
        axisZ: "#6f90d0",
        plane: "#7f9bd8",
        datum: "#f27fd9",
        curve3d: "#aba0d5",
        selection: "#7f9bd8",
        hover: "#c9a86a",
        error: "#e0709a",
        warning: "#e3b455",
      },
    },
  },
];

const byKey = new Map<ThemeKey, Theme>(themes.map((t) => [t.key, t]));

export function isThemeKey(value: unknown): value is ThemeKey {
  return typeof value === "string" && byKey.has(value as ThemeKey);
}

export function isMode(value: unknown): value is Mode {
  return value === "light" || value === "dark";
}

export function getTheme(key: ThemeKey): Theme {
  const theme = byKey.get(key);
  if (!theme) throw new Error(`Unknown theme "${key}".`);
  return theme;
}
