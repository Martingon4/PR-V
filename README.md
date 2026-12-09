# Taller a voz

Asistencia telefónica manos libres para reparar **una máquina concreta** de un taller comunitario.

La persona llama, describe el fallo y el agente sigue la guía de diagnóstico aprobada para esa máquina: propone un paso a la vez, pregunta qué pasó y registra el resultado. Si el problema no se resuelve, crea una solicitud de reparación con los pasos ya intentados, que el personal ve en un panel web.

El MVP cubre solo la impresora 3D `DemoFDM-01` y el problema "el filamento no carga".

> **Estado de las pruebas.** Se probaron el modo simulado (en el navegador) y los webhooks de Twilio con firmas generadas localmente, además de 33 pruebas automáticas. **Todavía no se ha hecho una llamada telefónica real**: faltan las credenciales de Twilio, un número y una URL pública.

## Cómo funciona

```
Persona ──llamada──▶ Twilio Voice ──webhook──▶ Servidor (Express)
                       ▲  │ <Gather> voz → texto          │
                       │  └──────────── TwiML <Say> ◀─────┤ motor de diálogo (guía aprobada)
                       │                                  │
                  SMS (opcional) ◀── Twilio Messaging ◀───┤
                                                          ▼
                                    SQLite: solicitudes, notas, llamadas
                                                          ▲
                                   Panel del personal ────┘ (estados, notas, simulador)
```

Más detalle en [docs/architecture.md](docs/architecture.md).

- **Twilio Programmable Voice** atiende la llamada. Cada turno es un `<Gather input="speech dtmf">` con el modelo `phone_call` en `es-US`, porque ese modelo no soporta `es-MX`. Twilio convierte la voz en texto y lo envía al servidor, que responde con TwiML: `<Say>` con la voz generativa femenina `Polly.Lupe-Generative` (español latino neutro, beta en Twilio). La voz se cambia en `voice.ttsVoice` de `config/workshop.json`.
- **El motor de diálogo es determinista.** No hay un modelo de lenguaje: el agente solo dice los pasos escritos en `guides/`. Si no hay un paso aplicable, no improvisa y ofrece crear una solicitud.
- **Twilio Messaging** envía, si la persona lo acepta, un SMS con el número de solicitud.
- **Teclas de respaldo:** `1` = sí, `2` = no, `0` = crear solicitud, `9` = repetir.

## Reglas de negocio del MVP

Son valores iniciales para la demo, configurables en [`config/workshop.json`](config/workshop.json) y en la guía [`guides/DemoFDM-01.filament-not-loading.json`](guides/DemoFDM-01.filament-not-loading.json). **No son políticas de un taller real.**

| Regla | Dónde se configura |
|---|---|
| Solo `DemoFDM-01` y "el filamento no carga" | `machine`, archivo de guía |
| Solo se sugieren pasos de la guía aprobada; si no hay paso aplicable, se ofrece una solicitud | archivo de guía (`noApplicableStep`) |
| Máximo 3 pasos por llamada; después se ofrece una solicitud | `dialog.maxStepsPerCall` o `MAX_STEPS_PER_CALL` |
| Se crea solicitud si la persona la pide, si el problema no está en la guía o si se agotan los pasos | motor de diálogo |
| Si se resolvió, no se crea solicitud; se registra el resultado de la llamada | motor de diálogo |
| Antes de crear, se busca una solicitud abierta de la misma máquina y problema y se pregunta si es el mismo caso | `tickets.duplicateCheckStatuses` (por defecto `open` e `in_progress`) |
| Estados: `open`, `in_progress`, `resolved`, `closed`. El agente crea y agrega notas; solo el personal cambia el estado | panel del personal |
| Si quien llama dice que ya se resolvió, se anota sin cerrar la solicitud | motor de diálogo |
| No se prometen tiempos. Horarios, prioridades y tiempos quedan pendientes | `pending` (todo en `null`) |
| SMS solo si la persona acepta y Twilio está configurado; se confirma solo tras éxito de Twilio | variables `TWILIO_*` |
| Sin solicitudes duplicadas por reintentos | claves de idempotencia por llamada y turno |
| Condición peligrosa: se detiene el diagnóstico y se sigue el escalamiento configurado; sin contacto, se dice que no se avisó a nadie | `safety` y `SAFETY_*` |

Supuestos que tomé y conviene revisar:

- "Solicitud abierta" incluye `open` e `in_progress` para la búsqueda de duplicados.
- "Twilio aceptó el SMS" significa que la API de Twilio respondió con éxito. Eso no confirma la entrega al teléfono.
- El procedimiento de seguridad de `config/workshop.json` es un ejemplo. El taller debe escribir el suyo.
- La guía de diagnóstico es contenido de ejemplo y su aprobación figura como `PENDIENTE`.

## Inicio rápido (modo simulado, sin Twilio)

Requiere Node.js 22.13 o superior (usa el módulo integrado `node:sqlite`).

```bash
npm install
cp .env.example .env      # define al menos STAFF_PASSWORD
npm start
```

Abre <http://localhost:3000>, entra con `STAFF_USER` / `STAFF_PASSWORD` y ve a **Simulador**. Puedes escribir, usar los botones rápidos o dictar con el micrófono (Chrome). Las llamadas simuladas no llaman a nadie ni envían SMS, y quedan marcadas como **Simulada** en el panel.

## Conectar una llamada real con Twilio

Pendiente de credenciales. Pasos:

1. Compra o usa un número de Twilio con capacidad de voz (y de SMS si quieres el mensaje de confirmación).
2. Expón el servidor con HTTPS, por ejemplo `ngrok http 3000`, y pon esa URL en `PUBLIC_BASE_URL`.
3. Completa en `.env`: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`.
4. En la consola de Twilio, en la configuración de voz del número:
   - **A call comes in** → Webhook, `POST`, `https://<PUBLIC_BASE_URL>/voice/incoming`
   - **Call status changes** → `https://<PUBLIC_BASE_URL>/voice/status`
5. Reinicia el servidor y llama al número.

Notas:

- Sin `TWILIO_AUTH_TOKEN`, los webhooks `/voice/*` responden 403, porque no se puede validar la firma `X-Twilio-Signature`. `ALLOW_UNSIGNED_WEBHOOKS=true` solo sirve para pruebas locales.
- Las cuentas de prueba (trial) de Twilio tienen restricciones. Según la [documentación de Twilio](https://www.twilio.com/docs/usage/trials/try-out-voice):
  - solo pueden llamar números verificados, y solo dentro de tu país;
  - usas el número de prueba que asigna Twilio. Para conectarlo a este servidor, abre **Voice → Overview → Try out Voice → Receive a call → Custom** y pon `https://<PUBLIC_BASE_URL>/voice/incoming`;
  - Twilio reenvía esos webhooks por un proxy (`TwilioProxy`) **sin la firma `X-Twilio-Signature`**, así que el servidor los rechaza con 403. Para la cuenta de prueba, define `TWILIO_TRIAL_UNSIGNED_WEBHOOKS=true`: el servidor acepta una petición sin firma solo si el `CallSid` pertenece a tu cuenta y la API de Twilio confirma que la llamada existe y empezó hace menos de 15 minutos. Una firma incorrecta se rechaza siempre. Quita esta variable al pasar a una cuenta de pago;
  - `<Say>` y `<Gather>` funcionan, pero `<Dial><Number>` está bloqueado, así que el escalamiento `dial` no sirve en prueba;
  - hay un máximo de 10 saltos de `action` por llamada. La ruta de la demo usa unos 6, pero muchas repeticiones pueden cortar la llamada;
  - los SMS solo admiten plantillas de Twilio, así que el SMS propio probablemente falle.
- Si el número es de EE. UU., el envío de SMS puede requerir registro A2P 10DLC o verificación de número toll-free.

Número de prueba y acceso: ver [docs/devpost/test-access.md](docs/devpost/test-access.md).

## Desplegar en Render (plan gratuito)

El repositorio incluye [`render.yaml`](render.yaml), un Blueprint de Render con el plan `free`.

1. Sube el código a GitHub. Render despliega desde el repositorio.
2. En <https://dashboard.render.com>, elige **New → Blueprint** y conecta este repositorio.
3. Render pedirá los secretos: `STAFF_PASSWORD` (usa una contraseña larga, porque el panel queda en internet), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `TWILIO_PHONE_NUMBER`.
4. Cuando termine el despliegue, copia la URL del servicio (`https://<nombre>.onrender.com`). La app la detecta sola mediante `RENDER_EXTERNAL_URL`.
5. En Twilio, apunta el webhook de voz a `https://<nombre>.onrender.com/voice/incoming`.

Limitaciones del plan gratuito ([documentación de Render](https://render.com/docs/free)):

- **Se apaga tras 15 minutos sin tráfico** y tarda cerca de un minuto en volver. Twilio no espera tanto, así que **la primera llamada después de un rato sin uso falla**. Antes de llamar, abre la URL del servicio en el navegador, espera a que cargue el panel y luego llama.
- **La base de datos SQLite se borra** cada vez que el servicio se apaga, se reinicia o se redespliega. Las solicitudes de la demo duran solo mientras el servicio está activo.
- Render puede reiniciar un servicio gratuito en cualquier momento. Hay 750 horas gratis al mes por cuenta.
- La forma que Render ofrece para evitar estas limitaciones es un plan de pago (`0.5c-512mb` con un disco persistente).

## Pruebas

```bash
npm test
```

Cubren todas las reglas de negocio de la tabla, la validación de firmas de Twilio, el TwiML generado, los reintentos de webhooks (incluidos los concurrentes) y el acceso del personal.

## Estructura

```
config/workshop.json         reglas configurables de la demo
guides/                      guía aprobada (pasos, preguntas, salidas)
src/engine/intents.js        clasificación de respuestas en español (sí, no, resuelto, peligro…)
src/engine/dialog.js         flujo de la llamada y reglas de negocio
src/services/calls.js        une motor, base de datos y SMS; idempotencia por turno
src/routes/voice.js          webhooks de Twilio → TwiML
src/routes/api.js            API del panel y del simulador
src/store.js                 SQLite (solicitudes, notas, historial, llamadas)
public/                      panel del personal
docs/                        arquitectura y borradores para Devpost
```

## Seguridad y privacidad

- Los webhooks de voz validan `X-Twilio-Signature`. El panel y la API usan HTTP Basic con comparación en tiempo constante y solo aceptan JSON en las operaciones que modifican datos.
- Los secretos y los teléfonos van en variables de entorno, nunca en el repositorio. El panel muestra solo los últimos 4 dígitos de quien llama.
- Las transcripciones de voz se guardan en la base de datos local para que el personal revise la llamada. Avisa a quienes llamen si el taller lo usa en serio.
- Usa HTTPS en producción: HTTP Basic envía las credenciales en cada petición.

## Limitaciones conocidas

- Una sola instancia del servidor: el bloqueo por llamada vive en memoria.
- El reconocimiento de respuestas es por reglas. Frases ambiguas como "sí, pero no carga" hacen que el agente vuelva a preguntar.
- No se ha probado una llamada real ni la calidad del reconocimiento de voz de Twilio en un taller con ruido.

## Lista de requisitos de entrega (Devpost)

- [ ] **Repositorio público.** El repositorio `github.com/Martingon4/PR-V` ya es público. Este código aún no se ha subido: está sin commit en local.
- [ ] **Licencia open source.** Decisión pendiente (ver abajo).
- [ ] **Video público en YouTube** de menos de 3 minutos. Guion: [docs/devpost/demo-video-script.md](docs/devpost/demo-video-script.md). Subtítulos en inglés: [docs/devpost/demo-subtitles.en.srt](docs/devpost/demo-subtitles.en.srt).
- [ ] **Acceso de prueba** para el jurado: número de Twilio y credenciales del panel. Plantilla: [docs/devpost/test-access.md](docs/devpost/test-access.md).
- [ ] Descripción del proyecto en inglés: [docs/devpost/project-description.md](docs/devpost/project-description.md).
- [ ] Una llamada real de punta a punta, grabada para el video.

## Licencia: decisión pendiente

No elegí ninguna licencia. El repositorio ya contiene un archivo `LICENSE` con la **licencia MIT** desde el commit inicial ("Initial commit"), probablemente creado al generar el repositorio en GitHub. No lo modifiqué.

Antes de compartir el repositorio públicamente falta:

1. Confirmar si MIT es la licencia que quieres. Si no, reemplaza `LICENSE` antes de subir este código.
2. Revisar que las dependencias sean compatibles con la licencia elegida. Hoy son todas permisivas: `express` y `twilio` usan MIT, y de los 92 paquetes instalados hay 84 MIT, 5 ISC, 2 BSD-3-Clause y 1 Apache-2.0.
3. Decidir la licencia del contenido de la guía de diagnóstico y de los textos de la demo, si deben ser distintos del código.
