// The register of the rules of the analysis kinds: one entry per kind of the protocol's Analysis union. Written by hand and not collected by a bundler
// glob, because the document layer has to run without the bundler (tests/unit/steps/node-safe.test.ts). The compiler checks the table against
// the union: a kind without rules, or rules for a kind the protocol does not have, does not compile. A kind changes its own folder, never this file.
import { accessibilityRules } from "./accessibility/rules.ts";
import { centerOfMassRules } from "./centerOfMass/rules.ts";
import { curvatureCombRules } from "./curvatureComb/rules.ts";
import { curvatureMapRules } from "./curvatureMap/rules.ts";
import { draftRules } from "./draft/rules.ts";
import { environmentMapRules } from "./environmentMap/rules.ts";
import { interferenceRules } from "./interference/rules.ts";
import { isocurvesRules } from "./isocurves/rules.ts";
import { meshFaceGroupsRules } from "./meshFaceGroups/rules.ts";
import { minRadiusRules } from "./minRadius/rules.ts";
import { sectionRules } from "./section/rules.ts";
import { ANALYSIS_GROUPS, type AnalysisKind, type AnalysisRules } from "./types.ts";
import { zebraRules } from "./zebra/rules.ts";

export const ANALYSIS_RULES = {
  accessibility: accessibilityRules,
  centerOfMass: centerOfMassRules,
  curvatureComb: curvatureCombRules,
  curvatureMap: curvatureMapRules,
  draft: draftRules,
  environmentMap: environmentMapRules,
  interference: interferenceRules,
  isocurves: isocurvesRules,
  meshFaceGroups: meshFaceGroupsRules,
  minRadius: minRadiusRules,
  section: sectionRules,
  zebra: zebraRules,
} as const satisfies { readonly [K in AnalysisKind]: AnalysisRules<K> };

/** The rules of a kind. */
export const rulesOf = (kind: AnalysisKind): AnalysisRules => ANALYSIS_RULES[kind];

/** A list of rules in the order of the menu: by heading, then by rank, ties by name. */
export function inMenuOrder(rules: readonly AnalysisRules[]): AnalysisRules[] {
  const heading = (r: AnalysisRules): number => ANALYSIS_GROUPS.indexOf(r.group);
  return [...rules].sort((a, b) => heading(a) - heading(b) || a.rank - b.rank || (a.kind < b.kind ? -1 : 1));
}

/** Every kind of the protocol in the order of the menu, offered or not. */
export const allAnalysisRules = (): AnalysisRules[] => inMenuOrder(Object.values(ANALYSIS_RULES));
