// What the engine answers for the drawings of four small models, stored so that sheets can be made and tested without it: the documents, the shown bodies, the requests
// of drawing.views (top, front, left and pictorial, with hidden and smooth edges), drawing.anchors (every named edge, corner and face, and how far each body and all of
// them reach) and drawing.facts (not for the table and the corner of a cabinet, which are no single body), and the answers in exactly the shape of the protocol.
//
// Writing them again: model.sync with `document` as revision 1 and the purpose "commit", then each of `requests` as it stands; the message goes into `answers` without its
// replyTo, the binary part of the views as base64, and every timeMs as 1. The bodies and their names follow from the document, so the answers only change when the kernel, the
// naming or the messages do; then the files are written again and the differences looked at.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { repoRoot } from "../../../config/build-info.ts";
import type { DrawingAnchor, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { readViews } from "../../../app/src/drawing/curves.ts";
import { anchorRequestOf } from "../../../app/src/drawing/requests.ts";
import type { ShownBody, ViewLines } from "../../../app/src/drawing/types.ts";
import type { DrawingAnchorRequest, DrawingAnchorResult, DrawingAnchorsCommand, DrawingAnchorsResult, DrawingFactsCommand, DrawingFactsResult, DrawingViewsCommand, DrawingViewsResult } from "../../../app/src/engine/generated/protocol.ts";

export const DRAWING_MODELS = ["worktop", "bracket", "small-table"] as const;
/** The corner of a cabinet is there for its sections (section-answers.ts); its ordinary views are stored like those of the others. */
export type DrawingModel = (typeof DRAWING_MODELS)[number] | "cabinet-corner";

/** The views of every file, in the order of the request. */
export const STORED_VIEWS = ["top", "front", "left", "pictorial"] as const satisfies readonly DrawingView["kind"][];

interface AnswerFile {
  readonly document: HalfCubeDocument;
  readonly bodies: readonly ShownBody[];
  readonly requests: { readonly views: Omit<DrawingViewsCommand, "id">; readonly anchors: Omit<DrawingAnchorsCommand, "id">; readonly facts?: Omit<DrawingFactsCommand, "id"> };
  readonly answers: { readonly views: { readonly message: DrawingViewsResult; readonly payload: string }; readonly anchors: DrawingAnchorsResult; readonly facts?: DrawingFactsResult };
}

export interface DrawingAnswers extends AnswerFile {
  readonly payload: ArrayBuffer;
  /** The lines of a view, read. */
  readonly view: (kind: (typeof STORED_VIEWS)[number]) => ViewLines;
  /** What the engine says to an anchor: "lost" for a name the model does not have, and for a body that is not shown. */
  readonly anchor: (anchor: DrawingAnchor) => DrawingAnchorResult;
}

const sameRequest = (a: DrawingAnchorRequest, b: DrawingAnchorRequest): boolean => isDeepStrictEqual(a, b);

/** A new copy each time, so that a test may change it. */
export function drawingAnswers(model: DrawingModel): DrawingAnswers {
  const file = JSON.parse(readFileSync(join(repoRoot, "tests", "fixtures", "drawing", `${model}.json`), "utf8")) as AnswerFile;
  const payload = new Uint8Array(Buffer.from(file.answers.views.payload, "base64")).buffer;
  const views = readViews(file.answers.views.message, payload);
  return {
    ...file,
    payload,
    view: (kind) => views[STORED_VIEWS.indexOf(kind)]!,
    anchor: (anchor) => {
      const request = anchorRequestOf(anchor, file.bodies);
      const i = request ? file.requests.anchors.anchors.findIndex((r) => sameRequest(r, request)) : -1;
      return file.answers.anchors.anchors[i] ?? { state: "lost" };
    },
  };
}
