# Demo video script (DRAFT)

- Target length: **2:45** (limit: under 3:00).
- Language: the call is in Spanish. English subtitles are in [`demo-subtitles.en.srt`](demo-subtitles.en.srt). The narration can be in English, or in Spanish with subtitles; the Spanish narration lines are below.
- **Record only after a real call works.** If any scene uses the simulator, label it on screen as "Simulación / Simulated".
- Timings are approximate. Adjust the `.srt` file after editing.

## Preparation

1. **Wake Render up:** open <https://taller-a-voz.onrender.com> and wait for the dashboard to load (about a minute if it was asleep). Record within the next 15 minutes, or open the dashboard again before each take.
2. If the service was asleep, the database starts empty and the request will be `T-0001`. If not, check in **Solicitudes** (Requests) which number comes next and adjust the subtitles.
3. In Twilio, the **Try out Voice → Receive a call → Custom** webhook points to `https://taller-a-voz.onrender.com/voice/incoming`.
4. **SMS:** on the Twilio trial account, an SMS with custom text will probably fail. Disable it (`"enabled": false` in the `sms` section of `config/workshop.json`) and remove the SMS scene and subtitles 16 to 18 from the video. With a paid account you can keep it.
5. Keep the dashboard open on the **Solicitudes** (Requests) tab; it refreshes every 4 seconds.
6. Phone on speaker next to the printer. Call from your verified phone. If possible, record the dashboard screen and the camera at the same time (picture-in-picture).
7. Rehearse the path: "El filamento no carga" → "Sí" → "No, sigue sin cargar" → "Sí, gira" → "Sí" (request) → "Sí" (SMS, only if enabled). Wait until the agent finishes speaking before answering.

## Scenes

| Time | Screen | Audio (as heard, in Spanish) | English subtitle |
|---|---|---|---|
| 0:00–0:10 | Hands holding filament and a hex key in front of the printer. Title: "Taller a voz". | Narration: "Cuando reparas una máquina, tienes las manos ocupadas. Llama y te guío paso a paso." | When you're fixing a machine, your hands are busy. Call, and I'll guide you step by step. |
| 0:10–0:18 | Dialing the Twilio number, speakerphone. | Agent: greeting and "Describe el fallo en una frase." | Hi. I'm the workshop voice assistant for the DemoFDM-01 3D printer. Describe the fault in one sentence. |
| 0:18–0:22 | Person in front of the printer. | Caller: "El filamento no carga." | The filament won't load. |
| 0:22–0:40 | Looking at the printer screen. *(Cut during the opening explanation.)* | Agent: step 1, nozzle temperature. Caller: "Sí." | Step 1. Check the nozzle temperature on the printer screen. For PLA it should be at least 190 °C. Don't touch the nozzle. Does it reach that value? / Yes. |
| 0:40–0:58 | Cutting the filament tip and inserting it again. | Agent: step 2. Caller: "No, sigue sin cargar." | Step 2. Cut the filament tip at an angle and load it again. Does it load now? / No, it still won't load. |
| 0:58–1:10 | Close-up of the extruder gear. | Agent: step 3. Caller: "Sí, gira." | Step 3. Start loading from the menu and watch the extruder gear. Does it turn? / Yes, it turns. |
| 1:10–1:20 | Person waiting. | Agent: 3-step limit, offers a request. Caller: "Sí." | That's 3 steps, the maximum per call, and the problem continues. Should I create a repair request with the steps we tried? / Yes. |
| 1:20–1:32 | Split screen: the phone and the dashboard. **The T-0001 row appears highlighted.** | Agent: "Creé la solicitud T 0 0 0 1…" and offers an SMS. Caller: "Sí." Agent: "Twilio aceptó el SMS para envío." | I created request T-0001 with the steps we tried. Do you want the request number by SMS? / Yes. / Twilio accepted the SMS for delivery. |
| 1:32–1:38 | The SMS arrives on the phone. | Agent: closing, with no time promises. | Workshop staff will review the request. I can't give you response times. Thanks for calling. |
| 1:38–1:58 | Click on T-0001: the steps tried, the caller's answers and the summary note. | Narration: "El personal ve qué se intentó y qué respondió quien llamó. Nadie repite los mismos pasos." | Staff see what was tried and what the caller answered, so nobody repeats the same checks. |
| 1:58–2:10 | Staff change the status to "En curso" (In progress) with a note. | Narration: "Solo el personal cambia el estado. El agente crea solicitudes y agrega notas." | Only staff change the status. The agent creates requests and adds notes. |
| 2:10–2:25 | A second short call (or the labelled simulator): "Sale humo del extrusor." | Agent: stops the diagnosis and reads the safety procedure; says nobody was notified if there is no contact. | Stop the diagnosis. Step away from the printer. The workshop has no escalation contact configured, so I haven't notified anyone. Tell a responsible person directly. |
| 2:25–2:40 | Diagram from `docs/architecture.md`. | Narration: "Twilio Voice convierte la voz en texto con Gather y responde con Say. El agente solo dice pasos de la guía aprobada. Twilio Messaging envía el SMS." | Twilio Voice turns speech into text with Gather and answers with Say. The agent only says steps from the approved guide. Twilio Messaging sends the SMS. |
| 2:40–2:48 | Logo and link to the repository. | Narration: "Una máquina, una guía, cero improvisación." | One machine, one guide, no improvising. |

## If you run short on time

- Drop the safety scene (2:10–2:25) and mention it in one narration line.
- Shorten step 1 with a cut right after "¿La temperatura llega a ese valor?" ("Does it reach that value?").

## Checks before publishing

- [ ] Everything shown as a real call is one. Simulated scenes are labelled.
- [ ] No full phone number, token or password is visible on screen. Watch the phone screen while dialing, and the Twilio console.
- [ ] The English subtitles match the final audio.
- [ ] The video is public on YouTube and is under 3:00.
