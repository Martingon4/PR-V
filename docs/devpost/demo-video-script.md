# Guion del video de demostración (BORRADOR)

- Duración objetivo: **2:45** (límite: menos de 3:00).
- Idioma: la llamada es en español. Hay subtítulos en inglés en [`demo-subtitles.en.srt`](demo-subtitles.en.srt). La narración puede ir en inglés o en español con subtítulos.
- **Graba solo después de que una llamada real funcione.** Si alguna escena usa el simulador, rotúlala en pantalla como "Simulación / Simulated".
- Los tiempos son aproximados. Ajusta el `.srt` después de editar.

## Preparación

1. **Despierta Render:** abre <https://taller-a-voz.onrender.com> y espera a que cargue el panel (cerca de un minuto si estaba apagado). Graba en los 15 minutos siguientes, o vuelve a abrir el panel antes de cada toma.
2. Si el servicio estuvo apagado, la base empieza vacía y la solicitud saldrá como `T-0001`. Si no, revisa en **Solicitudes** qué número tocará y ajusta los subtítulos.
3. En Twilio, el webhook de **Try out Voice → Receive a call → Custom** apunta a `https://taller-a-voz.onrender.com/voice/incoming`.
4. **SMS:** con la cuenta de prueba de Twilio, el SMS con texto propio probablemente falle. Desactívalo (`"enabled": false` en la sección `sms` de `config/workshop.json`) y quita del video la escena del SMS y los subtítulos 16 a 18. Con una cuenta de pago puedes dejarlo.
5. Panel abierto en la pestaña **Solicitudes** (se actualiza cada 4 segundos).
6. Teléfono en altavoz junto a la impresora. Llama desde tu celular verificado. Si es posible, graba la pantalla del panel y la cámara al mismo tiempo (imagen dentro de imagen).
7. Ensaya la ruta: "El filamento no carga" → "Sí" → "No, sigue sin cargar" → "Sí, gira" → "Sí" (solicitud) → "Sí" (SMS, solo si está activado). Espera a que el agente termine de hablar antes de responder.

## Escenas

| Tiempo | Pantalla | Audio | Subtítulo en inglés |
|---|---|---|---|
| 0:00–0:10 | Manos con filamento y llave Allen frente a la impresora. Título: "Taller a voz". | Narración: "Cuando reparas una máquina, tienes las manos ocupadas. Llama y te guío paso a paso." | When you're fixing a machine, your hands are busy. Call, and I'll guide you step by step. |
| 0:10–0:18 | Marcar el número de Twilio, altavoz. | Agente: saludo y "Describe el fallo en una frase." | Hi. I'm the workshop voice assistant for the DemoFDM-01 3D printer. Describe the fault in one sentence. |
| 0:18–0:22 | Persona frente a la impresora. | Persona: "El filamento no carga." | The filament won't load. |
| 0:22–0:40 | Mirando la pantalla de la impresora. *(Corte durante la explicación inicial.)* | Agente: paso 1, temperatura de la boquilla. Persona: "Sí." | Step 1. Check the nozzle temperature on the printer screen. For PLA it should be at least 190 °C. Don't touch the nozzle. Does it reach that value? / Yes. |
| 0:40–0:58 | Cortando la punta del filamento y reinsertándolo. | Agente: paso 2. Persona: "No, sigue sin cargar." | Step 2. Cut the filament tip at an angle and load it again. Does it load now? / No, it still won't load. |
| 0:58–1:10 | Primer plano del engranaje del extrusor. | Agente: paso 3. Persona: "Sí, gira." | Step 3. Start loading from the menu and watch the extruder gear. Does it turn? / Yes, it turns. |
| 1:10–1:20 | Persona esperando. | Agente: límite de 3 pasos, ofrece solicitud. Persona: "Sí." | That's 3 steps, the maximum per call, and the problem continues. Should I create a repair request with the steps we tried? / Yes. |
| 1:20–1:32 | Pantalla dividida: el teléfono y el panel. **La fila T-0001 aparece resaltada.** | Agente: "Creé la solicitud T 0 0 0 1…" y ofrece SMS. Persona: "Sí." Agente: "Twilio aceptó el SMS para envío." | I created request T-0001 with the steps we tried. Do you want the request number by SMS? / Yes. / Twilio accepted the SMS for delivery. |
| 1:32–1:38 | El SMS llega al teléfono. | Agente: cierre sin tiempos. | Workshop staff will review the request. I can't give you response times. Thanks for calling. |
| 1:38–1:58 | Clic en T-0001: pasos intentados con las respuestas dichas y nota de resumen. | Narración: "El personal ve qué se intentó y qué respondió quien llamó. Nadie repite los mismos pasos." | Staff see what was tried and what the caller answered, so nobody repeats the same checks. |
| 1:58–2:10 | El personal cambia el estado a "En curso" con una nota. | Narración: "Solo el personal cambia el estado. El agente crea solicitudes y agrega notas." | Only staff change the status. The agent creates requests and adds notes. |
| 2:10–2:25 | Segunda llamada corta (o simulador rotulado): "Sale humo del extrusor." | Agente: detiene el diagnóstico, procedimiento de seguridad; dice que no avisó a nadie si no hay contacto. | Stop the diagnosis. Step away from the printer. The workshop has no escalation contact configured, so I haven't notified anyone. Tell a responsible person directly. |
| 2:25–2:40 | Diagrama de `docs/architecture.md`. | Narración: "Twilio Voice convierte la voz en texto con Gather y responde con Say. El agente solo dice pasos de la guía aprobada. Twilio Messaging envía el SMS." | Twilio Voice turns speech into text with Gather and answers with Say. The agent only says steps from the approved guide. Twilio Messaging sends the SMS. |
| 2:40–2:48 | Logo y enlace al repositorio. | Narración: "Una máquina, una guía, cero improvisación." | One machine, one guide, no improvising. |

## Si falta tiempo

- Quita la escena de seguridad (2:10–2:25) y menciónala en una línea de narración.
- Acorta el paso 1 con un corte después de "¿La temperatura llega a ese valor?".

## Comprobaciones antes de publicar

- [ ] Todo lo que se muestra como llamada real lo es. Las escenas simuladas llevan rótulo.
- [ ] No se ve ningún número de teléfono completo, token ni contraseña en pantalla. Cuidado con la pantalla del celular al marcar y con la consola de Twilio.
- [ ] Los subtítulos en inglés coinciden con el audio final.
- [ ] El video es público en YouTube y dura menos de 3:00.
