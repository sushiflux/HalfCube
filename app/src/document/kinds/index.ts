// The register of the step kinds' rules: one entry per type of the protocol's Feature union. Written by hand and not collected by a bundler glob,
// because the document layer has to run without the bundler (the end-to-end specs and the desktop process load it
// directly in Node, where the bundler's glob does not exist; see steps/extrude/index.ts and tests/unit/steps/node-safe.test.ts).
//
// The table is checked against the Feature union by the compiler: a step type without an entry, or an entry for a type the protocol does
// not have, does not compile. A kind changes its own file (kinds/<type>.ts), never this one.
import type { Feature } from "../types.ts";
import { alignRules } from "./align.ts";
import { boxRules } from "./box.ts";
import { cadImportRules } from "./cadImport.ts";
import { chamferRules } from "./chamfer.ts";
import { coilRules } from "./coil.ts";
import { combineRules } from "./combine.ts";
import { constructionAxisRules } from "./constructionAxis.ts";
import { constructionPlaneRules } from "./constructionPlane.ts";
import { constructionPointRules } from "./constructionPoint.ts";
import { coordinateSystemRules } from "./coordinateSystem.ts";
import { curve3dRules } from "./curve3d.ts";
import { cylinderRules } from "./cylinder.ts";
import { draftRules } from "./draft.ts";
import { embossRules } from "./emboss.ts";
import { extrudeRules } from "./extrude.ts";
import { filletRules } from "./fillet.ts";
import { holeRules } from "./hole.ts";
import { loftRules } from "./loft.ts";
import { meshImportRules } from "./meshImport.ts";
import { mirrorRules } from "./mirror.ts";
import { moveRules } from "./move.ts";
import { offsetFaceRules } from "./offsetFace.ts";
import { patternRules } from "./pattern.ts";
import { pipeRules } from "./pipe.ts";
import { removeRules } from "./remove.ts";
import { replaceFaceRules } from "./replaceFace.ts";
import { revolveRules } from "./revolve.ts";
import { ribRules } from "./rib.ts";
import { scaleRules } from "./scale.ts";
import { shellRules } from "./shell.ts";
import { sketchRules } from "./sketch.ts";
import { sphereRules } from "./sphere.ts";
import { splitBodyRules } from "./splitBody.ts";
import { splitFaceRules } from "./splitFace.ts";
import { splitSilhouetteRules } from "./splitSilhouette.ts";
import { sweepRules } from "./sweep.ts";
import { thickenRules } from "./thicken.ts";
import { threadRules } from "./thread.ts";
import { torusRules } from "./torus.ts";
import { webRules } from "./web.ts";
import type { KindRules } from "./types.ts";

export const KIND_RULES = {
  align: alignRules,
  box: boxRules,
  cadImport: cadImportRules,
  chamfer: chamferRules,
  coil: coilRules,
  combine: combineRules,
  constructionAxis: constructionAxisRules,
  constructionPlane: constructionPlaneRules,
  constructionPoint: constructionPointRules,
  coordinateSystem: coordinateSystemRules,
  curve3d: curve3dRules,
  cylinder: cylinderRules,
  draft: draftRules,
  emboss: embossRules,
  extrude: extrudeRules,
  fillet: filletRules,
  hole: holeRules,
  loft: loftRules,
  meshImport: meshImportRules,
  mirror: mirrorRules,
  move: moveRules,
  offsetFace: offsetFaceRules,
  pattern: patternRules,
  pipe: pipeRules,
  remove: removeRules,
  replaceFace: replaceFaceRules,
  revolve: revolveRules,
  rib: ribRules,
  scale: scaleRules,
  shell: shellRules,
  sketch: sketchRules,
  sphere: sphereRules,
  splitBody: splitBodyRules,
  splitFace: splitFaceRules,
  splitSilhouette: splitSilhouetteRules,
  sweep: sweepRules,
  thicken: thickenRules,
  thread: threadRules,
  torus: torusRules,
  web: webRules,
} as const satisfies Readonly<Record<Feature["type"], KindRules>>;

const byType: ReadonlyMap<string, KindRules> = new Map(Object.entries(KIND_RULES));

/** The rules of a step type, or undefined for a type the protocol does not have (a document of a newer program, a raw file). */
export const kindRules = (type: string): KindRules | undefined => byType.get(type);

/** Every kind's rules, sorted by type. */
export const allKindRules = (): readonly KindRules[] => [...byType.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
