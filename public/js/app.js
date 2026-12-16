'use strict';

/**
 * Robllion — front end.
 * Plain JS, no build step, no dependencies. Talks to the same origin's JSON API.
 */
(() => {
  const API = {
    meta: '/api/meta',
    start: '/api/dive/start',
    answer: '/api/answer',
  };
  const STORE = {
    daily: 'robllion:daily:v1',
    session: 'robllion:session:v1',
    streak: 'robllion:streak:v1',
  };
  const LEGACY_STORE = {
    daily: 'noobdepths:daily:v1',
    session: 'noobdepths:session:v1',
    streak: 'noobdepths:streak:v1',
  };
  const TOTAL_PROMPTS = 7;
  const REVEAL_MS = 1400;
  const FALLBACK_LAYERS = [
    { number: 1, name: 'Spawn', min: 0 },
    { number: 2, name: 'Classic', min: 1000 },
    { number: 3, name: 'Obby', min: 2000 },
    { number: 4, name: 'Tycoon', min: 3000 },
    { number: 5, name: 'Simulator', min: 4000 },
    { number: 6, name: 'The Backrooms', min: 5000 },
    { number: 7, name: 'The Void', min: 6000 },
  ];
  const TIER_KEYS = new Set(['npc', 'glitch', 'rookie', 'pro', 'sweat', 'hacker']);

  const state = {
    meta: null,
    view: 'landing',
    dive: null,
    raf: 0,
    revealTimer: 0,
    layerToastTimer: 0,
  };

  const el = {
    viewPlay: document.getElementById('view-play'),
    playStage: document.getElementById('playStage'),
    layerToast: document.getElementById('layerToast'),
    modeChip: document.getElementById('playModeChip'),
  };

  const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
  const formatInt = (value) => Number(value || 0).toLocaleString('en-US');
  const tierClass = (key) => `tier-${TIER_KEYS.has(key) ? key : 'miss'}`;

  // ---------- storage ----------
  function readStore(key) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode / full storage — the game still works for this session */
    }
  }
  function removeStore(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
  function migrateLegacyStore() {
    for (const [name, legacyKey] of Object.entries(LEGACY_STORE)) {
      try {
        const legacy = window.localStorage.getItem(legacyKey);
        if (!legacy) continue;
        if (!window.localStorage.getItem(STORE[name])) window.localStorage.setItem(STORE[name], legacy);
        window.localStorage.removeItem(legacyKey);
      } catch {
        /* ignore */
      }
    }
  }

  // ---------- server + dates ----------
  async function fetchJson(url, options = {}) {
    const headers = { Accept: 'application/json' };
    if (options.body) headers['Content-Type'] = 'application/json';
    const res = await fetch(url, {
      cache: 'no-store',
      ...options,
      headers: { ...headers, ...(options.headers || {}) },
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = new Error((data && data.message) || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = data && data.error;
      throw err;
    }
    return data;
  }

  function formatDateLabel(isoDate) {
    if (!isoDate) return 'today';
    const date = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return isoDate;
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  function previousDate(isoDate) {
    const date = new Date(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return null;
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
  }
  function errorMessage(err, fallback) {
    if (!err) return fallback;
    if (err.name === 'TypeError') return "We couldn't reach the server. Check your connection and try again.";
    return err.message || fallback;
  }

  // ---------- metadata ----------
  async function refreshMeta() {
    try {
      const meta = await fetchJson(API.meta);
      if (!meta || !meta.today) throw new Error('Malformed metadata');
      state.meta = meta;
      renderTierLadders();
      refreshMetaBindings();
      return meta;
    } catch {
      return null;
    }
  }

  function renderTierLadders() {
    const tiers = state.meta && state.meta.tiers;
    if (!Array.isArray(tiers)) return;
    const html = tiers
      .map(
        (tier) => `
        <article class="tier-card ${tierClass(tier.key)}">
          <span class="swatch" aria-hidden="true"></span>
          <span class="tier-name">${esc(tier.label)}</span>
          <span class="tier-pts">+${esc(tier.points)} pts</span>
          <span class="tier-depth">+${formatInt(tier.depth)} studs</span>
        </article>`
      )
      .join('');
    for (const selector of ['#tierLadder', '#tierLadderGuide']) {
      const target = document.querySelector(selector);
      if (target) target.innerHTML = html;
    }
  }

  function activeSession() {
    const session = readStore(STORE.session);
    if (!session || !session.token || !session.date) return null;
    if (!Array.isArray(session.prompts) || session.prompts.length !== TOTAL_PROMPTS) return null;
    const today = state.meta && state.meta.today && state.meta.today.date;
    if (today && session.date !== today) {
      removeStore(STORE.session);
      return null;
    }
    return session;
  }

  function savedDailyForToday() {
    const saved = readStore(STORE.daily);
    if (!saved || !saved.date || !saved.result) return null;
    const today = state.meta && state.meta.today && state.meta.today.date;
    if (today && saved.date !== today) return null;
    return saved;
  }

  function refreshMetaBindings() {
    const today = state.meta && state.meta.today;
    const saved = savedDailyForToday();
    const session = activeSession();

    for (const node of document.querySelectorAll('[data-bind="diveNumber"]')) {
      node.textContent = today ? String(today.diveNumber) : '—';
    }
    for (const node of document.querySelectorAll('[data-bind="dateLabel"]')) {
      node.textContent = today ? formatDateLabel(today.date) : 'today';
    }

    const passDive = document.getElementById('passDive');
    if (passDive) passDive.textContent = today ? `#${today.diveNumber}` : '#—';
    const passDate = document.getElementById('passDate');
    if (passDate) passDate.textContent = today ? `${formatDateLabel(today.date)} · UTC` : '—';

    let cta = "Play today's dive";
    if (saved) cta = "See today's result";
    else if (session) cta = "Resume today's dive";
    for (const node of document.querySelectorAll('[data-bind="heroCtaLabel"]')) {
      node.textContent = cta;
    }

    const streak = readStore(STORE.streak);
    const chip = document.getElementById('streakChip');
    const count = document.getElementById('streakCount');
    if (chip && count && streak && today) {
      const yesterday = previousDate(today.date);
      const alive = streak.count >= 1 && (streak.date === today.date || streak.date === yesterday);
      chip.hidden = !alive;
      if (alive) count.textContent = String(streak.count);
    } else if (chip) {
      chip.hidden = true;
    }
  }

  function updateStreak(diveDate) {
    if (!diveDate) return;
    const previous = readStore(STORE.streak);
    let count = 1;
    if (previous && previous.date) {
      if (previous.date === diveDate) count = Math.max(1, Number(previous.count) || 1);
      else if (previous.date === previousDate(diveDate)) count = Math.max(1, Number(previous.count) || 0) + 1;
    }
    writeStore(STORE.streak, { date: diveDate, count });
  }

  // ---------- routing ----------
  function pathname() {
    return window.location.pathname.replace(/\/+$/, '') || '/';
  }

  function setView(view) {
    state.view = view;
    document.body.dataset.view = view;
    for (const panel of document.querySelectorAll('[data-view-panel]')) {
      panel.hidden = panel.dataset.viewPanel !== view;
    }
    if (view === 'landing') document.title = 'Robllion — the daily Roblox rarity game';
    if (view === 'guide') document.title = 'How to play — Robllion';
  }

  function navigate(path) {
    const url = new URL(path, window.location.origin);
    const next = `${url.pathname}${url.search}${url.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) window.history.pushState({}, '', next);
    showRoute({ scroll: !url.hash });
  }

  function showRoute({ scroll = true } = {}) {
    const path = pathname();
    const view = path === '/how-to-play' || path === '/play' || path === '/endless' ? (path === '/how-to-play' ? 'guide' : 'play') : 'landing';

    if (state.view === 'play' && view !== 'play') leavePlay();
    setView(view);

    if (view === 'guide') {
      if (scroll) window.scrollTo(0, 0);
      if (window.location.hash) {
        const target = document.getElementById(window.location.hash.slice(1));
        if (target) window.setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
      }
      return;
    }

    if (view === 'play') {
      if (scroll) window.scrollTo(0, 0);
      if (path === '/endless') startGame('endless');
      else openDailyPlay();
      return;
    }

    if (scroll) window.scrollTo(0, 0);
    refreshMetaBindings();
  }

  function leavePlay() {
    stopTicker();
    window.clearTimeout(state.revealTimer);
    state.revealTimer = 0;
    state.dive = null;
    clearLayerToast();
  }

  function openDailyPlay() {
    setPlayLayer(0, { toast: false });
    const session = activeSession();
    if (session) {
      resumeSession(session);
      return;
    }
    const saved = savedDailyForToday();
    if (saved) {
      showResults(saved.result, { unranked: false, saved: true });
      return;
    }
    renderEntryCard();
  }

  // ---------- shared play helpers ----------
  function layersList() {
    return state.meta && Array.isArray(state.meta.layers) && state.meta.layers.length ? state.meta.layers : FALLBACK_LAYERS;
  }
  function layerIndexAtDepth(depth) {
    const layers = layersList();
    let index = 0;
    layers.forEach((layer, i) => {
      if (depth >= layer.min) index = i;
    });
    return index;
  }
  function totalDepth(history) {
    return (Array.isArray(history) ? history : []).reduce((sum, item) => sum + (Number(item && item.depth) || 0), 0);
  }
  function setModeChip(text) {
    if (el.modeChip) el.modeChip.textContent = text;
  }
  function setPlayStage(html) {
    if (el.playStage) el.playStage.innerHTML = html;
  }
  function setPlayLayer(index, { toast = false } = {}) {
    if (!el.viewPlay) return;
    const safe = Math.max(0, Math.min(6, Number(index) || 0));
    const previous = Number(el.viewPlay.dataset.layer ?? -1);
    el.viewPlay.dataset.layer = String(safe);
    if (toast && previous !== safe) {
      const layer = layersList().find((item) => item.number === safe + 1);
      if (layer) showLayerToast(`Layer ${layer.number} · ${layer.name}`);
    }
  }
  function showLayerToast(text) {
    if (!el.layerToast) return;
    el.layerToast.textContent = text;
    el.layerToast.classList.add('is-visible');
    window.clearTimeout(state.layerToastTimer);
    state.layerToastTimer = window.setTimeout(() => el.layerToast.classList.remove('is-visible'), 2400);
  }
  function clearLayerToast() {
    if (el.layerToast) el.layerToast.classList.remove('is-visible');
    window.clearTimeout(state.layerToastTimer);
  }
  function isCurrentDive(dive) {
    return Boolean(dive) && state.dive === dive && state.view === 'play' && dive.phase !== 'error';
  }
  function stopTicker() {
    if (state.raf) {
      window.cancelAnimationFrame(state.raf);
      state.raf = 0;
    }
  }

  // ---------- entry card ----------
  function errorCardHTML(message, { retry = false, title = "Can't start the dive" } = {}) {
    return `
      <section class="entry-card card-light" aria-labelledby="errorTitle">
        <div class="entry-head"><span class="pass-badge">OFFLINE</span></div>
        <h1 class="entry-title" id="errorTitle">${esc(title)}</h1>
        <p class="entry-lead">${esc(message)}</p>
        <div class="error-actions">
          ${retry ? '<button class="btn btn-primary" type="button" data-action="reload-page">Refresh</button>' : ''}
          <a class="btn btn-light" href="/" data-link>Back home</a>
        </div>
      </section>`;
  }

  function renderEntryCard({ notice = '' } = {}) {
    stopTicker();
    window.clearTimeout(state.revealTimer);
    state.dive = null;
    setPlayLayer(0, { toast: false });
    setModeChip('Daily Dive');
    document.title = 'Daily Dive — Robllion';

    const today = state.meta && state.meta.today;
    if (!today) {
      setPlayStage(errorCardHTML("We couldn't load today's dive. Check your connection and refresh.", { retry: true }));
      return;
    }

    const categories = Array.isArray(state.meta.todayCategories) ? state.meta.todayCategories : [];
    setPlayStage(`
      <section class="entry-card card-light" aria-labelledby="entryTitle">
        <div class="entry-head">
          <span class="pass-badge">DAILY</span>
          <span class="entry-date">${esc(formatDateLabel(today.date))} · resets midnight UTC</span>
        </div>
        <h1 class="entry-title" id="entryTitle">Today's Dive <span>#${esc(today.diveNumber)}</span></h1>
        <p class="entry-lead">Seven Roblox prompts, 25 seconds each. Everyone gets the same set. The rarer your answer, the deeper you dig.</p>
        ${notice ? `<p class="entry-notice" role="alert">${esc(notice)}</p>` : ''}
        ${
          categories.length
            ? `<p class="entry-cats-label">Inside today's dive</p>
               <div class="entry-cats">${categories.map((category) => `<span class="cat-chip">${esc(category)}</span>`).join('')}</div>`
            : ''
        }
        <ul class="entry-rules">
          <li>Type a real answer that fits the prompt — spelling is forgiving.</li>
          <li>Obvious answers earn 10 points. Deep cuts earn up to 100.</li>
          <li>Every point is 10 studs. A perfect dive reaches 7,000 studs.</li>
        </ul>
        <button class="btn btn-primary btn-lg btn-block" id="startDiveBtn" type="button">Start today's dive <span class="btn-arrow" aria-hidden="true">→</span></button>
        <p class="entry-fine">One ranked attempt per day, saved on this device only.<br>Want to warm up? <button class="text-link" type="button" data-action="play-endless">Play Endless</button></p>
      </section>
    `);

    const startButton = document.getElementById('startDiveBtn');
    if (startButton) {
      startButton.addEventListener('click', async () => {
        startButton.disabled = true;
        startButton.textContent = 'Dropping you in…';
        try {
          await startGame('daily');
        } catch (err) {
          renderEntryCard({ notice: errorMessage(err, "We couldn't start your dive. Try again in a moment.") });
        }
      });
    }
  }

  // ---------- start / resume ----------
  async function startGame(mode, { unranked = false } = {}) {
    const isDaily = mode === 'daily';
    if (!isDaily) {
      setModeChip('Endless Practice');
      setPlayStage(`
        <section class="entry-card card-light" aria-live="polite">
          <div class="entry-head"><span class="pass-badge">PRACTICE</span></div>
          <h1 class="entry-title">Endless <span>Practice</span></h1>
          <p class="entry-lead loading-line">Dropping you in<span class="load-dots" aria-hidden="true"><i></i><i></i><i></i></span></p>
        </section>`);
    }

    await refreshMeta();

    let data;
    try {
      data = await fetchJson(API.start, { method: 'POST', body: JSON.stringify({ mode }) });
    } catch (err) {
      if (isDaily) throw err;
      setPlayStage(errorCardHTML(errorMessage(err, "We couldn't start an endless run. Try again in a moment."), { retry: true }));
      return;
    }

    const prompts = Array.isArray(data.prompts) ? data.prompts : [];
    if (!data.token || prompts.length !== TOTAL_PROMPTS) {
      const message = 'The dive server sent an incomplete set. Try again.';
      if (isDaily) throw new Error(message);
      setPlayStage(errorCardHTML(message, { retry: true }));
      return;
    }

    const dive = {
      mode: data.mode === 'endless' ? 'endless' : 'daily',
      unranked: Boolean(unranked),
      token: data.token,
      diveNumber: data.diveNumber,
      date: data.date || (state.meta && state.meta.today && state.meta.today.date) || '',
      total: data.total || TOTAL_PROMPTS,
      prompts,
      index: 0,
      startsAt: Number(data.startsAt),
      deadline: Number(data.deadline),
      serverOffset: Number(data.serverNow || Date.now()) - Date.now(),
      history: [],
      phase: 'preview',
      busy: false,
      retryAfter: 0,
      finalResults: null,
    };

    state.dive = dive;
    setModeChip(isDaily ? (dive.unranked ? 'Daily · Practice' : 'Daily Dive') : 'Endless Practice');
    document.title = isDaily ? (dive.unranked ? 'Daily practice — Robllion' : 'Daily Dive — Robllion') : 'Endless Practice — Robllion';
    if (isDaily) persistSession(dive);
    beginCurrentPrompt(dive);
  }

  function persistSession(dive) {
    if (!dive || dive.mode !== 'daily') return;
    writeStore(STORE.session, {
      mode: 'daily',
      unranked: Boolean(dive.unranked),
      token: dive.token,
      diveNumber: dive.diveNumber,
      date: dive.date,
      total: dive.total,
      prompts: dive.prompts,
      index: dive.index,
      startsAt: dive.startsAt,
      deadline: dive.deadline,
      serverOffset: dive.serverOffset,
      history: dive.history,
    });
  }

  function resumeSession(session) {
    const dive = {
      mode: 'daily',
      unranked: Boolean(session.unranked),
      token: session.token,
      diveNumber: session.diveNumber,
      date: session.date,
      total: session.total || TOTAL_PROMPTS,
      prompts: session.prompts,
      index: Number.isInteger(session.index) ? session.index : 0,
      startsAt: Number(session.startsAt) || Date.now(),
      deadline: Number(session.deadline) || Date.now() + 25000,
      serverOffset: Number(session.serverOffset) || 0,
      history: Array.isArray(session.history) ? session.history : [],
      phase: 'preview',
      busy: false,
      retryAfter: 0,
      finalResults: null,
    };
    if (!dive.token || dive.index < 0 || dive.index >= TOTAL_PROMPTS) {
      removeStore(STORE.session);
      renderEntryCard({ notice: 'Your saved dive could not be resumed. Start a fresh one.' });
      return;
    }
    state.dive = dive;
    setModeChip(dive.unranked ? 'Daily · Practice' : 'Daily Dive');
    document.title = dive.unranked ? 'Daily practice — Robllion' : 'Daily Dive — Robllion';
    beginCurrentPrompt(dive);
  }

  // ---------- game DOM ----------
  function progressDotsHTML(dive) {
    return Array.from({ length: dive.total }, (_, index) => {
      let cls = 'pdot';
      let label = `Prompt ${index + 1}: not played`;
      if (index < dive.history.length) {
        const item = dive.history[index] || {};
        cls += ` is-done ${tierClass(item.tierKey)}`;
        label = `Prompt ${index + 1}: ${item.tierLabel || 'Missed'}`;
      } else if (index === dive.index) {
        cls += ' is-current';
        label = `Prompt ${index + 1}: current`;
      }
      return `<span class="${cls}" role="listitem" aria-label="${esc(label)}"></span>`;
    }).join('');
  }

  function gameShellHTML(dive, prompt) {
    const depth = totalDepth(dive.history);
    return `
      <div class="game-shell">
        <div class="hud">
          <div class="hud-row">
            <div class="progress-dots" role="list" aria-label="Prompt progress">${progressDotsHTML(dive)}</div>
            <div class="depth-pill" id="hudDepthPill"><span class="depth-pill-label">Depth</span><strong id="hudDepth">${formatInt(depth)}</strong><span>studs</span></div>
          </div>
          <div class="timer-row" id="timerRow">
            <div class="timer-track" id="timerTrack" role="progressbar" aria-label="Time remaining" aria-valuemin="0" aria-valuemax="25" aria-valuenow="25">
              <div class="timer-fill" id="timerFill"></div>
            </div>
            <span class="timer-text" id="timerText">…</span>
          </div>
        </div>
        <article class="prompt-card is-preview" id="promptCard">
          <div class="prompt-head">
            <span class="category-chip">${esc(prompt.category)}</span>
            <span class="prompt-index">Prompt ${dive.index + 1} of ${dive.total}</span>
          </div>
          <h1 class="prompt-text" id="promptText">${esc(prompt.text)}</h1>
          <form class="answer-row" id="answerForm" novalidate autocomplete="off">
            <div class="answer-field">
              <label class="sr-only" for="answerInput">Your answer</label>
              <input class="answer-input" id="answerInput" name="answer" type="text" maxlength="64" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Get ready…" disabled aria-describedby="answerHint answerError">
            </div>
            <button class="btn btn-primary answer-submit" id="lockInBtn" type="submit" disabled>Lock in</button>
          </form>
          <div class="answer-foot">
            <p class="answer-hint" id="answerHint">Preview — typing unlocks in a moment.</p>
            <p class="answer-error" id="answerError" role="alert" hidden></p>
          </div>
          <div class="reveal-stamp" id="revealStamp" role="status" aria-live="polite" hidden></div>
        </article>
        <p class="play-tip">Typos are fine. Unrecognized answers can be retried while the clock runs.</p>
      </div>`;
  }

  function beginCurrentPrompt(dive) {
    stopTicker();
    state.dive = dive;
    const prompt = dive.prompts[dive.index];
    if (!prompt) {
      handleInvalidDive(dive, 'Your dive data is incomplete. Start a fresh one.');
      return;
    }
    dive.phase = 'preview';
    dive.busy = false;
    dive.retryAfter = 0;
    setPlayLayer(layerIndexAtDepth(totalDepth(dive.history)), { toast: false });
    setModeChip(dive.mode === 'daily' ? (dive.unranked ? 'Daily · Practice' : 'Daily Dive') : 'Endless Practice');
    setPlayStage(gameShellHTML(dive, prompt));
    bindGameEvents(dive);
    startTicker(dive);
  }

  function bindGameEvents(dive) {
    const form = document.getElementById('answerForm');
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        submitTyped(dive);
      });
    }
    const input = document.getElementById('answerInput');
    if (input) {
      input.addEventListener('input', hideInputError);
    }
  }

  function paintHud(dive) {
    const dots = document.querySelector('#playStage .progress-dots');
    if (dots) dots.innerHTML = progressDotsHTML(dive);
    const depthNode = document.getElementById('hudDepth');
    const pill = document.getElementById('hudDepthPill');
    if (depthNode) {
      depthNode.textContent = formatInt(totalDepth(dive.history));
      if (pill) {
        pill.classList.remove('is-bump');
        void pill.offsetWidth;
        pill.classList.add('is-bump');
      }
    }
  }

  function startTicker(dive) {
    stopTicker();
    const loop = () => {
      if (!isCurrentDive(dive)) return;
      updateClock(dive);
      if (isCurrentDive(dive)) state.raf = window.requestAnimationFrame(loop);
    };
    state.raf = window.requestAnimationFrame(loop);
  }

  function updateClock(dive) {
    const now = Date.now() + (Number(dive.serverOffset) || 0);
    const row = document.getElementById('timerRow');
    const fill = document.getElementById('timerFill');
    const text = document.getElementById('timerText');
    const track = document.getElementById('timerTrack');
    if (!row || !fill || !text || !track) return;

    if (dive.phase === 'preview') {
      const previewMs = Math.max(500, Number(state.meta && state.meta.previewSeconds) * 1000 || 3000);
      const remaining = dive.startsAt - now;
      const pct = Math.max(0, Math.min(1, remaining / previewMs));
      fill.style.width = `${pct * 100}%`;
      text.textContent = `${Math.max(1, Math.ceil(remaining / 1000))}s`;
      row.classList.remove('is-warn', 'is-danger');
      track.setAttribute('aria-valuenow', '25');
      track.setAttribute('aria-valuetext', 'Get ready');
      if (remaining <= 0) enterAnswerPhase(dive);
      return;
    }

    if (dive.phase === 'answer') {
      const answerMs = Math.max(1000, Number(state.meta && state.meta.answerSeconds) * 1000 || 25000);
      const remaining = dive.deadline - now;
      const seconds = Math.max(0, Math.ceil(remaining / 1000));
      const pct = Math.max(0, Math.min(1, remaining / answerMs));
      fill.style.width = `${pct * 100}%`;
      text.textContent = `${seconds}s`;
      row.classList.toggle('is-warn', remaining <= 10000 && remaining > 5000);
      row.classList.toggle('is-danger', remaining <= 5000);
      track.setAttribute('aria-valuenow', String(seconds));
      track.setAttribute('aria-valuetext', seconds > 0 ? `${seconds} seconds left` : 'Time is up');
      if (remaining <= 0 && !dive.busy && now >= (dive.retryAfter || 0)) {
        fill.style.width = '0%';
        sendAnswer(dive, { timeout: true });
      }
    }
  }

  function enterAnswerPhase(dive) {
    if (!isCurrentDive(dive) || dive.phase !== 'preview') return;
    dive.phase = 'answer';
    dive.busy = false;
    const card = document.getElementById('promptCard');
    const input = document.getElementById('answerInput');
    const button = document.getElementById('lockInBtn');
    const hint = document.getElementById('answerHint');
    if (card) card.classList.remove('is-preview');
    if (input) {
      input.disabled = false;
      input.placeholder = 'Type your answer…';
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
      try {
        input.focus({ preventScroll: true });
      } catch {
        input.focus();
      }
    }
    if (button) {
      button.disabled = false;
      button.textContent = 'Lock in';
    }
    if (hint) hint.innerHTML = 'Type your answer and press <kbd>Enter</kbd> — or tap Lock in.';
    hideInputError();
    if (navigator.vibrate) {
      try {
        navigator.vibrate(8);
      } catch {
        /* ignore */
      }
    }
  }

  // ---------- answers ----------
  function submitTyped(dive) {
    if (!isCurrentDive(dive) || dive.phase !== 'answer' || dive.busy) return;
    const input = document.getElementById('answerInput');
    if (!input) return;
    const answer = input.value.trim();
    if (!answer) {
      showInputError('Type an answer first — then lock it in.');
      input.focus();
      return;
    }
    sendAnswer(dive, { answer });
  }

  async function sendAnswer(dive, payload) {
    if (!isCurrentDive(dive) || dive.busy) return;
    dive.busy = true;
    const input = document.getElementById('answerInput');
    const button = document.getElementById('lockInBtn');
    if (input) input.disabled = true;
    if (button) {
      button.disabled = true;
      button.textContent = 'Checking…';
    }

    let data;
    try {
      data = await fetchJson(API.answer, {
        method: 'POST',
        body: JSON.stringify({ token: dive.token, ...payload }),
      });
    } catch (err) {
      if (!isCurrentDive(dive)) return;
      dive.busy = false;
      if (err.code === 'invalid_token') {
        handleInvalidDive(dive, 'That dive expired. Start a fresh one.', { title: 'This dive expired' });
        return;
      }
      if (payload.timeout) dive.retryAfter = Date.now() + 1500;
      reenableAnswerControls(dive);
      showInputError('Connection hiccup — your answer was not sent. Try again.');
      return;
    }

    if (!isCurrentDive(dive)) return;
    if (typeof data.serverNow === 'number') dive.serverOffset = data.serverNow - Date.now();
    dive.busy = false;
    handleAnswerResponse(dive, data);
  }

  function handleAnswerResponse(dive, data) {
    if (!data || typeof data.result !== 'string') {
      reenableAnswerControls(dive);
      showInputError('Something unexpected happened. Try again.');
      return;
    }

    if (data.result === 'unknown' || data.result === 'empty' || data.result === 'too_early') {
      if (data.result === 'too_early') {
        if (Number.isFinite(data.startsAt)) dive.startsAt = data.startsAt;
        if (Number.isFinite(data.deadline)) dive.deadline = data.deadline;
        dive.phase = 'preview';
        const card = document.getElementById('promptCard');
        if (card) card.classList.add('is-preview');
        disableAnswerControls();
        showInputError('Hold on — the prompt unlocks in a moment.');
        return;
      }
      reenableAnswerControls(dive);
      if (data.result === 'empty') showInputError('Type an answer first — then lock it in.');
      else showInputError(data.message || "We don't know that one. Check the spelling or try a different answer.");
      return;
    }

    if (data.result !== 'accepted' && data.result !== 'timeout') {
      reenableAnswerControls(dive);
      showInputError('Something unexpected happened. Try again.');
      return;
    }

    const record = {
      accepted: Boolean(data.accepted),
      yourAnswer: data.answer || null,
      tier: Number(data.tier) || 0,
      tierKey: data.tierKey || 'miss',
      tierLabel: data.tierLabel || 'Missed',
      emoji: data.emoji || '⬛',
      points: Number(data.points) || 0,
      depth: Number(data.depth) || 0,
    };
    dive.history = dive.history.slice(0, dive.index).concat(record);

    if (data.done && data.results) {
      dive.finalResults = data.results;
      dive.phase = 'reveal';
      dive.index = Math.min(dive.index + 1, dive.total);
      paintHud(dive);
      setPlayLayer(layerIndexAtDepth(totalDepth(dive.history)), { toast: false });
      showRevealStamp(record, data);
      completeDive(dive);
      return;
    }

    if (
      !data.token ||
      !Number.isInteger(data.index) ||
      !data.prompt ||
      !Number.isFinite(data.startsAt) ||
      !Number.isFinite(data.deadline)
    ) {
      handleInvalidDive(dive, 'The dive lost its place. Start a fresh one.', { title: 'This dive expired' });
      return;
    }

    dive.token = data.token;
    dive.index = data.index;
    dive.startsAt = data.startsAt;
    dive.deadline = data.deadline;
    dive.phase = 'reveal';
    persistSession(dive);
    paintHud(dive);
    setPlayLayer(layerIndexAtDepth(totalDepth(dive.history)), { toast: true });
    showRevealStamp(record, data);

    window.clearTimeout(state.revealTimer);
    state.revealTimer = window.setTimeout(() => {
      if (!isCurrentDive(dive) || dive.phase !== 'reveal') return;
      beginCurrentPrompt(dive);
    }, REVEAL_MS);
  }

  function reenableAnswerControls(dive) {
    if (!isCurrentDive(dive)) return;
    const input = document.getElementById('answerInput');
    const button = document.getElementById('lockInBtn');
    if (dive.phase === 'preview') {
      disableAnswerControls();
      return;
    }
    if (input) {
      input.disabled = false;
      input.focus();
    }
    if (button) {
      button.disabled = false;
      button.textContent = 'Lock in';
    }
  }

  function disableAnswerControls() {
    const input = document.getElementById('answerInput');
    const button = document.getElementById('lockInBtn');
    if (input) input.disabled = true;
    if (button) {
      button.disabled = true;
      button.textContent = 'Lock in';
    }
  }

  function showInputError(message) {
    const error = document.getElementById('answerError');
    const input = document.getElementById('answerInput');
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
    if (input) {
      input.classList.remove('is-invalid');
      void input.offsetWidth;
      input.classList.add('is-invalid');
      input.setAttribute('aria-invalid', 'true');
    }
  }

  function hideInputError() {
    const error = document.getElementById('answerError');
    const input = document.getElementById('answerInput');
    if (error) {
      error.textContent = '';
      error.hidden = true;
    }
    if (input) {
      input.classList.remove('is-invalid');
      input.removeAttribute('aria-invalid');
    }
  }

  function showRevealStamp(record, data) {
    const stamp = document.getElementById('revealStamp');
    if (!stamp) return;
    const row = document.getElementById('timerRow');
    const fill = document.getElementById('timerFill');
    const text = document.getElementById('timerText');
    if (row) row.classList.remove('is-warn', 'is-danger');
    if (fill) fill.style.width = '0%';
    if (text) text.textContent = '—';
    const accepted = Boolean(record.accepted);
    const kicker = accepted ? 'Answer recognized' : data.result === 'timeout' ? "Time's up" : 'Missed';
    const detail = accepted
      ? `+${formatInt(record.depth)} studs${record.yourAnswer ? ` · ${esc(record.yourAnswer)}` : ''}`
      : '+0 studs · no answer locked in';
    stamp.className = `reveal-stamp ${tierClass(record.tierKey)}${accepted ? '' : ' is-miss'}`;
    stamp.innerHTML = `
      <span class="stamp-badge" aria-hidden="true">${esc(record.emoji)}</span>
      <span class="stamp-kicker">${esc(kicker)}</span>
      <strong class="stamp-title">${esc(record.tierLabel)}</strong>
      <span class="stamp-detail">${detail}</span>`;
    stamp.hidden = false;
  }

  function completeDive(dive) {
    const results = dive.finalResults;
    if (dive.mode === 'daily') {
      removeStore(STORE.session);
      if (!dive.unranked) {
        writeStore(STORE.daily, {
          date: dive.date,
          diveNumber: dive.diveNumber,
          completedAt: new Date().toISOString(),
          result: results,
        });
        updateStreak(dive.date);
      }
    }
    refreshMetaBindings();
    window.clearTimeout(state.revealTimer);
    state.revealTimer = window.setTimeout(() => {
      if (!isCurrentDive(dive) || dive.phase !== 'reveal') return;
      showResults(results, { unranked: dive.unranked });
    }, REVEAL_MS);
  }

  function handleInvalidDive(dive, message, { title = "Can't start the dive" } = {}) {
    if (state.dive !== dive) return;
    stopTicker();
    window.clearTimeout(state.revealTimer);
    state.dive = null;
    if (dive.mode === 'daily') removeStore(STORE.session);
    refreshMetaBindings();
    setPlayStage(errorCardHTML(message, { retry: true, title }));
  }

  // ---------- results ----------
  function bestItem(items) {
    let best = null;
    for (const item of items) {
      if (item.accepted && (!best || Number(item.tier) > Number(best.tier))) best = item;
    }
    return best;
  }

  function animateOdometer(node, target) {
    if (!node) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !target) {
      node.textContent = formatInt(target);
      return;
    }
    const duration = 950;
    const started = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      node.textContent = formatInt(Math.round(target * eased));
      if (t < 1) window.requestAnimationFrame(step);
      else node.textContent = formatInt(target);
    };
    window.requestAnimationFrame(step);
  }

  async function copyText(text, button) {
    const original = button.textContent;
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        area.style.left = '-9999px';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand('copy');
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    button.textContent = ok ? 'Copied!' : 'Select the text above';
    window.setTimeout(() => {
      if (button.isConnected) button.textContent = original;
    }, 1800);
  }

  function showResults(results, { unranked = false, saved = false } = {}) {
    stopTicker();
    window.clearTimeout(state.revealTimer);
    state.dive = null;

    const items = Array.isArray(results.items) ? results.items : [];
    const summary = results.summary || {};
    const depth = Number(summary.depth) || 0;
    const points = Number(summary.points) || 0;
    const layer = summary.layer || layersList()[0];
    const layerIndex = Math.max(0, Math.min(6, (Number(layer.number) || 1) - 1));
    const isDaily = results.mode === 'daily';
    const best = bestItem(items);
    const bestIndex = best ? items.indexOf(best) : -1;

    setPlayLayer(layerIndex, { toast: false });
    setModeChip(isDaily ? `Daily Dive #${results.diveNumber}` : 'Endless Practice');
    document.title = 'Your dive — Robllion';

    const eyebrow = isDaily
      ? `Daily Dive #${results.diveNumber}${unranked ? ' · Unranked replay' : ''}`
      : 'Endless Practice';
    const grid = items.map((item) => item.emoji || '⬛').join('');
    const shareText = `${isDaily ? `Robllion #${results.diveNumber}` : 'Robllion Endless'} — ${formatInt(depth)} studs — ${grid}`;
    const layerNext = layer.next
      ? `${formatInt(Math.max(0, layer.next.min - depth))} studs to Layer ${layer.next.number} · ${layer.next.name}`
      : 'Top layer reached — The Void';

    const tiles = items
      .map((item, index) => {
        const accepted = Boolean(item.accepted);
        return `
          <div class="rtile ${tierClass(item.tierKey)}${accepted ? '' : ' is-miss'}${index === bestIndex ? ' is-best' : ''}"
               aria-label="Prompt ${index + 1}: ${esc(accepted ? item.tierLabel : 'missed')}, ${formatInt(item.depth)} studs">
            ${index === bestIndex ? '<span class="rtile-crown" aria-hidden="true">★</span>' : ''}
            <span class="rtile-emoji" aria-hidden="true">${esc(item.emoji || '⬛')}</span>
            <span class="rtile-label">${esc(accepted ? item.tierLabel : 'Miss')}</span>
            <span class="rtile-pts">${accepted ? `+${formatInt(item.depth)}` : '0'}</span>
          </div>`;
      })
      .join('');

    const bestHTML = best
      ? `
        <div class="result-best">
          <span class="best-icon" aria-hidden="true">💎</span>
          <div class="best-copy">
            <span class="best-kicker">Best answer</span>
            <span class="best-value">${esc(best.yourAnswer)}</span>
            <span class="best-note">${esc(best.text)}</span>
          </div>
          <span class="best-pill ${tierClass(best.tierKey)}"><span class="swatch" aria-hidden="true"></span>${esc(best.tierLabel)} · +${formatInt(best.depth)} studs</span>
        </div>`
      : `
        <div class="result-best is-empty">
          <span class="best-icon" aria-hidden="true">⛏️</span>
          <div class="best-copy">
            <span class="best-kicker">No recognized answers</span>
            <span class="best-value">The obvious ones were waiting.</span>
            <span class="best-note">Check the breakdown below — tomorrow's dive is a fresh start.</span>
          </div>
        </div>`;

    const breakdown = items
      .map((item, index) => {
        const accepted = Boolean(item.accepted);
        return `
          <li class="breakdown-item ${tierClass(item.tierKey)}${accepted ? '' : ' is-miss'}">
            <span class="bi-num">${String(index + 1).padStart(2, '0')}</span>
            <div class="bi-main">
              <div class="bi-meta"><span class="bi-cat">${esc(item.category)}</span></div>
              <p class="bi-prompt">${esc(item.text)}</p>
              <div class="bi-answers">
                <div class="bi-answer-box is-yours${accepted ? ' has-points' : ''}">
                  <span class="bi-label">Your answer</span>
                  <span class="bi-value${accepted ? '' : ' is-muted'}">${accepted ? esc(item.yourAnswer) : 'No valid answer locked in'}</span>
                </div>
                <div class="bi-answer-box">
                  <span class="bi-label">Most obvious</span>
                  <span class="bi-value">${esc(item.topAnswer || '—')}</span>
                </div>
              </div>
            </div>
            <div class="bi-right">
              <span class="bi-tier"><span class="bi-emoji" aria-hidden="true">${esc(item.emoji || '⬛')}</span>${esc(accepted ? item.tierLabel : 'Missed')}</span>
              <span class="bi-pts">${accepted ? `+${formatInt(item.depth)} studs` : '+0 studs'}</span>
            </div>
          </li>`;
      })
      .join('');

    const actions = [];
    if (isDaily) {
      actions.push('<button class="btn btn-primary btn-lg" type="button" data-action="play-endless">Play Endless <span class="btn-arrow" aria-hidden="true">→</span></button>');
      actions.push('<a class="btn btn-ghost btn-lg" href="/" data-link>Back home</a>');
      if (unranked) actions.push('<button class="results-replay-btn" type="button" data-action="view-today-result">See your ranked result</button>');
      else actions.push('<button class="results-replay-btn" type="button" data-action="replay-daily">Replay for fun (unranked)</button>');
    } else {
      actions.push('<button class="btn btn-primary btn-lg" type="button" data-action="play-again-endless">Play again <span class="btn-arrow" aria-hidden="true">→</span></button>');
      actions.push('<a class="btn btn-ghost btn-lg" href="/play" data-link>Daily Dive</a>');
      actions.push('<a class="btn btn-ghost btn-lg" href="/" data-link>Back home</a>');
    }

    const note = isDaily
      ? unranked
        ? 'Unranked replay — your ranked result is unchanged.'
        : 'Saved on this device. A fresh dive drops at midnight UTC.'
      : 'Practice runs are not ranked. The daily dive is the one that counts.';

    const recognized = Number.isFinite(Number(summary.correct))
      ? Number(summary.correct)
      : items.filter((item) => item.accepted).length;

    setPlayStage(`
      <div class="results">
        <header class="results-hero">
          <p class="eyebrow eyebrow-pill">${esc(eyebrow)}</p>
          <h1 class="results-title">You dug <span class="results-depth" id="depthOdometer">0</span> <span class="results-unit">studs</span> deep.</h1>
          <div class="layer-badge">
            <span class="layer-dot" aria-hidden="true"></span>
            Layer ${esc(layer.number)} · ${esc(layer.name)}
            <span class="layer-next">${esc(layerNext)}</span>
          </div>
        </header>
        <section class="result-card card-light" aria-label="Dive result">
          <div class="result-stats-row">
            <span class="result-stats-label">Your seven answers</span>
            <span class="result-stats-label"><strong>${recognized}</strong> of ${items.length} recognized · <strong>${formatInt(points)}</strong> pts</span>
          </div>
          <div class="result-grid" aria-label="Answer tiers">${tiles}</div>
          ${bestHTML}
          <div class="result-share">
            <p class="share-text" id="shareText">${esc(shareText)}</p>
            <button class="btn btn-primary" id="copyShareBtn" type="button">Copy result</button>
          </div>
        </section>
        <div class="results-actions">${actions.join('')}</div>
        <p class="results-note">${esc(note)}</p>
        <section class="breakdown" aria-labelledby="breakdownTitle">
          <div class="breakdown-head">
            <h2 id="breakdownTitle">Prompt breakdown</h2>
            <p>What you said vs. the answer most people reach for.</p>
          </div>
          <ol class="breakdown-list">${breakdown}</ol>
        </section>
      </div>
    `);

    animateOdometer(document.getElementById('depthOdometer'), depth);
    const copyButton = document.getElementById('copyShareBtn');
    if (copyButton) copyButton.addEventListener('click', () => copyText(shareText, copyButton));
    refreshMetaBindings();
    if (saved) document.title = 'Your daily result — Robllion';
  }

  // ---------- events + init ----------
  function attachGlobalEvents() {
    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[data-link]');
      if (
        link &&
        !event.defaultPrevented &&
        event.button === 0 &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        !event.altKey
      ) {
        event.preventDefault();
        navigate(link.getAttribute('href'));
        return;
      }

      const exit = event.target.closest('[data-exit-play]');
      if (exit) {
        event.preventDefault();
        navigate('/');
        return;
      }

      const actionNode = event.target.closest('[data-action]');
      if (!actionNode) return;
      const action = actionNode.dataset.action;

      if (action === 'play-endless') {
        event.preventDefault();
        navigate('/endless');
      } else if (action === 'play-again-endless') {
        event.preventDefault();
        startGame('endless');
      } else if (action === 'replay-daily') {
        event.preventDefault();
        startGame('daily', { unranked: true });
      } else if (action === 'view-today-result') {
        event.preventDefault();
        const saved = savedDailyForToday();
        if (saved) showResults(saved.result, { unranked: false, saved: true });
        else navigate('/play');
      } else if (action === 'reload-page') {
        event.preventDefault();
        window.location.reload();
      }
    });

    window.addEventListener('popstate', () => showRoute({ scroll: true }));
  }

  async function init() {
    migrateLegacyStore();
    await refreshMeta();
    renderTierLadders();
    refreshMetaBindings();
    attachGlobalEvents();
    showRoute({ scroll: false });
    if (window.location.hash && state.view === 'guide') {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target) window.setTimeout(() => target.scrollIntoView({ block: 'start' }), 40);
    }
  }

  init();
})();
