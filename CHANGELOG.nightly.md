# Nightly Changelog (α)

**[English](#english) · [Deutsch](#deutsch)**

---

<a name="english"></a>
## English

## v2026.12.24.1.13443 (α) · 2026-12-14 · Windows

### Sketch

- ✨ **New:** Sketches on a flat face of a body: a click on a flat face with "Sketch" starts a new sketch there, and the edges of the face appear as fixed guide lines you can set dimensions and constraints on. With "Choose sketch plane again" you move any sketch to a different plane or face.
- ✨ **New:** You now also pick closed areas of a sketch outside "Extrude", for example for "New sketch" or for extruding with the E key. A sketch you extruded from hides itself; use the eye in the browser to show it again.
- ✨ **New:** Project body edges into the sketch or take over their intersection with the sketch plane. You can use projected lines, circles, arcs, ellipses and splines with constraints and dimensions, and the projection can be released or removed again.
- ✨ **New:** Many more drawing tools: centre line, rectangles, circles and arcs in several variants (for example by 3 points or at tangents), polygons, slots, ellipse, splines, conic, point and text.
- ✨ **New:** Edit sketches: trim, extend, break, fillet, chamfer, offset, move and copy, scale, mirror, and rectangular and circular patterns. The count fields of the patterns also accept formulas.
- ✨ **New:** More constraints: tangent, midpoint, concentric, collinear, symmetry and curvature. If you want, HalfCube adds suitable constraints itself when you finish a sketch (setting under "Sketch").
- ✨ **New:** The sketch tells you more precisely what is still missing: it lists curves that are not yet constrained and, for redundant constraints, names what already fixes the geometry (with clickable names).
- ✨ **New:** More dimensions and formulas: dimensions for arcs, ellipses and distances; dimension values can be moved and snap to neighbours. Fields accept formulas with names, units and functions; circular references are reported as you type.
- ✨ **New:** Parameters: in the "Change parameters" window you create your own user parameters with a comment and a favourite flag, see the model parameters and find out under "Used by" where a value is needed. User parameters can be exported and imported as a CSV file.
- ✨ **New:** While drawing, points snap automatically to lines (at 25, 50 and 75 %), circles (four quarter points) and arcs. Keys for the sketch tools (for example A, P, B, T, O) and an extra display for projected geometry in the sketch palette are added.

### Bodies

- ✨ **New:** Extrude can do more: direction (one side, symmetric, two sides, up to an object), taper, start offset and several areas at once. The result is a new body, or is joined, cut away or intersected. On a body face it joins the body by default.
- ✨ **New:** New body features: revolve, hole (with countersinks and thread core hole), sweep, loft, coil, rib and web, emboss, thread (cosmetic or modelled), thicken and the primitives box, cylinder, sphere and torus.
- ✨ **New:** Duplicate bodies: rectangular and circular patterns, patterns along a path (individual positions can be skipped) and mirror.
- ✨ **New:** Modify bodies: press/pull, fillet (also with variable radius), chamfer, shell, draft, scale, combine, offset or replace a face, split a body, face or silhouette, move, copy, align, and copy and paste with Ctrl+C and Ctrl+V.
- ✨ **New:** Construction geometry: planes (offset, at an angle, midplane, through three points, tangent and more), axes, points and a custom coordinate system. Plus 3D curves that you can use as a path or rail for sweep, coil and loft.
- ✨ **New:** For the dimensions of fillet, chamfer, shell, draft, extrude and hole, a slider shows the largest possible value for which the result stays valid.
- ✨ **New:** More control over the timeline: play, reorder steps by dragging or Alt+arrow, group with Ctrl+G, suppress, rename and go back with the rollback marker. Failed steps are marked and explain the reason. A list shows all broken references at a glance, and there you choose the face again.
- ✨ **New:** Material and weight: physical materials with density, appearances for the look, bill of materials and measuring distances, angles, areas and volumes. In the document settings you choose whether masses appear in grams, kilograms or pounds.
- ✨ **New:** If a computation takes longer than two seconds, a notice counts along and "Cancel" undoes the last change. If the computation hangs or crashes twice at exactly the same state, HalfCube does not compute it again and tells you; your document stays unchanged.

### View & navigation

- ✨ **New:** Show and hide bodies: the eye in each body row, isolate (only the selected body stays visible) and selection sets that you name and show again with a click.
- ✨ **New:** Section view with two arrows for the section plane. If the plane cuts material, the cut face is hatched.
- ✨ **New:** More analyses: draft, minimum radius, isocurves, environment map, accessibility and mesh face groups, plus find overlap and centre of gravity.
- ✨ **New:** "Opposite side" switches to the opposite view. While you hold the right Alt key (AltGr), all bodies become translucent; "All opaque" resets everything. The space bar repeats the last command.

### Files & exchange

- ✨ **New:** Import: "File › Import…", dropping a file onto the window and "Open or import" on the start page read STEP, IGES, 3MF, STL and OBJ. In the window you see content, size and unit, choose whether the file goes into the current or a new document, and read in "Found while reading" what stood out while reading. HalfCube rejects damaged or too large files with a reason.
- ✨ **New:** STL and OBJ files become mesh bodies. You can measure them, show them in a section and colour them with the mesh face groups. Functions that need faces or edges (for example fillet) reject them with a message.
- ✨ **New:** Export: "File › Export…" writes 3MF, STL, OBJ, STEP, IGES, DXF (sketches) and the bill of materials as CSV. You choose which bodies are included and, for 3MF, STL and OBJ, the mesh quality.
- ✨ **New:** 3D print: the "3D print" button to the right above the toolbar saves the bodies with their colours as 3MF and opens them in Bambu Studio, OrcaSlicer or PrusaSlicer, or in another program if you prefer. Under "Settings › Printing" you set the slicer and mesh quality and empty the cache.
- 🔄 **Change:** Files you save with this version can no longer be opened in older Nightly versions. HalfCube still opens older files and saves them in the new format.

### Interface & settings

- ✨ **New:** Command search (S key or title bar) and a ring menu on the right mouse button: both find the commands of the toolbar.
- ✨ **New:** Areas such as the browser, timeline and palettes can be moved, docked and dragged into their own windows. Settings and layout are kept for the next start.
- ✨ **New:** New settings pages "Keyboard" and "Lines": you reassign the keys for every command (also with the "Fusion-like" preset) and set the colour and weight of the lines.
- 🔄 **Change:** More room for the 3D view: the toolbar, timeline and status bar are narrower, and the context display of the active component is a small badge at the top left of the view.
- 🔄 **Change:** Key assignment: Shift+letter no longer starts a sketch tool, and Ctrl+Shift+Y no longer repeats anything. On keyboard layouts other than QWERTZ, the letter printed on the key applies.
- 🔒 **Security:** On Windows the computation runs in a sandboxed environment without access to your files. If HalfCube has to fall back to weaker protection, the status bar shows "Less protection" and explains it in "About HalfCube".

### Installation & updates

- ✨ **New:** When uninstalling, you can tick "Also remove settings". Without the tick, projects and settings are kept.

### General

- 🔧 Several small bugs fixed.

## v2026.11.13.1.8 (α) · 2026-11-29

- ✨ **New:** HalfCube is a parametric CAD program for Windows: you draw a sketch on a plane first and build bodies from it. Every step sits in the timeline and can be changed later.
- ✨ **New:** In a sketch you draw lines, rectangles and circles, set dimensions and constraints, and see at once which areas are already fully constrained and what is still missing.
- ✨ **New:** From a sketch area or a flat face of a body you extrude a new body or join it to an existing one. Multiple views, saved camera views, selection tools, transparency and analyses such as zebra and curvature help you work.
- ✨ **New:** You save your designs as .hcube files, and HalfCube fetches new Nightly versions by itself. This is an early pre-release: many functions are still missing, and the file format may still change. "What can HalfCube do?" shows what this version can do.

---

<a name="deutsch"></a>
## Deutsch

## v2026.12.24.1.13443 (α) · 2026-12-14 · Windows

### Skizze

- ✨ **Neu:** Skizzen auf einer ebenen Körperfläche: Ein Klick auf eine ebene Fläche bei „Skizze“ startet dort eine neue Skizze, die Kanten der Fläche erscheinen als feste Hilfslinien, an denen du Maße und Abhängigkeiten setzen kannst. Über „Skizzenebene neu wählen“ verlegst du jede Skizze auf eine andere Ebene oder Fläche.
- ✨ **Neu:** Geschlossene Bereiche einer Skizze wählst du jetzt auch außerhalb von „Extrudieren“ an, zum Beispiel für „Neue Skizze“ oder Extrudieren per Taste E. Eine Skizze, aus der du extrudiert hast, blendet sich dabei selbst aus; mit dem Auge im Browser blendest du sie wieder ein.
- ✨ **Neu:** Körperkanten in die Skizze projizieren oder deren Schnittmenge mit der Skizzenebene übernehmen. Projizierte Linien, Kreise, Bögen, Ellipsen und Splines kannst du mit Abhängigkeiten und Maßen verwenden, die Projektion lässt sich lösen oder wieder entfernen.
- ✨ **Neu:** Viele weitere Zeichenwerkzeuge: Mittellinie, Rechtecke, Kreise und Bögen in mehreren Varianten (zum Beispiel über 3 Punkte oder an Tangenten), Polygone, Langlöcher, Ellipse, Splines, Kegelschnitt, Punkt und Text.
- ✨ **Neu:** Skizzen ändern: Stutzen, Dehnen, Unterbrechen, Abrunden, Fasen, Versatz, Verschieben und Kopieren, Skalieren, Spiegeln sowie rechteckige und runde Anordnungen. Die Anzahlfelder der Anordnungen nehmen auch Formeln.
- ✨ **Neu:** Mehr Abhängigkeiten: Tangential, Mittelpunkt, Konzentrisch, Kollinear, Symmetrie und Krümmung. Auf Wunsch setzt HalfCube beim Beenden einer Skizze passende Abhängigkeiten selbst (Einstellung unter „Skizze“).
- ✨ **Neu:** Die Skizze sagt dir genauer, was noch fehlt: Sie listet Kurven ohne Festlegung auf und nennt bei überflüssigen Abhängigkeiten, wodurch die Geometrie schon festgelegt ist (mit anklickbaren Namen).
- ✨ **Neu:** Mehr Maße und Formeln: Maße für Bögen, Ellipsen und Abstände, Maßzahlen lassen sich verschieben und rasten an Nachbarn ein. Felder nehmen Formeln mit Namen, Einheiten und Funktionen; Zirkelbezüge werden beim Tippen gemeldet.
- ✨ **Neu:** Parameter: Im Fenster „Parameter ändern“ legst du eigene Benutzerparameter mit Kommentar und Favorit an, siehst die Modellparameter und findest unter „Wird benutzt von“, wo ein Wert gebraucht wird. Benutzerparameter lassen sich als CSV-Datei exportieren und importieren.
- ✨ **Neu:** Beim Zeichnen rasten Punkte automatisch auf Linien (bei 25, 50 und 75 %), Kreisen (vier Viertelpunkte) und Bögen ein. Tasten für die Skizzenwerkzeuge (zum Beispiel A, P, B, T, O) und eine zusätzliche Anzeige für projizierte Geometrie in der Skizzenpalette kommen dazu.

### Körper

- ✨ **Neu:** Extrudieren kann mehr: Richtung (eine Seite, symmetrisch, zwei Seiten, bis zu einem Objekt), Verjüngung, Startversatz und mehrere Bereiche auf einmal. Das Ergebnis ist ein neuer Körper, wird verbunden, abgezogen oder geschnitten. Auf einer Körperfläche verbindet es sich standardmäßig mit dem Körper.
- ✨ **Neu:** Neue Körperfunktionen: Drehen, Bohrung (mit Senkungen und Gewinde-Kernloch), Entlang Pfad, Erhebung, Spirale, Leitung, Rippe und Steg, Prägen, Gewinde (kosmetisch oder modelliert), Verdicken sowie die Grundkörper Quader, Zylinder, Kugel und Torus.
- ✨ **Neu:** Körper vervielfältigen: rechteckige und runde Muster sowie Muster entlang eines Pfads (einzelne Stellen lassen sich auslassen) und Spiegeln.
- ✨ **Neu:** Körper ändern: Drücken/Ziehen, Abrunden (auch mit wechselndem Radius), Fase, Schale, Formschräge, Skalieren, Kombinieren, Fläche versetzen oder ersetzen, Körper, Fläche oder Silhouette teilen, Verschieben, Kopieren, Ausrichten sowie Kopieren und Einfügen mit Strg+C und Strg+V.
- ✨ **Neu:** Konstruktionsgeometrie: Ebenen (versetzt, im Winkel, mittig, durch drei Punkte, tangential und weitere), Achsen, Punkte und ein eigenes Koordinatensystem. Dazu 3D-Kurven, die du als Pfad oder Schiene bei Entlang Pfad, Leitung und Erhebung verwenden kannst.
- ✨ **Neu:** Bei Maßen von Abrundung, Fase, Schale, Formschräge, Extrudieren und Bohrung zeigt ein Regler den größten möglichen Wert, bei dem das Ergebnis noch gültig bleibt.
- ✨ **Neu:** Mehr Kontrolle über die Zeitleiste: abspielen, Schritte per Ziehen oder Alt+Pfeil umordnen, mit Strg+G gruppieren, unterdrücken, umbenennen und mit der Zurückroll-Marke zurückgehen. Fehlgeschlagene Schritte sind markiert und erklären den Grund. Eine Liste zeigt alle defekten Bezüge auf einen Blick, und dort wählst du die Fläche neu.
- ✨ **Neu:** Material und Gewicht: physische Materialien mit Dichte, Darstellungen für das Aussehen, Stückliste und Messen von Abständen, Winkeln, Flächen und Volumen. In den Dokumenteinstellungen wählst du, ob Massen in Gramm, Kilogramm oder Pfund erscheinen.
- ✨ **Neu:** Dauert eine Berechnung länger als zwei Sekunden, zählt ein Hinweis mit und „Abbrechen“ nimmt die letzte Änderung zurück. Hängt oder stürzt die Berechnung an genau demselben Stand zweimal ab, rechnet HalfCube ihn nicht noch einmal und sagt es dir; dein Dokument bleibt unverändert.

### Ansicht & Navigation

- ✨ **Neu:** Körper ein- und ausblenden: das Auge in jeder Körperzeile, Isolieren (nur der gewählte Körper bleibt sichtbar) und Auswahlsätze, die du benennst und per Klick wieder einblendest.
- ✨ **Neu:** Schnittansicht mit zwei Pfeilen für die Schnittebene. Schneidet die Ebene Material, wird die Schnittfläche schraffiert.
- ✨ **Neu:** Weitere Analysen: Formschräge, Mindestradius, Isokurven, Umgebungskarte, Zugänglichkeit und Netzflächengruppen, dazu Überlappung finden und Schwerpunkt.
- ✨ **Neu:** Gegenseite schaltet auf die gegenüberliegende Ansicht um. Hältst du die rechte Alt-Taste (AltGr), werden alle Körper durchscheinend; „Alle undurchsichtig“ stellt alles wieder zurück. Die Leertaste wiederholt den letzten Befehl.

### Dateien & Austausch

- ✨ **Neu:** Importieren: „Datei › Importieren…“, Ablegen einer Datei auf das Fenster und „Öffnen oder importieren“ auf der Startseite lesen STEP, IGES, 3MF, STL und OBJ. Im Fenster siehst du Inhalt, Größe und Einheit, wählst, ob die Datei in das aktuelle oder in ein neues Dokument kommt, und liest in „Beim Lesen gefunden“, was beim Einlesen auffiel. Beschädigte oder zu große Dateien lehnt HalfCube mit Grund ab.
- ✨ **Neu:** STL- und OBJ-Dateien werden Netzkörper. Du kannst sie messen, im Schnitt zeigen und mit den Netzflächengruppen einfärben. Funktionen, die Flächen oder Kanten brauchen (zum Beispiel Abrunden), lehnen sie mit einer Meldung ab.
- ✨ **Neu:** Exportieren: „Datei › Exportieren…“ schreibt 3MF, STL, OBJ, STEP, IGES, DXF (Skizzen) und die Stückliste als CSV. Du wählst, welche Körper dabei sind, und für 3MF, STL und OBJ die Netzqualität.
- ✨ **Neu:** 3D drucken: Der Knopf „3D drucken“ rechts über der Werkzeugleiste speichert die Körper mit ihren Farben als 3MF und öffnet sie in Bambu Studio, OrcaSlicer oder PrusaSlicer, auf Wunsch in einem anderen Programm. Unter „Einstellungen › Drucken“ stellst du Slicer und Netzqualität ein und leerst den Zwischenspeicher.
- 🔄 **Geändert:** Dateien, die du mit dieser Version speicherst, lassen sich in älteren Nightly-Versionen nicht mehr öffnen. Ältere Dateien öffnet HalfCube weiterhin und speichert sie im neuen Format.

### Oberfläche & Einstellungen

- ✨ **Neu:** Befehlssuche (Taste S oder Titelleiste) und Ringmenü auf der rechten Maustaste: Beides findet die Befehle der Werkzeugleiste.
- ✨ **Neu:** Bereiche wie Browser, Zeitleiste und Paletten lassen sich verschieben, andocken und in eigene Fenster ziehen. Einstellungen und Layout bleiben beim nächsten Start erhalten.
- ✨ **Neu:** Neue Einstellungsseiten „Tastatur“ und „Linien“: Du belegst die Tasten für jeden Befehl neu (auch mit der Voreinstellung „Fusion-ähnlich“) und stellst Farbe und Stärke der Linien ein.
- 🔄 **Geändert:** Mehr Platz für die 3D-Ansicht: Werkzeugleiste, Zeitleiste und Statusleiste sind schmaler, und die Kontextanzeige der aktiven Komponente ist ein kleines Schild oben links in der Ansicht.
- 🔄 **Geändert:** Tastenbelegung: Umschalt+Buchstabe startet kein Skizzenwerkzeug mehr, und Strg+Umschalt+Y wiederholt nichts mehr. Auf anderen Tastaturbelegungen als QWERTZ gilt der Buchstabe, der auf der Taste steht.
- 🔒 **Sicherheit:** Die Berechnung läuft unter Windows in einer abgeschotteten Umgebung ohne Zugriff auf deine Dateien. Muss HalfCube auf einen schwächeren Schutz ausweichen, zeigt die Statusleiste „Weniger Schutz“ und erklärt es in „Über HalfCube“.

### Installation & Updates

- ✨ **Neu:** Beim Deinstallieren kannst du „Einstellungen auch entfernen“ ankreuzen. Ohne das Häkchen bleiben Projekte und Einstellungen erhalten.

### Allgemein

- 🔧 Mehrere kleine Fehler behoben.

## v2026.11.13.1.8 (α) · 2026-11-29

- ✨ **Neu:** HalfCube ist ein parametrisches CAD-Programm für Windows: Du zeichnest zuerst eine Skizze auf einer Ebene und baust daraus Körper. Jeder Schritt steht in der Zeitleiste und lässt sich später wieder ändern.
- ✨ **Neu:** In der Skizze zeichnest du Linien, Rechtecke und Kreise, legst Maße und Abhängigkeiten fest und siehst sofort, welche Flächen schon voll bestimmt sind und was noch fehlt.
- ✨ **Neu:** Aus einer Skizzenfläche oder einer ebenen Körperfläche extrudierst du einen neuen Körper oder verbindest ihn mit einem bestehenden. Mehrere Ansichten, gespeicherte Kameraansichten, Auswahlwerkzeuge, Durchsichtigkeit und Analysen wie Zebra und Krümmung helfen beim Arbeiten.
- ✨ **Neu:** Entwürfe speicherst du als .hcube-Datei, und neue Nightly-Versionen holt sich HalfCube von selbst. Dies ist eine frühe Vorabversion: Viele Funktionen fehlen noch, und das Dateiformat kann sich noch ändern. Was diese Version kann, zeigt „Was kann HalfCube?“.
