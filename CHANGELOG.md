# Changelog

## 0.7.0

- Neue Operation **SMS → Redact**: leert den Text einer Nachricht bei Twilio, der Rest des Datensatzes bleibt.
- Neue Operation **Call → Delete**: löscht einen beendeten Anruf aus dem Anrufprotokoll.
- Neue Operationen **SMS → Purge** und **Call → Purge**: löschen bzw. schwärzen alles, was älter als X Tage ist (optional gefiltert nach From, To und bei SMS nach Direction). *Dry Run* ist standardmäßig an und listet nur auf. Nachrichten und Anrufe, die noch laufen, sowie bereits geschwärzte Nachrichten werden übersprungen. Jedes Ergebnis kommt als eigenes Item mit `result` zurück; ein Fehler stoppt die übrigen nicht.
- Trigger: neues Ereignis **Call Status** für die Status Callbacks von Anrufen, mit Filter *Options → Statuses*. Funktioniert auch in AU1.
- *From* bei SMS → Send und Call → Make: Auswahl aus den Nummern des Kontos (nur SMS- bzw. sprachfähige) oder freie Eingabe. Dafür gibt es die Node-Version 1.1; bestehende Nodes (Version 1) behalten das Textfeld und laufen unverändert weiter.

## 0.6.0

- Trigger, *Incoming Call*: neue Antworten **Connect via SIP** (SIP-URI, optional Benutzername/Passwort und eigene `X-`-Header, z. B. für einen ElevenLabs-Sprachagenten) und **Custom TwiML** (eigenes `<Response>`-Dokument).
- SIP-URI und eigenes TwiML werden beim Aktivieren geprüft; fehlerhafte Angaben verhindern die Aktivierung mit einer verständlichen Meldung.
- README: Anleitung für ElevenLabs per SIP-Trunk, mit Hinweis zur Datenresidenz.

## 0.5.0

- Neue Ressource **Call** mit den Operationen **Make** (Text vorlesen, eigenes TwiML oder URL; Optionen Status Callback, Ring Timeout, Time Limit, Machine Detection, Record), **Get**, **Get Many** (Filter To, From, Status, Started After/Before/On in der Zeitzone des Workflows) und **Hang Up**.
- Trigger: neues Ereignis **Incoming Call**. Setzt den Voice-Webhook der Nummer und stellt ihn beim Deaktivieren wieder her. Antworten: Text vorlesen, weiterleiten, ablehnen oder auflegen.
- AU1 ist für Anrufe nutzbar; SMS bleibt dort gesperrt.
- Intern: Operationen nach Ressourcen getrennt (`actions/`), TwiML-Bausteine in `TwiML.ts`. Aktivierungen aus 0.4.x werden beim Deaktivieren weiterhin korrekt zurückgesetzt.

## 0.4.1

- Trigger: Die Antwort-Option *Using 'Respond to Webhook' Node* ist entfernt. n8ns *Respond to Webhook*-Node akzeptiert nur n8ns eigene Webhook-, Form-, Chat- und Wait-Nodes und brach mit „No Webhook node found in the workflow“ ab. Trigger, die noch auf diese Option gestellt sind, antworten Twilio jetzt mit leerem TwiML.
- Für Antworten, die von der eingehenden SMS abhängen, weisen Node und README auf **SMS → Send** mit `To = {{ $json.From }}` hin.

## 0.4.0

- Trigger: neue Auswahl **Trigger On** mit *Incoming SMS* (bisheriges Verhalten, Standard) und *Message Status*.
- *Message Status* startet den Workflow bei Statusänderungen einer Nachricht. Die Production URL wird von Hand als Status Callback URL eingetragen (im Node oder im Messaging Service); der Trigger ändert am Twilio-Konto nichts. Mit *Options → Statuses* lässt sich auf einzelne Statuswerte filtern.
- *Incoming SMS*: neue Auswahl **Reply** mit *No Reply* (Standard), *Reply With Text* (feste Antwort per TwiML) und *Using 'Respond to Webhook' Node*.
- Wechselt ein aktiver Trigger von *Incoming SMS* zu *Message Status*, wird der Webhook der Telefonnummer beim Deaktivieren trotzdem wiederhergestellt.

## 0.3.0

- Get Many: neue Filter **Status** und **Direction** (Twilio kann danach nicht filtern, der Node filtert die gelesenen Seiten selbst; *Limit* zählt nur Treffer).
- Get Many: *Sent After*, *Sent Before* und *Sent On* werden in der Zeitzone des Workflows gelesen und sekundengenau geprüft. Bisher wurden sie in der Zeitzone des n8n-Servers gelesen. *Sent On* umfasst jetzt den ganzen Tag in der Zeitzone des Workflows.
- Simplify: `date_created` und `date_sent` werden als ISO 8601 in der Zeitzone des Workflows ausgegeben (z. B. `2026-12-12T14:56:15+01:00`). Die Rohausgabe bleibt unverändert.

## 0.2.0

- Neue Operationen **SMS → Get**, **SMS → Get Many** (Return All/Limit, Filter To, From, Sent On/Before/After) und **SMS → Delete**.
- Get und Get Many geben standardmäßig eine vereinfachte Nachricht zurück (Option *Simplify*).
- Send: neue Option *Validity Period (Seconds)*.
- Verständliche Hinweise und Links für häufige Twilio-Fehlercodes (z. B. 20003, 21211, 21408, 21610).
- AU1: Twilio bietet dort kein SMS an. SMS-Operationen und Trigger brechen mit einer klaren Meldung ab, bevor Twilio aufgerufen wird.
- MMS, geplanter Versand und Link-Shortening sind bewusst nicht enthalten, weil Twilio sie in IE1 nicht unterstützt.

## 0.1.2

- Unit-Tests mit vitest für Regions-URLs, Signaturprüfung, Form-Encoding und Pagination; Tests laufen in der CI.
- Request-Bodys dürfen jetzt Parameter mehrfach enthalten (Arrays, z. B. für `MediaUrl`).
- Neuer Helfer `twilioApiRequestAllItems` folgt `next_page_uri` über alle Seiten.
- Trigger: Die Auswahl der Telefonnummern lädt jetzt alle Seiten, nicht nur die ersten 1000 Nummern.
- Entwicklung: `@n8n/node-cli` auf 1.6.0 aktualisiert; Dependabot ignoriert Major-Updates von TypeScript und ESLint.

## 0.1.1

- Publish-Konfiguration: `publishConfig.access` auf `public` gesetzt, damit npm-Provenance für das erste (neue) Paket erzeugt werden kann.

## 0.1.0

- Erste Version: Twilio-SMS-Node und Trigger mit Regionsauswahl (US1, IE1, AU1).
