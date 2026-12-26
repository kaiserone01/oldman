import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(__dirname, '..');
const DATA_DIR = join(ROOT_DIR, 'docs', 'data');
const NAMES_FILE = join(DATA_DIR, 'names.json');
const CHECKED_FILE = join(DATA_DIR, 'checked.json');

const WOM_API = 'https://api.wiseoldman.net/v2';
const OSRS_HISCORES = 'https://secure.runescape.com/m=hiscore_oldschool/index_lite.ws';
const RS3_HISCORES = 'https://secure.runescape.com/m=hiscore/index_lite.ws';
const USER_AGENT = 'oldman-name-checker/1.0 (https://github.com/kaiserone01/oldman)';

const SCAN_BATCH_SIZE = Number(process.env.SCAN_BATCH_SIZE || 20);
const REQUEST_DELAY_MS = Number(process.env.REQUEST_DELAY_MS || 1200);
const NOTIFY_ALWAYS = process.env.NOTIFY_ALWAYS === 'true';
const MAX_CANDIDATES = 500;
const MAX_FEED_RELEASES = 100;

const ALPHANUM = 'abcdefghijklmnopqrstuvwxyz0123456789';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(filePath, fallback) {
  if (!existsSync(filePath)) return fallback;
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function isValidShortRsn(name) {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (trimmed.length < 2 || trimmed.length > 3) return false;
  return /^[a-zA-Z0-9 _-]+$/.test(trimmed) && /[a-zA-Z0-9]/.test(trimmed);
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/plain, */*',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks if a username exists on Wise Old Man.
 * Returns 'available' (404), 'taken' (200), or 'unknown' (rate-limited/error).
 */
async function checkWomPlayer(username) {
  try {
    const res = await fetchWithTimeout(
      `${WOM_API}/players/${encodeURIComponent(username)}`
    );
    if (res.status === 404) return 'available';
    if (res.status === 200) return 'taken';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Checks if a username exists on OSRS or RS3 Hiscores.
 * Returns 'available' (404), 'taken' (200), or 'unknown' (error/5xx).
 */
async function checkHiscores(baseUrl, username) {
  try {
    const res = await fetchWithTimeout(
      `${baseUrl}?player=${encodeURIComponent(username)}`
    );
    if (res.status === 404) return 'available';
    if (res.status === 200) return 'taken';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

const checkOsrsHiscores = (username) => checkHiscores(OSRS_HISCORES, username);
const checkRs3Hiscores = (username) => checkHiscores(RS3_HISCORES, username);

/**
 * Fetches recent name changes from Wise Old Man (/v2/names).
 */
async function fetchWomNameChanges(limit = 50) {
  try {
    const res = await fetchWithTimeout(`${WOM_API}/names?limit=${limit}`);
    if (!res.ok) {
      console.warn(`WOM /names returned HTTP ${res.status}`);
      return [];
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn(`Error fetching WOM /names: ${err.message}`);
    return [];
  }
}

/**
 * Generates random 2- and 3-letter RSN candidates not yet checked.
 */
function pickCandidates(count, alreadyCheckedSet) {
  const picks = [];
  const seen = new Set();
  let attempts = 0;
  const maxAttempts = count * 30;

  while (picks.length < count && attempts < maxAttempts) {
    attempts++;
    // 35% chance of 2-letter, 65% chance of 3-letter
    const len = Math.random() < 0.35 ? 2 : 3;
    let name = '';
    for (let i = 0; i < len; i++) {
      name += ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
    }
    const lower = name.toLowerCase();
    if (!alreadyCheckedSet.has(lower) && !seen.has(lower)) {
      seen.add(lower);
      picks.push(name);
    }
  }
  return picks;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function sendTelegramNotification(newCandidates, allCandidates, feedReleases, pagesUrl) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!token || !chatId) {
    console.log('Telegram no configurado (faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID). Omitiendo envío.');
    return false;
  }

  if (newCandidates.length === 0 && !NOTIFY_ALWAYS) {
    console.log('Sin nuevos candidatos en esta ejecución. Omitiendo mensaje de Telegram.');
    return false;
  }

  const lines = [];
  lines.push('🧙‍♂️ <b>Wise Old Man — Nombres de 2 y 3 letras</b>');
  lines.push('');

  if (newCandidates.length > 0) {
    lines.push(`✨ <b>Nuevos en este escaneo (${newCandidates.length}):</b>`);
    const newChips = newCandidates
      .slice(0, 20)
      .map((item) => `<code>${escapeHtml(item.name)}</code>${item.source === 'wom-feed' ? '🔥' : ''}`);
    lines.push(newChips.join('  '));
    lines.push('');
  } else {
    lines.push('ℹ️ Sin nuevos candidatos en este lote.');
    lines.push('');
  }

  const list2L = allCandidates.filter((c) => c.length === 2);
  const list3L = allCandidates.filter((c) => c.length === 3);

  lines.push(`📋 <b>Lista disponible (${allCandidates.length} total — toca para copiar):</b>`);
  if (list2L.length > 0) {
    lines.push(`<b>2 letras (${list2L.length}):</b> ${list2L.slice(0, 40).map((c) => `<code>${escapeHtml(c.name)}</code>`).join('  ')}`);
  }
  if (list3L.length > 0) {
    const shown3L = list3L.slice(0, 60);
    const extra3L = list3L.length > 60 ? ` (+${list3L.length - 60} más en la web)` : '';
    lines.push(`<b>3 letras (${list3L.length}):</b> ${shown3L.map((c) => `<code>${escapeHtml(c.name)}</code>`).join('  ')}${extra3L}`);
  }

  if (feedReleases.length > 0) {
    lines.push('');
    lines.push('📜 <b>Cambios 2–3L vistos en WOM /names:</b>');
    for (const rel of feedReleases.slice(0, 5)) {
      lines.push(`• <code>${escapeHtml(rel.oldName)}</code> → ${escapeHtml(rel.newName)} (${rel.womStatus === 'available' ? 'libre en WOM' : 'en uso'})`);
    }
  }

  if (pagesUrl) {
    lines.push('');
    lines.push(`🌐 <a href="${escapeHtml(pagesUrl)}">Abrir panel web</a>`);
  }

  lines.push('');
  lines.push('<i>Nota: No estar en WOM ni Hiscores indica posible disponibilidad; verifícalo dentro del juego.</i>');

  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error(`Error enviando mensaje a Telegram (HTTP ${res.status}): ${body}`);
    return false;
  }

  console.log('Notificación enviada a Telegram correctamente.');
  return true;
}

async function main() {
  const now = new Date().toISOString();
  const store = await readJson(NAMES_FILE, {
    updatedAt: null,
    stats: {
      totalScanned: 0,
      totalCandidatesFound: 0,
      twoLetterCount: 0,
      threeLetterCount: 0,
      lastRunNewCount: 0,
    },
    candidates: [],
    recentFeedReleases: [],
  });

  const checkedList = await readJson(CHECKED_FILE, []);
  const checkedSet = new Set(checkedList.map((n) => String(n).toLowerCase()));
  const existingMap = new Map(
    store.candidates.map((c) => [c.name.toLowerCase(), c])
  );

  const newCandidates = [];
  const newFeedReleases = [];

  // 1. Check Wise Old Man /v2/names feed
  console.log('Consultando Wise Old Man /v2/names...');
  const nameChanges = await fetchWomNameChanges(50);
  console.log(`Registros obtenidos del feed WOM: ${nameChanges.length}`);

  for (const entry of nameChanges) {
    if (entry.status !== 'approved') continue;
    const oldName = String(entry.oldName || '').trim();
    const newName = String(entry.newName || '').trim();
    if (!isValidShortRsn(oldName)) continue;
    if (oldName.toLowerCase() === newName.toLowerCase()) continue;

    await sleep(REQUEST_DELAY_MS);
    const womStatus = await checkWomPlayer(oldName);
    const hiscoresStatus = await checkOsrsHiscores(oldName);
    const rs3Status = hiscoresStatus === 'available' ? await checkRs3Hiscores(oldName) : 'skipped';

    const releaseInfo = {
      oldName,
      newName,
      length: oldName.length,
      womStatus,
      hiscoresStatus,
      rs3Status,
      resolvedAt: entry.resolvedAt || entry.createdAt || now,
    };
    newFeedReleases.push(releaseInfo);

    if (womStatus === 'available' && hiscoresStatus === 'available' && rs3Status === 'available') {
      const key = oldName.toLowerCase();
      if (!existingMap.has(key)) {
        const candidate = {
          name: oldName,
          length: oldName.length,
          source: 'wom-feed',
          womStatus,
          hiscoresStatus,
          rs3Status,
          oldNameFrom: oldName,
          newNameTo: newName,
          foundAt: now,
        };
        existingMap.set(key, candidate);
        newCandidates.push(candidate);
      }
    }
    checkedSet.add(oldName.toLowerCase());
  }

  // 2. Scan a batch of 2- and 3-letter candidate names
  const batch = pickCandidates(SCAN_BATCH_SIZE, checkedSet);
  console.log(`Escaneando lote de ${batch.length} nombres candidatos (2 y 3 letras)...`);

  let scannedThisRun = 0;
  for (const name of batch) {
    await sleep(REQUEST_DELAY_MS);
    const womStatus = await checkWomPlayer(name);
    const hiscoresStatus = womStatus === 'available' ? await checkOsrsHiscores(name) : 'skipped';
    const rs3Status = (womStatus === 'available' && hiscoresStatus === 'available')
      ? await checkRs3Hiscores(name)
      : 'skipped';
    scannedThisRun++;
    checkedSet.add(name.toLowerCase());

    if (womStatus === 'available' && hiscoresStatus === 'available' && rs3Status === 'available') {
      const key = name.toLowerCase();
      if (!existingMap.has(key)) {
        const candidate = {
          name,
          length: name.length,
          source: 'scanner',
          womStatus,
          hiscoresStatus,
          rs3Status,
          foundAt: now,
        };
        existingMap.set(key, candidate);
        newCandidates.push(candidate);
        console.log(`  [+] Posible disponible: ${name} (${name.length}L)`);
      }
    }
  }

  // Merge and sort candidates (newest first)
  const allCandidates = Array.from(existingMap.values())
    .sort((a, b) => new Date(b.foundAt) - new Date(a.foundAt))
    .slice(0, MAX_CANDIDATES);

  // Merge recent feed releases (deduplicated by oldName + resolvedAt)
  const feedKey = (r) => `${r.oldName.toLowerCase()}|${r.resolvedAt}`;
  const feedMap = new Map();
  for (const r of [...newFeedReleases, ...(store.recentFeedReleases || [])]) {
    const k = feedKey(r);
    if (!feedMap.has(k)) feedMap.set(k, r);
  }
  const mergedFeed = Array.from(feedMap.values())
    .sort((a, b) => new Date(b.resolvedAt) - new Date(a.resolvedAt))
    .slice(0, MAX_FEED_RELEASES);

  const twoLetterCount = allCandidates.filter((c) => c.length === 2).length;
  const threeLetterCount = allCandidates.filter((c) => c.length === 3).length;

  const updatedStore = {
    updatedAt: now,
    stats: {
      totalScanned: checkedSet.size,
      scannedThisRun,
      totalCandidatesFound: allCandidates.length,
      twoLetterCount,
      threeLetterCount,
      lastRunNewCount: newCandidates.length,
    },
    candidates: allCandidates,
    recentFeedReleases: mergedFeed,
  };

  await writeJson(NAMES_FILE, updatedStore);
  await writeJson(CHECKED_FILE, Array.from(checkedSet).slice(-10000));

  console.log(
    `Resumen: ${scannedThisRun} escaneados, ${newCandidates.length} nuevos candidatos, ${allCandidates.length} total.`
  );

  const pagesUrl =
    process.env.PAGES_URL || 'https://kaiserone01.github.io/oldman/';
  await sendTelegramNotification(newCandidates, allCandidates, newFeedReleases, pagesUrl);
}

main().catch((err) => {
  console.error('Error fatal en check-names:', err);
  process.exit(1);
});
