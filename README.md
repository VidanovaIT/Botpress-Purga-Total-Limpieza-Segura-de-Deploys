# Botpress Full Purge — README

Purgeador “todo en uno” para **limpiar datos de un bot de Botpress** desde la línea de comandos.

- **Script principal:** `purge-all.js`  
- **Fases (activables):**
  1) Conversaciones *(borra también los mensajes)*  
  2) Usuarios  
  3) Archivos *(con filtros de conservación por nombres y/o extensiones)*  
- **Modos:**  
  - **Simulación (DRY RUN)**: vista previa sin borrar nada.  
  - **Ejecución real**: progreso en vivo, reintentos y resumen por fase.

---

## 1) Requisitos

- **Node.js 18+** (recomendado 20+).  
- Instalar dependencias:
  ```bash
  npm i axios dotenv
  ```
- **Token** de Botpress (`BP_TOKEN`) y **Bot ID** (`BOT_ID`).

> **Seguridad:** añade `.env` a tu `.gitignore` (no subas tokens a Git).

---

## 2) Instalación rápida

En una carpeta de trabajo:

```bash
npm init -y
npm i axios dotenv

# Crea el script
notepad purge-all.js   # (Windows)
# o
nano purge-all.js      # (Linux/Mac)
# Pega el contenido del script (versión “UX amigable”)
```

Crea **.env**:

```env
# Credenciales
BP_TOKEN=tu_token_aqui
BOT_ID=tu_bot_id_aqui

# Confirmación (yes/no) — o usa --yes en CLI
CONFIRM=yes

# Simular sin borrar
DRY_RUN=true

# Activar fases
PURGE_CONVERSATIONS=true
PURGE_USERS=true
PURGE_FILES=true

# Reglas de conservación — SOLO afectan a archivos (Files API)
# Ej: conservar logs y un set de imágenes/archivos por nombre
KEEP_EXTS=.log
KEEP_NAMES=Bienvenida.jpg,Agradecimiento.jpg,webchatConfig.json,webchatConfigInject.js

# Reintentos (429/5xx)
MAX_RETRIES=5
INITIAL_BACKOFF_MS=800
```

---

## 3) Uso básico

### A) Vista previa (no borra nada)

```bash
node .\purge-all.js          # Windows
node ./purge-all.js          # Linux/Mac
```

Verás:
- Resumen de configuración.  
- Para **archivos**, una vista previa clara:
  - “**Se eliminarán TODOS los deployments** (`deployments/*.json`)” con **conteo total**.
  - “Además, se **ELIMINARÍAN** estos archivos”: lista de **NO-deploys** que se borrarían (si no están en `KEEP_*`).
  - “Se **CONSERVARÁN** estos archivos”: lista protegida por `KEEP_NAMES` / `KEEP_EXTS`.

> Tip: Añade `webchatConfig.json` y `webchatConfigInject.js` a `KEEP_NAMES` si quieres mantener tu configuración del webchat.

### B) Ejecución real (sí borra)

1. Desactiva simulación:
   ```env
   DRY_RUN=false
   ```
2. Opciones para saltar confirmación:
   - En `.env`: `CONFIRM=no`, **o**
   - En CLI: `--yes`
3. Ejecuta:
   ```bash
   node .\purge-all.js --yes   # Windows
   node ./purge-all.js --yes   # Linux/Mac
   ```

Durante cada fase verás:
- **Línea de progreso**: `Procesadas | Eliminadas | (Conservados) | Errores`
- **Resumen final** de la fase con conteos + **muestras** de errores (máx. 5).

---

## 4) Cómo funciona (por fase)

- **Conversaciones**: `DELETE /chat/conversations/{id}`  
  > Borrar una conversación **elimina sus mensajes** asociados.

- **Usuarios**: `DELETE /chat/users/{id}`

- **Archivos** (Files API):  
  - El script detecta **deployments** por forma: `deployments/*.json`.  
  - **DRY RUN**:  
    - **No** lista cada deployment; **solo cuenta** cuántos se borrarían.  
    - **Sí** lista **otros** archivos que caerían (si no están protegidos).  
    - **Sí** lista los **conservados** (por `KEEP_NAMES`/`KEEP_EXTS`).  
  - **Ejecución real**:  
    - Borra **todo archivo NO protegido** por tus reglas `KEEP_*` (usa la vista previa para ajustar).

---

## 5) Escenarios útiles (plantillas .env)

### 5.1 Borrar **solo** `deployments/*.json` y nada más
> Mantén configs, logs e imágenes sin tocar.

```env
DRY_RUN=false
PURGE_CONVERSATIONS=false
PURGE_USERS=false
PURGE_FILES=true

# Protege lo que NO quieres borrar
KEEP_EXTS=.log
KEEP_NAMES=webchatConfig.json,webchatConfigInject.js,Bienvenida.jpg,Agradecimiento.jpg,ERROR.jpg
```

> **Importante:** este script **borra cualquier archivo** que **no** esté protegido por `KEEP_*`.  
> Para lograr “**solo deployments**”, usa DRY RUN y ajusta `KEEP_*` hasta que los **únicos por eliminar** sean los deployments.

### 5.2 Limpiar **conversaciones** y **usuarios**, pero no archivos
```env
DRY_RUN=false
PURGE_CONVERSATIONS=true
PURGE_USERS=true
PURGE_FILES=false
```

### 5.3 Borrar archivos excepto **.log** e imágenes específicas
```env
DRY_RUN=false
PURGE_FILES=true
KEEP_EXTS=.log
KEEP_NAMES=Bienvenida.jpg,RealizarPagosInicioMenu.jpg,webchatConfig.json,webchatConfigInject.js
```

### 5.4 Simular todo antes (recomendado)
```env
DRY_RUN=true
# Ajusta KEEP_* hasta que la vista previa te guste.
```

---

## 6) Comandos rápidos

**Windows PowerShell**
```powershell
$env:CONFIRM = "no"
$env:DRY_RUN = "false"
node .\purge-all.js --yes
```

**Linux/Mac (bash/zsh)**
```bash
CONFIRM=no DRY_RUN=false node ./purge-all.js --yes
```

Si cambiaste `.env` y no ves efecto, abre una **nueva terminal** o exporta las variables en la sesión actual (como arriba).

---

## 7) Salida de ejemplo

### DRY RUN
```
── Vista previa (DRY RUN) ──
✔ Se eliminarán TODOS los deployments (*.json en deployments/): 87 archivo(s).

Además, se ELIMINARÍAN estos archivos adicionales:
• bot-…-avatar-abc123
• whatsapp-media_…
• …

Se CONSERVARÁN estos archivos:
• Bienvenida.jpg
• webchatConfig.json
• table_01JZ9….log
```

### Ejecución real
```
🔹 Eliminando CONVERSACIONES (borra también los MENSAJES)
- Procesadas: 120 | Eliminadas: 120 | Errores: 0
✔ Conversaciones → procesadas: 120, eliminadas: 120, errores: 0

🔹 Eliminando USUARIOS
| Procesados: 98 | Eliminados: 98 | Errores: 0
✔ Usuarios → procesados: 98, eliminados: 98, errores: 0

🔹 Eliminando ARCHIVOS (conservando excepciones)
\ Procesados: 410 | Eliminados: 225 | Conservados: 185 | Errores: 0
✔ Archivos → procesados: 410, eliminados: 225, conservados: 185, errores: 0
```

---

## 8) Solución de problemas

- **Sigue pidiendo confirmación**
  - Pon `CONFIRM=no` en `.env` **o** ejecuta con `--yes`.

- **No cambian variables del `.env`**
  - Abre una **nueva terminal** o exporta variables en la sesión (ver “Comandos rápidos”).

- **Errores 429 / 5xx**
  - El script **reintenta** con backoff (configurable con `MAX_RETRIES` y `INITIAL_BACKOFF_MS`).

- **401/403**
  - Revisa `BP_TOKEN` y `BOT_ID`.

- **Proteger configuraciones del webchat**
  - Añade a `KEEP_NAMES`: `webchatConfig.json` y `webchatConfigInject.js`.  
  - Para `models.config.json` con prefijos `bot->...->models.config.json`, agrega los nombres exactos que veas en la vista previa.

- **Solo quiero borrar deployments**
  - Ajusta `KEEP_*` hasta que la vista previa muestre **solo deployments** como eliminables (ver 5.1).


---

## 9) Ejemplos


### Eliminación Simulada

![Eliminación simulada — Parte 1](images/EjemploSimuladoEliminacionDatosParte1.png)

![Eliminación simulada — Parte 2](images/EjemploSimuladoEliminacionDatosParte2.png)


### Eliminación Real

![Eliminación real](images/EjemploRealEliminacionDatos.png)



---

## 10) Notas

- Borrar **conversaciones** elimina **mensajes** asociados.  
- El **Files API** es independiente: si no activas `PURGE_FILES` o proteges con `KEEP_*`, tus archivos/imagenes **no se tocan**.  
- Usa **DRY RUN** primero; ajusta `KEEP_*` hasta que el plan sea el esperado.

---

## 11) Comando final recomendado

Cuando la vista previa coincida con lo que quieres borrar:

```bash
node ./purge-all.js --yes
```

¡Listo! 💥

# Desarrollado por: 
**Isaac Quinapallo - Area de Inovación y Desarrollo IT**
**Derechos Reservados para VIDANOVA**