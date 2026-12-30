// What can be wrong with a file that is chosen as the light of a picture. The words are in problem-text.ts.
export const LIGHT_PICTURE_CODES = {
  notAPicture: "HC-LIGHT-001",
  unsupported: "HC-LIGHT-002",
  limit: "HC-LIGHT-003",
  shape: "HC-LIGHT-004",
  damaged: "HC-LIGHT-005",
  failed: "HC-LIGHT-006",
} as const;

/**
 * Kinds of these files that are not read. deep: several values per pixel in depth; parts: several pictures in one; channels: no red, green and blue at the top of the
 * file, or numbers of a kind that is no light; compression: packed in a way that is not read; colors: not red, green and blue; layout: rows and columns swapped, or
 * tiles too large; cube: six sides of a cube.
 */
export type UnsupportedLight = "deep" | "parts" | "channels" | "compression" | "colors" | "layout" | "cube";

export type LightPictureProblem =
  | { code: (typeof LIGHT_PICTURE_CODES)["notAPicture"] }
  | { code: (typeof LIGHT_PICTURE_CODES)["unsupported"]; what: UnsupportedLight }
  /** bytes: of the file; pixels: its width; small: its width, which is too little; project: the project would be too large with it. */
  | { code: (typeof LIGHT_PICTURE_CODES)["limit"]; what: "bytes" | "pixels" | "small" | "project"; actual: number; allowed: number }
  | { code: (typeof LIGHT_PICTURE_CODES)["shape"]; width: number; height: number }
  | { code: (typeof LIGHT_PICTURE_CODES)["damaged"]; detail: string }
  /** Reading it took too long or broke off. */
  | { code: (typeof LIGHT_PICTURE_CODES)["failed"]; detail: string };

export class LightPictureError extends Error {
  readonly problem: LightPictureProblem;
  constructor(problem: LightPictureProblem) {
    super("detail" in problem ? problem.detail : `${problem.code} ${JSON.stringify(problem)}`);
    this.name = "LightPictureError";
    this.problem = problem;
  }
}

export const damaged = (detail: string): LightPictureError => new LightPictureError({ code: LIGHT_PICTURE_CODES.damaged, detail });
export const unsupported = (what: UnsupportedLight): LightPictureError => new LightPictureError({ code: LIGHT_PICTURE_CODES.unsupported, what });
