// The numbers of a centre-of-mass entry as sections of rows, for the properties and for the copy button: the properties draw the sections, the
// copy joins them as text with a tab between the columns, so a paste into a spreadsheet lands in cells and every number is complete. Pure functions.
import { measuredCell, measuredNumber, measuredUnit, type MeasuredKind } from "../../document/measured.ts";
import { massUnitOf, type MassUnit } from "../../document/settings.ts";
import { INERTIA_UNIT_LABEL, inertiaCell, inertiaFromGramMm2, inertiaNumber, inertiaTensorIn, massCell, massNumber, massUnitLabel, NO_MASS } from "../../materials/physical.ts";
import type { InertiaTensor } from "../../engine/generated/protocol.ts";
import type { AnalysisOf } from "../types.ts";
import { showsEach, type MassFacts, type SkipReason } from "./content.ts";
import type { MassFormat } from "./format.ts";

export interface ReportRow {
  readonly label: string;
  readonly value: string;
  /** Empty: none. */
  readonly unit: string;
  /** More beside the value (the direction of a principal axis); empty: none. */
  readonly note: string;
  /** The cells of the row after its label, for the clipboard. */
  readonly cells: readonly string[];
}

export interface ReportSection {
  readonly heading: string;
  readonly rows: readonly ReportRow[];
  /** A sentence under the rows; empty: none. */
  readonly remark: string;
}

/** A row with one number; `noise` is the size below which it is only the error of its computation (stored unit). */
function numberRow(f: MassFormat, label: string, kind: MeasuredKind, stored: number, noise = 0): ReportRow {
  const unit = measuredUnit(kind, f.settings);
  return { label, value: measuredNumber(kind, stored, f, noise), unit, note: "", cells: [measuredCell(kind, stored, f, noise), unit] };
}

/** The entries of a tensor are sums that cancel out: what is this much smaller than the largest of them is their rounding error. */
const TENSOR_NOISE = 1e-9;
const noiseOf = (values: readonly number[]): number => Math.max(...values.map(Math.abs)) * TENSOR_NOISE;

const REASON_KEY: Record<SkipReason, "main.analysis.mass.reasonMesh" | "main.analysis.mass.reasonNoData"> = {
  mesh: "main.analysis.mass.reasonMesh",
  noData: "main.analysis.mass.reasonNoData",
};

function placeRows(f: MassFormat, centre: { x: number; y: number; z: number }, volume: number): ReportRow[] {
  return [numberRow(f, "X", "length", centre.x), numberRow(f, "Y", "length", centre.y), numberRow(f, "Z", "length", centre.z), numberRow(f, f.t("main.analysis.mass.volume"), "volume", volume)];
}

/** The row of a mass: grams (null: no material) in the unit of the document, "–" for none. */
function massRow(f: MassFormat, grams: number | null): ReportRow {
  const unit = grams === null ? "" : massUnitLabel(f.settings);
  return { label: f.t("steps.material.mass.row"), value: grams === null ? NO_MASS : massNumber(grams, f), unit, note: "", cells: grams === null ? [NO_MASS] : [massCell(grams, f), unit] };
}

const TENSOR_ENTRIES = ["xx", "yy", "zz", "xy", "xz", "yz"] as const;

function tensorRows(f: MassFormat, t: InertiaTensor): ReportRow[] {
  const noise = noiseOf(TENSOR_ENTRIES.map((k) => t[k]));
  return TENSOR_ENTRIES.map((k) => numberRow(f, `I${k}`, "moment", t[k], noise));
}

/** A row with a moment of inertia that is already in the inertia unit of the mass unit. */
function inertiaRow(f: MassFormat, label: string, value: number, unit: MassUnit, noise: number): ReportRow {
  const unitLabel = INERTIA_UNIT_LABEL[unit];
  return { label, value: inertiaNumber(value, f.decimalComma, noise), unit: unitLabel, note: "", cells: [inertiaCell(value, f.decimalComma, noise), unitLabel] };
}

/** The tensor about the centre of mass (given in g*mm^2) in the inertia unit of the document's mass unit. */
function massTensorRows(f: MassFormat, tensorGramMm2: InertiaTensor): ReportRow[] {
  const unit = massUnitOf(f.settings);
  const t = inertiaTensorIn(tensorGramMm2, unit);
  const noise = noiseOf(TENSOR_ENTRIES.map((k) => t[k]));
  return TENSOR_ENTRIES.map((k) => inertiaRow(f, `I${k}`, t[k], unit, noise));
}

/** The names of the bodies without a material for a remark: the first few, then how many more. */
function namesOf(names: readonly string[]): string {
  const SHOWN = 5;
  return names.length <= SHOWN ? names.join(", ") : `${names.slice(0, SHOWN).join(", ")} +${names.length - SHOWN}`;
}

/** The sections of the numbers: all together, each body when there are several and the entry shows them, the inertia on request, and the bodies that could not be weighed. */
export function reportSections(f: MassFormat, entry: AnalysisOf<"centerOfMass">, facts: MassFacts): ReportSection[] {
  const sections: ReportSection[] = [];
  const { total, bodies } = facts;
  if (total) {
    const heading = bodies.length === 1 ? bodies[0]!.name : f.t("main.analysis.mass.totalHeading", { count: bodies.length });
    const mass = facts.mass;
    const physical = facts.physical;
    // Mass mode: the point and the mass are those of the bodies made of their own materials. Volume mode: the bodies without a material are named as the reason.
    const remark = facts.mode === "mass" ? "" : facts.withoutMaterial.length >= bodies.length ? f.t("main.analysis.mass.volumeBecauseNone") : f.t("main.analysis.mass.volumeBecause", { names: namesOf(facts.withoutMaterial) });
    const centre = physical ? physical.centre : total.centre;
    sections.push({ heading, rows: [...placeRows(f, centre, total.volume), massRow(f, physical ? physical.grams : mass.grams)], remark });
    if (bodies.length > 1 && showsEach(entry)) for (const b of bodies) sections.push({ heading: b.name, rows: [...placeRows(f, b.part.centre, b.part.volume), massRow(f, b.grams)], remark: "" });
    if (entry.showInertia) {
      const unit = massUnitOf(f.settings);
      if (physical) sections.push({ heading: f.t("main.analysis.mass.inertiaHeadingMass", { unit: INERTIA_UNIT_LABEL[unit] }), rows: massTensorRows(f, physical.inertia), remark: "" });
      else sections.push({ heading: f.t("main.analysis.mass.inertiaHeading"), rows: tensorRows(f, total.inertia), remark: "" });
      const principal = facts.principal;
      if (principal) {
        // In mass mode the moments are g*mm^2 and are written in the inertia unit of the mass unit; the axes do not depend on the unit.
        const shown = physical ? principal.moments.map((m) => inertiaFromGramMm2(m, unit)) : principal.moments;
        const noise = noiseOf(shown);
        const rows = principal.moments.map((moment, i) => {
          const a = principal.axes[i]!;
          const moments = physical ? inertiaRow(f, `I${i + 1}`, shown[i]!, unit, noise) : numberRow(f, `I${i + 1}`, "moment", moment, noise);
          const c = (n: number) => measuredNumber("direction", n, f);
          return {
            ...moments,
            note: f.t("main.analysis.mass.axis", { x: c(a.x), y: c(a.y), z: c(a.z) }),
            cells: [...moments.cells, f.t("main.analysis.mass.axisWord"), ...[a.x, a.y, a.z].map((n) => measuredCell("direction", n, f))],
          };
        });
        const remark = principal.symmetry === "all" ? f.t("main.analysis.mass.symmetryAll") : principal.symmetry === "two" ? f.t("main.analysis.mass.symmetryTwo") : "";
        sections.push({ heading: f.t("main.analysis.mass.principalHeading"), rows, remark });
      }
    }
  }
  if (facts.skipped.length > 0) {
    sections.push({ heading: f.t("main.analysis.mass.skippedHeading"), rows: facts.skipped.map((s) => ({ label: s.name, value: f.t(REASON_KEY[s.reason]), unit: "", note: "", cells: [f.t(REASON_KEY[s.reason])] })), remark: "" });
  }
  return sections;
}

/** The sections as text, one line per row with a tab between label, number and unit (and the three numbers of an axis); a blank line between the sections. */
export function reportText(f: MassFormat, entryName: string, sections: readonly ReportSection[], mode: "mass" | "volume" = "volume"): string {
  const blocks = sections.map((s) => {
    const lines = [s.heading, ...s.rows.map((r) => [r.label, ...r.cells].join("\t"))];
    if (s.remark) lines.push(s.remark);
    return lines.join("\n");
  });
  return [f.t(mode === "mass" ? "main.analysis.mass.reportTitleMass" : "main.analysis.mass.reportTitle", { name: entryName }), ...blocks].join("\n\n");
}
