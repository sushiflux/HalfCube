// The rules of the step kind "cadImport", the base step: solid bodies read from a STEP or IGES file once, kept as a shape file the step names by its
// checksum. The step refers to nothing in the document and has no history; its bodies are the solids as read, one per entry of `bodies`, listed by the
// components as created by it. The twin of the engine's check (engine/src/features/cad_import.cpp).
import { MAX_IMPORT_BODIES } from "../../engine/generated/protocol.ts";
import type { CadImportFeature } from "../types.ts";
import { defineKind } from "./types.ts";

const SHA256_HEX = /^[0-9a-f]{64}$/;

export const cadImportRules = defineKind<CadImportFeature>({
  type: "cadImport",
  refs: (feature) => [{ ref: "count", path: "bodies", count: feature.bodies.length, atLeast: 1, what: "bodies" }],
  // The first body is the body of the step's operation; the others are listed by the components as created by it.
  operation: (feature) => ({ operation: "newBody", body: feature.bodies[0] ?? "" }),
  makesListedBodies: () => true,
  problems: (feature, check) => {
    const out: string[] = [];
    if (!SHA256_HEX.test(feature.checksum)) out.push(`${check.path}.checksum is no checksum of a shape file (64 lowercase hex characters).`);
    if (feature.bodies.length > MAX_IMPORT_BODIES) out.push(`${check.path}.bodies has ${feature.bodies.length} bodies; at most ${MAX_IMPORT_BODIES} are allowed.`);
    if (new Set(feature.bodies).size !== feature.bodies.length) out.push(`${check.path}.bodies names a body twice.`);
    return out;
  },
});
