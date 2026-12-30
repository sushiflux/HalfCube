// English texts of the rendered pictures (steps.render.*), typed against de/render.ts.
import type { StepTexts } from "../types.ts";

const renderTexts: StepTexts<"render"> = {
  error: {
    pictureLabel: "Picture size",
    systemLabel: "Message",
    e001: {
      headline: "The part for rendering could not be started",
      text: "The part of the program that calculates the pictures is missing or does not start. Nothing in your project has changed. Restart {product}; if that does not help, install it again over the existing version.",
    },
    e002: {
      headline: "Rendering ended unexpectedly",
      text: "The part of the program that calculates the pictures has crashed. The picture is lost, your project is unchanged and you can go on working. Try again; if it happens again, report the error.",
    },
    e003: {
      headline: "There is not enough memory for this picture",
      text: "It works with a smaller size. Closing other programs can help too. Nothing in your project has changed.",
    },
    e004: {
      headline: "Rendering stopped responding",
      text: "The part of the program that calculates the pictures was stuck and has been ended. The picture is lost, your project is unchanged. Try again.",
    },
    e005: {
      headline: "The model is too large to render",
      text: "It has too many faces or parts, or the view is too far away. Hide parts that cannot be seen in the picture, or move closer.",
    },
    e006: {
      headline: "This picture size is not possible",
      text: "The picture would have more pixels than {product} can render. Choose a smaller size.",
    },
    e007: {
      headline: "There is nothing to render",
      text: "No body is visible in the view. Show at least one body.",
    },
    e008: {
      headline: "The model could not be prepared for the picture",
      text: "A body could not be divided finely enough for the picture, or the calculation of the model is not running right now. Wait until the model is calculated and try again.",
    },
    e009: {
      headline: "The device for rendering reported an error",
      text: "It did not finish the picture. Your project is unchanged. Try again; if that does not help, report the error.",
    },
    e010: {
      headline: "The picture could not be rendered",
      text: "An error occurred while rendering that must not happen. Your project is unchanged. Try again; if that does not help, report the error.",
    },
    e011: {
      headline: "There is no room for more pictures in the project",
      text: "The pictures would come to {actual}, {allowed} are allowed. Delete pictures you no longer need.",
      textFiles: "All files in the project together would come to {actual}, {allowed} are allowed. Delete rendered pictures, imported parts, meshes or surfaces you no longer need, or render at a smaller size.",
    },
    e012: {
      headline: "Rendering only works in the program",
      text: "The demo in the browser has no rendering. Download {product} to render pictures.",
    },
    e013: {
      headline: "Your own light is missing",
      text: "The 360° picture of this project is not there or cannot be read. Your model is unchanged. Load it again or choose one of the moods, then render again.",
    },
  },
};

export default renderTexts;
