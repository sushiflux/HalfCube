// A shelf on a wall with three things under it and a row of small diodes along its front, for the specs of the lamps. All in mm, standing on the ground, seen from -y.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { boxOn, cylinderOn, documentWith, sphereOn, type V3 } from "./inspect.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const up = { x: 0, y: 1, z: 0 };
const level = (id: string, height: number) => ({ id, type: "constructionPlane", name: id, component: "root", visible: false, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(height) } });
const on = <T extends object>(plane: string, step: T) => ({ ...step, plane: { kind: "construction", step: plane, up } });

export const SHELF = { wall: "b1", shelf: "b2", ball: "b3", tin: "b4", block: "b5" } as const;
const DIODES = 12;
export const diodes = Array.from({ length: DIODES }, (_, i) => `b${10 + i}`);
/** The underside of the shelf and the middle of its lower front edge. */
export const UNDER = 600;
export const FRONT: V3 = [0, -65, UNDER];

export function shelfDocument({ withDiodes = false }: { withDiodes?: boolean } = {}): HalfCubeDocument {
  const timeline = [
    boxOn("f1", "Wall", [0, 160], [1400, 30, 850], { body: SHELF.wall }),
    level("f2", UNDER),
    on("f2", boxOn("f3", "Shelf", [0, 40], [1100, 210, 24], { body: SHELF.shelf })),
    level("f4", 80),
    on("f4", sphereOn("f5", "Ball", [-270, 0], 160, { body: SHELF.ball })),
    cylinderOn("f6", "Tin", [0, 20], 120, 220, { body: SHELF.tin }),
    boxOn("f7", "Block", [270, 10], [140, 140, 140], { body: SHELF.block }),
    level("f8", UNDER - 10),
    ...(withDiodes ? diodes.map((body, i) => on("f8", boxOn(`f${20 + i}`, `Diode ${i + 1}`, [90 * (i - (DIODES - 1) / 2), -55], [20, 12, 10], { body }))) : []),
  ];
  const names: [string, string, string][] = [[SHELF.wall, "Wand", "f1"], [SHELF.shelf, "Brett", "f3"], [SHELF.ball, "Kugel", "f5"], [SHELF.tin, "Dose", "f6"], [SHELF.block, "Klotz", "f7"]];
  if (withDiodes) diodes.forEach((id, i) => names.push([id, `Diode ${i + 1}`, `f${20 + i}`]));
  return documentWith(timeline, names.map(([id, name, createdBy]) => ({ id, name, createdBy })));
}

/** The names of the flat face the point lies on and of the edge that is nearest to it, as the engine gave them. */
export const namesAt = (page: Page, body: string, point: V3): Promise<{ face: string; edge: string }> =>
  page.evaluate(
    ([id, [x, y, z]]) => {
      type View = { id: string; faces: { name: string; triangleStart: number; triangleCount: number }[]; edges: { name: string; pointStart: number; pointCount: number }[]; mesh: { positions: ArrayLike<number>; indices: ArrayLike<number>; edgePoints: ArrayLike<number> } };
      const view = (window as unknown as { __halfcube: { model: { getModelView(): { bodies: View[] } } } }).__halfcube.model.getModelView().bodies.find((b) => b.id === id)!;
      const { positions, indices, edgePoints } = view.mesh;
      const at = (list: ArrayLike<number>, i: number): number[] => [list[3 * i]! - x, list[3 * i + 1]! - y, list[3 * i + 2]! - z];
      const cross = (a: number[], b: number[]): number[] => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
      const off = (t: number): number => {
        const [a, b, c] = [0, 1, 2].map((k) => at(positions, indices[3 * t + k]!)) as [number[], number[], number[]];
        const areas = [cross(a, b), cross(b, c), cross(c, a)].map((v) => Math.hypot(...v)), whole = Math.hypot(...cross(b.map((v, i) => v - a[i]!), c.map((v, i) => v - a[i]!)));
        return areas.reduce((sum, v) => sum + v, 0) - whole;
      };
      const faces = view.faces.map((f) => ({ name: f.name, off: Math.min(...Array.from({ length: f.triangleCount }, (_, i) => off(f.triangleStart + i))) }));
      const edges = view.edges.map((e) => {
        const [a, b] = [at(edgePoints, e.pointStart), at(edgePoints, e.pointStart + e.pointCount - 1)];
        return { name: e.name, off: Math.hypot(...a.map((v, i) => (v + b[i]!) / 2)) };
      });
      const least = (list: { name: string; off: number }[]): string => list.reduce((p, q) => (q.off < p.off ? q : p)).name;
      return { face: least(faces), edge: least(edges) };
    },
    [body, point] as const,
  );
