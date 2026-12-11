// English texts of the analysis kind "section" (typed against de/main/analysis-section.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-section"> = {
  analysis: {
    kind: { section: "Section" },
    kindHint: { section: "Cuts the view open at a plane and hides one side; the model stays as it is" },
    hint: { section: "The view is cut open at the plane; the model stays as it is. Only one section is shown at a time." },
    section: {
      plane: "Plane",
      freePlane: "Freely chosen",
      offset: "Offset",
      flip: "Hide the other side",
      showCap: "Close the cut faces",
      area: "Section area",
      areaTotal: "Together",
      areaPieces: "{name} ({count} pieces)",
      areaComputing: "Computing …",
      areaFailed: "Could not be computed. The picture of the section is still right.",
      areaPartly: "For a body without a number the area could not be computed.",
      areaMissed: "The plane meets no body.",
      areaNone: "Nothing to cut yet.",
      viewSwitch: "Section in this view",
      viewOff: "Turn the section off in this view",
      viewOn: "Turn the section on in this view",
    },
  },
};

export default texts;
