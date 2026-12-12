# Test access for judges (DRAFT)

> Review before submitting. Share the dashboard password only in Devpost's private testing instructions, never in this public repository.

## Status

- The app is deployed at <https://taller-a-voz.onrender.com> (Render free plan).
- Real calls were tested on 2026-12-09 with a Twilio **trial** account: the call connects, the agent greets the caller and understands Spanish speech.
- **The full demo path over a real call (3 steps, then a repair request) is PENDING.** It works in the browser simulator and in the automated tests. <!-- Replace with "Tested on YYYY-MM-DD" only after it works on a real call. -->

## Before you test: wake the server

The server runs on Render's free plan. It sleeps after 15 minutes without traffic and takes about a minute to wake up, and a phone call that arrives while it sleeps fails.

1. Open <https://taller-a-voz.onrender.com> and wait until the sign-in prompt appears.
2. Then use the simulator or call.

Requests are stored in a local SQLite file that Render deletes whenever the server sleeps or restarts, so earlier test data may be gone and numbering restarts at `T-0001`.

## Option A: browser simulator (recommended for judges)

| Item | Value |
|---|---|
| Dashboard URL | <https://taller-a-voz.onrender.com> |
| Username | `staff` |
| Password | **PENDING**: provided privately in the Devpost testing instructions |

1. Open the **Simulador** (Simulator) tab and click **Iniciar llamada simulada** (Start simulated call).
2. Type or click the quick replies, in Spanish:
   1. "El filamento no carga" (The filament won't load.)
   2. "Sí" (Yes: the nozzle reaches 190 °C.)
   3. "No" (No: it still won't load after cutting the tip.)
   4. "Sí" (Yes: the extruder gear turns.)
   5. "Sí" (Yes: create the repair request.)
3. Open the **Solicitudes** (Requests) tab: the new request lists the three steps and the answers.
4. Optional: change its status as staff, or try "Sale humo" (Smoke is coming out) to see the safety stop.

The simulator runs exactly the same dialog rules as a phone call. It does not place calls or send SMS, and everything it creates is labelled **Simulada**.

## Option B: phone call (restricted)

| Item | Value |
|---|---|
| Twilio phone number | +1 737 250 8034 |
| Language | Spanish. Keypad fallback: `1` yes, `2` no, `0` repair request, `9` repeat |
| Who can call | **Only verified numbers.** The Twilio account is a trial account, which accepts calls only from up to 5 verified phone numbers. |
| Trial expiry | About 30 days after sign-up (around 2027-01-07), with 75 call minutes in total |

Because of these limits, judges can't call the number unless their phone is verified in the Twilio account or the account is upgraded. The demo video shows a real call.

Other trial limits: the SMS with the request number will likely fail, because trial accounts only allow Twilio's template messages. The agent says so honestly and reads the request number aloud.

## Option C: run it locally

```bash
git clone https://github.com/Martingon4/PR-V.git
cd PR-V
npm install
STAFF_PASSWORD=choose-one npm start
```

Open <http://localhost:3000>, sign in as `staff` with the password you chose, and use the **Simulador** tab. See the README to connect a Twilio number.

## How a call is started

Inbound only: Twilio receives a call on the number and sends a webhook to `POST /voice/incoming`. There is no outbound "call me" button in this MVP.
