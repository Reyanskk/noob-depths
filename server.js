'use strict';

/**
 * Robllion — alpha server.
 * Zero npm dependencies: plain Node http + static files + JSON API.
 * Runs on Wispbyte's free Node.js server (PORT comes from the panel).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { normalize, editDistance, toleranceFor } = require('./lib/normalize');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const HOST = process.env.HOST || '0.0.0.0';

function envInt(name, fallback, min, max) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

// Wispbyte/Pterodactyl expose the primary allocation as SERVER_PORT; plain Node hosts use PORT.
const PORT = envInt('PORT', envInt('SERVER_PORT', 3000, 0, 65535), 0, 65535);
const PREVIEW_MS = envInt('PREVIEW_MS', 3000, 0, 60000);
const ANSWER_MS = envInt('ANSWER_MS', 25000, 100, 600000);
// Extra server-side preview padding after a scored prompt so the client can play its
// 1.4s tier-reveal stamp and still show a full 3s preview for the next prompt.
const REVEAL_PAD_MS = envInt('REVEAL_PAD_MS', 1400, 0, 10000);
const GRACE_MS = envInt('GRACE_MS', 2500, 0, 30000); // network tolerance on top of the server-side deadline
const PROMPTS_PER_DIVE = 7;
const MAX_ANSWER_LENGTH = 64;
const MAX_BODY_BYTES = 8 * 1024;
const DAY_MS = 86400000;

// ---------- game metadata ----------
const TIERS = {
  10: { key: 'npc', label: 'NPC', emoji: '🟫', depth: 100 },
  15: { key: 'glitch', label: 'Glitch', emoji: '🟪', depth: 150 },
  30: { key: 'rookie', label: 'Rookie', emoji: '🟦', depth: 300 },
  60: { key: 'pro', label: 'Pro', emoji: '🟩', depth: 600 },
  85: { key: 'sweat', label: 'Sweat', emoji: '🟨', depth: 850 },
  100: { key: 'hacker', label: 'Hacker', emoji: '🟥', depth: 1000 },
};
const TIER_POINTS = [10, 15, 30, 60, 85, 100];

const LAYERS = [
  { number: 1, name: 'Spawn', min: 0 },
  { number: 2, name: 'Classic', min: 1000 },
  { number: 3, name: 'Obby', min: 2000 },
  { number: 4, name: 'Tycoon', min: 3000 },
  { number: 5, name: 'Simulator', min: 4000 },
  { number: 6, name: 'The Backrooms', min: 5000 },
  { number: 7, name: 'The Void', min: 6000 },
];

// Dive #1 on 2026-01-01 UTC (anonymous day counter, not a launch date claim).
const EPOCH_UTC = Date.UTC(2026, 0, 1);

// ---------- prompt bank ----------
const bank = loadBank();
const prompts = bank.prompts;

function loadBank() {
  const file = path.join(DATA_DIR, 'prompts.json');
  if (!fs.existsSync(file)) {
    console.error('data/prompts.json missing. Run: npm run build:bank');
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const prompts = {};
  for (const [id, prompt] of Object.entries(raw.prompts)) {
    const byKey = new Map();
    const answers = prompt.answers.map((a, idx) => {
      const keys = [a.name, ...(a.aliases || [])].map(normalize).filter(Boolean);
      const uniqueKeys = [...new Set(keys)];
      for (const k of uniqueKeys) byKey.set(k, idx);
      return { ...a, keys: uniqueKeys };
    });
    const topAnswer = (answers.find((a) => a.tier === 10) || answers[0]).name;
    prompts[id] = { ...prompt, answers, byKey, topAnswer };
  }
  return { ...raw, prompts };
}

// ---------- session secret (survives restarts on disk, overridable by env) ----------
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const file = path.join(DATA_DIR, '.session-secret');
  try {
    if (fs.existsSync(file)) {
      const existing = fs.readFileSync(file, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const fresh = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, fresh + '\n', { mode: 0o600 });
    return fresh;
  } catch (err) {
    console.warn('Could not persist session secret, using in-memory secret:', err.message);
    return crypto.randomBytes(32).toString('hex');
  }
}
const SECRET = loadSecret();

// ---------- daily selection ----------
function hashInt(x) {
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return (x ^ (x >>> 16)) >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(list, rng) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const BUCKETS = { letter: [], collection: [], themed: [], wildcard: [] };
for (const id of bank.pool) {
  const p = prompts[id];
  if (BUCKETS[p.bucket]) BUCKETS[p.bucket].push(id);
}

function composeSet(rng) {
  const useWildcard = rng() < 0.4;
  const plan = useWildcard
    ? { letter: 2, collection: 2, themed: 2, wildcard: 1 }
    : { letter: 3, collection: 2, themed: 2, wildcard: 0 };
  const chosen = [];
  for (const [bucket, count] of Object.entries(plan)) {
    if (!count) continue;
    chosen.push(...shuffle(BUCKETS[bucket], rng).slice(0, count));
  }
  return shuffle(chosen, rng);
}

function selectDailyPrompts(dayNumber) {
  const rng = mulberry32(hashInt(dayNumber ^ 0x9e3779b9));
  const ids = composeSet(rng);
  if (ids.length !== PROMPTS_PER_DIVE) throw new Error('Daily selection is not 7 prompts');
  return ids;
}

function selectEndlessPrompts() {
  const seed = crypto.randomInt(0, 0xffffffff);
  const ids = composeSet(mulberry32(seed));
  if (ids.length !== PROMPTS_PER_DIVE) throw new Error('Endless selection is not 7 prompts');
  return ids;
}

function todayInfo(now = Date.now()) {
  const d = new Date(now);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dayNumber = Math.floor((midnight - EPOCH_UTC) / DAY_MS) + 1;
  return {
    dayNumber,
    date: new Date(midnight).toISOString().slice(0, 10),
    resetsAt: new Date(midnight + DAY_MS).toISOString(),
  };
}

// ---------- tokens ----------
function signPayload(payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function isValidPayload(p) {
  if (!p || typeof p !== 'object' || p.v !== 1) return false;
  if (p.m !== 'daily' && p.m !== 'endless') return false;
  if (!Array.isArray(p.p) || p.p.length !== PROMPTS_PER_DIVE) return false;
  if (!p.p.every((id) => typeof id === 'string' && prompts[id])) return false;
  if (!Number.isInteger(p.i) || p.i < 0 || p.i >= PROMPTS_PER_DIVE) return false;
  if (!Array.isArray(p.a) || p.a.length !== p.i) return false;
  if (!Number.isFinite(p.n) || !Number.isFinite(p.s) || !Number.isFinite(p.d)) return false;
  return true;
}

function verifyToken(token) {
  if (typeof token !== 'string' || token.length > 12000) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest();
  let got;
  try {
    got = Buffer.from(sig, 'base64url');
  } catch {
    return null;
  }
  if (got.length !== expected.length || !crypto.timingSafeEqual(got, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return isValidPayload(payload) ? payload : null;
  } catch {
    return null;
  }
}

function newRoundToken(mode, dayNumber, promptIds, index) {
  const now = Date.now();
  const startsAt = now + PREVIEW_MS;
  const deadline = startsAt + ANSWER_MS;
  const payload = { v: 1, m: mode, n: dayNumber, p: promptIds, i: index, a: [], s: startsAt, d: deadline };
  return { token: signPayload(payload), startsAt, deadline, serverNow: now };
}

// ---------- answer matching ----------
/**
 * Returns { answer, tier } for a recognized answer, or null.
 * Unknown answers can be retried (the timer keeps running).
 */
function matchAnswer(prompt, rawInput) {
  const typedKey = normalize(rawInput);
  if (!typedKey || typedKey.length > MAX_ANSWER_LENGTH) return null;

  // 1. exact key (name or alias)
  const exactIdx = prompt.byKey.get(typedKey);
  if (exactIdx !== undefined) {
    const a = prompt.answers[exactIdx];
    return { name: a.name, tier: a.tier };
  }

  // 2. typo-tolerant fuzzy match: best candidate must be unique
  let bestDist = Infinity;
  let bestIdx = -1;
  let tied = false;
  for (const a of prompt.answers) {
    for (const key of a.keys) {
      const tol = Math.min(toleranceFor(key), toleranceFor(typedKey));
      if (tol === 0) continue;
      const dist = editDistance(typedKey, key, tol);
      if (dist > tol) continue;
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = prompt.answers.indexOf(a);
        tied = false;
      } else if (dist === bestDist && bestIdx !== prompt.answers.indexOf(a)) {
        tied = true;
      }
    }
  }
  if (bestIdx >= 0 && !tied) {
    const a = prompt.answers[bestIdx];
    return { name: a.name, tier: a.tier, fuzzy: true };
  }
  return null;
}

// ---------- scoring / results ----------
function layerForDepth(depth) {
  let idx = 0;
  for (let k = 0; k < LAYERS.length; k++) if (depth >= LAYERS[k].min) idx = k;
  return idx;
}

function buildResults(payload) {
  const items = payload.p.map((promptId, index) => {
    const prompt = prompts[promptId];
    const rec = payload.a[index] || { ok: false, a: null, t: 0 };
    const ok = Boolean(rec.ok && TIERS[rec.t]);
    const tier = ok ? TIERS[rec.t] : null;
    return {
      index,
      promptId,
      category: prompt.category,
      text: prompt.text,
      accepted: ok,
      yourAnswer: rec.a || null,
      tier: ok ? rec.t : 0,
      tierKey: tier ? tier.key : 'miss',
      tierLabel: tier ? tier.label : 'Missed',
      emoji: tier ? tier.emoji : '⬛',
      points: ok ? rec.t : 0,
      depth: ok ? rec.t * 10 : 0,
      topAnswer: prompt.topAnswer,
    };
  });
  const points = items.reduce((sum, it) => sum + it.points, 0);
  const depth = points * 10;
  const layerIdx = layerForDepth(depth);
  const layer = LAYERS[layerIdx];
  const nextLayer = layerIdx < LAYERS.length - 1 ? LAYERS[layerIdx + 1] : null;
  const tierCounts = {};
  for (const t of TIER_POINTS) tierCounts[TIERS[t].key] = items.filter((it) => it.tier === t).length;
  return {
    mode: payload.m,
    diveNumber: payload.n,
    items,
    summary: {
      points,
      depth,
      correct: items.filter((it) => it.accepted).length,
      tierCounts,
      layer: {
        number: layer.number,
        name: layer.name,
        min: layer.min,
        next: nextLayer ? { number: nextLayer.number, name: nextLayer.name, min: nextLayer.min } : null,
      },
    },
  };
}

// ---------- HTTP helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.txt', '.xml', '.webmanifest']);

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'"
  );
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  securityHeaders(res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(res.req.method === 'HEAD' ? undefined : body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return reject(Object.assign(new Error('Body must be a JSON object'), { status: 400 }));
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------- API handlers ----------
function publicPrompt(prompt, index) {
  return { index, id: prompt.id, category: prompt.category, text: prompt.text };
}

function handleMeta() {
  const now = Date.now();
  const t = todayInfo(now);
  const promptPreview = selectDailyPrompts(t.dayNumber).map((id) => ({
    id,
    category: prompts[id].category,
  }));
  return {
    now,
    today: { date: t.date, diveNumber: t.dayNumber, resetsAt: t.resetsAt },
    previewSeconds: PREVIEW_MS / 1000,
    answerSeconds: ANSWER_MS / 1000,
    promptsPerDive: PROMPTS_PER_DIVE,
    tiers: TIER_POINTS.map((points) => ({ points, ...TIERS[points] })),
    layers: LAYERS,
    todayCategories: promptPreview.map((p) => p.category),
  };
}

function handleStart(body) {
  const mode = body.mode === 'endless' ? 'endless' : body.mode === 'daily' || body.mode === undefined ? 'daily' : null;
  if (!mode) throw new HttpError(400, 'bad_mode', 'Unknown game mode.');
  const now = Date.now();
  const t = todayInfo(now);
  const promptIds = mode === 'daily' ? selectDailyPrompts(t.dayNumber) : selectEndlessPrompts();
  const round = newRoundToken(mode, mode === 'daily' ? t.dayNumber : 0, promptIds, 0);
  return {
    token: round.token,
    mode,
    diveNumber: t.dayNumber,
    date: t.date,
    startsAt: round.startsAt,
    deadline: round.deadline,
    serverNow: round.serverNow,
    previewSeconds: PREVIEW_MS / 1000,
    answerSeconds: ANSWER_MS / 1000,
    total: PROMPTS_PER_DIVE,
    prompts: promptIds.map((id, index) => publicPrompt(prompts[id], index)),
  };
}

function advanceOrFinish(payload, rec, now) {
  const prompt = prompts[payload.p[payload.i]];
  const nextIdx = payload.i + 1;
  const nextAnswers = [...payload.a, rec];

  if (nextIdx >= PROMPTS_PER_DIVE) {
    const finalPayload = { ...payload, i: nextIdx, a: nextAnswers };
    // i === 7 is only used transiently for scoring; tokens are never issued for it.
    const results = buildResults({ ...finalPayload });
    return { done: true, results, serverNow: now };
  }

  const startsAt = now + PREVIEW_MS + REVEAL_PAD_MS;
  const deadline = startsAt + ANSWER_MS;
  const nextPayload = { ...payload, i: nextIdx, a: nextAnswers, s: startsAt, d: deadline };
  const nextPrompt = prompts[payload.p[nextIdx]];
  return {
    done: false,
    token: signPayload(nextPayload),
    index: nextIdx,
    startsAt,
    deadline,
    serverNow: now,
    prompt: publicPrompt(nextPrompt, nextIdx),
  };
}

function handleAnswer(body) {
  const payload = verifyToken(body.token);
  if (!payload) throw new HttpError(400, 'invalid_token', 'That dive expired. Start a new one.');
  const now = Date.now();
  const prompt = prompts[payload.p[payload.i]];
  const timedOutByServer = now > payload.d + GRACE_MS;

  // No typing before the preview ends — the server owns the clock.
  if (now < payload.s) {
    return {
      result: 'too_early',
      accepted: false,
      promptIndex: payload.i,
      message: 'Hold on — the timer has not started yet.',
      serverNow: now,
      startsAt: payload.s,
      deadline: payload.d,
    };
  }

  // Client-reported timeout, or the server deadline already passed.
  if (body.timeout === true || timedOutByServer) {
    const rec = { ok: false, a: null, t: 0 };
    const next = advanceOrFinish(payload, rec, now);
    return {
      result: 'timeout',
      accepted: false,
      promptIndex: payload.i,
      tier: 0,
      tierKey: 'miss',
      tierLabel: 'Missed',
      emoji: '⬛',
      points: 0,
      depth: 0,
      ...next,
    };
  }

  if (typeof body.answer !== 'string') throw new HttpError(400, 'bad_answer', 'Answer must be text.');
  const raw = body.answer.trim().slice(0, 200);
  if (!raw) {
    return { result: 'empty', accepted: false, promptIndex: payload.i, serverNow: now, deadline: payload.d };
  }
  if (raw.length > MAX_ANSWER_LENGTH) {
    return {
      result: 'unknown',
      accepted: false,
      promptIndex: payload.i,
      message: `Keep it under ${MAX_ANSWER_LENGTH} characters.`,
      serverNow: now,
      deadline: payload.d,
    };
  }

  const match = matchAnswer(prompt, raw);
  if (!match) {
    return {
      result: 'unknown',
      accepted: false,
      promptIndex: payload.i,
      message: "We don't know that one. Check the spelling or try a different answer.",
      serverNow: now,
      deadline: payload.d,
    };
  }

  const tier = TIERS[match.tier];
  const rec = { ok: true, a: match.name, t: match.tier };
  const next = advanceOrFinish(payload, rec, now);
  return {
    result: 'accepted',
    accepted: true,
    promptIndex: payload.i,
    answer: match.name,
    fuzzy: Boolean(match.fuzzy),
    tier: match.tier,
    tierKey: tier.key,
    tierLabel: tier.label,
    emoji: tier.emoji,
    points: match.tier,
    depth: match.tier * 10,
    ...next,
  };
}

// ---------- static files ----------
const gzipCache = new Map();

function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, 'Bad request');
  }
  if (decoded.includes('\0')) return sendText(res, 400, 'Bad request');

  let rel = decoded === '/' ? '/index.html' : decoded;
  let filePath = path.join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    return sendText(res, 403, 'Forbidden');
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }
  if (stat && stat.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    try {
      stat = fs.statSync(filePath);
    } catch {
      stat = null;
    }
  }

  // SPA-style fallback for extension-less routes (e.g. /play, /how-to-play).
  if (!stat && !path.extname(rel)) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
    try {
      stat = fs.statSync(filePath);
    } catch {
      stat = null;
    }
  }
  if (!stat || !stat.isFile()) {
    return sendText(res, 404, 'Not found');
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME[ext] || 'application/octet-stream';
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
  const headers = {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
    ETag: etag,
  };
  securityHeaders(res);

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }

  const acceptsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
  if (acceptsGzip && COMPRESSIBLE.has(ext) && stat.size > 512) {
    const key = `${filePath}:${stat.size}:${stat.mtimeMs}`;
    let buf = gzipCache.get(key);
    if (!buf) {
      buf = zlib.gzipSync(fs.readFileSync(filePath), { level: 9 });
      if (gzipCache.size > 64) gzipCache.clear();
      gzipCache.set(key, buf);
    }
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = buf.length;
    headers['Vary'] = 'Accept-Encoding';
    res.writeHead(200, headers);
    return res.end(req.method === 'HEAD' ? undefined : buf);
  }

  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(filePath).pipe(res);
}

function sendText(res, status, text) {
  securityHeaders(res);
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const method = req.method || 'GET';
  let pathname = '/';
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    pathname = url.pathname;
    res.req = req;

    if (pathname === '/healthz') {
      return sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()), version: bank.version });
    }

    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/meta' && (method === 'GET' || method === 'HEAD')) {
        return sendJson(res, 200, handleMeta());
      }
      if (pathname === '/api/dive/start' && method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 200, handleStart(body));
      }
      if (pathname === '/api/answer' && method === 'POST') {
        const body = await readJsonBody(req);
        return sendJson(res, 200, handleAnswer(body));
      }
      return sendJson(res, 404, { error: 'not_found', message: 'Unknown API route.' });
    }

    if (method !== 'GET' && method !== 'HEAD') return sendText(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (err) {
    const status = Number(err && err.status) || 500;
    if (status >= 500) console.error('Request error:', err);
    if (res.headersSent) return res.end();
    if (pathname.startsWith('/api/')) {
      return sendJson(res, status, {
        error: err.code || 'server_error',
        message: status >= 500 ? 'Something broke on our end. Try again.' : err.message,
      });
    }
    return sendText(res, status, status >= 500 ? 'Server error' : err.message || 'Request error');
  } finally {
    if (pathname.startsWith('/api/')) {
      const ms = Date.now() - started;
      if (ms > 50 || method !== 'GET' || process.env.LOG_REQUESTS) {
        console.log(`${method} ${pathname} ${res.statusCode} ${ms}ms`);
      }
    }
  }
});

server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.keepAliveTimeout = 5000;

server.listen(PORT, HOST, () => {
  const addr = server.address();
  console.log(`Robllion alpha listening on http://${HOST}:${addr.port}`);
  console.log(`Prompt bank: ${Object.keys(prompts).length} prompts, daily pool ${bank.pool.length}`);
  if (!process.env.SESSION_SECRET) console.log('SESSION_SECRET not set — using persisted local secret (data/.session-secret).');
});

function shutdown() {
  console.log('Shutting down…');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
