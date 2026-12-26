# 🧙‍♂️ Oldman — Monitor de Nombres de 2 y 3 Letras (OSRS / Wise Old Man)

Este proyecto consulta periódicamente la API de [Wise Old Man](https://wiseoldman.net/names) (`api.wiseoldman.net/v2/names` y `/v2/players/:username`) junto con los Hiscores de OSRS para detectar **posibles nombres disponibles de 2 y 3 letras**, publicarlos en **GitHub Pages** y enviarte una alerta por **Telegram**.

## ¿Qué hace automáticamente?

1. **Revisa el feed de Wise Old Man (`/v2/names`)**: detecta cambios de nombre recientes donde el `oldName` tenía 2 o 3 letras y verifica si quedó libre en WOM y en OSRS Hiscores.
2. **Escanea combinaciones de 2 y 3 letras**: en cada ejecución prueba un lote de nombres cortos nuevos y guarda los que no están registrados ni en WOM ni en Hiscores.
3. **Actualiza la página web (`docs/index.html`)**: publica los resultados en GitHub Pages con filtros (2 letras, 3 letras, liberados en WOM) y botón de copiar rápido.
4. **Notifica por Telegram**: cuando encuentra nuevos nombres candidatos (o cuando ejecutas manualmente el workflow con `notify_always = true`), te envía el listado a tu chat de Telegram.

---

## 🛠️ Qué debes configurar de tu lado (paso a paso)

### 1. Crear el bot de Telegram y obtener el Token
1. Abre Telegram y busca a **`@BotFather`**.
2. Envía el comando `/newbot`.
3. Ponle un nombre y un username terminado en `bot` (ej. `oldman_names_bot`).
4. `@BotFather` te dará un **Token** (algo como `123456789:AAH...`). Guárdalo.
5. **Importante:** abre el chat con tu bot nuevo y presiona **Iniciar / Start** (o envíale un mensaje `hola`) para que el bot pueda escribirte.

### 2. Obtener tu `TELEGRAM_CHAT_ID`
- Busca en Telegram a **`@userinfobot`** y envíale `/start`; te responderá con tu `Id` numérico (ej. `987654321`).
- *(Alternativa)* Si prefieres un grupo, agrega tu bot al grupo, envía un mensaje y abre en el navegador:
  `https://api.telegram.org/bot<TU_TOKEN>/getUpdates` para ver el `chat.id`.

### 3. Agregar los Secrets en GitHub
En tu repositorio `kaiserone01/oldman`:
1. Ve a **Settings** → **Secrets and variables** → **Actions**.
2. Haz clic en **New repository secret** y crea estos dos secrets:
   - `TELEGRAM_BOT_TOKEN` → el token que te dio `@BotFather`
   - `TELEGRAM_CHAT_ID` → tu ID numérico de Telegram

### 4. Activar GitHub Pages
1. Ve a **Settings** → **Pages**.
2. En **Build and deployment → Source**, selecciona **GitHub Actions**.

### 5. Probarlo manualmente
1. Ve a la pestaña **Actions** en GitHub.
2. Selecciona **Check 2-3 Letter OSRS Names** → **Run workflow** (deja `notify_always` marcado para recibir un mensaje de prueba aunque no salgan nombres nuevos en ese lote).
3. En ~1 minuto te llegará el mensaje a Telegram y se actualizará tu página en:
   `https://kaiserone01.github.io/oldman/`

---

## Ejecución local (opcional)

```bash
TELEGRAM_BOT_TOKEN="tu_token" TELEGRAM_CHAT_ID="tu_id" NOTIFY_ALWAYS=true node src/check-names.mjs
```
