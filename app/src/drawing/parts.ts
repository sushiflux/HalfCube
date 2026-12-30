// The parts list of a drawing as data: which bodies of the model are one part (equal in shape by drawing.parts, and of the same material), in which row each stands, under
// which number, and what changed since the user last accepted a row. A number belongs to its row for good: adding or removing parts never renumbers the others.
// Nothing here looks for a lost body by resemblance; only the engine's proof that two bodies are equal makes them one part. Pure functions.
import type { Drawing, DrawingPart, DrawingPartSize, HalfCubeDocument } from "../document/types.ts";
import type { DrawingEqualBody } from "../engine/generated/protocol.ts";
import { materialOfBody } from "../materials/physical.ts";
import { CHANGED_FROM_MM, type ShownBody } from "./types.ts";

/** A body the drawing shows, once however often it is placed. */
export interface PartBody {
  readonly id: string;
  /** What a row without a name of its own is called. */
  readonly name: string;
  /** Id of its material; bodies of different materials are different parts. */
  readonly material?: string;
  readonly materialName?: string;
  /** A mesh has no exact shape: it is never equal to another body and has no true size. */
  readonly mesh?: true;
  /** At how many places the drawing shows it. */
  readonly places: number;
}

/** What drawing.parts said of a body: the first body it is equal to (possibly itself) and its true size. */
export interface EqualBody {
  readonly same: string;
  readonly size?: DrawingPartSize;
}

export type PartState = "ok" | "changed" | "lost" | "new" | "unknown";

export interface ListRow {
  /** The id of the stored row, or "new:" and the first body for one the list does not have yet. Stable between two calls. */
  readonly key: string;
  readonly part?: string;
  /** Absent for a new row: it gets one when the user accepts it. */
  readonly number?: number;
  readonly state: PartState;
  readonly name: string;
  /** Empty when the part has none. */
  readonly material: string;
  /** What the model has now; for a lost or unknown row what was last accepted. */
  readonly count: number;
  readonly size?: DrawingPartSize;
  /** The bodies that make up the row now, in the order of the document; for a lost row those it was accepted with. */
  readonly bodies: readonly string[];
  /** The row is left out of the list and its number of the sheets. */
  readonly off?: true;
  /** What was last accepted, of a row that changed. */
  readonly accepted?: { readonly count: number; readonly size?: DrawingPartSize };
}

/**
 * The shown bodies of a drawing as the list takes them, in the order of the document. A body the drawing does not show is not there. `meshes`: the ids of those the
 * computed model says are meshes.
 */
export function partBodies(doc: Pick<HalfCubeDocument, "components" | "materials">, shown: readonly Pick<ShownBody, "body">[], meshes: ReadonlySet<string> = new Set()): PartBody[] {
  const places = new Map<string, number>();
  for (const s of shown) places.set(s.body, (places.get(s.body) ?? 0) + 1);
  return doc.components
    .flatMap((c) => c.bodies)
    .flatMap((body): PartBody[] => {
      const n = places.get(body.id);
      if (n === undefined) return [];
      const material = materialOfBody(doc, body);
      return [
        {
          id: body.id,
          name: body.name,
          ...(material ? { material: material.id, materialName: material.name } : {}),
          ...(meshes.has(body.id) ? { mesh: true as const } : {}),
          places: n,
        },
      ];
    });
}

/** The answer of drawing.parts by body id. `request`: the ids that were asked, in their order. A body that is not in the answer was not built (or is a mesh). */
export function equalBodies(request: readonly string[], answer: readonly DrawingEqualBody[]): Map<string, EqualBody> {
  return new Map(answer.map((b) => [b.body, { same: request[b.same] ?? b.body, ...(b.size ? { size: b.size } : {}) }]));
}

const dimensionsOf = (size: DrawingPartSize): readonly [number, number, number] =>
  size.kind === "board" ? [size.length, size.width, size.thickness] : [size.length, size.diameter, size.diameter];

export function sameSize(a: DrawingPartSize | undefined, b: DrawingPartSize | undefined): boolean {
  if (!a || !b) return a === b;
  const x = dimensionsOf(a), y = dimensionsOf(b);
  return a.kind === b.kind && x.every((n, i) => Math.abs(n - y[i]!) < CHANGED_FROM_MM);
}

/** The bodies that are one part now. A body the engine could not read has no group. */
function groupOf(body: PartBody, equal: ReadonlyMap<string, EqualBody>): string | undefined {
  if (body.mesh) return `mesh ${body.id}`;
  const answer = equal.get(body.id);
  return answer && `${answer.same} ${body.material ?? ""}`;
}

export interface ListInput {
  /** The stored rows of the drawing (Drawing.parts). */
  readonly parts: readonly DrawingPart[];
  /** From partBodies: in the order of the document. */
  readonly bodies: readonly PartBody[];
  readonly equal: ReadonlyMap<string, EqualBody>;
}

export interface PartsList {
  /** The stored rows in their order, then the new ones in the order they would get their numbers. */
  readonly rows: readonly ListRow[];
  /** Bodies in no row that the engine could not read (not built): nobody can say which part they are. */
  readonly unread: readonly string[];
}

const collator = new Intl.Collator("de", { numeric: true });

/** Sizes are compared in steps of the smallest change that counts, so that noise of the calculation never changes an order. */
const step = (mm: number): number => Math.round(mm / CHANGED_FROM_MM);

/** By material, then length, width and thickness falling, then as in the document; a part without material or size stands behind those with. */
function inListOrder(order: ReadonlyMap<string, number>): (a: ListRow, b: ListRow) => number {
  return (a, b) => {
    if (a.material !== b.material) return a.material === "" ? 1 : b.material === "" ? -1 : collator.compare(a.material, b.material);
    if (!a.size !== !b.size) return a.size ? -1 : 1;
    if (a.size && b.size) {
      const x = dimensionsOf(a.size), y = dimensionsOf(b.size);
      for (let i = 0; i < 3; i++) if (step(x[i]!) !== step(y[i]!)) return step(y[i]!) - step(x[i]!);
    }
    return (order.get(a.bodies[0] ?? "") ?? 0) - (order.get(b.bodies[0] ?? "") ?? 0);
  };
}

/**
 * The list as it stands now. A stored row keeps the group of its own bodies that is most like what was accepted; bodies that are new to the model join the first row of
 * their group, else they make a new row. Two rows whose parts became equal both stay, each under its number with its own bodies.
 */
export function listRows({ parts, bodies, equal }: ListInput): PartsList {
  const byId = new Map(bodies.map((b) => [b.id, b]));
  const order = new Map(bodies.map((b, i) => [b.id, i]));
  const groups = new Map(bodies.map((b) => [b.id, groupOf(b, equal)]));
  const countOf = (ids: readonly string[]): number => ids.reduce((n, id) => n + (byId.get(id)?.places ?? 0), 0);
  const sizeOf = (ids: readonly string[]): DrawingPartSize | undefined => {
    for (const id of ids) {
      const size = equal.get(id)?.size;
      if (size && !byId.get(id)?.mesh) return size;
    }
    return undefined;
  };

  // Which group each row goes on with, and which row takes what is new to a group.
  const rowOfBody = new Map<string, DrawingPart>();
  const claimed = new Map<string, string>();
  const takes = new Map<string, DrawingPart>();
  for (const part of parts) {
    const own = new Map<string, string[]>();
    for (const id of part.bodies) {
      rowOfBody.set(id, part);
      const group = groups.get(id);
      if (group !== undefined) own.set(group, [...(own.get(group) ?? []), id]);
    }
    const rank = ([, ids]: [string, string[]]): readonly number[] => [sameSize(sizeOf(ids), part.size) ? 0 : 1, -countOf(ids), Math.min(...ids.map((id) => order.get(id)!))];
    const [best] = [...own].sort((a, b) => {
      const x = rank(a), y = rank(b);
      return x[0]! - y[0]! || x[1]! - y[1]! || x[2]! - y[2]!;
    });
    if (!best) continue;
    claimed.set(part.id, best[0]);
    if (!takes.has(best[0])) takes.set(best[0], part);
  }

  const members = new Map<string, string[]>();
  const fresh = new Map<string, string[]>();
  const unread: string[] = [];
  const unreadIn = new Set<string>();
  const add = (map: Map<string, string[]>, key: string, id: string): void => {
    const list = map.get(key);
    if (list) list.push(id);
    else map.set(key, [id]);
  };
  for (const body of bodies) {
    const group = groups.get(body.id);
    const stored = rowOfBody.get(body.id);
    if (group === undefined) {
      if (stored) {
        add(members, stored.id, body.id);
        unreadIn.add(stored.id);
      } else unread.push(body.id);
      continue;
    }
    const row = stored && claimed.get(stored.id) === group ? stored : takes.get(group);
    if (row) add(members, row.id, body.id);
    else add(fresh, group, body.id);
  }

  const nameOf = (ids: readonly string[]): string => byId.get(ids[0] ?? "")?.name ?? "";
  const materialOf = (ids: readonly string[]): string => byId.get(ids[0] ?? "")?.materialName ?? "";

  const stored = parts.map((part): ListRow => {
    const ids = members.get(part.id) ?? [];
    const state: PartState = ids.length === 0 ? "lost" : unreadIn.has(part.id) ? "unknown" : countOf(ids) === part.count && sameSize(sizeOf(ids), part.size) ? "ok" : "changed";
    // Nothing can be read of a lost row or one with an unread body: it shows what was accepted.
    const held = state === "lost" || state === "unknown";
    const size = held ? part.size : sizeOf(ids);
    return {
      key: part.id,
      part: part.id,
      number: part.number,
      state,
      name: part.name ?? nameOf(ids),
      material: materialOf(ids),
      count: held ? part.count : countOf(ids),
      ...(size ? { size } : {}),
      bodies: ids.length ? ids : part.bodies,
      ...(part.off ? { off: true as const } : {}),
      ...(state === "changed" ? { accepted: { count: part.count, ...(part.size ? { size: part.size } : {}) } } : {}),
    };
  });

  const made = [...fresh.values()].map((ids): ListRow => {
    const size = sizeOf(ids);
    return { key: `new:${ids[0]!}`, state: "new", name: nameOf(ids), material: materialOf(ids), count: countOf(ids), ...(size ? { size } : {}), bodies: ids };
  });
  return { rows: [...stored, ...made.sort(inListOrder(order))], unread };
}

/**
 * The stored rows after the user accepted: all rows, or those named by their keys. A changed row takes what the model has now, a lost one goes away, a new one gets the next
 * number above every number the list had. Rows that are not accepted stay as they are, except that a body an accepted row took over leaves them, and a row that lost its last
 * body this way goes away. Undefined: no row is left,
 * the drawing has no list. `newId`: DocumentStore.newId("z").
 */
export function acceptRows(parts: readonly DrawingPart[], list: PartsList, keys: "all" | ReadonlySet<string>, newId: () => string): DrawingPart[] | undefined {
  const wanted = (row: ListRow): boolean => keys === "all" || keys.has(row.key);
  const rows = new Map(list.rows.map((r) => [r.key, r]));
  // An unchanged row is written anew as well: a body that joined it in place of another one is part of what was accepted.
  const rewritten = (row: ListRow): boolean => row.state === "ok" || (row.state === "changed" && wanted(row));
  const taken = new Set(list.rows.filter((r) => rewritten(r) || (r.state === "new" && wanted(r))).flatMap((r) => r.bodies));
  const kept = parts.flatMap((part): DrawingPart[] => {
    const row = rows.get(part.id)!;
    if (row.state === "lost" && wanted(row)) return [];
    if (rewritten(row)) {
      const { size: _size, ...rest } = part;
      // As it was, to the object: accepting what has not changed is no change of the document.
      if (row.count === part.count && sameSize(row.size, part.size) && row.bodies.join() === part.bodies.join()) return [part];
      return [{ ...rest, bodies: [...row.bodies], count: row.count, ...(row.size ? { size: row.size } : {}) }];
    }
    const bodies = part.bodies.filter((b) => !taken.has(b));
    // Every body of the row is in an accepted one now, and a body belongs to one row only: the row has gone up in the other one.
    if (bodies.length === 0) return [];
    return [bodies.length === part.bodies.length ? part : { ...part, bodies }];
  });
  let number = parts.reduce((n, p) => Math.max(n, p.number), 0);
  const added = list.rows
    .filter((r) => r.state === "new" && wanted(r))
    .map((r): DrawingPart => ({ id: newId(), number: ++number, bodies: [...r.bodies], count: r.count, ...(r.size ? { size: r.size } : {}) }));
  const out = [...kept, ...added];
  return out.length ? out : undefined;
}

/**
 * The rows no sheet of the drawing shows, in a drawing that has sheets for its parts: accepting a change can leave a row without one. A row that is left out of the list, is
 * gone or has no number yet needs none. The sheet of a body that is gone is that of its stored row (needs.ts, targetNow).
 */
export function rowsWithoutSheet({ sheets, parts = [] }: Pick<Drawing, "sheets" | "parts">, rows: readonly ListRow[]): ListRow[] {
  const shown = new Set(sheets.flatMap((s) => (s.target?.kind === "body" ? [s.target.body] : [])));
  if (shown.size === 0) return [];
  const present = new Set(rows.filter((r) => r.state !== "lost").flatMap((r) => r.bodies));
  const stored = new Map(parts.map((p) => [p.id, p]));
  return rows.filter((r) => {
    if (r.part === undefined || r.off || r.state === "lost") return false;
    const gone = stored.get(r.part)?.bodies.filter((b) => !present.has(b)) ?? [];
    return ![...r.bodies, ...gone].some((b) => shown.has(b));
  });
}

/** A first parts list: every part, numbered from 1 in the order of the list. Undefined: there is no part. */
export function makeParts(bodies: readonly PartBody[], equal: ReadonlyMap<string, EqualBody>, newId: () => string): DrawingPart[] | undefined {
  return acceptRows([], listRows({ parts: [], bodies, equal }), "all", newId);
}
