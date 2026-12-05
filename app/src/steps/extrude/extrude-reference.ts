// The input of an extrusion that cannot be found any more: a face an earlier step removed (reference lost), a face an earlier step cut
// into pieces (ambiguous), or a sketch area the sketch no longer has. Pure functions: what the dialog shows for it, in which words,
// and which pieces the view marks. Nothing here chooses a replacement: whatever is lost stays lost until the user picks again, and the
// pieces are only shown, never taken.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import { endedBodyWords } from "../common/ended-body.ts";
import { endedBodyOf } from "../common/reference-problem.ts";
import type { ExtrudeState } from "./extrude-command.ts";

/** What of the input is wrong. A face names what was stored; a sketch area has no stored name (it is a key of the sketch's own areas). */
export interface InputReference {
  kind: "lost" | "ambiguous";
  input: "face" | "profile";
  /** The body the stored face points into, and the persistent name stored for it (a face input only). */
  body?: string;
  name?: string;
  /** The names of the pieces an ambiguous face was cut into, in the order of their numbers; empty otherwise. */
  pieces: readonly string[];
  /** The body of the face is gone: the step that took it out of the result or used it up (body_ended). Then the face cannot be found for that reason. */
  ended?: { body: string; step: string };
}

/** The problem codes that say a face input is gone ("face_not_found" is the older name of "reference_lost"). */
const FACE_CODES: ReadonlySet<string> = new Set(["reference_lost", "reference_ambiguous", "face_not_found"]);

/**
 * What the dialog has to say about the input of the step: lost, ambiguous, or null while it is fine. A face input is lost when the
 * engine's answer for the step says so (its problem names this step's field "face"); a sketch area is lost once the sketch no longer
 * has it (the command drops it, never guesses another). A refusal that names another step or field is not this input's.
 */
export function inputReference(s: Pick<ExtrudeState, "featureId" | "face" | "profile" | "profileGone" | "failure">): InputReference | null {
  if (s.face) {
    const failure = s.failure;
    // The body of the chosen face was removed or used up by an earlier step: the face is lost, and the line says by which step.
    const ended = failure && (failure.kind === "preview" || failure.kind === "rejected") ? endedBodyOf(failure.problem) : null;
    if (ended !== null && ended.body === s.face.body) return { kind: "lost", input: "face", body: ended.body, name: s.face.face, pieces: [], ended };
    if (!failure || (failure.kind !== "preview" && failure.kind !== "rejected") || !FACE_CODES.has(failure.problem.code)) return null;
    const issue = failure.problem.reference;
    if (issue && (issue.step !== s.featureId || issue.field !== "face")) return null;
    const ambiguous = failure.problem.code === "reference_ambiguous";
    return { kind: ambiguous ? "ambiguous" : "lost", input: "face", body: issue?.body ?? s.face.body, name: issue?.name ?? s.face.face, pieces: ambiguous ? (issue?.pieces ?? []) : [] };
  }
  if (s.profile === null && s.profileGone) return { kind: "lost", input: "profile", pieces: [] };
  return null;
}

/** The names the view may mark as the pieces of an ambiguous face: only what the engine listed, as a body and persistent names. */
export function pieceFaces(reference: InputReference | null): { body: string; face: string }[] {
  if (!reference || reference.kind !== "ambiguous" || reference.body === undefined) return [];
  const body = reference.body;
  return reference.pieces.map((face) => ({ body, face }));
}

/** "<step>:<role>[:<origin>][#<piece>]" of a step's own faces, with the role words the dialog knows (start, end, side). */
const FACE_NAME = /^([^:#]+):(start|end|side)(?::[^#]*)?(?:#(\d+))?$/;

/**
 * A stored face name in words: "Endfläche von Extrusion1", "Seitenfläche von Extrusion1 (Stück 2)". A name this does not know (another
 * role, a step that is gone) is shown as it is stored; the technical form always stays in the details of the notice.
 */
export function faceNameWords(t: Translate, doc: Pick<HalfCubeDocument, "timeline">, name: string): string {
  const match = FACE_NAME.exec(name);
  const step = match ? doc.timeline.find((f) => f.id === match[1]) : undefined;
  if (!match || !step) return name;
  const role = match[2] === "start" ? t("steps.extrude.roleStart") : match[2] === "end" ? t("steps.extrude.roleEnd") : t("steps.extrude.roleSide");
  const words = t("steps.extrude.faceOf", { role, step: step.name });
  return match[3] === undefined ? words : t("steps.extrude.facePiece", { name: words, n: Number(match[3]) });
}

/** The name of a body for the texts: its name in the document, else (the body is not in the document) its id. */
export function bodyName(doc: Pick<HalfCubeDocument, "components">, id: string): string {
  return doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;
}

/** The words in the selection field itself: short, so the field and its "Neu wählen" stay in one line of the dialog. */
export function referenceFieldText(t: Translate, reference: InputReference): string | undefined {
  if (reference.kind !== "ambiguous") return undefined;
  return reference.pieces.length > 0 ? t("steps.extrude.ambiguousField", { n: reference.pieces.length }) : t("steps.extrude.ambiguousFieldNone");
}

/** The tooltip of the field: what was stored and why it does not work. */
export function referenceTip(t: Translate, doc: Pick<HalfCubeDocument, "timeline">, reference: InputReference): string {
  if (reference.input === "profile") return t("steps.extrude.profileLostTip");
  const name = faceNameWords(t, doc, reference.name ?? "");
  return reference.kind === "ambiguous" ? t("steps.extrude.ambiguousTip", { name, n: reference.pieces.length }) : t("steps.extrude.lostTip", { name });
}

/**
 * The line under the distance field while the input is wrong or being chosen again: what to do, in one or two lines. Never an error
 * sentence of the engine (that is in the notice under the dialog); `repicking` is the calm "now click it" after "Neu wählen".
 */
export function referenceHint(t: Translate, reference: InputReference | null, repicking: boolean, doc?: Pick<HalfCubeDocument, "timeline" | "components">): { text: string; problem: boolean } | null {
  if (repicking) return { text: t("steps.extrude.repickHint"), problem: false };
  if (!reference) return null;
  if (reference.ended && doc) {
    const words = endedBodyWords(t, doc, { code: "body_ended", refs: [reference.ended.body, reference.ended.step] });
    if (words !== null) return { text: words, problem: true };
  }
  if (reference.input === "profile") return { text: t("steps.extrude.profileLostHint"), problem: true };
  return { text: t(reference.kind === "ambiguous" ? "steps.extrude.ambiguousHint" : "steps.extrude.lostHint"), problem: true };
}
