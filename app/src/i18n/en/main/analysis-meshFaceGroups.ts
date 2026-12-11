// English texts of the analysis kind "meshFaceGroups" (typed against de/main/analysis-meshFaceGroups.ts).
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"analysis-meshFaceGroups"> = {
  analysis: {
    kind: { meshFaceGroups: "Mesh face groups" },
    kindHint: { meshFaceGroups: "Colours the faces of mesh bodies that a crease separates" },
    hint: { meshFaceGroups: "Triangles without a crease between them form one group. Smooth transitions do not separate. Other bodies stay as they are." },
    meshFaceGroups: {
      crease: "Crease angle",
      list: "Groups",
      countOf: "{shown} largest of {n}",
      noMesh: "There is no mesh body. Insert an STL or OBJ file with “Insert mesh” first.",
      noMeshBody: "That is no mesh body. Only mesh bodies have face groups.",
    },
  },
};

export default texts;
