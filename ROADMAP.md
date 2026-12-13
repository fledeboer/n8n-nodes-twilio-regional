# Roadmap: n8n-nodes-twilio-regional

Work plan for further development. Each phase ends with its own release
(bump the version in `package.json`, update `CHANGELOG.md`, commit, set a
tag → the publish workflow publishes it).

## Starting point (0.1.1)

| Area | Status |
|---|---|
| Credential | Region US1 / IE1 / AU1, Auth Token or API Key, optional Auth Token for webhook validation |
| Node `Twilio Regional` | Resource **SMS**, operation **Send**: From/To/Message, option *Status Callback URL*. A Messaging Service (`MG…`) in the *From* field is already recognised. `usableAsTool: true` is set. |
| Trigger | Incoming SMS on one number. Sets the `SmsUrl` on activation and restores it on deactivation. Validates the Twilio signature and answers with empty TwiML. |
| Tests | since 0.1.2: vitest, unit tests for `GenericFunctions.ts` |

> Correction to the first list of ideas: the Messaging Service as sender and
> `usableAsTool` already exist. They are therefore no longer part of the plan.

## Principles for all phases

- Stay with the programmatic style, because the trigger, pagination and signature validation need several dependent calls. Keep shared code in `GenericFunctions.ts`.
- For every new feature, first check whether Twilio offers it in **IE1 and AU1**. Anything that only exists in US1 is left out or clearly marked as "US1 only".
- Only non-breaking changes, so that `version: 1` can stay. New parameters get defaults that match the previous behaviour. If a breaking change cannot be avoided, `.agents/versioning.md` applies.
- Before every release: `npm run lint`, `npm run build` and the tests must pass. Then test manually in `npm run dev`.
- Move resource and operation definitions into their own files once the node grows (`nodes/TwilioRegional/descriptions/*.ts`).

---

## Phase 0 – Foundation (0.1.2)

Goal: be able to refactor safely before new features are added.

- [x] Set up tests (`vitest`, script `npm test`), add a CI job to `ci.yml`
- [x] Unit tests for `GenericFunctions.ts`:
  - [x] `getApiBaseUrl` for all three Regions and the fallback
  - [x] `isValidTwilioSignature` with the official example from the Twilio docs, with port variants and array parameters
  - [x] Form encoding in `twilioApiRequest` (mocked `httpRequestWithAuthentication`)
- [x] Extend `twilioApiRequest` so that a parameter may occur more than once. `MediaUrl` could be set several times in Phase 1; so far only `String(value)` is sent.
- [x] Helper `twilioApiRequestAllItems` for pagination via `next_page_uri`
- [x] Update `ROADMAP.md` and the README

**Done when:** CI runs lint, build and tests and everything is green.

## Phase 1 – Complete SMS (0.2.0) ✅

Goal: the node can fully manage messages, not just send them.

According to the Twilio docs, **IE1** has no MMS, no scheduled sending and no
link shortening, and **AU1** has no Programmable Messaging at all. Decision of
2026-12-12: anything that only exists in US1 is left out. AU1 is marked as not
supported for SMS.

**Extend Send (new options only, non-breaking):**
- [x] *Validity Period*
- [ ] ~~Media URLs (MMS)~~: dropped, not in IE1
- [ ] ~~Schedule / Cancel Scheduled~~: dropped, not in IE1
- [ ] ~~Shorten URLs~~: dropped, not in IE1
- [ ] ~~Max Price~~: dropped, has had no effect since 2024-06-03 according to Twilio
- [x] The resource stays "SMS", because without MMS there is no reason for "Message"

**New operations:**
- [x] **Get**: `GET /Messages/{Sid}.json`
- [x] **Get Many**: `Return All` / `Limit`, filters *To*, *From*, *Sent On/Before/After*
- [x] **Delete**: `DELETE /Messages/{Sid}.json`

**Quality:**
- [x] Option *Simplify* for Get and Get Many
- [x] Hints for common Twilio error codes
- [x] AU1: stop with a clear message (node and trigger)
- [x] Tests for the new operations (mocked HTTP responses)
- [x] README: operations and limitations
- [x] Check manually in IE1 with a real account (date filter works)

**Addendum 0.3.0 (after the live test):**
- [x] Date filters in the workflow's time zone, checked to the second
- [x] Simplified dates as ISO 8601 with offset
- [x] Filters *Status* and *Direction* (filtered in the node, because the API does not support them)


## Phase 2 – Extend the trigger (0.4.0) ✅

Goal: workflows can react to delivery status and reply automatically.

- [x] Parameter **Trigger On**: `Incoming SMS` (default, previous behaviour) | `Message Status`
- [x] **Message Status**, decision of 2026-12-12: option b, no auto-setup. The user enters the Production URL as the *Status Callback URL* (node or Messaging Service).
  - Option a (set the status callback of a Messaging Service automatically) remains a possible extension once the Messaging API v1 in IE1 is clarified.
- [x] Filter for status values (*Options → Statuses*)
- [x] **Reply With Text**: fixed reply as TwiML `<Message>`. Expressions cannot read the incoming SMS, because the reply goes out before the workflow runs.
- [ ] ~~Using 'Respond to Webhook' Node~~: removed again in 0.4.1. n8n's Respond to Webhook node only accepts the built-in triggers (Webhook, Form, Chat, Wait). Dynamic replies go through **SMS → Send**.
- [ ] ~~Download MMS media~~: dropped, there is no MMS in IE1
- [x] Tests: signature, both events, reply modes, registering and restoring the number
- [ ] Check manually in IE1: incoming SMS, Reply With Text, status callback

**Done when:** incoming SMS, status and auto-reply are checked manually in IE1 and an existing workflow from 0.1.x keeps running unchanged.

## Phase 3 – Voice (0.5.0) ✅

Decision of 2026-12-12: voice will be built. According to the Twilio docs, voice is available in US1, IE1 and AU1; IE1/AU1 lack, among other things, verified caller IDs and `<Connect><Room>`.

- [x] New resource **Call**
  - [x] **Make**: *read text aloud*, *TwiML* or *URL*, options *Status Callback* (+ events), *Ring Timeout*, *Time Limit*, *Machine Detection*, *Record*
  - [x] **Get** / **Get Many** (filters To, From, Status, Started After/Before/On) / **Hang Up** (`Status=completed`)
- [x] "Read text aloud" generates TwiML with `<Say language="…" voice="…">`
- [x] Trigger event **Incoming Call** (set/restore the number's `VoiceUrl`; responses: read aloud, forward, reject, hang up)
- [x] Tests and README
- [x] Checked manually: all voice features from 0.5.0 work (feedback of 2026-12-12)
- [x] Trigger event **Call Status** → built in 0.7.0

**Addendum 0.6.0:** hand calls over to voice agents
- [x] Response **Connect via SIP** (`<Dial><Sip>`, digest auth, `X-` headers), e.g. for ElevenLabs via SIP trunk
- [x] Response **Custom TwiML**
- [x] Validation of SIP URI and TwiML on activation
- [ ] Check manually: SIP forwarding from IE1 to ElevenLabs

## Phase 5 – Data hygiene and convenience (0.7.0) ✅

Decision of 2026-12-13: next come features that strengthen the node's GDPR
focus (storage limitation under Art. 5(1)(e)), plus the Call Status event and
phone number dropdowns.

**Data hygiene:**
- [x] **SMS → Redact**: clear the message text (`POST /Messages/{Sid}.json` with `Body=""`); the record is kept
- [x] **Call → Delete**: `DELETE /Calls/{Sid}.json` (ended calls only)
- [x] **Purge** (SMS and Call): delete or redact everything older than X days, with the filters of Get Many. Combined with a Schedule Trigger this gives an automatic retention period.
  - Safety net: option *Dry Run* (on by default), which only lists what would be affected
  - Decision of 2026-12-13: the default for SMS is **Redact**, because it is less destructive; *Delete* can be selected
- [x] Messages and calls in progress are skipped, and so are messages that are already redacted
- [ ] Check manually in IE1: Redact, Delete and Purge (Twilio lists no restriction for IE1, but does not confirm it explicitly either)

**Trigger:**
- [x] Event **Call Status**: receives call status callbacks (like *Message Status*, without auto-setup), with a filter for status values (`initiated`, `ringing`, `answered`, `completed`, `busy`, `no-answer`, `failed`, `canceled`)

**Convenience:**
- [x] Phone numbers as a dropdown for *From* (SMS, Call) as a resource locator (list or manual entry). This comes with node version 1.1; version 1 keeps the text field. The trigger's number already had a dropdown.
- [x] Tests, README, CHANGELOG

**Done when:** Redact, Delete and Purge (including Dry Run) are checked manually in IE1 and existing workflows run unchanged.

## Phase 6 – Recordings and voicemail (0.8.0)

- [ ] Resource **Recording**: Get, Get Many, Download (audio as binary), Delete
- [ ] Trigger response **Voicemail**: announcement, then `<Record>`; optionally as a fallback after an unsuccessful forward (Dial/SIP)
- [ ] Trigger event **Recording Completed** (recording status callback), optionally with a direct download of the recording
- [ ] Check first: where recordings are stored in IE1, and whether transcription is available in IE1
- [ ] Tests, README, CHANGELOG

## Ideas without a date

- **Call → Update**: redirect a call in progress with new TwiML (forward or announcement during the call)
- **IVR / Gather**: keypad or speech input; complex, because each call needs several webhook rounds
- **Lookup** (number validation) and **Verify** (one-time codes): first check whether Twilio offers them in IE1

## Phase 4 – Verification and adoption

- [ ] Check that `n8n-node cloud-support` reports the status "eligible"
- [ ] Submit the node to n8n for verification (Creator Portal)
- [ ] Switch npm publishing to **Trusted Publishing (OIDC)** and remove the `NPM_TOKEN` secret
- [x] Example workflows (JSON) in `examples/`, linked from the README; CHANGELOG and ROADMAP in English (verification guideline "English only")
- [ ] README with screenshots and a section on data residency
- [ ] GitHub: issue templates and automatic release notes

## Open decisions

| # | Question | When |
|---|---|---|
| 1 | ~~Test framework~~ → decided: vitest | Phase 0 |
| 2 | ~~Rename the resource~~ → decided: stays "SMS" | Phase 1 |
| 3 | ~~Status callback~~ → decided: manual (b) | Phase 2 |
| 4 | ~~Voice needed?~~ → decided: yes, built in 0.5.0 | before Phase 3 |
| 5 | ~~Purge default for SMS~~ → decided: Redact | Phase 5 |
