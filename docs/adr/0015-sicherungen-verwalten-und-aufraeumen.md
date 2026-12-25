# ADR 0015: Sicherungen verwalten und aufräumen

## Status

Accepted. Oberfläche mit simulierter Schnittstelle durchgeklickt; Löschen nutzt die schon geprüfte Schnittstelle
`sicherungen:loeschen` (ADR 0012).

## Kontext

Die Verwaltung der Sicherungen war ein Dialog mit einer langen Liste und Einzel-Löschen. Mit vielen Schemas und regelmäßigen
Sicherungen fehlt ein Weg, gezielt aufzuräumen.

## Entscheidung

* **Kein Dialog, sondern der rechte Bereich** (`SicherungenVerwaltung.vue`): „Verwalten …“ ersetzt Schemakarte und Aktionen, die
  Statusmeldungen bleiben darunter. „← Aktionen“ kehrt zurück; Abmelden schließt die Verwaltung.
* **Bereich folgt der Schemaauswahl links**; ohne Auswahl alle Sicherungen (auch von nicht mehr vorhandenen Schemas).
* **Aufräumen** (`utils/aufraeumen.ts`): Datum („älter als“, 0:00 Uhr Ortszeit) mit Schnellauswahl und „je Schema mindestens die n
  neuesten behalten“ (Standard 1). Der Plan wird live berechnet und in der Tabelle markiert (Vorschau); gelöscht wird erst nach
  einer Rückfrage mit Zahl je Schema und einer Warnung, wenn für ein Schema nichts übrig bliebe. Der Plan gilt für alle
  Formate des Bereichs, unabhängig vom Tabellenfilter.
* **Einzelne und markierte Sicherungen** lassen sich mit derselben Rückfrage löschen. Löschen läuft nacheinander, ein Fehler hält die
  übrigen nicht auf, am Ende zeigt das Ergebnis Zahl, freien Platz und Fehler; danach wird der Ordner neu gelesen.
* **Sicherheit:** Der Hauptprozess löscht weiter nur Dateien, die er selbst aufgelistet hat und die im Sicherungsordner liegen
  ([ADR 0012](0012-ablage-je-schema-und-metadaten.md)). Beim Sichern oder Wiederherstellen ist das Löschen gesperrt.

## Alternativen

* Automatisches Aufräumen nach Aufbewahrungsregeln → löscht ohne Zutun; bewusst nicht gewünscht (ADR 0012: das Programm löscht von sich
  aus nichts)
* Rückfrage mit Eintippen einer Zahl → für Sicherungen zu schwer; die Vorschau und die Warnung bei „nichts mehr übrig“ genügen

## Konsequenzen

* Der Dialog `SicherungenDialog.vue` entfällt.
* Dateien ohne erkennbares Schema zählen je für sich und sind durch die Mindestzahl geschützt.
