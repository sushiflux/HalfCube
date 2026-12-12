// The backend of the 3D view for a test or a diagnosis: HALFCUBE_RENDERER=webgl2 starts the program with the WebGL 2 fallback instead of
// WebGPU, also in an installed build (to compare both on a graphics card at hand, roadmap 1.4). It is no user setting: the main process
// only adds `renderer=webgl2` to the address the window loads, which the main window reads once when it opens (MainWindow.tsx) and the
// address keeps from then on (url-state.ts leaves parameters it does not own alone). Pure, tested in Node.

export type RendererChoice = "auto" | "webgl2";

/** The choice in HALFCUBE_RENDERER: "webgl2", or "auto" when unset, empty or "auto"; null for anything else (the caller logs it and ignores it). */
export function parseRendererChoice(raw: string | undefined): RendererChoice | null {
  if (raw === undefined || raw === "" || raw === "auto") return "auto";
  if (raw.toLowerCase() === "webgl2") return "webgl2";
  return null;
}

/** The address the window loads, with `renderer=webgl2` added for the forced fallback (an existing query and hash are kept). */
export function addressWithRenderer(address: string, choice: RendererChoice): string {
  if (choice === "auto") return address;
  const url = new URL(address);
  url.searchParams.set("renderer", choice);
  return url.toString();
}
