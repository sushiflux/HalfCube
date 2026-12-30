// What the drawing workspace says in words: a problem of the calculation as an error notice, and the warnings of a sheet as plain sentences. Pure.
import type { DrawingProblem, DrawingProblemCode } from "../../../drawing/service.ts";
import type { HoleHint } from "../../../drawing/hole-text.ts";
import type { SheetScene, SheetWarning, ShadeWarning } from "../../../drawing/types.ts";
import { someNames } from "../../../drawing/words.ts";
import type { DrawingView } from "../../../document/types.ts";
import type { Translate } from "../../../i18n/core.ts";
import type { ErrorBlock } from "../../../ui/errorText.ts";
import { symbolNotices } from "./symbols/symbol-words.ts";

/**
 * What a view is called in the window: a section and a detail with their letter, as there can be several. `scene`: the sheet it stands on; a half section that needs no
 * cutting line is called there without a letter, and so it is here.
 */
export function viewTitle(t: Translate, view: Pick<DrawingView, "id" | "kind" | "letter" | "explode" | "cut">, scene?: SheetScene | null): string {
  const { id, kind, letter } = view, half = view.cut?.half !== undefined;
  const name = t(view.explode ? "main.drawing.sheet.exploded" : half ? "main.drawing.sheet.halfSection" : `main.drawing.sheet.views.${kind}`);
  const alone = half && scene?.marks.some((m) => m.kind === "text" && m.owner.kind === "view" && m.owner.id === id && !m.owner.sign && m.text === name) === true;
  return letter && !alone ? `${name} ${kind === "section" ? `${letter}–${letter}` : letter}` : name;
}

/** Which words a problem has. "nothing_shown" is no failure: the empty sheet says why instead. */
const PROBLEM_WORDS = {
  not_built: "model",
  model_failed: "model",
  model_cancelled: "modelCancelled",
  model_busy: "modelBusy",
  engine_down: "engineDown",
  engine_crashed: "engineCrashed",
  engine_refused: "engineRefused",
  cancelled: "cancelled",
  too_large: "tooLarge",
  unsupported: "unsupported",
  broken_answer: "brokenAnswer",
  engine_error: "engineError",
  font: "font",
  internal: "internal",
} as const satisfies Record<Exclude<DrawingProblemCode, "nothing_shown">, string>;

export interface DrawingFailure {
  readonly headline: string;
  readonly code: string;
  readonly details: readonly ErrorBlock[];
  /** "notice" for what the user did on purpose (cancel): calm, no failure. */
  readonly tone: "error" | "notice";
}

export function drawingFailure(t: Translate, problem: DrawingProblem): DrawingFailure | null {
  if (problem.code === "nothing_shown") return null;
  const words = `main.drawingWorkspace.problem.${PROBLEM_WORDS[problem.code]}` as const;
  return {
    headline: t(`${words}.headline`),
    code: `HC-DRAWING-${problem.code.toUpperCase()}`,
    details: [
      { kind: "text", text: t(`${words}.text`) },
      // The technical line of the engine or the program, in its own words.
      ...(problem.cause ? [{ kind: "code" as const, text: problem.cause }] : []),
    ],
    tone: problem.code === "cancelled" ? "notice" : "error",
  };
}

export interface SheetNotice {
  readonly id: string;
  /** "error": something on the sheet could not be made; "remark": the sheet should be checked. */
  readonly tone: "error" | "remark";
  readonly text: string;
}

const HOLE_WORDS = { changed: "holeChanged", unchecked: "holeUnchecked", unclear: "holeUnclear", differ: "holeDiffer" } as const satisfies Record<HoleHint, string>;
const THREAD_WORDS = { changed: "threadChanged", unplaced: "threadUnplaced", noRoom: "threadNoRoom", slanted: "threadSlanted" } as const;
const HALF_WORDS = { uneven: "halfUneven", nothing: "halfNothing", everything: "halfEverything" } as const;
const BROKEN_OUT_WORDS = { overlap: "brokenOutOverlap", noDepth: "brokenOutNoDepth", empty: "brokenOutEmpty", lost: "brokenOutLost", unknown: "brokenOutUnknown" } as const;
type NamedNotice =
  | (typeof HOLE_WORDS)[keyof typeof HOLE_WORDS]
  | (typeof THREAD_WORDS)[keyof typeof THREAD_WORDS]
  | "toleranceUnknown" | "toleranceTooLarge" | "toleranceNotForSize" | "toleranceRounded" | "massWithoutMaterial" | "massWithoutVolume";

type PartWarning = Extract<SheetWarning, { key: string }>;

/** Why the number of a part is not on the sheet; one that is still being looked for says nothing yet. */
const BALLOON_WORDS = [["hidden", "balloonHidden"], ["noRoom", "balloonNoRoom"], ["lost", "balloonLost"], ["unbuilt", "balloonUnbuilt"], ["none", "balloonNone"]] as const;

const MOTHER_OFF = { section: "motherOffSection", detail: "motherOffDetail", auxiliary: "motherOffAuxiliary" } as const;

const SKETCH_WORDS = { sketchLost: "lost", sketchUnknown: "unknown", sketchUnsolved: "unsolved", sketchNoView: "noView" } as const;

const NOT_SHADED = { tooMany: "notShadedTooMany", tooLong: "notShadedTooLong", failed: "notShadedFailed" } as const;
const LEFT_OUT = { mesh: "leftOutMesh", notBuilt: "leftOutNotBuilt", failed: "leftOutFailed", cutFailed: "leftOutCut" } as const;

/**
 * The warnings of a scene as sentences, each once: the same reason in several views is one line that names them, a body left out of several views one line.
 * Changed and lost values are counted by the badge and marked on the sheet; hints the sheet itself writes (too fine, faces without a dimension) are not said
 * twice.
 */
export function sheetNotices(t: Translate, scene: SheetScene, viewName: (view: string) => string): SheetNotice[] {
  const n = "main.drawingWorkspace.notices";
  const empty = new Map<string, Set<string>>();
  const doubtful = new Map<string, Set<string>>();
  const bodies = new Map<string, SheetNotice>();
  let unknown = 0;
  let openings = 0;
  let depths = 0;
  let overlap = false;
  let doesNotFit = false;
  const failedSteps: string[] = [];
  const plain: SheetNotice[] = [];
  const hides = new Set<string>();
  const rows = new Map<PartWarning["kind"], string[]>();
  let callouts = 0;
  let centresLost = 0;
  let centresUnknown = 0;
  /** The numbers of the holes a table has to say something about. */
  const holes = new Map<"holeRowChanged" | "holeRowLost" | "holeRowUnknown", number[]>();
  const notShaded = new Map<ShadeWarning["reason"], string[]>();
  /** What is said about several dimensions, threads or bodies in one line that names them. */
  const named = new Map<NamedNotice, Set<string>>();
  const name = (notice: NamedNotice, one: string): void => void named.set(notice, (named.get(notice) ?? new Set()).add(one));
  const dimensionName = (id: string): string => scene.dimensions.get(id)?.text ?? "";
  for (const warning of scene.warnings) {
    switch (warning.kind) {
      case "viewDoubtful":
      case "viewEmpty": {
        const into = warning.kind === "viewEmpty" ? empty : doubtful;
        const view = viewName(warning.view);
        for (const doubt of warning.doubts) {
          // The bodies left out are named one by one below.
          if (doubt.reason === "bodyLeftOut") continue;
          const reason = t(`${n}.${doubt.reason}`);
          if (!into.has(reason)) into.set(reason, new Set());
          into.get(reason)!.add(view);
        }
        // A view that was given up without a word about why still says so.
        if (warning.kind === "viewEmpty" && warning.doubts.length === 0 && warning.leftOut.length === 0) {
          const reason = t(`${n}.failed`);
          if (!empty.has(reason)) empty.set(reason, new Set());
          empty.get(reason)!.add(view);
        }
        for (const left of warning.leftOut) {
          const key = `${left.body}:${left.reason}`;
          bodies.set(key, { id: `body:${key}`, tone: left.reason === "mesh" ? "remark" : "error", text: t(`${n}.${LEFT_OUT[left.reason]}`, { name: left.name }) });
        }
        break;
      }
      case "dimensionUnknown":
        unknown += 1;
        break;
      case "openingWithoutDimension":
        if (warning.missing === "depth") depths += 1;
        else openings += 1;
        break;
      case "overlap":
        overlap = true;
        break;
      case "doesNotFit":
        doesNotFit = true;
        break;
      case "stepFailed":
        failedSteps.push(warning.name);
        break;
      case "letterCrowded":
        plain.push({ id: `letter:${warning.view}`, tone: "remark", text: t(`${n}.letterCrowded`, { letter: warning.letter }) });
        break;
      // The picture may show the part at another place than was meant.
      case "holdLost":
      case "holdUnknown":
        plain.push({ id: `hold:${warning.view}`, tone: warning.kind === "holdLost" ? "error" : "remark", text: t(`${n}.${warning.kind}`, { letter: warning.letter }) });
        break;
      case "motherOff":
        plain.push({ id: `motherOff:${warning.view}`, tone: "error", text: t(`${n}.${MOTHER_OFF[warning.of]}`, { letter: warning.letter }) });
        break;
      case "notHatched":
        plain.push({ id: `hatch:${warning.view}`, tone: "error", text: t(`${n}.notHatched`, { names: someNames(t, warning.names) }) });
        break;
      case "breakHides":
        hides.add(viewName(warning.view));
        break;
      case "partLost":
      case "partChanged":
      case "partNew":
      case "partUnknown":
      case "nameCut":
        // A row whose body is gone may have no name any more: it is called by its number.
        rows.set(warning.kind, [...(rows.get(warning.kind) ?? []), warning.name || (warning.number === undefined ? "" : t("main.drawingWorkspace.parts.number", { number: warning.number }))]);
        break;
      case "partsUnread":
        plain.push({ id: "partsUnread", tone: "error", text: t(`${n}.partsUnread`, { names: someNames(t, warning.names) }) });
        break;
      case "partsWithoutSheet": {
        const numbers = warning.parts.map((p) => p.number);
        plain.push({ id: "partsWithoutSheet", tone: "remark", text: numbers.length === 1 ? t(`${n}.partsWithoutSheetOne`, { number: numbers[0]! }) : t(`${n}.partsWithoutSheetMany`, { numbers: numbers.join(", ") }) });
        break;
      }
      case "notNumbered":
        for (const [reason, word] of BALLOON_WORDS) {
          const numbers = warning.parts.filter((p) => p.reason === reason).map((p) => p.number);
          if (numbers.length > 0) plain.push({ id: `balloon:${reason}`, tone: reason === "lost" ? "error" : "remark", text: t(`${n}.${word}`, { numbers: numbers.join(", ") }) });
        }
        break;
      case "balloonsCrowded":
        plain.push({ id: "balloonsCrowded", tone: "remark", text: t(`${n}.balloonsCrowded`) });
        break;
      // Said by symbolNotices below.
      case "symbolLost":
      case "symbolChanged":
      case "symbolUnknown":
      case "symbolNoSize":
        break;
      case "calloutLost":
        callouts += 1;
        break;
      case "centreLost":
        centresLost += 1;
        break;
      case "sketchLost":
      case "sketchUnknown":
      case "sketchUnsolved":
      case "sketchNoView": {
        // Several sketches of one view with the same trouble are one line.
        const key = SKETCH_WORDS[warning.kind], id = `${key}Sketch:${warning.view}`;
        if (!plain.some((x) => x.id === id)) plain.push({ id, tone: "error", text: t(`main.drawingSheetSketch.notices.${key}`, { view: viewName(warning.view) }) });
        break;
      }
      case "centreUnknown":
        centresUnknown += 1;
        break;
      case "toleranceOpen":
        name(warning.reason === "unknownClass" ? "toleranceUnknown" : warning.reason === "tooLarge" ? "toleranceTooLarge" : "toleranceNotForSize", dimensionName(warning.dimension));
        break;
      case "toleranceRounded":
        name("toleranceRounded", dimensionName(warning.dimension));
        break;
      case "holeOpen":
        name(HOLE_WORDS[warning.hint], dimensionName(warning.dimension));
        break;
      case "threadOpen":
        name(THREAD_WORDS[warning.problem], warning.name);
        break;
      case "massOpen":
        for (const body of warning.withoutMaterial) name("massWithoutMaterial", body);
        for (const body of warning.withoutVolume) name("massWithoutVolume", body);
        break;
      case "halfOff":
        plain.push({ id: `half:${warning.view}`, tone: "remark", text: t(`${n}.${HALF_WORDS[warning.problem]}`, { letter: warning.letter }) });
        break;
      case "brokenOutOff":
        plain.push({ id: `brokenOut:${warning.view}:${warning.index}:${warning.problem}`, tone: warning.problem === "unknown" ? "remark" : "error", text: t(`${n}.${BROKEN_OUT_WORDS[warning.problem]}`, { view: viewName(warning.view) }) });
        break;
      case "breakOverlap":
      case "breakNothing":
        plain.push({ id: `${warning.kind}:${warning.view}`, tone: "remark", text: t(`${n}.${warning.kind}`, { view: viewName(warning.view) }) });
        break;
      case "facingLost":
      case "facingUnknown":
        plain.push({ id: `facing:${warning.view}`, tone: warning.kind === "facingLost" ? "error" : "remark", text: t(`${n}.${warning.kind}`, { letter: warning.letter }) });
        break;
      case "notExploded":
        plain.push({ id: `notExploded:${warning.view}`, tone: "remark", text: t(`${n}.notExploded`, { view: viewName(warning.view) }) });
        break;
      case "holeRowChanged":
      case "holeRowLost":
      case "holeRowUnknown":
        holes.set(warning.kind, [...(holes.get(warning.kind) ?? []), warning.number]);
        break;
      case "holeRowOpen":
        name("holeUnchecked", t("main.drawingSheetSetup.name.holeRow", { number: warning.number }));
        break;
      case "holeOriginLost":
      case "holeOriginUnknown":
        plain.push({ id: `${warning.kind}:${warning.table}`, tone: warning.kind === "holeOriginLost" ? "error" : "remark", text: t(`${n}.${warning.kind}`) });
        break;
      case "notShaded":
        notShaded.set(warning.reason, [...(notShaded.get(warning.reason) ?? []), viewName(warning.view)]);
        break;
      case "bendFlat":
        plain.push({ id: `bend:${warning.view}`, tone: "error", text: t(`${n}.bendFlat`, { letter: warning.letter }) });
        break;
      // Counted by the badge or written on the sheet itself.
      case "dimensionChanged":
      case "dimensionLost":
      case "tooFine":
      case "unexplained":
        break;
    }
  }
  const out: SheetNotice[] = [];
  if (failedSteps.length > 0) out.push({ id: "stepFailed", tone: "error", text: t("main.drawingOutput.notes.stepFailed", { names: failedSteps.join(", ") }) });
  for (const [reason, views] of empty) out.push({ id: `empty:${reason}`, tone: "error", text: t(`${n}.viewEmpty`, { views: [...views].join(", "), reason }) });
  out.push(...bodies.values());
  for (const [reason, views] of doubtful) out.push({ id: `doubt:${reason}`, tone: "remark", text: t(`${n}.viewDoubtful`, { views: [...views].join(", "), reason }) });
  out.push(...plain);
  if (hides.size > 0) out.push({ id: "breakHides", tone: "remark", text: t(`${n}.breakHides`, { views: [...hides].join(", ") }) });
  for (const [kind, names] of rows) out.push({ id: kind, tone: kind === "partLost" ? "error" : "remark", text: names.length === 1 ? t(`${n}.${kind}One`, { name: names[0]! }) : t(`${n}.${kind}Many`, { count: names.length }) });
  for (const [notice, names] of named) out.push({ id: notice, tone: "remark", text: t(`${n}.${notice}`, { names: someNames(t, [...names]) }) });
  for (const [kind, numbers] of holes) out.push({ id: kind, tone: kind === "holeRowLost" ? "error" : "remark", text: t(`${n}.${kind}`, { numbers: numbers.join(", ") }) });
  for (const [reason, views] of notShaded) out.push({ id: `notShaded:${reason}`, tone: "remark", text: t(`${n}.${NOT_SHADED[reason]}`, { views: views.join(", ") }) });
  if (centresLost > 0) out.push({ id: "centreLost", tone: "error", text: centresLost === 1 ? t(`${n}.centreLostOne`) : t(`${n}.centreLostMany`, { count: centresLost }) });
  if (centresUnknown > 0) out.push({ id: "centreUnknown", tone: "remark", text: centresUnknown === 1 ? t(`${n}.centreUnknownOne`) : t(`${n}.centreUnknownMany`, { count: centresUnknown }) });
  if (callouts > 0) out.push({ id: "calloutLost", tone: "error", text: callouts === 1 ? t(`${n}.calloutLostOne`) : t(`${n}.calloutLostMany`, { count: callouts }) });
  if (unknown > 0) out.push({ id: "unknown", tone: "remark", text: unknown === 1 ? t(`${n}.unknownOne`) : t(`${n}.unknownMany`, { count: unknown }) });
  if (doesNotFit) out.push({ id: "doesNotFit", tone: "remark", text: t(`${n}.doesNotFit`) });
  if (openings > 0) out.push({ id: "openings", tone: "remark", text: openings === 1 ? t(`${n}.openingOne`) : t(`${n}.openingMany`, { count: openings }) });
  // As grave as a fault, and repeated as important before the PDF: a hole that does not say its depth gets drilled through.
  if (depths > 0) out.push({ id: "openingDepths", tone: "error", text: depths === 1 ? t(`${n}.openingDepthOne`) : t(`${n}.openingDepthMany`, { count: depths }) });
  if (overlap) out.push({ id: "overlap", tone: "remark", text: t(`${n}.overlap`) });
  out.push(...symbolNotices(t, scene));
  return out;
}

export interface DimensionCounts {
  readonly changed: number;
  /** What they are attached to is gone. */
  readonly lost: number;
  /** It is still there, and the view does not show it: the part need not have changed for that. */
  readonly hidden: number;
}

/** How many values of the sheet changed, or are not on it because of what they are attached to. */
export function dimensionCounts(scene: SheetScene): DimensionCounts {
  const notShown = new Set(scene.warnings.flatMap((w) => (w.kind === "dimensionLost" && w.notShown ? [w.dimension] : [])));
  let changed = 0;
  let lost = 0;
  let hidden = 0;
  for (const [id, { state }] of scene.dimensions) {
    if (state === "changed") changed += 1;
    else if (state === "lost" && notShown.has(id)) hidden += 1;
    else if (state === "lost") lost += 1;
  }
  return { changed, lost, hidden };
}

