// English texts of copying and pasting with Ctrl+C and Ctrl+V (steps.clipboard.*); the shape is the German one (de/clipboard.ts).
import type { StepTexts } from "../types.ts";

const clipboard: StepTexts<"clipboard"> = {
  copiedBody: "“{name}” copied · Ctrl+V pastes at the pointer",
  copiedBodies: "{count} bodies copied · Ctrl+V pastes at the pointer",
  copiedElement: "1 sketch element copied · Ctrl+V pastes at the pointer",
  copiedElements: "{count} sketch elements copied · Ctrl+V pastes at the pointer",
  projectedLeftOut: "Projected edges were not copied along.",
  pasted: "Pasted · Ctrl+Z: undo",
  failCopyTitle: "Cannot copy",
  failPasteTitle: "Cannot paste",
  nameQuoted: "“{name}”",
  noticeNothingChosen: "Nothing chosen to copy. Choose bodies in the view, or sketch elements in an open sketch.",
  noticeClipboardEmpty: "Nothing to paste. Copy bodies or sketch elements with Ctrl+C first.",
  noticeNoOpenSketch: "Sketch elements can only be pasted into an open sketch. Nothing was pasted.",
  noticeSketchOpen: "Only sketch elements can be pasted into a sketch. Finish the sketch to paste bodies.",
  noticeOtherSketch: "The sketch elements come from “{name}”. They can only be pasted into that sketch.",
  noticeSourceGoneBody: "The copied original {names} is not in the model any more (deleted, used up or undone). Nothing was pasted.",
  noticeSourceGoneBodies: "The copied originals {names} are not in the model any more (deleted, used up or undone). Nothing was pasted.",
  noticeSourceGoneElements: "The copied sketch elements are not in the sketch any more. Nothing was pasted.",
  noticeOnOriginal: "The copy would lie exactly on its original. Point somewhere else.",
  noticeOutOfRange: "The target is too far from the model. Point closer to the model.",
  noticeNotOverView: "Move the pointer over the view, then press Ctrl+V.",
  noticeNoTarget: "The pointer does not point at any place in space (the view looks parallel to the ground). Tilt the view or point at a body.",
  noticeProjectedOnly: "Projected edges cannot be copied. Choose elements of the sketch itself.",
  noticeConstraintsOnly: "Dimensions and constraints cannot be copied on their own; they go along with the elements. Choose points, lines or other sketch elements.",
  noticeCopySourceGone: "What you chose is not there any more. Nothing was copied.",
  noticeNotCopyable: "This choice cannot be copied.",
  noticeBusy: "A change is still running. Try again in a moment.",
};

export default clipboard;
