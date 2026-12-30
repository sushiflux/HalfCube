// Document store: holds the document the UI edits as an immutable snapshot, with undo and redo as two stacks of
// whole document states (unchanged parts are shared, not copied). One user action is one undo step; previews never
// touch the store.
//
// One user action that needs several commits (a rectangle and the two dimensions typed with it, a new dimension and
// its typed value) is still one undo step: beginGroup() makes every commit until close() join the undo entry of the
// first one. Groups do not nest, and undo, redo and load end the open group.
//
// Ids come from one counter for the whole document and are never reused. The counter therefore lives outside the
// undo steps: undoing a line does not give its id back, and the next commit writes the higher counter into the
// document. The numbers of the automatic dimension names (d0, d1 ...) work the same way, from a counter of their own
// (newParameterNumber).
//
// Saved state: the store remembers which snapshot was last saved (or loaded). isDirty is true while the current snapshot is
// another object, so undoing back to the saved state makes the document clean again. A save is asynchronous, so
// markSaved takes the snapshot that was serialized, not whatever the document is by the time the write ends. Dirty changes
// are announced through subscribeDirty, not subscribe: the document did not change, and subscribe listeners (engine sync)
// must not run for it.
//
// Active component: the one new steps and the bodies they make go to (newStepBase). It is the state of the open window, not of the document: changing it is
// no undo step, a file does not hold it, and a document just loaded starts with root. A component that is gone (an undo of its creation, a delete) is not
// active any more; root is, until it comes back. Changes are announced through subscribeActive. Works with React's useSyncExternalStore: getSnapshot returns the same object until the next change.
import { hasComponent, ROOT_COMPONENT, settleBodyPlaces } from "./components.ts";
import { settleDrawingPlaces } from "./drawing-places.ts";
import { refusalMessage, settleExpressions } from "./expression-bindings.ts";
import { activePlaceOf } from "./active-place.ts";
import { settleJoints } from "./joints.ts";
import { bodyOrigin } from "./kinds/reconcile.ts";
import { settleLights } from "./lights.ts";
import { linkedChange, lockedPart, type LinkPermit } from "./link-lock.ts";
import { settleLinks, withLinkFolders } from "./links.ts";
import { nextParameterOf } from "./parameter-names.ts";
import { settleStepGroups } from "./step-groups.ts";
import { wholeText, withWholeTexts } from "./text.ts";
import { documentProblems } from "./validate.ts";
import type { FileLink, IdKind, HalfCubeDocument } from "./types.ts";

export interface DocumentStoreOptions {
  /** Undo depth. Default 200. */
  maxUndo?: number;
  /** Check every committed document against the schema (throws on a violation). Default true. */
  validate?: boolean;
}

export type DocumentListener = () => void;

/** What the last change of the snapshot was. "join" is a commit that went into the undo step of its open group. */
export type ChangeKind = "commit" | "join" | "undo" | "redo" | "load";

/** An open undo group (DocumentStore.beginGroup). */
export interface UndoGroup {
  /** False once close() was called or undo, redo or load ended the group. */
  readonly open: boolean;
  /** Ends the group. Safe to call again. A group without a commit leaves no undo step behind. */
  close(): void;
  /**
   * Ends the group and takes back everything it committed, as if it never ran: the document is the one from before its first commit, no undo step is
   * left and the redo steps that were there when the group began are back (a commit clears them). Does nothing when the group is not open any more
   * (it was ended by an undo, a redo or a load, which already moved the document). For a run the user abandons (Esc during the playback of the rollback
   * marker), where an undo step that does nothing would be wrong.
   */
  cancel(): void;
}

/** One undo step: the document as it was before the step. The object's identity is how a group finds its step again. */
interface UndoEntry {
  before: HalfCubeDocument;
}

interface GroupState {
  /** The undo step the group's first commit made; null until then. */
  entry: UndoEntry | null;
  /** The redo steps there were when the group began (the group's first commit clears them; cancel brings them back). */
  redo: readonly HalfCubeDocument[];
}

export class DocumentStore {
  private doc: HalfCubeDocument;
  private readonly undoStack: UndoEntry[] = [];
  private readonly redoStack: HalfCubeDocument[] = [];
  private counter: number;
  private parameterCounter: number;
  private readonly listeners = new Set<DocumentListener>();
  private readonly maxUndo: number;
  private readonly validate: boolean;
  private changes = 0;
  private last: ChangeKind = "load";
  private openGroup: GroupState | null = null;
  /** The snapshot that counts as saved; null when none does (a restored document that exists in no file yet). */
  private saved: HalfCubeDocument | null;
  private readonly dirtyListeners = new Set<DocumentListener>();
  private chosenComponent: string = ROOT_COMPONENT;
  private chosenPlace = "";
  private readonly activeListeners = new Set<DocumentListener>();

  constructor(initial: HalfCubeDocument, options: DocumentStoreOptions = {}) {
    this.maxUndo = options.maxUndo ?? 200;
    this.validate = options.validate ?? true;
    this.check(initial);
    this.doc = initial;
    this.saved = initial;
    this.counter = initial.nextId;
    this.parameterCounter = nextParameterOf(initial);
  }

  getSnapshot = (): HalfCubeDocument => this.doc;

  /**
   * The current snapshot as it has to be written wherever the document is read from again: the file, the backup, the copy for a reload. Undo brings back a state
   * with the counters of its time, and a document opened with those would give the numbers of what was undone to other things; a file that holds this one as a part
   * points at it by just these numbers. So the counters written are those of the store, which never go back. Everything else is the snapshot; the same object when
   * its counters are there already. What was written counts as saved by the snapshot (markSaved), not by this object.
   */
  snapshotToWrite(): HalfCubeDocument {
    const { doc, counter, parameterCounter } = this;
    if (counter <= doc.nextId && parameterCounter <= nextParameterOf(doc)) return doc;
    return { ...doc, nextId: Math.max(counter, doc.nextId), ...(parameterCounter > nextParameterOf(doc) ? { nextParameter: parameterCounter } : {}) };
  }

  subscribe = (listener: DocumentListener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** True while the document differs from the last saved (or loaded) state. Undo back to that state makes it false again. */
  get isDirty(): boolean {
    return this.doc !== this.saved;
  }

  /** Like subscribe, but only called when isDirty changes (a change that flips it, markSaved, load). */
  subscribeDirty = (listener: DocumentListener): (() => void) => {
    this.dirtyListeners.add(listener);
    return () => {
      this.dirtyListeners.delete(listener);
    };
  };

  /** The id of the active component; always one the document has, and never one of a linked part (nothing can be added to it). */
  get activeComponent(): string {
    return this.canBeActive(this.chosenComponent) ? this.chosenComponent : ROOT_COMPONENT;
  }

  private canBeActive(id: string): boolean {
    return hasComponent(this.doc, id) && lockedPart(this.doc, id) === null;
  }

  /**
   * The place the active component is worked on at, as the way to it ("i7/i3"); "" in the space of the document. Like the active component it belongs to the
   * window and is never stored: what is changed there changes the part, so it changes at every place. Always one the document has.
   */
  get activePlace(): string {
    return activePlaceOf(this.doc, this.activeComponent, this.chosenPlace);
  }

  /**
   * Makes a component the active one, at `place` or, without it, at the place nearest to the one worked on so far. Returns false for one the document does not
   * have and for one of a linked part (nothing changes then). Not an undo step.
   */
  activateComponent(id: string, place: string = this.activePlace): boolean {
    if (!this.canBeActive(id)) return false;
    const before = this.activeComponent;
    const placeBefore = this.activePlace;
    this.chosenComponent = id;
    this.chosenPlace = activePlaceOf(this.doc, id, place);
    if (id !== before || this.chosenPlace !== placeBefore) this.notifyActive();
    return true;
  }

  /** Like subscribe, but only called when activeComponent or activePlace changes (activateComponent, or a document that no longer or again has the chosen one). */
  subscribeActive = (listener: DocumentListener): (() => void) => {
    this.activeListeners.add(listener);
    return () => {
      this.activeListeners.delete(listener);
    };
  };

  /**
   * Marks a snapshot as saved: the one that was written (default: the current one). Pass the snapshot taken before an
   * asynchronous save started, so edits made while the file was being written keep the document dirty. A snapshot that
   * is no longer reachable by undo or redo leaves the document dirty.
   */
  markSaved(snapshot: HalfCubeDocument = this.doc): void {
    const before = this.isDirty;
    this.saved = snapshot;
    if (this.isDirty !== before) this.notifyDirty();
  }

  /**
   * Marks the document as having changes that exist in no file, without changing it: a document restored from an autosave
   * entry. It stays dirty until markSaved or load; undo cannot make it clean.
   */
  markUnsaved(): void {
    const before = this.isDirty;
    this.saved = null;
    if (this.isDirty !== before) this.notifyDirty();
  }

  /**
   * Writes down where the files of the linked parts lie as seen from the project's own file (FileLink.folder; undefined: only the name stands there). That follows
   * from where the project is saved and is nothing the user did, so it is no undo step, it holds for every state undo and redo can bring back, and a saved document
   * stays saved. Nothing else can be changed this way, which is why it needs no permit of the lock (link-lock.ts). The listeners hear of it as of a "join": the
   * snapshot is another one, and there is no new step.
   */
  settleLinkFolders(folderOf: (link: FileLink) => string | undefined): void {
    const done = new Map<HalfCubeDocument, HalfCubeDocument>();
    const settled = (doc: HalfCubeDocument): HalfCubeDocument => {
      let next = done.get(doc);
      if (next === undefined) done.set(doc, (next = withLinkFolders(doc, (link) => { const folder = folderOf(link); return folder === undefined ? undefined : wholeText(folder); })));
      return next;
    };
    for (const entry of this.undoStack) entry.before = settled(entry.before);
    this.redoStack.forEach((doc, i) => (this.redoStack[i] = settled(doc)));
    if (this.openGroup) this.openGroup.redo = this.openGroup.redo.map(settled);
    const saved = this.saved === null ? undefined : settled(this.saved);
    const doc = settled(this.doc);
    if (doc !== this.doc) this.set(doc, "join", saved);
    else if (saved !== undefined) this.saved = saved;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Counts every change of the snapshot (commit, join, undo, redo, load); for tests and change detection. Not the number of undo steps. */
  get changeCount(): number {
    return this.changes;
  }

  /** What the change was that the listeners are being told about (or were told about last). */
  get lastChange(): ChangeKind {
    return this.last;
  }

  /** True while a group is open. */
  get grouping(): boolean {
    return this.openGroup !== null;
  }

  /** Next value of the id counter (what nextId will be in the next committed document). */
  get nextIdValue(): number {
    return this.counter;
  }

  /** Next value of the counter of the automatic dimension names (what nextParameter will be in the next committed document). */
  get nextParameterValue(): number {
    return this.parameterCounter;
  }

  /**
   * A new number for an automatic name (d17) that was never used in this document: a dimension takes one when it is made, an
   * extrusion's distance can take one the same way. Never comes back, not after an undo. Not an undo step.
   */
  newParameterNumber(): number {
    return this.parameterCounter++;
  }

  /** A new id that was never used in this document, e.g. newId("l") -> "l17". Not an undo step. */
  newId(kind: IdKind): string {
    return `${kind}${this.counter++}`;
  }

  /**
   * Commits a new document state as one undo step and clears the redo stack. The values that have formulas are calculated again first
   * (settleExpressions), so what follows from the change is part of the same step. The document's nextId is raised to the
   * store's counter. Returns the committed snapshot. Committing an identical object is a no-op.
   *
   * While a group is open only its first commit makes an undo step; later ones are merged into that step (a "join").
   * If the group's step is no longer the newest one (it fell out of the undo depth), the commit starts a new step and
   * the group continues with that.
   *
   * A commit that would change a linked part throws LinkedPartLocked and changes nothing (link-lock.ts). `permit` lets it change that one part; only the actions
   * that take over a newer state of the file or let go of it have one.
   */
  commit(next: HalfCubeDocument | ((current: HalfCubeDocument) => HalfCubeDocument), permit?: LinkPermit): HalfCubeDocument {
    // Wherever a text came from, a half character in it would keep the document from being saved.
    const asked = withWholeTexts(typeof next === "function" ? next(this.doc) : next, this.doc);
    if (asked === this.doc) return this.doc;
    // Every value that has a formula follows the values it uses, inside this commit, so a change and what follows from it are one undo
    // step. The editors check before they commit and refuse with a reason; a document that still fails here is a bug of the caller.
    const settled = settleExpressions(asked, (kind) => this.newId(kind));
    if (!settled.ok) throw new Error(`The document store refused a document whose formulas cannot be calculated: ${refusalMessage({ kind: "invalid", problems: settled.problems })}`);
    // The groups of timeline steps follow the timeline in the same commit (a deleted step leaves its group, a step added inside one joins it).
    // Bodies of one step that lie in several components keep the order the step gives them its results in. A joint that lost a part it stood on (a deleted
    // component or occurrence) goes with it, like the joints of a deleted part, and so does the link of a deleted linked part.
    // What follows from the change is in it by now, so the lock of the linked parts sees everything that would be different.
    // The paths a drawing has stored follow the places of the bodies; a deleted place leaves them lost.
    const arranged = settleDrawingPlaces(settleLinks(settleJoints(settleBodyPlaces(settleStepGroups(settled.doc), this.doc))), this.doc);
    // The lamps go along with what they stand on, and a copy of a body gets the lamps and the light group of the original.
    const proposed = linkedChange(this.doc, settleLights(arranged, this.doc, bodyOrigin, () => this.newId("z")), permit);
    this.counter = Math.max(this.counter, proposed.nextId);
    this.parameterCounter = Math.max(this.parameterCounter, nextParameterOf(proposed));
    let doc = proposed.nextId === this.counter ? proposed : { ...proposed, nextId: this.counter };
    // The counter of the names is written once a name was handed out (documents that have none keep their shape: absent means 0).
    if ((doc.nextParameter ?? 0) !== this.parameterCounter) doc = { ...doc, nextParameter: this.parameterCounter };
    this.check(doc);
    const group = this.openGroup;
    const joins = group !== null && group.entry !== null && group.entry === this.undoStack.at(-1);
    if (!joins) {
      const entry: UndoEntry = { before: this.doc };
      this.undoStack.push(entry);
      if (this.undoStack.length > this.maxUndo) this.undoStack.shift();
      if (group) group.entry = entry;
    }
    this.redoStack.length = 0;
    this.set(doc, joins ? "join" : "commit");
    return doc;
  }

  /**
   * Starts a group: every commit until close() is one undo step, one undo removes all of them and one redo brings them
   * back. For one user action that needs several commits. Throws when a group is open already (groups do not nest:
   * two actions at once would be a bug of the caller). Undo, redo and load end the group.
   */
  beginGroup(): UndoGroup {
    if (this.openGroup) throw new Error("An undo group is already open; groups cannot be nested.");
    const state: GroupState = { entry: null, redo: [...this.redoStack] };
    this.openGroup = state;
    const isOpen = (): boolean => this.openGroup === state;
    return {
      get open() {
        return isOpen();
      },
      close: () => {
        if (isOpen()) this.openGroup = null;
      },
      cancel: () => {
        if (!isOpen()) return;
        this.openGroup = null;
        const entry = state.entry;
        // The group's step is the newest one while the group is open (a commit of the group always lands on it), unless it fell out of the undo depth.
        if (entry === null || this.undoStack.at(-1) !== entry) return;
        this.undoStack.pop();
        this.redoStack.length = 0;
        this.redoStack.push(...state.redo);
        this.set(entry.before, "undo");
      },
    };
  }

  /** Runs fn inside a group and closes the group afterwards, also when fn throws. */
  group<T>(fn: () => T): T {
    const group = this.beginGroup();
    try {
      return fn();
    } finally {
      group.close();
    }
  }

  /** Like group() for an async action: the group stays open until the promise settles. */
  async groupAsync<T>(fn: () => Promise<T>): Promise<T> {
    const group = this.beginGroup();
    try {
      return await fn();
    } finally {
      group.close();
    }
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.openGroup = null;
    this.redoStack.push(this.doc);
    this.set(entry.before, "undo");
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.openGroup = null;
    this.undoStack.push({ before: this.doc });
    this.set(next, "redo");
    return true;
  }

  /**
   * The states an undo or a redo can bring back, without the current one, the nearest first. What belongs to a document but is not part of it (the files
   * of its meshes) has to stay for as long as one of them names it.
   */
  history(): HalfCubeDocument[] {
    const undo = this.undoStack.map((e) => e.before).reverse();
    const redo = [...this.redoStack].reverse();
    const out: HalfCubeDocument[] = [];
    for (let i = 0; i < Math.max(undo.length, redo.length); i++) out.push(...undo.slice(i, i + 1), ...redo.slice(i, i + 1));
    return out;
  }

  /** Replaces the document without undo history (new or opened document). The loaded state counts as saved. */
  load(doc: HalfCubeDocument): void {
    this.check(doc);
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.counter = doc.nextId;
    this.parameterCounter = nextParameterOf(doc);
    this.openGroup = null;
    this.set(doc, "load", doc);
  }

  private check(doc: HalfCubeDocument): void {
    if (!this.validate) return;
    const problems = documentProblems(doc);
    if (problems.length) throw new Error(`The document store refused an invalid document: ${problems.join(" ")}`);
  }

  private set(doc: HalfCubeDocument, kind: ChangeKind, saved?: HalfCubeDocument): void {
    const dirtyBefore = this.isDirty;
    const activeBefore = this.activeComponent;
    const placeBefore = this.activePlace;
    if (kind === "load") {
      this.chosenComponent = ROOT_COMPONENT;
      this.chosenPlace = "";
    }
    this.doc = doc;
    if (saved) this.saved = saved;
    this.last = kind;
    this.changes++;
    for (const l of [...this.listeners]) l();
    if (this.isDirty !== dirtyBefore) this.notifyDirty();
    if (this.activeComponent !== activeBefore || this.activePlace !== placeBefore) this.notifyActive();
  }

  private notifyActive(): void {
    for (const l of [...this.activeListeners]) l();
  }

  private notifyDirty(): void {
    for (const l of [...this.dirtyListeners]) l();
  }
}
