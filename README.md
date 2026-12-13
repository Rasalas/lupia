<img src="assets/icon.svg" width="64" height="64" alt="">

# Lupia

**Dateien ansehen, Ordner durchblättern und PDFs bearbeiten. Alles lokal, ohne Konto oder Upload.**

Lupia läuft im Browser und als Desktop-App für macOS, Windows und Linux. Deine Dateien bleiben auf deinem Gerät.

**[Im Browser öffnen](https://rasalas.github.io/lupia/)** · [Desktop-App herunterladen](https://github.com/Rasalas/lupia/releases/latest) · [Screenshots](#einblicke) · [Demo-Video (MP4)](docs/media/demo.mp4)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/dark.png">
  <img src="docs/media/hero.png" alt="Ein Angebot in Lupia mit markierter Überschrift, Freigabenotiz, Pfeil und Unterschrift. Links stehen die vier Seiten des Dokuments.">
</picture>

## Neu in Version 0.5.7

**Automatische Updates für die Desktop-App.** Installiere 0.5.7 einmal manuell. Ab dann kann Lupia neue Versionen im Hintergrund laden und nach deiner Bestätigung beim nächsten Start installieren. Unter **Einstellungen → Allgemein** lassen sich die Suche, der Download und der Beta-Kanal getrennt einstellen.

## Neu in Version 0.5.6

- **Tabellen** haben eine einheitliche Filterleiste. Das × oder die Esc-Taste leert den Suchtext. Sortierung und Spaltenfilter bleiben erhalten. Am Tabellensymbol erkennst du, welche Zeilen als Überschrift verwendet werden.

- **Digitale Signaturen** zeigen jetzt die Zertifikatskette, den Gültigkeitszeitraum und verfügbare Sperrinformationen. In der Desktop-App kannst du fehlende Sperrauskünfte beim angezeigten Dienst einzeln anfordern.
- **Mehr → Digitale Signaturen → Lokal prüfen** wertet in der Desktop-App die europäischen Vertrauenslisten, Siegel und Zeitstempel aus. Beim ersten Mal lädst du die Listen per Klick. Die PDF bleibt auf deinem Gerät. Wenn ausreichende Daten vorliegen, kannst du den Prüfbericht als XML sichern. Die technische Prüfung ist kein qualifizierter Validierungsdienst.
- **Keine zusätzliche Installation** von Java oder Python nötig. Auf dem Mac läuft das Prüfmodul nativ auf Apple Silicon und Intel.

## Neu in Version 0.5.4

- **Digitale Signaturen** prüft Lupia beim Öffnen. Vergleiche den SHA-256-Fingerabdruck über einen unabhängigen Kontakt, bevor du ein Zertifikat bestätigst. Bei einem anderen Zertifikat unter demselben Namen, einem abgelehnten Zertifikat, späteren Änderungen oder einer fehlgeschlagenen Prüfung erscheint ein Hinweis.
- Die folgenden Verbesserungen aus dem Zwischenstand 0.5.3 sind in diesem Update enthalten.

- **Passwort für dieses Fenster merken** ist bei geschützten PDFs freiwillig und zunächst ausgeschaltet. Nur eine bytegleiche Datei wird beim erneuten Öffnen automatisch entsperrt. Unter **Einstellungen → Allgemein** kannst du die Passwörter sofort vergessen. Bereits geöffnete Dokumente bleiben entsperrt. Beim Schließen oder Neuladen des Fensters endet die Speicherung. Neue Entwürfe mit entschlüsselten PDFs bleiben im Arbeitsspeicher. Sichere Änderungen vor dem Schließen selbst und vergib bei Bedarf ein Passwort für die Kopie.
- **Einstellungen → Dateitypen** zeigt unter macOS und Linux die aktuelle Standard-App für unterstützte Formate. Du kannst Lupia einzeln für die gewünschten Dateitypen auswählen. In Windows öffnest du dort die Systemeinstellungen für Standard-Apps.
- **PDF erstellen** über **Leeres Dokument**, aus mehreren Bildern oder direkt in der Dateivorschau über **Mehr → Als PDF sichern** (⌘S oder Strg+S). Für E-Mails mit ausgewählten Anhängen nutze die Druckvorschau. DOCX und ODT liefern den Text, EPUB das aktuelle Kapitel und Videos das aktuelle Bild. Bei XLSX und ODS kannst du die aktuelle Tabelle mit ihren Filtern oder alle sichtbaren Blätter mit den gespeicherten Werten als eine PDF sichern. Das ursprüngliche Office-Layout und Diagramme werden dabei nicht übernommen.
- **Unterschriften** behalten beim Einsetzen die zum Schriftzug passende Strichstärke, unabhängig vom zuletzt benutzten Zeichenwerkzeug.

## Neu in Version 0.5.2

**PDF Preview heißt jetzt Lupia.** Das neue Symbol zeigt einen Fächer. Du findest die [Web-App](https://rasalas.github.io/lupia/) und das [Repository](https://github.com/Rasalas/lupia) jetzt unter dem neuen Namen. Bereits mit PDF Preview erstellte Markierungen und Kommentare lassen sich in Lupia weiter bearbeiten.

Auf dem Mac heißt die App jetzt `Lupia.app`. Wenn du unter Windows die MSI-Version von PDF Preview installiert hast, wähle für das Upgrade wieder die MSI-Datei.

## Neu in Version 0.5.1

- **Sprache und Darstellung** lassen sich unabhängig vom System wählen. Die App ist auf Deutsch und Englisch verfügbar und folgt auf Wunsch dem hellen oder dunklen Systemdesign.
- **Durchsuchbare PDF sichern** legt nach der Texterkennung eine Kopie mit Textebene an. Beim erneuten Öffnen im selben Fenster verwendet die App die letzten Ergebnisse für unveränderte Scans und Bilder wieder. Der Zwischenspeicher hält bis zu 128 Seiten im Arbeitsspeicher, schließt verschlüsselte PDFs aus und wird beim Schließen des Fensters geleert.
- **Befehl suchen** mit ⌘⇧P oder Strg+Umschalt+P. Suche beispielsweise nach „vergleichen“, öffne eine zweite PDF und wechsle zwischen der Gegenüberstellung und einer Ansicht der Bildunterschiede. Der Vergleich ordnet Seiten anhand ihrer Nummer zu.
- **Erkannten Text korrigieren** bearbeitet einzelne erkannte Wörter. Die Korrektur lässt sich widerrufen und mit dem durchsuchbaren PDF sichern. Sie ändert keine gedruckten Buchstaben im Bild.
- **Druckvorschau** mit fortlaufenden Seiten, Rändern, Papierformaten und auswählbaren Mailanhängen. Für die vollständige, unveränderte ZUGFeRD-Rechnung bleibt bei Originalpapier auch in der gesicherten PDF-Kopie die eingebettete XML erhalten.
- **Testen** mit den [Beispieldaten](Beispieldaten). Rückmeldungen bitte mit Betriebssystem und Dateityp [als Issue](https://github.com/Rasalas/lupia/issues) einreichen. Private Dokumente bitte weglassen.
- Die App prüft auf Wunsch auf neue stabile Versionen. Die Installation erfolgt manuell. Die Desktop-Pakete sind nicht vom Herausgeber signiert oder von Apple notarisiert.

## Schnellstart

Unter **Einstellungen → Allgemein** wählst du die Sprache und das Erscheinungsbild. Mit „System“ verwendet die App bei deutscher Systemsprache Deutsch, sonst Englisch. Du kannst Deutsch oder Englisch sowie Hell oder Dunkel unabhängig voneinander festlegen. Die Auswahl wird auf diesem Gerät gespeichert. Deine Dokumente und die Druckfarben bleiben unverändert.

Die Einstellungen erreichst du auf der Startseite über das Zahnrad oben rechts und im geöffneten Dokument über das Dreipunktmenü. Die Tastenkombination ist ⌘, auf macOS und Strg+, auf Windows und Linux.

Öffne eine PDF mit ⌘O oder ziehe sie ins Fenster. Markiere Text und wähle direkt an der Auswahl „Hervorheben“ oder „Schwärzen“. „Bearbeiten“ öffnet die Leiste zum Zeichnen, Unterschreiben und Schwärzen. Halte beim Zeichnen einer Form ⇧ gedrückt für Quadrate, Kreise und Linien oder Pfeile in 45°-Schritten. Auf kleinen Bildschirmen öffnet der Stift die Leiste. Die Prozentanzeige bündelt die Zoomstufen, „Mehr“ enthält unter anderem Drucken und Texterkennung. Über „Datei hinzufügen“ lassen sich weitere Seiten anhängen. Erst „Sichern“ auf dem Desktop schreibt Änderungen in die Originaldatei. Über den Pfeil daneben kannst du eine Kopie sichern.

### Ordner und Schnellansicht

Zum Ausprobieren den Ordner [Beispieldaten](Beispieldaten) öffnen. [Hier starten](Beispieldaten/00%20Hier%20starten.md) führt durch die Beispiele. Das Haussymbol oben links bringt dich zur Startseite. Mit ⌘O oder Strg+O öffnest du eine andere Datei. Unter macOS kannst du im selben Dialog einen Ordner wählen. Für zusätzliche Seiten im aktuellen Dokument verwende **Dateien einfügen …**.

Öffne in der Desktop-App ein Bild und blättere mit ← und → durch die Bilder im selben Ordner. „Alle Dateien“ schließt alle weiteren unterstützten Dateitypen ein. Links zeigt **Dateien** den Ordner mit Dateinamen und Miniaturen. **Seiten** zeigt die nummerierten Seiten des aktuellen Dokuments und die Werkzeuge zum Sortieren und Bearbeiten. In schmalen Fenstern öffnet der Knopf links oben diese Leiste. Unter macOS wählst du über „Öffnen …“ Dateien und Ordner im selben Dialog. Im Browser, unter Windows und unter Linux findest du „Ordner öffnen …“ am Pfeil neben „Öffnen …“. Ein geöffneter Ordner startet mit allen unterstützten Dateien. Unterordner werden ausgelassen. Für ein gemeinsames Dokument mehrere Bilder oder PDFs auf das leere Fenster ziehen.

- Die Bildvorschau unterstützt unter anderem AVIF, HEIC, WebP, JPEG, PNG, GIF, TIFF und SVG. Animierte Bilder werden als Standbild geöffnet.
- **Bearbeiten → Bild anpassen** (⌘K oder Strg+K) öffnet bei einem einzelnen Bild den Zuschnitt. Lege ein Seitenverhältnis fest oder ziehe den Rahmen frei. Mit „An Kante ausrichten“ ziehst du eine Linie über den schiefen Horizont oder entlang einer senkrechten Kante. Passe Perspektive, Licht und Farbe an und vergleiche mit dem Original. Du kannst einzelne Bereiche weichzeichnen oder verpixeln. Für vertrauliche Daten verwende „Schwärzen“.
- **Übernehmen** lässt die Originaldatei unangetastet. Vorhandene Markierungen werden Teil des Bildes, Kommentare entfallen. „Widerrufen“ stellt sie wieder her. Der lokale Entwurf enthält die Ausgangsdaten zum Nachjustieren. Große Bilder werden für die Bearbeitung auf höchstens 8192 Pixel pro Seite und rund 16,8 Megapixel verkleinert. Für einzelne Bilder schlägt die App JPEG, PNG oder bei verfügbarer Kodierung WebP im Originalformat vor. Für andere Bildformate ist PNG voreingestellt. Bei geschwärzten Bildern bleibt PDF für die durchsuchbare Textebene voreingestellt.
- Videos wie MP4, MOV und WebM sowie Audiodateien wie MP3, WAV, FLAC und M4A nutzen die verfügbaren Codecs der Webansicht und des Betriebssystems. Videos zeigen ein Standbild, Musik zeigt das eingebettete Cover, sofern vorhanden. Ohne Cover dreht sich eine Schallplatte. Der Tonarm wandert mit der Wiedergabeposition nach innen. Mit dem Lesezeichen setzt du Zeitmarken und kannst sie kommentieren. Ein Klick auf eine Marke springt dorthin. Die geöffnete Datei startet automatisch, soweit das System es erlaubt. Nach einer Pause bleiben weitere Dateien beim Blättern stumm und angehalten, bis du wieder auf Play drückst. ← und → wechseln weiter die Datei. Die Leertaste pausiert und startet. ⇧ mit ← oder → springt fünf Sekunden, Alt mit ← oder → zehn. Horizontales Wischen spult. Komma und Punkt gehen im Video ein Bild zurück oder vor. Bei variabler Bildrate sind diese Schritte Näherungen.
- In den **Wiedergabeeinstellungen** kannst du das Tempo von 0,5× bis 2× ändern. Bei Videos lassen sich lokale Untertitel als SRT oder WebVTT bis 5 MiB laden. Eingebettete Untertitel und alternative Tonspuren stehen zur Auswahl, wenn der Player sie bereitstellt. Die Einstellungen gelten nur für die Wiedergabe.
- **Text aus Videos kopieren** geht direkt im pausierten Bild. Nach einer kurzen Pause erkennt die App eingeblendeten Text lokal. Ziehe über die Wörter und drücke ⌘C oder Strg+C. Beim Spulen und Weiterspielen verschwindet die Textebene. Sie wird nicht gespeichert.
- **Einfügen und Ablegen** funktioniert auch ohne Datei. Füge mit ⌘V oder Strg+V Text oder Bilder ein. Bei Text schlägt die App ein Format vor, etwa Markdown, JSON, HTML, SQL oder CSV. Die Auswahl oben ändert die Darstellung und behält den Text. In Eingabefeldern bleibt Einfügen eine normale Texteingabe. Bilder lassen sich auch als weitere Seiten an offene Dokumente anhängen.
- **E-Mails** im Format EML oder Outlook MSG zeigen den Betreff, die Beteiligten, das Datum und den Nachrichtentext. Klicke auf den Dateinamen eines unterstützten Anhangs, um ihn direkt zu öffnen. Auch angehängte E-Mails können wieder Anhänge enthalten. Der Pfeil führt eine Ebene zurück. Ein geöffnetes PDF lässt sich separat drucken. Der Downloadknopf sichert den Anhang. Bei HTML-Mails wechselt **Lesen und markieren** zur Textansicht. HTML ist isoliert. Externe Bilder und Skripte bleiben gesperrt. Eingebettete Rasterbilder können über ihre Content-ID angezeigt werden. Die Vorschau liest Nachrichten bis 64 MiB mit Text- oder HTML-Inhalt. Reine RTF-Nachrichten und verschlüsselte Nachrichten werden nicht entschlüsselt oder konvertiert.
- **3D-Modelle** als STL, 3MF, OBJ, PLY oder GLB lassen sich durch Ziehen drehen, mit dem Mausrad vergrößern und über die Schaltfläche unten wieder einpassen. Für Netze gibt es eine Drahtgitteransicht. Die Vorschau lädt ausschließlich eingebettete Ressourcen und öffnet Modelle bis 96 MiB. Ohne WebGL 2 können einfache Netze mit bis zu 25.000 Dreiecken angezeigt werden.
- Markdown lässt sich formatiert oder als Quelltext lesen. Externe Bilder und Links bleiben inaktiv. Die Textvorschau liest bis zu 2 MiB. Markdown bis 262.144 Zeichen unterstützt aufklappbare YAML-Dokumentinfos und Hinweisblöcke wie `> [!important]`. Nach der Textauswahl erscheinen Kopieren, Hervorheben (H) und Notiz (N). Umschalt+N öffnet die lokal gespeicherten Markierungen und Kommentare. Große Quelltexte erscheinen abschnittsweise. Gedruckt wird der sichtbare Abschnitt.
- CSV und TSV öffnen als sortierbare, durchsuchbare Tabelle mit automatischer Titel- und Kopfzeilenerkennung, bis zu 100 Spalten und 100 Datenzeilen pro Ansicht. Klicke auf den Spaltennamen für aufsteigende und absteigende Sortierung. Ein dritter Klick stellt die Dateireihenfolge wieder her. Über das Filtersymbol lässt sich pro Spalte ein Wert wählen. Die Suche gilt zusätzlich für alle Spalten. Das Codesymbol zeigt die ursprünglichen Daten. Eine fortlaufende erste Indexspalte ersetzt die zusätzliche Nummerierung, auch bei Lücken. Die Kopfzeilenerkennung lässt sich korrigieren.
- JSON, XML und viele Programmiersprachen erhalten Syntaxfarben. Bis zu 1 MiB JSON wird eingerückt. In Umgebungsdateien und bei erkannten Schlüsseln wie `client_secret` werden Werte verdeckt. Ein Klick auf die Punkte zeigt den einzelnen Wert und eine Kopierfunktion. Esc verdeckt ihn wieder. Das ist eine Anzeigehilfe. Ungewöhnliche Namen und Inhalte können sichtbar bleiben. HTML öffnet in einer isolierten Vorschau mit lokalen Stilen, ohne Skripte und externe Ressourcen. Der Quelltext ist separat verfügbar.
- Bei SQL zeigt die Vorschau erkannte `CREATE TABLE`-Definitionen, Schlüssel und bis zu 1.000 Beispielzeilen pro Tabelle aus einfachen `INSERT INTO … VALUES`-Anweisungen. Die ersten 16 MiB werden ausgewertet. Die Tabellen erscheinen als Reiter neben Beziehungen und Quelltext. Symbole in den Spaltenköpfen kennzeichnen Datentypen und Schlüssel. Klicke auf eine Spalte für Details und Verweise zur Zieltabelle. Das Diagramm ist auf 160 Tabellen, 4.800 Spalten und 320 Verweise begrenzt. Die Vorschau führt kein SQL aus und kann dialektspezifische Konstrukte auslassen.
- **Entwürfe** bleiben beim Blättern erhalten. Bei aktiver Wiederherstellung erscheinen bearbeitete Dateien nach einem Neustart einzeln auf der Startseite. Durchblättern und automatische Texterkennung erzeugen keinen Entwurf. Sichere wichtige Änderungen zusätzlich als Datei. Auf dem Desktop lassen sich Dateien und Ordner im Verlauf anheften. „Verlauf leeren“ entfernt auch angeheftete Einträge.
- **DOCX und ODT** zeigen den Absatztext. **XLSX und ODS** öffnen einzelne Blätter als filterbare Tabellen mit gespeicherten Werten. Die Leseansicht vereinfacht das Layout und Zahlenformate. Formeln und Makros werden nicht ausgeführt. ZIP zeigt eine Dateiliste, ICS und VCF zeigen zentrale Termin- und Kontaktdaten.
- Außerhalb der Medienwiedergabe schaltet die Leertaste die Fokusansicht um. Escape beendet sie. Für die Schnellansicht aus dem Dateimanager gibt es [optionale Anbindungen für Windows und Linux](integrations/README.md).

### Lesen, zitieren und drucken

- **Präsentieren** startet PPTX und ODP ab der sichtbaren Folie. Für PDFs und Folien gilt standardmäßig F5 ab Anfang und Umschalt+F5 ab der aktuellen Seite. Die Leiste verschwindet nach zwei Sekunden und erscheint bei Mausbewegung wieder. **L** oder das Punktsymbol schaltet den Laserpointer ein und aus. Während du damit zeigst, blätterst du mit den Pfeiltasten und erreichst die Leiste am unteren Rand. Unten lassen sich automatische Wechsel nach 5, 10, 15 oder 30 Sekunden einstellen. Die Leertaste pausiert den automatischen Wechsel oder blättert im manuellen Modus vor. Esc kehrt zur zuletzt gezeigten Seite zurück. Die vereinfachte Vorschau für PPTX und ODP übernimmt Text, eingebettete PNG- und JPEG-Bilder und einfache Flächen. Layout, Schriftarten und Farben können abweichen. Animationen, Folienmaster und komplexe Diagramme fehlen.
- Auf Bildern, PDFs, in Markdown, Text und im SQL-Diagramm mit zwei Fingern zoomen oder beim Scrollen ⌘ oder Strg gedrückt halten.

- DRM-freie EPUBs öffnen im Lesemodus. Kapitelwahl, Kapitelanzahl und Schriftgröße stehen über dem Text. Die App merkt sich die Schriftgröße pro Buch, wenn die Wiederherstellung aktiv ist. Die App merkt sich die Lesestelle in EPUBs und unveränderten PDF-Seitenfolgen, wenn die Wiederherstellung aktiv ist. Die Schnellansicht schreibt keine Leseposition.
- Über **Mehr → Bild kopieren** oder **Seite als Bild kopieren** gelangt das Bild als PNG in die Zwischenablage. Auf einer freien Stelle ein Rechteck aufziehen und ⌘C oder Strg+C drücken. Beginnt das Ziehen auf einem Wort, wird Text ausgewählt. Mit ⌥ oder Alt lässt sich auch dort ein Bildausschnitt aufziehen. Mit **⌘⇧C** oder **Strg+Umschalt+C** startest du die Bereichsauswahl auch per Tastatur. Bei der Texterkennung leuchten erkannte Wörter einmal blau auf, sofern reduzierte Bewegung ausgeschaltet ist.
- **QR-Codes und Strichcodes** erkennt Lupia in Bildern, PDFs und den ersten 32 eingebetteten Rasterbildern einer HTML-Datei oder E-Mail. Beim ersten Ansehen am Tag läuft eine dezente Welle über den Code, danach leuchten die Ecken kurz auf. Bei reduzierter Bewegung entfällt die Animation. Den Mauszeiger über den Code führen, um seinen Inhalt zu sehen. Ein Klick hält das Fenster zum Kopieren offen. Lange Adressen lassen sich im Hinweis scrollen und werden vollständig kopiert. HTTP- und HTTPS-Links lassen sich mit **Öffnen** im Browser aufrufen.
- Text auswählen und **Notiz** anklicken. Ein Klick auf eine Hervorhebung in PDF, EPUB, Markdown, Text, der Mail-Leseansicht oder einer XML-Rechnung öffnet den Kommentar direkt an der Stelle. Außerhalb von PDFs bleiben Markierungen und Notizen lokal. In CSV und TSV öffnet ein Doppelklick auf eine Zelle die Notiz. Über **Markierte Zeilen** findest du sie auch nach dem Sortieren wieder. Mit dem Häkchen oder einem Klick daneben übernimmst du Änderungen, Esc verwirft sie. **Markierungen und Notizen** durchsucht Zitate und Kommentare und springt zur Seite. Mit **Übernehmen** wird eine Notiz Teil des Dokuments. Die App schreibt diese Hervorhebungen als PDF-Annotationen und liest sie aus normalen, unsignierten PDF-Kopien wieder ein. Geschwärzte Kopien enthalten keine Kommentare.
- **⌘P oder Strg+P** öffnet die Druckvorschau. Scrolle durch die Blätter oder wechsle mit den Pfeiltasten. Wähle alle Seiten, die aktuelle Seite, die Auswahl oder einen Bereich wie `1–3, 5`. **Als PDF sichern …** übernimmt den gezeigten Seitenaufbau. Druckeroptionen wie Kopien, Duplex und Graustufen gelten nur für den Druckauftrag. **⌘S oder Strg+S** sichert bei Texten, E-Mails und Modellen die Druckfassung als PDF.
- Auf macOS und Linux kannst du mit einem eingerichteten CUPS-Drucker direkt drucken. Der Treiber bestimmt, welche Optionen für Duplex, Farbe, Qualität und Papierfach erscheinen. Über die Druckerauswahl erreichst du auf dem Mac auch **Systemdialog …**. Unter Windows und auf Linux ohne CUPS-Drucker öffnet sich die PDF im Systembetrachter.
- Bei EML und MSG kannst du unter **Anhänge** einzelne Dateien oder alle druckbaren Anhänge einbeziehen. Sie folgen in der Reihenfolge der E-Mail. Der Seitenbereich gilt für das gemeinsame Dokument. Anhänge einer angehängten Nachricht werden nicht automatisch mitgedruckt.
- Für Text, Markdown, HTML und Mails entsteht eine A4-Fassung mit auswählbarem Text. Der Druck übernimmt die Struktur und eingebettete Bilder, vereinfacht aber komplexe HTML-Layouts. E-Mails enthalten auch den Kopf und die Namen der Anhänge. Kurze Tabellen bleiben nach Möglichkeit zusammen. Lange Tabellen wiederholen die Kopfzeile und trennen zwischen den Zeilen. Sehr hohe Zellen können über mehrere Seiten laufen. Bei CSV und TSV berücksichtigt der Druck die sortierten und gefilterten Zeilen bis zur Grenze von 90.000 Tabellenzellen, auch wenn gerade nur ein Ausschnitt sichtbar ist. Breite Tabellen werden in Gruppen von acht Spalten aufgeteilt. Die Druckgrenze für Textdateien liegt bei 2 MiB.
- Bei EPUB wird das aktuelle Kapitel gedruckt, bei 3D die aktuelle Perspektive, bei Video ein Standbild und bei Musik das Cover oder die Titelangabe.
- Unter **Einstellungen → Drucken** kannst du Papier, Ausrichtung, eigene Randvorgaben für Bilder und Dokumente und die Randanzeige speichern. Auf dem Mac lässt sich der Systemdialog vorauswählen. Änderungen in der Druckvorschau gelten für den jeweiligen Auftrag.
- **Seitenlayout** bietet Papierformate von A0 bis A7, B4 bis B6, US-Formate, Fotopapier und Umschläge. „Auto“ richtet Einzelblätter passend zum Inhalt aus. Bis zu 16 Bilder oder Seiten lassen sich auf einem Blatt anordnen.
- **Ränder** bietet „Ohne Rand“, 8 mm rundherum, 25 mm links zum Lochen oder 50 mm rechts für Notizen. Bei den beiden letzten Vorlagen bleiben an den übrigen Seiten je 10 mm frei. „Individuell“ erlaubt vier eigene Werte. Beim Duplexdruck werden linke und rechte Ränder auf geraden Ausgabeseiten standardmäßig vertauscht. Das lässt sich abschalten. Die schattierte Randhilfe erscheint nur in der Vorschau. Gedruckte Schnittmarken brauchen mindestens 5 mm Platz. Randloser Druck hängt vom Gerät ab.
- Die **Originalgröße** von Bildern richtet sich nach den Maßangaben der Datei. Ohne Maßangabe schätzt die App mit 96 dpi und begrenzt die lange Seite auf 14,8 cm. Für genaue Maße die Breite in Zentimetern einstellen und in einem nachgeschalteten Druckdialog 100 % wählen. Für mehrere Bilder alle gewünschten Dateien zusammen öffnen.
- Die Desktop-App kann Dateien nach einer Rückfrage in den Papierkorb verschieben. Bearbeitete Dateien bleiben geschützt. Für **Video bearbeiten** benötigt sie lokal FFmpeg und FFprobe mit H.264-Encoder. Das Ergebnis ist eine neue MP4. Abdeckungen sind ortsfest und gelten für die gesamte Laufzeit. Die Tonspur lässt sich beibehalten, stummschalten oder durch eine Mikrofonaufnahme bis 16 MiB ersetzen.

### Digitale Signaturen

**Mehr → Digitale Signaturen** erstellt mit einem eigenen PKCS#12-Zertifikat samt privatem Schlüssel eine signierte PDF-Kopie. Sichtbar gezeichnete Unterschriften sind davon unabhängig. Die Prüfung umfasst die signierten Daten und erkennt spätere Änderungen. Bei einer unveränderten signierten PDF ohne Exportoptionen bleibt der ursprüngliche Inhalt erhalten.

**Basisprüfung der Zertifikatskette.** Lupia prüft beim Öffnen die Gültigkeitszeiträume und die Kette mit den in der PDF enthaltenen Zertifikaten. Die Desktop-App gleicht sie mit den lokal verfügbaren Systemstämmen ab. In der App und im Browser kannst du unter **Eigenes Stammzertifikat** einen unabhängig geprüften öffentlichen CA-Stamm für das aktuelle Fenster auswählen. Ein in der PDF enthaltener Stamm allein begründet kein Vertrauen. Die Prüfung bezieht sich auf den aktuellen Zeitpunkt. Sie bestätigt weder die Identität noch eine qualifizierte elektronische Signatur oder einen vertrauenswürdigen Signaturzeitpunkt.

**Sperrstatus.** Lupia prüft eingebettete OCSP-Antworten und vollständige direkte Sperrlisten auf Zuordnung, Unterschrift und Aktualität. Ohne einen brauchbaren Nachweis bleibt der Status unbekannt. Die Desktop-App bietet bei einer Kette zu einem lokalen oder eigenen Stamm je nach Zertifikat **Sperrstatus online prüfen** an. Erst der Klick auf den jeweiligen Abrufknopf kontaktiert die angezeigte Adresse. Bei OCSP gehen die Zertifikatsseriennummer und Prüfwerte des Ausstellers an den Dienst. Beim Abruf einer Sperrliste wird keine Seriennummer hinzugefügt. Der Dienst sieht deine IP-Adresse. Auch unverschlüsselte HTTP-Adressen sind möglich und werden gekennzeichnet. Die PDF und private Schlüssel bleiben lokal. Geprüfte Antworten werden höchstens bis zum Ablauf im Arbeitsspeicher dieses Fensters behalten. Selbst signierte Zertifikate ohne unabhängige Auskunftsstelle kannst du über den Fingerabdruck abgleichen.

**EU-Signaturprüfung für die Desktop-App.** Öffne eine signierte PDF und wähle **Mehr → Digitale Signaturen → Lokal prüfen**. Beim ersten Mal bietet Lupia **Listen laden und prüfen** an. Die App lädt die signierte EU-Vertrauensliste und die darin verzeichneten nationalen Listen. Sie prüft deren Signaturen und Gültigkeit vor jeder Verwendung. Die Listen bleiben im lokalen Cache. Fehlende und teilweise auswertbare Listen zeigt Lupia an. Für diese Prüfung zählen ausschließlich die europäischen Vertrauenslisten. Persönliche Bestätigungen und eigene Stammzertifikate ändern das Ergebnis nicht.

Das mitgelieferte [pyHanko](https://github.com/MatthiasValvekens/pyHanko)-Modul prüft die PDF-Fassungen, Zertifikatsketten, Sperrinformationen sowie vorhandene Signatur- und Dokumentzeitstempel. Es wertet den Dienststatus, den Zertifikatstyp und die Angaben zur qualifizierten Erstellungseinheit (QSCD) aus. Ohne bestätigten früheren Zeitpunkt gilt die Prüfung für den Prüfzeitpunkt. Fehlende Zwischenzertifikate werden nicht automatisch nachgeladen. Fehlende Nachweise können zu **Nicht abschließend prüfbar** führen. Online-Abfragen von Sperrinformationen erfolgen nur nach einem Klick auf den jeweiligen Dienst. Soweit verfügbar, lässt sich pro Signatur ein ETSI-Prüfbericht als XML sichern. Er kann personenbezogene Zertifikatsdaten enthalten.

Das Modul ist eine lokale technische Prüfung und kein qualifizierter Validierungsdienst nach Artikel 33 eIDAS. Die Konformität wurde nicht unabhängig geprüft. Es unterstützt bis zu 32 PDF-Signaturen und bis zu 256 MiB einschließlich nachgeladener Nachweise. Für die Web-App steht die Basisprüfung zur Verfügung.

**Persönlicher Abgleich.** Gleiche den vollständigen Fingerabdruck beispielsweise telefonisch über eine bereits bekannte Nummer ab. Mit **Fingerabdruck bestätigen** oder **Zertifikat ablehnen** speicherst du deine Entscheidung zusammen mit dem Namen und dem Fingerabdruck lokal. Unter **Mehr → Digitale Signaturen → Gespeicherte Zertifikate** kannst du eine frühere Entscheidung ändern. Ein Zertifikatswechsel kann auch eine reguläre Erneuerung sein. Eine kopierte Zeichnung ohne digitale Signatur oder ein frei erfundener anderer Name lösen keinen Namensvergleich aus.

### XRechnung, ZUGFeRD und Factur-X

Bei separaten Rechnungsdateien in UBL und CII erscheint zuerst eine lesbare Rechnung. **XML-Quelltext** zeigt den Originaltext. Das Rechnungssymbol öffnet die Seitenleiste zum Prüfen und Sichern der XML. Die Textvorschau erfasst XML-Dateien bis 2 MiB.

Für EUR-Rechnungen mit eindeutigem Überweisungskonto und positivem Zahlbetrag erscheint ein lokal erzeugter SEPA-QR-Code. Er enthält den offenen Betrag, den Zahlungsempfänger, die IBAN und die Zahlungsreferenz oder Rechnungsnummer. Klicke auf den Code für eine größere Ansicht und einzeln kopierbare Zahlungsdaten. Ist eine App für [payto](https://www.rfc-editor.org/rfc/rfc8905.html) registriert, zeigt die Desktop-Vorschau bei unstrukturiertem Verwendungszweck deren Namen an. Erst ein Klick auf „In … öffnen“ übergibt die Zahlungsdaten. Prüfe vorher, ob du der genannten App vertraust. Die App startet keine Überweisung. Vor der Freigabe in der Banking-App mit der Rechnung abgleichen. Die App prüft die IBAN-Prüfsumme, kann die Identität des Kontoinhabers aber nicht bestätigen. Das Beispiel 18b verwendet fiktive Kontodaten und dient nur zur Anzeige. [Testfall für den Import in einer anderen App](docs/payto-iban.md)

Öffne die PDF wie jede andere Datei. Bei einer erkannten E-Rechnung zeigt **Rechnungsdaten** neben der Seite die Angaben aus der eingebetteten XML. Je nach Profil sind Rechnungsnummer, Datum, Verkäufer, Käufer, Positionen, Beträge und Zahlungsdaten enthalten. **XML sichern** speichert die eingebettete Datei unverändert auf deinem Gerät. Vergleiche die Angaben mit der sichtbaren PDF. Die App prüft weder die Übereinstimmung noch die formale Gültigkeit.

- Die App liest eingebettete CII-Rechnungen und ältere ZUGFeRD-1.0-Dokumente. Unterstützt sind UTF-8-XML-Dateien bis 8 MiB, unkomprimiert oder mit Flate-Komprimierung. Unlesbare Standardanhänge und mehrere erkannte Rechnungsdateien führen zu einem Hinweis.
- Bei einer vollständigen, unveränderten Rechnung speichert die App die eingelesenen PDF-Bytes mit XML, Metadaten und Anhängen. Bei verschlüsselten Eingaben ist dies die beim Öffnen entschlüsselte Fassung. Die automatische OCR verändert diese Kopie nicht.
- Bearbeitete, geteilte, zusammengefügte, komprimierte oder neu verschlüsselte Kopien werden als normale PDF ohne Rechnungs-XML exportiert. Das Original für die Buchhaltung aufbewahren. Sobald es eine Schwärzung gibt, blendet die App die Rechnungsdaten aus und übernimmt keine Anhänge in die Ausgabe. Die lokale Wiederherstellung kann weiterhin das Original samt XML enthalten.
- Das Erstellen neuer ZUGFeRD-Rechnungen und die Validierung gegen XSD, Schematron oder PDF/A sind hier nicht enthalten.

### Exportieren und schützen

- **Sichern** (⌘S oder Strg+S) aktualisiert in der Desktop-App die geöffnete PDF oder das Bild direkt im Originalformat. Änderungen kannst du im offenen Dokument weiterhin widerrufen. Über den Pfeil neben „Sichern“ gelangst du zu **Kopie sichern …** (⇧⌘S oder Strg+Umschalt+S). Im Browser lädt **Herunterladen** immer eine Kopie herunter.
- Die App vergleicht den Dateiinhalt vor dem Ersetzen mit dem zuletzt geöffneten oder gesicherten Stand. Wurde die Datei zwischenzeitlich geändert, kannst du eine Kopie sichern. Bei geschützten oder signierten PDFs, Formularen, eingebetteten Dateien, Schwärzungen, animierten Bildern, zusammengefügten Dokumenten und Formaten ohne passenden Bildexport bietet die App ebenfalls eine Kopie an.
- Unter **Kopie sichern** (⇧⌘S) alle Seiten, die aktuelle Auswahl oder einen Bereich wie `1–3, 5, 8` angeben. Die Reihenfolge gilt für die gemeinsame PDF. Einzel-PDFs und mehrere PNGs werden in einem ZIP mit den ursprünglichen Seitennummern gespeichert. Eine einzelne PNG-Datei lässt sich direkt sichern.
- **Mit Passwort schützen** verschlüsselt jede exportierte PDF lokal mit AES-256. Das Passwort gilt für diesen Export. Das ZIP selbst und die Dateinamen bleiben lesbar. PNG unterstützt keinen Passwortschutz. Über „Passwort erzeugen“ lässt sich ein zufälliges Passwort erstellen. Vor dem Sichern im Passwortmanager ablegen und zur Bestätigung erneut einfügen. Apple Vorschau kann Passwörter mit Umlauten oder anderen Nicht-ASCII-Zeichen ablehnen.
- Zum **Schwärzen** Text auswählen oder mit „Schwärzen“ einen Bereich aufziehen. Mit Esc zurück zur Auswahl wechseln, um die Bereiche zu verschieben, zu skalieren oder zu löschen. Jede sichtbare Kopie derselben Information einzeln markieren.
- **Text außerhalb der Schwärzungen behalten** ist beim Sichern einer PDF voreingestellt. Die App erstellt aus der vorhandenen Textebene eine neue, ohne die Texterkennung erneut auszuführen. Bei eingebettetem PDF-Text entfallen berührte Zeichen, bei der lokalen Texterkennung ganze berührte Wörter. Bei ungewöhnlichen Schriftarten können Zeichen fehlen. Eine verschobene oder ungenaue Textebene kann sensible Angaben außerhalb der markierten Fläche enthalten. Vor der Weitergabe die Kopie prüfen, auch mit Suche und Kopieren. Im Zweifel die Option unter „Sichern“ ausschalten. Dann enthält die Kopie nur Bilder.
- Sobald das Dokument eine Schwärzung enthält, rendert die App alle ausgegebenen Seiten neu und überschreibt die markierten Pixel. Auch beim Aufteilen und Exportieren einer Auswahl werden keine ursprünglichen PDF-Objekte, Lesezeichen, interaktiven Felder oder Dateianhänge übernommen. Druck und PNG bleiben reine Bildausgaben. Die Auflösung beträgt bis zu 216 dpi, mit Komprimierung bis zu 144 dpi. Eine normale Form oder ein Beschnitt hat diese Wirkung nicht.
- Die **Arbeitskopie** enthält weiterhin den ungeschwärzten Inhalt. Die lokale Wiederherstellung ist standardmäßig aktiv. Unter **Einstellungen → Allgemein** lässt sie sich abschalten. Dabei wird die gespeicherte Sitzung gelöscht. Separat gespeicherte Unterschriften bleiben erhalten.

## Was die App kann

- **Zusammenstellen:** PDFs und Bilder (JPEG, PNG, TIFF, HEIC, WebP, GIF, BMP, AVIF, SVG) hineinziehen, gezielt zwischen zwei Seiten einfügen, Seiten per Drag & Drop umsortieren, drehen, duplizieren, löschen und leere Seiten einfügen. Neben einer Miniatur erscheinen Drehen, „Mehr“ und Löschen, zwischen zwei Miniaturen ein „+“ zum Einfügen, unten in der Seitenleiste „Datei hinzufügen“. Bei mehreren ausgewählten Seiten erscheint dort „Auswahl sichern“. **Bilder auf ein Blatt:** Ein Bild aus der Seitenleiste auf ein anderes ziehen legt beide neben- oder untereinander auf ein neues A4-Blatt, ohne dass sie sich überdecken; weitere Bilder auf das Blatt ziehen ordnet alle neu an, und wo man loslässt, bestimmt die Reihenfolge (mit ⌥ bleibt das gezogene Bild als Kopie in der Liste). Auf einer PDF-Seite bleibt eine gezogene Seite dort liegen, wo man sie loslässt, etwa als Stempel. Aufgelegte Seiten lassen sich anklicken, verschieben und an der Ecke skalieren. Ohne Ziehen geht es über das Seitenmenü: „Auf ein A4-Blatt legen“ (auch für ein einzelnes Bild, das man verkleinern möchte), „Mit nächster Seite auf ein A4-Blatt legen“ oder bei mehreren ausgewählten Seiten etwa „Seiten 1 und 2 auf ein A4-Blatt legen“.
- **Beschneiden:** Seiten auf einen Ausschnitt zuschneiden, etwa den Tisch um ein fotografiertes Dokument oder breite Scanränder. „Beschneiden …“ im Seitenmenü oder ⌘K, Rahmen ziehen, mit ↩ übernehmen. Mit mehreren ausgewählten Seiten gilt derselbe Ausschnitt für alle; Widerrufen und Zurücksetzen gehen jederzeit.
- **Bilder:** Mehrseitige TIFF-Scans (Fax- und Scanner-Kompression) werden zu einer Seite je Blatt, die Auflösung bestimmt die Seitengröße, ein 300-dpi-Scan wird also A4. iPhone-Fotos (HEIC) öffnen auch in Chrome und Firefox. Die Drehung aus den Fotodaten (EXIF) gilt in der Vorschau und im gesicherten PDF gleich, JPEGs bleiben dabei unverändert.
- **Markieren:** Text hervorheben, frei zeichnen, mit dem Füller schreiben (dünn bei schnellen Strichen, mit Stift nach Druck), Rechtecke, Ovale, Linien, Pfeile, Textfelder und die eigene Unterschrift. Alles lässt sich verschieben, skalieren und umfärben. Unterschriften schreibt man in Schwarz, Dunkelblau oder Königsblau, nimmt sie als Datei in einen anderen Browser mit oder importiert sie aus einem Scan oder Foto (PNG, JPEG), wobei das Papier durchsichtig wird. Auf Tablet und Smartphone zeichnet beim Markieren ein Finger, zwei Finger verschieben und zoomen; nach dem ersten Strich mit einem Stift verschiebt auch ein Finger nur.
- **Lesen:** Text auswählen und kopieren, im ganzen Dokument auch über Schriftwechsel hinweg suchen, Treffer pro Seite in der Seitenleiste. Die Ansicht „Ganze Seite“ passt die Darstellung an Breite und Höhe an. In der Desktop-Seitenleiste eine Seitenzahl eingeben oder über das Lesezeichensymbol zu einem Kapitel springen. Eigene Lesezeichen hinzufügen und löschen. Interne PDF-Lesezeichen werden als flache Liste in Seitenreihenfolge übernommen und beim Sichern den neuen Seiten zugeordnet. Passwortgeschützte PDFs öffnen nach Eingabe des Passworts.
- **Texterkennung:** Scans und Fotos ohne Textebene lesbar machen, auf Deutsch und Englisch, ganz auf dem Gerät. Am Computer beginnt sie nach dem Öffnen von selbst mit den Seiten ohne Text, im Hintergrund und jederzeit abzubrechen. Auf dem Smartphone startet sie erst auf Wunsch, um Daten und Akku zu schonen: „Text erkennen …“ steht im Seitenmenü, im Menü „Mehr“ und als Hinweis in der Suche. Erkannter Text lässt sich auswählen, kopieren, hervorheben und durchsuchen und steht unsichtbar im gesicherten PDF, das so auch in anderen Programmen durchsuchbar ist.
- **Ausfüllen:** Formulare direkt in der App ausfüllen: Textfelder (auch mehrzeilig und als Kästchenreihe), Ankreuzfelder, Optionen, Auswahllisten. Ein Feld, das auf mehreren Seiten vorkommt, zeigt überall denselben Wert. Eingaben überstehen ein Neuladen und stehen beim Sichern und Drucken im PDF.
- **Sichern:** als neues PDF oder nur die ausgewählten Seiten, außerdem Drucken. Ohne Schwärzungen bleiben Originalseiten und durchsuchbarer Text erhalten. „Bilder komprimieren“ rechnet Fotos und Scans auf etwa 150 dpi herunter und komprimiert sie neu, damit das PDF durch Upload-Formulare und Mailserver passt; Text, Schriften und Vektorgrafiken bleiben unangetastet. Enthält ein PDF Scans im Format JBIG2, das manche Programme und Portale ablehnen, schreibt „Ohne JBIG2 sichern“ sie Bildpunkt für Bildpunkt in ein Format um, das jedes Programm liest. Wurde der Scan mit Mustererkennung komprimiert, weist die App vorher darauf hin, dass dabei schon beim Scannen Zeichen vertauscht worden sein können.
- **Sicher arbeiten:** Widerrufen für jeden Schritt, und nach einem versehentlichen Neuladen lässt sich das Dokument wiederherstellen.

## Einblicke

Öffne den Ordner [Beispieldaten](Beispieldaten) und blättere mit ← und → durch die Dateien. Ein Klick auf eine Aufnahme öffnet sie in voller Größe.

| Startseite | Bilder im Ordner durchblättern |
| --- | --- |
| [![Startseite mit den Einstellungen oben rechts und den Aktionen Öffnen und Leeres Dokument](docs/media/start.png)](docs/media/start.png) | [![Mondsee bei Nacht und Dateiliste in der dunklen Ansicht](docs/media/folder.png)](docs/media/folder.png) |
| **Befehle finden** | **E-Mail und Anhänge drucken** |
| [![Befehlssuche für Seitenaktionen](docs/media/commands.png)](docs/media/commands.png) | [![Druckvorschau mit ausgewählten Anhängen](docs/media/print.png)](docs/media/print.png) |
| **E-Mail mit Anhang lesen** | **Adresse im QR-Code prüfen** |
| [![Einladung mit eingebettetem Bild im Dunkelmodus](docs/media/mail.png)](docs/media/mail.png) | [![QR-Code mit eingeblendeter Zieladresse und Aktionen zum Kopieren und Öffnen](docs/media/code.png)](docs/media/code.png) |
| **Markdown lesen** | **CSV nach Temperatur sortieren** |
| [![Beobachtungsbuch mit Zeitplan, Treffpunkt und Tipp](docs/media/markdown.png)](docs/media/markdown.png) | [![Messwerte mit Datum, Standort, Temperatur und Bewölkung](docs/media/table.png)](docs/media/table.png) |
| **Aufnahme abspielen** | **3D-Modell betrachten** |
| [![Musikplayer mit Schallplatte und Tonarm](docs/media/audio.png)](docs/media/audio.png) | [![Mehrfarbiges Kristallmodell im 3MF-Format](docs/media/model.png)](docs/media/model.png) |

### PDFs bearbeiten

![Dateien ablegen, Seiten umsortieren, markieren, unterschreiben, suchen und sichern](docs/media/demo.gif)

| Seiten umsortieren | Im Dokument suchen |
| --- | --- |
| [![Zwei ausgewählte Seiten und die Einfügemarke in der Seitenleiste](docs/media/reorder.png)](docs/media/reorder.png) | [![Suchtreffer im Dokument und in der Seitenleiste](docs/media/search.png)](docs/media/search.png) |

### Auf dem Smartphone

„Mehr“ öffnet die Seitenaktionen. Beim Markieren oder bei einer Seitenauswahl erscheinen passende Werkzeuge am unteren Rand.

<p>
  <img src="docs/media/phone-markup.png" width="260" alt="Smartphone: hervorgehobener Text, Markierungswerkzeuge am unteren Rand">
  <img src="docs/media/phone-pages.png" width="260" alt="Smartphone: Seitenübersicht mit zwei ausgewählten Seiten und Aktionen zum Verschieben">
</p>

## Desktop-Apps

Für macOS, Windows und Linux gibt es installierbare Apps unter [Releases](https://github.com/Rasalas/lupia/releases/latest). Unter macOS stehen die Befehle auch in der Menüleiste unter „Ablage“, „Darstellung“ und „Werkzeuge“. Die Apps funktionieren offline, öffnen PDFs per Doppelklick oder „Öffnen mit“, sichern über den Systemdialog und drucken über den PDF-Viewer des Systems.

Die Pakete haben keine Herausgebersignatur. Die Mac-App ist ad hoc signiert und nicht notarisiert. Unter macOS beim ersten Start in *Systemeinstellungen → Datenschutz & Sicherheit* „Dennoch öffnen“ wählen, unter Windows bei SmartScreen „Weitere Informationen → Trotzdem ausführen“.

**Einstellungen → Dateitypen** zeigt in der gebündelten Mac-App ab macOS 12 und bei installiertem Linux-Desktop-Eintrag, welche App den jeweiligen Dateityp öffnet. Dort kannst du Lupia für einzelne Formate als Standard wählen. Unter Windows führt die Schaltfläche zu den Standard-Apps der Systemeinstellungen. Im Browser gibt es diese Einstellung nicht.

**Einstellungen → Allgemein → Nach Updates suchen** prüft jederzeit auf eine neue Version. Die Desktop-App sucht standardmäßig einmal täglich automatisch auf GitHub und lädt neue Pakete in den lokalen Cache. Die Schnellvorschau überspringt beides. Beta-Versionen sind optional. Beim Verlassen des Beta-Kanals wartet Lupia auf die nächste neuere stabile Version.

**Beim nächsten Start installieren** merkt deine Zustimmung für genau diese Version. Unter **Einstellungen → Allgemein** kannst du sie zurücknehmen. Beende Lupia normal und öffne die App ohne Datei. Die Installation erfolgt vor dem Laden des Editors. Lupia prüft dabei nochmals die Signatur und Versionsnummer des Pakets. Beim direkten Öffnen einer Datei wird der Einbau des Updates verschoben. Das Betriebssystem kann eine weitere Bestätigung verlangen. Die Web-App aktualisiert sich beim erneuten Laden.

## Datenschutz

Updatesuche und Downloads kontaktieren GitHub. Die Automatik lässt sich unter **Einstellungen → Allgemein** ausschalten. Das Aktualisieren der Vertrauenslisten kontaktiert die EU und die nationalen Listenanbieter. Eine optionale Online-Sperrprüfung kontaktiert den im Zertifikat angegebenen Dienst. Die Lesepositionen und Tastenkürzel werden lokal gespeichert. Damit der Hinweis auf einen Code nur einmal am Tag erscheint, merkt sich Lupia lokal das Datum und einen Prüfwert. Wenn du den Verlauf deaktivierst, gilt das nur für die laufende Sitzung.

Öffnen, Bearbeiten und Sichern passieren vollständig im Browser; Dateien werden nirgends hochgeladen. Entwürfe samt erkanntem Text und gezeichnete Unterschriften liegen nur lokal im Browser (IndexedDB bzw. `localStorage`) und lassen sich dort jederzeit verwerfen. Auch die Texterkennung läuft auf dem Gerät: Programm und Sprachdaten (rund 7 MB, erst geladen, wenn die App zum ersten Mal einen Scan liest) kommen von derselben Adresse wie die App, nicht von Dritten, und liegen in den Desktop-Apps gleich bei. Passwörter werden nur zum Entschlüsseln oder Verschlüsseln verwendet und von der App nicht gespeichert. Bei aktiver Wiederherstellung liegt das Original unverschlüsselt in der lokalen Sitzung. Beim Aufruf der Seite verarbeitet allein der jeweilige Hoster technisch notwendige Daten; die App nennt ihn unter „Einstellungen → Info“.

## Tastenkürzel

Mit ⌘, (Strg+, unter Windows und Linux) öffnest du die Einstellungen. Unter **Einstellungen → Tastenkürzel** lassen sich Werkzeugkürzel und weitere Befehle ändern. Standardmäßig aktiviert H den Textmarker, N öffnet eine Notiz zur Auswahl, ⇧N zeigt die Übersicht und ⇧⌘C startet die Bereichsauswahl. Unter Windows und Linux ersetzt Strg die Befehlstaste.

| Kürzel | Aktion |
| --- | --- |
| ⌘O | Andere Datei oder auf macOS auch einen Ordner öffnen |
| ← / → | Vorherige oder nächste Datei im Ordner |
| Leertaste | Fokusansicht ein- oder ausblenden |
| ⌘S | Änderungen sichern, im Browser eine Kopie herunterladen |
| ⇧⌘S | Kopie sichern und Exportformat, Seitenbereich und Passwort wählen |
| ⌘P | Drucken |
| ⌘F | Suchen |
| ⌘G / ⇧⌘G, ↩ / ⇧↩ | Nächster / vorheriger Treffer |
| ⌘Z / ⇧⌘Z | Widerrufen / Wiederholen |
| ⌘R / ⌘L | Nach rechts / links drehen |
| ⌘D | Duplizieren |
| ⌘K | Seite beschneiden (↩ übernimmt, Esc bricht ab) |
| ⌫ | Auswahl löschen (Seiten oder Markierung) |
| ⌘A | Alle Seiten auswählen |
| ↑ ↓, ⇧↑ ⇧↓ | Seite wählen, Auswahl erweitern (in der Seitenleiste) |
| ⌥↑ ⌥↓ | Auswahl verschieben (in der Seitenleiste) |
| ⇥ / ⇧⇥, ↩ | Nächstes / vorheriges Formularfeld (↩ in Textfeldern: nächstes Feld) |
| ⌘+ / ⌘− / ⌘0 | Zoom |
| ⌥⌘S | Seitenleiste ein-/ausblenden |
| ⇧⌘A | Markierungsleiste ein-/ausblenden |
| Esc | Markierung abwählen, Formularfeld verlassen, Beschneiden abbrechen |

Unter Windows und Linux gilt Strg statt ⌘.

## Browser

Aktuelle Versionen von Chrome, Edge, Firefox und Safari (macOS und iPadOS). Getestet mit Chromium und WebKit, Letzteres auch mit nachgestellt fehlenden neuen APIs, wie sie in älteren Safari-Versionen fehlen. In Safari öffnet „Drucken“ das PDF in einem neuen Tab.

## Bekannte Grenzen

- Geschützte PDFs werden beim Import entschlüsselt (RC4 40/128 Bit, AES-128, AES-256). Mit Öffnen-Passwort fragt die App danach; PDFs, die nur Einschränkungen wie „Drucken verboten“ tragen, öffnen ohne Abfrage. Gesicherte Kopien übernehmen weder das alte Passwort noch Nutzungseinschränkungen. Beim Export lässt sich ein neues Passwort setzen. Mit Zertifikat oder DRM geschützte PDFs lassen sich nicht öffnen.
- Die Suche arbeitet zeilenweise. Scans ohne Textebene sind erst nach der Texterkennung durchsuchbar.
- Texterkennung: Gelesen wird gedruckter Text in Deutsch und Englisch, keine Handschrift. Die Seite wird so gelesen, wie sie angezeigt wird; seitlich eingescannte Seiten also vorher aufrichten, sonst bleibt die Seite ohne Text. Eine A4-Seite braucht wenige Sekunden. Saubere Scans und Fotos werden nahezu fehlerfrei gelesen, bei Schatten, Unschärfe und schrägem Winkel fehlen einzelne Umlaute und Wörter.
- Erkannter Text gehört zur Seite des Originals, Kopien einer Seite teilen ihn. Er lässt sich nicht bearbeiten und nicht mit „Widerrufen“ zurücknehmen. Beim Sichern fehlt erkannter Text außerhalb des Beschnitts, und Zeichen außerhalb des westeuropäischen Zeichensatzes werden durch „?“ ersetzt.
- Zeichnungen, Formen und sichtbare Unterschriften werden fest in die Seite geschrieben. Hervorhebungen mit ausgewähltem Text bleiben in normalen PDF-Kopien als Annotationen erhalten.
- Animierte GIF- und WebP-Dateien zeigen nur das erste Bild. Bilder, die erst umgewandelt werden müssen (alles außer JPEG und PNG), werden ab etwa 16 Megapixeln verkleinert; BigTIFF und TIFF mit seltener Kompression werden abgelehnt.
- Textfelder und Formulareingaben nutzen Helvetica; Zeichen außerhalb des westeuropäischen Zeichensatzes werden beim Sichern durch „?“ ersetzt.
- Formulare: Unterstützt sind PDF-Formulare nach AcroForm. XFA-Formulare, JavaScript in PDFs (Berechnungen, Prüfungen) und Signaturfelder fehlen. Gefüllt wird nur, solange kein Markierungswerkzeug aktiv ist. Beim Sichern und Drucken werden die Eingaben fest in die Seiten geschrieben, das Formular lässt sich danach nicht mehr ausfüllen. Kennwortfelder bleiben leer. „Widerrufen“ der App nimmt Eingaben nicht zurück (im Feld gilt das Widerrufen des Browsers), und die Suche findet sie nicht.
- Beschneiden blendet nur aus: Die gesicherte Datei behält Inhalt und Text außerhalb des Ausschnitts, und andere Programme können den Rand wieder aufdecken. Wer etwas unlesbar machen muss, kann es so nicht schwärzen. In der App findet die Suche auch Text außerhalb des Ausschnitts (der Treffer ist dann nicht zu sehen), und beim Ziehen über mehrere Zeilen landet verdeckter Text zwischen Anfang und Ende in der Auswahl. „Bilder komprimieren“ rechnet Bilder nach der ganzen Seite, nicht nach dem Ausschnitt, damit der sichtbare Teil nicht unschärfer wird.
- „Bilder komprimieren“ fasst nur Bilder an (JPEG sowie Flate in RGB oder Grau) und ersetzt sie nur, wenn das Ergebnis spürbar kleiner ist. Bilder in CMYK, Indexed, JBIG2, CCITT oder JPEG 2000 und Bilder mit Farbschlüsselmaske bleiben unverändert. Das Ergebnis hängt vom Browser ab, weil jeder JPEGs anders schreibt; Safari vor 16.4 rechnet nur JPEG-Bilder neu.

## Entwicklung

```sh
npm install
npm run dev     # Entwicklungsserver
npm test        # Tests
npm run build   # statische Seite in dist/
node scripts/test-moved-highlight.mjs # Zitat und Notiz nach dem Verschieben
node scripts/test-reading.mjs # Verschachtelte Anhänge, Notizen, Zoom und lange QR-Links
node scripts/test-workspace.mjs # Beispieldateien, Kopieren, OCR, Folien, Notizen und Medien
node scripts/test-photo.mjs # Bildbearbeitung, Vergleich, Widerrufen und PNG-Export
node scripts/test-preview.mjs # Ordner, Medien, Textansichten und Desktop-Integration
node scripts/test-actions.mjs # Werkzeuge und Signaturen mit OpenSSL und pdfsig
node scripts/test-print.mjs # Druckvorschau, Anhänge, Ränder und simulierter Druckauftrag
node scripts/test-formats.mjs # Modelle, Mails, Einfügen und Druck mit pdftotext und pdfimages
node scripts/test-export.mjs  # Export in Chromium und WebKit prüfen (nach dem Build, mit pdftotext aus Poppler)
node scripts/test-invoice.mjs # ZUGFeRD in Chromium und WebKit prüfen (nach dem Build)
node scripts/test-beta.mjs    # Office-Dokumente, Vergleich, Befehlssuche und Entwürfe
npm run media   # Screenshots und Demo-Video in docs/media neu erzeugen
npm run tauri dev     # Desktop-App im Entwicklungsmodus (braucht Rust)
uv run --locked --project integrations/eidas python -m unittest discover -s integrations/eidas
node scripts/build-eidas.mjs   # Lokales Prüfmodul bauen (benötigt uv und Rust)
npm run tauri build -- --config src-tauri/eidas-bin/bundle.json
```

Für eine universelle macOS-App beide Rust-Ziele (`aarch64-apple-darwin` und `x86_64-apple-darwin`) und auf Apple Silicon Rosetta installieren. Das Prüfmodul mit `node scripts/build-eidas.mjs --universal` erzeugen und dem Tauri-Build `--target universal-apple-darwin` mitgeben. Das Intel-Modul benötigt einen lokalen OpenSSL-Build, den das Skript automatisch erstellt. Die fertige App bringt die Python-Laufzeit mit. Java wird weder beim Bauen noch zur Laufzeit benötigt.

`npm run media` baut die App, öffnet fiktive Dokumente und ausgewählte [Beispieldaten](Beispieldaten) in Chromium und legt Screenshots, `demo.mp4` und `demo.gif` ab (Video nur mit installiertem `ffmpeg`; `-- --no-video` überspringt es). Dasselbe läuft per Knopfdruck auf GitHub unter *Actions → Bilder und Video → Run workflow* und öffnet einen Pull Request mit den neuen Bildern.

## Veröffentlichung

Der öffentliche Tauri-Schlüssel in `src-tauri/tauri.conf.json` ist der Vertrauensanker für bestehende Installationen. Sichere den privaten Schlüssel unabhängig vom Repository. Die Actions-Secrets heißen `TAURI_SIGNING_PRIVATE_KEY` und bei passwortgeschützten Schlüsseln zusätzlich `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Nur der Signierschritt benötigt sie. Eine Update-Signatur ersetzt keine Herausgebersignatur oder Apple-Notarisierung.

Bei Versions-Tags wie `v0.5.7` baut **Desktop-Release** die Pakete. Ein separater Job signiert die Updatepakete einschließlich Versionsnummer, prüft die Signaturen und erzeugt einen GitHub-Entwurf mit `latest.json` und SHA-256-Prüfsummen. Beta-Tags wie `v0.5.8-beta.1` bleiben Vorabversionen. Die Installer stehen sieben Tage als Build-Artefakte bereit.

Vor Veröffentlichung **Installer checks** mit der numerischen Lauf-ID des Tag-Builds starten. Der Workflow testet das Upgrade von PDF Preview 0.5.1 unter Windows und Ubuntu und den Start der Universal-App auf macOS. Die entpackten Release-Dateien lassen sich mit `GITHUB_REF_NAME=v0.5.7 node scripts/sign-updates.mjs /pfad/zum/entwurf --verify` kontrollieren. Auf macOS testet `LUPIA_UPDATE_FIXTURE=/pfad/zum/entwurf cargo test --manifest-path src-tauri/Cargo.toml --lib install_signed_fixture -- --ignored` den Updatepfad in einer temporären App-Kopie.

Jeder Push auf `main` veröffentlicht die Web-App auf [GitHub Pages](https://rasalas.github.io/lupia/).

Auf [git.nrw](https://git.nrw) liegt ein Spiegel, der Änderungen von hier übernimmt und die App per GitLab Pages veröffentlicht (`.gitlab-ci.yml`). Einrichtung dort:

1. Neues Projekt anlegen, am besten in einer Gruppe mit weiteren Maintainern, damit Spiegel und Seite unabhängig von einzelnen Konten weiterlaufen.
2. *Settings → Repository → Mirroring repositories*: `https://github.com/Rasalas/lupia.git`, Richtung *Pull*, „Trigger pipelines for mirror updates“ aktivieren.
3. Nach der ersten Pipeline steht die Adresse unter *Deploy → Pages*.

Die Builds unterscheiden sich nur in den Angaben zu Hoster, Datenschutz und Impressum (Umgebungsvariablen `VITE_HOST_NAME`, `VITE_PRIVACY_URL`, `VITE_IMPRINT_URL`) und darin, ob Unterstützungslinks erscheinen (`VITE_FUNDING`).

## Lizenz

[MIT](LICENSE) © Torben Buck. Verwendet [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0), [pdf-lib](https://pdf-lib.js.org/) (MIT), [PDFium](https://pdfium.googlesource.com/pdfium/) über [@embedpdf/pdfium](https://github.com/embedpdf/embed-pdf-viewer) (BSD und MIT) für Zeichenpositionen, [UTIF.js](https://github.com/photopea/UTIF.js) (MIT), [fflate](https://github.com/101arrowz/fflate) (MIT) für ZIP-Dateien und [qpdf](https://qpdf.sourceforge.io/) (Apache 2.0) als WebAssembly über [@neslinesli93/qpdf-wasm](https://github.com/neslinesli93/qpdf-wasm) (ISC). Für HEIC-Fotos in Browsern ohne eigene Unterstützung dient [libheif](https://github.com/strukturag/libheif) mit libde265 (LGPL-3.0, verpackt in [libheif-js](https://github.com/catdad-experiments/libheif-js)). Es liegt unverändert als eigene Datei im Ordner `heif/` der App, wird nur bei Bedarf geladen und lässt sich dort durch eine andere Version ersetzen; der Lizenztext liegt daneben. Für die Texterkennung dient [tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0) mit [Tesseract](https://github.com/tesseract-ocr/tesseract) (Apache 2.0) als WebAssembly über tesseract.js-core, das auch Leptonica (BSD) sowie libpng, libjpeg, libtiff, giflib und zlib (alle freizügig lizenziert) enthält, dazu die Sprachdaten [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) (Apache 2.0). Engine und Sprachdaten liegen unverändert im Ordner `ocr/` der App, die Lizenztexte daneben.

Die PDF-Ausgabe verwendet für zusätzliche Schriftzeichen [DejaVu Sans](public/DejaVu-LICENSE.txt).
