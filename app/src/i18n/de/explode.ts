// German texts of the exploded view (steps.explode.*): the button and the panel at the view bar, what a typed value must be, the arrows of a part and the lines
// of the status bar. The words are "Teil" and "Körper". English has to match this shape exactly.
const explode = {
  title: "Explosion",
  buttonTip: "Explosion · zieht alles zum Anschauen auseinander",
  buttonOnTip: "Explosion · an, Klick schiebt alles wieder zusammen",
  buttonBusy: "Explosion · geht nicht, solange eine Skizze oder eine Funktion offen ist",
  viewOnly: "Nur zum Anschauen: gebaut bleibt alles, wie es ist.",
  slider: "Wie weit auseinander",
  sliderValue: "{value} Prozent",
  percent: "Explosion in Prozent",
  percentEmpty: "Gib eine Zahl von 0 bis 100 ein.",
  percentNotNumber: "Nur eine Zahl, zum Beispiel 60.",
  percentRange: "Geht nur von 0 bis 100 %.",
  lines: "Hilfslinien",
  linesTip: "Gestrichelte Linien zeigen, wohin jedes Teil gehört",
  depth: "Wie viel auseinandergeht",
  depthOne: "Eine Ebene",
  depthOneTip: "Nur die obersten Teile gehen auseinander, jedes bleibt ganz",
  depthAll: "Alle",
  depthAllTip: "Jedes Teil und jeder Körper geht für sich",
  reset: "Zurücksetzen",
  resetTip: "Nimmt alles weg, was du von Hand weitergezogen hast",
  resetNone: "Nichts ist von Hand weitergezogen",
  // ---- the arrows of the chosen part ----
  handles: "Pfeile zum Weiterziehen des gewählten Teils",
  offset: "Von Hand weitergezogen entlang {axis}",
  // ---- the status bar ----
  status: "Explosion {value} % · nur Ansicht",
  nothing: "Hier gibt es nichts auseinanderzuziehen: Dafür braucht es mindestens zwei Körper.",
  fixed: "„{name}“ ist fest und bleibt stehen. Seine Körper kannst du einzeln ziehen: klick das Teil noch einmal an.",
  dragged: "„{name}“ von Hand weitergezogen. Strg+Z nimmt es zurück.",
  draggedWith: "„{name}“ von Hand weitergezogen. Was daran hängt, geht mit. Strg+Z nimmt es zurück.",
  tooFar: "So weit geht es nicht. Zieh es weniger weit.",
  resetDone: "Alles steht wieder, wo die Explosion es hinlegt. Strg+Z holt das Gezogene zurück.",
  pasteClosed: "Einfügen geht in der Explosion nicht. Schieb sie zuerst mit Esc zusammen.",
};

declare module "../types.ts" {
  interface StepMessages {
    explode: typeof explode;
  }
}

export default explode;
