// What the minimum radius display asks of the engine besides the analysis mesh: the smallest radius of each face of a body and where it is (inspect.minRadius),
// taken from the surface itself and so exact between the points of the mesh. The answer names the mesh key of the body it was computed on. Pure functions.
import type { MinRadiusFace } from "../../engine/generated/protocol.ts";
import type { AnalysisWant } from "../content.ts";
import type { SurfaceAsk } from "../common/surfaces.ts";

/** The channel of the answers. */
export const RADIUS_CHANNEL = "minRadius";

/** The answer of inspect.minRadius for one body. */
export interface RadiusAnswer {
  body: string;
  meshKey: string;
  revision: number;
  /** In the order of the request. */
  faces: MinRadiusFace[];
  missingFaces: string[];
}

/** Names everything the answer depends on: the body, its version and the faces. The accuracy of the analysis mesh does not matter, the engine reads the surfaces. */
export const radiusKey = (body: string, meshKey: string, faces: readonly string[] | null): string => `${body}|${meshKey}|${faces ? faces.join(",") : "*"}`;

/** The request for one body of the target. */
export function radiusWant(ask: SurfaceAsk): AnalysisWant<RadiusAnswer> {
  const faces = ask.faces ? [...ask.faces] : null;
  return {
    channel: RADIUS_CHANNEL,
    key: radiusKey(ask.body.id, ask.body.meshKey, faces),
    async ask(service) {
      const { message } = await service.request({ type: "inspect.minRadius", body: ask.body.id, ...(faces ? { faces } : {}) });
      return { body: message.body, meshKey: message.meshKey, revision: message.revision, faces: message.faces, missingFaces: message.missingFaces };
    },
  };
}
