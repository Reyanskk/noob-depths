# Noob Depths

A daily Roblox rarity trivia game in the spirit of Krillion: seven prompts, 25 seconds each, and the rarer your answer the deeper you dig. Every point is 10 studs — a perfect dive reaches The Void at 7,000 studs.

> Unofficial fan project. Not affiliated with, endorsed by, or sponsored by Roblox Corporation.

## Status

**v0.1.0-alpha** — backend, prompt bank and API are in place. Frontend is in progress.

- Zero npm dependencies (plain Node.js `http` server) — runs on Wispbyte's free Node.js server (512 MB RAM / 1 GB disk) or anywhere Node 18+ runs.
- Signed, stateless round tokens: the browser never receives the answer lists, and timers are enforced server-side.
- Typo-tolerant answer matching (aliases + Damerau-Levenshtein fuzzy match).
- Daily Dive seeded from the UTC date (same prompts for everyone) + Endless practice mode.
- Rarity tiers: NPC 10 · Glitch 15 · Rookie 30 · Pro 60 · Sweat 85 · Hacker 100.

## Run locally

```bash
npm run build:bank   # regenerate data/prompts.json from data/*.js sources
npm start            # http://localhost:3000
npm test             # API test suite
```

`PORT` controls the listening port (default `3000`). In production set `SESSION_SECRET` to a long random string; if unset the server persists one in `data/.session-secret`.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/meta` | Server time, today's dive number, tier and layer metadata |
| `POST` | `/api/dive/start` | `{ "mode": "daily" \| "endless" }` → signed token + 7 prompts (no answers) |
| `POST` | `/api/answer` | `{ "token", "answer" }` or `{ "token", "timeout": true }` → tier/points + next token or final results |
| `GET` | `/healthz` | Health check |

## Editing the prompt bank

- `data/games.js` — master list of Roblox games with global familiarity tiers; powers "Name a Roblox game.", every letter prompt (re-balanced relative to that letter's set) and the themed sets.
- `data/prompt-collections.js` — closed-set prompts (Blox Fruits fruits, Adopt Me pets, Luau, avatar items, genres, Studio services).
- `data/prompt-themed.js` — horror, simulator, classic, anime and driving prompts.
- `scripts/build-bank.js` — validates duplicates, builds `data/prompts.json`, sets the daily pool order. Add `Name | alias one; alias two` for aliases.

## Deploying to Wispbyte (free plan)

1. Create a **free Node.js server** in the Wispbyte client panel.
2. Upload this project (or connect the GitHub repo), keeping `data/prompts.json` in the upload.
3. Create the server, set the startup/entry file to `server.js` (or start command `node server.js`).
4. Set `PORT` to the port shown in **Console → Server info → Address** (the number after `:`), or the platform's injected `PORT` if provided.
5. Start the server, then optionally add a free subdomain (e.g. `noob-depths.wisp.uno`) under **Subdomains**.
6. Log in to the panel at least once every 14 days to keep the free server running.

## Project layout

```
server.js                  API, token signing, scoring, static serving
lib/normalize.js           answer normalization + edit distance
data/                      prompt sources and generated prompts.json
scripts/build-bank.js      prompt bank builder / validator
public/                    frontend (static HTML/CSS/JS)
test/                      server tests
```
