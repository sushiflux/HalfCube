// The rules of the step kind "mirror": mirror images of bodies or of the tool bodies of earlier steps about a plane.
// newBody makes one body per mirrored object: `body` names the first, the others are the bodies the components list as made by the step, in
// the order of the objects. A record belongs to its object (mirrorCopyKeys), not to its position: an object taken out of the middle or added
// never hands the record of one image (its name, visibility, transparency, the later steps that use it) to another.
//
// `problems` is the twin of the engine's own check of the step (engine/src/features/mirror.cpp, MirrorKind::check): as many new bodies as
// objects. The rest (the objects exist, each once, the plane is a plane) is stated by the references.
import type { HalfCubeDocument, MirrorFeature } from "../types.ts";
import { reconcileCopyBodies } from "./reconcile.ts";
import { geomRef, objectsRef } from "./refs.ts";
import type { StepCheck } from "./types.ts";
import { defineKind } from "./types.ts";

/**
 * The key of each image the step makes, "m:<object>", in the order in which the engine makes them and gives them their bodies (one place "m",
 * object by object, engine/src/features/replicate.hpp). The k-th body record a newBody mirror lists is the image with the k-th key; the document
 * stores no key, it is always derived from the objects (the pattern's twin: kinds/pattern.ts patternCopyKeys).
 */
export function mirrorCopyKeys(feature: { readonly objects: readonly string[] }): string[] {
  return feature.objects.map((object) => `m:${object}`);
}

const replaceStep = (doc: HalfCubeDocument, feature: MirrorFeature): HalfCubeDocument => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === feature.id ? feature : f)) });

function mirrorProblems(f: MirrorFeature, check: StepCheck): string[] {
  // An empty list of objects is already said by the objects check; no second message about the bodies then.
  if (f.operation !== "newBody" || f.objects.length === 0) return [];
  const listed = check.doc.components.flatMap((c) => c.bodies).filter((b) => b.createdBy === f.id);
  if (listed.length === f.objects.length) return [];
  return [`${check.path} (${f.id}): Mirror ${f.id} makes ${f.objects.length} new bodies, but the components list ${listed.length} bodies created by it (${listed.map((b) => b.id).join(", ")}).`];
}

export const mirrorRules = defineKind<MirrorFeature>({
  type: "mirror",
  refs: (feature) => [objectsRef("objects", feature.source, feature.objects), geomRef("plane", feature.plane, "plane")],
  operation: (feature) => feature,
  bodiesPerCopy: true,
  // The records of a newBody mirror follow their objects when the objects change outside the editor (kinds/reconcile.ts). No value of a mirror
  // has a formula today, so settleExpressions never asks for it yet; the rule is here so a caller that changes the objects gets the same binding
  // as the editor (steps/mirror/mirror-editor.ts).
  reconcileBodies: (doc, feature, newId, previous) => {
    if (feature.operation !== "newBody" || feature.objects.length === 0) return doc;
    const before = previous?.type === "mirror" && previous.operation === "newBody" ? mirrorCopyKeys(previous) : null;
    const next = reconcileCopyBodies(doc, feature, mirrorCopyKeys(feature), before, newId);
    // `body` names the first body the step makes: the record of the first object's image.
    const first = next.components.flatMap((c) => c.bodies).find((b) => b.createdBy === feature.id);
    return first && first.id !== feature.body ? replaceStep(next, { ...feature, body: first.id }) : next;
  },
  problems: mirrorProblems,
});
