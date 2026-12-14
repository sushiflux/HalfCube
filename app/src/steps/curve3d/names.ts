// The default names of new 3D curves, by kind: Schnittkurve1, Projektion1, Kantenkurve1, Raumkurve1 (the number counts the 3D curves of the document).
import type { Translate } from "../../i18n/core.ts";
import type { Curve3dKind } from "./draft.ts";

const NAME_KEY = { intersection: "nameIntersection", projection: "nameProjection", edges: "nameEdges", points: "namePoints" } as const satisfies Readonly<Record<Curve3dKind, string>>;

export const defaultCurveName = (t: Translate, kind: Curve3dKind, n: number): string => t(`steps.curve3d.${NAME_KEY[kind]}`, { n });
