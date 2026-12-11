// The rules of the centre of mass of bodies, each and together.
import { bodiesTargets } from "../common/target-families.ts";
import { defineAnalysisRules, type SettingsOf } from "../types.ts";
import { READY } from "./ready.ts";

export type CenterOfMassSettings = SettingsOf<"centerOfMass">;

/** The coordinates beside the mark, without the moments of inertia, and the mark of every body beside the one of all together. */
export const CENTER_OF_MASS_DEFAULTS: Readonly<CenterOfMassSettings> = { showValues: true, showInertia: false, showEach: true };

export const centerOfMassRules = defineAnalysisRules<"centerOfMass">({
  kind: "centerOfMass",
  ready: READY,
  group: "bodies",
  rank: 30,
  shows: "own",
  targets: bodiesTargets,
  defaults: () => ({ ...CENTER_OF_MASS_DEFAULTS }),
});
