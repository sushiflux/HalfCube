// HalfCubeModel: the one object the UI uses for modelling. It owns the document store, keeps the engine's model in
// step (ModelSync) and opens the sketch and extrude editors.
//
// A sketch lies on an origin plane or on a planar body face. A face sketch is opened with the frame and the projected edges the
// engine worked out for it at the last rebuild (sketch-frames.ts): when the shown answer is not the one for the committed document,
// the model is asked once more before the sketch opens (ModelSync.waitPlaneSteps). That happens before the sketch holds the rebuilds
// back: while a sketch is open, nothing sends a model.sync.
import { AnalysisService } from "./analysis-service.ts";
import { DrawingService, type DrawingServiceOptions } from "../drawing/service.ts";
import { MaxValueService } from "./max-value.ts";
import type { DrawingDefaults } from "./drawing-edit.ts";
import { createCommands } from "../commands/index.ts";
import type { DisplayAccuracySource } from "./display-accuracy.ts";
import type { CommandRegistry } from "../commands/registry.ts";
import type { WatchdogClock } from "../engine/watchdog.ts";
import { bodyFacePlane, constructionPlaneRef, coordinateSystemPlaneRef, copiedSketchPlane, defaultSketchUp, facePlaneRefusal, planeNeedsFrame } from "../document/sketch-plane.ts";
import { DocumentStore } from "../document/store.ts";
import type { BodyFaceRef, OriginPlane, HalfCubeDocument, PlaneRef, Quantity, SketchFeature } from "../document/types.ts";
import { appendFeature, bodyOf, insertionIndex, newStepBase, nextNumber, sketchFeature, withSketchPlane } from "./doc-edit.ts";
import type {
  EditOutcome,
  ExtrudeEditor,
  ExtrudeExtent,
  ExtrudeOperation,
  HalfCubeModel,
  ModelView,
  SketchEditor,
  SketchPlaneChoice,
  SketchProfiles,
} from "./editors.ts";
import type { EngineLink } from "./engine-link.ts";
import type { ModelEditorHost } from "./preview-host.ts";
import { EXTRUDE_DEFAULT_LENGTH } from "../steps/extrude/defaults.ts";
import { editExtrudeEditor, startExtrudeEditor, startFaceExtrudeEditor, type ExtrudeStartContext } from "../steps/extrude/start.ts";
import { desktopRenderConnect } from "../render/connection.ts";
import { RenderSession } from "../render/session.ts";
import { PictureTimes } from "../render/times.ts";
import { DesktopFilmStore } from "../film/film-store.ts";
import type { FilmStore } from "../film/types.ts";
import { ProjectPictures } from "../render/pictures.ts";
import type { BodyView } from "./editors.ts";
import { LightEditor } from "../lights/light-editor.ts";
import { SurfaceEditor } from "../materials/surface-editor.ts";
import { NetSurfaces } from "../net-surfaces/net-surfaces.ts";
import { getDesktopBridge } from "../platform.ts";
import { SurfacePictures } from "../materials/surface-pictures.ts";
import { OwnLight } from "../surroundings/own-light.ts";
import { SurroundingsPictures } from "../surroundings/pictures.ts";
import { ModelMeshes, projectSizeLimit } from "./meshes.ts";
import { ModelSync } from "./model-sync.ts";
import { isNamedBy } from "./reference-names.ts";
import { openSheetSketch, type OpenSheetSketch, type SheetSketchPlace } from "./sheet-sketch.ts";
import { SketchEditorImpl, type ProjectionHost } from "./sketch-editor.ts";
import { SketchPlaneError, sketchNeedsEngineState, sketchPlaneState, solvePlaneOf, type SketchPlaneState, type SolvePlane } from "./sketch-frames.ts";
import { solveSketchProfiles } from "./sketch-profiles.ts";

const choiceOf = (plane: OriginPlane | SketchPlaneChoice): SketchPlaneChoice => (typeof plane === "string" ? { kind: "originPlane", plane } : plane);

/** Default names of new steps and bodies as the user sees them ("Skizze1"); translated by the caller. */
export interface FeatureNames {
  sketch(n: number): string;
  extrude(n: number): string;
  body(n: number): string;
}

export interface HalfCubeModelOptions {
  names: FeatureNames;
  clock?: WatchdogClock;
  /** Default 10 mm. */
  defaultDistance?: Quantity;
  /** The display accuracy (settings choice); default "normal". See ModelSyncOptions. */
  displayAccuracy?: DisplayAccuracySource;
  /** The language of the words on a drawing sheet and the measure of its font (drawing/service.ts). */
  drawings?: Pick<DrawingServiceOptions, "texts" | "measure">;
  /** What the settings of the user give a new drawing (model/drawing-edit.ts). */
  drawingDefaults?: () => Promise<DrawingDefaults>;
}

export class HalfCubeModelImpl implements HalfCubeModel {
  readonly document: DocumentStore;
  readonly sync: ModelSync;
  /** The mesh files of the document. */
  readonly meshes: ModelMeshes;
  /** The pictures on the surfaces of the document. */
  readonly surfacePictures: SurfacePictures;
  /** The pictures of the user that give the light of a rendered picture. */
  readonly surroundings: SurroundingsPictures;
  /** The one the document has, for a panel. */
  readonly ownLight: OwnLight;
  /** The live preview of a surface and the step at its end, for a panel. */
  readonly surfaceEditor: SurfaceEditor;
  /** The live preview of a lamp, a light or a light group and the step at its end, for a panel. */
  readonly lightEditor: LightEditor;
  /** Surfaces from the net: searching, what was found, and putting one on a part. */
  readonly netSurfaces: NetSurfaces;
  /** The rendered pictures of the project. */
  readonly pictures = new ProjectPictures();
  /** Makes rendered pictures of the document. */
  readonly render: RenderSession;
  /** The open technical drawing. */
  readonly drawings: DrawingService;
  readonly drawingDefaults: (() => Promise<DrawingDefaults>) | undefined;
  /** Makes films out of rendered pictures, and has those that are on the PC. */
  readonly films: FilmStore;
  /** Asks the engine for the meshes and comb samples of the analysis displays. */
  readonly analysis: AnalysisService;
  /** Asks the engine for the largest value of a step's number while its dialog is open (model.maxValue). */
  readonly maxValues: MaxValueService;
  private readonly link: EngineLink;
  private readonly opts: HalfCubeModelOptions;
  private commandRegistry: CommandRegistry | null = null;
  /** The sketch an editor of this model has open (null: none); its plane is not changed under it. */
  private openSketchId: string | null = null;

  constructor(link: EngineLink, document: HalfCubeDocument | DocumentStore, options: HalfCubeModelOptions) {
    this.link = link;
    this.opts = options;
    this.analysis = new AnalysisService(link);
    this.document = document instanceof DocumentStore ? document : new DocumentStore(document);
    // Before ModelSync: after a restart of the engine it must forget what the old one had before the state is sent again.
    this.meshes = new ModelMeshes(link, this.document, { log: (line) => console.warn(line) });
    this.surfacePictures = new SurfacePictures(this.meshes, { log: (line) => console.warn(line) });
    this.surroundings = new SurroundingsPictures(this.meshes, { log: (line) => console.warn(line) });
    this.ownLight = new OwnLight({ store: this.document, pictures: this.surroundings, bridge: getDesktopBridge()?.light });
    this.surfaceEditor = new SurfaceEditor(this.document, this.surfacePictures, (id, params) => this.commands.run(id, params));
    let known: { from: readonly BodyView[]; byId: ReadonlyMap<string, BodyView> } | null = null;
    const shownBodies = (): ReadonlyMap<string, BodyView> => {
      const { bodies } = this.sync.getView();
      if (known?.from !== bodies) known = { from: bodies, byId: new Map(bodies.map((b) => [b.id, b])) };
      return known.byId;
    };
    this.lightEditor = new LightEditor(this.document, shownBodies, (id, params) => this.commands.run(id, params));
    this.netSurfaces = new NetSurfaces({ bridge: getDesktopBridge()?.netSurfaces, store: this.document, pictures: this.surfacePictures, run: (id, params) => this.commands.run(id, params) });
    this.sync = new ModelSync(link, this.document, {
      meshes: this.meshes,
      ...(options.clock ? { clock: options.clock } : {}),
      ...(options.displayAccuracy ? { displayAccuracy: options.displayAccuracy } : {}),
    });
    // After the model's own subscriptions: a change has started its rebuild before the drawing looks at it.
    this.drawingDefaults = options.drawingDefaults;
    this.drawings = new DrawingService({ link, document: this.document, model: this.sync, analysis: this.analysis, ...options.drawings });
    const times = new PictureTimes();
    this.render = new RenderSession({
      times,
      occupied: () => films.occupied,
      store: this.document,
      view: () => this.sync.getView(),
      analysis: this.analysis,
      pictures: this.pictures,
      fileLimit: (bytes) => projectSizeLimit(this.meshes.bytesIn(this.document.getSnapshot()), [...this.pictures.list().map((p) => p.bytes.byteLength), bytes]),
      surfaces: this.surfacePictures,
      surroundings: this.surroundings,
      connect: desktopRenderConnect(),
      log: (line) => console.warn(line),
    });
    const films = new DesktopFilmStore({
      bridge: getDesktopBridge()?.films,
      document: this.document,
      view: () => this.sync.getView(),
      analysis: this.analysis,
      surfaces: this.surfacePictures,
      surroundings: this.surroundings,
      render: this.render,
      times,
      log: (line) => console.warn(line),
    });
    this.films = films;
    this.maxValues = new MaxValueService(link, { document: () => this.sync.shownDocument(), accuracy: () => this.sync.displayAccuracy }, options.clock);
  }

  /**
   * The command interface on this model, made on first use. The dev channel's test hook reaches it as
   * window.__halfcube.model.commands.
   */
  get commands(): CommandRegistry {
    this.commandRegistry ??= createCommands(this);
    return this.commandRegistry;
  }

  private host: ModelEditorHost | null = null;

  /** The store and the preview of this model for the editors of the step kinds (model/preview-host.ts). */
  editorHost(): ModelEditorHost {
    this.host ??= { store: this.document, sync: this.sync };
    return this.host;
  }

  getModelView = (): ModelView => this.sync.getView();

  subscribeModel = (listener: () => void): (() => void) => this.sync.subscribe(listener);

  /**
   * Creates a sketch (one undo step) and opens it: on an origin plane, or on a planar face of a body of the shown model. A face that
   * the shown model does not have, or that is not planar, is refused before anything is created (SketchPlaneError with
   * face_not_found or face_not_planar); the user chooses another one. The new sketch stores the up direction of the rule for a new
   * sketch (document/sketch-plane.ts, defaultSketchUp).
   */
  async startSketch(plane: OriginPlane | SketchPlaneChoice): Promise<SketchEditor> {
    const choice = choiceOf(plane);
    const store = this.document;
    // Checked first: nothing is created for a face that cannot carry a sketch.
    const ref = this.planeRefOf(null, choice);
    // An empty sketch on an origin plane changes nothing the engine builds: it is created under the hold, so no rebuild is sent for
    // it. A face sketch is created first and held only once the rebuild that gives its frame has answered (openEditor).
    const release = !planeNeedsFrame(ref) ? this.sync.hold() : undefined;
    const feature: SketchFeature = {
      id: store.newId("f"),
      type: "sketch",
      name: this.opts.names.sketch(nextNumber(store.getSnapshot(), "sketch")),
      ...newStepBase(store),
      visible: true,
      plane: ref,
      sketch: { points: [], lines: [], circles: [], constraints: [], steps: [] },
    };
    store.commit((doc) => appendFeature(doc, feature));
    // Like on an origin plane, the step stays when it cannot be opened (the engine failed, or refused the face after all): it can be
    // opened again, or its plane chosen again.
    return this.openEditor(feature.id, release);
  }

  async editSketch(featureId: string): Promise<SketchEditor> {
    if (!sketchFeature(this.document.getSnapshot(), featureId)) throw new Error(`The document has no sketch "${featureId}".`);
    return this.openEditor(featureId);
  }

  async openSheetSketch(at: SheetSketchPlace): Promise<OpenSheetSketch | null> {
    const doc = this.document.getSnapshot(), drawing = doc.drawings?.find((d) => d.id === at.drawing), sheet = drawing?.sheets.find((s) => s.id === at.sheet);
    // A sheet gives its sketches no names; the notice of a long solve counts them like those of the timeline.
    const sketches = sheet?.sketches ?? [], place = sketches.findIndex((x) => x.id === at.id), stored = sketches[place];
    const name = this.opts.names.sketch((place < 0 ? sketches.length : place) + 1), view = stored ? stored.view : at.view;
    if (view === undefined || !drawing || !sheet) return openSheetSketch(this.document, this.link, at, { name });
    const ground = await this.drawings.measureSketchGround(drawing, sheet, view, stored);
    // What was measured belongs to the document it was measured in.
    return this.document.getSnapshot() === doc ? openSheetSketch(this.document, this.link, at, { name, ...ground }) : null;
  }

  setSketchPlane(featureId: string, plane: OriginPlane | SketchPlaneChoice): EditOutcome {
    const doc = this.document.getSnapshot();
    const feature = sketchFeature(doc, featureId);
    if (!feature) return { ok: false, reason: "invalid", message: `The document has no sketch "${featureId}".` };
    if (this.openSketchId === featureId) return { ok: false, reason: "invalid", message: `The sketch "${featureId}" is open; finish it before choosing its plane again.` };
    const choice = choiceOf(plane);
    // A face that cannot carry the sketch throws its SketchPlaneError, like startSketch: the user chooses another one.
    const next = this.planeRefOf(featureId, choice);
    this.document.commit((d) => withSketchPlane(d, featureId, next));
    return { ok: true };
  }

  sketchPlane(featureId: string): SketchPlaneState | null {
    const feature = sketchFeature(this.document.getSnapshot(), featureId);
    if (!feature) return null;
    if (!sketchNeedsEngineState(feature)) return sketchPlaneState(feature, null);
    // Known when the shown answer was built on the same steps before the sketch and the same plane (an answer for another state
    // may name another face).
    const steps = this.sync.planeSteps(featureId);
    return steps ? sketchPlaneState(feature, steps) : { state: "pending" };
  }

  /** A new extrusion of a sketch region (steps/extrude/start.ts holds the rules). */
  startExtrude(init: { sketch: string; region?: string; extent?: ExtrudeExtent; distance?: Quantity; operation?: ExtrudeOperation; target?: string }): ExtrudeEditor {
    return startExtrudeEditor(this.extrudeContext(), init);
  }

  startFaceExtrude(init: { face: BodyFaceRef; operation?: ExtrudeOperation; target?: string; extent?: ExtrudeExtent; distance?: Quantity }): ExtrudeEditor {
    return startFaceExtrudeEditor(this.extrudeContext(), init);
  }

  editExtrude(featureId: string): ExtrudeEditor {
    return editExtrudeEditor(this.extrudeContext(), featureId);
  }

  /**
   * The regions of a finished sketch. A sketch on a body face is solved on the frame and projected edges of the shown model; it
   * rejects with a SketchPlaneError while they are not known (not rebuilt yet, or the face is lost).
   */
  async sketchProfiles(sketch: SketchFeature): Promise<SketchProfiles> {
    if (!sketchNeedsEngineState(sketch)) return solveSketchProfiles(this.link, sketch);
    return solveSketchProfiles(this.link, sketch, await this.resolvePlane(sketch));
  }

  undo(): boolean {
    return this.document.undo();
  }

  redo(): boolean {
    return this.document.redo();
  }

  dispose(): void {
    this.commandRegistry?.dispose();
    this.films.dispose();
    this.drawings.dispose();
    this.maxValues.dispose();
    this.sync.dispose();
    this.netSurfaces.dispose();
    this.surfacePictures.dispose();
    this.ownLight.dispose();
    this.surroundings.dispose();
    this.meshes.dispose();
  }

  /**
   * Opens the editor of a sketch the document has, under a hold of the model (released when the editor finishes or when opening
   * fails): the one the caller took, or one taken here. A face sketch is opened on its frame and projected edges from an answer for the
   * committed document, asked for before the hold is taken (while held nothing is sent); when the face is lost it rejects with a
   * SketchPlaneError naming the step's problem.
   */
  private async openEditor(featureId: string, held?: () => void): Promise<SketchEditor> {
    let plane: SolvePlane = {};
    try {
      const feature = sketchFeature(this.document.getSnapshot(), featureId)!;
      // A face or construction plane (its frame) and a sketch with projections (what they give) need the engine's last rebuild.
      if (sketchNeedsEngineState(feature)) plane = await this.resolvePlane(feature);
    } catch (e) {
      held?.();
      throw e;
    }
    const release = held ?? this.sync.hold();
    this.openSketchId = featureId;
    const done = () => {
      if (this.openSketchId === featureId) this.openSketchId = null;
      release();
    };
    try {
      return await SketchEditorImpl.open(this.deps(), featureId, done, plane);
    } catch (e) {
      done();
      throw e;
    }
  }

  /**
   * The frame and projected edges of a face sketch: from the shown answer when it was built on the same steps before the sketch, else
   * from the rebuild on its way (just after a sketch is finished, the one its release started) or a new one. Rejects with a
   * SketchPlaneError when the face is lost, or when the document kept changing so no answer could be had.
   */
  private async resolvePlane(feature: SketchFeature): Promise<SolvePlane> {
    const steps = await this.sync.waitPlaneSteps(feature.id);
    const state = steps ? sketchPlaneState(feature, steps) : ({ state: "pending" } as const);
    if (state.state === "failed") throw new SketchPlaneError(feature.id, state.problem);
    if (state.state === "pending") throw new SketchPlaneError(feature.id, null);
    return solvePlaneOf(feature, state);
  }

  /**
   * The plane reference a choice stands for, for the sketch featureId (null: a new one at the end). The plane of another sketch is copied:
   * an origin plane as it is, a body face checked like a chosen face (it must be usable and planar in the shown model) but with the
   * up direction that sketch stores, so both sketches have the same axes.
   */
  private planeRefOf(featureId: string | null, choice: SketchPlaneChoice): PlaneRef {
    if (choice.kind === "originPlane") return { kind: "originPlane", plane: choice.plane };
    if (choice.kind === "bodyFace") return this.facePlaneRef(featureId, choice.face);
    if (choice.kind === "construction") return this.constructionPlaneRefOf(featureId, choice.step);
    if (choice.kind === "coordinateSystem") return this.coordinateSystemPlaneRefOf(featureId, choice.step, choice.part);
    const source = sketchFeature(this.document.getSnapshot(), choice.sketch);
    if (!source) throw new Error(`The document has no sketch "${choice.sketch}".`);
    return copiedSketchPlane(source.plane, (face) => this.facePlaneRef(featureId, face));
  }

  /**
   * The plane of a sketch on a body face, for the sketch featureId (null: a new sketch at the end). The face must be a planar face
   * of the body in the shown model (that is what the user picked) and be made before the sketch step; the up direction follows the
   * rule for a new sketch. Throws a SketchPlaneError otherwise.
   */
  private facePlaneRef(featureId: string | null, face: BodyFaceRef): PlaneRef {
    const doc = this.document.getSnapshot();
    if (!bodyOf(doc, face.body)) throw new Error(`The document has no body "${face.body}".`);
    const refs = [face.body, face.face];
    const refusal = facePlaneRefusal(doc, featureId, face, this.document.activeComponent);
    if (refusal) {
      const what = refusal === "bodyNotBefore" ? `the body "${face.body}" is not made by a step before the sketch` : `the face "${face.face}" is made at or after the sketch step`;
      throw new SketchPlaneError(featureId ?? "", null, `The face cannot carry the sketch: ${what}.`);
    }
    // The stored name is the face's own name or its shorter reference name (a face that is the only piece of a bigger one).
    const shown = this.sync.getView().bodies.find((b) => b.id === face.body && !b.preview)?.faces.find((f) => isNamedBy(f, face.face));
    if (!shown) {
      throw new SketchPlaneError(featureId ?? "", { code: "face_not_found", message: `The body "${face.body}" has no face "${face.face}" in the shown model.`, refs });
    }
    if (!shown.plane) {
      throw new SketchPlaneError(featureId ?? "", { code: "face_not_planar", message: `The face "${face.face}" of the body "${face.body}" is not planar.`, refs });
    }
    return bodyFacePlane(face, shown.plane.normal);
  }

  /**
   * The plane of a sketch on a construction plane, for the sketch featureId (null: a new sketch at the end). The step must be a constructionPlane
   * step before the sketch that worked in the shown model (its datum gives the normal); the up direction follows the rule for a new sketch.
   * Throws a SketchPlaneError otherwise: with the step's own problem when it failed, without one while it is not built yet or comes too late.
   */
  private constructionPlaneRefOf(featureId: string | null, step: string): PlaneRef {
    const doc = this.document.getSnapshot();
    const index = doc.timeline.findIndex((f) => f.id === step);
    if (doc.timeline[index]?.type !== "constructionPlane") throw new Error(`The document has no construction plane "${step}".`);
    const at = featureId === null ? insertionIndex(doc) : doc.timeline.findIndex((f) => f.id === featureId);
    if (at >= 0 && index >= at) throw new SketchPlaneError(featureId ?? "", null, `The construction plane "${step}" comes at or after the sketch step, so it cannot carry the sketch.`);
    const state = this.sync.getView().steps.find((s) => s.featureId === step);
    const datum = state?.datum;
    if (datum?.kind !== "plane" || !datum.direction) {
      throw new SketchPlaneError(featureId ?? "", state?.problem ?? null, `The construction plane "${step}" has no plane in the shown model${state?.problem ? ` (${state.problem.code})` : ""}.`);
    }
    return constructionPlaneRef(step, defaultSketchUp(datum.direction));
  }

  /** The plane of a sketch on a plane of a coordinate system, by the same rules: the step comes before the sketch and worked in the shown model. */
  private coordinateSystemPlaneRefOf(featureId: string | null, step: string, part: OriginPlane): PlaneRef {
    const doc = this.document.getSnapshot();
    const index = doc.timeline.findIndex((f) => f.id === step);
    if (doc.timeline[index]?.type !== "coordinateSystem") throw new Error(`The document has no coordinate system "${step}".`);
    const at = featureId === null ? insertionIndex(doc) : doc.timeline.findIndex((f) => f.id === featureId);
    if (at >= 0 && index >= at) throw new SketchPlaneError(featureId ?? "", null, `The coordinate system "${step}" comes at or after the sketch step, so it cannot carry the sketch.`);
    const state = this.sync.getView().steps.find((s) => s.featureId === step);
    if (!state?.frame) {
      throw new SketchPlaneError(featureId ?? "", state?.problem ?? null, `The coordinate system "${step}" is not built in the shown model${state?.problem ? ` (${state.problem.code})` : ""}.`);
    }
    return coordinateSystemPlaneRef(step, part);
  }

  private extrudeContext(): ExtrudeStartContext {
    return { store: this.document, names: this.opts.names, defaultDistance: this.opts.defaultDistance ?? { ...EXTRUDE_DEFAULT_LENGTH }, deps: this.deps() };
  }

  /**
   * What the projections of the open sketch give: nothing is rebuilt while a sketch is open, so the document as build makes it is sent once
   * as the model's preview (the view shows that answer) and the preview is ended at once (while the sketch holds the rebuilds, ending it
   * sends nothing). A superseded answer is asked for again, a few times at most.
   */
  private readonly projectionHost: ProjectionHost = {
    stepFor: async (featureId, build) => {
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const result = await this.sync.setPreview({ build, features: [] });
          if (result.kind === "failed") throw result.error;
          if (result.kind === "done") return result.value.message.steps.find((s) => s.featureId === featureId) ?? null;
        }
        return null;
      } finally {
        void this.sync.clearPreview();
      }
    },
  };

  private deps() {
    return {
      link: this.link,
      store: this.document,
      sync: this.sync,
      projections: this.projectionHost,
      ...(this.opts.clock ? { clock: this.opts.clock } : {}),
    };
  }
}

export function createHalfCubeModel(link: EngineLink, document: HalfCubeDocument | DocumentStore, options: HalfCubeModelOptions): HalfCubeModelImpl {
  return new HalfCubeModelImpl(link, document, options);
}
