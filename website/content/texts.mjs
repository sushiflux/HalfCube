// The texts of the website in German and English: [de, en]. {product} is the product name, {loft} the name of the parts collection (config/site.json).
// What can change by itself (versions, functions, changes, licences of components) is never written here, it is read when the site is built.

export const nav = {
  start: ["Programm", "Program"],
  functions: ["Funktionen", "Functions"],
  manual: ["Handbuch", "Manual"],
  download: ["Herunterladen", "Download"],
  source: ["Quelltext", "Source code"],
  changes: ["Änderungen", "Changelog"],
  licences: ["Lizenz", "Licence"],
  imprint: ["Impressum", "Legal notice"],
  privacy: ["Datenschutz", "Privacy"],
  main: ["Hauptmenü", "Main menu"],
  foot: ["Mehr", "More"],
  home: ["{product}, zur Startseite", "{product}, to the start page"],
  menu: ["Menü", "Menu"],
  skip: ["Zum Inhalt", "To the content"],
  language: ["Sprache", "Language"],
  light: ["Helle Ansicht", "Light view"],
  dark: ["Dunkle Ansicht", "Dark view"],
};

/** Shown while "earlyAccess" in config/site.json is true; the words of the program. */
export const early = {
  label: ["Frühphase", "Early access"],
  text: [
    "{product} ist noch in der Frühphase: Es fehlen Funktionen, das Dateiformat kann sich noch ändern, Updates kommen häufig.",
    "{product} is still in an early stage: functions are missing, the file format may still change, and updates come often.",
  ],
};

export const general = {
  intro: [
    "{product} ist ein CAD-Programm für Windows. Du zeichnest eine Skizze mit Maßen und baust daraus einen Körper, den du jederzeit ändern kannst.",
    "{product} is a CAD program for Windows. You draw a sketch with dimensions and build a body from it that you can change at any time.",
  ],
  free: ["Kostenlos, ohne Konto", "Free, no account"],
  forWindows: ["Für Windows herunterladen", "Download for Windows"],
  toDownload: ["Zum Herunterladen", "To the download"],
  licence: [
    "{product} wird unter der PolyForm Shield License 1.0.0 bereitgestellt. Sie erlaubt die kostenlose Nutzung, privat und geschäftlich, sowie Änderungen für den eigenen Gebrauch. Ausgenommen ist das Anbieten von Produkten, die mit {product} im Wettbewerb stehen. Ohne Gewährleistung.",
    "{product} is provided under the PolyForm Shield License 1.0.0. It permits free use, private and commercial, and changes for your own use. Offering products that compete with {product} is excluded. No warranty.",
  ],
  none: ["Noch ist keine Version erschienen.", "No version has been published yet."],
  madeWith: ["Mit {heart} gemacht", "Made with {heart}"],
  love: ["Liebe", "love"],
  steps: ["Schritte", "steps"],
  bodies: ["Körper", "bodies"],
  sketches: ["Skizzen", "sketches"],
};

export const start = {
  title: ["{product}: CAD für Windows", "{product}: CAD for Windows"],
  headline: ["Sketch first,", "then build."], // the slogan, English in both languages
  seeParts: ["Teile ansehen", "See the parts"],
  cut: ["Schnitt zwischen Skizze und Körper verschieben", "Move the cut between sketch and body"],
  flow: ["Vom Strich zum Teil", "From line to part"],
  flowText: ["Sieben Schritte, ein Winkel. Jeder bleibt änderbar.", "Seven steps, one bracket. Each one stays editable."],
  flowSteps: [
    [["Skizze", "Sketch"], ["Ein L mit drei Maßen. Grün heißt: voll bestimmt.", "An L with three dimensions. Green means fully constrained."]],
    [["Körper", "Body"], ["Die Skizze wird 40 mm breit.", "The sketch becomes 40 mm wide."]],
    [["Bohrungen", "Holes"], ["Zwei für M6 mit Senkung, eine mit 8,5 mm.", "Two for M6 with counterbore, one of 8.5 mm."]],
    [["Feinschliff", "Finish"], ["Innen und außen gerundet, Kanten gefast.", "Rounded inside and outside, edges chamfered."]],
  ],
  one: ["Eine Zahl ändern. Der Rest folgt.", "Change one number. The rest follows."],
  oneText: [
    "Zieh an der Höhe: Die Säulen fahren aus, die Platte kommt mit. So funktioniert jedes Teil in der Sammlung.",
    "Drag the height: the columns extend and the top comes along. This is how every part in the collection works.",
  ],
  window: ["Das Programm", "The program"],
  windowText: ["Sieben Bereiche, immer an derselben Stelle.", "Seven areas, always in the same place."],
  windowPicture: ["Das Fenster von {product} mit sieben nummerierten Bereichen", "The window of {product} with seven numbered areas"],
  areas: [
    [["Titelleiste", "Title bar"], ["Dateien, Schritte zurück, Befehle suchen", "Files, steps back, command search"]],
    [["Werkzeugleiste", "Toolbar"], ["Skizzieren, Körper bauen, prüfen", "Sketch, build bodies, inspect"]],
    [["Browser", "Browser"], ["Alle Teile des Dokuments als Liste", "All parts of the document as a list"]],
    [["Ansicht", "View"], ["Das Teil in 3D, darauf zeichnen und wählen", "The part in 3D, to sketch and select on"]],
    [["Ansichtsleiste", "View bar"], ["Drehen, zoomen, Darstellung", "Orbit, zoom, display"]],
    [["Zeitleiste", "Timeline"], ["Jeder Schritt, jederzeit änderbar", "Every step, editable at any time"]],
    [["Statusleiste", "Status bar"], ["Was gewählt ist und wie das Programm steht", "What is selected and the state of the program"]],
  ],
  close: ["Sechs Dinge aus der Nähe", "Six things up close"],
  /** title, text, picture of the manual */
  closeUps: [
    [["Skizzen, die sich melden", "Sketches that tell you"], ["Maße und Abhängigkeiten legen die Form fest. Ist eine Fläche voll bestimmt, wird sie grün.", "Dimensions and constraints fix the shape. Once an area is fully constrained, it turns green."], "mass-bereiche"],
    [["Der größte Radius steht schon da", "The largest radius is already there"], ["Beim Abrunden zeigt {product}, wie weit du gehen kannst und welche Kante die Grenze setzt.", "When rounding edges, {product} shows how far you can go and which edge sets the limit."], "dialog-abrunden"],
    [["Aufschneiden, ohne zu zerschneiden", "Cut open, nothing cut up"], ["Die Schnittansicht zeigt das Innere mit Schraffur. Das Modell bleibt, wie es ist.", "The section view shows the inside with hatching. The model stays as it is."], "analyse-schnitt"],
    [["Messen mit zwei Klicks", "Measure with two clicks"], ["Länge, Fläche, Radius oder der kürzeste Abstand zwischen zwei Stellen.", "Length, area, radius or the shortest distance between two spots."], "messen-bemassung"],
    [["Stückliste mit Gewicht", "Bill of materials with mass"], ["Jeder Körper mit Material, Volumen und Masse. Auch als CSV.", "Every body with material, volume and mass. Also as CSV."], "stueckliste"],
    [["Rein und raus", "In and out"], ["Importieren: STEP, IGES, 3MF, STL, OBJ. Exportieren: dazu DXF. Mit „3D drucken“ geht ein Teil direkt in deinen Slicer. Eine Zeichnung mit Maßen speicherst du als PDF.", "Import: STEP, IGES, 3MF, STL, OBJ. Export: DXF as well. “3D print” hands a part straight to your slicer. A drawing with dimensions is saved as PDF."], "export-dialog"],
  ],
  functions: ["Das kann {product}", "What {product} can do"],
  functionsText: ["{n} Einträge in {a} Bereichen. Hier die wichtigsten, dahinter steht die ganze Liste.", "{n} entries in {a} areas. The main ones here, the full list behind them."],
  allFunctions: ["Alle Funktionen ansehen", "See all functions"],
  works: ["Was damit entsteht", "What comes out of it"],
  worksText: ["Jedes Modell ist eine echte {product}-Datei. Jeder Schritt darin bleibt änderbar.", "Every model is a real {product} file. Every step in it stays editable."],
  /** picture, title, steps in the timeline, bodies */
  models: {
    pc: [["PC mit Wasserkühlung", "PC with water cooling"], 1321, 408],
    console: [["Spielekonsole mit Controller", "Game console with controller"], 974, 261],
    printer: [["3D-Drucker", "3D printer"], 1727, 638],
    case: [["PC-Gehäuse", "PC case"], 423, 105],
    loft: [["Loft-Büro", "Loft office"], 1828, 1133],
  },
  tryIt: ["Jetzt ausprobieren", "Try it now"],
};

export const functions = {
  title: ["Alle Funktionen", "All functions"],
  text: ["{n} Einträge, dieselbe Liste wie im Programm.", "{n} entries, the same list as in the program."],
  newer: [
    "Das ist der aktuelle Arbeitsstand. Die {channel} vom {date} kann noch nicht alles davon.",
    "This is the current working state. The {channel} of {date} cannot do all of it yet.",
  ],
  unpublished: ["Das ist der aktuelle Arbeitsstand. Noch ist keine Version erschienen.", "This is the current working state. No version has been published yet."],
  search: ["Funktion suchen", "Search functions"],
  areas: ["Bereiche", "Areas"],
  all: ["Alle", "All"],
  many: ["{n} Einträge", "{n} entries"],
  one: ["1 Treffer", "1 hit"],
  hits: ["{n} Treffer", "{n} hits"],
  open: ["Alles aufklappen", "Expand all"],
  close: ["Alles zuklappen", "Collapse all"],
  none: ["Nichts gefunden.", "Nothing found."],
  reset: ["Suche und Bereich zurücksetzen", "Reset search and area"],
  link: ["Link kopieren", "Copy link"],
  copied: ["Kopiert", "Copied"],
};

export const download = {
  title: ["{product} für Windows", "{product} for Windows"],
  lines: [["{product}", "{product}"], ["für Windows", "for Windows"]],
  none: ["Noch ist keine Version zum Herunterladen da. Sobald die erste erscheint, steht sie hier.", "There is no version to download yet. As soon as the first one is published, it is here."],
  warnTitle: ["Wenn Windows warnt", "If Windows warns you"],
  warnShort: ["Das Setup ist noch nicht digital signiert. Windows kann deshalb beim Start eine Warnung zeigen.", "The setup is not code-signed yet, so Windows may show a warning when you start it."],
  warnMore: ["Was du dann tust", "What to do then"],
  warn: [
    [
      "Windows prüft bei jedem neuen Programm, wer es herausgibt. Das steht in einer digitalen Signatur, und die hat das Setup noch nicht. Der Schutz heißt SmartScreen. Er zeigt dann ein blaues Fenster: „Der Computer wurde durch Windows geschützt“.",
      "For every new program Windows checks who publishes it. That is written in a digital signature, and the setup does not have one yet. The protection is called SmartScreen. It then shows a blue window: “Windows protected your PC”.",
    ],
    [
      "Hast du das Setup von dieser Seite, klickst du dort auf „Weitere Informationen“ und dann auf „Trotzdem ausführen“. Von einer anderen Seite: lieber nicht starten.",
      "If you got the setup from this page, click “More info” there and then “Run anyway”. From any other page: better not start it.",
    ],
  ],
  check: ["Prüfsumme (SHA-256)", "Checksum (SHA-256)"],
  checkText: ["Damit kannst du prüfen, ob die Datei unverändert angekommen ist.", "With it you can check that the file arrived unchanged."],
  file: ["Datei", "File"],
  size: ["Größe", "Size"],
  published: ["Erschienen", "Published"],
  version: ["Version", "Version"],
  allReleases: ["Alle Versionen auf GitHub", "All versions on GitHub"],
  channels: {
    release: ["Für alle, die in Ruhe arbeiten wollen.", "For everyone who wants to work undisturbed."],
    beta: ["Neues zum Ausprobieren, schon länger getestet.", "New things to try, tested for a while."],
    nightly: ["Der neueste Stand, oft und ungeschliffen.", "The newest state, often and unpolished."],
  },
  notYet: ["Noch nichts erschienen", "Nothing published yet"],
  news: ["Neu in dieser Version", "New in this version"],
  allChanges: ["Alle Änderungen", "All changes"],
  install: ["So läuft die Installation", "What happens at install"],
  picture: ["Das Setup von {product}: Willkommen, Sprache wählen", "The setup of {product}: welcome, choose a language"],
  setup: [
    [["Willkommen", "Welcome"], ["Sprache wählen: Deutsch oder Englisch.", "Choose the language: German or English."]],
    [["Lizenz", "Licence"], ["Lesen und zustimmen.", "Read and agree."]],
    [["Ort", "Location"], ["Nur für dein Benutzerkonto, ohne Administratorrechte.", "Only for your user account, without administrator rights."]],
    [["Installieren", "Installing"], ["Dauert meist weniger als eine Minute.", "Usually takes less than a minute."]],
    [["Fertig", "Done"], ["Starten und die erste Skizze zeichnen.", "Start and draw the first sketch."]],
  ],
  remove: ["Beim Deinstallieren bleiben deine Projekte erhalten.", "Uninstalling keeps your projects."],
  needs: ["Was du brauchst", "What you need"],
  open: ["wird noch festgelegt", "to be decided"],
  /** null: not measured yet, so nothing is promised */
  needed: [
    [["Betriebssystem", "Operating system"], ["Windows, 64 Bit", "Windows, 64-bit"]],
    [["Älteste Windows-Version", "Oldest Windows version"], null],
    [["Arbeitsspeicher", "Memory"], null],
    [["Grafikkarte", "Graphics card"], null],
  ],
  updates: [
    "{product} sucht beim Start nach einer neuen Version und lädt sie im Hintergrund. Installiert wird erst, wenn du neu startest oder das Programm beendest. In den Einstellungen kannst du die Suche seltener stellen oder abschalten.",
    "{product} looks for a new version at the start and downloads it in the background. It is installed only when you restart or quit the program. In the settings you can make the check less frequent or turn it off.",
  ],
  later: ["Linux folgt später, danach macOS. Beide als richtige Programme, nicht im Browser.", "Linux follows later, then macOS. Both as real programs, not in the browser."],
  licence: ["Lizenz", "Licence"],
  moreLicence: ["Lizenztext und Bestandteile", "Licence text and components"],
};

export const loft = {
  text: ["Teile für {product}, deren Maße du selbst einstellst. Frei zu benutzen.", "Parts for {product} with sizes you set yourself. Free to use."],
  about: ["{n} Teile für {product} zum Laden, jedes mit einstellbaren Maßen.", "{n} parts for {product} to download, each with sizes you can set."],
  tooNew: [
    "Zum Öffnen brauchst du eine neuere Version als die {channel} vom {date}. Sie ist noch nicht erschienen.",
    "To open the files you need a newer version than the {channel} of {date}. It has not been published yet.",
  ],
  noVersion: ["Zum Öffnen brauchst du {product}. Noch ist keine Version erschienen.", "To open the files you need {product}. No version has been published yet."],
  search: ["Teile suchen", "Search parts"],
  category: ["Kategorie", "Category"],
  stands: ["Steht auf", "Stands on"],
  floor: ["dem Boden", "the floor"],
  table: ["dem Tisch", "the table"],
  all: ["Alle", "All"],
  width: ["Breite höchstens", "Width at most"],
  sort: ["Sortieren", "Sort"],
  sorts: { "": ["Kategorie", "Category"], name: ["Name", "Name"], size: ["Größe", "Size"] },
  many: ["{n} Teile", "{n} parts"],
  one: ["1 Teil", "1 part"],
  none: ["Kein Teil passt. Nimm einen Filter weg.", "No part fits. Remove a filter."],
  reset: ["Filter zurücksetzen", "Reset filters"],
  submit: ["Eigene Teile einreichen geht noch nicht.", "Submitting your own parts is not possible yet."],
  sizesToChange: ["{n} Maße änderbar", "{n} sizes to change"],
  sizes: ["Maße", "Sizes"],
  resetSizes: ["Zurücksetzen", "Reset"],
  outer: ["Außenmaß", "Overall size"],
  built: ["Aufbau", "Built from"],
  origin: ["Nullpunkt", "Origin"],
  originFloor: ["Mitte auf dem Boden", "Centre on the floor"],
  originTable: ["Mitte auf der Tischfläche", "Centre on the table top"],
  by: ["Von", "By"],
  licence: ["Lizenz", "Licence"],
  cc0: ["CC0 1.0: frei für alles, auch verkaufen, ohne Namensnennung", "CC0 1.0: free for anything, selling included, no credit needed"],
  names: ["Namen in der Datei", "Names in the file"],
  file: ["Datei laden", "Get the file"],
  keep: [
    "Die Datei hat die Maße, mit denen das Teil gebaut ist. In {product} änderst du sie unter „Parameter ändern“.",
    "The file has the sizes the part was built with. In {product} you change them under “Change parameters”.",
  ],
  report: ["Problem mit dem Teil melden", "Report a problem with this part"],
  more: ["Mehr davon", "More like this"],
  views: ["Ansicht", "View"],
  cuts: [["1", ["Skizze", "Sketch"]], ["0.5", ["Beides", "Both"]], ["0", ["Körper", "Body"]]],
  turn: ["Ziehen zum Drehen", "Drag to turn"],
  turnable: ["{title} in 3D, mit den Pfeiltasten drehbar", "{title} in 3D, turn it with the arrow keys"],
};

export const changes = {
  title: ["Alle Änderungen", "All changes"],
  text: ["Was in jeder Version neu ist, die neueste zuerst.", "What is new in every version, the newest first."],
  unpublished: ["Noch nicht erschienen", "Not published yet"],
  installed: ["Neueste Version", "Newest version"],
  none: ["Noch steht hier nichts.", "Nothing here yet."],
  /** the words of the changelog for the kind of a change */
  kinds: {
    new: ["Neu", "New"],
    change: ["Geändert", "Changed"],
    fix: ["Behoben", "Fixed"],
    security: ["Sicherheit", "Security"],
    removed: ["Entfernt", "Removed"],
    deprecated: ["Läuft aus", "Deprecated"],
  },
};

export const licences = {
  title: ["Lizenzen", "Licences"],
  program: ["{product}", "{product}"],
  source: ["Der Quelltext ist öffentlich und liegt auf GitHub.", "The source code is public and available on GitHub."],
  files: [["LICENSE", ["Lizenztext von {product} (englisch)", "Licence text of {product}"]], ["NOTICE", ["Hinweise und Zusatzerlaubnis (englisch)", "Notices and additional permission"]], ["TRADEMARKS.md", ["Name, Logo und Aussehen (englisch)", "Name, logo and look"]]],
  components: ["Was im Programm steckt", "What is inside the program"],
  componentsText: ["{product} benutzt diese Bestandteile. Jeder steht unter seiner eigenen Lizenz.", "{product} uses these components. Each one has its own licence."],
  groups: { engine: ["Geometrie", "Geometry"], ui: ["Oberfläche", "Interface"], shell: ["Programmrahmen", "Application shell"] },
  text: ["Lizenztext", "Licence text"],
  project: ["Projektseite", "Project page"],
  website: ["Was in dieser Website steckt", "What is inside this website"],
  websiteParts: [
    ["Geist, Geist Mono", "SIL OFL 1.1", ["Schriften", "Fonts"], "geist"],
    ["Tabler Icons", "MIT", ["Symbole der Bedienung", "Symbols of the controls"], "tabler-icons"],
    ["KaTeX", "SIL OFL 1.1", ["Schriftzeichen im Symbol f(x)", "Letters in the f(x) symbol"], "katex-fonts"],
  ],
  parts: ["Teile in {loft}", "Parts in {loft}"],
  partsText: ["Alle Teile stehen unter CC0 1.0: Du darfst sie für alles benutzen, auch verkaufen, und musst niemanden nennen.", "All parts are under CC0 1.0: you may use them for anything, selling included, and do not have to credit anybody."],
  cc0: ["CC0 1.0 bei Creative Commons", "CC0 1.0 at Creative Commons"],
};

export const imprint = {
  title: ["Impressum", "Legal notice"],
  law: ["Angaben nach § 5 DDG", "Information according to § 5 DDG (German Digital Services Act)"],
  contact: ["Kontakt", "Contact"],
  email: ["E-Mail", "E-mail"],
  phone: ["Telefon", "Phone"],
  missing: ["Vorschau: Name und Anschrift sind noch nicht eingetragen.", "Preview: name and address have not been entered yet."],
};

export const privacy = {
  title: ["Datenschutz", "Privacy"],
  short: ["Kurz gesagt", "In short"],
  shortText: [
    "Diese Website sammelt nichts über dich. Sie setzt keine Cookies, zählt keine Besucher und lädt nichts von anderen Servern nach: Schriften, Bilder und Skripte liegen alle hier.",
    "This website collects nothing about you. It sets no cookies, counts no visitors and loads nothing from other servers: fonts, pictures and scripts are all here.",
  ],
  who: ["Verantwortlich", "Responsible"],
  call: ["Beim Aufrufen einer Seite", "When you open a page"],
  callText: [
    "Damit eine Seite bei dir ankommt, schickt dein Browser seine Adresse im Netz (IP-Adresse) an den Server. Das geht technisch nicht anders. Dazu kommen die aufgerufene Seite, die Uhrzeit und die Angaben, die dein Browser über sich macht.",
    "For a page to reach you, your browser sends its network address (IP address) to the server. Technically there is no other way. The page you open, the time and what your browser says about itself are sent along.",
  ],
  host: ["Der Server steht bei {provider}, {address}.", "The server is run by {provider}, {address}."],
  hostMissing: ["Vorschau: Der Anbieter des Servers ist noch nicht eingetragen.", "Preview: the provider of the server has not been entered yet."],
  logs: [
    "Der Server schreibt diese Angaben in ein Protokoll, um Fehler und Angriffe zu erkennen. Nach {days} Tagen werden sie gelöscht.",
    "The server writes this data to a log in order to notice errors and attacks. It is deleted after {days} days.",
  ],
  noLogs: ["Diese Angaben werden von mir nicht gespeichert.", "I do not store this data."],
  basis: [
    "Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO: das berechtigte Interesse, die Seite ausliefern und schützen zu können.",
    "The legal basis is Art. 6(1)(f) GDPR: the legitimate interest in delivering and protecting the website.",
  ],
  storage: ["Sprache und Aussehen", "Language and look"],
  storageText: [
    "Wählst du eine Sprache oder die helle oder dunkle Ansicht, merkt sich das dein Browser auf deinem Gerät (localStorage, „halfcube-language“ und „halfcube-theme“). Diese Angaben werden nicht an den Server geschickt. Du löschst sie mit den Websitedaten in deinem Browser.",
    "If you choose a language or the light or dark view, your browser remembers it on your device (localStorage, “halfcube-language” and “halfcube-theme”). This is not sent to the server. You delete it together with the website data in your browser.",
  ],
  github: ["Herunterladen und Quelltext", "Download and source code"],
  githubText: [
    "Das Setup, der Quelltext und die Meldungen zu Teilen liegen bei GitHub (GitHub, Inc., USA). Erst wenn du einen solchen Link anklickst, verbindet sich dein Browser mit GitHub. Ab da gilt die Datenschutzerklärung von GitHub.",
    "The setup, the source code and the reports about parts are hosted by GitHub (GitHub, Inc., USA). Your browser connects to GitHub only when you click such a link. From then on the privacy statement of GitHub applies.",
  ],
  githubLink: ["Datenschutzerklärung von GitHub", "Privacy statement of GitHub"],
  // Only shown while bug reports are sent (config/report-relay.json has an address).
  reports: ["Fehler melden im Programm", "Reporting a bug in the program"],
  reportsText: [
    "Das Programm schickt nichts von selbst. Wenn du in „Fehler melden“ auf „Senden“ klickst, geht genau der Bericht weg, den das Fenster vorher zeigt: Betreff, deine Beschreibung, die Schritte, dein freiwilliges „Antwort an“ und die Angaben zum System, die angehakt sind. Dateien, Ordnerpfade, Benutzername und Rechnername gehören nicht dazu, außer du schreibst sie selbst hinein.",
    "The program sends nothing by itself. When you click “Send” in “Report a bug”, exactly the report that the window shows beforehand is sent: the subject, your description, the steps, your optional “Reply to” and the system details that are ticked. Files, folder paths, user name and computer name are not part of it unless you write them yourself.",
  ],
  reportsWay: [
    "Der Bericht läuft über einen Vermittler bei Cloudflare (Cloudflare, Inc., USA) in das Forum von {product} bei Discord (Discord Inc., USA). Wer Zugang zum Forum hat, kann ihn dort lesen. Der Vermittler benutzt deine IP-Adresse nur, um die Zahl der Berichte je Minute zu begrenzen. Er speichert keinen Bericht und gibt die IP-Adresse nicht an Discord weiter.",
    "The report goes through a relay at Cloudflare (Cloudflare, Inc., USA) into the forum of {product} at Discord (Discord Inc., USA). Anyone with access to the forum can read it there. The relay uses your IP address only to limit the number of reports per minute. It stores no report and does not pass the IP address on to Discord.",
  ],
  reportsBasis: [
    "Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO: das berechtigte Interesse, Fehler zu finden und zu beheben. Ein Bericht bleibt im Forum, bis er nicht mehr gebraucht wird. Soll er vorher weg, schreib mit der Berichtsnummer an die Adresse im Impressum.",
    "The legal basis is Art. 6(1)(f) GDPR: the legitimate interest in finding and fixing errors. A report stays in the forum until it is no longer needed. If you want it deleted earlier, write to the address in the legal notice and give the report number.",
  ],
  reportsCloudflare: ["Datenschutzerklärung von Cloudflare", "Privacy policy of Cloudflare"],
  reportsDiscord: ["Datenschutzerklärung von Discord", "Privacy policy of Discord"],
  // The program's surfaces from the net (window "Erscheinungsbild").
  net: ["Oberflächen aus dem Netz im Programm", "Surfaces from the net in the program"],
  netText: [
    "Das Programm kann Oberflächen von Poly Haven (polyhaven.com) laden. Es fragt dort erst an, wenn du auf den Suchknopf klickst, und danach nur bei deinen weiteren Klicks. Die Verbindung geht direkt von deinem Rechner zu Poly Haven, nicht über diese Website.",
    "The program can load surfaces from Poly Haven (polyhaven.com). It asks there only once you click the search button, and after that only on your further clicks. The connection goes straight from your computer to Poly Haven, not through this website.",
  ],
  netSent: [
    "Poly Haven sieht dabei deine IP-Adresse, den Namen und die Version des Programms und welche Oberflächen abgerufen werden. Deine Suchwörter bleiben auf deinem Rechner. Ab da gilt die Datenschutzerklärung von Poly Haven.",
    "Poly Haven sees your IP address, the name and version of the program and which surfaces are requested. Your search words stay on your computer. From then on the privacy policy of Poly Haven applies.",
  ],
  netLink: ["Datenschutzerklärung von Poly Haven", "Privacy policy of Poly Haven"],
  rights: ["Deine Rechte", "Your rights"],
  rightsText: [
    "Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch. Schreib dafür an die Adresse im Impressum. Du kannst dich auch bei einer Datenschutz-Aufsichtsbehörde beschweren.",
    "You have the right of access, rectification, erasure, restriction of processing, data portability and objection. Write to the address in the legal notice. You can also complain to a data protection authority.",
  ],
};

/** The browser demo (config/site.json "demo"). {mb} is the size of a first visit, measured from the finished demo when the site is built. */
export const demo = {
  link: ["Im Browser ausprobieren", "Try it in the browser"],
  needsComputer: ["Zum Ausprobieren im Browser brauchst du einen Computer.", "Trying it in the browser needs a computer."],
  lookFirst: ["Erst ansehen, dann laden", "Look first, then download"],
  what: [
    "Im Browser kannst du Beispiele ansehen und ändern, ein neues Teil zeichnen und es als .hcube-Datei speichern. Eigene Dateien öffnen, Import, Export und Drucken gibt es nur im Programm.",
    "In the browser you can look at and change examples, draw a new part and save it as a .hcube file. Opening your own files, import, export and printing are only in the program.",
  ],
  size: ["Beim ersten Besuch lädt die Seite etwa {mb} MB.", "The first visit loads about {mb} MB."],
  licenceTitle: ["Browser-Demo", "Browser demo"],
  licenceText: [
    "Die Demo enthält die Geometrie-Bibliothek Open CASCADE Technology (OCCT) und planegcs, beide unter der LGPL und fest in die Engine der Demo gebunden. Die Lizenzen aller Bestandteile, den Quellcode und die Anleitung, die Engine mit geänderten Bibliotheken zu bauen, findest du auf einer eigenen Seite.",
    "The demo contains the geometry library Open CASCADE Technology (OCCT) and planegcs, both under the LGPL and linked statically into the demo's engine. The licences of all components, the source code and the instructions for building the engine with changed libraries are on a page of their own.",
  ],
  licenceLink: ["Lizenzen und Quellcode der Demo", "Licences and source code of the demo"],
  privacyTitle: ["Browser-Demo", "Browser demo"],
  privacyText: [
    "Die Demo rechnet ganz in deinem Browser. Deine Teile und Dateien bleiben auf deinem Computer: Die Seite schickt sie nicht weg, lädt nichts von anderen Servern und setzt keine Cookies. Sprache und Ansicht merkt sich nur der Tab der Demo (sessionStorage) und vergisst sie beim Schließen. „Speichern unter“ ist der gewöhnliche Download deines Browsers.",
    "The demo calculates entirely in your browser. Your parts and files stay on your computer: the page does not send them anywhere, loads nothing from other servers and sets no cookies. Only the tab of the demo remembers the language and the look (sessionStorage) and forgets them when it is closed. “Save as” is the ordinary download of your browser.",
  ],
};

export const notFound = {
  title: ["Diese Seite gibt es nicht.", "This page does not exist."],
  home: ["Zur Startseite", "To the start page"],
};
