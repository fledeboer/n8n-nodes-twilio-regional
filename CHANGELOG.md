# Changelog

## Unreleased

- Documentation: the changelog and the roadmap are now in English, as required for verified n8n community nodes.
- README: new section **Example workflows** with two importable workflows in `examples/`: an SMS auto-reply (`sms-auto-reply.json`) and a nightly purge that redacts SMS older than 30 days (`sms-retention-purge.json`, Dry Run on).

## 0.7.0

- New operation **SMS → Redact**: clears the text of a message at Twilio; the rest of the record is kept.
- New operation **Call → Delete**: deletes an ended call from the call log.
- New operations **SMS → Purge** and **Call → Purge**: delete or redact everything older than X days (optionally filtered by From, To and, for SMS, Direction). *Dry Run* is on by default and only lists the matches. Messages and calls that are still in progress, and messages that are already redacted, are skipped. Each result is returned as its own item with a `result` field; a failure does not stop the others.
- Trigger: new event **Call Status** for call status callbacks, with the filter *Options → Statuses*. Works in AU1 too.
- *From* in SMS → Send and Call → Make: pick one of the account's numbers (only SMS-capable or voice-capable ones) or enter a value. This comes with node version 1.1; existing nodes (version 1) keep the text field and continue to work unchanged.

## 0.6.0

- Trigger, *Incoming Call*: new responses **Connect via SIP** (SIP URI, optional username/password and custom `X-` headers, e.g. for an ElevenLabs voice agent) and **Custom TwiML** (your own `<Response>` document).
- The SIP URI and custom TwiML are validated on activation; invalid values prevent activation with a clear message.
- README: guide for ElevenLabs via SIP trunk, with a note on data residency.

## 0.5.0

- New resource **Call** with the operations **Make** (read text aloud, custom TwiML or URL; options Status Callback, Ring Timeout, Time Limit, Machine Detection, Record), **Get**, **Get Many** (filters To, From, Status, Started After/Before/On in the workflow's time zone) and **Hang Up**.
- Trigger: new event **Incoming Call**. Sets the number's voice webhook and restores it on deactivation. Responses: read text aloud, forward, reject or hang up.
- AU1 can be used for calls; SMS stays blocked there.
- Internal: operations split by resource (`actions/`), TwiML building blocks in `TwiML.ts`. Activations from 0.4.x are still reset correctly on deactivation.

## 0.4.1

- Trigger: the reply option *Using 'Respond to Webhook' Node* is removed. n8n's *Respond to Webhook* node only accepts n8n's own Webhook, Form, Chat and Wait nodes and failed with "No Webhook node found in the workflow". Triggers still set to this option now answer Twilio with empty TwiML.
- For replies that depend on the incoming SMS, the node and the README point to **SMS → Send** with `To = {{ $json.From }}`.

## 0.4.0

- Trigger: new setting **Trigger On** with *Incoming SMS* (previous behaviour, default) and *Message Status*.
- *Message Status* starts the workflow on status changes of a message. The Production URL is entered by hand as the Status Callback URL (in the node or in the Messaging Service); the trigger does not change anything in the Twilio account. *Options → Statuses* filters on single status values.
- *Incoming SMS*: new setting **Reply** with *No Reply* (default), *Reply With Text* (fixed reply via TwiML) and *Using 'Respond to Webhook' Node*.
- If an active trigger is switched from *Incoming SMS* to *Message Status*, the phone number's webhook is still restored on deactivation.

## 0.3.0

- Get Many: new filters **Status** and **Direction** (Twilio cannot filter by them, so the node filters the pages it reads; *Limit* counts matches only).
- Get Many: *Sent After*, *Sent Before* and *Sent On* are read in the workflow's time zone and checked to the second. Previously they were read in the n8n server's time zone. *Sent On* now covers the whole day in the workflow's time zone.
- Simplify: `date_created` and `date_sent` are returned as ISO 8601 in the workflow's time zone (e.g. `2026-12-12T14:56:15+01:00`). The raw output is unchanged.

## 0.2.0

- New operations **SMS → Get**, **SMS → Get Many** (Return All/Limit, filters To, From, Sent On/Before/After) and **SMS → Delete**.
- Get and Get Many return a simplified message by default (option *Simplify*).
- Send: new option *Validity Period (Seconds)*.
- Clear hints and links for common Twilio error codes (e.g. 20003, 21211, 21408, 21610).
- AU1: Twilio offers no SMS there. SMS operations and the trigger stop with a clear message before Twilio is called.
- MMS, scheduled sending and link shortening are left out on purpose, because Twilio does not support them in IE1.

## 0.1.2

- Unit tests with vitest for Region URLs, signature validation, form encoding and pagination; the tests run in CI.
- Request bodies may now contain a parameter more than once (arrays, e.g. for `MediaUrl`).
- New helper `twilioApiRequestAllItems` follows `next_page_uri` across all pages.
- Trigger: the phone number list now loads all pages, not just the first 1,000 numbers.
- Development: `@n8n/node-cli` updated to 1.6.0; Dependabot ignores major updates of TypeScript and ESLint.

## 0.1.1

- Publish configuration: `publishConfig.access` set to `public`, so that npm provenance can be generated for the first (new) package.

## 0.1.0

- First version: Twilio SMS node and trigger with Region selection (US1, IE1, AU1).
