// ModelSync keeps the engine's model in step with the document: after every committed change (and every undo or
// redo) it sends the whole document with model.sync; while a dialog previews a step it sends the committed document
// plus that step as a preview. Requests go through LatestOnly, so fast changes never pile up.
//
// Revisions keep counting across engine restarts. When an engine becomes ready again after a crash, the current
// state (committed document, or the open preview built on it) is simply sent again: the engine keeps no editing
// state, so that is all a restart needs.
//
// While a sketch is open no model.sync is sent (the body is rebuilt when the sketch is finished); hold() does that, and nothing
// sends one while a hold is in place. A sketch on a body face needs the frame and the projected edges the engine works out for it.
// They depend only on the steps before the sketch and on its plane, never on its own geometry or on later steps, so an answer stays
// good for them as long as that part of the document is unchanged (planeSteps); otherwise waitPlaneSteps waits for the answer on its
// way or asks once more. While held, a later face sketch keeps the plane of the shown answer (an edit of the open sketch would change
// it only through a rebuild, which comes when the sketch is finished); a face sketch is therefore opened on its frame before the hold.
//
// Hanging work: a committed state goes out with a busy context ("open" for the document just loaded, "restored" for a
// state ModelSync itself brought back after a cancel, else "model"), so the "still computing" notice can offer to cancel it and say
// what that does. When the user cancels a change, ModelSync takes it back (one undo step, or a redo when the change was an undo of
// the user's); a cancelled document that was just opened is the file flow's business (onEngineEvent); a state ModelSync brought back
// itself stays as it is when it is cancelled too (no redo: that would swing between the two states for ever).
//
// A step that ends the engine: a hardware fault in the geometry kernel cannot be caught, the engine ends, and without more the
// restart would send the same document again, end the engine again and finally lock the state. The engine writes the step it was on into a crash
// note (engine/crash-note.ts); the engine client hands it over with the exit and counts no strike for it, and ModelSync puts the step on the list of
// model.sync crashedSteps (crashed-steps.ts): the engine leaves it out (step_crashed) and builds the rest, so the document opens and the step can be
// changed, suppressed or deleted. A changed step is built again; a load starts with an empty list.
//
// A cancelled state is never sent again by itself until a document is loaded, whatever else brings it back: an undo or redo, an engine restart,
// a change of the display accuracy, a closing dialog, a forced sync. It is remembered by the content the engine reads (modelKey), not
// by the snapshot object, so a camera view saved meanwhile or the same content written again is the same state. Only a state with
// other content goes out. A load (open, new, restore) is a deliberate new attempt and empties the set, because ModelSync outlives the
// documents it serves. The set is small and bounded. A state the engine client refuses (it stopped the engine twice) is reported
// once per content (onEngineEvent) and not sent again on its own.
// Saved steps: before the first request of a document on an engine the supervisor is told its id, so the engine gets what an earlier run
// computed for it; and when enough was computed since and nothing is going on, the supervisor is asked to keep it for the next opening. Both only
// save time: nothing waits for them and nothing depends on them.
import type { CommandInput, Reply } from "../engine/client.ts";
import { isCommandError, isCrashed, isRefused, isUserCancelled, tooLargeForMessage, type EngineCommandError, type EngineRefusedError } from "../engine/errors.ts";
import type { HeldMesh, ModelResult, StepStatus } from "../engine/generated/protocol.ts";
import { realClock, type WatchdogClock } from "../engine/watchdog.ts";
import { sameModelComponents } from "../document/body-transparency.ts";
import { withoutComponents } from "../document/components.ts";
import { fingerprint } from "../engine/hang-guard.ts";
import type { ExitInfo } from "../engine/transport.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { CrashedSteps } from "./crashed-steps.ts";
import { defaultDisplayAccuracy, type DisplayAccuracy, type DisplayAccuracySource } from "./display-accuracy.ts";
import type { ModelView } from "./editors.ts";
import { MODEL_STALL_TIMEOUT_MS, type EngineLink } from "./engine-link.ts";
import { LatestOnly, type LatestResult } from "./latest-only.ts";
import type { ModelMeshes } from "./meshes.ts";
import { HeldMeshes, MeshNotHeldError } from "./held-meshes.ts";

export interface ModelPreview {
  /** The previewed document, built on the committed one at the moment it is sent. */
  build(committed: HalfCubeDocument): HalfCubeDocument;
  /** Steps being previewed (their bodies are marked preview). */
  features: string[];
}

interface SyncRequest {
  document: HalfCubeDocument;
  purpose: "commit" | "preview";
  features: string[];
  accuracy: DisplayAccuracy;
  /** What the committed state is, fixed when the request is made (see contextFor); a preview has none. */
  context: RequestContext;
  /** "Alle berechnen" (recomputeAll): the engine rebuilds every step and ignores its cache (model.sync noCache). */
  noCache?: boolean;
}

/** What a committed state that went wrong in the engine was: the document just loaded (opened, restored) or a change. */
export type ModelSyncContext = "open" | "model";

/** ModelSyncContext plus "restored": a state ModelSync brought back itself after a cancel, which stays as it is when cancelled. */
type RequestContext = ModelSyncContext | "restored";

/** How many cancelled states are remembered (the oldest is forgotten first). Every cancel by the user adds one, so this is generous. */
const MAX_CANCELLED_STATES = 32;

/** Hanging work around a committed state (see the head of this file). */
export type ModelEngineEvent =
  /** The user cancelled the computation of this document. restarted: the engine did not stop in time and was restarted. */
  | { kind: "userCancelled"; context: ModelSyncContext; document: HalfCubeDocument; restarted: boolean }
  /** The engine client refused to send this document: it stopped the engine twice in this program run. */
  | { kind: "refused"; context: ModelSyncContext; document: HalfCubeDocument; error: EngineRefusedError };

/** A committed state was not shown because it, or what the engine computed of it, is larger than one message may be. */
export interface ModelTooLargeEvent {
  /** request: the document itself; answer: the computed model. */
  direction: "request" | "answer";
  bytes: number;
  allowed: number;
  error: Error;
}

/** A committed state the engine could not read: it answered with `error` and computed nothing. */
export interface ModelUnreadableEvent {
  error: EngineCommandError;
}

export interface ModelSyncOptions {
  clock?: WatchdogClock;
  /**
   * The display accuracy (settings choice). Sent with every model.sync; a change of the level sends the current state
   * again at once, because the engine meshes a step again when the level differs from its cached mesh. Default "normal".
   */
  displayAccuracy?: DisplayAccuracySource;
  /** The mesh files of the document: the engine gets each before the first state that names it, and again when it has lost it. */
  meshes?: Pick<ModelMeshes, "sendFor" | "needsAgain">;
}

/** Less computing than this since the last time is not worth writing a file for. */
export const SAVE_STEPS_AFTER_MS = 1_500;
/** How long nothing may have come from the engine before the steps are saved. */
export const SAVE_STEPS_IDLE_MS = 3_000;

/** Top-level document fields the engine's model never reads: a commit that changes only these needs no model.sync. */
const MODEL_FREE_FIELDS: ReadonlySet<string> = new Set(["views", "selectionSets", "analyses", "originHidden", "startView", "nextId", "materials", "appearances", "occurrences", "joints", "animations", "links", "render", "lamps", "lightGroups", "drawings"]);

/** The document settings without the display-only mass unit and the projection method of the drawings (the engine reads no setting, but a change of the other ones still goes to it). */
function modelSettings(settings: HalfCubeDocument["settings"]): HalfCubeDocument["settings"] {
  if (settings.massUnit === undefined && settings.projection === undefined) return settings;
  const { massUnit: _massUnit, projection: _projection, ...rest } = settings;
  return rest;
}

function sameModelSettings(a: HalfCubeDocument["settings"], b: HalfCubeDocument["settings"]): boolean {
  if (a === b) return true;
  const x = modelSettings(a) as unknown as Record<string, unknown>;
  const y = modelSettings(b) as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...keys].every((k) => x[k] === y[k]);
}

/** The same steps for the engine: each is the same object, or differs in nothing but the component it belongs to. */
function sameModelTimeline(a: HalfCubeDocument["timeline"], b: HalfCubeDocument["timeline"]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((step, i) => {
    const other = b[i]!;
    if (step === other) return true;
    const x = step as unknown as Record<string, unknown>;
    const y = other as unknown as Record<string, unknown>;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => k === "component" || x[k] === y[k]);
  });
}

/**
 * True when both documents give the engine the same input (snapshots share every unchanged subtree). The components do not count, only the bodies and their
 * order (document/components.ts, withoutComponents); neither do the display-only fields of the bodies
 * (`transparency`, `visible`, `material`, `appearance`, `faceAppearances`), the lists of materials and appearances, the drawings and the mass unit do not count.
 */
export function sameModelInput(a: HalfCubeDocument, b: HalfCubeDocument): boolean {
  if (a === b) return true;
  const x = withoutComponents(a) as unknown as Record<string, unknown>;
  const y = withoutComponents(b) as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    if (MODEL_FREE_FIELDS.has(key) || x[key] === y[key]) continue;
    if (key === "components" && sameModelComponents(x[key] as HalfCubeDocument["components"], y[key] as HalfCubeDocument["components"])) continue;
    if (key === "timeline" && sameModelTimeline(a.timeline, b.timeline)) continue;
    if (key === "settings" && sameModelSettings(a.settings, b.settings)) continue;
    return false;
  }
  return true;
}

/**
 * A checksum of what the engine reads of a document: everything except the fields in MODEL_FREE_FIELDS and the display-only parts of the
 * components (the same input sameModelInput compares), so two snapshots with the same checksum give the engine the same work.
 */
export function modelKey(document: HalfCubeDocument): string {
  const input: Record<string, unknown> = {};
  const sent = withoutComponents(document);
  for (const [key, value] of Object.entries(sent)) {
    if (MODEL_FREE_FIELDS.has(key)) continue;
    if (key === "settings") input[key] = modelSettings(document.settings);
    else
      input[key] =
        key === "components"
          ? sent.components.map((c) => ({
              id: c.id,
              bodies: c.bodies.map((b) => ({ id: b.id, name: b.name, createdBy: b.createdBy })),
            }))
          : value;
  }
  return fingerprint({ model: input });
}

const sameJson = (x: unknown, y: unknown): boolean => x === y || JSON.stringify(x) === JSON.stringify(y);

/**
 * True when both documents give the engine the same input for the plane of the sketch step `featureId`: the same steps before it,
 * the same plane and projections of the sketch, and the same parameters, settings and bodies made by those steps. The sketch's own geometry and
 * every later step do not count: the frame and the projected edges of a sketch come from the body just before it. False when
 * either document has no such sketch at the same place.
 */
export function samePlaneInput(first: HalfCubeDocument, second: HalfCubeDocument, featureId: string): boolean {
  const a = withoutComponents(first), b = withoutComponents(second);
  const at = a.timeline.findIndex((f) => f.id === featureId);
  const fa = a.timeline[at], fb = b.timeline[at];
  if (fa?.type !== "sketch" || fb?.type !== "sketch" || fb.id !== featureId || !sameJson(fa.plane, fb.plane)) return false;
  // What the sketch's projections give comes from the same rebuild as its frame (absent and empty are the same).
  if (!sameJson(fa.projections ?? [], fb.projections ?? [])) return false;
  for (let k = 0; k < at; k++) if (!sameJson(a.timeline[k], b.timeline[k])) return false;
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
    // nextParameter only counts the names of dimensions (it changes with the sketch's own dimensions).
    if (MODEL_FREE_FIELDS.has(key) || key === "nextParameter" || key === "timeline" || key === "components") continue;
    if (!sameJson(x[key], y[key])) return false;
  }
  const before = new Set(a.timeline.slice(0, at).map((f) => f.id));
  const made = (d: HalfCubeDocument) => d.components.flatMap((c) => c.bodies.filter((body) => before.has(body.createdBy)).map((body) => [body.id, body.createdBy]));
  return sameJson(made(a), made(b));
}

const EMPTY_VIEW: ModelView = {
  revision: 0,
  purpose: null,
  outcome: null,
  steps: [],
  bodies: [],
  endedBodies: [],
  timings: null,
  pending: false,
};

export class ModelSync {
  private view: ModelView = EMPTY_VIEW;
  private readonly listeners = new Set<() => void>();
  private revision = 0;
  private holds = 0;
  private preview: ModelPreview | null = null;
  /** The document the shown answer was built for, a previewed one too (null before the first answer). */
  private shownInput: HalfCubeDocument | null = null;
  /** The last request sent and its answer to come; cleared when that answer fails, so the next caller asks again. */
  private inflight: { document: HalfCubeDocument; result: Promise<LatestResult<Reply<"model.sync">>> } | null = null;
  /** Document, purpose and accuracy of the last submitted request, to skip sending the same state twice. */
  private last: { document: HalfCubeDocument; purpose: string; accuracy: DisplayAccuracy } | null = null;
  /** Checksums (modelKey) of the committed states whose computation the user cancelled: never sent again on their own, whatever asks. */
  private readonly cancelledKeys: string[] = [];
  /** modelKey per snapshot, so a snapshot is summed up once. */
  private readonly keyCache = new WeakMap<HalfCubeDocument, string>();
  /** True while ModelSync itself undoes or redoes a cancelled change: such a step is not an undo of the user's. */
  private restoring = false;
  /** The snapshot a step of ModelSync's own brought back (null after any other change of the document). */
  private restored: HalfCubeDocument | null = null;
  /** Id of the last request sent, to cancel it when its answer is no longer wanted. */
  private lastRequestId = 0;
  private readonly accuracySource: DisplayAccuracySource | undefined;
  private readonly meshes: ModelSyncOptions["meshes"];
  private readonly lane: LatestOnly<SyncRequest, Reply<"model.sync">>;
  private readonly unsubscribe: (() => void)[] = [];
  private readonly link: EngineLink;
  private readonly store: DocumentStore;
  /**
   * The document as it was loaded last (opened, restored, or the one the model started with), until the first change of the model after
   * it; then null. Only its computation counts as "open": an undo back to the same state is a change like any other. A commit the
   * engine does not read (a saved camera view) leaves it, so a cancel then still means "the document just opened".
   */
  private loaded: HalfCubeDocument | null;
  private readonly engineListeners = new Set<(event: ModelEngineEvent) => void>();
  private readonly tooLargeListeners = new Set<(event: ModelTooLargeEvent) => void>();
  /** The state last told as too large, so a resend of the same one (another display accuracy, an engine restart) stays quiet. */
  private tooLargeTold: HalfCubeDocument | null = null;
  private readonly unreadableListeners = new Set<(event: ModelUnreadableEvent) => void>();
  private unreadableTold: HalfCubeDocument | null = null;
  /** Fingerprints of refused states already reported, so a refusal is told once and not at every resend; emptied when a committed state is computed. */
  private readonly refusalsTold = new Set<string>();
  /** Steps that ended the engine in this program run: listed in model.sync crashedSteps as long as they are unchanged. */
  private readonly crashed = new CrashedSteps();
  /** The shown bodies, mesh and names, which the engine need not send again. */
  private readonly held = new HeldMeshes();
  /** The running engine takes the list of held meshes. */
  private namesHeld = true;
  private readonly clock: WatchdogClock;
  /** documentId of the last request on the running engine; another one asks for its saved steps first. */
  private stepsOf: string | null = null;
  /** What was computed for that document and is not kept yet, in ms. */
  private unsavedMs = 0;
  private saveTimer: unknown = null;

  constructor(link: EngineLink, store: DocumentStore, options: ModelSyncOptions = {}) {
    this.link = link;
    this.store = store;
    this.loaded = store.getSnapshot();
    this.accuracySource = options.displayAccuracy;
    this.meshes = options.meshes;
    this.clock = options.clock ?? realClock;
    this.lane = new LatestOnly<SyncRequest, Reply<"model.sync">>({
      clock: options.clock,
      send: (r) => {
        this.meshes?.sendFor(r.document);
        this.useSavedSteps(r);
        // The ids of the requests this send made (the retry without a list of held meshes makes a second one): the crash that ended one of them.
        const askedIds: number[] = [];
        const ask = (held: readonly HeldMesh[]) => {
          const asked = link.request(syncCommand(r, ++this.revision, this.crashed.listFor(r.document), held), {
            // Per step, not for the whole rebuild: the engine reports each step it starts.
            timeoutMs: MODEL_STALL_TIMEOUT_MS,
            // Only committed states can be cancelled through the notice; a preview belongs to its dialog.
            ...(r.purpose === "commit" ? { busy: { kind: r.context } } : {}),
          });
          this.lastRequestId = asked.id;
          askedIds.push(asked.id);
          return asked;
        };
        const named = this.held.name();
        const first = ask(this.namesHeld ? named.list : []);
        const handle =
          !this.namesHeld || named.list.length === 0
            ? first
            : {
                ...first,
                // Whole again before anyone reads it: the editors of the steps look at the names in the answer itself, not only at the shown view.
                reply: first.reply
                  .then((r) => ({ ...r, message: named.complete(r.message) }))
                  .catch((error: unknown) => {
                    // Something was left out that was not named: with nothing named the engine leaves nothing out.
                    if (error instanceof MeshNotHeldError) return ask([]).reply;
                    // An engine of another build may not know the list yet and refuses the command for it: it is asked again without one, and
                    // not given one any more.
                    if (!isCommandError(error) || error.code !== "bad_message" || !this.namesHeld) throw error;
                    this.namesHeld = false;
                    return ask([]).reply;
                  }),
              };
        // The engine ended on a step: it goes on the list before the lane settles this request, so the state that is sent next (the one the
        // lane holds back, or the same one after the restart) already leaves it out. Looked at for every request, also one whose answer the
        // lane drops because a newer state replaced it.
        handle.reply.catch((error: unknown) => {
          if (isCrashed(error)) this.rememberCrash(error.info, r.document, askedIds);
        });
        return handle;
      },
      cancel: (id) => link.cancel(id),
    });
    this.unsubscribe.push(
      store.subscribe(() => {
        const snapshot = store.getSnapshot();
        if (store.lastChange === "load") {
          this.loaded = snapshot;
          // Whatever was previewed was made for the document that is gone. Who made it can still end it, which then changes nothing.
          this.preview = null;
          this.forgetCancelled();
          // A load is a deliberate new attempt, and another document may have other steps under the same ids.
          this.crashed.clear();
        } else if (this.loaded && !sameModelInput(this.loaded, snapshot)) this.loaded = null;
        this.restored = this.restoring ? snapshot : null;
        void this.sync();
      }),
    );
    if (this.accuracySource) {
      // The source may notify on every settings change; only a change of this level sends the state again.
      let known = this.displayAccuracy;
      this.unsubscribe.push(
        this.accuracySource.subscribe(() => {
          const now = this.displayAccuracy;
          if (now === known) return;
          known = now;
          void this.sync(true);
        }),
      );
    }
    this.unsubscribe.push(
      link.onReady(() => {
        this.last = null; // a new engine knows nothing: send the current state again
        this.namesHeld = true;
        this.stepsOf = null;
        void this.sync();
      }),
    );
    if (link.isReady()) void this.sync();
  }

  getView = (): ModelView => this.view;

  /**
   * The document the shown answer was built for (a previewed one too), or null before the first answer: what the engine's cache holds
   * the steps of. A search that builds a step of it again (model.maxValue) sends exactly this document, so the steps before come from the cache.
   */
  shownDocument(): HalfCubeDocument | null {
    return this.shownInput;
  }

  /** A committed state that is too large for one message, told once per state. The view keeps showing the state before. Returns the remover. */
  onTooLarge(listener: (event: ModelTooLargeEvent) => void): () => void {
    this.tooLargeListeners.add(listener);
    return () => {
      this.tooLargeListeners.delete(listener);
    };
  }

  /** A committed state the engine could not read, told once per state. The view keeps showing the state before. Returns the remover. */
  onUnreadable(listener: (event: ModelUnreadableEvent) => void): () => void {
    this.unreadableListeners.add(listener);
    return () => {
      this.unreadableListeners.delete(listener);
    };
  }

  /** Hanging work around a committed state: a cancel by the user, a refusal. Returns the remover. */
  onEngineEvent(listener: (event: ModelEngineEvent) => void): () => void {
    this.engineListeners.add(listener);
    return () => {
      this.engineListeners.delete(listener);
    };
  }

  /**
   * The refusal the engine client would answer the committed state of `document` with (it stopped the engine twice in this
   * program run), or null. The file flow asks before it puts an opened document into the window.
   */
  refusalFor(document: HalfCubeDocument): EngineRefusedError | null {
    // Asked before a load, and a load empties the list of crashed steps: the command that will be sent has none.
    return this.link.refusal?.(syncCommand({ document, purpose: "commit", features: [], accuracy: this.displayAccuracy, context: "model" }, 0)) ?? null;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The level the next request goes out with. */
  get displayAccuracy(): DisplayAccuracy {
    return this.accuracySource?.get() ?? defaultDisplayAccuracy;
  }

  /** Last revision sent (keeps counting across engine restarts). */
  get lastRevision(): number {
    return this.revision;
  }

  /** Stops sending committed changes until the returned function is called (open sketch). */
  hold(): () => void {
    this.holds++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds--;
      void this.sync();
    };
  }

  /** Shows a preview (dialog open or a value changed); resolves with the engine's answer for exactly this state. */
  setPreview(preview: ModelPreview): Promise<LatestResult<Reply<"model.sync">>> {
    this.preview = preview;
    return this.sync(true);
  }

  /** Ends the preview; the committed document is shown again. */
  clearPreview(): Promise<LatestResult<Reply<"model.sync">>> {
    this.preview = null;
    return this.sync(true);
  }

  /**
   * Sends the current state now (the committed document, or the preview built on it) and resolves with the engine's answer for it;
   * the view shows that answer as usual. How a sketch on a body face learns its frame and projected edges when no answer for them is
   * shown or on its way (waitPlaneSteps). Sends nothing while a hold is in place (superseded).
   */
  refresh(): Promise<LatestResult<Reply<"model.sync">>> {
    return this.sync(true);
  }

  /**
   * "Alle berechnen": the committed state is sent again with noCache, so the engine rebuilds every step and keeps the
   * result as its new cache. This is the user's own command to compute again, so what was held back is let go first: the list of steps that
   * ended the engine (a random crash is then repeatable; a step that really crashes the kernel ends the engine again and is put back on the
   * list), and the memory of states whose computation the user cancelled. Resolves with the engine's answer for exactly this state;
   * superseded while a sketch holds the model.
   */
  recomputeAll(): Promise<LatestResult<Reply<"model.sync">>> {
    this.crashed.clear();
    this.forgetCancelled();
    return this.sync(true, true);
  }

  /**
   * The step states of the shown answer when they hold for the plane of the sketch step featureId in the committed document (see
   * samePlaneInput; a preview answer counts too, it is built on the committed document), else null. While a hold is in place they are
   * also given when the shown answer has a state for that step: nothing is rebuilt while a sketch is open, so a later face sketch keeps
   * its last frame (and its regions) until the sketch is finished and the rebuild resolves it again.
   */
  planeSteps(featureId: string): readonly StepStatus[] | null {
    const shown = this.shownInput;
    if (shown === null) return null;
    if (samePlaneInput(shown, this.store.getSnapshot(), featureId)) return this.view.steps;
    return this.holds > 0 && this.view.steps.some((s) => s.featureId === featureId) ? this.view.steps : null;
  }

  /**
   * The step states that hold for the plane of the sketch step featureId: the shown ones when they do (planeSteps), else those of the
   * answer on its way when it is built on the same input, else of a new request. Null when the document keeps changing under it, and
   * while a hold is in place when nothing fits (no request is sent then); rejects when the engine does not answer. A failed answer is
   * given to the callers that waited for it only; the next call asks again.
   */
  async waitPlaneSteps(featureId: string): Promise<readonly StepStatus[] | null> {
    for (let attempt = 0; attempt < 4; attempt++) {
      const shown = this.planeSteps(featureId);
      if (shown) return shown;
      const committed = this.store.getSnapshot();
      const running = this.inflight && samePlaneInput(this.inflight.document, committed, featureId) ? this.inflight : null;
      let promise: Promise<LatestResult<Reply<"model.sync">>>;
      let document: HalfCubeDocument | null;
      if (running) {
        promise = running.result;
        document = running.document;
      } else if (this.holds > 0) {
        return null;
      } else {
        promise = this.refresh();
        // sync() records the request it sent before it returns; nothing is recorded when it sent none (engine not ready).
        document = this.inflight?.result === promise ? this.inflight.document : null;
      }
      const result = await promise;
      if (result.kind === "failed") throw result.error;
      if (result.kind === "superseded") continue;
      // The answer counts when its request is built on the same input as the document is now.
      if (document && samePlaneInput(document, this.store.getSnapshot(), featureId)) return result.value.message.steps;
    }
    return null;
  }

  /**
   * Sends the current state unless it was the last one sent (force: always). Nothing while a hold is in place (except a preview). noCache is
   * only for recomputeAll: the request asks the engine to rebuild every step.
   */
  sync(force = false, noCache = false): Promise<LatestResult<Reply<"model.sync">>> {
    const committed = this.store.getSnapshot();
    if (!this.preview && this.holds > 0) return Promise.resolve({ kind: "superseded" });
    // What the committed state no longer matches (a step changed, suppressed or deleted) leaves the list. Not while a dialog previews: the preview's
    // own crash would be forgotten before the state is sent again, and the engine would end on it for ever.
    if (!this.preview) this.crashed.prune(committed);
    const accuracy = this.displayAccuracy;
    const request: SyncRequest = this.preview
      ? { document: this.preview.build(committed), purpose: "preview", features: this.preview.features, accuracy, context: "model", ...(noCache ? { noCache } : {}) }
      : { document: committed, purpose: "commit", features: [], accuracy, context: this.contextFor(committed), ...(noCache ? { noCache } : {}) };
    // Skipped when nothing the engine reads has changed: the same snapshot again, or a commit that only saved a camera view.
    if (
      !force &&
      this.last &&
      this.last.purpose === request.purpose &&
      this.last.accuracy === request.accuracy &&
      sameModelInput(this.last.document, request.document)
    ) {
      return Promise.resolve({ kind: "superseded" });
    }
    // A cancelled state is never sent on its own, forced or not: there is no command of the user that means "compute it again", so it
    // stands until the user changes it. (A preview is the user at work in a dialog and has another content.)
    if (request.purpose === "commit" && this.wasCancelled(request.document)) {
      this.standStill();
      return Promise.resolve({ kind: "superseded" });
    }
    if (!this.link.isReady()) {
      this.last = null; // sent when the engine is ready
      return Promise.resolve({ kind: "failed", error: new Error("The engine is not ready; the model is rebuilt as soon as it is.") });
    }
    this.last = { document: request.document, purpose: request.purpose, accuracy: request.accuracy };
    this.update({ pending: true });
    const result = this.lane.submit(request);
    const inflight = { document: request.document, result };
    this.inflight = inflight;
    void result.then((r) => {
      // A failed request is not waited for again: the next waitPlaneSteps asks anew instead of getting the old failure.
      if (r.kind === "failed" && this.inflight === inflight) this.inflight = null;
      if (r.kind === "failed" && request.purpose === "commit" && this.engineTrouble(r.error, request)) return;
      if (r.kind === "failed" && request.purpose === "commit") {
        this.tellTooLarge(r.error, request.document);
        this.tellUnreadable(r.error, request.document);
      }
      this.apply(r, request.document);
    });
    return result;
  }

  /** What the committed state is: one ModelSync brought back itself, the document just loaded (as far as the engine reads it), or a change. */
  private contextFor(document: HalfCubeDocument): RequestContext {
    if (this.restored === document) return "restored";
    if (this.loaded && sameModelInput(document, this.loaded)) return "open";
    return "model";
  }

  private keyOf(document: HalfCubeDocument): string {
    let key = this.keyCache.get(document);
    if (key === undefined) {
      key = modelKey(document);
      this.keyCache.set(document, key);
    }
    return key;
  }

  /** True when the user cancelled the computation of a state with the same content as this one. Sums nothing up while nothing was cancelled. */
  private wasCancelled(document: HalfCubeDocument): boolean {
    return this.cancelledKeys.length > 0 && this.cancelledKeys.includes(this.keyOf(document));
  }

  /**
   * A load (open, new, restore) is a deliberate new attempt: cancelled states of earlier documents are forgotten. `last` is dropped too,
   * or the same content would still count as "already sent" and be skipped.
   */
  private forgetCancelled(): void {
    if (this.cancelledKeys.length === 0) return;
    this.cancelledKeys.length = 0;
    this.last = null;
  }

  private rememberCancelled(document: HalfCubeDocument): void {
    const key = this.keyOf(document);
    if (this.cancelledKeys.includes(key)) return;
    this.cancelledKeys.push(key);
    if (this.cancelledKeys.length > MAX_CANCELLED_STATES) this.cancelledKeys.shift();
  }

  /**
   * The committed state is one that must not be sent: nothing goes out, so the view must not keep showing a dialog's preview either (its
   * answer may still be on the way: it is dropped and the engine is told to stop it).
   */
  private standStill(): void {
    if (this.last?.purpose !== "preview") return;
    this.last = null;
    this.lane.reset();
    if (this.lastRequestId > 0) this.link.cancel(this.lastRequestId);
    this.shownInput = null;
    this.update({ pending: false, purpose: null, bodies: [], endedBodies: [], steps: [], outcome: null, timings: null });
  }

  /** Takes a cancelled change back with one undo or redo of ModelSync's own (it counts as no undo of the user's). */
  private takeBack(step: () => void): void {
    this.restoring = true;
    try {
      step();
    } finally {
      this.restoring = false;
    }
  }

  /**
   * A committed state was cancelled by the user or refused by the client. Returns true when it was handled here (nothing else to
   * show), false for every other failure.
   */
  private engineTrouble(error: Error, request: SyncRequest): boolean {
    const { document, context } = request;
    const current = this.store.getSnapshot();
    // The file flow knows the document by its snapshot in the store: a commit the engine does not read made another one of it.
    const subject = context === "open" && sameModelInput(document, current) ? current : document;
    const told: ModelSyncContext = context === "open" ? "open" : "model";
    if (isUserCancelled(error)) {
      // Not sent again by itself: only a state with other content goes out (the undo below, the file flow closing it, a new edit).
      this.rememberCancelled(document);
      if (context === "open") {
        // The view must not keep showing the bodies of the document before: the loaded one has none computed.
        this.shownInput = null;
        this.update({ pending: this.lane.busy, bodies: [], endedBodies: [], steps: [], outcome: null, timings: null, error });
      } else {
        this.update({ pending: this.lane.busy });
      }
      // A state ModelSync brought back itself ("restored") stays: undoing or redoing it again would only swing between two states.
      if (context === "model" && document === current) {
        // Take the change back: a redo when it was an undo of the user's, else an undo.
        if (this.store.lastChange === "undo") this.takeBack(() => void this.store.redo());
        else if (this.store.lastChange !== "load") this.takeBack(() => void this.store.undo());
      }
      this.tell({ kind: "userCancelled", context: told, document: subject, restarted: error.restarted });
      return true;
    }
    if (isRefused(error)) {
      // Keep `last`: the same state is not sent again on its own (an engine restart, a settings change), only a new one is.
      if (context === "open") {
        this.shownInput = null;
        this.update({ pending: this.lane.busy, bodies: [], endedBodies: [], steps: [], outcome: null, timings: null, error });
      } else {
        this.update({ pending: this.lane.busy, error });
      }
      if (this.refusalsTold.has(error.fingerprint)) return true;
      this.refusalsTold.add(error.fingerprint);
      this.tell({ kind: "refused", context: told, document: subject, error });
      return true;
    }
    return false;
  }

  /** The engine ended while it worked on this document: the step its crash note names (when it does) goes on the list. */
  private rememberCrash(info: ExitInfo, document: HalfCubeDocument, askedIds: readonly number[]): void {
    // Every request pending when the engine ends is rejected with the same error, but the crash note names the step of the request the engine was
    // working on: a search of the largest value (model.maxValue) that crashed while trying a step at another value must not lock that step in
    // the committed state, which builds at its own value. A culprit that is another request than this one is not this state's fault.
    if (info.culprit !== undefined && !askedIds.includes(info.culprit.id)) return;
    const id = info.crashedStep?.id;
    if (id !== undefined) this.crashed.add(document, id);
  }

  private tell(event: ModelEngineEvent): void {
    for (const l of [...this.engineListeners]) {
      try {
        l(event);
      } catch {
        // A listener's fault must not stop the model from being shown.
      }
    }
  }

  private tellTooLarge(error: Error, document: HalfCubeDocument): void {
    const size = tooLargeForMessage(error);
    if (!size || this.tooLargeTold === document) return;
    this.tooLargeTold = document;
    for (const l of [...this.tooLargeListeners]) {
      try {
        l({ ...size, error });
      } catch {
        // A listener's fault must not stop the model from being shown.
      }
    }
  }

  private tellUnreadable(error: Error, document: HalfCubeDocument): void {
    if (!isCommandError(error) || (error.code !== "bad_message" && error.code !== "bad_document") || this.unreadableTold === document) return;
    this.unreadableTold = document;
    for (const l of [...this.unreadableListeners]) {
      try {
        l({ error });
      } catch {
        // A listener's fault must not stop the model from being shown.
      }
    }
  }

  dispose(): void {
    for (const u of this.unsubscribe.splice(0)) u();
    this.lane.reset();
    this.stopSaveTimer();
    this.engineListeners.clear();
    this.tooLargeListeners.clear();
    this.unreadableListeners.clear();
  }

  private apply(r: LatestResult<Reply<"model.sync">>, document: HalfCubeDocument): void {
    if (r.kind === "superseded") return;
    if (r.kind === "failed") {
      this.last = null;
      this.update({ pending: this.lane.busy, error: r.error });
      return;
    }
    const m: ModelResult = r.value.message;
    if (m.revision < this.view.revision) return; // never show an older state
    // A committed state was computed again: a refusal told before is told again when the user comes back to that state (undo, redo, the same change
    // once more). Only the resends of one unchanged state stay quiet; without this the second refusal of a state came without any message.
    if (m.purpose === "commit") {
      this.refusalsTold.clear();
      this.tooLargeTold = null;
      this.unreadableTold = null;
    }
    let bodies: ModelView["bodies"];
    try {
      bodies = this.held.take(m, r.value.payload);
    } catch (e) {
      if (e instanceof MeshNotHeldError) {
        // The state is asked for once more, in full: with nothing named the engine leaves nothing out.
        this.held.clear();
        this.last = null;
        void this.sync();
        return;
      }
      this.update({ pending: this.lane.busy, error: e as Error });
      return;
    }
    const next: ModelView = {
      revision: m.revision,
      purpose: m.purpose,
      outcome: m.outcome,
      steps: m.steps,
      bodies,
      endedBodies: m.endedBodies ?? [],
      timings: m.timings,
      pending: this.lane.busy,
    };
    this.view = next;
    this.shownInput = document;
    this.emit();
    this.planSaving(m, document.documentId);
    // The engine had dropped a mesh: it is sent with the same state once more. A state that is shown no longer is not sent for it.
    if (this.meshes?.needsAgain(document, m.steps) && !this.lane.busy) void this.sync(true);
  }

  /** The first request of another document, or on a new engine: what an earlier run computed for it goes to the engine first. */
  private useSavedSteps(r: SyncRequest): void {
    const { documentId } = r.document;
    if (documentId === this.stepsOf) return;
    this.stepsOf = documentId;
    this.unsavedMs = 0;
    this.stopSaveTimer();
    this.link.loadSteps?.(documentId, r.accuracy);
  }

  /** Counts what an answer cost; once it is worth it, the steps are saved as soon as nothing is going on. */
  private planSaving(m: ModelResult, documentId: string): void {
    if (documentId !== this.stepsOf) return;
    this.unsavedMs += m.steps.reduce((sum, s) => (s.cached ? sum : sum + s.ms), 0) + m.timings.meshMs;
    this.stopSaveTimer();
    if (this.unsavedMs < SAVE_STEPS_AFTER_MS || !this.link.saveSteps) return;
    this.saveTimer = this.clock.setTimer(() => {
      this.saveTimer = null;
      // The engine holds the steps of its last request: only a committed state is worth keeping. The next answer plans it again.
      if (this.lane.busy || this.preview || this.view.purpose !== "commit" || documentId !== this.stepsOf || !this.link.isReady()) return;
      this.unsavedMs = 0;
      this.link.saveSteps?.(documentId, this.displayAccuracy);
    }, SAVE_STEPS_IDLE_MS);
  }

  private stopSaveTimer(): void {
    if (this.saveTimer !== null) this.clock.clearTimer(this.saveTimer);
    this.saveTimer = null;
  }

  private update(patch: Partial<ModelView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  private emit(): void {
    for (const l of [...this.listeners]) l();
  }
}

/** The model.sync command of a request; refusalFor builds the same one, so its fingerprint matches the one that was sent. */
function syncCommand(r: SyncRequest, revision: number, crashedSteps: readonly string[] = [], heldMeshes: readonly HeldMesh[] = []) {
  return {
    type: "model.sync",
    revision,
    document: r.document,
    purpose: r.purpose,
    // Left out at the default, so a request at the default level is byte-identical to one of an older client.
    ...(r.accuracy === defaultDisplayAccuracy ? {} : { displayAccuracy: r.accuracy }),
    ...(r.purpose === "preview" ? { previewFeatures: r.features } : {}),
    // Left out when empty: a state without crashed steps is byte-identical to one of an older client (and has the same fingerprint).
    ...(crashedSteps.length > 0 ? { crashedSteps: [...crashedSteps] } : {}),
    // Only "Alle berechnen" asks for it; left out otherwise, so every other request is byte-identical to one of an older client.
    ...(r.noCache === true ? { noCache: true } : {}),
    // Only saves sending meshes again: it is no part of the work, so it does not count for the fingerprint (hang-guard.ts).
    ...(heldMeshes.length > 0 ? { heldMeshes: [...heldMeshes], omitHeldBodies: true } : {}),
  } satisfies CommandInput;
}
