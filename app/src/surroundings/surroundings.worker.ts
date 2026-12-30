// Reads pictures of surroundings beside the page: what a damaged file does here ends with this worker.
import { openSurroundings, prepareSurroundings, type PrepareResult, type SurroundingsPixels } from "./prepare.ts";

export type SurroundingsRequest = { kind: "prepare" | "open"; file: Uint8Array };
/** beat: it goes on, and says until when (ms) it will be heard again; null: nothing left that could get stuck. */
export type SurroundingsAnswer = { beat: number | null } | { ok: true; result: PrepareResult | SurroundingsPixels } | { ok: false; error: string };

const scope = globalThis as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<SurroundingsRequest>) => void): void;
  postMessage(message: SurroundingsAnswer, transfer: Transferable[]): void;
};

const buffersOf = (p: SurroundingsPixels): Transferable[] => [p.rgbe.buffer, p.view.data.buffer, p.thumbnail.buffer];

scope.addEventListener("message", (event) => {
  const { kind, file } = event.data;
  const work = async (): Promise<void> => {
    try {
      if (kind === "open") {
        const result = await openSurroundings(file);
        scope.postMessage({ ok: true, result }, buffersOf(result));
      } else {
        const result = await prepareSurroundings(file, (beat) => scope.postMessage({ beat }, []));
        scope.postMessage({ ok: true, result }, result.ok ? [...buffersOf(result.picture), result.picture.file.buffer] : []);
      }
    } catch (error) {
      scope.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) }, []);
    }
  };
  void work();
});
