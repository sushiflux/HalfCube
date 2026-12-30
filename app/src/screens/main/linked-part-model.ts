// What the interface says about a part that comes from a file (no React): which components are such parts, the words of their sign, the rows of the list that shows what a
// newer state of the file changes, and the sentences for why that cannot be done. What a linked part is stands in document/links.ts, what it does not allow in
// document/link-lock.ts.
import { componentOf } from "../../document/components.ts";
import { directLinks, linkOf, linkedPartOf } from "../../document/links.ts";
import { lockedPart, type LinkedRefusal } from "../../document/link-lock.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Counted, LinkRefusal, TakeOverDoubt, TakeOverLoss, TakeOverReport } from "../../files/link-types.ts";
import type { PartFile, TakeOverAllResult } from "../../files/link-watch.ts";
import type { WrittenPlace } from "../../files/link-place.ts";
import { problemFromInsert, problemText } from "../../files/problem.ts";
import { formatWhen } from "../../files/when.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Language } from "../../i18n/types.ts";
import type { CommandError } from "../../commands/registry.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";
import type { GlyphName } from "../../ui/Glyph.tsx";

/** What the sign at a part says. Only "newer" and "missing" call for attention; every other state of its file is quiet ("ok") and told in words where one looks. */
export type LinkedFileState = "ok" | "newer" | "missing";

export interface LinkedPartInfo {
  component: string;
  name: string;
  /** The name of the file with its extension. */
  file: string;
  state: LinkedFileState;
  /** For a part that came in inside another linked part: the name of that one, which alone can be changed; else null. */
  outer: string | null;
  /** What is known about the file (link-watch.ts); null for a part inside another one and where the program cannot look. */
  watch: PartFile | null;
}

/** A state of the file that only lies in the cloud is a new state too: fetching it downloads it. */
export const signState = (watch: PartFile | null): LinkedFileState => (watch?.state === "newer" || watch?.state === "onlineOnly" ? "newer" : watch?.state === "missing" ? "missing" : "ok");

/** The linked part a component is, or null: its own link, direct or one that came in with another part. */
export function linkedPartInfo(doc: HalfCubeDocument, component: string, files?: ReadonlyMap<string, PartFile>): LinkedPartInfo | null {
  const link = linkOf(doc, component);
  if (link === undefined) return null;
  const around = directLinks(doc).some((l) => l.component === component) ? null : linkedPartOf(doc, component);
  const watch = around === null ? (files?.get(component) ?? null) : null;
  return {
    component,
    name: componentOf(doc, component)?.name ?? component,
    file: link.file,
    state: signState(watch),
    outer: around === null ? null : (componentOf(doc, around)?.name ?? around),
    watch,
  };
}

/** The linked part of this document that holds a thing (a body, a step, a component), or null when it can be changed here. */
export function linkedPartHolding(doc: HalfCubeDocument, id: string, files?: ReadonlyMap<string, PartFile>): LinkedPartInfo | null {
  const component = linkedPartOf(doc, id);
  return component === null ? null : linkedPartInfo(doc, component, files);
}

/** The words of the sign at a part: the file it comes from, and what is wrong or new with that file. */
export function signText(t: Translate, info: { file: string; state: LinkedFileState; watch?: PartFile | null }): string {
  if (info.state === "newer") return t(info.watch?.state === "onlineOnly" ? "main.linkedPart.signCloud" : "main.linkedPart.signNewer", { file: info.file });
  return t(info.state === "missing" ? "main.linkedPart.signMissing" : "main.linkedPart.sign", { file: info.file });
}

export const signGlyph = (state: LinkedFileState): GlyphName => (state === "newer" ? "linkedFileNew" : "linkedFile");

/** The parts with a new state and those whose file is gone, for the quiet line at the bottom; nothing is told of a file before the program looked at it. */
export function linkedFileCounts(doc: HalfCubeDocument, files: ReadonlyMap<string, PartFile>): { newer: LinkedPartInfo[]; missing: LinkedPartInfo[] } {
  const parts = directLinks(doc).map((l) => linkedPartInfo(doc, l.component, files)!);
  return { newer: parts.filter((p) => p.state === "newer"), missing: parts.filter((p) => p.state === "missing") };
}

// ------------------------------------------------------------------------------------------------ what is known about a file

/** "heute, 14:32" for a time in milliseconds. */
export const whenText = (t: Translate, language: Language, ms: number): string => formatWhen(new Date(ms), new Date(), language, t);

/** When the file of a new state was saved, or null. */
export const savedText = (t: Translate, language: Language, watch: PartFile | null): string | null =>
  watch !== null && (watch.state === "newer" || watch.state === "onlineOnly") && watch.modifiedAt !== undefined ? whenText(t, language, watch.modifiedAt) : null;

export interface FileStateText {
  /** "new": there is something to fetch; "warn": the file is not to be had as it is; "quiet": nothing to do. */
  tone: "new" | "warn" | "quiet";
  text: string;
}

const UNSEEN_WORDS = {
  notYet: "main.linkedPart.state.notYet",
  unconfirmed: "main.linkedPart.state.unconfirmed",
  network: "main.linkedPart.state.network",
  drive: "main.linkedPart.state.drive",
  cloud: "main.linkedPart.state.cloud",
  link: "main.linkedPart.state.link",
  busy: "main.linkedPart.state.busy",
  nowhere: "main.linkedPart.state.nowhere",
} as const;

const REFUSED_WORDS = { link: "main.linkedPart.state.refusedLink", name: "main.linkedPart.state.refusedName", notAFile: "main.linkedPart.state.refusedNotAFile" } as const;

/** One clear sentence for every state the file of a part can have. */
export function fileStateText(t: Translate, language: Language, watch: PartFile): FileStateText {
  if (watch.state === "unseen") return { tone: "quiet", text: t(UNSEEN_WORDS[watch.why]) };
  const looked = (): string => t("main.linkedPart.state.lookedAt", { when: whenText(t, language, watch.at) });
  const seen = (tone: FileStateText["tone"], text: string): FileStateText => ({ tone, text: `${text} ${looked()}` });
  const saved = savedText(t, language, watch);
  switch (watch.state) {
    case "current":
      return seen("quiet", t("main.linkedPart.state.current"));
    case "newer":
      return { tone: "new", text: saved === null ? t("main.linkedPart.state.newer") : t("main.linkedPart.state.newerSaved", { when: saved }) };
    case "onlineOnly":
      return { tone: "new", text: `${saved === null ? t("main.linkedPart.state.newer") : t("main.linkedPart.state.newerSaved", { when: saved })} ${t("main.linkedPart.state.onlineOnly")}` };
    case "missing":
      return seen("warn", t("main.linkedPart.state.missing"));
    case "unreachable":
      return seen("quiet", t("main.linkedPart.state.unreachable"));
    case "unreadable":
      return seen("warn", t("main.linkedPart.state.unreadable", { code: watch.systemCode }));
    case "damaged":
      return seen("warn", t("main.linkedPart.state.damaged"));
    case "otherProject":
      return seen("warn", t("main.linkedPart.state.otherProject"));
    case "refused":
      return seen("warn", t(REFUSED_WORDS[watch.why]));
  }
}

/** The sentence of the import window about what the project will say about the place of the file. */
const PLACE_WORDS = {
  near: "main.linkedPart.place.near",
  same: "main.linkedPart.place.same",
  later: "main.linkedPart.place.later",
  elsewhere: "main.linkedPart.place.elsewhere",
  tooFar: "main.linkedPart.place.tooFar",
  private: "main.linkedPart.place.private",
  unknown: "main.linkedPart.place.unknown",
} as const satisfies Record<WrittenPlace["why"], string>;

export const placeText = (t: Translate, place: WrittenPlace): string => t(PLACE_WORDS[place.why], { file: place.file, folder: place.folder ?? "" });

// ------------------------------------------------------------------------------------------------ the end of fetching all new states

export interface SummaryRow {
  key: "taken" | "unchanged" | "left" | "failed" | "cloud" | "stopped";
  tone: "plain" | "good" | "warn";
  glyph: GlyphName;
  title: string;
  /** Names or sentences, a line each. */
  lines: string[];
}

/** Why one part did not get its new state, in a sentence. */
function failedText(t: Translate, language: Language, doc: HalfCubeDocument, name: string, reason: TakeOverAllResult["failed"][number]["reason"]): string {
  switch (reason.kind) {
    case "noFile":
      return fileStateText(t, language, reason.file).text;
    case "cancelled":
      return t("main.linkedPart.summary.notRead");
    case "refused":
    case "failed": {
      const failure = reason.kind === "refused" ? linkFailure(t, language, doc, "takeOver", name, reason.refusal) : linkCrash(t, "takeOver", name, reason.error);
      return failure.details.map((d) => d.text).join(" ");
    }
    case "error":
      return `${t("main.linkedPart.refusal.failed")} ${reason.error.message}`;
  }
}

/** The short summary after all new states were asked about. cloud: the parts whose new state lies only in the cloud, which "all" leaves out. */
export function summaryRows(t: Translate, language: Language, doc: HalfCubeDocument, result: TakeOverAllResult, cloud: readonly string[]): SummaryRow[] {
  const rows: SummaryRow[] = [];
  const nameOf = (component: string): string => componentOf(doc, component)?.name ?? component;
  const add = (key: SummaryRow["key"], tone: SummaryRow["tone"], glyph: GlyphName, ids: readonly string[], one: "takenOne" | "unchangedOne" | "leftOne" | "cloudOne", many: "takenMany" | "unchangedMany" | "leftMany" | "cloudMany"): void => {
    if (ids.length === 0) return;
    rows.push({ key, tone, glyph, title: ids.length === 1 ? t(`main.linkedPart.summary.${one}`) : t(`main.linkedPart.summary.${many}`, { count: ids.length }), lines: [namesLine(t, ids.map(nameOf), ids.length)] });
  };
  add("taken", "good", "check", result.taken, "takenOne", "takenMany");
  add("unchanged", "plain", "body", result.unchanged, "unchangedOne", "unchangedMany");
  add("left", "plain", "linkedFileNew", result.left, "leftOne", "leftMany");
  if (result.failed.length > 0)
    rows.push({
      key: "failed",
      tone: "warn",
      glyph: "warning",
      title: result.failed.length === 1 ? t("main.linkedPart.summary.failedOne") : t("main.linkedPart.summary.failedMany", { count: result.failed.length }),
      lines: result.failed.map((f) => `${nameOf(f.component)}: ${failedText(t, language, doc, nameOf(f.component), f.reason)}`),
    });
  add("cloud", "plain", "linkedFileNew", cloud, "cloudOne", "cloudMany");
  if (result.stopped === "user" || result.stopped === "busy") rows.push({ key: "stopped", tone: "plain", glyph: "info", title: t(result.stopped === "user" ? "main.linkedPart.summary.stopped" : "main.linkedPart.summary.busy"), lines: [] });
  return rows;
}

/** The linked part's refusal a command answered with, or null for any other error. */
export function linkedOfError(error: CommandError): LinkedRefusal | null {
  const linked = error.details?.["linked"] as LinkedRefusal | undefined;
  return error.details?.["reason"] === "linked" && linked !== undefined ? linked : null;
}

/** Why something cannot be changed because it belongs to a linked part, or null. */
export const lockedBy = (doc: HalfCubeDocument, id: string): LinkedRefusal | null => (doc.links === undefined ? null : lockedPart(doc, id));

// ------------------------------------------------------------------------------------------------ the list of a new state

export interface ReportRow {
  key: string;
  tone: "plain" | "good" | "warn";
  glyph: GlyphName;
  title: string;
  /** Names, below the title. */
  sub?: string;
}

/** The most names a row lists; the others are counted. */
const MAX_NAMES = 6;

export function namesLine(t: Translate, names: readonly string[], count: number): string {
  const shown = names.slice(0, MAX_NAMES).join(", ");
  const more = count - Math.min(names.length, MAX_NAMES);
  return more > 0 ? t("main.linkedPart.more", { names: shown, count: more }) : shown;
}

function counted(t: Translate, rows: ReportRow[], key: string, list: Counted, one: "changedOne" | "addedOne" | "removedOne", many: "changedMany" | "addedMany" | "removedMany"): void {
  if (list.count === 0) return;
  rows.push({ key, tone: "plain", glyph: "body", title: list.count === 1 ? t(`main.linkedPart.${one}`) : t(`main.linkedPart.${many}`, { count: list.count }), sub: namesLine(t, list.names, list.count) });
}

type GroupedLoss = Extract<TakeOverLoss, { joint: string } | { lamp: string }>["kind"];

const GROUPED_WORDS = {
  jointReference: ["main.linkedPart.faceOne", "main.linkedPart.faceMany"],
  jointDeleted: ["main.linkedPart.jointGoneOne", "main.linkedPart.jointGoneMany"],
  jointLink: ["main.linkedPart.jointLinkOne", "main.linkedPart.jointLinkMany"],
  lampSeat: ["main.linkedPart.lampSeatOne", "main.linkedPart.lampSeatMany"],
  lampTarget: ["main.linkedPart.lampTargetOne", "main.linkedPart.lampTargetMany"],
} as const;

/** The rows of losses of one kind that carry a name each, told together: "Connection „X“ loses its face", or "3 connections lose their faces" with the names. */
function groupedRow(t: Translate, rows: ReportRow[], losses: readonly TakeOverLoss[], kind: GroupedLoss): void {
  // A joint that loses both of its sides is named once.
  const byId = new Map(losses.flatMap((l) => (l.kind === kind ? [["joint" in l ? l.joint : l.lamp, l.name] as const] : [])));
  if (byId.size === 0) return;
  const names = [...byId.values()];
  const [one, many] = GROUPED_WORDS[kind];
  rows.push({
    key: kind,
    tone: "warn",
    glyph: "warning",
    title: names.length === 1 ? t(one, { name: names[0]! }) : t(many, { count: names.length }),
    ...(names.length === 1 ? {} : { sub: namesLine(t, names, names.length) }),
  });
}

/** The row of one thing that loses something; null for the joints and lamps, which are told together. A kind without words here does not pass the type check. */
function lossRow(t: Translate, loss: TakeOverLoss): ReportRow | null {
  const warn = (key: string, title: string): ReportRow => ({ key, tone: "warn", glyph: "warning", title });
  switch (loss.kind) {
    case "jointReference":
    case "jointDeleted":
    case "jointLink":
    case "lampSeat":
    case "lampTarget":
      return null;
    case "animationMove":
      return warn(`move-${loss.animation}`, loss.moves === 1 ? t("main.linkedPart.movesOne", { name: loss.name }) : t("main.linkedPart.movesMany", { name: loss.name, count: loss.moves }));
    case "selectionSet":
      return warn(`set-${loss.set}`, loss.left === 1 ? t("main.linkedPart.setLosesOne", { name: loss.name, lost: loss.lost }) : t("main.linkedPart.setLosesMany", { name: loss.name, lost: loss.lost, left: loss.left }));
    case "analysis":
      return warn(`analysis-${loss.analysis}`, t(loss.deleted ? "main.linkedPart.analysisGone" : "main.linkedPart.analysisLoses", { name: loss.name }));
    default: {
      const unknown: never = loss;
      return unknown;
    }
  }
}

/**
 * The rows of the list: what changes in the part, what the document loses, what fails. joints: the document has joints, so "all of them hold" says something.
 */
export function reportRows(t: Translate, report: TakeOverReport, facts: { joints: boolean }): ReportRow[] {
  const rows: ReportRow[] = [];
  counted(t, rows, "changed", report.bodies.changed, "changedOne", "changedMany");
  counted(t, rows, "added", report.bodies.added, "addedOne", "addedMany");
  counted(t, rows, "removed", report.bodies.removed, "removedOne", "removedMany");
  // A newer state whose bodies measure the same (a new name, another parameter) says so, rather than showing a list without them.
  const { changed, added, removed } = report.bodies;
  if (report.state !== "sameContent" && changed.count + added.count + removed.count === 0) rows.push({ key: "shape", tone: "plain", glyph: "body", title: t("main.linkedPart.bodiesSame") });
  if (report.innerParts > 0) rows.push({ key: "inner", tone: "plain", glyph: "linkedFile", title: report.innerParts === 1 ? t("main.linkedPart.innerOne") : t("main.linkedPart.innerMany", { count: report.innerParts }) });
  groupedRow(t, rows, report.losses, "jointReference");
  groupedRow(t, rows, report.losses, "jointDeleted");
  groupedRow(t, rows, report.losses, "jointLink");
  for (const loss of report.losses) {
    const row = lossRow(t, loss);
    if (row !== null) rows.push(row);
  }
  groupedRow(t, rows, report.losses, "lampSeat");
  groupedRow(t, rows, report.losses, "lampTarget");
  if (report.failing.count > 0)
    rows.push({ key: "failing", tone: "warn", glyph: "warning", title: report.failing.count === 1 ? t("main.linkedPart.failingOne") : t("main.linkedPart.failingMany", { count: report.failing.count }), sub: namesLine(t, report.failing.names, report.failing.count) });
  // Never "all of them hold" above things to look at.
  if (facts.joints && !report.losses.some((l) => "joint" in l) && (report.doubts?.length ?? 0) === 0) rows.push({ key: "holds", tone: "good", glyph: "check", title: t("main.linkedPart.allHold") });
  return rows;
}

const DOUBT_WORDS = {
  joint: "main.linkedPart.doubtJoint",
  animation: "main.linkedPart.doubtAnimation",
  selectionSet: "main.linkedPart.doubtSelectionSet",
  analysis: "main.linkedPart.doubtAnalysis",
} as const satisfies Record<TakeOverDoubt["kind"], string>;

/** One thing of the document to look at: what it is called, and what it pointed at before and points at now. */
export interface DoubtRow {
  key: string;
  title: string;
  lines: string[];
}

export function doubtRows(t: Translate, report: TakeOverReport): DoubtRow[] {
  return (report.doubts ?? []).map((d) => ({
    key: `${d.kind}-${d.id}`,
    title: t(DOUBT_WORDS[d.kind], { name: d.name }),
    // Several faces of one thing read the same: each sentence once.
    lines: [...new Set(d.things.map((x) => (x.before === undefined ? t("main.linkedPart.doubtThingNew", { after: x.after }) : t("main.linkedPart.doubtThing", { before: x.before, after: x.after }))))],
  }));
}

/** Whether a joint loses something: the part stays where it is, and the user has to join it again. */
export const jointsLost = (report: TakeOverReport): boolean => report.losses.some((l) => l.kind === "jointReference" || l.kind === "jointDeleted");

export function windowTitle(t: Translate, state: TakeOverReport["state"], part: string): string {
  return t(state === "older" ? "main.linkedPart.windowOlder" : state === "otherProject" ? "main.linkedPart.windowOther" : "main.linkedPart.windowNewer", { part });
}

export function windowWarning(t: Translate, state: TakeOverReport["state"]): string | null {
  return state === "older" ? t("main.linkedPart.warnOlder") : state === "otherProject" ? t("main.linkedPart.warnOther") : null;
}

// ------------------------------------------------------------------------------------------------ why it cannot be done

/** The code of a part from a file that was not connected, not given its new state or not detached. */
export const LINK_ERROR_CODE = "HC-FILE-022";

/** The parts of the same project the document takes from a file already, and how their state stands to the one of the file read now; null: none. */
export function alreadyLinked(doc: HalfCubeDocument, source: { doc: Pick<HalfCubeDocument, "documentId" | "nextId">; digest: string }): { component: string; names: string[]; state: "older" | "newer" | null } | null {
  const same = directLinks(doc).filter((l) => l.document === source.doc.documentId);
  if (same.length === 0) return null;
  const other = same.filter((l) => l.digest !== source.digest);
  return {
    component: same[0]!.component,
    names: same.map((l) => componentOf(doc, l.component)?.name ?? l.component),
    state: other.length === 0 ? null : other.some((l) => l.counter > source.doc.nextId) ? "newer" : "older",
  };
}

export interface LinkFailure {
  headline: string;
  code: string;
  details: ErrorBlock[];
}

export type LinkAction = "takeOver" | "link" | "detach";

const headlineOf = (t: Translate, action: LinkAction, name: string): string =>
  t(action === "link" ? "main.linkedPart.notLinked" : action === "detach" ? "main.linkedPart.notDetached" : "main.linkedPart.notTaken", action === "link" ? { file: name } : { part: name });

/** Why the file cannot be connected or taken over; `name` is the file (link) or the part (the others). */
export function linkFailure(t: Translate, language: Language, doc: HalfCubeDocument, action: LinkAction, name: string, refusal: LinkRefusal): LinkFailure {
  const headline = headlineOf(t, action, name);
  const text = (sentence: string, more: ErrorBlock[] = []): LinkFailure => ({ headline, code: LINK_ERROR_CODE, details: [{ kind: "text", text: sentence }, ...more] });
  switch (refusal.reason) {
    case "itself":
      return text(t("main.linkedPart.refusal.itself"));
    case "circle":
      return text(refusal.through.length === 0 ? t("main.linkedPart.refusal.circle") : `${t("main.linkedPart.refusal.circle")} ${t("main.linkedPart.refusal.circleThrough", { files: refusal.through.join(" → ") })}`);
    case "unsafe_name":
      return text(t("main.linkedPart.refusal.unsafeName", { file: refusal.file }));
    case "too_many_links":
      return text(t("main.linkedPart.refusal.tooMany", { allowed: refusal.allowed, actual: refusal.actual }));
    case "marker":
      return text(t("main.linkedPart.refusal.marker", { name: refusal.name }));
    case "not_linked":
      return text(t("main.linkedPart.refusal.notLinked", { name: componentOf(doc, refusal.component)?.name ?? refusal.component }));
    case "step_failed":
      return text(t("main.linkedPart.refusal.stepFailed", { step: refusal.step }), [{ kind: "code", text: refusal.message }]);
    // A limit of the document, or a result it does not accept: the words of an insertion that was refused.
    case "not_found":
    case "name":
    case "depth":
    case "materials":
    case "appearances":
    case "lamps":
    case "lightGroups":
    case "limit":
    case "invalid": {
      const problem = problemText(t, language, problemFromInsert(refusal, name));
      return { headline, code: LINK_ERROR_CODE, details: problem.details };
    }
  }
}

/** The engine did not get to an answer. */
export function linkCrash(t: Translate, action: LinkAction, name: string, error: Error): LinkFailure {
  return {
    headline: headlineOf(t, action, name),
    code: LINK_ERROR_CODE,
    details: [
      { kind: "text", text: t("main.linkedPart.refusal.failed") },
      { kind: "code", text: `${error.name}: ${error.message}` },
    ],
  };
}

/** A refusal that "as a copy" answers: the file cannot be linked, but it can be put in as a copy. */
export const copyInstead = (refusal: LinkRefusal): boolean => refusal.reason === "itself" || refusal.reason === "circle" || refusal.reason === "unsafe_name" || refusal.reason === "too_many_links";

// ---- the keyboard, and what cannot run -------------------------------------------------------------------------------------------

/** What has the focus, as far as it matters here. */
interface Focused {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

const PRESSED_INPUTS: ReadonlySet<string> = new Set(["button", "checkbox", "radio", "submit", "reset"]);

/** True while the keyboard is in something one types or chooses a value in: a window that appears leaves it there. */
function typingIn(active: Focused | null): boolean {
  if (active === null) return false;
  if (active.isContentEditable === true) return true;
  if (active.tagName === "INPUT") return !PRESSED_INPUTS.has(active.type ?? "text");
  return active.tagName === "TEXTAREA" || active.tagName === "SELECT";
}

/**
 * Where the focus goes when a window of a part appears: to its main button, to the closing one where the main one cannot be pressed, never to another one. Null:
 * it stays where it is, because somebody is typing there.
 */
export function openingFocus<Main extends { disabled: boolean }, Close>(active: Focused | null, main: Main | undefined, close: Close | null): Main | Close | null {
  if (typingIn(active)) return null;
  return main !== undefined && !main.disabled ? main : close;
}

/** Why a command of the parts cannot run here and now, from the reason the command registry gives. */
export function unavailableText(t: Translate, reason: unknown): string {
  if (reason === "workspace") return t("main.workspace.locked");
  return t(reason === "sketch_open" ? "steps.component.reasonSketch" : "steps.timeline.busy");
}
