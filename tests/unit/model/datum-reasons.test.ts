// The reasons a construction step gives for datum_degenerate (protocol Problem.reason): every one the engine can send has a German and an English
// sentence, no sentence is left without a reason, the engine's own list is the protocol's, and a refusal without a reason says the general sentence.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { CURVE3D_EMPTY_REASONS, FILLET_REASONS, problemKey, REFERENCE_REASONS } from "../../../app/src/model/problem-variants.ts";
import { problemText } from "../../../app/src/model/texts.ts";

const repoRoot = resolve(import.meta.dirname, "..", "..", "..");
const protocol = JSON.parse(readFileSync(resolve(repoRoot, "protocol", "engine-protocol.json"), "utf8")) as { types: { Problem: { fields: { reason: { enum: string[] } } } } };
// The protocol's list holds the reasons of every code that names one; the others (reference_unsuitable's, curve3d_empty's) are held to their sentences by
// reference-reasons.test.ts and curve3d-reasons.test.ts.
const OTHER_CODES: readonly string[] = [...REFERENCE_REASONS, ...CURVE3D_EMPTY_REASONS, ...FILLET_REASONS];
const REASONS: readonly string[] = protocol.types.Problem.fields.reason.enum.filter((reason) => !OTHER_CODES.includes(reason));

/** The numbers each reason's refusal carries in the problem's values (engine/src/features/construction_def_*.cpp, construction_ops.cpp, coordinate_system.cpp). */
const VALUES: Readonly<Record<string, Record<string, number>>> = {
  axis_tilted_out_of_plane: { angle: 12.5 },
  axis_beside_plane: { distance: 4 },
  planes_identical: { distance: 0 },
  planes_parallel: { distance: 5 },
  points_coincide: { distance: 0 },
  points_collinear: { distance: 0 },
  axis_points_coincide: { distance: 0 },
  curve_in_plane: {},
  line_parallel_to_plane: { distance: 3 },
  curve_misses_plane: { count: 0, distance: 2.5 },
  curve_misses_plane_unmeasured: { count: 0 },
  crossing_number_too_large: { count: 2, crossing: 3 },
  point_at_curve_centre: {},
  point_no_foot_on_face: {},
  path_no_length: { length: 0 },
  fraction_off_path: { fraction: 1.5, length: 40 },
  distance_off_path: { distance: 60, length: 40 },
  position_not_found: { fraction: 0.5, length: 40 },
  plane_perpendicular_to_axis: { angle: 90 },
  three_planes_two_parallel: { determinant: 0 },
  three_planes_parallel_to_line: { determinant: 0 },
  curves_identical: { distance: 0 },
  curves_parallel: { distance: 3 },
  curves_skew: { distance: 4 },
  curves_miss: { distance: 2.5 },
  lines_skew: { distance: 4 },
  lines_identical: { distance: 0 },
  axes_nearly_parallel: { angle: 0.25, minimum: 1 },
};

const keyOf = (reason: string) => `model.problem.datum_degenerate_${reason}`;
const problemOf = (reason: string | undefined, values?: Record<string, number>): Problem => ({
  code: "datum_degenerate",
  message: "Construction plane f5 cannot be made: (test).",
  refs: ["f5"],
  ...(values ? { values } : {}),
  ...(reason ? { reason: reason as Problem["reason"] } : {}),
});

const de = makeState("de").t;
const en = makeState("en").t;
const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!))].sort();

describe("the reasons of datum_degenerate", () => {
  it("are listed by the protocol, and this test knows the numbers of every one", () => {
    expect(REASONS.length).toBeGreaterThan(20);
    expect(new Set(REASONS).size).toBe(REASONS.length);
    expect([...REASONS].sort()).toEqual(Object.keys(VALUES).sort());
  });

  it("have a German and an English sentence each, none of them empty or left as a key", () => {
    for (const reason of REASONS) {
      for (const [language, t] of [["de", de], ["en", en]] as const) {
        const text = t(keyOf(reason) as Parameters<typeof t>[0]);
        expect([language, reason, text.trim() === "" || text.startsWith("model.problem.")]).toEqual([language, reason, false]);
      }
    }
  });

  it("have no sentence without a reason, in either language", () => {
    for (const language of ["de", "en"] as const) {
      const problem = (catalogues[language].model as { problem: Record<string, string> }).problem;
      const sentences = Object.keys(problem)
        .filter((k) => k.startsWith("datum_degenerate_"))
        .map((k) => k.slice("datum_degenerate_".length))
        .sort();
      expect([language, sentences]).toEqual([language, [...REASONS].sort()]);
    }
  });

  it("name the same numbers in both languages, and only numbers the engine sends with that reason", () => {
    for (const reason of REASONS) {
      const german = placeholders(de(keyOf(reason) as Parameters<typeof de>[0]));
      const english = placeholders(en(keyOf(reason) as Parameters<typeof en>[0]));
      expect([reason, german]).toEqual([reason, english]);
      for (const name of german) expect([reason, name, Object.keys(VALUES[reason]!).includes(name)]).toEqual([reason, name, true]);
    }
  });

  it("are picked by the reason alone, never by the words of the English message", () => {
    for (const reason of REASONS) {
      expect(problemKey(problemOf(reason, VALUES[reason]))).toBe(keyOf(reason));
      expect(problemKey({ ...problemOf(reason, VALUES[reason]), message: "something else entirely" })).toBe(keyOf(reason));
    }
  });

  it("read as whole sentences with their numbers, in the unit of the document, in both languages", () => {
    for (const reason of REASONS) {
      for (const [language, t] of [["de", de], ["en", en]] as const) {
        const text = problemText(t, problemOf(reason, VALUES[reason]), (id) => id, { decimalComma: language === "de" });
        expect([language, reason, /[{}]/.test(text)]).toEqual([language, reason, false]);
        expect(text.length).toBeGreaterThan(30);
      }
    }
  });

  it("show lengths as lengths, angles with their separator and the crossing number as a whole number", () => {
    expect(problemText(de, problemOf("planes_parallel", { distance: 5 }), (id) => id, { decimalComma: true })).toContain("Abstand 5 mm");
    expect(problemText(de, problemOf("axes_nearly_parallel", { angle: 0.25, minimum: 1 }), (id) => id, { settings: { lengthUnit: "mm" }, decimalComma: true })).toContain("0,25° dazwischen, mindestens 1°");
    expect(problemText(de, problemOf("crossing_number_too_large", { count: 2, crossing: 3 }), (id) => id)).toBe(
      "Du hast Schnittpunkt Nr. 3 gewählt, aber es gibt nur 2. Wähle eine Nummer von 1 bis 2.",
    );
    expect(problemText(en, problemOf("crossing_number_too_large", { count: 2, crossing: 3 }), (id) => id)).toBe("You chose crossing no. 3, but there are only 2. Choose a number from 1 to 2.");
    expect(problemText(en, problemOf("distance_off_path", { distance: 60, length: 40 }), (id) => id)).toBe(
      "The position 60 mm from the start is not on the path, which is 40 mm long. Enter a value from 0 to 40 mm.",
    );
  });

  it("fall back to the general sentence when the engine names no reason", () => {
    for (const t of [de, en]) {
      const general = t("model.problem.datum_degenerate");
      expect(problemText(t, problemOf(undefined, { distance: 0 }), (id) => id)).toBe(general);
      expect(problemKey(problemOf(undefined))).toBe("model.problem.datum_degenerate");
    }
    // The general sentence does not give the example of three points on a line any more: the reasons say that.
    expect(de("model.problem.datum_degenerate")).not.toContain("drei Punkte");
    expect(en("model.problem.datum_degenerate")).not.toContain("three points");
  });

  it("are the ones the engine sends: its list (construction_ops.cpp) equals the protocol's", () => {
    const source = readFileSync(resolve(repoRoot, "engine", "src", "features", "construction_ops.cpp"), "utf8");
    const sent = [...source.matchAll(/case DegenerateReason::\w+:\s*return "([a-z_]+)";/g)].map((m) => m[1]!);
    expect(sent.sort()).toEqual([...REASONS].sort());
  });
});
