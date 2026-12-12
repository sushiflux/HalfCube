// What a face group entry makes of the mesh bodies it covers: one request per body, and from the answers the coloured triangles, the numbers on the faces and
// the list. The groups of all bodies of the entry are numbered together by their area, the largest first, so the eight largest have eight colours.
//
// A noisy scan can have hundreds of thousands of groups. All are coloured; only the largest carry a number in the view and a row in the list.
import { resolveBodiesTarget } from "../../document/analysis-resolve.ts";
import type { MeshFaceGroupsResult } from "../../engine/generated/protocol.ts";
import type { BodyView } from "../../model/index.ts";
import { floats, uints, xyzWithOrigin } from "../../model/payload.ts";
import type { XyzArray } from "../../viewport/render-origin.ts";
import { GROUP_SERIES } from "../../theme/group-colours.ts";
import { numberPlaces, numberTriangles } from "../../viewport/analysis-groups.ts";
import type { AnalysisNumber, AnalysisSurface } from "../../viewport/types.ts";
import { committedBody, unbuiltNote } from "../common/surfaces.ts";
import type { AnalysisWant, BuildContext, EntryContent, EntryStatus, PlanContext } from "../content.ts";
import type { AnalysisOf } from "../types.ts";

type Entry = AnalysisOf<"meshFaceGroups">;

export const MESH_GROUPS_CHANNEL = "meshFaceGroups";
/** How many groups carry their number in the view, and how many the list names. */
export const MAX_NUMBERS = 100;
export const MAX_ROWS = 200;

/** The groups of one body as the engine sends them. */
export interface MeshGroups {
  readonly meshKey: string;
  /** Per triangle of the body. */
  readonly groups: Uint32Array;
  readonly areas: Float32Array;
  readonly labelPoints: XyzArray;
  readonly labelNormals: Float32Array;
}

export interface GroupRow {
  /** 1 is the largest. */
  readonly number: number;
  readonly body: string;
  /** mm². */
  readonly area: number;
}

export interface MeshGroupsFacts {
  readonly groups: number;
  /** The largest, at most MAX_ROWS. */
  readonly rows: readonly GroupRow[];
  readonly bodies: number;
}

/** The typed arrays of an answer. Throws when they do not fit the payload or each other. */
export function meshGroups(m: MeshFaceGroupsResult, payload: ArrayBuffer | null): MeshGroups {
  const what = (name: string) => `${name} of the face groups of body ${m.body}`;
  const out = {
    meshKey: m.meshKey,
    groups: uints(payload, m.groups, what("groups")),
    areas: floats(payload, m.areas, what("areas")),
    labelPoints: xyzWithOrigin(payload, m.labelPoints, m.labelOrigin, what("label points")),
    labelNormals: floats(payload, m.labelNormals, what("label normals")),
  };
  if (out.groups.length !== m.triangleCount || out.areas.length !== m.groupCount || out.labelPoints.length !== 3 * m.groupCount || out.labelNormals.length !== 3 * m.groupCount)
    throw new Error(`The engine's answer about the ${what("groups")} does not fit its own counts.`);
  return out;
}

const want = (body: BodyView, creaseDeg: number): AnalysisWant<MeshGroups> => ({
  channel: MESH_GROUPS_CHANNEL,
  key: `${body.id}|${body.meshKey}|${creaseDeg}`,
  async ask(service) {
    const { message, payload } = await service.request({ type: "analysis.meshFaceGroups", body: body.id, creaseDeg });
    return meshGroups(message, payload);
  },
});

/** The mesh bodies of the target that are shown; every other body is left as it is. */
const coveredBodies = (ctx: PlanContext, entry: Entry): BodyView[] =>
  resolveBodiesTarget(ctx.doc, entry.target, { visibleOnly: true }).bodies.flatMap((id) => {
    const body = committedBody(ctx.view, id);
    return body?.kind === "mesh" ? [body] : [];
  });

export const meshGroupWants = (ctx: PlanContext, entry: Entry): AnalysisWant<MeshGroups>[] => coveredBodies(ctx, entry).map((b) => want(b, entry.creaseDeg));

interface Part {
  readonly body: BodyView;
  readonly answer: MeshGroups;
}

interface Made {
  readonly meshes: string;
  readonly surfaces: readonly AnalysisSurface[];
  readonly numbers: readonly AnalysisNumber[];
  readonly facts: MeshGroupsFacts;
}

/** The surfaces, numbers and list of the bodies that are answered. */
export function makeGroups(entryId: string, parts: readonly Part[]): Omit<Made, "meshes"> {
  // All groups of the entry one after the other; `first` is where those of a body begin.
  const first: number[] = [];
  let total = 0;
  for (const { answer } of parts) {
    first.push(total);
    total += answer.areas.length;
  }
  const areas = new Float32Array(total);
  parts.forEach(({ answer }, i) => areas.set(answer.areas, first[i]));
  const order = new Uint32Array(total).map((_, i) => i).sort((a, b) => areas[b]! - areas[a]! || a - b);
  const place = new Uint32Array(total);
  order.forEach((group, rank) => (place[group] = rank));
  const partOf = (group: number): number => {
    let i = parts.length - 1;
    while (first[i]! > group) i -= 1;
    return i;
  };

  const surfaces = parts.map(({ body, answer }, i): AnalysisSurface => {
    const { positions, normals, indices } = body.mesh;
    const values = new Float32Array(positions.length / 3);
    // The triangles of a mesh body share no vertices, so a vertex has the colour of its triangle.
    for (let k = 0; k < indices.length; k++) values[indices[k]!] = place[first[i]! + answer.groups[Math.floor(k / 3)]!]! % GROUP_SERIES.length;
    return { key: `${entryId}:${body.id}`, bodyId: body.id, replacesFaces: null, positions, normals, indices, look: { kind: "groups", values }, showEdges: true };
  });

  // The groups of each body that get a number, and where else on them it can stand for a camera that does not see the first place.
  const numbered = parts.map(() => new Set<number>());
  for (const group of order.subarray(0, MAX_NUMBERS)) numbered[partOf(group)]!.add(group - first[partOf(group)]!);
  const places = parts.map(({ body, answer }, i) => numberPlaces(body.mesh.positions, body.mesh.indices, answer.groups, numbered[i]!));
  // Only a section needs these, and a large mesh takes a while: they are looked for once one hides a number.
  const triangles = parts.map(({ body, answer }, i) => {
    let found: ReturnType<typeof numberTriangles> | undefined;
    return (group: number) => (found ??= numberTriangles(body.mesh.positions, body.mesh.indices, answer.groups, numbered[i]!)).get(group) ?? [];
  });

  const numbers: AnalysisNumber[] = [];
  for (let rank = 0; rank < total && numbers.length < MAX_NUMBERS; rank++) {
    const i = partOf(order[rank]!), at = 3 * (order[rank]! - first[i]!);
    const { labelPoints: p, labelNormals: n } = parts[i]!.answer;
    // A group without an area has no side a number could stand on; the others after it are no larger.
    if (n[at] === 0 && n[at + 1] === 0 && n[at + 2] === 0) break;
    numbers.push({
      key: `${entryId}:${rank + 1}`, number: rank + 1, colour: rank % GROUP_SERIES.length, bodyId: parts[i]!.body.id,
      point: [p[at]!, p[at + 1]!, p[at + 2]!], normal: [n[at]!, n[at + 1]!, n[at + 2]!], others: places[i]!.get(at / 3) ?? [],
      triangles: () => triangles[i]!(at / 3),
    });
  }
  const rows = Array.from(order.subarray(0, MAX_ROWS), (group, rank): GroupRow => ({ number: rank + 1, body: parts[partOf(group)]!.body.id, area: areas[group]! }));
  return { surfaces, numbers, facts: { groups: total, rows, bodies: parts.length } };
}

export function buildMeshGroups(ctx: BuildContext, entry: Entry): EntryContent {
  const bodies = coveredBodies(ctx, entry);
  let state: EntryStatus["state"] = bodies.length === 0 ? "empty" : "ready";
  let failure: { code: string; message: string } | null = null;
  const parts: Part[] = [];
  for (const body of bodies) {
    const answer = ctx.answer(want(body, entry.creaseDeg));
    if (answer?.state === "failed") {
      state = "failed";
      failure ??= { code: answer.code, message: answer.message };
    } else if (answer?.state === "ready" && answer.value.meshKey === body.meshKey && answer.value.groups.length === body.mesh.indices.length / 3) {
      parts.push({ body, answer: answer.value });
    } else if (state === "ready") {
      state = "loading";
    }
  }
  // While another angle is being computed the colours stay as they were, as long as the bodies are the same.
  const meshes = bodies.map((b) => `${b.id}@${b.meshKey}`).join(",");
  const previous = ctx.previous<Made>("groups");
  const made =
    state === "loading" && previous?.meshes === meshes ? previous : ctx.memo("groups", [entry.id, meshes, ...parts.map((p) => p.answer)], (): Made => ({ meshes, ...makeGroups(entry.id, parts) }));
  const covered = resolveBodiesTarget(ctx.doc, entry.target).bodies;
  return {
    surfaces: ctx.shaded ? made.surfaces : [],
    numbers: ctx.shaded ? made.numbers : [],
    status: { state, missing: 0, ...(failure ?? {}), ...unbuiltNote(ctx.doc, ctx.view, covered), ...(state !== "empty" ? { facts: made.facts } : {}) },
  };
}
