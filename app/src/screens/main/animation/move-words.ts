// How the timeline names things: the name of a row, the few words on a bar and the sentence of a warning. A move only stores ids, so the names of what was there
// are remembered while the window is open: a movement whose part was deleted can still say which part that was. Pure, tested in Node.
import type { MoveMark } from "../../../animation/index.ts";
import { movingSide } from "../../../document/joints.ts";
import type { AnimationMove, HalfCubeDocument, LengthUnit } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import { placeNames } from "../../../model/occurrence-edit.ts";
import { valueText } from "../joint-motion-text.ts";
import { rowKeyOf, secondsText, type TimelineRow } from "./timeline-model.ts";

/** How values are written: the length unit of the document and the decimal sign of the language. */
export interface ValueFormat {
  readonly unit: LengthUnit;
  readonly unitLabel: string;
  readonly decimalComma: boolean;
}

/** Names by the ids of parts (occurrences and bodies) and of joints, with those of things that are gone. */
export interface Names {
  readonly parts: Map<string, string>;
  readonly joints: Map<string, string>;
  /** The part a joint moved. */
  readonly movedBy: Map<string, string>;
}

export const emptyNames = (): Names => ({ parts: new Map(), joints: new Map(), movedBy: new Map() });

export function rememberNames(names: Names, doc: Pick<HalfCubeDocument, "components" | "occurrences" | "joints">): void {
  for (const c of doc.components) for (const b of c.bodies) names.parts.set(b.id, b.name);
  for (const [id, name] of placeNames(doc)) names.parts.set(id, name);
  for (const j of doc.joints ?? []) {
    names.joints.set(j.id, j.name);
    const part = movingSide(j).path[0];
    if (part !== undefined) names.movedBy.set(j.id, part);
  }
}

type Doc = Pick<HalfCubeDocument, "components" | "occurrences" | "joints" | "views">;

export const partExists = (doc: Doc, id: string): boolean => (doc.occurrences ?? []).some((o) => o.id === id) || doc.components.some((c) => c.bodies.some((b) => b.id === id));

/** The component whose colour a part's row carries: that of the occurrence, else that of the body. */
export function componentOfPart(doc: Doc, part: string): string | null {
  return (doc.occurrences ?? []).find((o) => o.id === part)?.component ?? doc.components.find((c) => c.bodies.some((b) => b.id === part))?.id ?? null;
}

export interface RowName {
  readonly name: string;
  /** The part of the row, when it is one. */
  readonly part: string | null;
}

export function rowName(t: Translate, doc: Doc, row: Pick<TimelineRow, "key">, names: Names): RowName {
  const [kind, id = ""] = row.key.split(":", 2);
  if (kind === "part") return { name: names.parts.get(id) ?? t("main.animationTimeline.rowPartGone"), part: partExists(doc, id) ? id : null };
  if (kind === "joint") {
    const part = names.movedBy.get(id);
    const name = doc.joints?.some((j) => j.id === id) ? names.joints.get(id) : part !== undefined ? names.parts.get(part) : undefined;
    return { name: name ?? t("main.animationTimeline.rowJointGone"), part: null };
  }
  const words = { explode: "rowExplode", view: "rowView", turntable: "rowTurntable", text: "rowText" } as const;
  return { name: t(`main.animationTimeline.${words[kind as keyof typeof words]}`), part: null };
}

const noTurn = (q: { x: number; y: number; z: number; w: number }): boolean => Math.abs(q.w) > 1 - 1e-9;
const noOffset = (v: { x: number; y: number; z: number }): boolean => Math.hypot(v.x, v.y, v.z) < 1e-6;

/** The few words on a bar: where the move ends. `lost`: what it moved is gone. */
export function moveWords(t: Translate, doc: Doc, move: AnimationMove, format: ValueFormat, lost = false): string {
  if (lost) {
    if (move.kind === "joint") return t("main.animationTimeline.rowJointGone");
    if (move.kind === "place" || move.kind === "fade") return t("main.animationTimeline.rowPartGone");
  }
  switch (move.kind) {
    case "joint": {
      const rest = doc.joints?.find((j) => j.id === move.joint)?.values[move.index];
      if (rest !== undefined && Math.abs(rest - move.to) < 1e-9) return t("main.animationTimeline.doesBack");
      return t("main.animationTimeline.doesTo", { value: valueText(move.to, move.unit === "deg" ? "angle" : "length", format.unit, format.unitLabel, format.decimalComma) });
    }
    case "place": {
      const moved = !noOffset(move.offset);
      const turned = !noTurn(move.turn);
      return t(`main.animationTimeline.${moved && turned ? "doesShiftTurn" : turned ? "doesTurn" : moved ? "doesShift" : "doesBack"}`);
    }
    case "explode":
      return t(move.to > 0 ? "main.animationTimeline.doesExplode" : "main.animationTimeline.doesImplode");
    case "fade":
      return t(move.hidden ? "main.animationTimeline.doesHide" : "main.animationTimeline.doesShow");
    case "view":
      return doc.views?.find((v) => v.id === move.view)?.name ?? t("main.animationTimeline.rowView");
    case "turntable":
      return t("main.animationTimeline.doesGoRound", { value: String(move.by) });
    case "text":
      return t("main.animationTools.text.quoted", { text: move.text });
  }
}

/** A move as one reads it: the part and where it ends. */
export function moveTitle(t: Translate, doc: Doc, move: AnimationMove, names: Names, format: ValueFormat): string {
  return `${rowName(t, doc, { key: rowKeyOf(doc, move) }, names).name} ${moveWords(t, doc, move, format)}`;
}

export const barLabel = (t: Translate, name: string, words: string, move: Pick<AnimationMove, "start" | "duration">, comma: boolean): string =>
  t("main.animationTimeline.bar", { name, does: words, from: secondsText(move.start, comma), to: secondsText(move.start + move.duration, comma) });

/** The sentence of a warning of a move. */
export function warningText(t: Translate, doc: Doc, move: AnimationMove, mark: MoveMark, names: Names, format: ValueFormat): string {
  switch (mark.kind) {
    case "lost": {
      if (move.kind === "view") return t("main.animationTimeline.goneView");
      if (move.kind === "joint") {
        // A joint that is still there lost the value the move was about (another kind now): what it moved is gone all the same.
        const name = names.joints.get(move.joint);
        return name === undefined ? t("main.animationTimeline.goneJointUnnamed") : t("main.animationTimeline.goneJoint", { name });
      }
      const part = move.kind === "place" ? move.part : move.kind === "fade" ? move.target : "";
      const name = names.parts.get(part);
      return name === undefined ? t("main.animationTimeline.gonePartUnnamed") : t("main.animationTimeline.gonePart", { name });
    }
    case "limit":
    case "reached": {
      const kind = move.kind === "joint" && move.unit === "deg" ? "angle" : "length";
      return t(`main.animationTimeline.${mark.kind}`, { value: valueText(mark.value, kind, format.unit, format.unitLabel, format.decimalComma) });
    }
    case "suppressed":
    case "noReference":
    case "fixed":
    case "jointed":
    case "overlap":
      return t(`main.animationTimeline.${mark.kind}`);
  }
}
