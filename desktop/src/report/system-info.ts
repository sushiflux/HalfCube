// What a bug report can say about the computer: system version, graphics card with its driver, memory and displays. Nothing that names a person or the computer.
import type { ReportSystem } from "../../../app/src/report/report-types.ts";

export interface SystemFacts {
  platform: string;
  /** os.version(): "Windows 11 Pro". */
  version: string;
  type: string;
  /** os.release(): "10.0.26100". */
  release: string;
  totalMemory: number;
  displays: readonly { size: { width: number; height: number }; scaleFactor: number }[];
  /** app.getGPUInfo("complete"), or undefined when it did not answer. */
  gpu: unknown;
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11-32.0.15.6094)" is "NVIDIA GeForce RTX 3060". */
export function cardName(renderer: string): string {
  const inner = /^ANGLE \([^,]*, (.+)\)$/.exec(renderer)?.[1] ?? renderer;
  return inner
    .replace(/, [^,]*$/, "")
    .replace(/\s*\(0x[0-9a-f]+\)/gi, "")
    .replace(/\s+(?:Direct3D|OpenGL|Vulkan).*$/, "")
    .trim()
    .slice(0, 120);
}

export function gpuOf(info: unknown): ReportSystem["gpu"] {
  const { auxAttributes, gpuDevice } = record(info);
  const renderer = record(auxAttributes).glRenderer;
  if (typeof renderer !== "string" || renderer === "") return undefined;
  const devices = Array.isArray(gpuDevice) ? gpuDevice.map(record) : [];
  const driver = (devices.find((d) => d.active === true) ?? devices[0])?.driverVersion;
  return { name: cardName(renderer), driver: typeof driver === "string" && driver !== "" ? driver.slice(0, 60) : "?" };
}

/** A display's side in real pixels. Electron gives it divided by the scaling and rounded, so at a scaling it is off by a pixel or two: display sides are multiples of 8. */
function realPixels(side: number, scale: number): number {
  const pixels = Math.round(side * scale);
  const even = Math.round(pixels / 8) * 8;
  return scale !== 1 && Math.abs(pixels - even) <= 2 ? even : pixels;
}

export function reportSystem(facts: SystemFacts): ReportSystem {
  const windows = facts.platform === "win32";
  const gpu = gpuOf(facts.gpu);
  return {
    osName: windows ? facts.version : facts.type,
    osBuild: windows ? (facts.release.split(".").at(-1) ?? facts.release) : facts.release,
    ...(gpu === undefined ? {} : { gpu }),
    memoryGib: Math.round(facts.totalMemory / 2 ** 30),
    displays: facts.displays.map((d) => ({ width: realPixels(d.size.width, d.scaleFactor), height: realPixels(d.size.height, d.scaleFactor), scale: d.scaleFactor })),
  };
}
