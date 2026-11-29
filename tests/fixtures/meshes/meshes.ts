// Real display meshes made by the engine's own meshBody (written by engine/tests/unit/mesh_fixtures_test.cpp, see there for how
// to write them again): shapes with seams, poles, a tangent plane to cylinder border, fillets and holes. A fixture is the BodyResult
// of an engine answer (<name>.json) and its payload (<name>.bin); bodyData() turns it into what the 3D view draws.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { BodyResult } from "../../../app/src/engine/generated/protocol.ts";
import { bodyView } from "../../../app/src/model/payload.ts";
import { bodyData } from "../../../app/src/screens/main/view-bridge.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";

const dir = dirname(fileURLToPath(import.meta.url));

/** The fixtures, by name. */
export const MESH_NAMES = [
  "cylinder",
  "disc-extruded",
  "plate-hole",
  "rounded-rectangle",
  "slot",
  "half-disc",
  "pie",
  "sphere",
  "sphere-tilted",
  "torus",
  "cone",
  "cone-truncated",
  "box-fillet-one",
  "box-fillet-all",
  "cylinder-fillet",
] as const;
export type MeshName = (typeof MESH_NAMES)[number];

export interface MeshFixture {
  name: MeshName;
  result: BodyResult;
  body: BodyData;
}

export function loadMesh(name: MeshName): MeshFixture {
  const result = JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8")) as BodyResult;
  const bytes = readFileSync(join(dir, `${name}.bin`));
  const payload = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { name, result, body: bodyData(bodyView(result, payload)) };
}

/** `body` moved by (x, y, z) mm, for tests with several bodies side by side. */
export function moved(body: BodyData, id: string, x: number, y: number, z: number): BodyData {
  const positions = body.positions.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = positions[i]! + x;
    positions[i + 1] = positions[i + 1]! + y;
    positions[i + 2] = positions[i + 2]! + z;
  }
  const edgePositions = body.edges ? body.edges.positions.slice() : null;
  if (edgePositions) {
    for (let i = 0; i < edgePositions.length; i += 3) {
      edgePositions[i] = edgePositions[i]! + x;
      edgePositions[i + 1] = edgePositions[i + 1]! + y;
      edgePositions[i + 2] = edgePositions[i + 2]! + z;
    }
  }
  return { ...body, id, positions, ...(body.edges && edgePositions ? { edges: { ...body.edges, positions: edgePositions } } : {}) };
}
