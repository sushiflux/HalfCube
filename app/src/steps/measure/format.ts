// The words and numbers of a measurement, in the language and the units of the document (document/measured.ts writes the numbers, the same way in every
// checking tool). Pure functions: the state of the tool in, rows of label and value and plain-word notes out. Every row also has its numbers as cells,
// which is what "Kopieren" puts on the clipboard: complete and one per line, so they can be pasted into a table.
import { measuredCell, measuredNumber, measuredText, measuredUnit, type MeasuredKind } from "../../document/measured.ts";
import type { DocumentSettings } from "../../document/types.ts";
import { massCell, massText, massUnitLabel, NO_MASS, type MassFormat } from "../../materials/physical.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MeasuredItem, MeasureResult, Problem, Vec3 } from "../../engine/generated/protocol.ts";
import type { Subject, SubjectWhat } from "./pick.ts";
import type { MeasureState, Phase } from "./session.ts";

export interface MeasureFormat {
  t: Translate;
  decimalComma: boolean;
  settings: DocumentSettings;
  /** The name of a body or a step as the document shows it. */
  names: { body: (id: string) => string; step: (id: string) => string };
  /** What a whole body weighs made of its material (grams for the volume in mm³), null while it has none. Absent: the tool shows no mass. */
  massOf?: (bodyId: string, volumeMm3: number) => number | null;
}

/** One number for the clipboard. `axis` tells the three numbers of a place or a direction apart ("X"); empty: the row has only one. */
export interface ResultCell {
  axis: string;
  value: string;
  unit: string;
}

export interface ResultRow {
  id: string;
  label: string;
  /** The value with its unit. */
  value: string;
  cells: readonly ResultCell[];
  /** The row the looks show large: the distance of two things, the first value of one. */
  primary?: boolean;
}

export interface PickedLine {
  tag: "A" | "B";
  text: string;
}

/** What the window shows of a state: nothing of it is a number that is not the engine's answer for what is picked now. */
export interface MeasureView {
  phase: Phase;
  subtitle: string;
  picked: PickedLine[];
  /** Empty while waiting, failed or nothing is picked. */
  rows: ResultRow[];
  notes: string[];
  /** "waiting": a number is on its way; "failed": the engine could not measure (rows are empty); "none": nothing picked. */
  status: "none" | "waiting" | "failed" | "ready";
  failure: string | null;
}

/** Below this the objects are said to touch (mm): the engine's own tolerance is 1e-7. */
const TOUCH_MM = 1e-6;
/** An angle within this of 0 or 90 degrees is said to be parallel or a right angle. */
const ANGLE_EPS_DEG = 1e-6;

const AXIS_WORD: Record<"x" | "y" | "z", string> = { x: "X", y: "Y", z: "Z" };
const PLANE_WORD: Record<"xy" | "xz" | "yz", string> = { xy: "XY", xz: "XZ", yz: "YZ" };

/** What a row says: the text that is shown and its numbers for the clipboard. */
type Measured = Pick<ResultRow, "value" | "cells">;

const single = (f: MeasureFormat, kind: MeasuredKind, stored: number): Measured => ({ value: measuredText(kind, stored, f), cells: [{ axis: "", value: measuredCell(kind, stored, f), unit: measuredUnit(kind, f.settings) }] });
const ofAxes = (f: MeasureFormat, kind: MeasuredKind, v: Vec3): ResultCell[] => (["x", "y", "z"] as const).map((k) => ({ axis: AXIS_WORD[k], value: measuredCell(kind, v[k], f), unit: measuredUnit(kind, f.settings) }));

const length = (f: MeasureFormat, mm: number): Measured => single(f, "length", mm);
const area = (f: MeasureFormat, mm2: number): Measured => single(f, "area", mm2);
const volume = (f: MeasureFormat, mm3: number): Measured => single(f, "volume", mm3);
const angle = (f: MeasureFormat, deg: number): Measured => single(f, "angle", deg);

/** A mass in the unit of the document; "–" while the body has no material. */
function mass(f: MeasureFormat, grams: number | null): Measured {
  const format: MassFormat = { settings: f.settings, decimalComma: f.decimalComma };
  return { value: massText(grams, format), cells: [{ axis: "", value: grams === null ? NO_MASS : massCell(grams, format), unit: grams === null ? "" : massUnitLabel(f.settings) }] };
}

/** "12,5 mm" and "45°", for the line in the view. */
export const lengthText = (f: MeasureFormat, mm: number): string => measuredText("length", mm, f);
export const angleText = (f: MeasureFormat, deg: number): string => measuredText("angle", deg, f);

/** "X 70 · Y 66 · Z 31 mm" */
function coordinates(f: MeasureFormat, p: Vec3): Measured {
  const c = (mm: number) => measuredNumber("length", mm, f);
  return { value: f.t("steps.measure.coordinates", { x: c(p.x), y: c(p.y), z: c(p.z), unit: measuredUnit("length", f.settings) }), cells: ofAxes(f, "length", p) };
}

/** A unit vector: "0 · 0 · 1" (no unit; the decimals of the angles). */
function direction(f: MeasureFormat, v: Vec3): Measured {
  const c = (n: number) => measuredNumber("direction", n, f);
  return { value: f.t("steps.measure.vector", { x: c(v.x), y: c(v.y), z: c(v.z) }), cells: ofAxes(f, "direction", v) };
}

/** What a picked thing is, in words ("Fläche von Körper1"). */
export function whatText(f: MeasureFormat, what: SubjectWhat): string {
  const t = f.t;
  switch (what.kind) {
    case "body":
    case "face":
    case "edge":
    case "vertex":
      return t(`steps.measure.what.${what.kind}`, { name: f.names.body(what.body) });
    case "sketchLine":
    case "sketchCircle":
    case "sketchArc":
    case "sketchPoint":
      return t(`steps.measure.what.${what.kind}`, { name: f.names.step(what.sketch) });
    case "originPoint":
      return t("steps.measure.what.originPoint");
    case "originAxis":
      return t("steps.measure.what.originAxis", { axis: AXIS_WORD[what.axis] });
    case "originPlane":
      return t("steps.measure.what.originPlane", { plane: PLANE_WORD[what.plane] });
    case "datumPlane":
    case "datumAxis":
    case "datumPoint":
      return t(`steps.measure.what.${what.kind}`, { name: f.names.step(what.step) });
    case "systemPart":
      return t("steps.measure.what.systemPart", { name: f.names.step(what.step), part: t(`steps.measure.part.${what.part}`) });
  }
}

const row = (f: MeasureFormat, id: string, key: Parameters<Translate>[0], measured: Measured, primary = false): ResultRow => ({ id, label: f.t(key), ...measured, ...(primary ? { primary } : {}) });

/** The values of one measured thing. `own` are the values the application knows of a sketch circle or arc. */
export function itemRows(f: MeasureFormat, item: MeasuredItem, subject: Subject): ResultRow[] {
  const rows: ResultRow[] = [];
  const add = (id: string, key: Parameters<Translate>[0], measured: Measured) => rows.push(row(f, id, key, measured, rows.length === 0));
  const own = subject.own;
  if (own) {
    add("radius", "steps.measure.row.radius", length(f, own.radius));
    add("diameter", "steps.measure.row.diameter", length(f, own.radius * 2));
    add("length", own.arc ? "steps.measure.row.arcLength" : "steps.measure.row.circumference", length(f, own.length));
    if (item.point) add("centre", "steps.measure.row.centre", coordinates(f, item.point));
    return rows;
  }
  switch (item.kind) {
    case "body":
      if (item.volume !== undefined) add("volume", "steps.measure.row.volume", volume(f, item.volume));
      if (item.volume !== undefined && f.massOf && subject.what.kind === "body") add("mass", "steps.material.mass.row", mass(f, f.massOf(subject.what.body, item.volume)));
      if (item.area !== undefined) add("area", "steps.measure.row.surface", area(f, item.area));
      break;
    case "face":
      if (item.area !== undefined) add("area", "steps.measure.row.area", area(f, item.area));
      if (item.length !== undefined) add("boundary", "steps.measure.row.boundary", length(f, item.length));
      if (item.radius !== undefined) {
        add("radius", "steps.measure.row.radius", length(f, item.radius));
        if (item.surface !== "torus") add("diameter", "steps.measure.row.diameter", length(f, item.radius * 2));
      }
      if (item.minorRadius !== undefined) add("tube", "steps.measure.row.tubeRadius", length(f, item.minorRadius));
      if (item.center) add("centre", item.surface === "cylinder" || item.surface === "cone" ? "steps.measure.row.axisPoint" : "steps.measure.row.centre", coordinates(f, item.center));
      if (item.direction) add("direction", item.surface === "plane" ? "steps.measure.row.normal" : "steps.measure.row.direction", direction(f, item.direction));
      break;
    case "edge":
      if (item.length !== undefined) add("length", "steps.measure.row.length", length(f, item.length));
      if (item.curve === "ellipse") {
        if (item.radius !== undefined) add("major", "steps.measure.row.semiMajor", length(f, item.radius));
        if (item.minorRadius !== undefined) add("minor", "steps.measure.row.semiMinor", length(f, item.minorRadius));
      } else if (item.radius !== undefined) {
        add("radius", "steps.measure.row.radius", length(f, item.radius));
        add("diameter", "steps.measure.row.diameter", length(f, item.radius * 2));
      }
      if (item.center) add("centre", "steps.measure.row.centre", coordinates(f, item.center));
      if (item.direction && item.curve === "line") add("direction", "steps.measure.row.direction", direction(f, item.direction));
      break;
    case "segment":
      if (item.length !== undefined) add("length", "steps.measure.row.length", length(f, item.length));
      if (item.direction) add("direction", "steps.measure.row.direction", direction(f, item.direction));
      break;
    case "vertex":
    case "point":
      if (item.point) add("position", "steps.measure.row.position", coordinates(f, item.point));
      break;
    case "line":
      if (item.direction) add("direction", "steps.measure.row.direction", direction(f, item.direction));
      break;
    case "plane":
      if (item.direction) add("normal", "steps.measure.row.normal", direction(f, item.direction));
      break;
  }
  return rows;
}

/** The values of two measured things: distance, ΔX, ΔY, ΔZ, angle and what follows from it, centre distance, shared edge. */
function pairRows(f: MeasureFormat, result: MeasureResult, subjects: readonly Subject[], identical: boolean): ResultRow[] {
  const pair = result.pair;
  if (!pair) return [];
  const rows: ResultRow[] = [];
  const centres = subjects.some((s) => s.centreOnly);
  if (pair.distance !== undefined) {
    rows.push(row(f, "distance", centres ? "steps.measure.row.distanceCentres" : "steps.measure.row.distance", length(f, pair.distance), true));
    if (pair.from && pair.to && !identical) {
      const at = (id: string, label: string, d: number) => rows.push({ id, label, ...length(f, d) });
      at("dx", "ΔX", pair.to.x - pair.from.x);
      at("dy", "ΔY", pair.to.y - pair.from.y);
      at("dz", "ΔZ", pair.to.z - pair.from.z);
    }
  }
  if (pair.angleDeg !== undefined) {
    rows.push(row(f, "angle", "steps.measure.row.angle", angle(f, pair.angleDeg), pair.distance === undefined));
    // The supplement only says something when it is another angle than the one itself: not for parallel and not for a right angle.
    if (pair.angleDeg > ANGLE_EPS_DEG && Math.abs(pair.angleDeg - 90) > ANGLE_EPS_DEG) rows.push(row(f, "supplement", "steps.measure.row.supplement", angle(f, 180 - pair.angleDeg)));
  }
  if (pair.centerDistance !== undefined) rows.push(row(f, "centreDistance", "steps.measure.row.centreDistance", length(f, pair.centerDistance)));
  if (pair.sharedEdgeLength !== undefined && pair.sharedEdgeLength > 0) rows.push(row(f, "sharedEdge", "steps.measure.row.sharedEdge", length(f, pair.sharedEdgeLength)));
  return rows;
}

function problemNote(f: MeasureFormat, problem: Problem, what: string): string {
  if (problem.code === "reference_lost") return f.t("steps.measure.note.lost", { what });
  if (problem.code === "reference_ambiguous") return f.t("steps.measure.note.ambiguous", { what });
  return f.t("steps.measure.note.pairProblem");
}

/** The plain words about how the two things lie to each other, and about anything the engine could not do. */
function notesOf(f: MeasureFormat, result: MeasureResult, subjects: readonly Subject[], identical: boolean): string[] {
  const t = f.t;
  const notes: string[] = [];
  const names = subjects.map((s) => whatText(f, s.what));
  [result.a, result.b].forEach((item, i) => {
    if (item?.problem) notes.push(problemNote(f, item.problem, names[i] ?? ""));
  });
  const pair = result.pair;
  if (identical) notes.push(t("steps.measure.note.identical"));
  if (pair?.problem) {
    const meshPair = pair.problem.code === "reference_unsuitable";
    notes.push(meshPair ? t("steps.measure.note.meshPair") : pair.problem.code === "kernel_failed" ? t("steps.measure.note.kernelFailed") : t("steps.measure.note.pairProblem"));
  }
  if (pair && !identical) {
    if (pair.distance !== undefined && pair.distance <= TOUCH_MM) notes.push(pair.sharedEdgeLength !== undefined && pair.sharedEdgeLength > 0 ? t("steps.measure.note.touchingEdge") : t("steps.measure.note.touching"));
    if (pair.angleDeg !== undefined && pair.angleDeg <= ANGLE_EPS_DEG) notes.push(t("steps.measure.note.parallel"));
    else if (pair.angleDeg !== undefined && Math.abs(pair.angleDeg - 90) <= ANGLE_EPS_DEG) notes.push(t("steps.measure.note.rightAngle"));
  }
  if (subjects.some((s) => s.centreOnly) && subjects.length === 2) notes.push(t("steps.measure.note.centreOnly"));
  return notes;
}

/** What the window shows for a state of the tool. */
export function viewOf(f: MeasureFormat, state: MeasureState): MeasureView {
  const { subjects, result, notice } = state;
  const picked: PickedLine[] = subjects.map((s, i) => ({ tag: i === 0 ? "A" : "B", text: whatText(f, s.what) }));
  const subtitle = subjects.length === 0 ? f.t("steps.measure.subtitleNone") : subjects.length === 1 ? f.t("steps.measure.subtitleOne") : f.t("steps.measure.subtitleTwo");
  const notes: string[] = [];
  if (notice) notes.push(f.t(`steps.measure.note.${notice.kind}`));
  const base = { phase: state.phase, subtitle, picked, notes };
  if (result.kind === "none") return { ...base, rows: [], status: "none", failure: null };
  if (result.kind === "waiting") return { ...base, rows: [], status: "waiting", failure: null };
  if (result.kind === "failed") return { ...base, rows: [], status: "failed", failure: f.t("steps.measure.failed", { message: result.message }) };
  const answer = result.answer;
  const identical = subjects.length === 2 && subjects[0]!.key === subjects[1]!.key;
  const rows = subjects.length === 2 ? pairRows(f, answer, subjects, identical) : subjects[0] ? itemRows(f, answer.a, subjects[0]) : [];
  notes.push(...notesOf(f, answer, subjects, identical));
  // A mass that is "–" says why.
  if (rows.some((r) => r.id === "mass" && r.value === NO_MASS)) notes.push(f.t("steps.material.mass.noMaterial"));
  return { ...base, rows, status: "ready", failure: null };
}

/**
 * The whole measurement as text for the clipboard: what is picked, every number, and the notes. One line per number with a tab between its name, the number
 * and its unit, so a paste into a table lands in cells and the numbers can be computed with.
 */
export function copyText(f: MeasureFormat, view: MeasureView): string {
  const lines = [f.t("steps.measure.copyHeading")];
  for (const p of view.picked) lines.push(`${p.tag}\t${p.text}`);
  for (const r of view.rows) for (const c of r.cells) lines.push([c.axis ? `${r.label} ${c.axis}` : r.label, c.value, ...(c.unit ? [c.unit] : [])].join("\t"));
  lines.push(...view.notes);
  return lines.join("\n");
}
