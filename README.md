# n8n-nodes-twilio-regional

An [n8n](https://n8n.io) community node for Twilio SMS and calls that lets you
choose the **Twilio Region** your requests go to: United States (US1), Ireland
(IE1) or Australia (AU1). Twilio offers SMS only in US1 and IE1; calls work in
all three (see [Limitations](#limitations)).

Twilio credentials only work in the Region they were created in. n8n's built-in
Twilio node always talks to the default (US1) hosts, so an API key created in
Ireland is rejected with `401`. This package adds the missing Region setting.

It is an independent project, written from scratch, and is not affiliated with
Twilio or n8n.

## Why this node exists

The goal behind this package is to run SMS workflows as close to GDPR
compliance as possible, with message data processed and stored in the EU.
Twilio supports this with its Ireland Region (IE1), but n8n's official Twilio
nodes only offer the US Region. That left two options: wait for n8n to add
Region support, hoping it comes soon, or build a community node. I chose the
second and built it with the help of [Claude](https://claude.com).

Using IE1 keeps your Twilio message data in the EU. It does not make a
workflow GDPR compliant on its own: where n8n runs, what other nodes do with
the data, and your agreements with Twilio still matter.

## What is included

| Part | What it does |
| --- | --- |
| **Twilio Regional API** credential | Auth Token or API Key, plus the Region |
| **Twilio Regional** node | Sends SMS, reads, redacts and deletes them; makes, reads, ends and deletes calls; purges old SMS and calls |
| **Twilio Regional Trigger** node | Starts a workflow when an SMS or a call arrives at one of your Twilio phone numbers, or the status of a message or call changes |

## Installation

Self-hosted n8n: **Settings → Community Nodes → Install**, then enter
`n8n-nodes-twilio-regional`. See the
[n8n documentation](https://docs.n8n.io/integrations/community-nodes/installation/)
for details.

## Credentials

1. In the Twilio Console, switch the Region selector to the Region you want
   **before** you create the API key. Each key belongs to exactly one Region.
2. In n8n, create a **Twilio Regional API** credential:
   - **Region**: the Region the key was created in.
   - **Auth Type**: `API Key` (recommended) or `Auth Token`.
   - **Account SID**: starts with `AC`.
   - **API Key SID** (starts with `SK`) and **API Key Secret**, or the **Auth Token**.
   - **Auth Token for Webhook Validation** (API Key only, optional): the Auth
     Token of the same Region. Twilio signs incoming webhooks with the Auth
     Token, so the trigger needs it to validate requests. It is never sent to
     Twilio.

| Region | API host |
| --- | --- |
| US1 | `api.twilio.com` |
| IE1 | `api.dublin.ie1.twilio.com` |
| AU1 | `api.sydney.au1.twilio.com` |

## Twilio Regional node

**SMS → Send**

- **From**: pick one of the account's SMS-capable numbers from the list, or
  enter a phone number in E.164 format, an alphanumeric sender ID or a
  Messaging Service SID (`MG…`). Nodes added before 0.7.0 (node version 1)
  keep the plain text field.
- **To**: the recipient in E.164 format.
- **Message**: the text, up to 1,600 characters.
- **Options**
  - **Status Callback URL**: called by Twilio on delivery status changes.
  - **Validity Period (Seconds)**: 1 to 36,000. Messages still queued after
    this time fail instead of being delivered late.

The node returns Twilio's Message resource.

**SMS → Get**: one message by its SID (`SM…` or `MM…`).

**SMS → Get Many**: messages from the message log, all of them or up to a
limit. Filters:

- **To**, **From**
- **Sent After**, **Sent Before** (inclusive) and **Sent On** (a whole day).
  Times are read in the **workflow's time zone** (workflow settings), not in
  UTC. With the time zone Europe/Berlin, *Sent After* 2026-12-12 00:00 means
  2026-12-11 23:00 UTC.
- **Status** and **Direction**. Twilio cannot filter by these, so the node
  reads the log page by page and filters it itself. On a large log without
  other filters this can take many requests.

Twilio's API compares sent dates only by UTC day, so the node narrows the
request to the matching days and checks the exact times itself.

Get and Get Many return a simplified message (SID, status, direction, numbers,
text, segments, price, error, dates) unless **Simplify** is turned off. The
simplified dates are ISO 8601 in the workflow's time zone, e.g.
`2026-12-12T14:56:15+01:00`; the raw output keeps Twilio's UTC format
(`Sat, 12 Dec 2026 13:56:15 +0000`).

**SMS → Delete**: removes a message from the message log. This cannot be
undone.

**SMS → Redact**: removes the text of a message at Twilio and keeps the rest
of the record (numbers, dates, price). This cannot be undone either.

**SMS → Purge**: deletes or redacts every message sent more than **Older Than
(Days)** days ago, optionally only those **From** or **To** a number or in a
**Direction**. Run on a schedule, it gives you a fixed retention period for
message content (GDPR Art. 5(1)(e), storage limitation).

- **Action**: **Redact** (default) or **Delete**.
- **Dry Run** is on by default: the node only lists what it would change.
  Turn it off to purge.
- Messages still on their way (queued, sending, …) are skipped, and so are
  messages that are already redacted.
- The node returns one item per message with `result` set to `dryRun`,
  `redacted`, `deleted` or `failed` (with `error` and `errorCode`). A failure
  does not stop the other messages.

Messages are stored in the Region that handled them, so Get, Get Many and
Delete only see messages of the credential's Region.

For common Twilio error codes (wrong Region credentials, invalid numbers,
missing geo permissions, unsubscribed recipients) the node adds a hint and a
link to Twilio's error reference.

### Calls

**Call → Make** starts an outgoing call.

- **From**: one of the account's voice-capable numbers from the list, or a
  number entered in E.164 format. Verified caller IDs are not supported in IE1
  and AU1.
- **To**: the number to call, in E.164 format.
- **Content**: what happens when the call is answered:
  - **Read Text Aloud**: Twilio reads **Text** in the chosen **Language**,
    optionally with a **Voice** such as `Polly.Vicki-Neural`, then hangs up.
  - **TwiML**: your own TwiML, e.g. `<Response><Say>Hallo</Say></Response>`.
  - **URL**: Twilio fetches the TwiML from this URL (GET or POST).
- **Options**: Status Callback URL and the events it is called for, Ring
  Timeout, Time Limit, Machine Detection (charged extra by Twilio) and Record.

**Call → Get**: one call by its SID (`CA…`).

**Call → Get Many**: calls from the call log, with the filters **To**,
**From**, **Status** and **Started After / Before / On**. Like for SMS, the
times are read in the workflow's time zone and checked to the second.

**Call → Hang Up**: ends a call that is queued, ringing or in progress.

**Call → Delete**: removes an ended call from the call log. This cannot be
undone.

**Call → Purge**: deletes every ended call that started more than **Older
Than (Days)** days ago, optionally only those **From** or **To** a number.
**Dry Run** and the output work like for SMS → Purge. Calls that have not
ended are skipped.

Get and Get Many return a simplified call (SID, status, direction, numbers,
duration, price, answered by, start and end time) unless **Simplify** is
turned off.

## Twilio Regional Trigger node

**Trigger On** decides what starts the workflow.

### Incoming SMS

Pick one of your phone numbers. While the workflow is active, the node sets
the number's messaging webhook ("A message comes in") to the workflow's webhook
URL through the Twilio API. When you deactivate the workflow it puts the
previous webhook back, unless someone changed it in the meantime.

Each incoming SMS produces one item with the fields Twilio sends, for example
`From`, `To`, `Body`, `MessageSid` and `NumSegments`.

**Reply** decides what the sender gets back:

- **No Reply** (default): an empty TwiML response, no SMS is sent.
- **Reply With Text**: a fixed reply, sent right away. Expressions in the text
  cannot read the incoming SMS, because the reply goes out before the workflow
  runs.

For a reply that depends on the incoming SMS (or takes longer to build), add
the **Twilio Regional** node with **SMS → Send** to the workflow and set **To**
to `{{ $json.From }}` and **From** to `{{ $json.To }}` of the trigger item.
n8n's *Respond to Webhook* node cannot be used: it only works with n8n's own
Webhook, Form, Chat and Wait nodes.

### Incoming Call

Pick one of your phone numbers. While the workflow is active, the node sets
the number's voice webhook ("A call comes in") to the workflow and restores
the previous one when the workflow is deactivated. This works in AU1 too.

Each call produces one item with Twilio's fields, for example `CallSid`,
`From`, `To` and `CallStatus`. **Response** decides what the caller gets, right
away and before the workflow runs:

- **Read Text Aloud** (default): Twilio reads a text, then hangs up.
- **Forward Call**: connects the caller to another number.
- **Connect via SIP**: connects the caller to a SIP endpoint, for example a
  voice agent. Optional: username and password for digest authentication, and
  custom SIP headers (names start with `X-`, together at most 1,024
  characters). Twilio adds the Call SID by itself.
- **Custom TwiML**: your own TwiML, as one `<Response>` element, for anything
  else, e.g. `<Connect><Stream>` to a WebSocket.
- **Reject**: rejects the call without answering it.
- **Hang Up**: answers and ends the call.

The node checks the SIP URI and custom TwiML when the workflow is activated.

#### Example: ElevenLabs voice agent

1. In ElevenLabs, open **Telephony → Import number → From SIP Trunk**, enter
   your Twilio number in E.164 format and assign the agent.
2. In the trigger, choose **Incoming Call**, your number and **Response →
   Connect via SIP** with
   `sip:+4930123456@sip.rtc.elevenlabs.io:5061;transport=tls` (your number
   before the `@`, with the same leading `+` as in ElevenLabs).
3. Optional: pass data to the agent with SIP headers such as `X-Customer-ID`;
   ElevenLabs offers them to the agent as dynamic variables.

The call audio is then processed by ElevenLabs. ElevenLabs offers EU data
residency only on Enterprise plans, with its own SIP address; see
[ElevenLabs data residency](https://elevenlabs.io/docs/overview/administration/data-residency).
Twilio does not list `<Dial><Sip>` among the features missing in IE1, but does
not confirm it explicitly either.

### Message Status

Starts the workflow whenever Twilio reports a delivery status change of a
message, for example `queued`, `sent`, `delivered`, `failed` or `undelivered`.
The node does not change anything in your Twilio account. Instead, copy the
trigger's **Production URL** into one of these:

- **Status Callback URL** (Options) of the Twilio Regional node, for the
  messages it sends, or
- the status callback of a Messaging Service in the Twilio Console, for every
  message of that service.

Each status change produces one item with Twilio's fields, for example
`MessageSid`, `MessageStatus`, `To`, `ErrorCode`. **Options → Statuses** limits
the workflow to some statuses, for example only `failed` and `undelivered`.

### Call Status

Starts the workflow when Twilio reports a status change of a call, for
example `ringing`, `in-progress` (answered), `completed`, `busy` or
`no-answer`. Like *Message Status*, it does not change your Twilio account.
Copy the trigger's **Production URL** into one of these:

- **Status Callback URL** (Call → Make → Options) of the Twilio Regional node,
  for the calls it makes. **Status Callback Events** there sets which changes
  Twilio reports; without it, Twilio reports only the end of the call.
- **Call status changes** of a phone number in the Twilio Console, for the
  calls to that number.

Each status change produces one item with Twilio's fields, for example
`CallSid`, `CallStatus`, `CallDuration`, `From`, `To`. **Options → Statuses**
limits the workflow to some statuses. This event also works with AU1.

### Signature validation

**Validate Twilio Signature** is on by default. The node then rejects every
request without a valid `X-Twilio-Signature` header with `401`. This needs the
Auth Token of the Region in the credential; without it the workflow cannot be
activated. Turn the option off only if you accept that anyone who knows the
webhook URL can start the workflow.

The signature covers the exact URL Twilio calls. n8n must therefore know its
public address (`WEBHOOK_URL`), and a reverse proxy in front of it must not
rewrite the path.

### Using a Region other than US1 for incoming SMS

A phone number processes incoming messages in one Region at a time. Route the
number to the Region of your credential first: in the Twilio Console open the
number, go to the **Regional** tab and change the active Region. Otherwise the
webhook this node sets is stored in a Region that does not handle the number's
traffic.

If the number belongs to a Messaging Service, the service's inbound settings
can take precedence over the number's webhook.

## Example workflows

The [`examples`](examples) folder holds workflows you can import into n8n:
open a workflow, choose **⋯ → Import from File** (or paste the file's content
into the canvas), then select your **Twilio Regional API** credential in each
Twilio Regional node.

- [`sms-auto-reply.json`](examples/sms-auto-reply.json): the trigger
  (**Incoming SMS**) starts the workflow for every SMS that arrives at your
  number, and **SMS → Send** answers the sender. *To* is
  `{{ $json.From }}` and *From* is `{{ $json.To }}` of the trigger item. Pick
  your phone number in the trigger, then activate the workflow.
- [`sms-retention-purge.json`](examples/sms-retention-purge.json): a Schedule
  Trigger runs every night at 3:00 and **SMS → Purge** redacts the text of all
  messages older than 30 days. **Dry Run** is on, so the first runs only list
  what would be redacted. Check the output, then turn Dry Run off. Use this to
  enforce a retention period for message content.

## Limitations

- SMS and calls only. WhatsApp and MMS are not covered.
- **AU1**: Twilio lists Programmable Messaging only for US1 and IE1; AU1 offers
  Voice and SIP Trunking. With an AU1 credential, calls work, while the SMS
  operations and the SMS trigger events stop with an error before calling
  Twilio.
- **Voice in IE1 and AU1**: Twilio does not support some voice features there,
  among them verified caller IDs and `<Connect><Room>`. See
  [Regional product and feature availability](https://www.twilio.com/docs/global-infrastructure/regional-product-and-feature-availability).
- **IE1**: Twilio does not support MMS, message scheduling or link shortening
  in IE1. The node therefore offers none of them. See
  [Messaging feature availability in IE1](https://www.twilio.com/docs/global-infrastructure/messaging-eu-feature-availability).
- The node is tested against the request signing of the official Twilio SDK
  and against mocked API responses, not yet against every Region live.

## Development

The project uses n8n's `n8n-node` CLI.

```bash
npm install
npm run build
npm run lint
npm test      # runs the unit tests (vitest)
npm run dev   # starts n8n with the node loaded (needs Docker)
```

Releases are published to npm from GitHub Actions with provenance, see
`.github/workflows/publish.yml`.

## Resources

- [Twilio Regions: managing regional API credentials](https://www.twilio.com/docs/global-infrastructure/manage-regional-api-credentials)
- [Programmable Messaging API with Twilio Regions](https://www.twilio.com/docs/global-infrastructure/messaging-api-with-twilio-regions)
- [Twilio webhook security](https://www.twilio.com/docs/usage/webhooks/webhooks-security)
- [n8n community nodes](https://docs.n8n.io/integrations/community-nodes/)

## License

[MIT](LICENSE.md)
