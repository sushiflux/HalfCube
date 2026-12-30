// Where everything is in each picture of a film. Pure: a turntable from what is shown, an animation from its player, both as one list of pictures.
//
// In a turntable all parts turn as one about the vertical through the middle of the model; camera, light and ground stand still. Picture i is turned by i / count of a
// whole turn, worked out from the beginning every time and never added up: the picture after the last would be the first again to the last digit.
import type { FilmPart, Picture } from "../animation/index.ts";
import { filmOf } from "../animation/index.ts";
import type { PlacedBody } from "../assembly/placed-bodies.ts";
import { composePlacements, IDENTITY_PLACEMENT, type Placement } from "../assembly/placement.ts";
import type { BoundingBox } from "../engine/generated/protocol.ts";
import { BoundsOf, type SceneBounds } from "../render/scene.ts";
import type { Portioned } from "../materials/portions.ts";
import { sub, type Vec3 } from "../viewport/math.ts";
import { sceneIdOf, type SceneId } from "../viewport/scene-id.ts";
import type { CameraPose } from "../viewport/types.ts";
import { LEAST_THERE } from "./files.ts";
import { FILM_FPS, turnPictures, type TurnDirection } from "./settings.ts";

/** One picture of a film. The lists follow the bodies the film is made of. */
export interface FilmMoment {
  readonly places: readonly Placement[];
  /** How much of each body is there, 0 to 1, without its own transparency. */
  readonly there: readonly number[];
  readonly pose: CameraPose;
  /** How everything together is turned, on a turntable. */
  readonly whole?: Placement;
  readonly text: { readonly text: string; readonly opacity: number } | null;
}

export interface FilmMotion {
  readonly count: number;
  at(index: number): FilmMoment;
}

/** The place of a body in a turn: turned by an angle (radians, counter-clockwise seen from above) about the vertical through a point. */
function turned(at: Placement, center: Vec3, angle: number): Placement {
  if (angle === 0) return at;
  const turn = { move: [0, 0, 0] as Vec3, turn: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)] as const };
  const about = composePlacements(turn, { move: sub(at.move, center), turn: at.turn });
  return { move: [about.move[0] + center[0], about.move[1] + center[1], about.move[2] + center[2]], turn: about.turn };
}

/** The angle at a part of the turn (0 to 1). Left is clockwise seen from above: what is in front goes to the left. */
const turnAngle = (part: number, direction: TurnDirection): number => (direction === "left" ? -1 : 1) * 2 * Math.PI * (part - Math.floor(part));

/**
 * The turn as the 3D view can show it before anything is calculated (Viewport.setLivePlacements): the places at a part of the turn, 0 to 1. `center`: the middle of
 * what is shown (sceneBounds).
 */
export function turnPreview(places: readonly PlacedBody[], center: Vec3, part: number, direction: TurnDirection): Map<SceneId, Placement> {
  const angle = turnAngle(part, direction);
  return new Map(places.map(({ body, path, at }) => [sceneIdOf(body, path), turned(at ?? IDENTITY_PLACEMENT, center, angle)]));
}

/** How everything together is turned at a part of the turn, for the lamps in the view (ViewGroup.setLivePlacements). */
export const turnAt = (center: Vec3, part: number, direction: TurnDirection): Placement => turned(IDENTITY_PLACEMENT, center, turnAngle(part, direction));

export function turntableMotion(places: readonly PlacedBody[], center: Vec3, pose: CameraPose, seconds: number, direction: TurnDirection): FilmMotion {
  const count = turnPictures(seconds);
  const there = places.map(() => 1);
  return {
    count,
    at: (index) => {
      const angle = turnAngle(index / count, direction);
      return { places: places.map(({ at }) => turned(at ?? IDENTITY_PLACEMENT, center, angle)), there, pose, whole: turned(IDENTITY_PLACEMENT, center, angle), text: null };
    },
  };
}

/** `poseOf`: the camera of a moment that has its own, as the picture shall show it. */
export function animationMotion(part: FilmPart, places: readonly PlacedBody[], pose: CameraPose, poseOf: (pose: CameraPose) => CameraPose): FilmMotion {
  const film = filmOf([part], FILM_FPS);
  const ids = places.map(({ body, path }) => sceneIdOf(body, path));
  return {
    count: film.count,
    at: (index) => {
      const picture: Picture = part.pictureAt(film.at(index).time);
      return {
        places: places.map(({ at }, i) => picture.places.get(ids[i]!) ?? at ?? IDENTITY_PLACEMENT),
        there: ids.map((id) => Math.min(1, Math.max(0, picture.fades.get(id) ?? 1))),
        pose: picture.camera ? poseOf(picture.camera) : pose,
        text: picture.text && picture.text.opacity > 0 && picture.text.text !== "" ? { text: picture.text.text, opacity: Math.min(1, picture.text.opacity) } : null,
      };
    },
  };
}

export interface FilmReach {
  /** Null: nothing is there in any picture. */
  readonly bounds: SceneBounds | null;
  readonly fading: ReadonlySet<string>;
  readonly texts: readonly string[];
}

/** What a film reaches in all its pictures together, which bodies come and go, and its texts. */
export function* reachOf(motion: FilmMotion, places: readonly PlacedBody[], boxOf: (body: string) => BoundingBox): Portioned<FilmReach> {
  const bounds = new BoundsOf();
  const fading = new Set<string>(), texts = new Set<string>();
  const boxes = places.map((p) => boxOf(p.body));
  let any = false;
  for (let index = 0; index < motion.count; index++) {
    const moment = motion.at(index);
    if (moment.text) texts.add(moment.text.text);
    moment.there.forEach((there, i) => {
      if (there < LEAST_THERE) return;
      any = true;
      if (there < 1) fading.add(places[i]!.body);
      bounds.add(boxes[i]!, moment.places[i]);
    });
    yield;
  }
  return { bounds: any ? bounds.get() : null, fading, texts: [...texts] };
}
