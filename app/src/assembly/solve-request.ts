// assembly.solve as the application asks it: the parts and joints of the tree walk (tree.ts) as the engine reads them, and its answer back as placements and
// values. Nothing is decided here (solve.ts does) and nothing is stored.
import type { AssemblyDrag, AssemblyFrame, AssemblyJoint, AssemblyResult, AssemblySolveCommand, OccurrencePlace, Vec3 as WireVec3 } from "../engine/generated/protocol.ts";
import type { RequestOptions } from "../engine/client.ts";
import type { EngineLink } from "../model/engine-link.ts";
import type { Vec3 } from "../viewport/math.ts";
import type { Frame } from "./frame.ts";
import type { Placement } from "./placement.ts";
import type { TreeJoint, TreePart } from "./tree.ts";

const wire = (v: Vec3): WireVec3 => ({ x: v[0], y: v[1], z: v[2] });
const wireFrame = (f: Frame): AssemblyFrame => ({ origin: wire(f.origin), z: wire(f.z), x: wire(f.x) });
const wirePlace = (p: Placement): OccurrencePlace => ({ move: wire(p.move), turn: { x: p.turn[0], y: p.turn[1], z: p.turn[2], w: p.turn[3] } });

/** The values a joint is to take, one entry per value; null leaves a value free. */
export type Drive = readonly (number | null)[];

/** A point of a part (in its own coordinates) that follows a target (in the coordinates of the placements). */
export interface DragWish {
  readonly part: string;
  readonly point: Vec3;
  readonly target: Vec3;
}

/** A joint the tree walk can use (both frames there, checkJoint without a problem). */
export function assemblyJoint(j: TreeJoint, drive?: Drive): AssemblyJoint {
  const s = j.spec;
  const limits = s.limits;
  const limitOf = (i: number) => {
    const l = limits?.[i];
    return { ...(l?.min === undefined ? {} : { min: l.min }), ...(l?.max === undefined ? {} : { max: l.max }) };
  };
  const driven = (drive ?? []).flatMap((value, index) => (value === null ? [] : [{ index, value }]));
  return {
    id: j.id,
    type: s.type,
    a: j.a,
    b: j.b,
    frameA: wireFrame(j.frameA!),
    frameB: wireFrame(j.frameB!),
    ...(s.flip ? { flip: true } : {}),
    ...(s.asBuilt ? { asBuilt: wirePlace(s.asBuilt) } : { ...(s.offset ? { offset: s.offset } : {}), ...(s.angle ? { angle: s.angle } : {}) }),
    values: [...j.values],
    ...(driven.length > 0 ? { drive: driven } : {}),
    // A joint may name fewer limits than it has values; the engine wants one entry per value. `rest` is none of its business.
    ...(s.type !== "ball" && limits ? { limits: j.values.map((_, i) => limitOf(i)) } : {}),
    ...(s.type === "ball" && s.ball ? { ball: { ...s.ball } } : {}),
  };
}

export interface AssemblyAsk {
  readonly parts: readonly TreePart[];
  readonly joints: readonly TreeJoint[];
  readonly drive?: ReadonlyMap<string, Drive>;
  readonly drag?: DragWish;
  /** Count the degrees of freedom (default). */
  readonly diagnose?: boolean;
}

export function assemblyCommand(ask: AssemblyAsk): Omit<AssemblySolveCommand, "id"> {
  const drag: AssemblyDrag | undefined = ask.drag && { part: ask.drag.part, point: wire(ask.drag.point), target: wire(ask.drag.target) };
  return {
    type: "assembly.solve",
    parts: ask.parts.map((p) => ({ id: p.id, place: wirePlace(p.placement), ...(p.fixed ? { fixed: true } : {}) })),
    joints: ask.joints.map((j) => assemblyJoint(j, ask.drive?.get(j.id))),
    ...(drag ? { drag } : {}),
    ...(ask.diagnose === false ? { diagnose: false } : {}),
  };
}

/** The placement of an answer; the one that was sent when the numbers are the same, so an unmoved part stays the same object. */
export function answeredPlacement(place: OccurrencePlace, sent: Placement | undefined): Placement {
  const { move: m, turn: q } = place;
  if (sent && sent.move[0] === m.x && sent.move[1] === m.y && sent.move[2] === m.z && sent.turn[0] === q.x && sent.turn[1] === q.y && sent.turn[2] === q.z && sent.turn[3] === q.w) return sent;
  return { move: [m.x, m.y, m.z], turn: [q.x, q.y, q.z, q.w] };
}

/** Sends the request. While dragging, a supersedeKey in the options drops the steps that were not answered yet. */
export async function askAssembly(link: Pick<EngineLink, "request">, ask: AssemblyAsk, options?: RequestOptions): Promise<AssemblyResult> {
  return (await link.request(assemblyCommand(ask), options).reply).message;
}
