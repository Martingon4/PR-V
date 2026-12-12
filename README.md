# Taller a voz

Hands-free phone assistance for repairing **one specific machine** in a community workshop.

The person calls and describes the fault. The agent follows the approved diagnostic guide for that machine: it proposes one step at a time, asks what happened and records the result. If the problem isn't solved, it creates a repair request with the steps already tried, which staff see in a web dashboard.

The MVP covers only the `DemoFDM-01` 3D printer and the problem "the filament won't load" ("el filamento no carga").

The calls, the agent's voice and the staff dashboard are in Spanish. The documentation is in English.

> **Status (December 9, 2026)**
> - **Deployed** on Render (free plan): <https://taller-a-voz.onrender.com>. The dashboard asks for a username and password.
> - **Real calls:** made with a Twilio trial account. The call connects, the agent greets the caller and understands speech (Twilio recognized the phrases with confidence between 0.80 and 0.97). **The full demo path (3 steps, then a request created) has not yet been completed on a real call.**
> - **Simulator and automated tests:** the full path and every business rule work (`npm test`).

## How it works

```
Caller ──call──▶ Twilio Voice ──webhook──▶ Server on Render (Node.js + Express)
                   ▲  │ <Gather> speech → text        │
                   │  └──────────── TwiML <Say> ◀─────┤ dialog engine (approved guide)
                   │                                  │
              SMS (optional) ◀── Twilio Messaging ◀───┤
                                                      ▼
                                SQLite: requests, notes, calls
                                                      ▲
                                 Staff dashboard ─────┘ (statuses, notes, simulator)
```

More detail in [docs/architecture.md](docs/architecture.md).

- **Twilio Programmable Voice** answers the call. Each turn is a `<Gather input="speech dtmf">` with the `phone_call` model in `es-US`, because that model doesn't support `es-MX`. Twilio turns speech into text and sends it to the server, which answers with TwiML: `<Say>` with the generative female voice `Polly.Lupe-Generative` (neutral Latin American Spanish, beta in Twilio). Change the voice in `voice.ttsVoice` in `config/workshop.json`.
- **The dialog engine is deterministic.** There is no language model: the agent only says the steps written in `guides/`. If no step applies, it doesn't improvise and offers to create a request.
- **Twilio Messaging** sends an SMS with the request number if the caller accepts.
- **Keypad fallback:** `1` = yes, `2` = no, `0` = create a request, `9` = repeat.

## MVP business rules

These are starting values for the demo, configurable in [`config/workshop.json`](config/workshop.json) and in the guide [`guides/DemoFDM-01.filament-not-loading.json`](guides/DemoFDM-01.filament-not-loading.json). **They are not the policies of a real workshop.**

| Rule | Where it's configured |
|---|---|
| Only `DemoFDM-01` and "the filament won't load" | `machine`, guide file |
| Only steps from the approved guide are suggested; if no step applies, a request is offered | guide file (`noApplicableStep`) |
| At most 3 steps per call; after that a request is offered | `dialog.maxStepsPerCall` or `MAX_STEPS_PER_CALL` |
| A request is created if the caller asks for it, if the problem isn't in the guide, or if the steps run out | dialog engine |
| If it was solved, no request is created; the call outcome is recorded | dialog engine |
| Before creating one, the agent looks for an open request for the same machine and problem and asks if it's the same case | `tickets.duplicateCheckStatuses` (default `open` and `in_progress`) |
| Statuses: `open`, `in_progress`, `resolved`, `closed`. The agent creates requests and adds notes; only staff change the status | staff dashboard |
| If the caller says it was already fixed, a note is added without closing the request | dialog engine |
| No time promises. Opening hours, priorities and response times stay pending | `pending` (all `null`) |
| SMS only if the caller accepts and Twilio is configured; confirmed only after Twilio reports success | `sms.enabled` and `TWILIO_*` variables |
| No duplicate requests from retries | idempotency keys per call and turn |
| Dangerous condition: the diagnosis stops and the configured escalation is followed; with no contact, the agent says nobody was notified | `safety` and `SAFETY_*` |

Assumptions to review:

- "Open request" includes `open` and `in_progress` for the duplicate check.
- All problems outside the guide share the code `not_covered`. If there is already an open request for an uncovered problem, the agent asks whether it's the same case before creating another.
- "Twilio accepted the SMS" means the Twilio API responded with success. That doesn't confirm delivery to the phone.
- The safety procedure in `config/workshop.json` is an example. The workshop must write its own.
- The diagnostic guide is example content, and its approval is marked `PENDIENTE` (pending).

## Quick start locally (simulated mode, no Twilio)

Requires Node.js 22.13 or later (it uses the built-in `node:sqlite` module). Render uses Node 24 (`.node-version` file).

```bash
npm install
cp .env.example .env      # set at least STAFF_PASSWORD
npm start
```

Open <http://localhost:3000>, sign in with `STAFF_USER` / `STAFF_PASSWORD` and go to **Simulador** (Simulator). You can type, use the quick replies or dictate with the microphone (Chrome). Simulated calls don't call anyone or send SMS, and they are labelled **Simulada** (Simulated) in the dashboard.

## Deploy on Render (free plan)

The repository includes [`render.yaml`](render.yaml), a Render Blueprint with the `free` plan.

1. In <https://dashboard.render.com>, choose **New → Blueprint** and connect this repository.
2. Render asks for the secrets: `STAFF_PASSWORD` (use a long password, because the dashboard is on the internet), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_PHONE_NUMBER`. Paste only the value, copied with the copy button in the Twilio console. If a value is wrong, the Render log says which variable to fix.
3. When the service is **Live**, the app detects its own URL through `RENDER_EXTERNAL_URL`. The log shows the line `Webhook de voz para Twilio: https://<name>.onrender.com/voice/incoming`.
4. In Twilio, point the voice webhook to that URL (see the next section).

Every `git push` to `main` redeploys the service.

Free plan limitations ([Render documentation](https://render.com/docs/free)):

- **It spins down after 15 minutes without traffic** and takes about a minute to come back. Twilio doesn't wait that long, so **the first call after a while without use fails**. Before calling, open the service URL in the browser, wait for the dashboard to load, then call.
- **The SQLite database is erased** every time the service spins down, restarts or redeploys. Demo requests only last while the service is active, and numbering starts again at `T-0001`.
- Render may restart a free service at any time. Each account gets 750 free hours per month, shared by all its free services.
- The way Render offers to avoid these limitations is a paid plan (`0.5c-512mb` with a persistent disk).

## Connect Twilio

### Trial account (used by the demo)

According to the [Twilio documentation](https://www.twilio.com/docs/usage/trials/try-out-voice):

- You use the trial number that Twilio assigns. To connect it, open **Voice → Overview → Try out Voice → Receive a call → Custom** and enter `https://<server URL>/voice/incoming` with `POST`.
- **Only verified numbers can call** (up to 5), and only within your country.
- Twilio forwards the webhooks through a proxy (`TwilioProxy`) **without the `X-Twilio-Signature` signature**. That's why `render.yaml` sets `TWILIO_TRIAL_UNSIGNED_WEBHOOKS=true`: the server accepts an unsigned request only if the `CallSid` belongs to your account and the Twilio API confirms the call exists and started less than 15 minutes ago. A wrong signature is always rejected.
- `<Say>` and `<Gather>` work, but `<Dial><Number>` is blocked, so the `dial` escalation mode doesn't work on a trial account.
- Each call allows at most 10 `action` hops. The demo path uses about 6, but many repetitions can cut the call.
- **SMS only allows Twilio templates**, so the SMS with the request number will probably fail. The agent says so honestly. To stop offering it, set `"enabled": false` in the `sms` section of `config/workshop.json`.
- The **Try out Voice** screen has no field for the end-of-call notice (`/voice/status`), and none arrived during testing. If someone hangs up mid-call, the call stays as "En curso" (in progress) in the dashboard.
- The trial account expires after 30 days and includes 75 call minutes.

### Paid account

1. Buy a number with voice (and SMS if you want the confirmation message).
2. In the number's voice configuration:
   - **A call comes in** → Webhook, `POST`, `https://<server URL>/voice/incoming`
   - **Call status changes** → `https://<server URL>/voice/status`
3. Remove `TWILIO_TRIAL_UNSIGNED_WEBHOOKS` to require the signature on every request again.
4. If the number is in the US, sending SMS may require A2P 10DLC registration or toll-free verification.

### Local server with a tunnel (development)

To receive calls on your computer, expose the port with an HTTPS tunnel (for example `cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`) and put that URL in `PUBLIC_BASE_URL`. During testing, Cloudflare's quick tunnel dropped for about 11 seconds every 5.5 minutes, and calls in those gaps failed. Use Render for the demo.

Test number and access for judges: see [docs/devpost/test-access.md](docs/devpost/test-access.md).

## Tests

```bash
npm test
```

They cover every business rule in the table, the real phrases that failed in calls, Twilio signature validation and the trial-account mode, environment variable validation, the generated TwiML, webhook retries (including concurrent ones) and staff access.

## Structure

```
config/workshop.json           configurable demo rules
guides/                        approved guide (steps, questions, outcomes)
src/engine/intents.js          classification of Spanish answers (yes, no, solved, danger…)
src/engine/dialog.js           call flow and business rules
src/services/calls.js          connects engine, database and SMS; per-turn idempotency
src/services/call-verifier.js  verification of unsigned webhooks (trial account)
src/routes/voice.js            Twilio webhooks → TwiML
src/routes/api.js              dashboard and simulator API
src/store.js                   SQLite (requests, notes, history, calls)
public/                        staff dashboard
render.yaml                    Render Blueprint
docs/                          architecture and Devpost drafts
```

## Security and privacy

- Voice webhooks are validated with `X-Twilio-Signature`. On a trial account, unsigned requests from Twilio's proxy are accepted only after confirming the call with the Twilio API (see above).
- The dashboard and API use HTTP Basic with constant-time comparison, and only accept JSON for operations that change data. Render serves everything over HTTPS.
- Secrets and phone numbers go in environment variables, never in the repository. The dashboard shows only the last 4 digits of the caller's number.
- Server logs don't store what the caller says: only the route, the response code, the length of the recognized text and the confidence.
- Speech transcripts are stored in the database so staff can review the call. Tell callers about it if the workshop uses this for real.

## Known limitations

- A single server instance: the per-call lock lives in memory.
- Answer recognition is rule-based. Ambiguous phrases such as "sí, pero no carga" ("yes, but it won't load") make the agent ask again.
- Speech recognition hasn't been tested in a noisy workshop.
- On Render's free plan, requests are erased when the service spins down.

## Delivery checklist (Devpost)

- [x] **Public repository:** <https://github.com/Martingon4/PR-V>.
- [ ] **Open source license:** the code was published with the `LICENSE` file (MIT) that the repository already had. You still need to confirm that MIT is your decision (see below).
- [ ] **Public YouTube video** under 3 minutes. Script: [docs/devpost/demo-video-script.md](docs/devpost/demo-video-script.md). English subtitles: [docs/devpost/demo-subtitles.en.srt](docs/devpost/demo-subtitles.en.srt).
- [ ] **Test access** for judges: [docs/devpost/test-access.md](docs/devpost/test-access.md). With the Twilio trial account, judges can't call the number; they can use the dashboard simulator on Render.
- [ ] English project description: [docs/devpost/project-description.md](docs/devpost/project-description.md).
- [ ] A real call with the full demo path, recorded for the video.
- [ ] Rotate the Twilio Auth Token and update it on Render (the current one appeared in a screenshot).

## License: decision pending

I didn't choose a license. The repository already contained a `LICENSE` file with the **MIT license** from the initial commit ("Initial commit"), probably created when the repository was generated on GitHub. I didn't modify it, and the code was published alongside that file.

Still to do:

1. Confirm whether MIT is the license you want. If you prefer another one, replace `LICENSE`; the version already published stays available under MIT to anyone who obtained it.
2. The dependencies are compatible with permissive licenses: `express` and `twilio` use MIT, and of the 92 installed packages, 84 are MIT, 5 ISC, 2 BSD-3-Clause and 1 Apache-2.0.
3. Decide whether the diagnostic guide and the demo texts should have a different license from the code.
