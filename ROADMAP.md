# Roadmap: n8n-nodes-twilio-regional

Arbeitsplan für die Weiterentwicklung. Jede Phase endet mit einem eigenen
Release (Version in `package.json` anheben, `CHANGELOG.md` pflegen,
committen, Tag setzen → der Publish-Workflow veröffentlicht).

## Ausgangslage (0.1.1)

| Bereich | Stand |
|---|---|
| Credential | Region US1 / IE1 / AU1, Auth Token oder API Key, optionaler Auth Token für die Webhook-Prüfung |
| Node `Twilio Regional` | Ressource **SMS**, Operation **Send**: From/To/Message, Option *Status Callback URL*. Ein Messaging Service (`MG…`) im Feld *From* wird bereits erkannt. `usableAsTool: true` ist gesetzt. |
| Trigger | Eingehende SMS auf einer Nummer. Setzt die `SmsUrl` beim Aktivieren und stellt sie beim Deaktivieren wieder her. Prüft die Twilio-Signatur und antwortet mit leerem TwiML. |
| Tests | ab 0.1.2: vitest, Unit-Tests für `GenericFunctions.ts` |

> Korrektur zur ersten Ideenliste: Den Messaging Service als Absender und
> `usableAsTool` gibt es bereits. Sie sind deshalb nicht mehr Teil des Plans.

## Grundsätze für alle Phasen

- Bei programmatischem Stil bleiben, weil Trigger, Pagination und Signaturprüfung mehrere abhängige Aufrufe brauchen. Den gemeinsamen Code in `GenericFunctions.ts` halten.
- Bei jeder neuen Funktion zuerst prüfen, ob Twilio sie in **IE1 und AU1** anbietet. Was es nur in US1 gibt, wird nicht eingebaut oder klar als „nur US1“ gekennzeichnet.
- Nur nicht-brechende Änderungen, damit `version: 1` bleiben kann. Neue Parameter bekommen Defaults, die dem bisherigen Verhalten entsprechen. Ist ein Bruch unvermeidbar, gilt `.agents/versioning.md`.
- Vor jedem Release: `npm run lint`, `npm run build` und die Tests müssen sauber durchlaufen. Danach manuell in `npm run dev` testen.
- Die Ressourcen- und Operationsdefinitionen in eigene Dateien auslagern, sobald der Node wächst (`nodes/TwilioRegional/descriptions/*.ts`).

---

## Phase 0 – Fundament (0.1.2)

Ziel: sicher umbauen können, bevor neue Funktionen dazukommen.

- [x] Test-Setup einrichten (`vitest`, Skript `npm test`), CI-Job in `ci.yml` ergänzen
- [x] Unit-Tests für `GenericFunctions.ts`:
  - [x] `getApiBaseUrl` für alle drei Regionen und Fallback
  - [x] `isValidTwilioSignature` mit dem offiziellen Beispiel aus der Twilio-Doku, mit Port-Varianten und Array-Parametern
  - [x] Form-Encoding in `twilioApiRequest` (gemockter `httpRequestWithAuthentication`)
- [x] `twilioApiRequest` so erweitern, dass ein Parameter mehrfach vorkommen darf. `MediaUrl` kann in Phase 1 mehrfach gesetzt sein, aktuell wird nur `String(value)` gesendet.
- [x] Hilfsfunktion `twilioApiRequestAllItems` für Pagination über `next_page_uri`
- [x] `ROADMAP.md` und README aktualisieren

**Fertig, wenn:** die CI Lint, Build und Tests ausführt und alles grün ist.

## Phase 1 – SMS vervollständigen (0.2.0) ✅

Ziel: Mit dem Node lassen sich Nachrichten vollständig verwalten, nicht nur versenden.

Laut Twilio-Doku gibt es in **IE1** kein MMS, keinen geplanten Versand und kein
Link-Shortening, und **AU1** hat gar kein Programmable Messaging. Entscheidung
vom 12.12.2026: Was es nur in US1 gibt, wird weggelassen. AU1 wird für SMS als
nicht unterstützt gekennzeichnet.

**Send erweitern (nur neue Optionen, nicht brechend):**
- [x] *Validity Period*
- [ ] ~~Media URLs (MMS)~~: entfällt, nicht in IE1
- [ ] ~~Schedule / Cancel Scheduled~~: entfällt, nicht in IE1
- [ ] ~~Shorten URLs~~: entfällt, nicht in IE1
- [ ] ~~Max Price~~: entfällt, laut Twilio seit 2024-06-03 wirkungslos
- [x] Ressource bleibt „SMS“, weil es ohne MMS keinen Grund für „Message“ gibt

**Neue Operationen:**
- [x] **Get**: `GET /Messages/{Sid}.json`
- [x] **Get Many**: `Return All` / `Limit`, Filter *To*, *From*, *Sent On/Before/After*
- [x] **Delete**: `DELETE /Messages/{Sid}.json`

**Qualität:**
- [x] Option *Simplify* für Get und Get Many
- [x] Hinweise für häufige Twilio-Fehlercodes
- [x] AU1: Abbruch mit klarer Meldung (Node und Trigger)
- [x] Tests für die neuen Operationen (gemockte HTTP-Antworten)
- [x] README: Operationen und Einschränkungen
- [x] Manuell in IE1 mit echtem Konto prüfen (Datumsfilter funktioniert)

**Nachtrag 0.3.0 (nach dem Live-Test):**
- [x] Datumsfilter in der Zeitzone des Workflows, Prüfung sekundengenau
- [x] Vereinfachte Datumsangaben als ISO 8601 mit Offset
- [x] Filter *Status* und *Direction* (im Node gefiltert, weil die API sie nicht kennt)


## Phase 2 – Trigger erweitern (0.4.0) ✅

Ziel: Workflows können auf Zustellstatus reagieren und automatisch antworten.

- [x] Parameter **Trigger On**: `Incoming SMS` (Default, bisheriges Verhalten) | `Message Status`
- [x] **Message Status**, Entscheidung vom 12.12.2026: Variante b, kein Auto-Setup. Der Nutzer trägt die Production URL als *Status Callback URL* ein (Node oder Messaging Service).
  - Variante a (Status Callback eines Messaging Service automatisch setzen) bleibt eine mögliche Erweiterung, sobald die Messaging API v1 in IE1 geklärt ist.
- [x] Filter für Statuswerte (*Options → Statuses*)
- [x] **Reply With Text**: feste Antwort als TwiML `<Message>`. Expressions können die eingehende SMS nicht lesen, weil die Antwort vor dem Workflow rausgeht.
- [ ] ~~Using 'Respond to Webhook' Node~~: in 0.4.1 wieder entfernt. n8ns Respond-to-Webhook-Node akzeptiert nur die eingebauten Trigger (Webhook, Form, Chat, Wait). Dynamische Antworten laufen über **SMS → Send**.
- [ ] ~~MMS-Medien herunterladen~~: entfällt, MMS gibt es in IE1 nicht
- [x] Tests: Signatur, beide Events, Antwortmodi, Registrieren und Wiederherstellen der Nummer
- [ ] Manuell in IE1 prüfen: Eingang, Reply With Text, Status-Callback

**Fertig, wenn:** Eingang, Status und Auto-Reply in IE1 manuell geprüft sind und ein bestehender Workflow aus 0.1.x unverändert weiterläuft.

## Phase 3 – Voice (0.5.0) ✅

Entscheidung vom 12.12.2026: Voice wird gebaut. Laut Twilio-Doku gibt es Voice in US1, IE1 und AU1; in IE1/AU1 fehlen u. a. verifizierte Caller IDs und `<Connect><Room>`.

- [x] Neue Ressource **Call**
  - [x] **Make**: *Text vorlesen*, *TwiML* oder *URL*, Optionen *Status Callback* (+ Events), *Ring Timeout*, *Time Limit*, *Machine Detection*, *Record*
  - [x] **Get** / **Get Many** (Filter To, From, Status, Started After/Before/On) / **Hang Up** (`Status=completed`)
- [x] „Text vorlesen“ erzeugt TwiML mit `<Say language="…" voice="…">`
- [x] Trigger-Event **Incoming Call** (Nummer `VoiceUrl` setzen/wiederherstellen; Antwort: vorlesen, weiterleiten, ablehnen, auflegen)
- [x] Tests und README
- [x] Manuell geprüft: alle Voice-Funktionen aus 0.5.0 funktionieren (Rückmeldung vom 12.12.2026)
- [x] Trigger-Event **Call Status** → gebaut in 0.7.0

**Nachtrag 0.6.0:** Anrufe an Sprachagenten weitergeben
- [x] Antwort **Connect via SIP** (`<Dial><Sip>`, Digest-Auth, `X-`-Header), z. B. für ElevenLabs per SIP-Trunk
- [x] Antwort **Custom TwiML**
- [x] Prüfung von SIP-URI und TwiML beim Aktivieren
- [ ] Manuell prüfen: SIP-Weiterleitung aus IE1 zu ElevenLabs

## Phase 5 – Datenhygiene und Komfort (0.7.0) ✅

Entscheidung vom 13.12.2026: Als Nächstes kommen Funktionen, die die
DSGVO-Ausrichtung des Nodes stärken (Speicherbegrenzung nach Art. 5 Abs. 1 lit. e),
dazu das Call-Status-Event und Nummern-Dropdowns.

**Datenhygiene:**
- [x] **SMS → Redact**: Nachrichtentext leeren (`POST /Messages/{Sid}.json` mit `Body=""`); der Datensatz bleibt erhalten
- [x] **Call → Delete**: `DELETE /Calls/{Sid}.json` (nur beendete Anrufe)
- [x] **Purge** (SMS und Call): alles löschen bzw. schwärzen, was älter als X Tage ist, mit den Filtern von Get Many. Mit einem Schedule Trigger ergibt das eine automatische Löschfrist.
  - Sicherheitsnetz: Option *Dry Run* (standardmäßig an), die nur auflistet, was betroffen wäre
  - Entscheidung vom 13.12.2026: Standard bei SMS ist **Redact**, weil es weniger zerstört; *Delete* ist wählbar
- [x] Laufende Nachrichten und Anrufe werden übersprungen, bereits geschwärzte Nachrichten auch
- [ ] Manuell in IE1 prüfen: Redact, Delete und Purge (Twilio nennt keine Einschränkung für IE1, bestätigt sie aber auch nicht ausdrücklich)

**Trigger:**
- [x] Event **Call Status**: nimmt Status Callbacks von Anrufen entgegen (wie *Message Status* ohne Auto-Setup), mit Filter für Statuswerte (`initiated`, `ringing`, `answered`, `completed`, `busy`, `no-answer`, `failed`, `canceled`)

**Komfort:**
- [x] Nummern als Dropdown für *From* (SMS, Call) als Resource Locator (Liste oder freie Eingabe). Dafür Node-Version 1.1, Version 1 behält das Textfeld. Die Trigger-Nummer hatte schon ein Dropdown.
- [x] Tests, README, CHANGELOG

**Fertig, wenn:** Redact, Delete und Purge (inkl. Dry Run) in IE1 manuell geprüft sind und bestehende Workflows unverändert laufen.

## Phase 6 – Aufnahmen und Voicemail (0.8.0)

- [ ] Ressource **Recording**: Get, Get Many, Download (Audio als Binary), Delete
- [ ] Trigger-Antwort **Voicemail**: Ansage, dann `<Record>`; optional als Fallback nach einer erfolglosen Weiterleitung (Dial/SIP)
- [ ] Trigger-Event **Recording Completed** (Recording Status Callback), optional mit direktem Download der Aufnahme
- [ ] Vorab prüfen: Speicherort der Aufnahmen in IE1, Transkription in IE1 verfügbar?
- [ ] Tests, README, CHANGELOG

## Ideen ohne Termin

- **Call → Update**: laufenden Anruf mit neuem TwiML umleiten (Weiterleitung oder Ansage während des Gesprächs)
- **IVR / Gather**: Tastenwahl oder Spracheingabe; aufwendig, weil mehrere Webhook-Runden pro Anruf nötig sind
- **Lookup** (Nummernprüfung) und **Verify** (Einmalcodes): erst prüfen, ob Twilio sie in IE1 anbietet

## Phase 4 – Verifizierung und Verbreitung

- [ ] Prüfen, dass `n8n-node cloud-support` den Status „eligible“ meldet
- [ ] Den Node bei n8n zur Verifizierung einreichen (Creator Portal)
- [ ] npm-Veröffentlichung auf **Trusted Publishing (OIDC)** umstellen und das Secret `NPM_TOKEN` entfernen
- [x] Beispiel-Workflows (JSON) in `examples/`, im README verlinkt; CHANGELOG auf Englisch (Verifizierungsrichtlinie „English only“)
- [ ] README mit Screenshots und Abschnitt zur Datenresidenz
- [ ] GitHub: Issue-Templates und automatische Release-Notes

## Offene Entscheidungen

| # | Frage | Wann |
|---|---|---|
| 1 | ~~Test-Framework~~ → entschieden: vitest | Phase 0 |
| 2 | ~~Ressource umbenennen~~ → entschieden: bleibt „SMS“ | Phase 1 |
| 3 | ~~Status-Callback~~ → entschieden: manuell (b) | Phase 2 |
| 4 | ~~Voice nötig?~~ → entschieden: ja, gebaut in 0.5.0 | vor Phase 3 |
| 5 | ~~Purge-Standard bei SMS~~ → entschieden: Redact | Phase 5 |
