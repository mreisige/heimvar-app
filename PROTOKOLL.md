# HEIMVAR Protokoll

Ablage im Repo:
- App (iPhone-Huelle, Expo): Hauptordner
- Web-App heimvar.de (Netlify-Projekt "heimvar", Upload per Zip): `web/`
- Supabase-Funktionen (Projekt KONTOR, xdztrqhzbuvdvmqvfzha): `supabase/functions/`

## 15.12.2026
- Web: Knopf "Hochladen" mit KI-Erkennung (Beleg, Vertrag, Frist); Frage "Kündigen, behalten, später" vor Kündigungsfristen.
- App 1.0.2 (Build 3): Teilen-Menü am iPhone (expo-share-intent), Commit 4d00f60. TestFlight, Gruppe "Freunde", zur Beta-Prüfung eingereicht.
- App 1.0.1 (Build 2): Mit Apple anmelden, Commit 872151e.
- Postfach belege@heimvar.de (IONOS Mail Basic) angelegt, Zugang als Supabase-Secrets FAM_IMAP_USER/FAM_IMAP_PASS.

## 26.12.2026
- Web-Quellen und Supabase-Funktionen erstmals ins Repo übernommen (vorher nur auf dem Arbeitsrechner). Stand entspricht dem Netlify-Deploy vom 15.12.2026.
- Sicherungszweig: sicherung-1.0.2
- Offen: Verträge-Inventur und Steuer-Sortierung zum Start am 01.01.2027.
- Web: Verträge-Inventur (20 typische Verträge, Karte auf der Übersicht), Hinweis "Steuerpaket Vorjahr ist bereit" (Januar bis Mai), geschätzte Steuerermäßigung (Handwerker, haushaltsnahe Dienste) auf der Steuerseite. Netlify-Deploy 26.12.2026.

## 31.12.2026
- HEIMVAR 1.0.2 (Build 3) im App Store zur Prüfung eingereicht, Status "Warten auf Prüfung"
- App-Store-Seite: Texte, 5 iPhone- und 5 iPad-Bildschirmfotos, Kategorie Finanzen/Produktivität, Alter 4+, kostenlos, Datenschutzangaben veröffentlicht, Festlandchina ausgenommen
- Prüfkonto pruefung@heimvar.de mit Haushalt "Familie Muster" (Beispieldaten)
- Offen: Preis-Check für Verträge als Version 1.0.3
- Preis-Check für Verträge live (heimvar.de, Commit bd7a42b): Knopf "Preis-Check" im Vertrag, KI sucht aktuelle Marktpreise im Netz (Funktion fam-ai, Aktion preischeck, über das Supabase-Dashboard veröffentlicht), Bewertung gut/mittel/teuer mit Ersparnis und Quellen
- Neue Felder: Details zum Tarif, Bonus/Preisgarantie bis, Preiserhöhung ab und mitgeteilt am; Hinweis auf Sonderkündigungsrecht; Erinnerungen (Preis-Check 6 Wochen vor Kündigungsfrist, Bonus-Ende, Sonderkündigung)
- Kein neuer App-Build nötig, die iPhone-App lädt heimvar.de

## 01.01.2027
- Kündigung: Knopf "Adresse suchen" im Kündigungsschreiben. KI sucht auf der Seite des Anbieters Postanschrift, Kündigungs-E-Mail und Online-Kündigung, bei Zeitungen den Verlag bzw. Leserservice. Ergebnis mit Quellen, erst nach "Übernehmen" gespeichert, steht dann im Brief; Knopf "Online kündigen" (Commit a03a9fa, fam-ai über das Supabase-Dashboard veröffentlicht, heimvar.de live)

## 01.01.2027 (Abend)
- Mehr/Einstellungen neu: "Meine Angaben" je Person (vorher gemeinsam, überschrieben sich gegenseitig; Speichern zeigt jetzt echtes Ergebnis), Haushalt mit Personen bearbeiten/hinzufügen/entfernen, Einladungen zurückziehen, Zugang entziehen (nur Ersteller), Haushalt umbenennen
- Neue Seite "Daten hinzufügen" mit allen Wegen (Foto/PDF, E-Mail, Teilen, Inventur, Kontoauszug, PayPal, Bank, Notfall)
- Kontoauszug-Import (PDF, Foto, CSV jeder Bank, PayPal-CSV): KI liest Buchungen aus, ordnet Kategorien zu (auch Unterhalt, Gehalt, Kindergeld), Vorschau, Doppelte werden übersprungen, offene Rechnungen automatisch abgehakt
- "Konten und Umsätze": Monatsübersicht Einnahmen/Ausgaben/Übrig mit Kategorien, Umsatzliste mit Suche und Filter, Nachträglich einordnen, Import entfernen
- Datenbank: Migration 20270101_konto_import_mitglieder.sql im SQL-Editor ausgeführt (mit OK von Marcus)
- fam-ai (kontoauszug, csvmap, kategorien) und fam-bank (import) über Supabase-Dashboard veröffentlicht; Web über Netlify
- Commit 28d24c1 + Protokoll, Sicherungszweig sicherung-2027-01-01b
- Offen: Kontostand-Prognose, Preiserhöhungs-Warnung, Doppel-Abos

## 01.01.2027 (später)
- Konten: "Was diesen Monat noch kommt" (Prognose Monatsende), Hinweise bei Preiserhöhung, doppelter Abbuchung und mehreren ähnlichen Abos
- Kontenauswahl bei Banken mit mehreren Konten (z. B. Volksbank): neue Verbindungen rufen erst nach Auswahl ab; bestehende über Knopf "Konten"; Umsätze abgewählter Konten werden ausgeblendet und auf Wunsch aus HEIMVAR entfernt (fam-bank action "konten")
- fam-bank über Dashboard veröffentlicht, Web über Netlify
- Commits 5034aee, 7bc1725, Sicherungszweig sicherung-2027-01-01c
