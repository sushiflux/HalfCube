// The codes of what can go wrong with a picture, apart from their words (failure.ts), so that the main process can name them too.

/** missing: there is no picture program, or it did not start. not_here: this page has none (the browser demo). */
export const RENDER_CODES = {
  missing: "HC-RENDER-001",
  crashed: "HC-RENDER-002",
  memory: "HC-RENDER-003",
  hang: "HC-RENDER-004",
  scene_too_large: "HC-RENDER-005",
  picture_too_large: "HC-RENDER-006",
  nothing_visible: "HC-RENDER-007",
  mesh_failed: "HC-RENDER-008",
  device_failed: "HC-RENDER-009",
  internal: "HC-RENDER-010",
  project_full: "HC-RENDER-011",
  not_here: "HC-RENDER-012",
  /** The picture of the user that gives the light is not there or cannot be read. */
  light_lost: "HC-RENDER-013",
} as const;

export type RenderFailureReason = keyof typeof RENDER_CODES;
