// English texts of a film out of calculated pictures that could not go on (steps.film.error.*), typed against de/film.ts.
import type { StepTexts } from "../types.ts";

const filmTexts: StepTexts<"film"> = {
  error: {
    pictureLabel: "Picture",
    causeLabel: "Cause",
    systemLabel: "Message",
    e001: {
      headline: "Not enough disk space for the film",
      text: "The film is paused. All finished pictures are still there. Free some space on the drive, then resume it.",
      textBefore: "The film needs about {needed}, free are {free}. Nothing was started. Free some space, or choose a smaller size or a shorter duration.",
    },
    e002: {
      headline: "The film could not be stored on the PC",
      text: "The system refused to read or write. Finished pictures are still there. Try again; another program may be holding the files, a virus scanner for example.",
    },
    e003: {
      headline: "The model is too large for a film",
      text: "It has too many faces or parts, or the film has too many pictures. Hide parts that need not be seen, or choose a shorter duration.",
    },
    e004: {
      headline: "This film cannot be continued",
      text: "Its pictures come from another version of {product}. New pictures would look slightly different from the finished ones, so {product} does not mix them. You can save the finished part as a video or start the film again.",
    },
    e005: {
      headline: "The film is damaged",
      text: "Stored data of the film cannot be read any more, so it cannot be continued. If it still shows pictures, you can save them as a video. Then start the film again.",
    },
    e006: {
      headline: "Another window of {product} is working on this film",
      text: "A film always belongs to one window only. Continue there, or close the other window.",
    },
    e007: {
      headline: "This film no longer exists",
      text: "It has been deleted in the meantime, perhaps in another window of {product}.",
    },
    e008: {
      headline: "The film is paused: picture {picture} could not be calculated",
      text: "{product} tried several times. All finished pictures are still there. Resume the film to try once more. If that does not help, start it again in a smaller size.",
    },
    e009: {
      headline: "Picture {picture} of the film can no longer be read",
      text: "The file was changed or is damaged. Resume the film and {product} calculates the picture again.",
    },
    e010: {
      headline: "The motion could not be calculated",
      text: "There was no answer for connected parts. Nothing was started. Play the animation once, then start the film again.",
    },
    e011: {
      headline: "Nothing moves in this animation",
      text: "Choose an animation with at least one movement.",
    },
    e012: {
      headline: "Something went wrong with the film",
      text: "This should not happen. Your project is unchanged and finished pictures are still there. Try again; if that does not help, report the error.",
    },
    e013: {
      headline: "Films are only made in the program",
      text: "The demo in the browser cannot render. Download {product} to make films.",
    },
    e014: {
      headline: "A pattern on a surface is missing",
      text: "The picture of the pattern was no longer there. Nothing was started. Put the surface on the part again or choose another one, then start the film again.",
    },
  },
};

export default filmTexts;
