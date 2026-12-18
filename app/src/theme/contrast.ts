// WCAG 2.x contrast maths and the list of text/background pairs that every theme has to meet in both modes.
import { symbolColours, type ColourTokenName, type Mode, type SymbolColourName, type Theme } from "./themes.ts";

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) throw new Error(`Not a #rrggbb colour: "${hex}".`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The share of the primary colour in the tint behind the active value field (index.css: --c-field-tint). */
export const FIELD_TINT_SHARE = 0.18;
/** The share of the error colour in the tint behind a wrong value field (index.css: --c-field-tint-error). */
export const FIELD_TINT_ERROR_SHARE = 0.12;

/** The share of the muted colour in the track of progress bars and rings (index.css: --c-progress-track). */
export const PROGRESS_TRACK_SHARE = 0.18;

/** The share of the primary colour in the ghost rectangle of the dock preview (screens/main/panels/PanelDock.tsx: bg-primary/[0.15]). */
export const DOCK_TINT_SHARE = 0.15;

/** The share of the primary colour in the mark of a parameter name inside a formula (index.css: --c-usage-mark = primary 75 % over the text colour). */
export const USAGE_MARK_SHARE = 0.75;

/** The dimming of the live helper's hints (index.css: --hint-veil, rgb(6 14 22 / 0.58)) as a colour and its share. */
export const HINT_VEIL = { colour: "#060e16", share: 0.58 } as const;

/** A colour of the page as it looks under the dimming of the hints. */
export function dimmedByHint(colour: string): string {
  return mixOverSurface(HINT_VEIL.colour, colour, HINT_VEIL.share);
}

/** A colour mixed over the surface as index.css's color-mix does it (srgb, rounded per channel). */
export function mixOverSurface(colour: string, surface: string, share: number): string {
  const [pr, pg, pb] = parseHex(colour);
  const [sr, sg, sb] = parseHex(surface);
  const mix = (a: number, b: number) => Math.round(a * share + b * (1 - share));
  return `#${[mix(pr, sr), mix(pg, sg), mix(pb, sb)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export type PairKind = "text" | "brand" | "ui" | "line";

/** Colours that are mixed in the stylesheet, not stored in a theme: the tints behind the value field (index.css). */
export type DerivedColourName = "fieldTint" | "fieldTintError" | "progressTrack" | "dockTint" | "dockTintView" | "usageMark";

/** Foreground: a theme token, a derived tint, or a fixed brand colour per mode (the wordmark). */
export type PairColour = ColourTokenName | DerivedColourName | { fixed: Record<Mode, string> };

export interface ContrastPair {
  id: string;
  label: string;
  kind: PairKind;
  fg: PairColour;
  /** The worst of these backgrounds counts. */
  bgs: readonly (ColourTokenName | DerivedColourName)[];
}

function resolveColour(tokens: Theme["tokens"][Mode], name: ColourTokenName | DerivedColourName): string {
  if (name === "fieldTint") return mixOverSurface(tokens.primary, tokens.surface, FIELD_TINT_SHARE);
  if (name === "fieldTintError") return mixOverSurface(tokens.error, tokens.surface, FIELD_TINT_ERROR_SHARE);
  // The accent pulled toward the text colour (mixed over the text colour, not over the surface).
  if (name === "usageMark") return mixOverSurface(tokens.primary, tokens.text, USAGE_MARK_SHARE);
  if (name === "progressTrack") return mixOverSurface(tokens.muted, tokens.surface, PROGRESS_TRACK_SHARE);
  // The ghost rectangle lies over a panel (surface) or over the 3D view (its lighter end, viewport).
  if (name === "dockTint") return mixOverSurface(tokens.primary, tokens.surface, DOCK_TINT_SHARE);
  if (name === "dockTintView") return mixOverSurface(tokens.primary, tokens.viewport, DOCK_TINT_SHARE);
  return tokens[name];
}

/** Minimum ratio per kind: normal themes, and the High contrast theme. */
export const contrastTargets: Record<PairKind, { normal: number; high: number }> = {
  text: { normal: 4.5, high: 7 },
  brand: { normal: 4.5, high: 7 },
  ui: { normal: 3, high: 4.5 },
  line: { normal: 3, high: 4.5 },
};

/** A fixed symbol colour (themes.ts, symbolColours) as the foreground of a pair. */
const symbolColour = (name: SymbolColourName): PairColour => ({ fixed: { light: symbolColours.light[name], dark: symbolColours.dark[name] } });

const view: readonly ColourTokenName[] = ["viewport", "viewport2"];
const bodyFaces: readonly ColourTokenName[] = ["faceTop", "faceLeft", "faceRight"];

export const contrastPairs: readonly ContrastPair[] = [
  { id: "t1", label: "Text on background", kind: "text", fg: "text", bgs: ["bg"] },
  { id: "t2", label: "Text on surface", kind: "text", fg: "text", bgs: ["surface"] },
  { id: "t3", label: "Text on surface 2", kind: "text", fg: "text", bgs: ["surface2"] },
  { id: "t4", label: "Text on selected surface", kind: "text", fg: "text", bgs: ["primarySoft"] },
  { id: "t5", label: "Muted text on background", kind: "text", fg: "muted", bgs: ["bg"] },
  { id: "t6", label: "Muted text on surface", kind: "text", fg: "muted", bgs: ["surface"] },
  { id: "t7", label: "Muted text on surface 2", kind: "text", fg: "muted", bgs: ["surface2"] },
  { id: "t8", label: "Primary colour as text on surface", kind: "text", fg: "primary", bgs: ["surface"] },
  { id: "t9", label: "Muted text on selected surface (error code in the hint of the update slot)", kind: "text", fg: "muted", bgs: ["primarySoft"] },
  { id: "t10", label: "Text on primary button", kind: "text", fg: "onPrimary", bgs: ["primary"] },
  { id: "t11", label: "Text on create button", kind: "text", fg: "onCreate", bgs: ["create"] },
  { id: "t12", label: "Create colour as text on surface", kind: "text", fg: "create", bgs: ["surface"] },
  { id: "t13", label: "Destructive colour as text on surface", kind: "text", fg: "destructive", bgs: ["surface"] },
  { id: "t14", label: "Text on destructive button", kind: "text", fg: "onDestructive", bgs: ["destructive"] },
  // The corner action of windows, dialogs and cards (ui/CornerTabFrame.tsx): its symbol on the fill, at rest and under the pointer, and the fill against the window.
  { id: "t30", label: "Symbol of the corner tab on its fill, at rest and under the pointer", kind: "text", fg: "onCornerTab", bgs: ["cornerTab", "cornerTabHover"] },
  { id: "u26", label: "Corner tab on the window", kind: "ui", fg: "cornerTab", bgs: ["surface"] },
  { id: "u27", label: "Corner tab under the pointer on the window", kind: "ui", fg: "cornerTabHover", bgs: ["surface"] },
  { id: "t15", label: "Text in the view", kind: "text", fg: "text", bgs: view },
  { id: "t16", label: "Muted text in the view", kind: "text", fg: "muted", bgs: view },
  // The panel "Wird benutzt von" of the parameter dialog: the marked parameter name inside a formula on the panel (surface), on an entry under the pointer (surface 2) and on a chosen table row (selected surface).
  { id: "t29", label: "Parameter name marked in a formula of the usage panel (primary pulled toward the text colour) on the surface, its hover surface and the selected surface", kind: "text", fg: "usageMark", bgs: ["surface", "surface2", "primarySoft"] },
  { id: "t18", label: "Error colour as text on surface (status bar)", kind: "text", fg: "error", bgs: ["surface"] },
  { id: "t17", label: "Dimension text in the view", kind: "text", fg: "dimText", bgs: view },
  { id: "t19", label: "Dimension text on its value label (surface)", kind: "text", fg: "dimText", bgs: ["surface"] },
  // The value fields at the geometry: the filled label ("Etikett") and the text on the dimension line.
  { id: "t20", label: "Value label, grey (follows the pointer): text on the muted fill", kind: "text", fg: "surface", bgs: ["muted"] },
  { id: "t21", label: "Value label, red (wrong value): text on the error fill", kind: "text", fg: "surface", bgs: ["error"] },
  { id: "t22", label: "Message under a value (error colour) in the view", kind: "text", fg: "error", bgs: view },
  { id: "t23", label: "Value label, selected text: primary on the on-primary colour", kind: "text", fg: "primary", bgs: ["onPrimary"] },
  { id: "u8", label: "Live dimension line and the frame of the active value field (primary) in the view", kind: "ui", fg: "primary", bgs: view },
  // The active and the wrong value field: a tint with a frame all round. Selected text inside them is on-primary on primary (t10) and surface on error (t21).
  { id: "t24", label: "Value field, active: text on the primary tint", kind: "text", fg: "text", bgs: ["fieldTint"] },
  { id: "t25", label: "Value field, wrong value: error text on the error tint", kind: "text", fg: "error", bgs: ["fieldTintError"] },
  { id: "u9", label: "Value field, active: primary frame on the primary tint", kind: "ui", fg: "primary", bgs: ["fieldTint"] },
  { id: "u11", label: "Value field, editable but not active: neutral (muted) frame in the view and on the surface; its text is t2", kind: "ui", fg: "muted", bgs: [...view, "surface"] },
  { id: "u10", label: "Value field, wrong value: error frame in the view and on the error tint", kind: "ui", fg: "error", bgs: [...view, "fieldTintError"] },
  {
    id: "m1",
    label: 'Wordmark "Half" on title bar',
    kind: "brand",
    fg: { fixed: { light: "#16476e", dark: "#ffffff" } },
    bgs: ["surface"],
  },
  {
    id: "m2",
    label: 'Wordmark "Cube" on title bar',
    kind: "brand",
    fg: { fixed: { light: "#1f75ae", dark: "#4cd1e0" } },
    bgs: ["surface"],
  },
  { id: "u1", label: "Input border on surface", kind: "ui", fg: "lineStrong", bgs: ["surface"] },
  // The context badge (ContextBar.tsx) floats over the 3D view with its own surface (bg-surface), frame (border-muted), words (text, muted) and marks (primary).
  // Its boundary against the view is the frame (u17); the fill itself only differs slightly from the view and carries no boundary of its own. On its surface:
  // the frame (u24), the words (t27, t28) and the accent strip and the pencil of a sketch (primary, t8 and u5 hold that for the surface at large; u25 names it).
  // The solo tag of a single shown view has the same frame and fill.
  { id: "u17", label: "Frame of the context badge over the view: muted line on the view", kind: "ui", fg: "muted", bgs: view },
  { id: "u24", label: "Context badge: its frame (muted line) on its own surface", kind: "ui", fg: "muted", bgs: ["surface"] },
  { id: "t27", label: "Context badge: its words (the text colour) on its own surface", kind: "text", fg: "text", bgs: ["surface"] },
  { id: "t28", label: "Context badge: its muted words (label, plane, icons) on its own surface", kind: "text", fg: "muted", bgs: ["surface"] },
  { id: "u25", label: "Context badge: its accent strip and the sketch pencil (primary) on its own surface", kind: "ui", fg: "primary", bgs: ["surface"] },
  // The live helper (help/HintsLayer.tsx): the frame round a control stands on whatever the control sits on (a toolbar, a panel, the view, a selected or hovered surface); the
  // card has its accent stroke (u31, the same primary on the card's surface) and its step count (t6). Against the dimmed page the frame and the card are held in
  // tests/unit/help/live-helper-contrast.test.ts, because what stands out from the dimming differs by mode (the surface in light, the primary and the strong line in dark).
  { id: "u30", label: "Live helper: the frame round a control (primary) next to the control's own surface, background and the view", kind: "ui", fg: "primary", bgs: ["surface", "surface2", "bg", "primarySoft", ...view] },
  { id: "u31", label: "Live helper: the accent stroke of the card and the mark of the current step (primary) on the card", kind: "ui", fg: "primary", bgs: ["surface"] },
  { id: "u2", label: "Primary on selected surface", kind: "ui", fg: "primary", bgs: ["primarySoft"] },
  { id: "u3", label: "Toggle on, on surface", kind: "ui", fg: "toggleOn", bgs: ["surface"] },
  { id: "u4", label: "Toggle off, on surface", kind: "ui", fg: "toggleOff", bgs: ["surface"] },
  {
    id: "u5",
    label: "Primary (selection line, focus) on surface and background",
    kind: "ui",
    fg: "primary",
    bgs: ["surface", "bg"],
  },
  { id: "u6", label: "Function icon accent on toolbar, background and selected surface", kind: "ui", fg: "fn", bgs: ["surface", "bg", "primarySoft"] },
  // The update views (title bar dot, update slot, update window): marks in the primary, destructive and toggle colours on the surfaces they sit on.
  { id: "u12", label: "Update dot and ring (primary) on the title bar, its hover surface and the tinted update slot", kind: "ui", fg: "primary", bgs: ["surface", "surface2", "primarySoft"] },
  { id: "u13", label: "Update warning triangle (destructive) on the title bar, its hover surface and the tinted update slot", kind: "ui", fg: "destructive", bgs: ["surface", "surface2", "primarySoft"] },
  { id: "u14", label: "Progress arc and bar (primary) on their track (muted over the surface)", kind: "ui", fg: "primary", bgs: ["progressTrack"] },
  { id: "u15", label: "Progress bar 'ready' (toggle on) on its track, the check 'up to date' on the slot card", kind: "ui", fg: "toggleOn", bgs: ["progressTrack", "surface2", "primarySoft"] },
  { id: "u16", label: "Warning icon of the restart dialog (the warning colour) on the surface", kind: "ui", fg: "warning", bgs: ["surface"] },
  // The warning colour (a step built with a remark): the triangle and the accent line of the notice card, the mark in the tree and the timeline, and the
  // words that name it in a hint; in the view it is the border of a partly fixed constraint badge. Held to the text ratio (4.5, 7 in High contrast) on every surface they sit on, which also covers the 3:1 of the marks.
  { id: "t26", label: "Warning colour as text and mark on the surface, the background, the hover surface, the selected surface and in the view", kind: "text", fg: "warning", bgs: ["surface", "bg", "surface2", "primarySoft", ...view] },
  // The symbols with fixed colours of their own, on the toolbar, its hover and selected surfaces and the background: the shared strip of the overlap symbol,
  // and the rims that keep the paint dabs of the appearance symbol visible (the dab fills themselves are told apart by lightness, see the symbol test).
  { id: "u18", label: "Overlap strip of the overlap symbol on the toolbar, its hover and selected surfaces and the background", kind: "ui", fg: symbolColour("overlap"), bgs: ["surface", "surface2", "bg", "primarySoft"] },
  { id: "u19", label: "Rim of the red paint dab on the toolbar, its hover and selected surfaces and the background", kind: "ui", fg: symbolColour("palRedRim"), bgs: ["surface", "surface2", "bg", "primarySoft"] },
  { id: "u20", label: "Rim of the yellow paint dab on the toolbar, its hover and selected surfaces and the background", kind: "ui", fg: symbolColour("palYellowRim"), bgs: ["surface", "surface2", "bg", "primarySoft"] },
  { id: "u21", label: "Rim of the green paint dab on the toolbar, its hover and selected surfaces and the background", kind: "ui", fg: symbolColour("palGreenRim"), bgs: ["surface", "surface2", "bg", "primarySoft"] },
  { id: "u22", label: "Rim of the blue paint dab on the toolbar, its hover and selected surfaces and the background", kind: "ui", fg: symbolColour("palBlueRim"), bgs: ["surface", "surface2", "bg", "primarySoft"] },
  { id: "u7", label: "Failed-step icon on the tree band and surface", kind: "ui", fg: "error", bgs: ["surface", "primarySoft", "surface2"] },
  // The drop preview while a panel is dragged: the ghost rectangle's frame and the edge line on their primary tint over a panel and over
  // the view; the lit compass symbol (primary on the selected surface) is u2, the pale ones (the strong line on the surface) u1, the size label t2 and u5.
  { id: "u23", label: "Dock preview: primary frame of the ghost rectangle on its tint over a panel and over the view", kind: "ui", fg: "primary", bgs: ["dockTint", "dockTintView", "viewport2"] },
  { id: "l1", label: "Sketch line, under-constrained", kind: "line", fg: "sketchUnder", bgs: view },
  { id: "l2", label: "Sketch line, fully constrained", kind: "line", fg: "sketchFull", bgs: view },
  { id: "l2b", label: "Sketch line, fully constrained, blue (setting)", kind: "line", fg: "sketchFullBlue", bgs: view },
  { id: "l3", label: "Sketch line, over-constrained", kind: "line", fg: "sketchOver", bgs: view },
  { id: "l4", label: "Construction line", kind: "line", fg: "construction", bgs: view },
  { id: "l5", label: "Centre line", kind: "line", fg: "centre", bgs: view },
  { id: "l6", label: "Dimension line", kind: "line", fg: "dimLine", bgs: view },
  { id: "l7", label: "Constraint symbols", kind: "line", fg: "constraint", bgs: view },
  // The accent of the constraint symbols (the identifying part of each symbol): in the toolbar (its surface, the hover surface of a button and the selected one) and in the view at the geometry.
  { id: "l27", label: "Constraint symbol accent in the view, on the toolbar and its buttons", kind: "line", fg: "constraintAccent", bgs: [...view, "surface", "surface2", "primarySoft"] },
  { id: "l8", label: "Projected geometry", kind: "line", fg: "projected", bgs: view },
  { id: "l9", label: "Body edges", kind: "line", fg: "bodyEdge", bgs: [...view, ...bodyFaces] },
  { id: "l10", label: "Silhouette edges", kind: "line", fg: "silhouette", bgs: [...view, ...bodyFaces] },
  { id: "l11", label: "Hidden edges", kind: "line", fg: "hiddenEdge", bgs: [...view, ...bodyFaces] },
  // The isocurves lie on the faces of bodies, so they are held to the face colours as well as the view.
  { id: "l29", label: "Isocurves along u", kind: "line", fg: "isocurveU", bgs: [...view, ...bodyFaces] },
  { id: "l30", label: "Isocurves along v", kind: "line", fg: "isocurveV", bgs: [...view, ...bodyFaces] },
  { id: "l12", label: "Grid, major lines", kind: "line", fg: "gridMajor", bgs: view },
  { id: "l13", label: "Grid, minor lines", kind: "line", fg: "gridMinor", bgs: view },
  { id: "l14", label: "Axis X", kind: "line", fg: "axisX", bgs: view },
  { id: "l15", label: "Axis Y", kind: "line", fg: "axisY", bgs: view },
  { id: "l16", label: "Axis Z", kind: "line", fg: "axisZ", bgs: view },
  { id: "l17", label: "Origin plane outline", kind: "line", fg: "plane", bgs: view },
  // Construction planes, axes and points in their own colour, drawn over the view; hover and selection take their own colours (l18, l19).
  { id: "l28", label: "Construction geometry (own colour)", kind: "line", fg: "datum", bgs: view },
  // The 3D curves lie in space over the view, on a halo of the view colour.
  { id: "l31", label: "3D curve", kind: "line", fg: "curve3d", bgs: view },
  { id: "l18", label: "Selection highlight", kind: "line", fg: "selection", bgs: [...view, "faceLeft"] },
  { id: "l19", label: "Hover highlight", kind: "line", fg: "hover", bgs: [...view, "faceTop"] },
  { id: "l20", label: "Error", kind: "line", fg: "error", bgs: [...view, "faceTop", "faceLeft"] },
  { id: "l21", label: "Dimension label border on surface", kind: "line", fg: "dimLine", bgs: ["surface"] },
  { id: "l22", label: "Sketch state sample in the palette: under-constrained", kind: "line", fg: "sketchUnder", bgs: ["surface"] },
  { id: "l23", label: "Sketch state sample in the palette: fully constrained", kind: "line", fg: "sketchFull", bgs: ["surface"] },
  { id: "l24", label: "Sketch state sample in the palette: fully constrained, blue", kind: "line", fg: "sketchFullBlue", bgs: ["surface"] },
  { id: "l25", label: "Sketch state sample in the palette: over-constrained", kind: "line", fg: "sketchOver", bgs: ["surface"] },
  { id: "l26", label: "Sketch square pointer (the text colour) in the view", kind: "line", fg: "text", bgs: view },
];

export interface PairResult {
  pair: ContrastPair;
  ratio: number;
  worstBg: ColourTokenName | DerivedColourName;
  target: number;
  pass: boolean;
}

export function evaluatePairs(theme: Theme, mode: Mode): PairResult[] {
  const tokens = theme.tokens[mode];
  return contrastPairs.map((pair) => {
    const fg = typeof pair.fg === "string" ? resolveColour(tokens, pair.fg) : pair.fg.fixed[mode];
    const first = pair.bgs[0];
    if (!first) throw new Error(`Pair ${pair.id} has no background.`);
    let worst = { ratio: Infinity, bg: first };
    for (const bg of pair.bgs) {
      const ratio = contrastRatio(fg, resolveColour(tokens, bg));
      if (ratio < worst.ratio) worst = { ratio, bg };
    }
    const target = contrastTargets[pair.kind][theme.highContrast ? "high" : "normal"];
    return { pair, ratio: worst.ratio, worstBg: worst.bg, target, pass: worst.ratio >= target };
  });
}
