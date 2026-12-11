// English problem texts of the step that inserts a mesh file (typed against de/problem/mesh-import.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"mesh-import"> = {
  mesh_missing: "The mesh file of this step is no longer there. Open the step and choose the file again; the unit and the position are kept.",
  mesh_too_many: "All meshes of the model together would have {meshTriangles} triangles; {allowed} are allowed. Remove or suppress another mesh, or simplify this one.",
};

export default texts;
