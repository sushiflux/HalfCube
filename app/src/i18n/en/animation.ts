// English texts of the animations (steps.animation.*), typed against de/animation.ts.
import type { StepTexts } from "../types.ts";

const animation: StepTexts<"animation"> = {
  defaultName: "Animation",
  // ---- the status bar after an edit ----
  created: "“{name}” made. Ctrl+Z takes it back.",
  renamed: "Now called “{name}”. Ctrl+Z takes it back.",
  duplicated: "“{name}” is the copy. Ctrl+Z takes it back.",
  deleted: "“{name}” deleted. Ctrl+Z brings it back.",
  startViewSet: "“{name}” now starts with this view. Ctrl+Z takes it back.",
  moveAdded: "Move added. Ctrl+Z takes it back.",
  moveChanged: "Move changed. Ctrl+Z takes it back.",
  moveDeleted: "Move deleted. Ctrl+Z brings it back.",
  moveRetargeted: "The move has a new target. Ctrl+Z takes it back.",
  // ---- why it was not possible ----
  gone: "This is no longer there, for example because you took back a change.",
  nameEmpty: "Enter a name.",
  nameTooLong: "The name is too long: at most {limit} characters.",
  tooManyAnimations: "More than {limit} animations are not possible. Delete one first.",
  tooManyMoves: "One animation cannot have more than {limit} moves.",
  needsAngle: "This move turns. Choose a connection that can turn.",
  needsDistance: "This move slides. Choose a connection that can slide.",
  noTarget: "This move has no target to choose.",
  noCameraMove: "The view does not move here. Add a view or a turntable first.",
  notPossible: "This is not possible. Check the start, duration and value of the move.",
  // ---- inserting a project ----
  stayBehind: "Animations belong to their document and stay behind: {count}.",
};

export default animation;
