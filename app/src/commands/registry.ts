// The command registry: every action of the program is a named command with JSON parameters, and the UI,
// keyboard shortcuts, the automatic tests and later the S-key search and MCP all run the same commands.
//
// Rules of run():
//   - It never throws and its promise never rejects: every failure is an answer { ok: false, error: { code, message, details } }
//     with a stable code. message is complete English text for logs and technical details; the UI translates by code.
//   - The parameters are checked against the command's schema before anything happens.
//   - Outside the design workspace only the commands that leave the model alone run (screens/main/workspace-lock.ts); the others
//     answer "unavailable" with the reason "workspace".
//   - A linked part is changed in its own file only: a command whose parameters name something of one is refused before it starts (linked-policy.ts), and one that
//     turns out to change it is refused by the document store; everything it committed before that is taken back. Both answer "refused" with the reason "linked".
//   - Commands run one after another (a command that waits for the engine holds back the next one), and availability is
//     checked when a command's turn comes, so it sees the state the earlier commands left.
//   - One command is one undo step: everything a command commits goes into one undo group of the document store, opened
//     for the command and closed when it settles. The group stays open while the command waits for the engine, and groups
//     do not nest, so a command never runs while any other group is open (a gesture of the UI that has a group open): it
//     answers "busy" and changes nothing, instead of joining a foreign undo step or making the gesture's own begin throw.
//     The UI does the same the other way round: it checks DocumentStore.grouping before it opens a group and ignores
//     the input while a command's group is open.
//     Commands are built so that a refused change commits nothing (the editors solve first, then commit).
//   - A sketch on a sheet of a drawing keeps a group of the document open until it is finished (model/sheet-sketch.ts). While it is open the commands of the sketch
//     work on its own document, and so do their undo groups and the question whether a group is open; what would change the document itself is unavailable
//     (sketch_open), and a tool such a sketch does not have too (not_on_sheet).
//   - While an interactive dialog owns the model preview (the extrude dialog, CommandWorkspace.dialog), commands answer
//     "busy" too: the dialog's preview and its pending OK would otherwise be replaced or overtaken by a command's own
//     preview and commit. The dialog is confirmed or cancelled first. Commands that end what is open themselves (the file
//     commands, whose flow cancels the dialog before another document replaces this one) run anyway (duringDialog "run").
//
// The registry keeps no record of the commands that ran: it executes them and answers, nothing else. (A journal that turns
// direct manipulation into editable script code is deliberately not part of this design.)
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeModel } from "../model/editors.ts";
import { besideSheetSketch, workspaceAllows } from "../screens/main/workspace-lock.ts";
import { documentScope } from "../document/expression-bindings.ts";
import { LinkedPartLocked, linkedRefusalMessage, type LinkedRefusal } from "../document/link-lock.ts";
import { linkedPolicy } from "./linked-policy.ts";
import type { JsonSchema, ObjectParam, ObjectOf, ParamIssue, ParseEnv, Shape } from "./params.ts";
import type { CommandWorkspace } from "./workspace.ts";

/** Where a command was started from. */
export type CommandSource = "ui" | "test" | "shortcut";

export interface CommandContext {
  readonly model: HalfCubeModel;
  readonly store: DocumentStore;
  readonly workspace: CommandWorkspace;
  readonly source: CommandSource;
}

/** The state availability is judged on (no source: list() asks without a run). */
export type AvailabilityContext = Omit<CommandContext, "source">;

/**
 * Stable error codes of a command answer.
 *   unknown_command  no command has this id
 *   invalid_params   the parameters do not match the schema or a value cannot be read (details.issues)
 *   unavailable      the command cannot run now (details.reason, e.g. no_open_sketch)
 *   busy             an undo group of someone else is open (a gesture of the UI is in progress, details.reason
 *                    undo_group_open), or an interactive dialog owns the model preview (details.reason dialog_open,
 *                    details.dialog); nothing was done, try again once it is over
 *   not_found        an id the parameters name is not in the document (details.id)
 *   refused          the change is not possible: the sketch would contradict itself, the engine refused the step
 *                    (details.problem, details.conflicting, details.redundant), or it would change a part that comes from a file (details.reason
 *                    linked, details.linked says which and what)
 *   invalid          the editor refused the edit itself (unknown or wrong element ids, an editor that was closed)
 *   engine           the engine did not answer (crash, restart, time limit); nothing was committed
 *   internal         an unexpected failure inside the command (a bug); details.error holds the raw text
 */
export type CommandErrorCode = "unknown_command" | "invalid_params" | "unavailable" | "busy" | "not_found" | "refused" | "invalid" | "engine" | "internal";

export interface CommandError {
  code: CommandErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export type CommandResult<R = unknown> = { ok: true; result: R } | { ok: false; error: CommandError };

/** Why a command cannot run now: a stable reason code and complete English text. */
export interface Unavailable {
  reason: string;
  message: string;
}

export type Availability = { available: true } | ({ available: false } & Unavailable);

/** Thrown inside a command's run to answer with this error. */
export class CommandFailure extends Error {
  readonly code: CommandErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: CommandErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "CommandFailure";
    this.code = code;
    this.details = details;
  }
}

export function fail(code: CommandErrorCode, message: string, details?: Record<string, unknown>): never {
  throw new CommandFailure(code, message, details);
}

/** Issues found while running (a value whose kind depends on another field) answer like a schema mismatch. */
export function failParams(issues: ParamIssue[]): never {
  return fail("invalid_params", issues.map((i) => i.message).join(" "), { issues });
}

export interface CommandDefinition<S extends Shape, R> {
  id: string;
  /** i18n key of the title (S-key search, menus); the texts are added with the UI. */
  title: string;
  params: ObjectParam<S>;
  /**
   * "group" (default): the commits of the command are one undo step. "none": the command makes no undo step of its own
   * (undo and redo themselves, finishing a sketch, file commands).
   */
  undo?: "group" | "none";
  /**
   * What happens while an interactive dialog owns the model preview: "busy" (default) answers busy, "run" runs the command
   * anyway (for commands that end the dialog themselves).
   */
  duringDialog?: "busy" | "run";
  /**
   * What happens while an undo group of a gesture is open: "busy" (default) answers busy, "run" runs the command anyway.
   * Only for commands that commit nothing: either they end the gesture's group themselves (sketch.finish: finishing the
   * editor closes the group it opened, as the editor's finish always did), or they only read the committed document
   * (document.save, document.saveAs write the snapshot as it is and leave the gesture running). Not allowed with undo "group".
   */
  duringGesture?: "busy" | "run";
  /**
   * What happens when another document was opened while the command waited for the ones before it: "run" (default) runs it on that one, "refuse" answers unavailable
   * (details.reason other_document). For commands of a click on a part that may wait behind one that loads files: the next project can have a body with the same id.
   */
  inOtherDocument?: "run" | "refuse";
  /** true, or why the command cannot run now. Absent: always available. */
  available?: (ctx: AvailabilityContext) => true | Unavailable;
  /** Does the work. Throws CommandFailure (fail()) for an answer with an error; any other throw becomes "internal". */
  run: (ctx: CommandContext, params: ObjectOf<S>) => R | Promise<R>;
}

/** What list() tells about a command. Plain data, safe to serialise. */
export interface CommandInfo {
  readonly id: string;
  readonly title: string;
  readonly params: JsonSchema;
  readonly undo: "group" | "none";
  readonly availability: Availability;
}

export interface RunOptions {
  /** Default "ui". */
  source?: CommandSource;
}

interface Entry {
  id: string;
  title: string;
  params: ObjectParam<Shape>;
  undo: "group" | "none";
  duringDialog: "busy" | "run";
  duringGesture: "busy" | "run";
  inOtherDocument: "run" | "refuse";
  available: (ctx: AvailabilityContext) => true | Unavailable;
  run: (ctx: CommandContext, params: Record<string, unknown>) => unknown;
}

const ID = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;

/** The answer for a change of a linked part. */
const linkedError = (id: string, refusal: LinkedRefusal): CommandError => ({ code: "refused", message: `${id}: ${linkedRefusalMessage(refusal)}`, details: { reason: "linked", linked: refusal } });

const sheetSketchIsOpen: Unavailable = { reason: "sketch_open", message: "A sketch on a sheet is open; finish it with sketch.finish first." };

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class CommandRegistry {
  private readonly entries = new Map<string, Entry>();
  private readonly base: AvailabilityContext;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(base: AvailabilityContext) {
    this.base = base;
  }

  /** Registers a command. Ids are dotted lower camel case ("sketch.line.add") and unique; a second definition throws. */
  define<S extends Shape, R>(def: CommandDefinition<S, R>): void {
    if (!ID.test(def.id)) throw new Error(`The command id "${def.id}" is not dotted lower camel case (for example "sketch.line.add").`);
    if (this.entries.has(def.id)) throw new Error(`The command "${def.id}" is defined twice.`);
    const undo = def.undo ?? "group";
    if (undo === "group" && def.duringGesture === "run") throw new Error(`The command "${def.id}" makes an undo group, so it cannot run while a gesture's group is open.`);
    this.entries.set(def.id, {
      id: def.id,
      title: def.title,
      params: def.params,
      undo,
      duringDialog: def.duringDialog ?? "busy",
      duringGesture: def.duringGesture ?? "busy",
      inOtherDocument: def.inOtherDocument ?? "run",
      available: def.available ?? (() => true),
      run: def.run as unknown as Entry["run"],
    });
  }

  /** The open sketch and the services the commands use; the UI follows it (getState / subscribe). */
  get workspace(): CommandWorkspace {
    return this.base.workspace;
  }

  dispose(): void {
    this.base.workspace.dispose();
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** Every command with its parameter schema and whether it can run now, sorted by id. */
  list(): readonly CommandInfo[] {
    return [...this.entries.values()]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((e) => Object.freeze({ id: e.id, title: e.title, params: e.params.schema, undo: e.undo, availability: this.availabilityOf(e) }));
  }

  /** Whether the command can run now (unknown ids are unavailable with reason unknown_command). */
  availability(id: string): Availability {
    const e = this.entries.get(id);
    if (!e) return { available: false, reason: "unknown_command", message: `There is no command "${id}".` };
    return this.availabilityOf(e);
  }

  /**
   * Why a command would be refused with these parameters because they name a linked part, or null: what a menu, a key or a dialog asks to show the entry off with
   * its reason (linkedText). The parameters are taken as they are, without the check of the schema.
   */
  linkedRefusal(id: string, params: unknown = {}): LinkedRefusal | null {
    return linkedPolicy(this.base.workspace.sketchStore.getSnapshot(), id, params);
  }

  /** Runs a command. Never throws; see the rules at the top of this file. */
  run(id: string, params: unknown = {}, options: RunOptions = {}): Promise<CommandResult> {
    const { documentId } = this.base.store.getSnapshot();
    const result = this.queue.then(() => this.execute(id, params, options.source ?? "ui", documentId));
    this.queue = result;
    return result;
  }

  private async execute(id: string, params: unknown, source: CommandSource, askedIn: string): Promise<CommandResult> {
    try {
      const e = this.entries.get(id);
      if (!e) return { ok: false, error: { code: "unknown_command", message: `There is no command "${id}".`, details: { id } } };
      if (e.inOtherDocument === "refuse" && this.base.store.getSnapshot().documentId !== askedIn) return { ok: false, error: { code: "unavailable", message: `${id}: Another document was opened before the command had its turn.`, details: { reason: "other_document" } } };
      // Of an open sketch on a sheet: its own document, which has neither the parameters nor the ids of the model.
      const store = this.base.workspace.sketchStore;
      const env: ParseEnv = { settings: store.getSnapshot().settings, scope: () => documentScope(store.getSnapshot()) };
      const parsed = e.params.parse(params, env, "");
      if (!parsed.ok) {
        return { ok: false, error: { code: "invalid_params", message: `${id}: ${parsed.issues.map((i) => i.message).join(" ")}`, details: { issues: parsed.issues } } };
      }
      const availability = this.availabilityOf(e);
      if (!availability.available) {
        return { ok: false, error: { code: "unavailable", message: `${id}: ${availability.message}`, details: { reason: availability.reason } } };
      }
      const dialog = this.base.workspace.dialog;
      if (dialog && e.duringDialog === "busy") {
        return {
          ok: false,
          error: {
            code: "busy",
            message: `${id}: The ${dialog} dialog is open and owns the model preview, so the command was not run. Confirm or cancel the dialog first.`,
            details: { reason: "dialog_open", dialog },
          },
        };
      }
      // Checked on the command's turn, after the commands before it have closed their groups. Never join a foreign group.
      if (store.grouping && e.duringGesture === "busy") {
        return {
          ok: false,
          error: {
            code: "busy",
            message: `${id}: Another change is in progress (an undo group is open), so the command was not run. Try again in a moment.`,
            details: { reason: "undo_group_open" },
          },
        };
      }
      const linked = linkedPolicy(store.getSnapshot(), id, parsed.value);
      if (linked) return { ok: false, error: linkedError(id, linked) };
      const ctx: CommandContext = { ...this.base, source };
      const group = e.undo === "group" ? store.beginGroup() : null;
      try {
        return { ok: true, result: await e.run(ctx, parsed.value) };
      } catch (err) {
        // The store kept the part as it was; what the command did to other things on the way is no half-done step either.
        if (err instanceof LinkedPartLocked) group?.cancel();
        throw err;
      } finally {
        group?.close();
      }
    } catch (err) {
      if (err instanceof CommandFailure) {
        return { ok: false, error: { code: err.code, message: `${id}: ${err.message}`, ...(err.details !== undefined ? { details: err.details } : {}) } };
      }
      if (err instanceof LinkedPartLocked) return { ok: false, error: linkedError(id, err.refusal) };
      return { ok: false, error: { code: "internal", message: `${id}: unexpected failure: ${errorText(err)}`, details: { error: errorText(err) } } };
    }
  }

  private availabilityOf(e: Entry): Availability {
    // The workspace decides first: what it does not list is not run, whatever the command itself would say.
    if (!workspaceAllows(this.base.workspace.mode, "command", e.id)) {
      return { available: false, reason: "workspace", message: `This works in the design workspace only; the window is in the ${this.base.workspace.mode} workspace.` };
    }
    if (this.base.workspace.sheetSketch) {
      const beside = besideSheetSketch(e.id);
      if (beside === "notOnSheet") return { available: false, reason: "not_on_sheet", message: "A sketch on a sheet of a drawing does not have this tool." };
      if (beside === "finishFirst") return { available: false, ...sheetSketchIsOpen };
    }
    try {
      const a = e.available(this.base);
      return a === true ? { available: true } : { available: false, ...a };
    } catch (err) {
      return { available: false, reason: "internal", message: `The availability check failed: ${errorText(err)}` };
    }
  }
}
