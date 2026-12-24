// The connections of the document as the window shows them: after every rebuild the parts follow their connections in the view (the geometry a connection stands
// on may have moved), without an undo step and without a change of the document. What comes out is the document the view draws, the state of each connection
// (applied, a lost reference, does not fit) for its row in the browser, and the frames of their sides for the signs in the view. A connection that lost its
// reference leaves its parts where they are.
import { useEffect, useMemo, useState } from "react";
import type { JointState } from "../../assembly/apply-joints.ts";
import { ExactCache, type JointFrames } from "../../assembly/joint-frames.ts";
import { jointsOf } from "../../document/joints.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { HalfCubeModel, ModelView } from "../../model/index.ts";
import { followJoints, modelJointSolver } from "../../model/joint-edit.ts";

export interface JointsInView {
  /** The document the view draws: the parts where their connections put them after the last rebuild; the document itself while that is not known. */
  readonly viewDoc: HalfCubeDocument;
  /** The state of each connection by id; empty while it is not known. */
  readonly states: ReadonlyMap<string, JointState>;
  /** The frames of the two sides of each connection by id, in the coordinates of their parts. */
  readonly frames: ReadonlyMap<string, JointFrames>;
}

const NONE = new Map<never, never>();

interface Followed {
  readonly source: HalfCubeDocument;
  readonly view: ModelView;
  readonly doc: HalfCubeDocument;
  readonly states: ReadonlyMap<string, JointState>;
  readonly frames: ReadonlyMap<string, JointFrames>;
}

export function useJointsInView(model: Pick<HalfCubeModel, "analysis" | "getModelView">, doc: HalfCubeDocument, modelView: ModelView, engineReady: boolean): JointsInView {
  const cache = useMemo(() => new ExactCache(), []);
  const [followed, setFollowed] = useState<Followed | null>(null);
  const has = jointsOf(doc).length > 0;
  // Only on a finished rebuild of the document itself: a preview of a step or a rebuild in progress shows other bodies.
  const settled = !modelView.pending && modelView.error === undefined && modelView.purpose !== "preview";

  useEffect(() => {
    if (!has || !settled || !engineReady) return;
    const solver = modelJointSolver(model, cache);
    if (!solver) return;
    let gone = false;
    followJoints(doc, { ...solver, view: modelView }).then(
      ({ doc: moved, answer, frames }) => {
        if (!gone) setFollowed({ source: doc, view: modelView, doc: moved, states: answer.joints, frames });
      },
      (error: unknown) => {
        // The view keeps the parts where the document has them; the next rebuild asks again.
        if (!gone) console.warn("The connections could not be followed:", error);
      },
    );
    return () => {
      gone = true;
    };
  }, [has, settled, engineReady, model, cache, doc, modelView]);

  return useMemo<JointsInView>(() => {
    if (!has) return { viewDoc: doc, states: NONE, frames: NONE };
    // An answer for an older document still says which connections lost their reference, until the new one is there; the parts lie where the document has them.
    if (!followed) return { viewDoc: doc, states: NONE, frames: NONE };
    return { viewDoc: followed.source === doc ? followed.doc : doc, states: followed.states, frames: followed.frames };
  }, [has, doc, followed]);
}
