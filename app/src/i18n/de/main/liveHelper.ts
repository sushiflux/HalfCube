// German texts of the live helper: the intro of the first start, the hints at the controls of each view, the question mark in the title bar and the restart in the settings;
// put into main.* of the catalogue (core.ts). English has to match this shape exactly (en/main/liveHelper.ts is typed against it).
const texts = {
  liveHelper: {
    // The question mark in the title bar and the command of the search.
    button: "Hinweise zeigen",
    buttonTip: "Hinweise zu dieser Ansicht zeigen",
    buttonWaits: "Die Hinweise warten, bis du den Befehl oder das Fenster beendet hast",
    searchName: "Hinweise zeigen",
    searchAlias: "Hilfe Einführung Tour Rundgang Fragezeichen Hinweise Tipps erklären",
    searchWaits: "Die Hinweise warten, bis du den Befehl oder das Fenster beendet hast.",
    // The intro.
    intro: {
      title: "{product} kennenlernen",
      closeLabel: "Einführung schließen",
      step: "Schritt {current} von {total}",
      skip: "Überspringen",
      back: "Zurück",
      next: "Weiter",
      done: "Fertig",
      hints: "Hinweise zeigen",
      clipLabel: "Kurzer Clip: {name}",
      playClip: "Clip abspielen",
      pauseClip: "Clip anhalten",
      steps: {
        welcome: {
          title: "Willkommen bei {product}",
          text: "Mit {product} baust du Teile am Bildschirm, zum Beispiel zum Drucken. Du zeichnest zuerst eine Skizze und machst daraus einen Körper. In sechs kurzen Schritten siehst du, wie du anfängst.",
        },
        sketch: {
          title: "Eine Skizze anlegen",
          text: "Jedes Teil beginnt mit einer Skizze. Wähle Skizze in der Werkzeugleiste und dann eine Fläche, auf der du zeichnest.",
        },
        draw: {
          title: "Formen zeichnen",
          text: "Mit Linie, Rechteck und Kreis zeichnest du. Länge und Winkel kannst du direkt eintippen.",
        },
        extrude: {
          title: "Einen Körper erzeugen",
          text: "Mit Extrudieren ziehst du die gezeichnete Fläche in die Höhe. So wird aus der Skizze ein Körper.",
        },
        view: {
          title: "Die Ansicht bewegen",
          text: "Mit der Maus drehst, verschiebst und zoomst du die Ansicht. Der Achsen-Navigator richtet sie mit einem Klick aus.",
        },
        help: {
          title: "Hilfe finden",
          text: "Das Buch oben rechts öffnet das Handbuch an der passenden Stelle. Das Fragezeichen zeigt Hinweise zu dem, was du siehst. Das Suchfeld findet jeden Befehl.",
        },
      },
      art: {
        search: "Befehl suchen",
        manual: "Handbuch",
        hints: "Hinweise",
        about: "Über",
        sketchTool: "Skizze",
        planeLabel: "Fläche wählen",
      },
    },
    // The hints.
    hint: {
      label: "Hinweis: {title}",
      count: "{current} von {total}",
      skip: "Überspringen",
      back: "Zurück",
      next: "Weiter",
      done: "Fertig",
      manual: "Handbuch öffnen",
    },
    hints: {
      main: {
        start: { title: "Hier beginnst du", text: "Jedes Teil beginnt mit einer Skizze. Wähle Skizze und dann eine Fläche, auf der du zeichnest." },
        tools: { title: "Die Werkzeuge", text: "Hier liegen alle Werkzeuge in Gruppen. Zeig auf eins und warte einen Moment: Eine Karte erklärt es, mit einem kurzen Clip." },
        browser: { title: "Der Browser", text: "Alle Teile deines Dokuments stehen hier als Liste. Mit dem Auge blendest du sie ein oder aus." },
        timeline: { title: "Die Zeitleiste", text: "Jeder Schritt, den du machst, steht hier. Du kannst ihn später noch ändern." },
        search: { title: "Befehle suchen", text: "Tippe, was du suchst, und du findest den Befehl, ohne Menüs zu durchsuchen." },
        help: { title: "Hilfe", text: "Das Buch öffnet das Handbuch an der Stelle, an der du gerade bist. Mit dem Fragezeichen siehst du diese Hinweise wieder." },
      },
      sketch: {
        draw: { title: "Die Zeichenwerkzeuge", text: "Linie, Rechteck, Kreis und mehr. Zeig auf ein Werkzeug und warte einen Moment, dann zeigt ein kurzer Clip, wie es geht." },
        finish: { title: "Skizze beenden", text: "Ist die Form fertig, beendest du hier die Skizze. Dann kannst du sie zu einem Körper hochziehen." },
        palette: { title: "Der Zustand deiner Skizze", text: "Hier siehst du, ob die Skizze eindeutig festgelegt ist, und stellst ein, was in der Ansicht gezeigt wird." },
        browser: { title: "Der Browser", text: "Deine Skizze steht hier zwischen den anderen Teilen. Mit dem Auge blendest du sie ein oder aus." },
        navigator: { title: "Der Achsen-Navigator", text: "Ein Klick auf eine Achse richtet die Ansicht aus. So findest du Vorne, Oben oder Rechts sofort." },
        timeline: { title: "Die Zeitleiste", text: "Sobald du die Skizze beendest, steht sie hier als Schritt. Jeden Schritt kannst du später noch ändern." },
        help: { title: "Hilfe", text: "Das Buch öffnet das Handbuch beim Kapitel zum Skizzieren. Mit dem Fragezeichen siehst du diese Hinweise wieder." },
      },
      render: {
        renderCamera: { title: "Was aufs Bild kommt", text: "Dreh das Modell, bis es dir gefällt. Was im Rahmen liegt, kommt aufs Bild. Hier wählst du seine Form und den Blickwinkel." },
        renderLight: { title: "Das Licht", text: "Vier Stimmungen zum Anklicken, oder nimm ein eigenes Rundum-Foto als Licht. Unter „Feiner einstellen“ drehst du das Licht und machst es heller, weicher oder wärmer." },
        renderLamps: { title: "Leuchten", text: "Setz Strahler, Glühbirnen, Leuchtflächen oder LED-Streifen auf dein Modell. Ihre Schatten siehst du erst im fertigen Bild." },
        renderStart: { title: "Rendern", text: "Startet sofort: ein Bild, einen Drehteller oder ein Video. Rechts daneben wählst du, was entsteht, und Qualität und Größe. Du kannst dabei weiterbauen." },
        renderStrip: { title: "Deine Bilder und Filme", text: "Hier liegen das Modell, alle Bilder und Filme. Ein Klick wechselt. Speichern kannst du unter der großen Ansicht." },
        help: { title: "Hilfe", text: "Das Buch öffnet das Handbuch an der Stelle, an der du gerade bist. Mit dem Fragezeichen siehst du diese Hinweise wieder." },
      },
      drawing: {
        drawingSheet: { title: "Dein Blatt", text: "Das fertige Blatt mit Ansichten und Maßen. Mit dem Mausrad zoomst du, die Taste zum Verschieben der Ansicht verschiebt auch das Blatt." },
        tools: { title: "Papier und Maße", text: "Hier wählst du Papiergröße, Maßstab und die Anordnung der automatischen Maße." },
        browser: { title: "Deine Zeichnungen", text: "Unter „Zeichnungen“ stehen alle Blätter. Ein Klick öffnet eines, mit F2 gibst du ihm einen anderen Namen." },
        help: { title: "Hilfe", text: "Das Buch öffnet das Handbuch an der Stelle, an der du gerade bist. Mit dem Fragezeichen siehst du diese Hinweise wieder." },
      },
    },
    // The page "Hilfe" of the settings.
    settings: {
      restart: "Einführung und Hinweise",
      restartButton: "Neu starten",
      restartHelp: "Zeigt die Einführung noch einmal, sobald du die Einstellungen schließt, und jede Ansicht zeigt ihre Hinweise beim nächsten Besuch wieder von selbst. Mit dem Fragezeichen oben rechts rufst du die Hinweise jederzeit selbst auf.",
      restartDone: "Erledigt: Die Einführung erscheint, sobald du die Einstellungen schließt.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    liveHelper: typeof texts;
  }
}

export default texts;
