# Taller a voz

Asistencia telefónica manos libres para reparar **una máquina concreta** de un taller comunitario.

La persona llama, describe el fallo y el agente sigue la guía de diagnóstico aprobada para esa máquina: propone un paso a la vez, pregunta qué pasó y registra el resultado. Si el problema no se resuelve, crea una solicitud de reparación con los pasos ya intentados, que el personal ve en un panel web.

El MVP cubre solo la impresora 3D `DemoFDM-01` y el problema "el filamento no carga".

> **Estado (9 de diciembre de 2026)**
> - **Desplegado** en Render (plan gratuito): <https://taller-a-voz.onrender.com>. El panel pide usuario y contraseña.
> - **Llamadas reales:** se hicieron con una cuenta de prueba de Twilio. La llamada conecta, el agente saluda y entiende la voz (Twilio reconoció las frases con una confianza de entre 0.80 y 0.97). **La ruta completa de la demo (3 pasos y solicitud creada) todavía no se ha completado en una llamada real.**
> - **Simulador y pruebas automáticas:** la ruta completa y todas las reglas de negocio funcionan (`npm test`).

## Cómo funciona

```
Persona ──llamada──▶ Twilio Voice ──webhook──▶ Servidor en Render (Node.js + Express)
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
| SMS solo si la persona acepta y Twilio está configurado; se confirma solo tras éxito de Twilio | `sms.enabled` y variables `TWILIO_*` |
| Sin solicitudes duplicadas por reintentos | claves de idempotencia por llamada y turno |
| Condición peligrosa: se detiene el diagnóstico y se sigue el escalamiento configurado; sin contacto, se dice que no se avisó a nadie | `safety` y `SAFETY_*` |

Supuestos que tomé y conviene revisar:

- "Solicitud abierta" incluye `open` e `in_progress` para la búsqueda de duplicados.
- Todos los problemas fuera de la guía comparten el código `not_covered`. Si ya hay una solicitud abierta de un problema no cubierto, el agente pregunta si es el mismo caso antes de crear otra.
- "Twilio aceptó el SMS" significa que la API de Twilio respondió con éxito. Eso no confirma la entrega al teléfono.
- El procedimiento de seguridad de `config/workshop.json` es un ejemplo. El taller debe escribir el suyo.
- La guía de diagnóstico es contenido de ejemplo y su aprobación figura como `PENDIENTE`.

## Inicio rápido en local (modo simulado, sin Twilio)

Requiere Node.js 22.13 o superior (usa el módulo integrado `node:sqlite`). Render usa Node 24 (archivo `.node-version`).

```bash
npm install
cp .env.example .env      # define al menos STAFF_PASSWORD
npm start
```

Abre <http://localhost:3000>, entra con `STAFF_USER` / `STAFF_PASSWORD` y ve a **Simulador**. Puedes escribir, usar los botones rápidos o dictar con el micrófono (Chrome). Las llamadas simuladas no llaman a nadie ni envían SMS, y quedan marcadas como **Simulada** en el panel.

## Desplegar en Render (plan gratuito)

El repositorio incluye [`render.yaml`](render.yaml), un Blueprint de Render con el plan `free`.

1. En <https://dashboard.render.com>, elige **New → Blueprint** y conecta este repositorio.
2. Render pedirá los secretos: `STAFF_PASSWORD` (usa una contraseña larga, porque el panel queda en internet), `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` y `TWILIO_PHONE_NUMBER`. Pega solo el valor, copiado con el botón de copiar de la consola de Twilio. Si un valor está mal, el registro de Render dice qué variable corregir.
3. Cuando el servicio esté **Live**, la app detecta su URL sola mediante `RENDER_EXTERNAL_URL`. El registro muestra la línea `Webhook de voz para Twilio: https://<nombre>.onrender.com/voice/incoming`.
4. En Twilio, apunta el webhook de voz a esa URL (ver la sección siguiente).

Cada `git push` a `main` vuelve a desplegar el servicio.

Limitaciones del plan gratuito ([documentación de Render](https://render.com/docs/free)):

- **Se apaga tras 15 minutos sin tráfico** y tarda cerca de un minuto en volver. Twilio no espera tanto, así que **la primera llamada después de un rato sin uso falla**. Antes de llamar, abre la URL del servicio en el navegador, espera a que cargue el panel y luego llama.
- **La base de datos SQLite se borra** cada vez que el servicio se apaga, se reinicia o se redespliega. Las solicitudes de la demo duran solo mientras el servicio está activo, y la numeración vuelve a `T-0001`.
- Render puede reiniciar un servicio gratuito en cualquier momento. Hay 750 horas gratis al mes por cuenta, compartidas entre todos tus servicios gratuitos.
- La forma que Render ofrece para evitar estas limitaciones es un plan de pago (`0.5c-512mb` con un disco persistente).

## Conectar Twilio

### Cuenta de prueba (la que usa la demo)

Según la [documentación de Twilio](https://www.twilio.com/docs/usage/trials/try-out-voice):

- Usas el número de prueba que asigna Twilio. Para conectarlo, abre **Voice → Overview → Try out Voice → Receive a call → Custom** y pon `https://<URL del servidor>/voice/incoming` con `POST`.
- **Solo pueden llamar números verificados** (hasta 5) y solo dentro de tu país.
- Twilio reenvía los webhooks por un proxy (`TwilioProxy`) **sin la firma `X-Twilio-Signature`**. Por eso `render.yaml` define `TWILIO_TRIAL_UNSIGNED_WEBHOOKS=true`: el servidor acepta una petición sin firma solo si el `CallSid` pertenece a tu cuenta y la API de Twilio confirma que la llamada existe y empezó hace menos de 15 minutos. Una firma incorrecta se rechaza siempre.
- `<Say>` y `<Gather>` funcionan, pero `<Dial><Number>` está bloqueado, así que el escalamiento `dial` no sirve en prueba.
- Hay un máximo de 10 saltos de `action` por llamada. La ruta de la demo usa unos 6, pero muchas repeticiones pueden cortar la llamada.
- **Los SMS solo admiten plantillas de Twilio**, así que el SMS con el número de solicitud probablemente falle. El agente lo dice con honestidad. Para no ofrecerlo, pon `"enabled": false` en la sección `sms` de `config/workshop.json`.
- La pantalla de **Try out Voice** no tiene campo para el aviso de fin de llamada (`/voice/status`), y en las pruebas no llegó. Si alguien cuelga a la mitad, la llamada queda como "En curso" en el panel.
- La cuenta de prueba vence a los 30 días e incluye 75 minutos de llamadas.

### Cuenta de pago

1. Compra un número con voz (y SMS si quieres el mensaje de confirmación).
2. En la configuración de voz del número:
   - **A call comes in** → Webhook, `POST`, `https://<URL del servidor>/voice/incoming`
   - **Call status changes** → `https://<URL del servidor>/voice/status`
3. Quita `TWILIO_TRIAL_UNSIGNED_WEBHOOKS` para volver a exigir la firma en todas las peticiones.
4. Si el número es de EE. UU., el envío de SMS puede requerir registro A2P 10DLC o verificación de número toll-free.

### Servidor local con túnel (desarrollo)

Para recibir llamadas en tu computadora, expón el puerto con un túnel HTTPS (por ejemplo `cloudflared tunnel --url http://localhost:3000` o `ngrok http 3000`) y pon esa URL en `PUBLIC_BASE_URL`. En las pruebas, el túnel rápido de Cloudflare se cortó unos 11 segundos cada 5 minutos y medio, y las llamadas en esos huecos fallaron. Para la demo usa Render.

Número de prueba y acceso para el jurado: ver [docs/devpost/test-access.md](docs/devpost/test-access.md).

## Pruebas

```bash
npm test
```

Cubren todas las reglas de negocio de la tabla, las frases reales que fallaron en llamadas, la validación de firmas de Twilio y del modo de cuenta de prueba, la validación de variables de entorno, el TwiML generado, los reintentos de webhooks (incluidos los concurrentes) y el acceso del personal.

## Estructura

```
config/workshop.json           reglas configurables de la demo
guides/                        guía aprobada (pasos, preguntas, salidas)
src/engine/intents.js          clasificación de respuestas en español (sí, no, resuelto, peligro…)
src/engine/dialog.js           flujo de la llamada y reglas de negocio
src/services/calls.js          une motor, base de datos y SMS; idempotencia por turno
src/services/call-verifier.js  verificación de webhooks sin firma (cuenta de prueba)
src/routes/voice.js            webhooks de Twilio → TwiML
src/routes/api.js              API del panel y del simulador
src/store.js                   SQLite (solicitudes, notas, historial, llamadas)
public/                        panel del personal
render.yaml                    Blueprint de Render
docs/                          arquitectura y borradores para Devpost
```

## Seguridad y privacidad

- Los webhooks de voz validan `X-Twilio-Signature`. Con una cuenta de prueba, las peticiones sin firma del proxy de Twilio se aceptan solo tras confirmar la llamada con la API de Twilio (ver arriba).
- El panel y la API usan HTTP Basic con comparación en tiempo constante y solo aceptan JSON en las operaciones que modifican datos. Render sirve todo por HTTPS.
- Los secretos y los teléfonos van en variables de entorno, nunca en el repositorio. El panel muestra solo los últimos 4 dígitos de quien llama.
- Los registros del servidor no guardan lo que dice quien llama: solo la ruta, el código de respuesta, la longitud del texto reconocido y la confianza.
- Las transcripciones de voz se guardan en la base de datos para que el personal revise la llamada. Avisa a quienes llamen si el taller lo usa en serio.

## Limitaciones conocidas

- Una sola instancia del servidor: el bloqueo por llamada vive en memoria.
- El reconocimiento de respuestas es por reglas. Frases ambiguas como "sí, pero no carga" hacen que el agente vuelva a preguntar.
- No se ha probado la calidad del reconocimiento de voz en un taller con ruido.
- En el plan gratuito de Render, las solicitudes se borran cuando el servicio se apaga.

## Lista de requisitos de entrega (Devpost)

- [x] **Repositorio público:** <https://github.com/Martingon4/PR-V>.
- [ ] **Licencia open source:** el código se publicó con el archivo `LICENSE` (MIT) que ya tenía el repositorio. Falta que confirmes que MIT es tu decisión (ver abajo).
- [ ] **Video público en YouTube** de menos de 3 minutos. Guion: [docs/devpost/demo-video-script.md](docs/devpost/demo-video-script.md). Subtítulos en inglés: [docs/devpost/demo-subtitles.en.srt](docs/devpost/demo-subtitles.en.srt).
- [ ] **Acceso de prueba** para el jurado: [docs/devpost/test-access.md](docs/devpost/test-access.md). Con la cuenta de prueba de Twilio, el jurado no puede llamar al número; puede usar el simulador del panel en Render.
- [ ] Descripción del proyecto en inglés: [docs/devpost/project-description.md](docs/devpost/project-description.md).
- [ ] Una llamada real con la ruta completa de la demo, grabada para el video.
- [ ] Cambiar el Auth Token de Twilio y actualizarlo en Render (el actual apareció en una captura de pantalla).

## Licencia: decisión pendiente

No elegí ninguna licencia. El repositorio ya contenía un archivo `LICENSE` con la **licencia MIT** desde el commit inicial ("Initial commit"), probablemente creado al generar el repositorio en GitHub. No lo modifiqué, y el código se publicó junto a ese archivo.

Falta:

1. Confirmar si MIT es la licencia que quieres. Si prefieres otra, reemplaza `LICENSE`; la versión ya publicada sigue disponible bajo MIT para quien la haya obtenido.
2. Las dependencias son compatibles con licencias permisivas: `express` y `twilio` usan MIT, y de los 92 paquetes instalados hay 84 MIT, 5 ISC, 2 BSD-3-Clause y 1 Apache-2.0.
3. Decidir si la guía de diagnóstico y los textos de la demo llevan una licencia distinta a la del código.
