// The codes of what can go wrong with a film, apart from their words (failure.ts), so that the main process can name them too.

export const FILM_CODES = {
  /** No space left where the films are kept, or not enough for the whole film before it starts. */
  disk_full: "HC-FILM-001",
  /** The folder of the film cannot be written or read. */
  disk_failed: "HC-FILM-002",
  /** The scene or the motion is larger than a film may be. */
  too_large: "HC-FILM-003",
  /** The finished pictures come from another version of the picture program. */
  other_program: "HC-FILM-004",
  /** What is needed to go on is broken on the disk. */
  damaged: "HC-FILM-005",
  /** Another window of the program has the film. */
  elsewhere: "HC-FILM-006",
  /** There is no such film any more. */
  gone: "HC-FILM-007",
  /** The same picture failed several times. */
  picture_failed: "HC-FILM-008",
  /** A finished picture cannot be read any more. */
  picture_lost: "HC-FILM-009",
  /** The engine did not say how the parts of a closed chain move. */
  motion_failed: "HC-FILM-010",
  /** Nothing moves in the animation, or none is chosen. */
  nothing_moves: "HC-FILM-011",
  internal: "HC-FILM-012",
  /** This page cannot make films (the browser demo). */
  not_here: "HC-FILM-013",
  /** The picture of a surface went away while the film was prepared. */
  surface_lost: "HC-FILM-014",
} as const;

export type FilmFailureReason = keyof typeof FILM_CODES;
export const FILM_FAILURE_REASONS = Object.keys(FILM_CODES) as FilmFailureReason[];
