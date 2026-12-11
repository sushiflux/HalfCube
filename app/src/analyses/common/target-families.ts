// The families of targets an analysis kind can have: the surface of bodies (a component, all bodies, single faces), whole bodies (a component, all
// bodies, a list of bodies, or fewer of these) and the curves a comb sits on (edges, sketch curves, a whole sketch). A kind names its family in its
// rules. Pure, runs in Node.
import { bodyIdsOfDocument, meshBodyIds, resolveBodiesTarget, resolveCombTarget, resolveSurfaceTarget, sketchStepOf } from "../../document/analysis-resolve.ts";
import type { BodiesTarget, CombTarget, HalfCubeDocument, InterferenceTarget, SectionTarget, SurfaceTarget } from "../../document/types.ts";
import type { TargetFamily } from "../types.ts";

const componentLives = (doc: HalfCubeDocument, id: string): boolean => doc.components.some((c) => c.id === id);

/**
 * A component, every visible body, or single faces. A body made of the triangles of a mesh file has no exact faces to colour, so it does not count as
 * covered: an entry on its component and one that colours mesh bodies are shown together.
 */
export const surfaceTargets: TargetFamily<SurfaceTarget> = {
  kinds: ["component", "allBodies", "faces"],
  listIssues: (target, at) => (target.kind === "faces" && target.faces.length === 0 ? [`${at}.faces must name at least one face.`] : []),
  gaps: (doc, target) => resolveSurfaceTarget(doc, target).gaps,
  bodies: (doc, target) => {
    const meshes = meshBodyIds(doc);
    return resolveSurfaceTarget(doc, target).bodies.filter((id) => !meshes.has(id));
  },
  prune: (doc, bodies, target) => {
    if (target.kind === "component") return componentLives(doc, target.component) ? target : null;
    if (target.kind === "allBodies") return target;
    const faces = target.faces.filter((f) => bodies.has(f.body));
    if (faces.length === 0) return null;
    return faces.length === target.faces.length ? target : { ...target, faces };
  },
};

/** The family of a target about whole bodies with the target kinds `kinds`; a list of bodies names at least `least` of them. */
function wholeBodies<T extends BodiesTarget>(kinds: readonly T["kind"][], least: number): TargetFamily<T> {
  const tooFew = least === 1 ? "must name at least one body." : `must name at least ${least} bodies.`;
  return {
    kinds,
    listIssues: (target, at) => (target.kind === "bodies" && new Set(target.bodies).size < least ? [`${at}.bodies ${tooFew}`] : []),
    gaps: (doc, target) => resolveBodiesTarget(doc, target).gaps,
    bodies: (doc, target) => resolveBodiesTarget(doc, target).bodies,
    prune: (doc, bodies, target) => {
      if (target.kind === "component") return componentLives(doc, target.component) ? target : null;
      if (target.kind === "allBodies") return target;
      const left = target.bodies.filter((id) => bodies.has(id));
      if (left.length < least) return null;
      return left.length === target.bodies.length ? target : { ...target, bodies: left };
    },
  };
}

/** A component, every visible body, or chosen bodies. */
export const bodiesTargets: TargetFamily<BodiesTarget> = wholeBodies<BodiesTarget>(["component", "allBodies", "bodies"], 1);

/** A component or every visible body, always as a whole: a section has no list of the bodies it cuts. */
export const sectionTargets: TargetFamily<SectionTarget> = wholeBodies<SectionTarget>(["component", "allBodies"], 1);

/** Every visible body, or at least two chosen ones that are checked against each other. */
export const interferenceTargets: TargetFamily<InterferenceTarget> = wholeBodies<InterferenceTarget>(["allBodies", "bodies"], 2);

/** Edges of bodies, single curves of a sketch, or a whole sketch. */
export const combTargets: TargetFamily<CombTarget> = {
  kinds: ["edges", "sketchCurves", "sketch"],
  listIssues: (target, at) => {
    if (target.kind === "edges" && target.edges.length === 0) return [`${at}.edges must name at least one edge.`];
    if (target.kind === "sketchCurves" && target.curves.length === 0) return [`${at}.curves must name at least one curve.`];
    return [];
  },
  gaps: (doc, target) => resolveCombTarget(doc, target).gaps,
  bodies: (doc, target) => {
    const known = bodyIdsOfDocument(doc);
    return target.kind === "edges" ? [...new Set(target.edges.map((e) => e.body))].filter((id) => known.has(id)) : [];
  },
  prune: (doc, bodies, target) => {
    if (target.kind !== "edges") return sketchStepOf(doc, target.sketch) ? target : null;
    const edges = target.edges.filter((e) => bodies.has(e.body));
    if (edges.length === 0) return null;
    return edges.length === target.edges.length ? target : { ...target, edges };
  },
};

/** Like bodiesTargets, for what only colours bodies made of the triangles of a mesh file: the other bodies of the target are not covered. */
export const meshTargets: TargetFamily<BodiesTarget> = {
  ...bodiesTargets,
  bodies: (doc, target) => {
    const meshes = meshBodyIds(doc);
    return resolveBodiesTarget(doc, target).bodies.filter((id) => meshes.has(id));
  },
};
