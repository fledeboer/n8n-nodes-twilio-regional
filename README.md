# n8n-nodes-twilio-regional

An [n8n](https://n8n.io) community node for Twilio SMS that lets you choose the
**Twilio Region** your requests go to: United States (US1), Ireland (IE1) or
Australia (AU1).

Twilio credentials only work in the Region they were created in. n8n's built-in
Twilio node always talks to the default (US1) hosts, so an API key created in
Ireland is rejected with `401`. This package adds the missing Region setting.

It is an independent project, written from scratch, and is not affiliated with
Twilio or n8n.

## What is included

| Part | What it does |
| --- | --- |
| **Twilio Regional API** credential | Auth Token or API Key, plus the Region |
| **Twilio Regional** node | Sends an SMS |
| **Twilio Regional Trigger** node | Starts a workflow when an SMS arrives at one of your Twilio phone numbers |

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

- **From**: a Twilio phone number in E.164 format, an alphanumeric sender ID,
  or a Messaging Service SID (`MG…`).
- **To**: the recipient in E.164 format.
- **Message**: the text.
- **Options → Status Callback URL**: called by Twilio on delivery status changes.

The node returns Twilio's Message resource.

## Twilio Regional Trigger node

Pick one of your phone numbers. While the workflow is active, the node sets
the number's messaging webhook ("A message comes in") to the workflow's webhook
URL through the Twilio API. When you deactivate the workflow it puts the
previous webhook back, unless someone changed it in the meantime.

Each incoming SMS produces one item with the fields Twilio sends, for example
`From`, `To`, `Body`, `MessageSid` and `NumSegments`. The node answers Twilio
with an empty TwiML response, so no reply SMS is sent. To reply, use the
Twilio Regional node later in the workflow.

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

## Limitations

- SMS only. Calls, WhatsApp and MMS are not covered.
- Version 0.1.0 is tested against the request signing of the official Twilio
  SDK and against mocked API responses, not yet against every Region live.
  AU1 in particular is unverified; check Twilio's regional product
  availability before relying on it.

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
