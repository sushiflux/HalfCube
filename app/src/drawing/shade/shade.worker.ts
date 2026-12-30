// Calculates the filling of a view beside the page, so that the window stays free. It is ended when it is done, cancelled or takes too long.
import type { ShadePicture, ShadeRequest } from "../types.ts";
import { shadePicture, ShadeRefused } from "./raster.ts";

export type ShadeReply = { readonly ok: true; readonly picture: ShadePicture } | { readonly ok: false; readonly reason: ShadeRefused["reason"]; readonly error: string };

const scope = globalThis as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<ShadeRequest>) => void): void;
  postMessage(message: ShadeReply, transfer: Transferable[]): void;
};

scope.addEventListener("message", ({ data }) => {
  try {
    const picture = shadePicture(data);
    scope.postMessage({ ok: true, picture }, [picture.rgb.buffer as ArrayBuffer]);
  } catch (error) {
    scope.postMessage({ ok: false, reason: error instanceof ShadeRefused ? error.reason : "failed", error: error instanceof Error ? error.message : String(error) }, []);
  }
});
