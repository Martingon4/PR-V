# Test access for judges (DRAFT)

> Fill in the placeholders only after a real call has worked end to end. Until then, only the browser simulator has been tested.

## Option A: call the demo number (real phone call)

| Item | Value |
|---|---|
| Twilio phone number | **PENDING** (`+1 XXX-XXX-XXXX`) |
| Language | Spanish (Mexico). Keypad fallback: `1` yes, `2` no, `0` repair request, `9` repeat |
| Hours the demo server is online | **PENDING** |
| Tested with a real call on | **PENDING** (not tested yet) |

Suggested script (Spanish, with English meaning):

1. "El filamento no carga." (The filament won't load.)
2. "Sí." (Yes: the nozzle reaches 190 °C.)
3. "No." (No: it still won't load after cutting the tip.)
4. "Sí." (Yes: the extruder gear turns.)
5. "Sí." (Yes: create the repair request.)
6. Then check the request in the dashboard (Option B).

Before calling: the demo server runs on Render's free plan, which sleeps after 15 minutes without traffic and takes about a minute to wake up. **Open the dashboard URL first and wait until it loads, then call.** Requests created on the free plan are deleted whenever the server sleeps or restarts.

Known limits for this number:

- If the Twilio account is a trial account, Twilio plays a trial notice at the start of the call and limits SMS to verified numbers. Check the current trial restrictions before sharing the number. **Account type: PENDING.**
- SMS confirmations may not reach every country or carrier.

## Option B: staff dashboard and call simulator

| Item | Value |
|---|---|
| Dashboard URL | **PENDING** (`https://<PUBLIC_BASE_URL>/`) |
| Username | **PENDING** (`STAFF_USER`) |
| Password | **PENDING**: share it privately through the Devpost testing instructions field, not in this public repository |

In the dashboard:

- **Solicitudes** (Requests): requests created by calls, with the steps tried, notes and status history.
- **Llamadas** (Calls): every call with its outcome, summary and transcript.
- **Simulador** (Simulator): runs the same dialog rules in the browser. It does not place calls or send SMS, and everything it creates is labelled **Simulada**.

## Option C: run it locally

```bash
git clone https://github.com/Martingon4/PR-V.git
cd PR-V
npm install
STAFF_PASSWORD=choose-one npm start
```

Open <http://localhost:3000>, sign in as `staff` with the password you chose, and use the **Simulador** tab. See the README to connect a Twilio number.

## How a call is started

Inbound only: Twilio receives a call on the configured number and sends a webhook to `POST /voice/incoming`. There is no outbound "call me" button in this MVP.
