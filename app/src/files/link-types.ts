// The interface of the three things that happen to a part from a file: putting it in so that it stays the part of its file, taking over a newer state of the file,
// and letting go of the file. Types only; what the interface shows and what the actions answer is agreed here. What a linked part is stands in document/links.ts,
// what it does not allow in document/link-lock.ts.
//
// Every action has two halves, like the insertion of a project (insert-project.ts, insert-project-run.ts): a plan, a pure function of the open document and of what
// was read, and a run that lets the engine build the planned document as a preview and commits it as one undo step. The user sees the plan of a take-over with its
// report while the view shows the preview, and only "take over" commits; closing the dialog clears the preview and changes nothing.
//
// What a part keeps when a newer state is taken over: its places with their names, hold, eye and exploded offsets, the eyes, transparency and offsets of its bodies
// and inner places, its name and colour here, and every joint, move, selection set and analysis of the document whose target is still there. The same thing of the
// file has the same id again (the mark follows from the component), so those need no new target. Everything else comes from the file.
import type { LinkPermit } from "../document/link-lock.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { InsertFacts, InsertOptions, InsertRefusal } from "./insert-project.ts";
import type { ReadProject } from "./insert-project-run.ts";
import type { PartFile } from "./link-watch.ts";
import type { SourceFolder } from "./source-types.ts";

// ------------------------------------------------------------------------------------------------ what was read

/** A project file that was chosen and read. The name and the digest are what its link will hold; the page never learns the path. */
export interface SourceFile extends ReadProject {
  /** The name of the file with its extension (FileLink.file). */
  file: string;
  /** historyDigest of its manifest, checked by the engine against the history it read. */
  digest: string;
  /** The key of its place on this computer (source-types.ts), when it was chosen in the desktop program. */
  source?: string;
  /** What the project may say about that place (link-place.ts writtenPlace puts it for the user); absent when it could not be asked. */
  place?: SourceFolder;
  /**
   * Called when this very file is the one of a part from now on: it was linked, taken over, or chosen for the part and has the state the part has. Only then this computer
   * remembers where it is, and what was read counts for the part. A file that was only looked at says nothing about a part, though it may have the name of one's file.
   */
  isFileOf?: (component: string) => void;
}

// ------------------------------------------------------------------------------------------------ refusals

/**
 * Why a file cannot be linked or taken over; nothing was changed. `name` is what the component in question is called here.
 * - itself: the file is this very project;
 * - circle: the file holds this project as a linked part, directly or in another one (`through`: the files on the way, the outermost first);
 * - unsafe_name: the file has a name a link cannot hold (document/links.ts fileNameFault);
 * - too_many_links: the document would have more than the allowed ones, those inside the file included;
 * - marker: the rollback marker stands before the part, so its steps are not built; the marker has to go to the end first;
 * - not_linked: the component is not linked, or its link came in with another part and changes only with that one;
 * - step_failed: a step of the new state that is built in the file fails here; `step` is its name, `message` the engine's words.
 * The rest are those of the insertion.
 */
export type LinkRefusal =
  | InsertRefusal
  | { reason: "itself" }
  | { reason: "circle"; through: readonly string[] }
  | { reason: "unsafe_name"; file: string }
  | { reason: "too_many_links"; actual: number; allowed: number }
  | { reason: "marker"; name: string }
  | { reason: "not_linked"; component: string }
  | { reason: "step_failed"; step: string; message: string };

export type Refused = { ok: false; refusal: LinkRefusal };

// ------------------------------------------------------------------------------------------------ linking

/**
 * What the window that puts a file in shows besides the facts of the insertion. All of it is a note, nothing keeps from going on.
 * - alreadyHere: the components that are linked to the same project; one of them can be placed once more instead;
 * - newer / older: one of those holds an older or a newer state than this file, so the document would have two states of the same part.
 */
export interface LinkNotes {
  alreadyHere: readonly { component: string; name: string }[];
  otherState: "newer" | "older" | null;
}

/** How a part is put in: as a copy like ever (planInsertProject), or as the part of its file. */
export type InsertAs = "copy" | "linked";

export type LinkPlan = { ok: true; doc: HalfCubeDocument; component: string; /** The first place of the part. */ occurrence: string; facts: InsertFacts; notes: LinkNotes } | Refused;

/**
 * The document with the file in it as a linked part. Other than with a copy the part gets a space of its own at once, its materials and appearances are never shared
 * with equal ones of the document, every length in its formulas is written with its unit (so the unit of this document never changes the part), and its selection
 * sets stay in the file.
 */
export type PlanLink = (doc: HalfCubeDocument, source: SourceFile, options: InsertOptions & LinkIds) => LinkPlan;

export interface LinkIds {
  /** Gives new ids of the document store's counter. */
  newId: (kind: "h" | "i") => string;
}

// ------------------------------------------------------------------------------------------------ taking over a newer state

/** How the chosen file stands to the state the document holds. */
export type SourceState =
  /** Another digest and a counter that is not lower. */
  | "newer"
  /** The same digest: there is nothing to take over. */
  | "same"
  /** Another digest, but everything that is embedded is the same (only a view was saved, say). The digest of the link is brought up to date, nothing else changes. */
  | "sameContent"
  /** Another digest and a lower counter: an older state, or one that went another way. A warning, not a refusal. */
  | "older"
  /** Another project. Its numbers mean other things, so nothing outside may keep its target: the part gets a new component and mark, its places move over. */
  | "otherProject";

/** One thing of the document that the new state leaves without what it points at. `name` is what the thing itself is called here. */
export type TakeOverLoss =
  /** The joint stays, but the face or edge it stands on is gone: it holds nothing until it gets a new one. */
  | { kind: "jointReference"; joint: string; name: string; side: "a" | "b" }
  /** A place inside the part that the joint goes through is gone, so the joint is deleted with it. */
  | { kind: "jointDeleted"; joint: string; name: string }
  /** The joint stays and holds, but it followed another joint that is gone or cannot be followed any more: it moves on its own from then on. */
  | { kind: "jointLink"; joint: string; name: string }
  /** The move stays in its animation and has no effect. */
  | { kind: "animationMove"; animation: string; name: string; moves: number }
  /** The set loses some of what it names; `left` things stay. */
  | { kind: "selectionSet"; set: string; name: string; lost: number; left: number }
  /** The analysis stays without some or all of what it looked at; `deleted`: nothing it names is left in the document, so it goes. */
  | { kind: "analysis"; analysis: string; name: string; deleted?: true }
  /** The lamp stays in the document, but its face, edge or body is gone: it gives no light until it is placed again. */
  | { kind: "lampSeat"; lamp: string; name: string }
  /** The lamp stays where it is and shines, but the body it was aimed at is gone. */
  | { kind: "lampTarget"; lamp: string; name: string };

/**
 * One thing of the document whose target could be another one than before: the number is the same and so is the kind, but the name and the content are not, or it
 * stands on something else. It keeps its target, and the user should look at it. Never for a thing that was only renamed or only got other values.
 */
export interface TakeOverDoubt {
  kind: "joint" | "animation" | "selectionSet" | "analysis";
  id: string;
  /** What the thing of the document is called. */
  name: string;
  /** What it points at, by the names in the old and the new state; without `before` it had pointed at nothing, and its target is there (again). */
  things: readonly { before?: string; after: string }[];
}

export interface Counted {
  count: number;
  /** The names, for a tooltip or a list that opens; at most the first hundred. */
  names: readonly string[];
}

/** What taking over does, for the list the user sees before it counts. Worked out from the planned document and the preview the engine built of it. */
export interface TakeOverReport {
  state: Exclude<SourceState, "same">;
  /** The name of the file, and of the one that was linked when it is another. */
  file: string;
  formerFile?: string;
  bodies: { changed: Counted; added: Counted; removed: Counted };
  /** Parts linked inside the file whose state changed with it. */
  innerParts: number;
  /** Everything that loses something, joints first; empty: every reference of the document holds. */
  losses: readonly TakeOverLoss[];
  /** Everything that keeps its target but should be looked at; absent when there is nothing. What is certain to be another thing is not here: it is in `losses`. */
  doubts?: readonly TakeOverDoubt[];
  /** Steps that are red in the new state, and were not before; they are red in the file as well. */
  failing: Counted;
}

/** The plan before the engine built it. `permit` is for the commit of this one part and of nothing else. */
export type TakeOverPlan =
  | { ok: true; state: "same"; component: string }
  | { ok: true; state: Exclude<SourceState, "same">; doc: HalfCubeDocument; /** Another one than before only for another project. */ component: string; permit: LinkPermit; /** The ids of the part that mean another thing in the new state (link-identity.ts); nothing outside points at them any more. */ other: (id: string) => boolean }
  | Refused;

export type PlanTakeOver = (doc: HalfCubeDocument, component: string, source: SourceFile, options: Omit<InsertOptions, "name" | "parent"> & LinkIds) => TakeOverPlan;

/** What happened to a take-over: `ready` while the preview stands and the user decides. */
export type TakeOverStep =
  | { kind: "same"; file: string }
  | { kind: "ready"; report: TakeOverReport; /** Commits what the report describes, as one undo step. */ accept(): TakeOverEnd; /** Clears the preview; nothing was changed. */ cancel(): void }
  | { kind: "refused"; refusal: LinkRefusal }
  /** The engine did not get to an answer. Nothing was changed. */
  | { kind: "failed"; error: Error }
  | { kind: "cancelled" };

/** The answer when the file the link names was asked for (`known`). `noFile`: it is not to be had, and `file` says why; the way out is choosing it in the dialog. Nothing was changed. */
export type KnownStep = TakeOverStep | { kind: "noFile"; file: PartFile };

/**
 * How opening the file of a linked part ended. `opened`: it is the open document now. `cancelled`: the user kept the open document, or another one was opened meanwhile.
 * `failed`: the reason was shown. `noFile`: the file is not to be had, or something else lies in its place; `file` says what. Only with "opened" another document is open.
 */
export type OpenFileStep = { kind: "opened" } | { kind: "cancelled" } | { kind: "failed" } | { kind: "refused"; refusal: LinkRefusal } | { kind: "noFile"; file: PartFile };

/** `changed`: the document was changed while the list was open, so the report is no longer true; it has to be made again. */
export type TakeOverEnd = { kind: "done"; component: string } | { kind: "changed" };

// ------------------------------------------------------------------------------------------------ letting go of the file

/**
 * The document without the link of the part: from then on it is an ordinary part that can be changed here. Its content stays exactly as it is, also its materials
 * and parameters; the parts linked inside it stay linked, each to its own file.
 */
export type DetachPlan = { ok: true; doc: HalfCubeDocument; permit: LinkPermit; /** The parts inside that stay parts of their files. */ stillLinked: Counted } | Refused;

export type PlanDetach = (doc: HalfCubeDocument, component: string) => DetachPlan;

// ------------------------------------------------------------------------------------------------ the commands

/** The commands of the three actions, for the menus and the command list. The file is never named by a path: the desktop program shows its own dialog. */
export const LINK_COMMANDS = {
  /** Params: `parent`, `name`. */
  insert: "linkedPart.insert",
  /** Params: `component`; `known`: true reads the file the link names, without it the user chooses one. Answers with a TakeOverStep, with `known` a KnownStep; from the interface the dialog opens. */
  takeOver: "linkedPart.takeOver",
  /** No params. Looks at the files of all linked parts because the user asked (link-watch.ts). */
  look: "linkedPart.look",
  /** Params: `component`. Opens its file in the place of the open document, after the question about unsaved changes. Answers with an OpenFileStep. */
  openFile: "linkedPart.openFile",
  /** Params: `component`. */
  detach: "linkedPart.detach",
} as const;
