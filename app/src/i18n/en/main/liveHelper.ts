// English texts of the live helper; typed against the German file of the same name.
import type { MainTexts } from "../../types.ts";

const texts: MainTexts<"liveHelper"> = {
  liveHelper: {
    button: "Show hints",
    buttonTip: "Show the hints for this view",
    buttonWaits: "The hints wait until you have finished the command or closed the window",
    searchName: "Show hints",
    searchAlias: "help intro tour walkthrough question mark hints tips explain",
    searchWaits: "The hints wait until you have finished the command or closed the window.",
    intro: {
      title: "Getting to know {product}",
      closeLabel: "Close the introduction",
      step: "Step {current} of {total}",
      skip: "Skip",
      back: "Back",
      next: "Next",
      done: "Done",
      hints: "Show hints",
      clipLabel: "Short clip: {name}",
      playClip: "Play clip",
      pauseClip: "Pause clip",
      steps: {
        welcome: {
          title: "Welcome to {product}",
          text: "With {product} you build parts on the screen, for example for printing. You draw a sketch first and turn it into a body. Six short steps show you how to begin.",
        },
        sketch: {
          title: "Start a sketch",
          text: "Every part begins with a sketch. Choose Sketch in the toolbar and then a face to draw on.",
        },
        draw: {
          title: "Draw shapes",
          text: "Draw with Line, Rectangle and Circle. You can also type length and angle directly.",
        },
        extrude: {
          title: "Make a body",
          text: "Extrude pulls the area you drew up into height. That turns the sketch into a body.",
        },
        view: {
          title: "Move the view",
          text: "With the mouse you turn, move and zoom the view. The axis navigator aligns it with one click.",
        },
        help: {
          title: "Find help",
          text: "The book at the top right opens the manual at the right place. The question mark shows hints about what you see. The search field finds every command.",
        },
      },
      art: {
        search: "Find a command",
        manual: "Manual",
        hints: "Hints",
        about: "About",
        sketchTool: "Sketch",
        planeLabel: "Choose a face",
      },
    },
    hint: {
      label: "Hint: {title}",
      count: "{current} of {total}",
      skip: "Skip",
      back: "Back",
      next: "Next",
      done: "Done",
      manual: "Open manual",
    },
    hints: {
      main: {
        start: { title: "Start here", text: "Every part begins with a sketch. Choose Sketch and then a face to draw on." },
        tools: { title: "The tools", text: "All tools are here, in groups. Point at one and wait a moment: a card explains it, with a short clip." },
        browser: { title: "The browser", text: "All the parts of your document are listed here. The eye shows or hides them." },
        timeline: { title: "The timeline", text: "Every step you take is listed here. You can still change it later." },
        search: { title: "Find commands", text: "Type what you are looking for and you find the command without searching through menus." },
        help: { title: "Help", text: "The book opens the manual at the place where you are now. The question mark shows these hints again." },
      },
      sketch: {
        draw: { title: "The drawing tools", text: "Line, rectangle, circle and more. Point at a tool and wait a moment, and a short clip shows how it works." },
        finish: { title: "Finish sketch", text: "When the shape is done, you finish the sketch here. Then you can pull it up into a body." },
        palette: { title: "The state of your sketch", text: "Here you see whether the sketch is fully defined, and you choose what the view shows." },
        browser: { title: "The browser", text: "Your sketch is listed here between the other parts. The eye shows or hides it." },
        navigator: { title: "The axis navigator", text: "A click on an axis aligns the view. That way you find Front, Top or Right at once." },
        timeline: { title: "The timeline", text: "As soon as you finish the sketch it appears here as a step. You can still change every step later." },
        help: { title: "Help", text: "The book opens the manual at the chapter on sketching. The question mark shows these hints again." },
      },
      render: {
        renderCamera: { title: "What gets into the picture", text: "Turn the model until you like it. What is inside the frame gets into the picture. Here you choose its shape and the angle of view." },
        renderLight: { title: "The light", text: "Four moods to click, or take your own 360° picture as light. Under “Fine-tune” you turn the light and make it brighter, softer or warmer." },
        renderLamps: { title: "Lights", text: "Put spotlights, bulbs, light panels or LED strips on your model. You see their shadows only in the finished picture." },
        renderStart: { title: "Render", text: "Starts right away: a picture, a turntable or a video. Next to it you choose what is made, its quality and size. You can go on building meanwhile." },
        renderStrip: { title: "Your pictures and films", text: "The model and all pictures and films are here. A click switches between them. You save one below the large view." },
        help: { title: "Help", text: "The book opens the manual at the place you are at. The question mark shows these hints again." },
      },
      drawing: {
        drawingSheet: { title: "Your sheet", text: "The finished sheet with views and dimensions. Zoom with the mouse wheel; the button that moves the view moves the sheet too." },
        tools: { title: "Paper and dimensions", text: "Here you choose the paper size, the scale and the layout of the automatic dimensions." },
        browser: { title: "Your drawings", text: "All sheets are listed under “Drawings”. A click opens one, F2 renames it." },
        help: { title: "Help", text: "The book opens the manual at the place you are. The question mark shows these hints again." },
      },
    },
    settings: {
      restart: "Introduction and hints",
      restartButton: "Start again",
      restartHelp: "Shows the introduction again as soon as you close the settings, and every view shows its hints by itself again on your next visit. With the question mark at the top right you can call up the hints yourself at any time.",
      restartDone: "Done: the introduction appears as soon as you close the settings.",
    },
  },
};

export default texts;
