// The few texts only the demo has, in German and English. Every other language gets the English ones, like all texts that exist in two languages only.
import { branding } from "../branding.ts";

const de = {
  onlyInProgram: "Nur im Programm möglich",
  openTitle: "Beispiel öffnen",
  openHint: "Ein fertiges Teil ansehen und ändern",
  downloadActive: "Engine wird geladen",
  downloadDone: "Engine geladen",
  barName: "Browser-Demo",
  barText: "Läuft ganz in diesem Browser. Deine Teile verlassen den Computer nicht.",
  barTextMore: "Einiges geht nur im Programm.",
  barExamples: "Beispiele",
  barNotices: "Lizenzen und Quellcode",
  barWebsite: "Zur Website",
  barDownload: "Herunterladen",
  pickerTitle: "Öffnen",
  pickerOwn: "Eigene Datei öffnen",
  bracket: "Winkel",
  bracketText: "Ein Befestigungswinkel: eine Skizze, extrudiert, mit Bohrungen, Rundungen und Fasen.",
  housing: "Gehäuse mit Deckel",
  housingText: "Zwei Teile, die zehn Parametern folgen: Schale, Anordnungen, Spiegelung und Schrauben.",
  shelf: "Regal mit Fächern",
  shelfText: "Ändere den Parameter „Breite“: Ab 200 mm hat das Regal zwei Fächer, ab 300 mm drei.",
  needsComputerTitle: "Die Demo braucht einen Computer",
  needsComputerText: `${branding.name} bedienst du mit Maus und Tastatur in einem Fenster, das mindestens {width} Pixel breit ist. Öffne diese Seite an einem Computer.`,
  needsWidthTitle: "Das Fenster ist zu schmal",
  needsWidthText: "Die Demo braucht ein Fenster, das mindestens {width} Pixel breit ist. Mache es breiter, dann geht es hier weiter.",
};

const en: typeof de = {
  onlyInProgram: "Only in the program",
  openTitle: "Open an example",
  openHint: "Look at a finished part and change it",
  downloadActive: "Loading the engine",
  downloadDone: "Engine loaded",
  barName: "Browser demo",
  barText: "Runs entirely in this browser. Your parts never leave the computer.",
  barTextMore: "Some things only work in the program.",
  barExamples: "Examples",
  barNotices: "Licences and source code",
  barWebsite: "To the website",
  barDownload: "Download",
  pickerTitle: "Open",
  pickerOwn: "Open your own file",
  bracket: "Bracket",
  bracketText: "A mounting bracket: one sketch, extruded, with holes, fillets and chamfers.",
  housing: "Housing with lid",
  housingText: "Two parts that follow ten parameters: shell, patterns, a mirror and screws.",
  shelf: "Shelf with compartments",
  shelfText: "Change the parameter “Width”: from 200 mm on the shelf has two compartments, from 300 mm on three.",
  needsComputerTitle: "The demo needs a computer",
  needsComputerText: `${branding.name} is used with a mouse and a keyboard, in a window at least {width} pixels wide. Open this page on a computer.`,
  needsWidthTitle: "The window is too narrow",
  needsWidthText: "The demo needs a window at least {width} pixels wide. Make it wider to go on here.",
};

export type DemoTextKey = keyof typeof de;
export type DemoLanguage = "de" | "en";

export const demoLanguageOf = (tag: string): DemoLanguage => (/^de\b/i.test(tag) ? "de" : "en");

/** The language the window shows now (the app writes it on <html lang>). */
export const demoLanguage = (): DemoLanguage => demoLanguageOf(document.documentElement.lang);

export const demoText = (key: DemoTextKey, language: DemoLanguage = demoLanguage()): string => (language === "de" ? de : en)[key];
