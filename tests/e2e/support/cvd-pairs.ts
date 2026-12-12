// The colour pairs of a theme that must stay apart for people with a colour vision deficiency, taken from the real tokens and the real helpers that
// the program colours from (never copied values), for the check of the theme "Farbsicher" (tests/unit/theme/cvd-pairs.test.ts, report
// intern/recherche/farbsicher-simulation.md). A pair is two colours that are seen next to each other or one for the other in the same place, and
// that mean different things; the colour difference after the simulation (cvd.ts) says whether the meaning survives.
import { RADIUS_STOPS, DRAFT_COLOURS } from "../../../app/src/theme/analysis-scales.ts";
import { ACCESSIBILITY_COLOURS, COLOUR_SCALES, ZEBRA_DARK, ZEBRA_LIGHT } from "../../../app/src/theme/analysis-colours.ts";
import { groupColours } from "../../../app/src/theme/group-colours.ts";
import { getTheme, type ColourTokenName, type LineTypeName, type Mode, type ThemeKey } from "../../../app/src/theme/themes.ts";
import { capFills } from "../../../app/src/viewport/analysis-style.ts";
import { discColours } from "../../../app/src/viewport/navigator-model.ts";
import { bandColour, blend } from "../../../app/src/viewport/sketch/band-colour.ts";
import { blendOver, chooseTint, TINT_RULES } from "../../../app/src/viewport/selection-tint.ts";
import { deltaE, deltaESimulated, deficiencies, pairRow, type PairRow } from "./cvd.ts";

interface Side {
  token: string;
  hex: string;
}

/** The second cue (stroke pattern or weight) a line pair has in a theme, in words; "" when both lines look alike apart from the colour. */
function lineCue(themeKey: ThemeKey, a: LineTypeName, b: LineTypeName): string {
  const t = getTheme(themeKey);
  const parts: string[] = [];
  if (t.dashes[a] !== t.dashes[b]) parts.push(`dash "${t.dashes[a] || "solid"}" / "${t.dashes[b] || "solid"}"`);
  if (t.weights[a] !== t.weights[b]) parts.push(`weight ${t.weights[a]} / ${t.weights[b]} px`);
  return parts.join(", ");
}

export function pairsOf(themeKey: ThemeKey, mode: Mode): PairRow[] {
  const theme = getTheme(themeKey);
  const t = theme.tokens[mode];
  const tok = (name: ColourTokenName): Side => ({ token: name, hex: t[name] });
  const rows: PairRow[] = [];
  const line = (group: string, label: string, a: ColourTokenName, b: ColourTokenName, cue?: string): void => {
    const cues = cue ?? (a in theme.weights && b in theme.weights ? lineCue(themeKey, a as LineTypeName, b as LineTypeName) : "");
    rows.push(pairRow(group, label, tok(a), tok(b), cues));
  };

  // ---- sketch states (lines) ---------------------------------------------------------------------------------------------------------------
  const S = "Skizze: Zustand der Linien";
  line(S, "unterbestimmt / voll bestimmt", "sketchUnder", "sketchFull");
  line(S, "unterbestimmt / überbestimmt", "sketchUnder", "sketchOver");
  line(S, "voll bestimmt / überbestimmt", "sketchFull", "sketchOver");
  line(S, "unterbestimmt / voll bestimmt (Option blau)", "sketchUnder", "sketchFullBlue");
  line(S, "voll bestimmt (blau) / überbestimmt", "sketchFullBlue", "sketchOver");

  // ---- sketch area highlight (fill 25 %, band 34 %, blended over the view colour as the design values say) -----------------------------------
  const F = "Skizze: Fläche und Band";
  const ground = t.viewport;
  const fill = (hex: string): Side => ({ token: "fill", hex: blend(hex, ground, theme.opacity.sketchFill) });
  const bandOf = (line: ColourTokenName): string => blend(bandColour(t[line], [t.viewport, t.viewport2], theme.highContrast, theme.opacity.sketchBand), ground, theme.opacity.sketchBand);
  rows.push(pairRow(F, "Vollfläche unterbestimmt / voll bestimmt", { ...fill(t.sketchUnder), token: "sketchUnder 25 %" }, { ...fill(t.sketchFull), token: "sketchFull 25 %" }, "Linie darum"));
  rows.push(pairRow(F, "Vollfläche unterbestimmt / voll bestimmt (blau)", { ...fill(t.sketchUnder), token: "sketchUnder 25 %" }, { ...fill(t.sketchFullBlue), token: "sketchFullBlue 25 %" }, "Linie darum"));
  rows.push(pairRow(F, "Band unterbestimmt / voll bestimmt", { token: "Band unter", hex: bandOf("sketchUnder") }, { token: "Band voll", hex: bandOf("sketchFull") }, "Linie darum"));
  rows.push(pairRow(F, "Band unterbestimmt / voll bestimmt (blau)", { token: "Band unter", hex: bandOf("sketchUnder") }, { token: "Band blau", hex: bandOf("sketchFullBlue") }, "Linie darum"));

  // ---- things drawn beside the sketch lines ----------------------------------------------------------------------------------------------
  const N = "Skizze: Nachbarn der Zustandslinien";
  line(N, "projiziert / voll bestimmt", "projected", "sketchFull");
  line(N, "projiziert / unterbestimmt", "projected", "sketchUnder");
  line(N, "Mittellinie / Hilfslinie", "centre", "construction");
  line(N, "Hilfslinie / unterbestimmt", "construction", "sketchUnder");
  line(N, "Hilfslinie / voll bestimmt", "construction", "sketchFull");
  line(N, "Maßlinie / unterbestimmt", "dimLine", "sketchUnder", "Maßlinie dünn, mit Pfeilen und Zahl");
  line(N, "Maßlinie / voll bestimmt", "dimLine", "sketchFull", "Maßlinie dünn, mit Pfeilen und Zahl");
  line(N, "Abhängigkeits-Akzent / neutrales Symbol", "constraintAccent", "constraint", "Form des Symbols");
  line(N, "Abhängigkeits-Akzent / unterbestimmt", "constraintAccent", "sketchUnder", "Symbol statt Linie");
  line(N, "Abhängigkeits-Akzent / voll bestimmt", "constraintAccent", "sketchFull", "Symbol statt Linie");

  // ---- selection, hover and the sketch states -----------------------------------------------------------------------------------------------
  const A = "Auswahl, Überfahren und Zustände";
  line(A, "Auswahl / Überfahren", "selection", "hover");
  line(A, "Auswahl / unterbestimmt", "selection", "sketchUnder");
  line(A, "Auswahl / voll bestimmt", "selection", "sketchFull");
  line(A, "Auswahl / überbestimmt", "selection", "sketchOver");
  line(A, "Überfahren / unterbestimmt", "hover", "sketchUnder");
  line(A, "Überfahren / voll bestimmt", "hover", "sketchFull");
  line(A, "Überfahren / überbestimmt", "hover", "sketchOver");
  line(A, "Überfahren / voll bestimmt (blau)", "hover", "sketchFullBlue");
  line(A, "Auswahl / Ebene", "selection", "plane");
  line(A, "Überfahren / Achse X", "hover", "axisX", "Gestrichelt nur beim Überfahren");
  line(A, "Auswahl / Achse X", "selection", "axisX");
  line(A, "Auswahl / Achse Y", "selection", "axisY");
  line(A, "Auswahl / Achse Z", "selection", "axisZ");
  line(A, "Auswahl / projiziert", "selection", "projected");

  // ---- selection and hover on a body face (the tint the view really chooses per face) ---------------------------------------------------------
  const B = "Auswahl auf Körperflächen";
  for (const face of ["faceTop", "faceLeft", "faceRight"] as const) {
    const sel = chooseTint(t.selection, theme.opacity.selection, t[face], 0, TINT_RULES.selection, true);
    const hov = chooseTint(t.hover, theme.opacity.hover, t[face], 0, TINT_RULES.hover, true);
    const selected = blendOver(t[face], sel.color, sel.opacity);
    const hovered = blendOver(t[face], hov.color, hov.opacity);
    rows.push(pairRow(B, `${face}: gewählt / unberührt`, { token: `${face} + Auswahl`, hex: selected }, { token: face, hex: t[face] }, "Rand der Fläche (selection)"));
    rows.push(pairRow(B, `${face}: überfahren / unberührt`, { token: `${face} + Überfahren`, hex: hovered }, { token: face, hex: t[face] }, "Rand der Fläche (hover)"));
    rows.push(pairRow(B, `${face}: gewählt / überfahren`, { token: `${face} + Auswahl`, hex: selected }, { token: `${face} + Überfahren`, hex: hovered }, "Rand, Strichart"));
  }

  // ---- axes and the navigator ---------------------------------------------------------------------------------------------------------------------
  const X = "Achsen und Navigator";
  line(X, "Achse X / Y", "axisX", "axisY");
  line(X, "Achse X / Z", "axisX", "axisZ");
  line(X, "Achse Y / Z", "axisY", "axisZ");
  const disc = (axis: "axisX" | "axisY" | "axisZ"): Side => ({ token: `Scheibe ${axis}`, hex: discColours(t[axis], t.surface, t.text, theme.highContrast).fill });
  rows.push(pairRow(X, "Navigator-Scheibe X / Y", disc("axisX"), disc("axisY"), "Buchstabe auf der Scheibe"));
  rows.push(pairRow(X, "Navigator-Scheibe X / Z", disc("axisX"), disc("axisZ"), "Buchstabe auf der Scheibe"));
  rows.push(pairRow(X, "Navigator-Scheibe Y / Z", disc("axisY"), disc("axisZ"), "Buchstabe auf der Scheibe"));

  // ---- the program's own controls -----------------------------------------------------------------------------------------------------------------------
  const U = "Bedienung: Schalter, Fehler, Warnung";
  rows.push(pairRow(U, "Schalter an / aus", tok("toggleOn"), tok("toggleOff"), "Stellung des Schalters"));
  rows.push(pairRow(U, "Anlegen / Löschen (Schaltflächen)", tok("create"), tok("destructive"), "Beschriftung"));
  rows.push(pairRow(U, "Fehler / Warnung", tok("error"), tok("warning"), "Symbol und Wort"));
  rows.push(pairRow(U, "Fehler / Löschen", tok("error"), tok("destructive"), "Symbol und Wort"));
  rows.push(pairRow(U, "Warnung / Überfahren", tok("warning"), tok("hover")));
  rows.push(pairRow(U, "Fehler / überbestimmt", tok("error"), tok("sketchOver"), "Fehlerlinie gestrichelt \"2 2\" (nur Farbsicher)"));
  line(U, "Iso-Kurve U / V", "isocurveU", "isocurveV");
  line(U, "Konstruktion (datum) / Mittellinie", "datum", "centre");
  line(U, "Konstruktion (datum) / Achse Z", "datum", "axisZ");

  // ---- the analysis displays: fixed colours, the same in every theme ------------------------------------------------------------------------------
  const D = "Analyse (in jedem Thema gleich)";
  const d = COLOUR_SCALES.diverging;
  const stop = (i: number, scale: typeof d = d): Side => ({ token: `Stufe ${scale[i]!.at}`, hex: scale[i]!.colour });
  rows.push(pairRow(D, "Krümmung vorzeichenbehaftet: Ende warm / Ende kühl", stop(0), stop(6), "Farbleiste mit Zahlen"));
  rows.push(pairRow(D, "Krümmung vorzeichenbehaftet: 0,2 / 0,8", stop(1), stop(5), "Farbleiste mit Zahlen"));
  rows.push(pairRow(D, "Krümmung vorzeichenbehaftet: 0,38 / 0,62", stop(2), stop(4), "Farbleiste mit Zahlen"));
  rows.push(pairRow(D, "Krümmung vorzeichenbehaftet: warm 0,38 / neutral 0,5", stop(2), stop(3), "Farbleiste mit Zahlen"));
  rows.push(pairRow(D, "Krümmung vorzeichenbehaftet: kühl 0,62 / neutral 0,5", stop(4), stop(3), "Farbleiste mit Zahlen"));
  const q = COLOUR_SCALES.sequential;
  for (let i = 0; i < q.length - 1; i++) rows.push(pairRow(D, `Krümmung Maximum: Stufe ${q[i]!.at} / ${q[i + 1]!.at}`, stop(i, q), stop(i + 1, q), "Helligkeit steigt"));
  rows.push(pairRow(D, "Formschräge: gegen / zu wenig", { token: "against", hex: DRAFT_COLOURS.against }, { token: "short", hex: DRAFT_COLOURS.short }, "Legende mit Winkeln"));
  rows.push(pairRow(D, "Formschräge: zu wenig / genug", { token: "short", hex: DRAFT_COLOURS.short }, { token: "enough", hex: DRAFT_COLOURS.enough }, "Legende mit Winkeln"));
  rows.push(pairRow(D, "Formschräge: gegen / genug", { token: "against", hex: DRAFT_COLOURS.against }, { token: "enough", hex: DRAFT_COLOURS.enough }, "Legende mit Winkeln"));
  rows.push(pairRow(D, "Erreichbarkeit: verdeckt / frei", { token: "covered", hex: ACCESSIBILITY_COLOURS.covered }, { token: "free", hex: ACCESSIBILITY_COLOURS.free }, "Legende"));
  for (let i = 0; i < RADIUS_STOPS.length - 1; i++) {
    rows.push(pairRow(D, `Mindestradius: Stufe ${RADIUS_STOPS[i]!.at} / ${RADIUS_STOPS[i + 1]!.at}`, { token: `Stufe ${RADIUS_STOPS[i]!.at}`, hex: RADIUS_STOPS[i]!.colour }, { token: `Stufe ${RADIUS_STOPS[i + 1]!.at}`, hex: RADIUS_STOPS[i + 1]!.colour }, "Helligkeit steigt"));
  }
  rows.push(pairRow(D, "Zebra: hell / dunkel", { token: "zebraLight", hex: ZEBRA_LIGHT }, { token: "zebraDark", hex: ZEBRA_DARK }, "Streifen"));

  // ---- things told apart by number or position, per theme and mode ------------------------------------------------------------------------
  const G = "Gruppen und Schnitt (je Thema)";
  const groups = groupColours(themeKey, mode);
  let worst: PairRow | null = null;
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const row = pairRow(G, `Flächengruppen: Farbe ${i + 1} / ${j + 1} (schlechtestes Paar)`, { token: `Gruppe ${i + 1}`, hex: groups[i]! }, { token: `Gruppe ${j + 1}`, hex: groups[j]! }, "Nummer neben der Farbe");
      if (!worst || row.worst < worst.worst) worst = row;
    }
  }
  if (worst) rows.push(worst);
  const [capA, capB] = capFills(themeKey, mode);
  rows.push(pairRow(G, "Schnitt: erste / zweite Körperfarbe", { token: "cap 1", hex: capA }, { token: "cap 2", hex: capB }, "Schraffur, Körpername"));

  return rows;
}

/** A short summary of a list of pairs: the number below the threshold per deficiency and the worst row. */
export function summarise(rows: readonly PairRow[], threshold: number): { pairs: number; below: Record<"protan" | "deutan" | "tritan" | "any", number>; worstRow: PairRow } {
  const below = { protan: 0, deutan: 0, tritan: 0, any: 0 };
  for (const r of rows) {
    for (const k of deficiencies) if (r[k] < threshold) below[k]++;
    if (r.worst < threshold) below.any++;
  }
  return { pairs: rows.length, below, worstRow: rows.reduce((w, r) => (r.worst < w.worst ? r : w)) };
}

export { deltaE, deltaESimulated };
