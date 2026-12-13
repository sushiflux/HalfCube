// Stating what a step refers to (the builders a kind's `refs` uses) and what follows from it: the problems of the document check, the
// bodies a step reads or changes, the earlier steps it needs. The twin of the checks and `needs` the engine's step kinds have
// (engine/src/features/kind_stub.cpp: checkProfiles, checkGeomRefs, checkBodyPart, checkChangedBody, checkPlaneRef, checkObjects).
import type { BodyEdgeRef, BodyFaceRef, BodyVertexRef, GeomRef, PlaneRef, ProfileRef } from "../types.ts";
import { geomRefBodies, geomRefNeeds, geomRefProblems, stepOfName } from "./geom-ref.ts";
import { planeNeeds, usableUp } from "./plane-ref.ts";
import type { StepCheck, StepRef, WantOf } from "./types.ts";

// ---------------------------------------------------------------------------------------------------------------------
// Builders

/** One closed region of a sketch. */
export const profileRef = (path: string, profile: ProfileRef, list?: string): StepRef => ({ ref: "profile", path, profile, ...(list === undefined ? {} : { list }) });

/** The index of the first region that a list names a second time (the same sketch and region as an entry before it), or -1. */
export function repeatedProfile(profiles: readonly ProfileRef[]): number {
  const seen = new Set<string>();
  for (let i = 0; i < profiles.length; i++) {
    const key = JSON.stringify([profiles[i]!.sketch, profiles[i]!.region]);
    if (seen.has(key)) return i;
    seen.add(key);
  }
  return -1;
}

/** The regions of a list, each once, in the order of their first entry (a selection handed to a dialog). */
export function distinctProfiles(profiles: readonly ProfileRef[]): ProfileRef[] {
  return profiles.filter((p, i) => profiles.findIndex((q) => q.sketch === p.sketch && q.region === p.region) === i);
}

/** At least one closed region, each of an earlier sketch and each once; the entries are named path[0], path[1] ... */
export function profileRefs(path: string, profiles: readonly ProfileRef[]): StepRef[] {
  return [{ ref: "count", path, count: profiles.length, atLeast: 1, what: "sketch regions" }, ...profiles.map((p, i) => profileRef(`${path}[${i}]`, p, path))];
}

/** A plane, axis, point or curve the field `want`s (fixed, or worked out when the step is checked: directionWant, alignWant). */
export const geomRef = (path: string, geom: GeomRef, want: WantOf, projected = false): StepRef => ({ ref: "geom", path, geom, want, ...(projected ? { projected: true as const } : {}) });

/** A list of references of one kind, at least `atLeast` of them; the entries are named path[0], path[1] ... */
export function geomRefs(path: string, geoms: readonly GeomRef[], want: WantOf, atLeast = 1, projected = false): StepRef[] {
  return [{ ref: "count", path, count: geoms.length, atLeast, what: "references" }, ...geoms.map((g, i) => geomRef(`${path}[${i}]`, g, want, projected))];
}

/** A whole body an earlier step made; change: the step changes it (a hole drilled into it) and does not only read it. */
export const bodyRef = (path: string, body: string, change = false): StepRef => ({ ref: "body", path, body, ...(change ? { change: true as const } : {}) });

/** A face, edge or vertex of a body by its persistent name; change: a modelled thread changes the body of its face. */
export const faceRef = (path: string, face: BodyFaceRef, change = false): StepRef => ({ ref: "body", path, body: face.body, part: { field: "face", name: face.face }, ...(change ? { change: true as const } : {}) });
export const edgeRef = (path: string, edge: BodyEdgeRef, change = false): StepRef => ({ ref: "body", path, body: edge.body, part: { field: "edge", name: edge.edge }, ...(change ? { change: true as const } : {}) });
export const vertexRef = (path: string, vertex: BodyVertexRef): StepRef => ({ ref: "body", path, body: vertex.body, part: { field: "vertex", name: vertex.vertex } });

/** At least `atLeast` faces, each of a body an earlier step made; change: the step changes that body. The entries are named path[0], path[1] ... */
export function faceRefs(path: string, faces: readonly BodyFaceRef[], change = false, atLeast = 1): StepRef[] {
  return [{ ref: "count", path, count: faces.length, atLeast, what: "faces" }, ...faces.map((f, i) => faceRef(`${path}[${i}]`, f, change))];
}

/** At least one edge, each of a body an earlier step made; change: the step changes that body. The entries are named path[0], path[1] ... */
export function edgeRefs(path: string, edges: readonly BodyEdgeRef[], change = false): StepRef[] {
  return [{ ref: "count", path, count: edges.length, atLeast: 1, what: "edges" }, ...edges.map((e, i) => edgeRef(`${path}[${i}]`, e, change))];
}

/** At least one whole body, each of an earlier step; change: the step changes them (a move, a scale) and does not only read them. The entries are named path[0], path[1] ... */
export function bodyRefs(path: string, bodies: readonly string[], change = false): StepRef[] {
  return [{ ref: "count", path, count: bodies.length, atLeast: 1, what: "bodies" }, ...bodies.map((b, i) => bodyRef(`${path}[${i}]`, b, change))];
}

/** The plane of a step that stands on a plane. */
export const planeRef = (path: string, plane: PlaneRef): StepRef => ({ ref: "plane", path, plane });

/** The objects of a pattern or a mirror (at least one). */
export const objectsRef = (path: string, source: "bodies" | "steps", objects: readonly string[]): StepRef => ({ ref: "objects", path, source, objects });

// ---------------------------------------------------------------------------------------------------------------------
// What follows

/** The step that makes a body, from the components' list of bodies. */
export function creatorLookup(components: readonly { bodies: readonly { id: string; createdBy: string }[] }[]): (body: string) => string | undefined {
  const creator = new Map<string, string>();
  for (const c of components) for (const b of c.bodies) creator.set(b.id, b.createdBy);
  return (body) => creator.get(body);
}

/** What is wrong with the references of a step, in the order they are stated; one text per problem with its path. */
export function refProblems(refs: readonly StepRef[], check: StepCheck, step: string): string[] {
  const out: string[] = [];
  // The regions each list of profiles (profileRefs) named so far, so a region named twice is found. Extrude checks its regions itself.
  const regionsOf = new Map<string, Set<string>>();
  for (const r of refs) {
    const at = `${check.path}.${r.path}`;
    switch (r.ref) {
      case "count":
        if (r.count < r.atLeast) {
          out.push(r.count === 0 ? `${at} (${step}) is empty; the step needs at least ${r.atLeast} of the ${r.what}.` : `${at} (${step}) has ${r.count} ${r.what}; it needs at least ${r.atLeast}.`);
        }
        break;
      case "profile":
        if (check.earlier.get(r.profile.sketch)?.type !== "sketch") out.push(`${at}.sketch (${step}) refers to "${r.profile.sketch}", which is no sketch earlier in the timeline.`);
        if (r.profile.region === "") out.push(`${at}.region (${step}) is empty; a profile names its region.`);
        if (r.list !== undefined) {
          // Each region once (engine checkProfiles): the same region twice puts two identical solids into one tool.
          const seen = regionsOf.get(r.list) ?? new Set<string>();
          const key = JSON.stringify([r.profile.sketch, r.profile.region]);
          if (seen.has(key)) out.push(`${at} (${step}) names the region "${r.profile.region}" of sketch ${r.profile.sketch} a second time; each region is taken once.`);
          seen.add(key);
          regionsOf.set(r.list, seen);
        }
        break;
      case "geom":
        out.push(...geomRefProblems(r.geom, typeof r.want === "function" ? r.want(check) : r.want, at, step, check, r.projected === true));
        break;
      case "plane":
        out.push(...planeProblems(r.plane, at, step, check));
        break;
      case "body":
        if (r.part) {
          if (!check.built.has(r.body)) out.push(`${at}.body (${step}) names the body "${r.body}", which no earlier step of the timeline creates.`);
          if (r.part.name === "") out.push(`${at}.${r.part.field} (${step}) is empty; a reference to a part of a body names it.`);
        } else if (!check.built.has(r.body)) {
          out.push(`${at} (${step}) names the body "${r.body}"${r.change ? " to change" : ""}, which no earlier step of the timeline creates.`);
        }
        break;
      case "objects":
        r.objects.forEach((o, i) => {
          const field = `${at}[${i}] (${step})`;
          if (r.source === "bodies" && !check.built.has(o)) out.push(`${field} names the body "${o}", which no earlier step of the timeline creates.`);
          if (r.source === "steps" && !check.earlier.has(o)) out.push(`${field} refers to "${o}", which is no step earlier in the timeline.`);
          if (r.objects.indexOf(o) < i) out.push(`${field} names "${o}" twice.`);
        });
        if (r.objects.length === 0) out.push(`${at} (${step}) is empty; the step needs at least one object to copy.`);
        break;
    }
  }
  return out;
}

/** What is wrong with the plane of a step: a face of a body no earlier step makes, a construction plane or coordinate system that is no earlier step, an up direction that is no direction. */
export function planeProblems(plane: PlaneRef, at: string, step: string, check: StepCheck): string[] {
  const out: string[] = [];
  if (plane.kind === "bodyFace") {
    if (!check.built.has(plane.face.body)) out.push(`${at}.face.body (${step}) names the body "${plane.face.body}", which no earlier step of the timeline creates.`);
    if (plane.face.face === "") out.push(`${at}.face.face (${step}) is empty; a reference to a part of a body names it.`);
  } else if (plane.kind === "construction") {
    if (check.earlier.get(plane.step)?.type !== "constructionPlane") {
      out.push(`${at}.step (${step}) refers to "${plane.step}", which is no constructionPlane step earlier in the timeline.`);
    }
  } else if (plane.kind === "coordinateSystem") {
    // Its axes are fixed by the coordinate system, so it stores no up direction.
    if (check.earlier.get(plane.step)?.type !== "coordinateSystem") {
      out.push(`${at}.step (${step}) refers to "${plane.step}", which is no coordinateSystem step earlier in the timeline.`);
    }
    return out;
  }
  if (plane.kind !== "originPlane" && !usableUp(plane.up)) {
    out.push(`${at}.up (${step}) must be a finite direction other than 0, got (${plane.up.x}, ${plane.up.y}, ${plane.up.z}).`);
  }
  return out;
}

/** The bodies the references read or change, each once, in the order they are stated; change: some reference changes it. */
export function refBodies(refs: readonly StepRef[]): { body: string; change: boolean }[] {
  const out = new Map<string, boolean>();
  const note = (body: string, change: boolean): void => void out.set(body, (out.get(body) ?? false) || change);
  for (const r of refs) {
    if (r.ref === "body") note(r.body, r.change === true);
    else if (r.ref === "geom") for (const b of geomRefBodies(r.geom)) note(b, false);
    else if (r.ref === "plane" && r.plane.kind === "bodyFace") note(r.plane.face.body, false);
    else if (r.ref === "objects" && r.source === "bodies") for (const o of r.objects) note(o, false);
  }
  return [...out].map(([body, change]) => ({ body, change }));
}

/**
 * The earlier steps the references cannot exist without: a sketch, the step that makes a body and the step a part's name starts with, a
 * construction step, a step whose tool body is copied. Ids that are no step may come back (a body no component lists); callers ignore them.
 */
export function refNeeds(refs: readonly StepRef[], creatorOf: (body: string) => string | undefined): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  for (const r of refs) {
    switch (r.ref) {
      case "profile":
        out.push(r.profile.sketch);
        break;
      case "geom":
        out.push(...geomRefNeeds(r.geom, creatorOf));
        break;
      case "plane":
        out.push(...planeNeeds(r.plane, creatorOf));
        break;
      case "body":
        out.push(creatorOf(r.body));
        if (r.part) out.push(stepOfName(r.part.name));
        break;
      case "objects":
        for (const o of r.objects) out.push(r.source === "bodies" ? creatorOf(o) : o);
        break;
      case "count":
        break;
    }
  }
  return out;
}

