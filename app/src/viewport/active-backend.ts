// How the 3D view of this window draws: through WebGPU or the WebGL 2 fallback. Set when a view was created; only named in a bug report.
let active: "WebGPU" | "WebGL2" | undefined;

export const noteBackend = (backend: "WebGPU" | "WebGL2"): void => {
  active = backend;
};

export const activeBackend = (): "WebGPU" | "WebGL2" | undefined => active;
