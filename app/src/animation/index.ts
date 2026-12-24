// The animations of a document worked out and played. The window makes one AnimationPlayer, gives it what it shows (update) and tells it what the user does (play,
// pause, seek); everything else here is pure and can be used without it, for a preview, a trail or a video.
export { filmLength, filmOf, samePicture, type Film, type FilmPart, type FilmPicture } from "./film.ts";
export { LOOP_RATE } from "./loops.ts";
export { frameAt, motionOf, type Frame, type Motion, type MoveMark, type MoveMarks, type TextShown } from "./motion.ts";
export { pictureOf, type Picture } from "./picture.ts";
export { AnimationPlayer, type AnimationClock, type AnimationInput, type AnimationState, type AnimationTarget } from "./player.ts";
export { stageOf, type PartHold, type Stage, type StageInput } from "./stage.ts";
export { animationTargetOf, type AnimatedView } from "./target.ts";
