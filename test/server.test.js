'use strict';

/**
 * Robllion API tests.
 * Spawns the real server on an ephemeral port with compressed timings.
 */
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { once } = require('node:events');

const ROOT = path.join(__dirname, '..');
const bank = require(path.join(ROOT, 'data', 'prompts.json'));

const PREVIEW_MS = 100;
const ANSWER_MS = 400;
const GRACE_MS = 100;

let child;
let baseUrl;
let serverLog = '';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function serverOffset(payload) {
  return Number(payload.serverNow) - Date.now();
}

async function waitForServerTime(targetServerMs, offset, pad = 30) {
  const delay = targetServerMs - (Date.now() + offset) + pad;
  if (delay > 0) await wait(delay);
}

async function post(pathname, body) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function get(pathname) {
  const res = await fetch(`${baseUrl}${pathname}`);
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  return { status: res.status, data, text, headers: res.headers };
}

async function start(mode = 'daily') {
  const { status, data } = await post('/api/dive/start', { mode });
  assert.equal(status, 200);
  assert.ok(data.token, 'start returns a token');
  assert.equal(data.prompts.length, 7);
  return data;
}

function maxAnswerFor(promptId) {
  const prompt = bank.prompts[promptId];
  assert.ok(prompt, `prompt ${promptId} exists`);
  return prompt.answers.reduce((best, answer) => (answer.tier > best.tier ? answer : best), prompt.answers[0]);
}

function layerNumberForDepth(depth) {
  const layers = [
    [1, 0],
    [2, 1000],
    [3, 2000],
    [4, 3000],
    [5, 4000],
    [6, 5000],
    [7, 6000],
  ];
  let number = 1;
  for (const [candidate, min] of layers) if (depth >= min) number = candidate;
  return number;
}

before(async () => {
  child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '0',
      SESSION_SECRET: 'robllion-test-secret-0123456789abcdef',
      PREVIEW_MS: String(PREVIEW_MS),
      ANSWER_MS: String(ANSWER_MS),
      REVEAL_PAD_MS: '0',
      GRACE_MS: String(GRACE_MS),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server did not start.\n${serverLog}`)), 5000);
    const onData = (chunk) => {
      serverLog += chunk.toString();
      const match = serverLog.match(/listening on http:\/\/[^:]+:(\d+)/);
      if (match) {
        clearTimeout(timer);
        baseUrl = `http://127.0.0.1:${match[1]}`;
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => {
      serverLog += chunk.toString();
    });
    child.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.once('exit', (code) => {
      if (!baseUrl) {
        clearTimeout(timer);
        reject(new Error(`Server exited early (${code}).\n${serverLog}`));
      }
    });
  });
});

after(async () => {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([once(child, 'exit'), wait(2000)]);
  if (child.exitCode === null) child.kill('SIGKILL');
});

describe('Robllion API', () => {
  it('serves health, metadata, and the static front end', async () => {
    const health = await get('/healthz');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const meta = await get('/api/meta');
    assert.equal(meta.status, 200);
    assert.ok(Number.isInteger(meta.data.today.diveNumber));
    assert.match(meta.data.today.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(meta.data.tiers.length, 6);
    assert.equal(meta.data.layers.length, 7);
    assert.equal(meta.data.todayCategories.length, 7);
    assert.equal(meta.data.previewSeconds, PREVIEW_MS / 1000);
    assert.equal(meta.data.answerSeconds, ANSWER_MS / 1000);
    assert.doesNotMatch(JSON.stringify(meta.data), /"answers"|"aliases"|"topAnswer"/);

    const home = await get('/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(home.text, /Out-obscure the/);
    assert.match(home.text, /Unofficial fan project/);
    assert.match(home.text, /\/js\/app\.js/);

    const play = await get('/play');
    assert.equal(play.status, 200);
    assert.match(play.text, /playStage/);

    const guide = await get('/how-to-play');
    assert.equal(guide.status, 200);
    assert.match(guide.text, /How to play/);

    const missingApi = await get('/api/nope');
    assert.equal(missingApi.status, 404);
    assert.equal(missingApi.data.error, 'not_found');

    const answerLeak = await get('/data/prompts.json');
    assert.equal(answerLeak.status, 404);
  });

  it('creates deterministic daily dives and random endless dives without leaking answers', async () => {
    const first = await start('daily');
    const second = await start('daily');
    assert.deepEqual(
      first.prompts.map((prompt) => prompt.id),
      second.prompts.map((prompt) => prompt.id)
    );
    assert.equal(first.mode, 'daily');
    assert.ok(Number.isInteger(first.diveNumber));

    for (const prompt of first.prompts) {
      assert.deepEqual(Object.keys(prompt).sort(), ['category', 'id', 'index', 'text']);
    }
    assert.doesNotMatch(JSON.stringify(first), /"answers"|"aliases"|"tier"/);

    const endless = await start('endless');
    assert.equal(endless.mode, 'endless');
    assert.equal(endless.prompts.length, 7);
    assert.equal(new Set(endless.prompts.map((prompt) => prompt.id)).size, 7);

    const badMode = await post('/api/dive/start', { mode: 'wat' });
    assert.equal(badMode.status, 400);
    assert.equal(badMode.data.error, 'bad_mode');
  });

  it('rejects answers before the preview ends, then accepts them', async () => {
    const dive = await start('endless');
    const answer = maxAnswerFor(dive.prompts[0].id).name;

    const early = await post('/api/answer', { token: dive.token, answer });
    assert.equal(early.status, 200);
    assert.equal(early.data.result, 'too_early');
    assert.equal(early.data.accepted, false);

    const offset = serverOffset(dive);
    await waitForServerTime(dive.startsAt, offset);
    const accepted = await post('/api/answer', { token: dive.token, answer });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.data.result, 'accepted');
    assert.equal(accepted.data.accepted, true);
    assert.equal(accepted.data.answer, answer);
    assert.ok(accepted.data.token);
    assert.equal(accepted.data.index, 1);
  });

  it('lets an unknown answer be retried with the same token', async () => {
    const dive = await start('endless');
    const offset = serverOffset(dive);
    await waitForServerTime(dive.startsAt, offset);

    const unknown = await post('/api/answer', { token: dive.token, answer: 'zzzz-not-a-real-game' });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.data.result, 'unknown');
    assert.equal(unknown.data.accepted, false);
    assert.equal(unknown.data.token, undefined);

    const answer = maxAnswerFor(dive.prompts[0].id).name;
    const accepted = await post('/api/answer', { token: dive.token, answer });
    assert.equal(accepted.data.result, 'accepted');
    assert.equal(accepted.data.answer, answer);
  });

  it('accepts a one-character typo with fuzzy matching', async () => {
    const dive = await start('endless');
    const prompt = bank.prompts[dive.prompts[0].id];
    const candidates = prompt.answers
      .filter((answer) => answer.name.length >= 8)
      .sort((a, b) => b.name.length - a.name.length);
    assert.ok(candidates.length, 'prompt has a long enough answer to typo');

    let target = null;
    let typo = null;
    for (const candidate of candidates) {
      const attempt = candidate.name.slice(0, -1).trim();
      if (!attempt || attempt === candidate.name) continue;
      target = candidate;
      typo = attempt;
      break;
    }
    assert.ok(target && typo);

    const offset = serverOffset(dive);
    await waitForServerTime(dive.startsAt, offset);
    const response = await post('/api/answer', { token: dive.token, answer: typo });
    assert.equal(response.status, 200);
    assert.equal(response.data.result, 'accepted', `expected "${typo}" to match "${target.name}"`);
    assert.equal(response.data.fuzzy, true);
    assert.equal(response.data.answer, target.name);
  });

  it('enforces the server-side deadline', async () => {
    const dive = await start('endless');
    const offset = serverOffset(dive);
    await waitForServerTime(dive.deadline + GRACE_MS, offset, 80);

    const answer = maxAnswerFor(dive.prompts[0].id).name;
    const late = await post('/api/answer', { token: dive.token, answer });
    assert.equal(late.status, 200);
    assert.equal(late.data.result, 'timeout');
    assert.equal(late.data.accepted, false);
    assert.equal(late.data.tier, 0);
    assert.equal(late.data.tierKey, 'miss');
    assert.equal(late.data.done, false);
    assert.ok(late.data.token, 'timeout advances to a fresh prompt');
    assert.equal(late.data.index, 1);
  });

  it('scores a perfect dive end-to-end', async () => {
    const dive = await start('daily');
    const expectedPoints = dive.prompts.reduce((sum, prompt) => sum + maxAnswerFor(prompt.id).tier, 0);

    let response = null;
    let current = dive;
    for (let index = 0; index < 7; index++) {
      const offset = serverOffset(current);
      await waitForServerTime(current.startsAt, offset);
      const answer = maxAnswerFor(current.prompts[index].id).name;
      response = await post('/api/answer', { token: current.token, answer });
      assert.equal(response.status, 200);
      assert.equal(response.data.result, 'accepted');
      assert.equal(response.data.promptIndex, index);
      assert.equal(response.data.accepted, true);
      assert.equal(response.data.answer, answer);
      if (index < 6) {
        assert.equal(response.data.done, false);
        assert.ok(response.data.token);
        current = {
          ...current,
          token: response.data.token,
          startsAt: response.data.startsAt,
          deadline: response.data.deadline,
          serverNow: response.data.serverNow,
        };
      }
    }

    assert.equal(response.data.done, true);
    const results = response.data.results;
    assert.equal(results.items.length, 7);
    assert.equal(results.summary.correct, 7);
    assert.equal(results.summary.points, expectedPoints);
    assert.equal(results.summary.depth, expectedPoints * 10);
    assert.equal(results.summary.layer.number, layerNumberForDepth(results.summary.depth));
    assert.ok(results.summary.layer.name);

    for (const item of results.items) {
      assert.equal(item.accepted, true);
      assert.equal(item.tier, maxAnswerFor(item.promptId).tier);
      assert.equal(item.depth, item.tier * 10);
      assert.ok(item.topAnswer);
      assert.match(item.emoji, /\p{Extended_Pictographic}/u);
    }
    const tierCountsTotal = Object.values(results.summary.tierCounts).reduce((sum, count) => sum + count, 0);
    assert.equal(tierCountsTotal, 7);
  });

  it('records misses, advances, and returns complete final results', async () => {
    const dive = await start('endless');
    const expectedPoints = dive.prompts.slice(1).reduce((sum, prompt) => sum + maxAnswerFor(prompt.id).tier, 0);

    let current = dive;
    let response = null;

    // Prompt 1: let the client forfeit it.
    let offset = serverOffset(current);
    await waitForServerTime(current.startsAt, offset);
    response = await post('/api/answer', { token: current.token, timeout: true });
    assert.equal(response.data.result, 'timeout');
    assert.equal(response.data.accepted, false);
    assert.equal(response.data.done, false);
    current = {
      ...current,
      token: response.data.token,
      startsAt: response.data.startsAt,
      deadline: response.data.deadline,
      serverNow: response.data.serverNow,
    };

    for (let index = 1; index < 7; index++) {
      offset = serverOffset(current);
      await waitForServerTime(current.startsAt, offset);
      const answer = maxAnswerFor(current.prompts[index].id).name;
      response = await post('/api/answer', { token: current.token, answer });
      assert.equal(response.data.result, 'accepted');
      if (index < 6) {
        current = {
          ...current,
          token: response.data.token,
          startsAt: response.data.startsAt,
          deadline: response.data.deadline,
          serverNow: response.data.serverNow,
        };
      }
    }

    const results = response.data.results;
    assert.equal(response.data.done, true);
    assert.equal(results.summary.correct, 6);
    assert.equal(results.summary.points, expectedPoints);
    assert.equal(results.summary.depth, expectedPoints * 10);
    assert.equal(results.items[0].accepted, false);
    assert.equal(results.items[0].tier, 0);
    assert.equal(results.items[0].emoji, '⬛');
    assert.equal(results.items[0].depth, 0);
    assert.ok(results.items[0].topAnswer);
    assert.equal(results.items.slice(1).every((item) => item.accepted), true);
  });

  it('rejects tampered tokens', async () => {
    const dive = await start('daily');
    const token = dive.token;
    const dot = token.lastIndexOf('.');
    const body = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const tampered = `${body.slice(0, -1)}${body.slice(-1) === 'A' ? 'B' : 'A'}.${sig}`;

    const response = await post('/api/answer', { token: tampered, answer: 'anything' });
    assert.equal(response.status, 400);
    assert.equal(response.data.error, 'invalid_token');
  });
});
