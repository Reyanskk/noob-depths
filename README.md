# Robllion

A daily Roblox rarity trivia game in the spirit of Krillion: seven prompts, 25 seconds each, and the rarer your answer the deeper you dig. Every point is 10 studs — a perfect dive reaches The Void at 7,000 studs.

> Unofficial fan project. Not affiliated with, endorsed by, or sponsored by Roblox Corporation.

**Public address:** `https://robllion.freesrv.com` (point the subdomain at the Node server described below).

## Status

**v0.1.0-alpha — playable.** Landing page, how-to-play guide, daily dive, endless practice, tier reveals, results, share text and local attempt persistence are in place.

- Zero npm dependencies (plain Node.js `http` server) — runs on Wispbyte's free Node.js server (512 MB RAM / 1 GB disk) or anywhere Node 18+ runs.
- Signed, stateless round tokens: the browser never receives the answer lists, and the server enforces previews and deadlines.
- Typo-tolerant answer matching (aliases + Damerau-Levenshtein fuzzy match).
- Daily Dive seeded from the UTC date (same prompts for everyone) + Endless practice mode.
- One ranked daily attempt per device, saved in `localStorage`; replay as an unranked practice run afterwards.
- Mobile-first UI, keyboard support, reduced-motion support, no accounts, no trackers.
- Rarity tiers: NPC 10 · Glitch 15 · Rookie 30 · Pro 60 · Sweat 85 · Hacker 100.

### Alpha limitations

- The daily attempt guard is client-side (`localStorage`); there are no accounts or server-side leaderboards yet.
- The prompt bank is committed to this public repo, so it is readable by anyone who looks. The API never sends answers during a dive, but this is not a competitive anti-cheat build.
- `simulator` currently has no 85-point answer; the bank builder prints this as a warning. Everything else has full tier coverage.

## Run locally

```bash
npm run build:bank   # regenerate data/prompts.json from data/*.js sources
npm start            # http://localhost:3000
npm test             # API test suite (spawns the server with compressed timings)
```

`PORT` controls the listening port (default `3000`). In production set `SESSION_SECRET` to a long random string; if unset the server persists one in `data/.session-secret`.

Optional timing overrides (used by the tests, not needed in production): `PREVIEW_MS`, `ANSWER_MS`, `REVEAL_PAD_MS`, `GRACE_MS`.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/meta` | Server time, today's dive number, reset time, tier/layer metadata |
| `POST` | `/api/dive/start` | `{ "mode": "daily" \| "endless" }` → signed token + 7 prompts (no answers) |
| `POST` | `/api/answer` | `{ "token", "answer" }` or `{ "token", "timeout": true }` → tier/points + next token or final results |
| `GET` | `/healthz` | Health check |

Unknown answers return `accepted: false` and keep the same token, so the player can retry while the clock runs. Answers typed before the preview ends are rejected as `too_early`. A completed dive returns all prompt answers and per-prompt tiers for the results screen.

## Deploying to Wispbyte (free plan)

1. Create a **free Node.js server** in the Wispbyte client panel.
2. Upload this project (or connect the GitHub repo). Keep `data/prompts.json` in the upload; it is the built bank. Unzip [the release zip] at the server root so `index.js`, `server.js` and `data/` sit directly in `/home/container/`.
3. Open **Startup** and set **JS_FILE** to `index.js` (the default) or `server.js`. Both work: `index.js` is a thin entry point for panels that expect it.
4. Note the port in **Console → Server info → Address** (the number after `:`). The app binds `0.0.0.0` and automatically uses `PORT`, then `SERVER_PORT` (the allocation Wispbyte/Pterodactyl injects). If the console still logs port 3000, edit the **Startup Command** to force the panel port, e.g. `PORT=16164 node index.js`, or add `PORT` as an environment variable.
5. Set `SESSION_SECRET` to a long random string in the panel's environment variables if available. Otherwise the server creates and stores one under `data/`.
6. Press **Start** in **Console** and confirm the log says `listening on http://0.0.0.0:<assigned port>`. Check `/healthz`; it should return `{"ok":true,...}`.
7. Attach the created subdomain (`robllion.freesrv.com`) to this server in **Subdomains**. Subdomains route to the server's primary port — open `https://robllion.freesrv.com/` without a `:port` suffix. The Node server serves both the API and the static frontend, so no separate website product is needed.
8. Log in to the free panel at least once every 14 days to keep the server running.

If the subdomain still shows **"Web server isn't running"**, open **Console** and check for a startup error (wrong JS_FILE, missing `data/prompts.json`, or port mismatch). The process must stay running and listen on the assigned port, not `localhost`.

### Why a Node server instead of static hosting?

A static-only deploy would expose the whole answer bank to the browser. This project keeps answers behind `/api/answer` and signs each round, so the Node runtime is required.

## Editing the prompt bank

- `data/games.js` — master list of Roblox games with global familiarity tiers; powers "Name a Roblox game.", every letter prompt (re-balanced relative to that letter's set) and the themed sets.
- `data/prompt-collections.js` — closed-set prompts (Blox Fruits fruits, Adopt Me pets, Luau, avatar items, genres, Studio services).
- `data/prompt-themed.js` — horror, simulator, classic, anime and driving prompts.
- `scripts/build-bank.js` — validates duplicates, builds `data/prompts.json`, sets the daily pool order. Add `Name | alias one; alias two` for aliases.

After editing any source file run `npm run build:bank`, then `npm test`.

## Project layout

```
index.js                   thin entry point for Wispbyte's default JS_FILE
server.js                  API, token signing, scoring, static serving
lib/normalize.js           answer normalization + edit distance
data/                      prompt sources and generated prompts.json
scripts/build-bank.js      prompt bank builder / validator
public/                    frontend (HTML/CSS/JS, self-hosted font, SVG art)
test/                      server API tests
```

## Tests

The suite covers metadata/static serving, daily determinism, endless uniqueness, too-early rejection, fuzzy matching, unknown-answer retries, server deadline enforcement, a perfect seven-prompt dive, a dive with a timeout, and tampered tokens:

```bash
npm test
```

## License

MIT — see `LICENSE`.
