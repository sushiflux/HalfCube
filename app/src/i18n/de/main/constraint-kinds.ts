// German names of the two constraint kinds as the timeline and the messages say them ("Krümmung: Linie 1, Spline 2"), put into
// main.timeline.constraints of the catalogue (i18n/core.ts, mergeTexts). The other kinds are named in de.ts. English has to match this shape
// exactly (en/main/constraint-kinds.ts is typed against it).
const texts = {
  timeline: {
    constraints: {
      curvature: "Krümmung",
      polygon: "Polygon",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "constraint-kinds": typeof texts;
  }
}

export default texts;
