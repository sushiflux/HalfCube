// Turns what the user looks at into everything a film is calculated from: the scene, the motion and the texts. takeFilm keeps what is there at that moment and
// returns at once, so nothing the user does afterwards reaches the film; the rest takes its time.
import type { Placement } from "../assembly/placement.ts";
import { AnimationPlayer, type AnimationClock } from "../animation/index.ts";
import { animationById } from "../document/animations.ts";
import type { Animation, HalfCubeDocument } from "../document/types.ts";
import { inPortions } from "../materials/portions.ts";
import type { SurfacePictures } from "../materials/surface-pictures.ts";
import type { SurroundingsPictures } from "../surroundings/pictures.ts";
import type { AnalysisService } from "../model/analysis-service.ts";
import type { ModelView } from "../model/editors.ts";
import { renderCamera, shareOfPose } from "../render/camera.ts";
import type { RenderFailureReason } from "../render/failure.ts";
import { RenderProtocolError } from "../render/generated/protocol.ts";
import { worldLights } from "../lights/world-lights.ts";
import { fetchFineMeshes, instanceMatrix, picturesIn, ownLamps, sceneBounds, sceneWork, takeSnapshot, type SceneSnapshot } from "../render/scene.ts";
import type { CameraPose } from "../viewport/types.ts";
import type { FilmFacts } from "./bridge.ts";
import { MAX_FILM_MOTION_BYTES } from "./bridge.ts";
import type { FilmFailure, FilmFailureReason } from "./failure.ts";
import { FilmFileError, motionFile, motionFileBytes, sceneFile, type MovedLamp } from "./files.ts";
import { animationMotion, reachOf, turntableMotion, type FilmMotion } from "./motion.ts";
import { MAX_FILM_PICTURES, type FilmSettings } from "./settings.ts";
import type { FilmView } from "./types.ts";

export class FilmStartError extends Error {
  readonly failure: FilmFailure;
  constructor(failure: FilmFailure) {
    super(failure.kind === "film" ? `${failure.reason}: ${failure.detail}` : failure.kind);
    this.failure = failure;
  }
}
const own = (reason: FilmFailureReason, detail: string): FilmStartError => new FilmStartError({ kind: "film", reason, detail });
const ofPicture = (reason: RenderFailureReason, detail: string): FilmStartError => new FilmStartError({ kind: "render", failure: { reason, detail } });
const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What a film is made of, as it was when it was started. */
export interface TakenFilm {
  readonly settings: FilmSettings;
  readonly project: string;
  readonly snapshot: SceneSnapshot;
  /** The camera of a turntable, and of an animation while it has none of its own. */
  readonly view: FilmView;
  readonly animation: { readonly animation: Animation; readonly input: NonNullable<FilmView["motion"]> } | null;
}

/** Throws FilmStartError when there is nothing to film. */
export function takeFilm(settings: FilmSettings, view: FilmView, shownDoc: HalfCubeDocument, model: Pick<ModelView, "bodies">): TakenFilm {
  let animation: TakenFilm["animation"] = null;
  if (settings.kind === "animation") {
    const input = view.motion;
    const found = input && settings.animation !== null ? animationById(input.doc, settings.animation) : undefined;
    if (!input || !found || found.moves.length === 0) throw own("nothing_moves", "");
    animation = { animation: found, input };
  }
  const doc = animation?.input.doc ?? shownDoc;
  const { pose, viewFovY } = shareOfPose(view.pose, view.share ?? 1);
  // In an animation the bodies are where the model has them; a view of its own (exploded, isolated) belongs to another workspace.
  const snapshot = takeSnapshot(doc, model, pose, animation ? undefined : view.places, viewFovY);
  if (!snapshot) throw ofPicture("nothing_visible", "");
  // A video has no see-through background: it gets the one of its light.
  return { settings, project: view.project ?? "", snapshot: { ...snapshot, setup: { ...snapshot.setup, transparent: false } }, view, animation };
}

export interface PreparedFilm {
  readonly facts: Omit<FilmFacts, "project">;
  readonly texts: readonly string[];
  readonly scene: readonly Uint8Array[];
  readonly motionBytes: number;
  /** The motion in pieces of at most so many bytes; null: a place to pause at. */
  motion(piece: number): Generator<Uint8Array | null, void, void>;
  /** Afterwards there is no motion any more. */
  dispose(): void;
}

export interface PrepareDeps {
  readonly analysis: Pick<AnalysisService, "request">;
  readonly surfaces?: Pick<SurfacePictures, "all" | "factsOf" | "hold">;
  readonly surroundings?: Pick<SurroundingsPictures, "pixels" | "hold">;
  readonly signal: AbortSignal;
  /** 0 to 1. */
  readonly progress: (part: number) => void;
}

/** Nothing is played here: the pictures are asked for by their time. */
const noClock: AnimationClock = { now: () => 0, frame: () => 0, cancel: () => undefined };

/**
 * Rejects with FilmStartError when it cannot be done, and with the reason of the signal when that is given. Called in the same step as takeFilm: the pictures on the
 * surfaces are held before this returns, so they stay when another project is opened meanwhile.
 */
export async function prepareFilm(taken: TakenFilm, { analysis, surfaces, surroundings, signal, progress }: PrepareDeps): Promise<PreparedFilm> {
  const { settings, snapshot } = taken;
  // One whose file was never there is not waited for: its surface shows its plain values in the 3D view too.
  const held = surfaces ? [...picturesIn(snapshot)].filter((checksum) => surfaces.factsOf(checksum) !== null) : [];
  const releases = held.map((checksum) => surfaces!.hold(checksum));
  const lit = snapshot.setup.surroundings;
  if (lit && surroundings) releases.push(surroundings.hold(lit.checksum));
  let player: AnimationPlayer | null = null;
  try {
    let motion: FilmMotion;
    if (taken.animation) {
      const { animation, input } = taken.animation;
      player = new AnimationPlayer(noClock);
      const playing = player;
      player.update({ ...input, animation: animation.id, target: null });
      await loopsKnown(player, signal);
      const { end } = player.get();
      if (!(end > 0)) throw own("nothing_moves", "");
      const share = taken.view.share ?? 1;
      motion = animationMotion({ end, pictureAt: (time) => playing.pictureAt(time)! }, snapshot.places, snapshot.pose, (pose) => shareOfPose(pose, share).pose);
    } else motion = turntableMotion(snapshot.places, sceneBounds(snapshot).center, snapshot.pose, settings.seconds, settings.direction);
    if (motion.count > MAX_FILM_PICTURES) throw own("too_large", `${motion.count} pictures, allowed are ${MAX_FILM_PICTURES}.`);
    const lightsAt = (places: SceneSnapshot["places"], radius: number, whole?: Placement) => worldLights({ doc: snapshot.doc, bodies: snapshot.bodies, places, radius, whole });
    // As many in every picture: how long a strip is and where a lamp hangs are the same all the time.
    const lamps = lightsAt(snapshot.places, 1).length;
    const motionBytes = motionFileBytes(motion.count, snapshot.places.length, lamps);
    if (motionBytes > MAX_FILM_MOTION_BYTES) throw own("too_large", `The motion of ${snapshot.places.length} parts in ${motion.count} pictures takes ${motionBytes} bytes, allowed are ${MAX_FILM_MOTION_BYTES}.`);

    // A turn stays in the ball around the model, so the film has the very light and ground of a single picture.
    const turning = settings.kind === "turntable";
    const reach = turning ? { bounds: sceneBounds(snapshot), fading: new Set<string>(), texts: [] } : await inPortions(reachOf(motion, snapshot.places, (body) => snapshot.bodies.get(body)!.bbox), signal);
    const { bounds, fading, texts } = reach;
    if (!bounds) throw ofPicture("nothing_visible", "");
    progress(0.1);

    let meshes;
    try {
      meshes = await fetchFineMeshes(snapshot, analysis, new Map(), { signal, exact: true, progress: (part) => progress(0.1 + 0.4 * part) });
    } catch (error) {
      signal.throwIfAborted();
      throw ofPicture("mesh_failed", textOf(error));
    }
    const pictures = await surfaces?.all(held);
    signal.throwIfAborted();
    // Nobody would see it before the film is finished.
    const gone = held.find((checksum) => !pictures?.has(checksum) && surfaces?.factsOf(checksum) === null);
    if (gone !== undefined) throw own("surface_lost", `The picture ${gone.slice(0, 8)} of a surface is not there any more.`);
    const around = lit && (await surroundings?.pixels(lit.checksum));
    signal.throwIfAborted();
    if (lit && !around) throw ofPicture("light_lost", "");
    const scene = await inPortions(sceneWork(snapshot, meshes, 1, pictures, { bounds, fading }, around ?? undefined), signal);
    const file = sceneFile(scene.message, scene.payload);
    progress(0.6);

    const { origins, message } = scene;
    const poseCamera = (pose: CameraPose) => renderCamera(pose, snapshot.setup, bounds, snapshot.viewFovY);
    const still = poseCamera(snapshot.pose);
    const lampsOf = ({ places, there, whole }: ReturnType<FilmMotion["at"]>): MovedLamp[] => {
      const lights = lightsAt(snapshot.places.map(({ body, path }, i) => ({ body, path, at: places[i]! })), bounds.radius, whole);
      return ownLamps(lights, bounds.center).map(({ center, right, up }, i) => ({ there: there[lights[i]!.place]!, center, right, up }));
    };
    // It works out the pictures until all of them are handed over.
    const lasting = player;
    player = null;
    return {
      facts: { kind: settings.kind, name: taken.animation?.animation.name ?? "", quality: settings.quality, size: settings.size, count: motion.count },
      texts,
      scene: file,
      motionBytes,
      motion: (piece) =>
        motionFile(
          motion.count,
          message.instances.map((i) => i.mesh),
          (index) => {
            const moment = motion.at(index);
            return {
              camera: moment.pose === snapshot.pose ? still : poseCamera(moment.pose),
              instances: moment.places.map((at, i) => ({ there: moment.there[i]!, matrix: instanceMatrix(at, origins[i]!, bounds.center) })),
              ...(lamps > 0 ? { lamps: lampsOf(moment) } : {}),
              text: moment.text && { index: texts.indexOf(moment.text.text), opacity: moment.text.opacity },
            };
          },
          piece,
          lamps,
        ),
      dispose: () => lasting?.dispose(),
    };
  } catch (error) {
    // RangeError: a buffer the page cannot hold.
    if (error instanceof RenderProtocolError || error instanceof RangeError || error instanceof FilmFileError) throw own("too_large", error.message);
    throw error;
  } finally {
    player?.dispose();
    for (const release of releases) release();
  }
}

/** Resolves when the ways of all closed chains of the animation are known. */
function loopsKnown(player: AnimationPlayer, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const look = (): boolean => {
      const { computing, failed } = player.get();
      if (computing !== null) return false;
      if (failed) reject(own("motion_failed", "The engine gave no answer for the parts of a closed chain."));
      else resolve();
      return true;
    };
    if (look()) return;
    const off = player.subscribe(() => {
      if (look()) off();
    });
    signal.addEventListener("abort", () => (off(), reject(new DOMException("The film was not started.", "AbortError"))), { once: true });
  });
}
