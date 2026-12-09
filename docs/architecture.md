# Arquitectura

## Diagrama

```mermaid
flowchart LR
    caller([Persona en el taller<br/>manos ocupadas]) -- llamada --> tv[Twilio Voice<br/>STT es-MX + TTS Polly]
    tv -- "POST /voice/incoming<br/>POST /voice/turn?turn=N<br/>(firma X-Twilio-Signature)" --> voice[routes/voice.js<br/>TwiML]
    voice --> svc[services/calls.js<br/>idempotencia por turno<br/>bloqueo por llamada]
    sim[Simulador en el panel] -- "POST /api/sim/..." --> svc
    svc --> engine[engine/dialog.js<br/>reglas de negocio]
    engine --> guide[(guides/*.json<br/>guía aprobada)]
    engine --> cfg[(config/workshop.json)]
    svc --> db[(SQLite<br/>solicitudes, notas,<br/>historial, llamadas)]
    svc -- "SMS si la persona acepta" --> tm[Twilio Messaging]
    tm --> caller
    staff([Personal del taller]) -- "HTTP Basic" --> panel[Panel web<br/>public/]
    panel -- "/api/tickets, /api/calls" --> db
```

Versión en texto, para Devpost u otros lugares que no muestran Mermaid:

```
Persona ──llamada──▶ Twilio Voice ──webhook firmado──▶ routes/voice.js ──▶ services/calls.js ──▶ engine/dialog.js
                         ▲                                                   │      │                 │
                         └──────────── TwiML (<Gather>, <Say>) ◀─────────────┘      │                 ├─ guides/*.json
                                                                                    │                 └─ config/workshop.json
Personal ──▶ Panel web ──▶ /api ──▶ SQLite ◀────────────────────────────────────────┤
              └─ Simulador ──▶ /api/sim ──▶ services/calls.js                      └──▶ Twilio Messaging (SMS)
```

## Un turno de la llamada

1. Twilio llama a `POST /voice/incoming`. El servidor crea la llamada y responde con un saludo dentro de un `<Gather>` cuya acción es `/voice/turn?turn=1`.
2. La persona habla. Twilio envía `SpeechResult` (o `Digits`) a `/voice/turn?turn=1`. Con `actionOnEmptyResult="true"`, el silencio también llega al servidor.
3. `services/calls.js` toma el bloqueo de la llamada y comprueba el número de turno:
   - si ese turno ya se procesó (reintento de Twilio), devuelve la respuesta guardada;
   - si es el turno esperado, ejecuta el motor de diálogo y guarda estado, transcripción y respuesta en una sola transacción.
4. El motor clasifica la respuesta (`engine/intents.js`), decide el siguiente paso de la guía o la siguiente pregunta y ejecuta los efectos: buscar duplicados, crear la solicitud, agregar una nota o enviar un SMS.
5. El servidor responde con TwiML: otro `<Gather>` con `turn=N+1`, o `<Say>` + `<Hangup>` al final. Ante una condición peligrosa con modo `dial`, responde con `<Dial>` al contacto de seguridad.
6. Cuando la llamada termina, Twilio llama a `/voice/status`. Si el flujo no había cerrado, se registra `hung_up` y nunca se crea una solicitud.

## Idempotencia

| Operación | Clave |
|---|---|
| Turno de webhook | `(CallSid, turn)` en `call_turns` |
| Crear solicitud | `CallSid:ticket` (única en `tickets`) |
| Agregar nota | `CallSid:note:<tipo>:<solicitud>` (única en `ticket_notes`) |
| SMS | `CallSid:sms:<propósito>` en `messages`: un reintento no reenvía el mensaje |

Si la persona cuelga y vuelve a llamar, la nueva llamada tiene otro `CallSid`. La búsqueda de solicitudes abiertas de la misma máquina y problema detecta el caso y pregunta si es el mismo.

## Fases del diálogo

```mermaid
stateDiagram-v2
    [*] --> await_problem
    await_problem --> in_step: problema de la guía
    await_problem --> offer_ticket: no cubierto
    await_problem --> confirm_resolved_link: "ya se resolvió" y hay solicitud abierta
    in_step --> in_step: siguiente paso (máx. 3)
    in_step --> offer_ticket: sin paso aplicable / límite de pasos / respuestas confusas
    in_step --> confirm_resolved_link: resuelto y hay solicitud abierta
    in_step --> [*]: resuelto, sin solicitud abierta
    offer_ticket --> confirm_duplicate: sí y hay solicitud abierta
    offer_ticket --> offer_sms: sí, solicitud creada
    offer_ticket --> [*]: no
    confirm_duplicate --> offer_sms: nota agregada o solicitud nueva
    offer_sms --> [*]
    confirm_resolved_link --> [*]: nota "reporta resuelto", estado sin cambios
    note right of await_problem: Una condición peligrosa en cualquier fase detiene el diagnóstico y aplica el escalamiento
```

Si SMS no está disponible, el flujo salta `offer_sms` y termina.
