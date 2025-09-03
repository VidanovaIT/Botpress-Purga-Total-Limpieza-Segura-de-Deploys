// purge-all.js — Botpress Full Purge
// npm i axios dotenv
require("dotenv").config();
const axios = require("axios");
const readline = require("readline");

// ===== Config =====
const cfg = {
  BP_TOKEN: process.env.BP_TOKEN || "",
  BOT_ID: process.env.BOT_ID || "",

  CONFIRM: String(process.env.CONFIRM || "yes").toLowerCase(), // yes/no
  DRY_RUN: String(process.env.DRY_RUN || "false").toLowerCase() === "true",

  PURGE_CONVERSATIONS: String(process.env.PURGE_CONVERSATIONS || "true").toLowerCase() === "true",
  PURGE_USERS:        String(process.env.PURGE_USERS || "true").toLowerCase() === "true",
  PURGE_FILES:        String(process.env.PURGE_FILES || "false").toLowerCase() === "true",

  KEEP_EXTS: (process.env.KEEP_EXTS || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean),
  KEEP_NAMES: (process.env.KEEP_NAMES || "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean),

  MAX_RETRIES: Number(process.env.MAX_RETRIES || 5),
  INITIAL_BACKOFF_MS: Number(process.env.INITIAL_BACKOFF_MS || 800),

  // CLI
  CLI_YES: process.argv.includes("--yes"),
};

if (!cfg.BP_TOKEN || !cfg.BOT_ID) {
  console.error("❌ Faltan variables en .env: BP_TOKEN y BOT_ID");
  process.exit(1);
}

// ===== Utils =====
const mask = (s) => (s?.length >= 12 ? `${s.slice(0,4)}…${s.slice(-4)}` : "****");
const sleep = (ms) => new Promise(res => setTimeout(res, ms));

function banner(title) {
  console.log("\n" + "─".repeat(60));
  console.log(`🔹 ${title}`);
  console.log("─".repeat(60));
}
function step(msg) { console.log(`• ${msg}`); }
function ok(msg)   { console.log(`✔ ${msg}`); }
function warn(msg) { console.log(`⚠ ${msg}`); }
function err(msg)  { console.error(`✖ ${msg}`); }

// Progreso animado en una sola línea
function startTicker(buildLineFn, intervalMs = 120) {
  const frames = ["-", "\\", "|", "/"];
  let i = 0;
  const timer = setInterval(() => {
    const line = buildLineFn();
    process.stdout.write(`\r${frames[i = (i+1) % frames.length]} ${line}   `);
  }, intervalMs);
  return () => { clearInterval(timer); process.stdout.write("\r"); };
}

// Cliente API
const api = axios.create({
  baseURL: "https://api.botpress.cloud/v1",
  headers: { Authorization: `Bearer ${cfg.BP_TOKEN}`, "x-bot-id": cfg.BOT_ID },
  timeout: 30000
});

// Confirmación
async function confirmOrExit() {
  if (cfg.DRY_RUN) {
    warn("DRY_RUN=true → No se borrará nada. Solo simulación.");
    return;
  }
  if (cfg.CLI_YES || cfg.CONFIRM === "no") return;

  console.log();
  console.log("¿Estás seguro de proceder con el BORRADO? Esta acción es permanente.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise(res => rl.question("Escribe 'SI' para continuar: ", res));
  rl.close();
  if (String(answer).trim().toUpperCase() !== "SI") {
    err("Operación cancelada por el usuario.");
    process.exit(0);
  }
}

// Retry/backoff
async function withRetry(fn, label) {
  let attempt = 0, backoff = cfg.INITIAL_BACKOFF_MS;
  while (true) {
    try { return await fn(); }
    catch (e) {
      const st = e?.response?.status;
      const retriable = st === 429 || (st >= 500 && st <= 599);
      attempt++;
      if (!retriable || attempt > cfg.MAX_RETRIES) throw e;
      await sleep(backoff);
      backoff *= 2;
    }
  }
}

// Paginación genérica
async function* paginate(getPageFn) {
  let nextToken;
  do {
    const { items, next } = await getPageFn(nextToken);
    for (const it of items) yield it;
    nextToken = next;
  } while (nextToken);
}

// ==== Archivos: helpers de nombre y clasificación ====
function fileNameCandidates(file) {
  return [
    file?.name, file?.filename, file?.fileName, file?.key, file?.path, file?.id
  ].map(x => String(x || ""));
}
function getBestName(file) {
  return fileNameCandidates(file).find(x => x) || "";
}
function isDeploymentFile(file) {
  const candidates = fileNameCandidates(file).map(s => s.toLowerCase());
  // deployments/*.json
  return candidates.some(s => s.includes("deployments/") && s.endsWith(".json"));
}
function shouldKeepFile(file) {
  const fnameRaw = getBestName(file);
  const lname = fnameRaw.toLowerCase();

  // Por nombre exacto
  if (cfg.KEEP_NAMES.length && cfg.KEEP_NAMES.includes(lname)) return true;

  // Por extensión
  if (cfg.KEEP_EXTS.length) {
    const dot = lname.lastIndexOf(".");
    const ext = dot >= 0 ? lname.slice(dot) : "";
    if (ext && cfg.KEEP_EXTS.includes(ext)) return true;
  }

  // Por MIME (respaldo)
  if (cfg.KEEP_EXTS.length && !fnameRaw) {
    const ctype = String(file?.contentType || "").toLowerCase(); // ej: image/jpeg
    if (ctype.includes("image/jpeg") && (cfg.KEEP_EXTS.includes(".jpg") || cfg.KEEP_EXTS.includes(".jpeg"))) {
      return true;
    }
  }
  return false;
}

// ==== 1) Conversaciones ====
async function purgeConversations() {
  if (!cfg.PURGE_CONVERSATIONS) { step("Conversaciones: desactivado."); return; }
  banner("Eliminando CONVERSACIONES (borra también los MENSAJES)");
  console.time("⏱ Conversaciones");

  let processed = 0, deleted = 0, errors = 0;
  const errSamples = [];

  const stop = startTicker(() =>
    `Procesadas: ${processed} | Eliminadas: ${deleted} | Errores: ${errors}`
  );

  const getPage = async (nextToken) => {
    const params = {}; if (nextToken) params.nextToken = nextToken;
    const { data } = await api.get("/chat/conversations", { params });
    return { items: data.conversations || [], next: data?.meta?.nextToken };
  };

  for await (const conv of paginate(getPage)) {
    processed++;
    if (cfg.DRY_RUN) { continue; } // en DRY no borramos, solo contamos “procesadas”
    try {
      await withRetry(() => api.delete(`/chat/conversations/${conv.id}`), `[Conv ${conv.id}]`);
      deleted++;
    } catch (e) {
      errors++;
      if (errSamples.length < 5) errSamples.push(`[Conv ${conv.id}] HTTP ${e?.response?.status || ""} ${e?.message}`);
    }
  }
  stop(); process.stdout.write("\n");
  ok(`Conversaciones → procesadas: ${processed}, eliminadas: ${deleted}, errores: ${errors}`);
  if (errSamples.length) { warn("Ejemplos de errores:"); errSamples.forEach(m => console.log(`  • ${m}`)); }
  console.timeEnd("⏱ Conversaciones");
}

// ==== 2) Usuarios ====
async function purgeUsers() {
  if (!cfg.PURGE_USERS) { step("Usuarios: desactivado."); return; }
  banner("Eliminando USUARIOS");
  console.time("⏱ Usuarios");

  let processed = 0, deleted = 0, errors = 0;
  const errSamples = [];

  const stop = startTicker(() =>
    `Procesados: ${processed} | Eliminados: ${deleted} | Errores: ${errors}`
  );

  const getPage = async (nextToken) => {
    const params = {}; if (nextToken) params.nextToken = nextToken;
    const { data } = await api.get("/chat/users", { params });
    return { items: data.users || [], next: data?.meta?.nextToken };
  };

  for await (const user of paginate(getPage)) {
    processed++;
    if (cfg.DRY_RUN) { continue; }
    try {
      await withRetry(() => api.delete(`/chat/users/${user.id}`), `[User ${user.id}]`);
      deleted++;
    } catch (e) {
      errors++;
      if (errSamples.length < 5) errSamples.push(`[User ${user.id}] HTTP ${e?.response?.status || ""} ${e?.message}`);
    }
  }
  stop(); process.stdout.write("\n");
  ok(`Usuarios → procesados: ${processed}, eliminados: ${deleted}, errores: ${errors}`);
  if (errSamples.length) { warn("Ejemplos de errores:"); errSamples.forEach(m => console.log(`  • ${m}`)); }
  console.timeEnd("⏱ Usuarios");
}

// ==== 3) Archivos ====
async function purgeFiles() {
  if (!cfg.PURGE_FILES) { step("Archivos: desactivado."); return; }
  banner("Eliminando ARCHIVOS (conservando excepciones)");

  if (cfg.KEEP_EXTS.length || cfg.KEEP_NAMES.length) {
    step("Reglas de conservación:");
    if (cfg.KEEP_EXTS.length) step(`• Extensiones: ${cfg.KEEP_EXTS.join(", ")}`);
    if (cfg.KEEP_NAMES.length) step(`• Nombres: ${cfg.KEEP_NAMES.join(", ")}`);
  } else {
    warn("No hay reglas de conservación → se intentará borrar TODOS los archivos.");
  }

  console.time("⏱ Archivos");

  // Vista previa (DRY) y ejecución real comparten contadores
  let processed = 0, deleted = 0, kept = 0, errors = 0;
  let deploysCountDRY = 0;
  const otherToDeleteDRY = [];
  const keptListDRY = [];
  const errSamples = [];

  const stop = startTicker(() =>
    `Procesados: ${processed} | Eliminados: ${deleted} | Conservados: ${kept} | Errores: ${errors}`
  );

  const getPage = async (nextToken) => {
    const params = {}; if (nextToken) params.nextToken = nextToken;
    const { data } = await api.get("/files", { params });
    return { items: data.files || [], next: data?.meta?.nextToken };
  };

  for await (const file of paginate(getPage)) {
    processed++;
    const name = getBestName(file) || file?.id;
    const keep = shouldKeepFile(file);
    const isDeploy = isDeploymentFile(file);

    if (cfg.DRY_RUN) {
      if (keep) { kept++; keptListDRY.push(name); continue; }
      if (isDeploy) { deploysCountDRY++; continue; }
      otherToDeleteDRY.push(name);
      continue;
    }

    // Ejecución real
    if (keep) { kept++; continue; }
    try {
      await withRetry(() => api.delete(`/files/${file.id}`), `[File ${name}]`);
      deleted++;
    } catch (e) {
      errors++;
      if (errSamples.length < 5) errSamples.push(`[File ${name}] HTTP ${e?.response?.status || ""} ${e?.message}`);
    }
  }
  stop(); process.stdout.write("\n");

  if (cfg.DRY_RUN) {
    console.log("\n── Vista previa (DRY RUN) ──");
    ok(`Se eliminarán TODOS los deployments (*.json en deployments/): ${deploysCountDRY} archivo(s).`);
    if (otherToDeleteDRY.length) {
      console.log("\nAdemás, se ELIMINARÍAN estos archivos adicionales:");
      otherToDeleteDRY.forEach(n => console.log(`• ${n}`));
    } else {
      console.log("\nNo hay archivos adicionales para eliminar (aparte de deployments).");
    }
    if (keptListDRY.length) {
      console.log("\nSe CONSERVARÁN estos archivos:");
      keptListDRY.forEach(n => console.log(`• ${n}`));
    } else {
      console.log("\nNo hay archivos listados para conservar por KEEP_NAMES/KEEP_EXTS.");
    }
  } else {
    ok(`Archivos → procesados: ${processed}, eliminados: ${deleted}, conservados: ${kept}, errores: ${errors}`);
    if (errSamples.length) { warn("Ejemplos de errores:"); errSamples.forEach(m => console.log(`  • ${m}`)); }
  }
  console.timeEnd("⏱ Archivos");
}

// ==== Resumen de config ====
function printConfigSummary() {
  banner("Resumen de configuración");
  console.log(`Bot ID:          ${cfg.BOT_ID}`);
  console.log(`Token:           ${mask(cfg.BP_TOKEN)}`);
  console.log(`Confirmación:    ${cfg.CLI_YES ? "saltada por --yes" : cfg.CONFIRM}`);
  console.log(`DRY_RUN:         ${cfg.DRY_RUN}`);
  console.log(`Borrar convs:    ${cfg.PURGE_CONVERSATIONS}`);
  console.log(`Borrar usuarios: ${cfg.PURGE_USERS}`);
  console.log(`Borrar archivos: ${cfg.PURGE_FILES}`);
  console.log(`KEEP_EXTS:       ${cfg.KEEP_EXTS.join(", ") || "(ninguna)"}`);
  console.log(`KEEP_NAMES:      ${cfg.KEEP_NAMES.join(", ") || "(ninguno)"}`);
  console.log(`Reintentos:      ${cfg.MAX_RETRIES} (inicio backoff: ${cfg.INITIAL_BACKOFF_MS}ms)`);
}

// ===== Run =====
(async () => {
  banner("PURGA TOTAL DE DATOS EN BOTPRESS");
  printConfigSummary();
  await confirmOrExit();

  await purgeConversations();
  await purgeUsers();
  await purgeFiles();

  banner("✅ FIN");
})();
