// The worker of silhouette-jobs.ts: finds the silhouette candidates of one body per message (silhouette.ts) and hands the arrays back
// without copying them. Nothing else runs here.
import { silhouetteCandidates } from "./silhouette.ts";
import type { SilhouetteAnswer, SilhouetteRequest } from "./silhouette-jobs.ts";

const scope = self as unknown as { onmessage: ((event: MessageEvent<SilhouetteRequest>) => void) | null; postMessage(message: SilhouetteAnswer, transfer: Transferable[]): void };

scope.onmessage = (event) => {
  const data = event.data as Partial<SilhouetteRequest> | null;
  if (typeof data !== "object" || data === null || typeof data.id !== "number" || !data.mesh) return;
  const { id, mesh } = data;
  try {
    const candidates = silhouetteCandidates(mesh);
    const transfer = [candidates.positions, candidates.normalsA, candidates.normalsB, candidates.heights, candidates.radii, candidates.reaches, candidates.ends]
      .filter((a) => a.byteLength > 0)
      .map((a) => a.buffer);
    scope.postMessage({ id, candidates }, transfer);
  } catch {
    // A mesh the search cannot handle: this body gets no outline, the worker stays up for the next one.
    scope.postMessage({ id, failed: true }, []);
  }
};
