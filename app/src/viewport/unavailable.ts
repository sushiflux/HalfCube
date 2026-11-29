// What the user is told when the 3D view cannot start. Pure, so it can be tested without a window: the facts come in as a probe
// (is WebGPU offered, does a WebGL 2 context exist) and the translate function; the raw error text of the graphics library
// (for example "TypeError: can't access property "getSupportedExtensions", this.gl is null") is never the message, it only
// stays as the technical detail for the report.
import type { Translate } from "../i18n/core.ts";
import type { ErrorBlock } from "../ui/errorText.ts";

/** What the Chromium renderer offers for drawing, measured at the moment the start failed. */
export interface GraphicsProbe {
  webgpu: boolean;
  webgl2: boolean;
}

export interface ViewportFailureText {
  /** What failed, specific. */
  headline: string;
  /**
   * HC-VIEW-001: no graphics interface at all. HC-VIEW-002: one is there but the start failed. HC-VIEW-003: the view ran, lost its
   * graphics device and could not be brought back.
   */
  code: "HC-VIEW-001" | "HC-VIEW-002" | "HC-VIEW-003" | "HC-VIEW-004";
  blocks: ErrorBlock[];
}

const LOAD_FAILURE_PATTERNS = [
  /failed to fetch dynamically imported module/i, // Chromium
  /error loading dynamically imported module/i, // Firefox
  /importing a module script failed/i, // Safari
  /unable to preload css/i, // Vite's preload helper
  /loading (css )?chunk \S+ failed/i, // bundler chunk loaders
];

/**
 * True when the error comes from loading a program module (the dynamic import itself failed, for example the file was not
 * served), as opposed to the graphics start failing after the module ran.
 */
export function isModuleLoadError(error: unknown): boolean {
  if (typeof error === "object" && error !== null && (error as { name?: unknown }).name === "ChunkLoadError") return true;
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return LOAD_FAILURE_PATTERNS.some((pattern) => pattern.test(message));
}

/** The module address named in a load error ("...imported module: http://host/src/x.ts"), or null. */
export function moduleUrlOf(error: Error): string | null {
  const match = /(?:module|stylesheet|chunk)[:\s]+((?:https?|file):\/\/\S+)/i.exec(error.message);
  return match?.[1] ?? null;
}

/** HC-VIEW-004: a program part of the 3D view could not be loaded (not a graphics problem). */
export function describeViewportLoadFailure(error: Error, t: Translate): ViewportFailureText {
  const part = moduleUrlOf(error);
  return {
    headline: t("viewport.loadTitle"),
    code: "HC-VIEW-004",
    blocks: [
      { kind: "text", text: t("viewport.loadText") },
      ...(part ? [{ kind: "text" as const, text: t("viewport.loadPart", { part }) }] : []),
      { kind: "text", text: t("viewport.loadFix") },
      { kind: "text", text: t("viewport.loadTechnical") },
      { kind: "code", text: `${error.name}: ${error.message}` },
    ],
  };
}

/** What the view knows about a lost device it could not restore (the GraphicsEvent of state "failed"). */
export interface GraphicsLoss {
  api: string;
  message: string;
  reason: string | null;
  error: Error;
}

/** HC-VIEW-003: the graphics device was lost while the view ran, and recreating the renderer did not work. */
export function describeGraphicsLoss(loss: GraphicsLoss, probe: GraphicsProbe, t: Translate): ViewportFailureText {
  const state = (ok: boolean) => (ok ? t("viewport.available") : t("viewport.notAvailable"));
  return {
    headline: t("viewport.lostTitle"),
    code: "HC-VIEW-003",
    blocks: [
      { kind: "text", text: t("viewport.lostText") },
      { kind: "text", text: t("viewport.probeLine", { webgpu: state(probe.webgpu), webgl2: state(probe.webgl2) }) },
      { kind: "text", text: t("viewport.lostFix") },
      { kind: "text", text: t("viewport.technical") },
      { kind: "code", text: `${loss.api}: ${loss.message}${loss.reason ? ` (reason: ${loss.reason})` : ""}\n${loss.error.name}: ${loss.error.message}` },
    ],
  };
}

/** Reads what the renderer offers right now. A WebGL 2 context created for the test is released again. */
export function probeGraphics(doc: Document = document, nav: Navigator = navigator): GraphicsProbe {
  const webgpu = "gpu" in nav && (nav as Navigator & { gpu?: unknown }).gpu !== undefined;
  let webgl2 = false;
  try {
    const context = doc.createElement("canvas").getContext("webgl2");
    webgl2 = context !== null;
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl2 = false;
  }
  return { webgpu, webgl2 };
}

export function describeViewportFailure(error: Error, probe: GraphicsProbe, t: Translate): ViewportFailureText {
  const noInterface = !probe.webgpu && !probe.webgl2;
  const state = (ok: boolean) => (ok ? t("viewport.available") : t("viewport.notAvailable"));
  return {
    headline: noInterface ? t("viewport.unavailableTitle") : t("viewport.failedTitle"),
    code: noInterface ? "HC-VIEW-001" : "HC-VIEW-002",
    blocks: [
      { kind: "text", text: noInterface ? t("viewport.unavailableText") : t("viewport.failedText") },
      { kind: "text", text: t("viewport.probeLine", { webgpu: state(probe.webgpu), webgl2: state(probe.webgl2) }) },
      { kind: "text", text: t("viewport.unavailableFix") },
      { kind: "text", text: t("viewport.technical") },
      { kind: "code", text: `${error.name}: ${error.message}` },
    ],
  };
}
