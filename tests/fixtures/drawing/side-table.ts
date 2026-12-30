// A side table of ten bodies and what the engine answers for its drawing, a parts list and the numbers of the parts: drawing.views, drawing.anchors, drawing.parts,
// drawing.spots for each stored view, drawing.facts for one body of each different part, and drawing.thickness for two places and one on a border. The bodies are those
// of sideTable() in tests/unit/drawing/box-assembly.ts, in its order.
//
// record-side-table.ts writes it again; side-table.test.ts asks the release engine the same and says when the answers are no longer the same.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { readViews } from "../../../app/src/drawing/curves.ts";
import type { ShownBody, ViewLines } from "../../../app/src/drawing/types.ts";
import type {
  DrawingAnchorsCommand, DrawingAnchorsResult, DrawingFactsCommand, DrawingFactsResult, DrawingPartsCommand, DrawingPartsResult, DrawingSpot, DrawingSpotsCommand, DrawingSpotsResult,
  DrawingThicknessCommand, DrawingThicknessResult, DrawingViewsCommand, DrawingViewsResult,
} from "../../../app/src/engine/generated/protocol.ts";
import { STORED_VIEWS } from "./drawing-answers.ts";

type Ask<C extends { id: unknown }> = Omit<C, "id">;

export interface SideTable {
  readonly document: HalfCubeDocument;
  readonly bodies: readonly ShownBody[];
  readonly requests: {
    readonly views: Ask<DrawingViewsCommand>;
    readonly anchors: Ask<DrawingAnchorsCommand>;
    readonly parts: Ask<DrawingPartsCommand>;
    /** One per stored view, in the order of STORED_VIEWS, each for all bodies. */
    readonly spots: readonly Ask<DrawingSpotsCommand>[];
    readonly facts: readonly Ask<DrawingFactsCommand>[];
    readonly thickness: readonly Ask<DrawingThicknessCommand>[];
  };
  readonly answers: {
    readonly views: { readonly message: DrawingViewsResult; readonly payload: string };
    readonly anchors: DrawingAnchorsResult;
    readonly parts: DrawingPartsResult;
    readonly spots: readonly DrawingSpotsResult[];
    readonly facts: readonly DrawingFactsResult[];
    readonly thickness: readonly DrawingThicknessResult[];
  };
}

export interface SideTableAnswers extends SideTable {
  /** The lines of a view, read. */
  readonly view: (kind: (typeof STORED_VIEWS)[number]) => ViewLines;
  /** Where each body is seen in a view, in the order of `bodies`. */
  readonly spots: (kind: (typeof STORED_VIEWS)[number]) => readonly DrawingSpot[];
}

/** A new copy each time, so that a test may change it. */
export function sideTableAnswers(): SideTableAnswers {
  const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", "side-table.json"), "utf8")) as SideTable;
  const views = readViews(file.answers.views.message, new Uint8Array(Buffer.from(file.answers.views.payload, "base64")).buffer);
  return { ...file, view: (kind) => views[STORED_VIEWS.indexOf(kind)]!, spots: (kind) => file.answers.spots[STORED_VIEWS.indexOf(kind)]!.spots };
}
