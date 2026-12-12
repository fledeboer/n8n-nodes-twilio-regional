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


## Phase 2 – Trigger erweitern (0.4.0)

Ziel: Workflows können auf Zustellstatus reagieren und automatisch antworten.

- [ ] Parameter **Event** im Trigger: `Incoming Message` (Default, bisheriges Verhalten) | `Message Status`
- [ ] **Message Status**: Hier ist eine Entscheidung nötig, wie der Callback registriert wird:
  - a) **Messaging Service** wählen, dann den `StatusCallback` des Service setzen und wiederherstellen (Messaging API v1, eigener Host `messaging.{edge}.{region}.twilio.com`, in den Regionen verifizieren)
  - b) Kein Auto-Setup: Der Trigger zeigt seine URL an, und der Nutzer trägt sie im Send-Node unter *Status Callback URL* ein
  - Empfehlung: zuerst b), weil es einfach und überall lauffähig ist. a) folgt, sobald die Verfügbarkeit in den Regionen geklärt ist.
- [ ] Filter für Statuswerte (`delivered`, `failed`, `undelivered`, …)
- [ ] **Auto-Reply**: optionale Antwort im Trigger, als TwiML `<Message>` (Text mit Expressions)
- [ ] Optional: Response-Modus „Antwort aus dem Workflow“ (`responseMode: 'responseNode'`) für dynamische Antworten
- [ ] Bei MMS-Eingang (nur US1): Medien (`MediaUrl0..n`) optional als Binärdaten herunterladen
- [ ] Tests: Webhook-Handler mit gültiger und ungültiger Signatur sowie für beide Events

**Fertig, wenn:** Eingang, Status und Auto-Reply in IE1 manuell geprüft sind und ein bestehender Workflow aus 0.1.x unverändert weiterläuft.

## Phase 3 – Voice (0.5.0)

Vorher klären: Voice-API-Verfügbarkeit und Einschränkungen in IE1/AU1 laut Twilio-Doku.

- [ ] Neue Ressource **Call**
  - [ ] **Make**: `POST /Calls.json` mit *TwiML* (z. B. `<Say>`-Ansage) oder *URL*, Optionen *Status Callback*, *Timeout*, *Machine Detection*
  - [ ] **Get** / **Get Many** / **Hang Up** (`Status=completed`)
- [ ] Hilfsfeld „Ansagetext“: Daraus wird automatisch TwiML mit `<Say language="de-DE">` erzeugt
- [ ] Trigger-Event `Incoming Call` (Nummer `VoiceUrl` setzen/wiederherstellen, TwiML-Antwort)
- [ ] Tests und README

## Phase 4 – Verifizierung und Verbreitung

- [ ] Prüfen, dass `n8n-node cloud-support` den Status „eligible“ meldet
- [ ] Den Node bei n8n zur Verifizierung einreichen (Creator Portal)
- [ ] npm-Veröffentlichung auf **Trusted Publishing (OIDC)** umstellen und das Secret `NPM_TOKEN` entfernen
- [ ] README mit Screenshots, Beispiel-Workflow (JSON) und Abschnitt zur Datenresidenz
- [ ] GitHub: Issue-Templates und automatische Release-Notes

## Offene Entscheidungen

| # | Frage | Wann |
|---|---|---|
| 1 | ~~Test-Framework~~ → entschieden: vitest | Phase 0 |
| 2 | ~~Ressource umbenennen~~ → entschieden: bleibt „SMS“ | Phase 1 |
| 3 | Status-Callback per Messaging Service automatisch registrieren (a) oder manuell (b)? | Phase 2 |
| 4 | Ist Voice überhaupt nötig, oder reicht Messaging? | vor Phase 3 |
