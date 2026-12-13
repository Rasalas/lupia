# Überweisungsdaten aus einer Rechnung übernehmen

## Vorschlag für eine Banking-App

> Beim Lesen einer Rechnung auf demselben Gerät möchte ich Empfänger, IBAN, Betrag und Verwendungszweck gemeinsam in eine neue Überweisung übernehmen. Könnt ihr eure App für `payto` registrieren und beim Öffnen eines `payto://iban/`-Links nach RFC 8905 die Überweisungsdaten vorausfüllen?
>
> Die App sollte die übernommenen Felder zur Prüfung anzeigen. Die Freigabe bleibt im gewohnten Banking-Ablauf.

## Test ohne Überweisung

Die folgende Zeichenfolge enthält ausschließlich Testdaten. Sie ist für einen Parser oder ein Testformular gedacht. Keine Zahlung ausführen.

```text
payto://iban/DE36000000000000000000?amount=EUR:0.01&receiver-name=Testrechnung%20%E2%80%93%20nicht%20bezahlen&message=TEST%20-%20NICHT%20BEZAHLEN
```

| Feld | Erwarteter Wert |
| --- | --- |
| Empfänger | Testrechnung – nicht bezahlen |
| IBAN | DE36000000000000000000 |
| Betrag | 0,01 EUR |
| Verwendungszweck | TEST - NICHT BEZAHLEN |

Für einen lokalen Test mit einem registrierten Testprogramm öffne [Beispiel 18b](../Beispieldaten/18b%20SEPA-Testrechnung%20%E2%80%93%20nicht%20bezahlen.xml) und klicke auf den QR-Code. Wenn das System eine App für `payto` meldet, erscheint „In … öffnen“. Prüfe den App-Namen. Erst beim Klick auf diese Schaltfläche erhält die App den Link. Ohne Zuordnung bleiben die einzelnen Felder kopierbar. Der QR-Code selbst enthält einen SEPA-Datensatz nach [EPC069-12](https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation).

## Was beim Import wichtig ist

- Nur nach einer ausdrücklichen Nutzeraktion einfügen. Vor jeder Freigabe alle Daten anzeigen. Ein Empfängername aus einem Link belegt keine Identität.
- Den Pfad als IBAN oder BIC gefolgt von IBAN lesen. Ziel, Währung und Betrag vor dem Übernehmen prüfen. Mehrere Betragsfelder ablehnen, auch wenn sie denselben Wert enthalten.
- Parameter einzeln dekodieren. Mit `message=A%2BB%20%26amount%3DEUR%3A42` muss der Verwendungszweck wörtlich `A+B &amount=EUR:42` ergeben. Der Betrag bleibt unverändert.
- Eine strukturierte RF-Referenz behält im SEPA-QR ihr eigenes Feld. Die Vorschau lässt den Link in diesem Fall weg, weil `message` für unstrukturierten Text vorgesehen ist.
- Bei unlesbaren oder widersprüchlichen Daten das Formular unverändert lassen. Keine vollständigen Zahlungslinks in Telemetrie, Fehlerberichte oder externe Linkverkürzer übernehmen.

Die maßgeblichen Abschnitte von [RFC 8905](https://www.rfc-editor.org/rfc/rfc8905.html) sind [Optionen](https://www.rfc-editor.org/rfc/rfc8905.html#section-5), [IBAN](https://www.rfc-editor.org/rfc/rfc8905.html#section-7.3) und [Sicherheit](https://www.rfc-editor.org/rfc/rfc8905.html#section-8).
