// The display-accuracy levels of the model: how finely the engine cuts curved faces and edges into triangles and line
// segments. The levels are the protocol's (model.sync displayAccuracy); the engine maps them to chord deviation and angle,
// so no number of that kind lives in the app. Display only: the geometry, its checks and its volume are the same at
// every level.
import type { ModelSyncCommand } from "../engine/generated/protocol.ts";

/** "normal" (default), "fine" or "veryFine". Finer levels cost more triangles, payload and mesh time. */
export type DisplayAccuracy = NonNullable<ModelSyncCommand["displayAccuracy"]>;

/** Every level, coarsest first (the order a settings choice shows them in). */
export const displayAccuracies = ["normal", "fine", "veryFine"] as const satisfies readonly DisplayAccuracy[];

// Compile-time check that the list is complete: a level the protocol gains makes this line fail to compile.
type Missing = Exclude<DisplayAccuracy, (typeof displayAccuracies)[number]>;
export const displayAccuraciesComplete: [Missing] extends [never] ? true : never = true;

export const defaultDisplayAccuracy: DisplayAccuracy = "normal";

/** Where the model reads the current level and learns about changes (the settings store in the app, a stub in tests). */
export interface DisplayAccuracySource {
  get(): DisplayAccuracy;
  /** Calls the listener after every change of the level; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
}
