// English texts of the projection tools of the sketch (typed against de/sketch/project.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"project"> = {
  tools: {
    project: "Project",
    intersect: "Intersect",
  },
  prompt: {
    projectPick: "Project: click an edge or a face of a body. It stays linked to the body.",
    projectPickBody: "Project: click a body; its outline comes into the sketch.",
    intersectPick: "Intersect: click a face or an edge of a body that cuts the sketch plane.",
    intersectPickBody: "Intersect: click a body; its section with the sketch plane comes into the sketch.",
    projectNoView: "Projecting needs the 3D view.",
  },
  project: {
    wholeBody: "Whole body",
    unlink: "Break link",
    unlinkHint: "Turns the projected geometry into the sketch's own fixed geometry.",
    remove: "Remove projection",
    removeHint: "Takes the projection out of the sketch: everything it brought in goes, with the constraints and dimensions on it. Delete does the same.",
  },
  reject: {
    projectTitle: "Projection not changed",
    projectLead: "The projection was not changed; the sketch stays as it was.",
    intersectTitle: "Intersection not applied",
    intersectLead: "The intersection was not applied; the sketch stays as it was.",
  },
};

export default texts;
