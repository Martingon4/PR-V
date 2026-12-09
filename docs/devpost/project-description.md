# Devpost project description (DRAFT)

> Draft for review. Do not submit until a real phone call has been tested and the placeholders below are filled in.

## Taller a voz: hands-free repair help for one specific machine

### The problem

In a community workshop, the person fixing a machine usually has both hands busy: holding a filament spool, a hex key, or a hot extruder. Looking up a troubleshooting guide on a phone or a laptop means stopping, wiping their hands, and losing their place. When the fix does not work, the next volunteer often has no record of what was already tried, so the same checks get repeated.

### Who it is for

Volunteers and staff in community workshops and makerspaces who maintain shared equipment, starting with one 3D printer (`DemoFDM-01`) and one problem: "the filament does not load."

### What it does

The person calls a phone number and describes the fault in Spanish. The agent:

1. Matches the description to the approved diagnostic guide for that machine.
2. Proposes **one step at a time** from the guide, asks what happened, and records the answer.
3. Stops after a configurable limit (3 steps per call in the demo).
4. If the problem is solved, it records the call outcome and creates nothing.
5. If it is not solved, it offers to create a repair request that already lists every step tried and every answer given.
6. Before creating a request, it looks for an open one for the same machine and problem and asks whether it is the same case. If it is, it adds the new information to that request instead of creating a duplicate.
7. If the caller accepts and SMS is configured, it texts them the request number.

Staff see requests, call logs and transcripts in a web dashboard. Only staff can change a request's status (`open`, `in_progress`, `resolved`, `closed`). If a caller says the issue was fixed, the agent adds a note and leaves the status for staff to decide.

### Call flow

```
Caller: "El filamento no carga."              (The filament won't load.)
Agent:  Step 1. Check the nozzle temperature on the screen. Does it reach 190 °C?
Caller: "Sí."
Agent:  Step 2. Cut the filament tip at an angle and load it again. Does it load now?
Caller: "No, sigue sin cargar."               (No, it still won't load.)
Agent:  Step 3. Start loading from the menu and watch the extruder gear. Does it turn?
Caller: "Sí."
Agent:  That was the 3-step limit and the problem continues. Should I create a repair request?
Caller: "Sí."
Agent:  I created request T-0001 with the steps we tried.
```

The new request appears in the dashboard with the three steps and the caller's answers.

### Safety and honesty by design

- **No improvising.** The agent is a deterministic state machine. It can only say the steps written in the approved guide. When the guide has no step for a result, it says so and offers a repair request.
- **Danger stops everything.** If the caller mentions smoke, sparks, a burning smell or an electric shock, the agent stops the diagnosis, reads the workshop's configured safety procedure and follows the configured escalation (SMS or call transfer to a contact). If no contact is configured, it says clearly that nobody was notified.
- **No promises.** The agent never gives response or repair times. Opening hours, priorities and response times are left as pending workshop settings.
- **Confirmation only after success.** The agent says an SMS was sent only after the Twilio API accepts it.
- **No duplicates on retries.** Webhook turns, ticket creation, notes and SMS all use idempotency keys, so a retried request or a repeated "yes" cannot create a second ticket.

### How we use Twilio

- **Programmable Voice** answers the call. Each turn is a TwiML `<Gather input="speech dtmf">` using the `phone_call` speech model in Spanish (`es-US`), with `actionOnEmptyResult` so silence is handled too. Twilio transcribes the caller's speech and our server answers with `<Say>` using the generative Amazon Polly `Lupe-Generative` voice (neutral Latin American Spanish). Keypad digits work as a fallback (1 = yes, 2 = no, 0 = request, 9 = repeat).
- **Webhook security:** every voice webhook is checked with the `X-Twilio-Signature` header.
- **Call status callbacks** let us log calls that end mid-diagnosis without creating a request.
- **Programmable Messaging** sends the optional SMS with the request number, and can send a safety alert to the workshop contact.
- **`<Dial>`** can transfer the call to the workshop's safety contact when that escalation mode is configured.

### How we built it

Node.js and Express, the official `twilio` SDK, and SQLite through Node's built-in `node:sqlite`. The dialog engine is separate from Twilio, so the same rules run in a browser call simulator for development and in real phone calls. Business rules (step limit, duplicate statuses, safety procedure, pending settings) live in a JSON config file, and the diagnostic guide is a separate JSON file the workshop can review and approve.

### Challenges

- Spanish yes/no detection from speech: "ya no carga" (it no longer loads) is a "no", while "ya carga, no hay problema" is a "solved". Ambiguous answers such as "sí, pero no carga" make the agent ask again instead of guessing.
- "Descargar el filamento" (unload the filament) contains the word "carga" but is a different problem, so the guide has exclusion terms.

### What's next

- Test with real calls in a noisy workshop and tune the speech hints.
- Let staff edit and approve guides from the dashboard.
- Support more machines, each with its own approved guide.

### Status and test access

- Tested: browser simulator, signed webhook requests against the local server, and 33 automated tests covering every business rule.
- **Real phone call: PENDING.** <!-- Replace with "Tested on YYYY-MM-DD" only after a real call works. -->
- Test phone number: **PENDING** (see `docs/devpost/test-access.md`).
- Demo video: **PENDING YouTube link**.

### Built with

`twilio-voice` · `twilio-sms` · `twiml` · `node.js` · `express` · `sqlite`
