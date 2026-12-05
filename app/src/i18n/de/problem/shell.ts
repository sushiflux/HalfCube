// German problem texts of the step kind shell. Put into
// model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/shell.ts is typed against it). No face list: a
// problem of this step names faces by their stored names, which no text could show as the user knows them; the engine's own sentence, which names
// them, goes with the copied details of the dialog.
const texts = {
  shell_failed:
    "Der Körper lässt sich mit dieser Wandstärke und diesen offenen Flächen nicht aushöhlen: Wände träfen aufeinander oder auf einen anderen Teil des Körpers, eine Öffnung lässt sich so nicht schneiden, oder der Körper ist schon hohl oder besteht aus mehreren Teilen. Wähle eine kleinere Wandstärke oder andere offene Flächen.",
  shell_too_thick:
    "Eine Fläche ist mit einem Radius von {radius} enger gekrümmt, als die Wand auf ihrer Seite dick ist (Wandstärke {thickness}); ihre Innenseite kann ihr nicht folgen. Wähle eine kleinere Wandstärke oder eine andere Seite.",
  shell_splits: "Der ausgehöhlte Körper fiele in mehrere Teile auseinander, weil eine Öffnung ganz herumläuft. Wähle andere offene Flächen.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    shell: typeof texts;
  }
}

export default texts;
