# Was HalfCube kann

[English version](FEATURES.md)

Der Stand der aktuellen Vorabversion: was HalfCube heute wirklich kann. Diese Datei wird aus `funktionen.json` erzeugt und nicht von Hand bearbeitet.

## Skizze

Zeichnen, bemaßen, mit Abhängigkeiten festlegen

- Skizze anlegen – Auf „Skizze“ klicken und eine Ebene wählen: Oben (XY), Vorne (XZ) oder Rechts (YZ), in der Ansicht oder im Browser. Esc bricht die Wahl ab. Die Ansicht dreht sich auf die Ebene.
  - Skizze beenden – Mit „Skizze beenden“ in der Skizzen-Palette oder rechts in der Werkzeugleiste.
  - Skizze später wieder öffnen – Doppelklick auf die Skizze im Browser oder in der Zeitleiste.
- Zeichnen – Ein Werkzeug bleibt eingeschaltet, bis du Esc drückst oder noch einmal auf seinen Knopf klickst. Klicken, klicken oder ziehen geht beides. Während du zeichnest, kannst du Maße direkt tippen; Enter übernimmt, Tab wechselt das Feld, Esc verwirft.
  - Linie – Linienzug: Jeder Klick beendet ein Stück und beginnt das nächste, Esc beendet den Zug. Länge und Winkel lassen sich tippen. (<kbd>L</kbd>)
  - Rechteck – Zwei gegenüberliegende Ecken setzen oder Breite und Höhe tippen. Eine Ecke auf dem Ursprung bindet das Rechteck daran. (<kbd>R</kbd>)
  - Kreis – Mittelpunkt setzen, dann Größe ziehen oder Durchmesser tippen. (<kbd>C</kbd>)
  - Einrasten – Neue Punkte rasten auf vorhandenen Punkten, auf dem Ursprung und auf Linien und Kreisen ein; eine Linie rastet waagerecht und senkrecht ein. Am Raster rastet nichts ein.
  - Zeiger beim Zeichnen – Ein kleines Quadrat mit feinem Kreuz und dem Symbol des Werkzeugs ersetzt den Mauszeiger.
  - Rechtsklick bricht ab – Wie Esc: bricht ab, was noch nicht bestätigt ist (angefangene Linie, offenes Eingabefeld, Maßwert), das Werkzeug bleibt.
- Auswählen, verschieben, löschen – Ohne Werkzeug wählt ein Klick einen Punkt, eine Linie, einen Kreis oder ein Maß; Umschalt fügt hinzu oder nimmt weg. Ziehen verschiebt einen Punkt, eine Linie oder einen Kreis (ein Schritt beim Loslassen, Esc stellt den alten Stand wieder her). Entf löscht die Auswahl. (<kbd>Entf</kbd>)
- Bemaßen – Das Maß ergibt sich aus dem, was du anklickst. Ein Klick ins Leere setzt es, dann tippst du den Wert. (<kbd>D</kbd>)
  - Länge einer Linie
  - Durchmesser eines Kreises
  - Abstand zweier Punkte – Je nach Lage des Maßes der Abstand, der horizontale oder der vertikale Abstand. Der Ursprung zählt als Punkt.
  - Abstand zwischen Punkt, Linie und Kreis – Der kürzeste Abstand, bei einer Linie senkrecht dazu. Zwei parallele Linien: ihr Abstand.
  - Winkel zwischen zwei Linien
  - Referenzmaß – Ist ein Maß schon durch die Skizze festgelegt, zeigt es den gemessenen Wert in Klammern an und bestimmt nichts. Widerspricht ein getippter Wert der Skizze, wird er nicht übernommen; du kannst „Als Referenzmaß anlegen“ oder „Abbrechen“ wählen.
- Abhängigkeiten – Acht Abhängigkeiten in der Gruppe „Abhängigkeiten“ der Werkzeugleiste.
  - Koinzident – Zwei Punkte fallen zusammen (der Ursprung zählt auch).
  - Punkt auf Kurve – Ein Punkt liegt auf einer Linie oder einem Kreis.
  - Horizontal – Eine Linie liegt waagerecht.
  - Vertikal – Eine Linie liegt senkrecht.
  - Parallel – Zwei Linien (oder eine Linie und eine Achse) laufen parallel.
  - Senkrecht – Zwei Linien (oder eine Linie und eine Achse) stehen im rechten Winkel.
  - Gleich – Zwei Linien gleich lang oder zwei Kreise gleich groß.
  - Fest – Ein Punkt, eine Linie oder ein Kreis bleibt, wo er ist.
- Zustand der Skizze
  - Skizzen-Palette – Zeigt den Zustand (leer, unterbestimmt mit Freiheitsgraden, vollständig bestimmt, überbestimmt, nicht lösbar) mit Erklärung. Die Kästchen „Abhängigkeiten“ und „Maße“ blenden deren Symbole ein und aus (Standard: beide ein).
  - Was noch fehlt – Eine aufklappbare Liste nennt, was in der Skizze noch frei beweglich ist, und wie du es festlegst.
  - Geschlossene Flächen hervorheben – Eine vollständig bestimmte, geschlossene Fläche färbt sich (Innenband oder Vollfläche, grün oder blau; Wahl in den Einstellungen unter „Skizze“, Standard: Innenband, grün).
  - Widersprüche erkennen – Eine Änderung, die der Skizze widerspricht, wird nicht übernommen; eine Meldung nennt den Grund und die beteiligten Maße und Abhängigkeiten.

## Körper

Extrudieren, Zeitleiste, Durchsichtigkeit

- Extrudieren – Zieht eine geschlossene Skizzenfläche oder eine ebene Körperfläche in die Höhe. Die Länge startet bei 10 mm, die Vorschau erscheint sofort. Aus einer offenen Skizze heraus beendet E die Skizze und dreht die Ansicht ins 3D. Eine getippte Länge 0 mm erzeugt keinen Schritt. (<kbd>E</kbd>)
  - Fläche wählen – Vorher auswählen (eine Fläche startet sofort) oder im Befehl anklicken; eine andere Fläche anklicken wechselt das Profil. Nicht ebene Flächen werden abgelehnt.
  - Richtung: Eine Seite oder Symmetrisch – Symmetrisch: Der Wert ist die Gesamtdicke, je zur Hälfte auf jeder Seite.
  - Richtung umkehren
  - Abstand – Startet bei 10 mm und ist markiert: eine Zahl tippen ersetzt sie. Oder den Pfeil in der Ansicht ziehen.
  - Ergebnis: Neuer Körper oder Verbinden – Verbinden fügt den Teil mit einem wählbaren Zielkörper zusammen.
  - OK und Abbrechen
  - Extrusion später ändern – Doppelklick auf den Schritt in der Zeitleiste oder auf den Körper im Browser.
  - Verlorene Fläche ersetzen – Hat eine frühere Änderung die Fläche einer Flächen-Extrusion aufgelöst, schlägt der Schritt fehl. Im geöffneten Schritt eine andere ebene Fläche anklicken; OK ist ein Rückgängig-Schritt.
- Zeitleiste – Merkt sich jeden Schritt, alles bleibt änderbar. Ändert sich eine Skizze, rechnet sich der Körper neu.
  - Schritte als Symbolreihe – Ein Plus an der Skizze zeigt die Schritte darin (Linien, Rechtecke, Kreise). Wahl in den Einstellungen unter „Darstellung“: nur Symbole oder Symbole mit Namen (Standard: nur Symbole).
  - Fehlgeschlagene Schritte – Sind markiert, mit dem Grund.
- Durchsichtigkeit von Körpern – Rechtsklick auf einen Körper (Browser oder Ansicht), „Durchsichtigkeit“: Regler und Schnellstufen 0, 25, 50, 75 %, bis 90 % in 5er-Schritten. Standard: 0 % (undurchsichtig). Esc stellt den alten Wert wieder her.

## Ansicht & Navigation

Ansicht bewegen, benannte Ansichten, Auswählen, Analysen

- Die Ansicht bewegen
  - Maus – Mittlere Maustaste ziehen verschiebt, Umschalt dazu dreht, das Mausrad zoomt. Gilt für das Eingabegerät „Maus“; Eingabegerät und Zoomrichtung stellst du in den Einstellungen unter „Navigation“ ein.
  - Touchpad – Zwei Finger wischen dreht, mit Umschalt verschiebt es, Zusammenziehen und Spreizen zoomt. Gilt für das Eingabegerät „Touchpad“ (Einstellungen › Navigation).
  - Ansichtsleiste unten – Knöpfe: Drehen (mit Pfeil für die Art des Drehens), Verschieben, Zoomen, Alles zeigen, Zoom auf Auswahl, dazu das Menü „Darstellung“, der Rasterknopf, die Auswahlknöpfe und die Aufteilung der Ansichten. Drehen, Verschieben und Zoomen gelten, bis du Esc drückst oder noch einmal klickst; gezogen wird mit der linken Maustaste.
  - Art des Drehens – Wahl am Pfeil neben „Drehen“: Frei drehen (in jede Richtung, auch über Kopf) oder Drehen mit fester Hochachse (Z bleibt senkrecht, der Horizont waagrecht). Das Drehen kann um den Punkt unter dem Mauszeiger kreisen. Startwerte in den Einstellungen unter „Navigation“: feste Hochachse, Drehen um den Mauszeiger ein.
- Achsen-Navigator – Klick auf ein Achsenende richtet die Ansicht aus (Oben, Unten, Vorne, Hinten, Rechts, Links), ein zweiter Klick zeigt die Gegenseite, Ziehen dreht. Pfeile drehen um 90° oder kippen.
- Startansicht (Home) – Zeigt alles isometrisch; über das Menü (Rechtsklick auf den Knopf oder Pfeil) lässt sich die aktuelle Ansicht als Startansicht des Dokuments festlegen und auf Isometrisch zurücksetzen. Standard: Isometrisch.
- Darstellung – Menü „Darstellung“ und Rasterknopf in der Ansichtsleiste. Sie schalten nur das offene Fenster um; die Startwerte für neue Fenster stehen in den Einstellungen unter „3D-Ansicht“.
  - Darstellungsarten – Wahl: Schattiert · Schattiert mit verdeckten Kanten · Schattiert mit sichtbaren Kanten · Drahtgitter · Drahtgitter mit verdeckten Kanten · Drahtgitter, nur sichtbare Kanten · Start: Schattiert mit sichtbaren Kanten.
  - Raster – Wahl: Ein, Aus (Knopf in der Ansichtsleiste, ein Klick schaltet um) · Start: Ein.
  - Perspektivisch oder Orthografisch – Wahl im Menü „Darstellung“ · Start: Perspektivisch.
- Mehrere Ansichten – Aufteilung der Ansicht in bis zu vier Fenster, jedes mit eigener Kamera: eine, zwei nebeneinander, zwei übereinander, drei oder vier. Jedes Fenster hat eine Kopfzeile mit dem Namen als Menü (Perspektive, Oben, Vorne, Rechts, Links, Hinten, Unten, Orthografisch). Doppelklick auf den Namen zeigt eine Ansicht allein. Oben, Vorne und Rechts lassen sich koppeln: gemeinsam verschieben und zoomen. Solange eine Skizze offen ist, bleibt die Aufteilung, wie sie ist. Standard: eine Ansicht, Oben, Vorne und Rechts gekoppelt.
- Benannte Ansichten – Im Browser unter „Ansichten“: Das Plus speichert die aktuelle Kamera auf der nächsten freien Taste (1 bis 9, dann 0). Die Taste steht als kleine Tastenkappe neben dem Namen. Die Zifferntaste springt zur Ansicht, Strg + Ziffer speichert die aktuelle Kamera dort. Eine Zeile ist hervorgehoben, wenn die Kamera auf ihrer Ansicht steht. Sind alle zehn Tasten vergeben, entsteht die Ansicht ohne Taste (bis zu 100 pro Dokument). (<kbd>1–0</kbd>)
  - Umbenennen (<kbd>F2</kbd>)
  - Mit aktueller Kamera aktualisieren
  - Taste zuweisen oder entfernen
  - Löschen (Strg + Z holt sie zurück) (<kbd>Entf</kbd>)
- Auswählen in der Ansicht
  - Auswahlart – Fenster (links nach rechts: nur Umschlossenes, rechts nach links: auch Berührtes), Freihand (im oder gegen den Uhrzeigersinn, ebenso) und Malen (alles, was der Pinsel berührt; Größe mit [ und ]: Radius 4 bis 40 Pixel, Standard 10). W wechselt die Art. Standard: Fenster. Wahl im Menü des Auswahlknopfs in der Ansichtsleiste. (<kbd>W</kbd>)
  - Auswahlfilter – Legt fest, was auswählbar ist. Fünf Filter: Komponente, Körper, Fläche, Kante, Skizze und Konstruktion. Standard: alle ein; „Alle Filter einschalten“ stellt das wieder her. Das Menü steht am Filterknopf in der Ansichtsleiste. (<kbd>Umschalt+F</kbd>)
  - Durch auswählen – Wählt auch Teile hinter anderen. Knopf in der Ansichtsleiste. Standard: aus. (<kbd>Umschalt+X</kbd>)
  - Verdeckte Treffer durchblättern – Alt + Mausrad oder die Pfeile am Zähler wechseln zwischen den Treffern unter dem Zeiger.
- Ursprung ein- und ausblenden – Ursprungspunkt, drei Ursprungsebenen und drei Achsen; ein Auge im Browser blendet den Ursprung, jede Ebene und jede Achse einzeln aus. Beim Anlegen einer Skizze lässt sich die Ebene auch in der Ansicht anklicken. Standard: alles sichtbar.
- Analysen – Menü „Analyse“ in der Gruppe „Prüfen“. Jede Analyse ist ein Eintrag im Browser unter „Analysen“ (Auge, Umbenennen, Löschen), ihre Einstellungen stehen darunter, eine Farbleiste unten links in der Ansicht. Ein Dokument fasst bis zu 200 Analysen, ein Name bis zu 80 Zeichen. Pro Körper färbt nur eine Analyse zugleich; eine neue blendet die andere aus.
  - Zebra – Streifen zeigen, wie glatt Flächen ineinander übergehen. Ziel: die Komponente, Alle oder gewählte Flächen (Standard: die Komponente). Richtung: Waagerecht, Senkrecht, Schräg (Standard: Waagerecht). Abstand: 6°, 10°, 14°, 20°, 28° (Standard: 14°). Fest an: Umgebung, Ansicht (Standard: Umgebung). Genauigkeit: Fein, Sehr fein (Standard: Fein). Kanten zeigen: Ein, Aus (Standard: Ein).
  - Krümmungskarte – Färbt Flächen nach der Krümmung. Ziel wie beim Zebra. Art: Gauß, Mittlere, Maximale (Standard: Mittlere). Bereich: Automatisch oder Fest mit eigenen Grenzen von und bis (Standard: Automatisch; Fest startet bei −0,1 bis 0,1, bei Gauß bei −0,01 bis 0,01). Genauigkeit: Fein, Sehr fein (Standard: Fein). Kanten zeigen: Ein, Aus (Standard: Ein).
  - Krümmungskamm – Zähne an Kanten und Skizzenkurven zeigen den Verlauf der Krümmung. Zeigen an: Kante, Kurve oder ganze Skizze. Zähne: 30, 60, 100, 160, 260 (Standard: 100). Länge: ×10, ×20, ×40, ×80, ×160 (Standard: ×20). Hüllkurve zeigen: Ein, Aus (Standard: Ein). Seite: Außen, Innen (Standard: Außen).

## Oberfläche & Einstellungen

Browser, Werkzeugleiste, Einstellungen, Über HalfCube

- Willkommen-Bildschirm – Beim Start drei Seiten: eine kurze Vorstellung, was die Vorabversion kann (sechs Bereiche zum Anklicken) und die Wahl „Neues Projekt“ oder „Projekt öffnen“; „Beim nächsten Start nicht mehr anzeigen“ (Kästchen, Standard: aus).
- Was kann HalfCube? – Diese Übersicht im Programm: links die sechs Bereiche mit der Zahl ihrer Einträge, rechts die Einträge mit Tastenkürzeln. Das Suchfeld zeigt die Treffer je Bereich. Erreichbar von der zweiten Seite des Willkommen-Bildschirms und über „Was kann HalfCube?“ in „Über HalfCube“. Esc schließt.
- Browser – Baum links mit Ursprung, Skizzen, Körpern, Analysen, Ansichten und Dokumenteinstellungen (Einheiten). Pfeiltasten bewegen, Rechts und Links klappen auf und zu, Enter öffnet, V schaltet das Auge.
- Werkzeugleiste mit Reitern – Reiter „Körper“ (Erstellen, Prüfen) und „Skizze“ (Zeichnen, Bemaßen, Abhängigkeiten).
- Rückgängig und Wiederholen – Knöpfe in der Titelleiste und Tastenkürzel; Strg+Umschalt+Z wiederholt ebenfalls. (<kbd>Strg+Z</kbd>, <kbd>Strg+Y</kbd>)
- Einstellungen – Alle Einstellungen stehen nur im Einstellungsfenster (Knopf „Einstellungen“ in der Titelleiste), nie in der Arbeitsfläche. Sechs Seiten: Darstellung, 3D-Ansicht, Grafik, Navigation, Skizze, Updates. Eine Wahl gilt sofort und wird gespeichert, es gibt keinen Speichern-Knopf. Zu jeder Einstellung stehen die Wahl und der Standardwert; „Startwert“ heißt: gilt für neue Fenster, die Ansichtsleiste schaltet nur das offene Fenster um.
  - Darstellung: Farbthema – Wahl: Präzision, Skizze → Körper, Graphit, Blaupause, Hoher Kontrast, Farbsicher, Dämmerung (die Liste zeigt je drei Farbmuster) · Standard: Präzision. Jedes Thema gibt es hell und dunkel.
  - Darstellung: Hell oder dunkel – Wahl: Hell, Dunkel · Standard: beim ersten Start die Wahl aus dem Installationsprogramm, sonst die Einstellung des Systems.
  - Darstellung: Sprache – Wahl: Deutsch, English · Standard: beim ersten Start die Sprache aus dem Installationsprogramm, sonst die Systemsprache (Deutsch, wenn sie Deutsch ist, sonst Englisch).
  - Darstellung: Zeitleiste – Wahl: Nur Symbole, Mit Namen · Standard: Nur Symbole.
  - Darstellung: Beschriftung der Achsen – Wahl: Ansichtsbuchstaben (O, H, R; englisch T, Bk, R), X, Y, Z · Standard: Ansichtsbuchstaben. Gilt für den Achsen-Navigator und die Ursprungsachsen.
  - 3D-Ansicht: Darstellung der Körper – Wahl: Schattiert, Schattiert mit verdeckten Kanten, Schattiert mit sichtbaren Kanten, Drahtgitter, Drahtgitter mit verdeckten Kanten, Drahtgitter nur sichtbare Kanten · Standard: Schattiert mit sichtbaren Kanten. Startwert für neue Fenster und den nächsten Start; das Menü der Ansichtsleiste schaltet nur das offene Fenster um.
  - 3D-Ansicht: Projektion – Wahl: Perspektivisch, Orthografisch · Standard: Perspektivisch. Startwert wie oben.
  - 3D-Ansicht: Raster – Wahl: Ein, Aus · Standard: Ein. Startwert wie oben.
  - Navigation: Eingabegerät – Wahl: Maus (mittlere Maustaste verschiebt, Umschalt dazu dreht, Mausrad zoomt), Touchpad (zwei Finger drehen, mit Umschalt verschieben, Zusammenziehen und Spreizen zoomt) · Standard: Maus. Gilt sofort.
  - Navigation: Drehen um den Punkt unter dem Mauszeiger – Wahl: Ein (das Drehen kreist um die Stelle des Körpers, auf die du beim Anfassen zeigst), Aus (um die Mitte der Ansicht) · Standard: Ein. Gilt sofort.
  - Navigation: Art des Drehens – Wahl: Frei drehen, Drehen mit fester Hochachse · Standard: Drehen mit fester Hochachse. Startwert für neue Fenster; die Ansichtsleiste schaltet nur das offene Fenster um.
  - Navigation: Zoomrichtung des Mausrads – Wahl: Mausrad nach unten: herauszoomen, Mausrad nach unten: hineinzoomen · Standard: Mausrad nach unten: herauszoomen.
  - Skizze: Geschlossene Flächen hervorheben – Wahl: Innenband, Vollfläche · Standard: Innenband. Gilt für das Skizzieren, sobald eine Skizze offen ist.
  - Skizze: Farbe für vollständig bestimmt – Wahl: Grün, Blau · Standard: Grün.
  - Skizze: Eingabefelder – Wahl: Maßlinie (der Wert sitzt auf einer Maßlinie), Etikett (ein Feld mit dünner Hilfslinie) · Standard: Maßlinie. Gilt für Werte, die du beim Zeichnen oder Bemaßen tippst.
  - Grafik: Qualitätsstufe – Wahl: Standard, Hoch, Maximal, Benutzerdefiniert · Standard: Hoch. Standard: Tonkurve und Bodenschatten, ohne Umgebungslicht. Hoch: dazu Umgebungslicht, schärferer Schatten, Umgebungsverdeckung. Maximal: dazu doppelte Render-Auflösung und der schärfste Schatten. Ändert sich eine einzelne Option, wird die Wahl „Benutzerdefiniert“; „Auf Stufe zurücksetzen“ geht zur Ausgangsstufe zurück. Wirkt sofort auf die offene 3D-Ansicht.
  - Grafik: Tonkurve für Lichter – Wahl: Ein, Aus · Standard: Ein (Stufen Standard / Hoch / Maximal: Ein / Ein / Ein).
  - Grafik: Umgebungslicht – Wahl: Ein, Aus · Standard: Ein (Stufen Standard / Hoch / Maximal: Aus / Ein / Ein).
  - Grafik: Bodenschatten – Wahl: Ein, Aus · Standard: Ein (Stufen Standard / Hoch / Maximal: Ein / Ein / Ein).
  - Grafik: Schärfe des Schattens – Wahl: 1024 px, 2048 px, 4096 px · Standard: 2048 px (Stufen Standard / Hoch / Maximal: 1024 px / 2048 px / 4096 px). Nur mit eingeschaltetem Bodenschatten.
  - Grafik: Render-Auflösung – Wahl: Normal (×1), Doppelt (×2) · Standard: Normal (×1) (Stufen Standard / Hoch / Maximal: Normal (×1) / Normal (×1) / Doppelt (×2)).
  - Grafik: Glättung im Ruhebild – Wahl: Aus, 16 Abtastwerte, 32 Abtastwerte, 64 Abtastwerte · Standard: 32 Abtastwerte (Stufen Standard / Hoch / Maximal: 16 Abtastwerte / 32 Abtastwerte / 32 Abtastwerte). Wirkt, wenn die Ansicht stillsteht.
  - Grafik: Umgebungsverdeckung – Wahl: Ein, Aus · Standard: Ein (Stufen Standard / Hoch / Maximal: Aus / Ein / Ein). Wirkt, wenn die Ansicht stillsteht.
  - Grafik: Spiegelungen – Wahl: Ein, Aus · Standard: Aus (Stufen Standard / Hoch / Maximal: Aus / Aus / Aus). Wirkt, wenn die Ansicht stillsteht.
  - Grafik: Darstellungsgenauigkeit – Wahl: Normal, Fein, Sehr fein · Standard: Normal. Bestimmt, wie fein gekrümmte Flächen und Kanten in Dreiecke zerlegt werden. Das Modell selbst, seine Prüfung und sein Volumen bleiben gleich. Eine Änderung rechnet das Modell sofort neu; die Qualitätsstufen ändern die Genauigkeit nicht.
  - Updates: Nach Updates suchen – Wahl: Bei jedem Start, Einmal am Tag, Einmal pro Woche, Nur von Hand · Standard: Bei jedem Start. „Jetzt nach Updates suchen“ geht immer.
  - Updates: Kanal und Version – Zeigt den Kanal (bei der Installation festgelegt, nicht änderbar), die installierte Version, den Knopf „Jetzt nach Updates suchen“ mit der Zeit der letzten Prüfung und „Was ist neu“. Ein Programm, das nicht installiert läuft (Entwicklungsversion, portable Kopie), sucht nicht nach Updates und sagt das.
- Über HalfCube – Version mit Kanal, Frühphase-Hinweis, Lizenz mit Lizenztext, Link zum Quelltext, alle eingebauten Bausteine mit Lizenz und Suche, Version kopieren, Links „Was ist neu anzeigen“ und „Was kann HalfCube?“.

## Installation & Updates

Installation, Updates, Was ist neu

- Installationsprogramm – Eigenes Fenster mit den Schritten Willkommen, Lizenz, Ort, Installieren, Fertig. Installiert für den angemeldeten Benutzer, ohne Administratorrechte. Deutsch und Englisch, hell und dunkel umschaltbar. Dasselbe Programm deinstalliert HalfCube wieder.
- Nach Updates suchen – In „Über HalfCube“ und in den Einstellungen unter „Updates“: von Hand oder automatisch bei jedem Start (Standard), einmal am Tag, einmal pro Woche oder nur von Hand. Ein Punkt am Info-Symbol in der Titelleiste zeigt ein Update an.
- Update laden und installieren – Ein gefundenes Update lädt sich im Hintergrund, die Prüfsumme wird geprüft. Installiert wird erst nach „Jetzt neu starten“ oder beim Beenden („Beim Beenden installieren“). Hast du ungespeicherte Arbeit, warnt das Programm vorher. Fehler zeigen eine Meldung mit Code und „Erneut versuchen“.
- Was ist neu – Öffnet sich nach einem Update von selbst und zeigt nur die Neuerungen der neuen Version, gegliedert nach Bereichen. „Alle Änderungen anzeigen“ zeigt alle Versionen des Kanals.

## Allgemein

Dateien, Einheiten, robuste Engine, klare Fehlermeldungen

- Dateien – Das Dateimenü bietet Neu, Öffnen…, Speichern und Speichern unter…; ein Punkt am Reiter zeigt ungespeicherte Änderungen. Gespeichert wird in einer Projektdatei (.hcube) mit der ganzen Zeitleiste, sodass alles änderbar bleibt. (<kbd>Strg+N</kbd>, <kbd>Strg+O</kbd>, <kbd>Strg+S</kbd>, <kbd>Strg+Umschalt+S</kbd>)
  - Nachfrage beim Beenden – Bei ungespeicherten Änderungen: Speichern, Nicht speichern oder Abbrechen.
  - Automatische Sicherung und Wiederherstellung – Wurde das Programm nicht ordnungsgemäß beendet, bietet es beim nächsten Start die Wiederherstellung an.
  - Schutz vor doppeltem Öffnen – Ist eine Datei schon in einer anderen Sitzung offen, zeigt das Programm wer und seit wann, und lässt dich entscheiden.
  - Sicheres Öffnen – Beschädigte, zu große, fremde oder aus einer neueren Version stammende Dateien werden mit verständlicher Erklärung abgelehnt, ohne etwas zu ändern.
- Einheiten – Pro Dokument im Browser unter „Dokumenteinstellungen“, Zeile „Einheiten“ (zugeklappt zeigt der Knoten die Einheit als Kürzel). Wahl: Millimeter (mm), Zentimeter (cm), Meter (m), Zoll (in), Fuß (ft) · Standard: Millimeter. Das ist die einzige Dokumenteinstellung; sie bestimmt, was eine Länge ohne Einheit bedeutet und wie Längen angezeigt werden. Die Änderung ist ein Schritt für Rückgängig; gespeichert bleibt alles in Millimetern. Beim Tippen geht auch eine Einheit hinter der Zahl: mm, cm, m, in oder ", ft oder ', bei Winkeln ° oder deg (Standard: Grad) oder rad. Längen und Koordinaten gehen bis 500 m; ein größerer Wert wird mit Hinweis abgelehnt.
- Robuste Engine – Die Berechnung läuft in einem eigenen Prozess. Stürzt er ab oder antwortet nicht mehr, startet er von selbst neu und deine Eingaben bleiben erhalten.
- Verständliche Fehlermeldungen – Jede Meldung nennt den Grund, was unverändert blieb und was du tun kannst; die technischen Details lassen sich anzeigen und kopieren.
