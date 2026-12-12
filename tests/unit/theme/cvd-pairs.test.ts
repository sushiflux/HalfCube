// Colour vision deficiency (CVD) check of the colour themes, at the level of the colour values (the pictures of the real window are made by
// tests/e2e/specs/cvd-shots.spec.ts). Three parts:
//   1. the simulation and the colour difference are right (CIEDE2000 against the supplementary test data of Sharma et al. 2005; the matrices of Machado
//      et al. 2009 keep greys grey and match the values Chromium's emulation uses);
//   2. the pairs that must stay apart in the theme "Farbsicher" do, for the pairs where the theme promises it (the three sketch states, the axes and the
//      navigator discs, the toggles, selection against hover), and are clearly better than in "Präzision";
//   3. with HALFCUBE_CVD_SHOTS set, the full table of every pair is written to _build/cvd (pairs.json, pairs.md) for intern/recherche/farbsicher-simulation.md.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { achromat, CHROMIUM_VALUES, deficiencies, deltaE2000Lab, deltaE, HARD_TO_TELL, MACHADO, simulate, simulateRgb, parseHex, type Lab, type PairRow } from "../../e2e/support/cvd.ts";
import { pairsOf, summarise } from "../../e2e/support/cvd-pairs.ts";
import { themeKeys, type Mode, type ThemeKey } from "../../../app/src/theme/themes.ts";

describe("CIEDE2000", () => {
  // Pairs 1, 2, 17, 18, 19 and 20 of Sharma, Wu and Dalal (2005), Table 1 (Lab of both colours and the published difference).
  const data: [Lab, Lab, number][] = [
    [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
    [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
    [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
    [[50, 2.5, 0], [73, 25, -18], 27.1492],
    [[50, 2.5, 0], [61, -5, 29], 22.8977],
    [[50, 2.5, 0], [56, -27, -3], 31.903],
  ];
  it.each(data)("%j and %j differ by %d", (a, b, expected) => {
    expect(deltaE2000Lab(a, b)).toBeCloseTo(expected, 3);
    expect(deltaE2000Lab(b, a)).toBeCloseTo(expected, 3);
  });
  it("is 0 for the same colour and large for black against white", () => {
    expect(deltaE("#336699", "#336699")).toBe(0);
    expect(deltaE("#000000", "#ffffff")).toBeGreaterThan(90);
  });
});

describe("the simulation", () => {
  it("keeps greys grey (every row of a matrix adds up to 1)", () => {
    for (const kind of deficiencies) {
      const m = MACHADO[kind];
      for (const row of [0, 3, 6]) expect(m[row]! + m[row + 1]! + m[row + 2]!).toBeCloseTo(1, 4);
      for (const grey of ["#000000", "#404040", "#808080", "#c0c0c0", "#ffffff"]) expect(deltaE(simulate(grey, kind), grey)).toBeLessThan(0.5);
    }
  });
  it("matches the three-decimal values of Chromium's emulation (colour difference below 1)", () => {
    const colours = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#b8430a", "#0d7a52", "#5e2a8a", "#e69f00", "#56b4e9", "#cc79a7"];
    for (const kind of deficiencies) {
      for (const c of colours) {
        const mine = simulate(c, kind);
        const theirs = simulateRgb(parseHex(c), kind, CHROMIUM_VALUES);
        expect(deltaE(mine, `#${theirs.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`), `${c} ${kind}`).toBeLessThan(1);
      }
    }
  });
  it("leaves a grey for achromatopsia", () => {
    const [r, g, b] = parseHex(achromat("#d55e00"));
    expect(r).toBe(g);
    expect(g).toBe(b);
  });
});

const rowsOf = (theme: ThemeKey, mode: Mode): PairRow[] => pairsOf(theme, mode);
const pick = (rows: readonly PairRow[], group: string, labels?: readonly string[]): PairRow[] => rows.filter((r) => r.group === group && (labels === undefined || labels.some((l) => r.label === l)));
const worstOf = (rows: readonly PairRow[]): number => Math.min(...rows.map((r) => r.worst));

describe("the theme Farbsicher", () => {
  // The pairs the theme exists for. Each of them stays above the "hard to tell apart" line for protan, deutan and tritan in light and dark.
  const promised = (rows: readonly PairRow[]): Record<string, PairRow[]> => ({
    "the three sketch states": pick(rows, "Skizze: Zustand der Linien", ["unterbestimmt / voll bestimmt", "unterbestimmt / überbestimmt", "voll bestimmt / überbestimmt"]),
    "the axes X, Y, Z": pick(rows, "Achsen und Navigator", ["Achse X / Y", "Achse X / Z", "Achse Y / Z"]),
    "the navigator discs": pick(rows, "Achsen und Navigator", ["Navigator-Scheibe X / Y", "Navigator-Scheibe X / Z", "Navigator-Scheibe Y / Z"]),
    "the toggles on and off": pick(rows, "Bedienung: Schalter, Fehler, Warnung", ["Schalter an / aus"]),
    "selection and hover": pick(rows, "Auswahl, Überfahren und Zustände", ["Auswahl / Überfahren"]),
  });

  // Pairs the colour changes of 2026-12-12 brought over the line (report section "Eingebaut 2026-12-12"), plus the neighbours those changes touched,
  // which stay over it. The start colour of "fully constrained" in this theme is blue in light and green in dark (theme/sketch-colour-default.ts), so
  // the area fill and the band are checked for that colour; green in light cannot reach the line with any green and is not promised.
  const fixed = (rows: readonly PairRow[], mode: Mode): Record<string, PairRow[] | null> => {
    const startColour = mode === "light" ? " (blau)" : "";
    return {
      "the projected line against the fully constrained line": pick(rows, "Skizze: Nachbarn der Zustandslinien", ["projiziert / voll bestimmt", "projiziert / unterbestimmt"]),
      "the area fill and the band in the start colour": pick(rows, "Skizze: Fläche und Band", [`Vollfläche unterbestimmt / voll bestimmt${startColour}`, `Band unterbestimmt / voll bestimmt${startColour}`]),
      "the start colour against the other states": mode === "light" ? pick(rows, "Skizze: Zustand der Linien", ["unterbestimmt / voll bestimmt (Option blau)", "voll bestimmt (blau) / überbestimmt"]) : null,
      "selection against the fully constrained line and the Y axis": pick(rows, "Auswahl, Überfahren und Zustände", ["Auswahl / voll bestimmt", "Auswahl / Achse Y"]),
      "hover against the fully constrained line": pick(rows, "Auswahl, Überfahren und Zustände", ["Überfahren / voll bestimmt"]),
      "the neighbours of the fully constrained line": pick(rows, "Skizze: Nachbarn der Zustandslinien", ["Hilfslinie / voll bestimmt", "Maßlinie / voll bestimmt", "Abhängigkeits-Akzent / voll bestimmt"]),
      "the Y axis against Z and the navigator discs": pick(rows, "Achsen und Navigator", ["Achse Y / Z", "Navigator-Scheibe Y / Z"]),
      // The error colour against the warning and the destructive colour is only fixed in light; in dark it stays below the line (Symbol und Wort carry it).
      "the error colour against warning and delete": mode === "light" ? pick(rows, "Bedienung: Schalter, Fehler, Warnung", ["Fehler / Warnung", "Fehler / Löschen"]) : null,
    };
  };

  for (const mode of ["light", "dark"] as const) {
    const farbsicher = rowsOf("farbsicher", mode);
    const standard = rowsOf("praezision", mode);
    for (const [name, rows] of Object.entries(fixed(farbsicher, mode))) {
      if (rows === null) continue;
      it(`${name} stay apart for protan, deutan and tritan (${mode})`, () => {
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) expect(r.worst, `${r.label}: ${r.a.hex} / ${r.b.hex} (protan ${r.protan.toFixed(1)}, deutan ${r.deutan.toFixed(1)}, tritan ${r.tritan.toFixed(1)})`).toBeGreaterThanOrEqual(HARD_TO_TELL);
      });
    }
    for (const [name, rows] of Object.entries(promised(farbsicher))) {
      it(`${name} stay apart for protan, deutan and tritan (${mode})`, () => {
        expect(rows.length).toBeGreaterThan(0);
        for (const r of rows) expect(r.worst, `${r.label}: ${r.a.hex} / ${r.b.hex} (protan ${r.protan.toFixed(1)}, deutan ${r.deutan.toFixed(1)}, tritan ${r.tritan.toFixed(1)})`).toBeGreaterThanOrEqual(HARD_TO_TELL);
      });
    }
    it(`are clearly better than Präzision where the red-green pairs are (${mode})`, () => {
      const mine = promised(farbsicher), theirs = promised(standard);
      const notBetter = ["the three sketch states", "the axes X, Y, Z", "the toggles on and off"].filter((name) => !(worstOf(mine[name]!) > worstOf(theirs[name]!)));
      expect(notBetter).toEqual([]);
    });
  }

  it("has fewer pairs below the line than Präzision in every mode", () => {
    for (const mode of ["light", "dark"] as const) {
      const a = summarise(rowsOf("farbsicher", mode), HARD_TO_TELL);
      const b = summarise(rowsOf("praezision", mode), HARD_TO_TELL);
      expect({ mode, farbsicher: a.below.any, praezision: b.below.any, fewer: a.below.any < b.below.any }).toMatchObject({ fewer: true });
    }
  });
});

describe.skipIf(process.env.HALFCUBE_CVD_SHOTS === undefined || process.env.HALFCUBE_CVD_SHOTS === "")("the table of every pair", () => {
  it("is written to _build/cvd", () => {
    const dir = join(process.cwd(), "_build", "cvd");
    mkdirSync(dir, { recursive: true });
    const all: Record<string, PairRow[]> = {};
    for (const theme of themeKeys) for (const mode of ["light", "dark"] as const) all[`${theme} ${mode}`] = rowsOf(theme, mode);
    writeFileSync(join(dir, "pairs.json"), JSON.stringify(all, null, 2));
    const f = (n: number): string => n.toFixed(1);
    const lines: string[] = [];
    for (const [key, rows] of Object.entries(all)) {
      lines.push(`## ${key}`, "", "| Gruppe | Paar | A | B | normal | protan | deutan | tritan | zweites Merkmal |", "|---|---|---|---|---|---|---|---|---|");
      for (const r of rows) lines.push(`| ${r.group} | ${r.label} | ${r.a.hex} | ${r.b.hex} | ${f(r.normal)} | ${f(r.protan)} | ${f(r.deutan)} | ${f(r.tritan)} | ${r.cue} |`);
      lines.push("");
    }
    writeFileSync(join(dir, "pairs.md"), lines.join("\n"));
    expect(Object.keys(all)).toHaveLength(themeKeys.length * 2);
  });
});
