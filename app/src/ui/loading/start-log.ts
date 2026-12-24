// Follows the start of the window and says each step to the main process, which writes the times to its log (desktop/src/start-log.ts). So a start
// that takes long, or never ends, leaves behind what it was waiting for. No texts for the user here.
import type { StartStepName, StartStepState } from "../../engine/bridge.ts";
import type { EngineStatus, StatusListener } from "../../engine/status.ts";

export type ReportStart = (step: StartStepName, state: StartStepState) => void;

interface FollowedSession {
  getStatus(): EngineStatus;
  subscribe(listener: StatusListener): () => void;
}

/** Reports the steps of the first start until the engine is ready; a start that failed is followed again when the user tries again. */
export function followStart(session: FollowedSession, report: ReportStart): () => void {
  const told = new Map<StartStepName, string>();
  let attempt = 0;
  const look = (status: EngineStatus): void => {
    if (status.attempt !== attempt) {
      attempt = status.attempt;
      told.clear();
    }
    for (const step of status.steps) {
      if (step.state !== "running" && step.state !== "done" && step.state !== "failed") continue;
      if (told.get(step.id) === step.state) continue;
      told.set(step.id, step.state);
      report(step.id, step.state);
    }
    if (status.phase !== "ready") return;
    stop();
    report("handover", "running");
  };
  const stop = session.subscribe(look);
  look(session.getStatus());
  return stop;
}
