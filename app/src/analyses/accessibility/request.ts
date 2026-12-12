// What the accessibility display asks of the engine and how it reads the answer: the way the target is looked at from (the stored direction, turned round
// when the entry says flip), the bodies that can cover it (every body that is shown), and one request per target body. Pure functions, tested in Node.
import { resolveSurfaceTarget } from "../../document/index.ts";
import type { Vec3 } from "../../document/types.ts";
import type { AccessibilityResult, BufferRef } from "../../engine/generated/protocol.ts";
import type { SurfaceAnalysis } from "../../model/analysis-service.ts";
import type { BodyView } from "../../model/index.ts";
import { floats, uints, xyzWithOrigin } from "../../model/payload.ts";
import type { AnalysisWant, PlanContext } from "../content.ts";
import { directionOfRef } from "../common/geometry.ts";
import { committedBody, type SurfaceAsk, type SurfaceEntry } from "../common/surfaces.ts";
import type { AnalysisOf } from "../types.ts";

type Entry = AnalysisOf<"accessibility">;

/** The channel of the answers. */
export const ACCESS_CHANNEL = "accessibility";

/**
 * The answer of analysis.accessibility with its buffers as typed arrays on the payload. It brings the mesh it is drawn on: the triangles of the faces, cut where
 * the answer changes. The fields of that mesh are those of the analysis mesh the other kinds draw on.
 */
export interface AccessAnswer extends Pick<SurfaceAnalysis, "body" | "meshKey" | "revision" | "missingFaces" | "positions" | "normals" | "indices"> {
  /** One byte per point: 1 = it can be reached, 0 = it is covered. The three points of a triangle have the same. */
  free: Uint8Array;
  /** The area of what can be reached and of what is covered, mm². */
  freeArea: number;
  coveredArea: number;
}

/** The way the target is looked at from, as a unit vector; null while the model does not have what the direction names. A flipped entry looks from the other side. */
export function viewDirection(ctx: PlanContext, entry: Pick<Entry, "direction" | "flip">): Vec3 | null {
  const d = directionOfRef(ctx, entry.direction);
  return d && (entry.flip ? { x: 0 - d.x, y: 0 - d.y, z: 0 - d.z } : d);
}

/** The bodies that can cover `bodyId`: every other body that is shown and built, mesh bodies included, in document order. */
export function obstaclesOf({ doc, view }: PlanContext, bodyId: string): BodyView[] {
  const shown = resolveSurfaceTarget(doc, { kind: "allBodies" }, { visibleOnly: true }).bodies;
  return shown.filter((id) => id !== bodyId).flatMap((id) => committedBody(view, id) ?? []);
}

const coordinate = (n: number): string => (Object.is(n, -0) ? 0 : n).toFixed(9);

/** Names everything the answer depends on: the body, its version, the faces, the accuracy, the direction and the bodies that cover it with their versions. */
export function accessKey(ask: SurfaceAsk, accuracy: string, direction: Vec3, obstacles: readonly BodyView[]): string {
  const covered = obstacles.map((b) => `${b.id}@${b.meshKey}`).join(",");
  return `${ask.body.id}|${ask.body.meshKey}|${accuracy}|${ask.faces ? ask.faces.join(",") : "*"}|${coordinate(direction.x)},${coordinate(direction.y)},${coordinate(direction.z)}|${covered}`;
}

function bytes(payload: ArrayBuffer | null, ref: BufferRef): Uint8Array {
  const buffer = payload ?? new ArrayBuffer(0);
  if (ref.offset < 0 || ref.byteLength < 0 || ref.offset + ref.byteLength > buffer.byteLength) {
    throw new Error(`The engine answer refers to the accessibility values at bytes ${ref.offset}..${ref.offset + ref.byteLength}, but the payload has ${buffer.byteLength} bytes.`);
  }
  return new Uint8Array(buffer, ref.offset, ref.byteLength);
}

/** The typed arrays of an accessibilityResult. Throws when a buffer does not fit the payload or there is not one value per point. */
export function accessAnswer(m: AccessibilityResult, payload: ArrayBuffer | null): AccessAnswer {
  const what = (name: string) => `${name} of the accessibility of body ${m.body}`;
  const positions = xyzWithOrigin(payload, m.mesh.positions, m.mesh.origin, what("positions"));
  const free = bytes(payload, m.mesh.free);
  if (free.length * 3 !== positions.length) throw new Error(`The engine answer for body ${m.body} has ${free.length} accessibility values for ${positions.length / 3} points.`);
  return {
    body: m.body,
    meshKey: m.meshKey,
    revision: m.revision,
    missingFaces: m.missingFaces,
    positions,
    normals: floats(payload, m.mesh.normals, what("normals")),
    indices: uints(payload, m.mesh.indices, what("indices")),
    free,
    freeArea: m.freeArea,
    coveredArea: m.coveredArea,
  };
}

/** The request for one body of the target: from `direction`, covered by `obstacles`. */
export function accessWant(ask: SurfaceAsk, entry: Pick<SurfaceEntry, "accuracy">, direction: Vec3, obstacles: readonly BodyView[]): AnalysisWant<AccessAnswer> {
  const faces = ask.faces ? [...ask.faces] : null;
  return {
    channel: ACCESS_CHANNEL,
    key: accessKey(ask, entry.accuracy, direction, obstacles),
    async ask(service, signal) {
      // A body with many holes takes a while: the engine stops when no entry needs the answer any more, and the notice "the engine is computing" can cancel it.
      const { message, payload } = await service.request(
        { type: "analysis.accessibility", body: ask.body.id, ...(faces ? { faces } : {}), obstacles: obstacles.map((b) => b.id), direction, accuracy: entry.accuracy },
        { busy: { kind: "other" }, signal },
      );
      return accessAnswer(message, payload);
    },
  };
}
