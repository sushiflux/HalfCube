// English texts of the step kind "offsetFace" (steps.offsetFace.*), typed against de/offsetFace.ts.
import type { StepTexts } from "../types.ts";

const offsetFace: StepTexts<"offsetFace"> = {
  title: "Offset face",
  titlePressPull: "Press/Pull",
  toolLabel: "Offset face",
  toolTip: "Offset face: move faces of a body along their normals",
  close: "Close the “{title}” window",
  stepName: "Offset face{n}",
  faces: "Faces",
  facesNone: "No face chosen",
  facesTip: "Clicking more faces of the same body adds them; clicking a chosen face takes it out again. All chosen faces move by the same distance.",
  faceChosen: "Face · {body}",
  facesLost: "A chosen face no longer exists on the body at this point of the timeline. Choose the faces again.",
  facesAmbiguous: "An earlier step cut a chosen face into pieces. Choose the faces again.",
  facesUnsuitable: "A chosen face cannot be moved at this point of the timeline. Choose the faces again.",
  noBody: "There is no body yet whose faces could be moved.",
  distance: "Distance",
  fieldLabel: "{name} (unit: {unit})",
  distanceTip: "A positive distance pushes the faces out of the body, a negative one into it. The neighbouring faces grow or shrink with them.",
  errorZero: "A distance of 0 moves nothing. Enter a distance that is not 0.",
  pickHint: "Choose the faces you want to move",
  pickHintKey: "Esc",
  otherBody: "This face belongs to another body. Only faces of one body can be offset together.",
  faceNotNamed: "This face has no name yet because it belongs to the preview. Wait until the preview is done.",
  invalidNoFaces: "Choose the faces you want to move first.",
  invalidDocument: "This selection cannot be offset. Choose the faces of one body again.",
  previewFailedTitle: "No preview possible",
  commitFailedTitle: "Offset not applied",
  previewFailedLead: "With these values the body cannot be changed. Change the distance or the faces.",
  commitFailedLead: "The offset was not applied; the document stays unchanged.",
  engineTitle: "The engine did not compute the preview",
  engineText: "The engine crashed or did not answer. It is being restarted, and the preview comes back by itself afterwards. Your input is kept.",
  invalidTitle: "This offset is not possible",
};

export default offsetFace;
