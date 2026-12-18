# Rapport Mobile

Mobile Web-App für Wochenrapporte von Monteuren mit Supabase Auth, Datenhaltung und Datei-Uploads.

## Service-Matrix

Im Menü öffnen Mitarbeitende mit der Profilrolle `Service` die [Service-Matrix](service.html). Die Seite prüft die Rolle im angemeldeten Profil. Temporäre Zugänge haben keinen Zugriff. Die Zugriffsregeln in Supabase für die normale Zeiterfassung bleiben unverändert.

Mit **+** bei Rapport oder Absenzen mehrere Tage erfassen. Ein Antippen der Tageszelle öffnet die Stunden. Kontrollierte Einträge sind gesperrt. Mehrere Buchungen in einer Zelle und Einträge mit Zeitdetails bleiben in der Matrix schreibgeschützt. Die Wochenkopie übernimmt Arbeitsstunden in eine freie Zielwoche. Die Matrix enthält keine Löschfunktion.

## Dateien

- `index.html` – UI-Struktur der mobilen App mit Login/Registrierung, Wochenrapport und Ferien-/Absenzanträgen.
- `style.css` – Mobile-First-Design im Firmenstil mit roter Highlight-Farbe, weissem Hintergrund und schwarzer Schrift.
- `script.js` – Supabase-Anbindung, Auth, Wochenansicht sowie CRUD-Logik für Rapporte und Abwesenheiten.
- `supabase-config.json` – lokale Projekt-Konfiguration mit Supabase URL + Anon Key.
- `supabase-config.example.json` – Vorlage für die Konfiguration.
- `supabase-schema.sql` – SQL für Tabellen, RLS-Policies und Storage-Bucket.
- `surcharge-rules.json` – Zuschlagsregeln (Zeitfenster + Multiplikator) für die Berechnung der angepassten Arbeitszeit.
- `.htaccess` – Hostinger/Apache-Regeln, damit App-Dateien ohne Browser-/Proxy-Cache ausgeliefert werden.

## Neue Version für Hostinger hochladen

Aktuelle App-Version: `2026-12-18-1`

Beim Upload die App-Dateien aus dem Ordner `Mobileansicht` nach `public_html` hochladen und vorhandene Dateien überschreiben. Wichtig sind `index.html`, `sw.js`, `script.js`, `temporary-access.js`, `service.html`, `service.js`, `service.css`, `style.css`, `manifest.webmanifest`, `supabase-config.json`, `surcharge-rules.json` und `.htaccess`.

Damit keine alten Seiten geladen werden, muss `.htaccess` wirklich in `public_html` liegen und auf Hostinger als Punktdatei sichtbar/hochgeladen sein. Die Datei setzt `no-store`-Header; zusätzlich tragen `index.html` und `sw.js` die aktuelle Versionsnummer, damit Browser, PWA und Service Worker die neue Version erzwingen.

Nach dem Upload Browser hart neu laden (`Ctrl/Cmd + Shift + R`) und installierte PWA/App einmal vollständig schließen und wieder öffnen. Wenn trotzdem noch eine alte Ansicht erscheint, in Hostinger zusätzlich alle Server-/LiteSpeed-/CDN-Caches leeren und danach die App erneut öffnen.

## Supabase einrichten

Für den neuen temporären Zugang und Nullstundenrapporte siehe `../Webansicht/docs/temporary-reports.md`. Die dort beschriebene ergänzende Migration und Edge Function gehören zum gemeinsamen Supabase-Projekt. Bestehende produktive Daten dürfen nicht gelöscht werden; die gesamten älteren Schemaskripte deshalb nicht ungeprüft erneut ausführen.

1. In Supabase ein neues Projekt anlegen.
2. Im SQL Editor den Inhalt aus `supabase-schema.sql` ausführen.
3. In `supabase-config.json` diese Werte eintragen:

```json
{
  "supabaseUrl": "https://DEIN-PROJEKT.supabase.co",
  "supabaseAnonKey": "DEIN_SUPABASE_ANON_KEY",
  "projectName": "rapport-mobile"
}
```

4. E-Mail/Passwort-Login in Supabase Auth aktivieren.
5. Die App lokal z. B. mit einem statischen Server starten.
6. Bei bestehenden Projekten das aktuelle SQL aus `supabase-schema.sql` erneut im Supabase SQL Editor ausführen, damit die optimierten RLS-/Admin-Funktionen übernommen werden.

## Lokal starten

Zum Beispiel mit Python:

```bash
python3 -m http.server 4173
```

Dann `http://localhost:4173` öffnen.

## Funktionen

- Getrennte Login- und Registrierungsmaske per E-Mail/Passwort.
- Aktuelle Kalenderwoche mit Navigation vor/zurück.
- Mehrere Rapporte pro Tag.
- Standard-Arbeitszeit von 07:00 bis 17:30 Uhr mit 60 Minuten Mittagspause und 30 Minuten zusätzlicher Pause.
- Zuschlagsberechnung je Wochentag/Zeitfenster aus `surcharge-rules.json` mit separater Speicherung in `weekly_reports.total_adjusted_work_minutes`.
- Feiertagsrapport (`feiertag`) unterstützt bezahlte/unbezahlte Feiertage aus der Tabelle `Platform Holiday` (`is_underlined_paid`) mit konfigurierbaren Multiplikatoren in `surcharge-rules.json`.
- Spesen, sonstige Auslagen und Bemerkungen.
- Mehrfach-Upload von Belegen/Fotos direkt in Supabase Storage.
- Ferien- und Absenzanträge mit Typwahl (Ferien, Militär, Zivildienst, Unfall, Krankheit) inklusive Anhängen.
- Bearbeiten und Löschen von vorhandenen Rapporten und Abwesenheitsanträgen.

## PWA-Update-Strategie

- Service Worker: `sw.js` ist auf Network-only gestellt, löscht bei Installation/Aktivierung alle Cache-Storage-Einträge und hängt bei eigenen Dateien zusätzlich einen `__fresh`-Parameter an.
- Die App fordert den aktiven Service Worker beim Start zusätzlich per `CLEAR_CACHES` zum Leeren alter Cache-Einträge auf.
- Bei neuer Version wird per `skipWaiting()` + `clients.claim()` sofort übernommen.
- App registriert den SW mit `updateViaCache: 'none'` und prüft jede Minute auf Updates.
- Bei neuem SW zeigt die App kurz „Neue Version verfügbar – App wird aktualisiert.“ und lädt danach automatisch neu.
- `index.html`, `manifest.webmanifest`, `sw.js`, `script.js`, `style.css`, `supabase-config.json` und `surcharge-rules.json` sollen mit `Cache-Control: no-store, no-cache, must-revalidate, max-age=0` ausgeliefert werden.
- Für Hostinger/Apache ist die `.htaccess` enthalten; sie muss zusammen mit den App-Dateien hochgeladen werden.
- Beispiel-Header für Netlify (`_headers`) und Vercel (`vercel.json`) sind ebenfalls enthalten.
