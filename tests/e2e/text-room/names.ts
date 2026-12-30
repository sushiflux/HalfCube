// The names the check of the drawing workspace and its runner (scripts/i18n/text-room-drawing.ts) share.

/** One scene is one start of the page with its document; it looks at many states one after the other. */
export const SCENES = ["assembly", "tabs", "output", "print", "views", "special", "tolerance", "setup", "byhand", "symbols", "section", "detail", "changed", "title", "angle", "fourth"] as const;
export type SceneName = (typeof SCENES)[number];

/** Where the runner reads what the scenes saw, below the project folder. */
export const OUTPUT = ["_build", "text-room-drawing"] as const;

export const rawName = (lang: string, width: number, scene: string): string => `${lang}-${width}-${scene}.json`;
