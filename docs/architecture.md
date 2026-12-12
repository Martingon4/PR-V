# Architecture

## Diagram

```mermaid
flowchart LR
    caller([Workshop volunteer<br/>hands busy]) -- phone call --> tv[Twilio Voice<br/>STT phone_call es-US<br/>TTS Polly Lupe-Generative]
    subgraph render[Render, free plan: taller-a-voz.onrender.com]
        voice[routes/voice.js<br/>TwiML]
        check{{auth.js<br/>X-Twilio-Signature<br/>or CallSid verification}}
        svc[services/calls.js<br/>per-turn idempotency<br/>per-call lock]
        engine[engine/dialog.js<br/>business rules]
        guide[(guides/*.json<br/>approved guide)]
        cfg[(config/workshop.json)]
        db[(Ephemeral SQLite<br/>requests, notes,<br/>history, calls)]
        panel[Web dashboard and simulator<br/>public/]
    end
    tv -- "POST /voice/incoming<br/>POST /voice/turn?turn=N" --> check --> voice --> svc
    check -. "trial account: confirm the call" .-> api[Twilio REST API]
    svc --> engine
    engine --> guide
    engine --> cfg
    svc --> db
    svc -- "SMS if the caller accepts" --> tm[Twilio Messaging]
    tm --> caller
    staff([Workshop staff<br/>or judges]) -- "HTTPS + HTTP Basic" --> panel
    panel -- "/api/tickets, /api/calls" --> db
    panel -- "/api/sim (simulator)" --> svc
```

Text version, for Devpost or other places that don't render Mermaid:

```
                                  ┌──────────── Render (free plan) ───────────────────────────────────────────┐
Caller ──call──▶ Twilio Voice ────┼─webhook─▶ signature or CallSid ─▶ routes/voice.js ─▶ services/calls.js  │
                     ▲            │           check (trial)                               │       │         │
                     └────────────┼──────────── TwiML (<Gather>, <Say>) ◀────────────────┘       │         │
                                  │                                    engine/dialog.js ◀─────────┤         │
                                  │                                    ├─ guides/*.json            │         │
                                  │                                    └─ config/workshop.json     │         │
Staff / judges ──HTTPS──▶ Web dashboard ──▶ /api ──▶ Ephemeral SQLite ◀───────────────────────────┤         │
                                  │        └─ Simulator ──▶ /api/sim ──▶ services/calls.js        │         │
                                  └────────────────────────────────────────────────────────────────┼─────────┘
                                                                                                   └──▶ Twilio Messaging (SMS)
```

"Ephemeral" means Render deletes the SQLite file when the free service spins down or restarts.

## One call turn

1. Twilio calls `POST /voice/incoming`. `auth.js` validates the `X-Twilio-Signature` header. On a trial account, Twilio's proxy doesn't sign requests, so the request is accepted only if the Twilio API confirms that the `CallSid` belongs to our account and started less than 15 minutes ago; the result is cached for the following turns. The server creates the call and answers with a greeting inside a `<Gather>` whose action is the absolute URL `https://<server>/voice/turn?turn=1`.
2. The caller speaks. Twilio sends `SpeechResult` (or `Digits`) to `/voice/turn?turn=1`. With `actionOnEmptyResult="true"`, silence also reaches the server.
3. `services/calls.js` takes the call's lock and checks the turn number:
   - if that turn was already processed (a Twilio retry), it returns the stored response;
   - if it's the expected turn, it runs the dialog engine and saves state, transcript and response in a single transaction.
4. The engine classifies the answer (`engine/intents.js`), decides the next guide step or the next question, and runs the side effects: look for duplicates, create the request, add a note or send an SMS.
5. The server answers with TwiML: another `<Gather>` with `turn=N+1`, or `<Say>` + `<Hangup>` at the end. For a dangerous condition with the `dial` mode, it answers with `<Dial>` to the safety contact.
6. When the call ends, Twilio calls `/voice/status` (only if the number has it configured; Twilio's trial screen doesn't allow it). If the flow hadn't finished, the call is recorded as `hung_up` and a request is never created.

## Idempotency

| Operation | Key |
|---|---|
| Webhook turn | `(CallSid, turn)` in `call_turns` |
| Create a request | `CallSid:ticket` (unique in `tickets`) |
| Add a note | `CallSid:note:<kind>:<request>` (unique in `ticket_notes`) |
| SMS | `CallSid:sms:<purpose>` in `messages`: a retry doesn't send the message again |

If the caller hangs up and calls again, the new call has a different `CallSid`. The search for open requests for the same machine and problem catches the case and asks whether it's the same one.

## Dialog phases

```mermaid
stateDiagram-v2
    [*] --> await_problem
    await_problem --> in_step: problem in the guide
    await_problem --> offer_ticket: not covered
    await_problem --> confirm_resolved_link: "already fixed" and an open request exists
    in_step --> in_step: next step (max 3)
    in_step --> offer_ticket: no applicable step / step limit / unclear answers
    in_step --> confirm_resolved_link: solved and an open request exists
    in_step --> [*]: solved, no open request
    offer_ticket --> confirm_duplicate: yes and an open request exists
    offer_ticket --> offer_sms: yes, request created
    offer_ticket --> [*]: no
    confirm_duplicate --> offer_sms: note added or new request
    offer_sms --> [*]
    confirm_resolved_link --> [*]: "reported solved" note, status unchanged
    note right of await_problem: A dangerous condition in any phase stops the diagnosis and applies the escalation
```

If SMS isn't available, the flow skips `offer_sms` and ends.
