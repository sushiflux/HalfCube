// The computed steps the desktop program keeps so that a document opens quickly the next time: what the settings page may ask. Loading and saving them
// is not here, the page only says when (EngineTransport.loadSteps and saveSteps).
import { branding } from "../branding.ts";

export const IPC_STEPS_STATE = `${branding.slug}:saved-steps-state`;
export const IPC_STEPS_CLEAR = `${branding.slug}:saved-steps-clear`;

export interface SavedStepsState {
  /** One file per document and display accuracy. */
  files: number;
  bytes: number;
}

export type SavedStepsCleared = { kind: "cleared"; files: number } | { kind: "error"; systemCode: string; systemText: string };

export interface SavedStepsBridge {
  state(): Promise<SavedStepsState>;
  clear(): Promise<SavedStepsCleared>;
}
