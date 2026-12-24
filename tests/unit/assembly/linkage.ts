// Assemblies with loops for the tests of solve.ts and of the engine: a four-bar linkage and a tower of them with any number of parts.
import type { Frame } from "../../../app/src/assembly/frame.ts";
import { makeFrame } from "../../../app/src/assembly/frame.ts";
import type { JointSpec } from "../../../app/src/assembly/joint-types.ts";
import { composePlacements, type Placement } from "../../../app/src/assembly/placement.ts";
import type { TreeJoint, TreePart } from "../../../app/src/assembly/tree.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

export const at = (x: number, y: number, z = 0): Frame => {
  const f = makeFrame([x, y, z], [0, 0, 1], [1, 0, 0]);
  if (!f.ok) throw new Error("frame");
  return f.frame;
};
export const turned = (angle: number, move: Vec3 = [0, 0, 0]): Placement => ({ move, turn: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)] });

const REVOLUTE: JointSpec = { type: "revolute" };
const hinge = (id: string, a: string, frameA: Frame, b: string, frameB: Frame, value: number): TreeJoint => ({ id, a, b, frameA, frameB, spec: REVOLUTE, values: [value] });

export interface LinkedParts {
  parts: TreePart[];
  joints: TreeJoint[];
}

export const BAR = { ground: 100, crank: 30, coupler: 90, rocker: 70 };

/** Angles of the rocker and the coupler for an angle of the crank (law of cosines), in the position with the coupler above. */
export function barAngles(theta: number): { rocker: number; coupler: number } {
  const p = [BAR.crank * Math.cos(theta), BAR.crank * Math.sin(theta)] as const;
  const f = Math.hypot(p[0] - BAR.ground, p[1]);
  const rocker = Math.atan2(p[1], p[0] - BAR.ground) - Math.acos((BAR.rocker ** 2 + f ** 2 - BAR.coupler ** 2) / (2 * BAR.rocker * f));
  const q = [BAR.ground + BAR.rocker * Math.cos(rocker), BAR.rocker * Math.sin(rocker)] as const;
  return { rocker, coupler: Math.atan2(q[1] - p[1], q[0] - p[0]) };
}

/** Ground, crank, coupler and rocker of a flat linkage with the crank at the given angle. */
export function fourBar(theta: number): LinkedParts {
  const { rocker, coupler } = barAngles(theta);
  return {
    parts: [
      { id: "ground", placement: turned(0), fixed: true },
      { id: "crank", placement: turned(theta) },
      { id: "coupler", placement: turned(coupler, [BAR.crank * Math.cos(theta), BAR.crank * Math.sin(theta), 0]) },
      { id: "rocker", placement: turned(rocker, [BAR.ground, 0, 0]) },
    ],
    joints: [
      hinge("j1", "ground", at(0, 0), "crank", at(0, 0), theta),
      hinge("j2", "crank", at(BAR.crank, 0), "coupler", at(0, 0), coupler - theta),
      hinge("j3", "rocker", at(BAR.rocker, 0), "coupler", at(BAR.coupler, 0), coupler - rocker),
      hinge("j4", "ground", at(BAR.ground, 0), "rocker", at(0, 0), rocker),
    ],
  };
}

/** Storeys of two leaning posts and a beam, each on the beam of the one below; 1 + 3 * storeys parts, all in one group. */
export function tower(storeys: number): LinkedParts {
  const lean = Math.PI / 2 + 0.2;
  const parts: TreePart[] = [{ id: "p0", placement: turned(0), fixed: true }];
  const joints: TreeJoint[] = [];
  let below = "p0";
  let base = turned(0);
  const top: Vec3 = [50 * Math.cos(lean), 50 * Math.sin(lean), 0];
  for (let i = 0; i < storeys; i++) {
    const [left, right, beam] = [`p${3 * i + 1}`, `p${3 * i + 2}`, `p${3 * i + 3}`];
    parts.push({ id: left, placement: composePlacements(base, turned(lean)) });
    parts.push({ id: right, placement: composePlacements(base, turned(lean, [60, 0, 0])) });
    parts.push({ id: beam, placement: composePlacements(base, turned(0, top)) });
    joints.push(hinge(`j${4 * i + 1}`, below, at(0, 0), left, at(0, 0), lean));
    joints.push(hinge(`j${4 * i + 2}`, below, at(60, 0), right, at(0, 0), lean));
    joints.push(hinge(`j${4 * i + 3}`, left, at(50, 0), beam, at(0, 0), -lean));
    joints.push(hinge(`j${4 * i + 4}`, right, at(50, 0), beam, at(60, 0), -lean));
    below = beam;
    base = composePlacements(base, turned(0, top));
  }
  return { parts, joints };
}
