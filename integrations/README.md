# Schnellansicht im Dateimanager

`pdf-preview --preview "Dateipfad"` öffnet ein eigenes Fenster. Leertaste oder Escape schließen es wieder. Die Schnellansicht lädt keine letzte Sitzung, speichert keine Arbeitskopie und startet keine automatische Texterkennung.

## Windows

[AutoHotkey v2](https://www.autohotkey.com/) installieren. [Vorschau.ahk](windows/Vorschau.ahk) neben `pdf-preview.exe` legen oder in der Zeile mit `viewer :=` den vollständigen Pfad zur App angeben. Im Windows-Paket liegt das Skript bereits neben der App. Das Skript per Doppelklick starten. Im Explorer eine Datei auswählen und die Leertaste drücken. Bei konkurrierenden Tastenkürzeln wie PowerToys Peek nur einen Dienst mit der Leertaste verwenden. Zum Beenden das AutoHotkey-Symbol im Infobereich verwenden.

## Linux

In GNOME Dateien öffnet die Leertaste die systemeigene Vorschau, sofern der Vorschau-Dienst installiert ist. Für diese App das ausführbare [Skript](linux/Vorschau) nach `~/.local/share/nautilus/scripts/Vorschau` kopieren. Es erscheint im Kontextmenü unter „Skripte“. Der Befehl `pdf-preview` muss im Suchpfad liegen.

In Dateimanagern mit frei belegbaren Aktionen wie Thunar eine eigene Aktion mit dem Befehl `pdf-preview --preview %f` für Dateien anlegen und ihr bei Bedarf die Leertaste zuweisen. Welche Tasten frei sind, hängt vom Dateimanager ab. Die App richtet keine systemweiten Tastenkürzel ein.
