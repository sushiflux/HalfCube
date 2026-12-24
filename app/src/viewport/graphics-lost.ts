/** The graphics device (WebGPU) or context (WebGL 2) of a view that draws single pictures is gone; the message is the one of the system. */
export class GraphicsLostError extends Error {
  constructor(api: string, message: string, reason: string | null) {
    super(`${api}: ${message}${reason ? ` (${reason})` : ""}`);
    this.name = "GraphicsLostError";
  }
}
