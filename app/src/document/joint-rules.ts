// What a document with joints has to keep (document/joints.ts says what they mean). The engine's twin is engine/src/model/joints.cpp, with the same sentences;
// both are held against one list of documents, tests/fixtures/engine/joint-cases.json. Two rules stand elsewhere, with their kind: the ids are unique in the whole
// document (id-rules.ts), and the lengths of a joint are within the model extent (model-limits.ts).
//
// Only called for a document whose components and occurrences are right already. What a side's geometry names is not checked here: a reference the model cannot
// find, or that lies in another space, is a lost reference of the joint at run time ("Bezug fehlt"), not a broken document.
import { DOCUMENT_FORMAT_JOINTS, MAX_COMPONENT_DEPTH } from "../engine/generated/protocol.ts";
import { jointFaults, MAX_DOCUMENT_JOINTS, type JointFault } from "./joints.ts";
import type { HalfCubeDocument, Joint } from "./types.ts";

/** How far the length of a stored turn may be from 1 (assembly/placement.ts takes the same). */
const TURN_TOLERANCE = 1e-6;

/** The number of values of each kind (assembly/joint-types.ts VALUE_KINDS says which are lengths and which angles). */
export const JOINT_VALUE_COUNT: Readonly<Record<Joint["kind"], number>> = { rigid: 0, revolute: 1, slider: 1, cylindrical: 2, pinSlot: 2, planar: 3, ball: 3 };

/** What is wrong with the joints of the document (empty: fine). */
export function jointProblems(doc: HalfCubeDocument): string[] {
  const list = doc.joints;
  if (list === undefined) return [];
  if (doc.format < DOCUMENT_FORMAT_JOINTS) return [`document.joints belongs to the format version ${DOCUMENT_FORMAT_JOINTS}, but the document has the version ${doc.format}.`];
  if (list.length > MAX_DOCUMENT_JOINTS) return [`document.joints has ${list.length} entries; a document has at most ${MAX_DOCUMENT_JOINTS} joints.`];
  const out: string[] = [];
  list.forEach((j, i) => out.push(...entryProblems(j, `document.joints[${i}] (${j.id})`)));
  if (out.length > 0) return out;
  out.push(...linkProblems(list));
  if (out.length > 0) return out;
  const faults = jointFaults(doc);
  list.forEach((j, i) => {
    const fault = faults.get(j);
    if (fault) out.push(faultText(fault, `document.joints[${i}] (${j.id})`));
  });
  return out;
}

function entryProblems(j: Joint, where: string): string[] {
  const out: string[] = [];
  if (j.id === "") out.push(`${where} has an empty id.`);
  const count = JOINT_VALUE_COUNT[j.kind];
  if (j.values.length !== count) out.push(`${where} has ${j.values.length} values; a joint of the kind ${j.kind} has ${count}.`);
  if (!j.values.every(Number.isFinite) || ![j.offset ?? 0, j.angle ?? 0].every(Number.isFinite)) out.push(`${where} has a value that is no finite number.`);
  if (j.asBuilt && (j.offset !== undefined || j.angle !== undefined)) out.push(`${where} is made as built and has an offset or an angle as well; as built, its place is in asBuilt alone.`);
  if (j.asBuilt) {
    const { x, y, z, w } = j.asBuilt.turn;
    if (!(Math.abs(Math.sqrt(x * x + y * y + z * z + w * w) - 1) <= TURN_TOLERANCE)) out.push(`${where}.asBuilt.turn has not the length 1; a turn is a unit quaternion.`);
  }
  for (const side of ["a", "b"] as const) {
    const x = j[side].x;
    if (x && !(Number.isFinite(x.x) && Number.isFinite(x.y) && Number.isFinite(x.z) && Math.hypot(x.x, x.y, x.z) > 1e-12)) out.push(`${where}.${side}.x has no direction.`);
  }
  if (j.limits) {
    if (j.kind === "ball") out.push(`${where} is a ball joint and has limits; a ball joint has none.`);
    else if (j.limits.length !== count) out.push(`${where}.limits has ${j.limits.length} entries; a joint of the kind ${j.kind} has ${count} values.`);
    else
      j.limits.forEach((l, k) => {
        const at = `${where}.limits[${k}]`;
        if (![l.min, l.max, l.rest].every((v) => v === undefined || Number.isFinite(v))) out.push(`${at} has a value that is no finite number.`);
        else if (l.min !== undefined && l.max !== undefined && l.min > l.max) out.push(`${at}.min is above its max.`);
      });
  }
  if (j.link) {
    if (!(Number.isFinite(j.link.ratio) && j.link.ratio !== 0)) out.push(`${where}.link.ratio is no finite number other than 0.`);
    if (count !== 1) out.push(`${where} follows another joint and has ${count} values; only a joint with one value can follow one.`);
  }
  return out;
}

/** What is wrong with the links between joints: each names another joint of the document that has one value and follows none itself. */
function linkProblems(list: readonly Joint[]): string[] {
  const out: string[] = [];
  const byId = new Map(list.map((j) => [j.id, j]));
  list.forEach((j, i) => {
    if (!j.link) return;
    const where = `document.joints[${i}] (${j.id})`;
    const other = byId.get(j.link.joint);
    if (j.link.joint === j.id) out.push(`${where} follows itself.`);
    else if (!other) out.push(`${where}.link names the joint "${j.link.joint}", which the document does not have.`);
    else if (JOINT_VALUE_COUNT[other.kind] !== 1) out.push(`${where}.link names the joint "${other.id}", which has ${JOINT_VALUE_COUNT[other.kind]} values; only a joint with one value can be followed.`);
    else if (other.link) out.push(`${where}.link names the joint "${other.id}", which follows another joint itself.`);
  });
  return out;
}

function faultText(fault: JointFault, where: string): string {
  switch (fault.kind) {
    case "unknownComponent":
      return `${where} lies in the component "${fault.component}", which the document does not have.`;
    case "samePart":
      return fault.part === null
        ? `${where} has both sides on the geometry of its space; a joint joins two different parts.`
        : `${where} has both sides on the part "${fault.part}"; a joint joins two different parts.`;
    case "side": {
      const at = `${where}.${fault.side}`;
      const f = fault.fault;
      switch (f.kind) {
        case "tooLong":
          return `${at}.path has ${f.length} occurrences; a way to a part has at most ${MAX_COMPONENT_DEPTH}.`;
        case "unknown":
          return `${at}.path[${f.index}] names the occurrence "${f.occurrence}", which the document does not have.`;
        case "outside":
          return f.index === 0
            ? `${at}.path[0] (${f.occurrence}) does not lie in the space of "${f.space}", the space of the joint.`
            : `${at}.path[${f.index}] (${f.occurrence}) does not lie in the space of "${f.space}", the component of the occurrence before it.`;
      }
    }
  }
}
