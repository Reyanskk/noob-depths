'use strict';

/**
 * Builds data/prompts.json from the human-edited sources in data/.
 * Run with: node scripts/build-bank.js
 * Fails loudly on duplicate answers/aliases, bad tiers or missing prompt ids.
 */
const fs = require('node:fs');
const path = require('node:path');
const { normalize } = require('../lib/normalize');

const TIERS = [10, 15, 30, 60, 85, 100];
const LETTERS = ['B', 'S', 'T', 'P', 'D', 'F', 'M', 'R', 'A'];

// Daily order. Every rolling window of 7 prompts is a varied mix of
// letters, collections, themed prompts and the occasional wildcard.
const POOL_ORDER = [
  'letter-b', 'blox-fruits', 'horror', 'letter-s', 'luau', 'game-any',
  'letter-t', 'classic', 'letter-p', 'adopt-me-pets', 'anime', 'letter-d',
  'avatar-items', 'letter-f', 'driving', 'letter-m', 'genres', 'letter-r',
  'studio-services', 'letter-a', 'simulator',
];

const root = path.join(__dirname, '..');
const gamesSource = require(path.join(root, 'data/games.js'));
const collections = require(path.join(root, 'data/prompt-collections.js'));
const themed = require(path.join(root, 'data/prompt-themed.js'));

function parseEntry(raw) {
  const [namePart, aliasPart = ''] = String(raw).split('|');
  const name = namePart.trim();
  if (!name) throw new Error(`Empty answer entry: ${JSON.stringify(raw)}`);
  const aliases = aliasPart
    .split(';')
    .map((a) => a.trim())
    .filter(Boolean);
  return { name, aliases };
}

function buildAnswers(tierGroups, label) {
  const answers = [];
  const seen = new Map();
  for (const tier of TIERS) {
    const list = tierGroups[tier] || [];
    for (const raw of list) {
      const { name, aliases } = parseEntry(raw);
      for (const key of [name, ...aliases].map(normalize)) {
        if (!key) throw new Error(`[${label}] answer normalizes to empty: ${JSON.stringify(raw)}`);
        if (seen.has(key) && seen.get(key) !== name) {
          throw new Error(`[${label}] duplicate key "${key}" (${raw}) already used by "${seen.get(key)}"`);
        }
        seen.set(key, name);
      }
      answers.push({ name, aliases, tier });
    }
  }
  if (answers.length < 5) throw new Error(`[${label}] only ${answers.length} answers`);
  return answers;
}

// ---------- master game list ----------
const games = [];
const gameSeen = new Map();
for (const tier of TIERS) {
  for (const raw of gamesSource[tier] || []) {
    const { name, aliases } = parseEntry(raw);
    for (const key of [name, ...aliases].map(normalize)) {
      if (!key) throw new Error(`Game normalizes to empty: ${JSON.stringify(raw)}`);
      if (gameSeen.has(key) && gameSeen.get(key) !== name) {
        throw new Error(`Duplicate game key "${key}" (${raw}) vs "${gameSeen.get(key)}"`);
      }
      gameSeen.set(key, name);
    }
    games.push({ name, aliases, tier, order: games.length });
  }
}

// ---------- auto-balanced letter prompts ----------
function autoTier(index, count) {
  const p = (index + 0.5) / count;
  if (p < 0.10) return 10;
  if (p < 0.22) return 15;
  if (p < 0.45) return 30;
  if (p < 0.70) return 60;
  if (p < 0.88) return 85;
  return 100;
}

function buildLetterPrompt(letter) {
  const upper = letter.toUpperCase();
  const inSet = games
    .filter((g) => [g.name, ...g.aliases].some((n) => n.trim().charAt(0).toUpperCase() === upper))
    .sort((a, b) => a.tier - b.tier || a.order - b.order);
  if (inSet.length < 8) throw new Error(`Letter ${upper} only has ${inSet.length} games`);
  const answers = inSet.map((g, i) => ({
    name: g.name,
    aliases: g.aliases,
    tier: autoTier(i, inSet.length),
  }));
  return {
    id: `letter-${letter.toLowerCase()}`,
    bucket: 'letter',
    category: `LETTER ${upper}`,
    text: `Name a Roblox game that starts with the letter ${upper}.`,
    answers,
  };
}

// ---------- assemble prompts ----------
const prompts = {};

prompts['game-any'] = {
  id: 'game-any',
  bucket: 'wildcard',
  category: 'ANY GAME',
  text: 'Name a Roblox game.',
  answers: buildAnswers(
    Object.fromEntries(TIERS.map((t) => [t, gamesSource[t] || []])),
    'game-any'
  ),
};

for (const letter of LETTERS) {
  const p = buildLetterPrompt(letter);
  prompts[p.id] = p;
}

for (const p of collections) {
  prompts[p.id] = {
    id: p.id,
    bucket: 'collection',
    category: p.category,
    text: p.text,
    answers: buildAnswers(p.tiers, p.id),
  };
}

for (const p of themed) {
  prompts[p.id] = {
    id: p.id,
    bucket: 'themed',
    category: p.category,
    text: p.text,
    answers: buildAnswers(p.tiers, p.id),
  };
}

// ---------- validate pool ----------
const seenIds = new Set();
for (const id of POOL_ORDER) {
  if (!prompts[id]) throw new Error(`Pool references unknown prompt "${id}"`);
  if (seenIds.has(id)) throw new Error(`Pool lists "${id}" twice`);
  seenIds.add(id);
}
for (const id of Object.keys(prompts)) {
  if (!seenIds.has(id)) throw new Error(`Prompt "${id}" is not in POOL_ORDER`);
}

const out = {
  version: 1,
  generatedAt: new Date().toISOString(),
  letters: LETTERS,
  pool: POOL_ORDER,
  prompts,
};
fs.writeFileSync(path.join(root, 'data/prompts.json'), JSON.stringify(out, null, 2) + '\n');

// ---------- summary ----------
console.log(`Built data/prompts.json: ${Object.keys(prompts).length} prompts, ${POOL_ORDER.length} in daily pool\n`);
const header = ['id', 'bucket', 'answers', TIERS.join('/')].join('\t');
console.log(header);
for (const id of POOL_ORDER) {
  const p = prompts[id];
  const counts = TIERS.map((t) => p.answers.filter((a) => a.tier === t).length);
  console.log([id, p.bucket, p.answers.length, counts.join('/')].join('\t'));
  for (const t of TIERS) {
    if (!counts[TIERS.indexOf(t)] && t <= 85) {
      console.warn(`  ! ${id} has no ${t}-point answers`);
    }
  }
}
console.log(`\nGames in master list: ${games.length}`);
