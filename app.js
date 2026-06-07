// ─── API Module ───────────────────────────────────────────────────────────────

const API = (() => {
  const TIMEOUT_MS = 10_000;

  function getPin() {
    const session = Session.get();
    return session ? session.pin : '';
  }

  function apiError(type, message, retryable = false) {
    const err = new Error(message);
    err.type = type;
    err.retryable = retryable;
    return err;
  }

  async function request(path, options = {}) {
    const { method = 'GET', body } = options;
    const url = `${CONFIG.PROXY_URL}${path}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const init = {
      method,
      signal: controller.signal,
      headers: {
        'X-Host-Pin': getPin(),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    };

    let res;
    try {
      res = await fetch(url, init);
    } catch (e) {
      clearTimeout(timer);
      if (e.name === 'AbortError') {
        throw apiError('timeout', 'Request timed out — tap to retry', true);
      }
      throw apiError('network', 'Connection failed — check your signal and tap to retry', true);
    }
    clearTimeout(timer);

    const data = await res.json().catch(() => ({}));

    if (res.status === 403) {
      if (data.error === 'invalid_pin') {
        Session.clear();
        UI.showSetup({ message: 'PIN expired or invalid — please re-enter your session details.' });
        throw apiError('invalid_pin', 'Invalid PIN', false);
      }
      throw apiError('forbidden', 'Access denied', false);
    }
    if (res.status === 422) {
      throw apiError('validation', data.message || 'Validation error', false);
    }
    if (res.status === 429) {
      throw apiError('rate_limit', 'Too many requests — wait a moment and try again', true);
    }
    if (res.status >= 500) {
      throw apiError('server_error', 'Server error — tap to retry', true);
    }
    if (!res.ok) {
      throw apiError('unknown', 'Unexpected error — tap to retry', true);
    }

    return data;
  }

  async function searchPlayers(query) {
    const data = await request(`/players/search?q=${encodeURIComponent(query)}`);
    return data.records || [];
  }

  async function createPlayer({ fullName, email, phone, waiverAgreed }) {
    return request('/players/create', {
      method: 'POST',
      body: { fullName, email, phone, waiverAgreed },
    });
  }

  async function createAttendance({ playerRecordId, field, shift, wristbandIssued, checkedInBy, walkUp, checkInId }) {
    return request('/attendance/create', {
      method: 'POST',
      body: { playerRecordId, field, shift, wristbandIssued, checkedInBy, walkUp, checkInId },
    });
  }

  async function updatePlayerWaiver(recordId) {
    return request(`/players/${recordId}/waiver`, { method: 'PATCH' });
  }

  async function validatePin() {
    await request('/ping');
    return true;
  }

  return { searchPlayers, createPlayer, createAttendance, updatePlayerWaiver, validatePin };
})();

// ─── Check-in ID ──────────────────────────────────────────────────────────────

function generateCheckInId(field) {
  const abbrev = CONFIG.FIELD_ABBREVIATIONS[field] || 'UNK';

  // Build date/time string in America/New_York
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());

  const get = (type) => parts.find((p) => p.type === type).value;
  const date = `${get('year')}${get('month')}${get('day')}`;
  const time = `${get('hour')}${get('minute')}`;

  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const rand = Array.from({ length: 3 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');

  return `${abbrev}-${date}-${time}-${rand}`;
}

// ─── Session ──────────────────────────────────────────────────────────────────

const Session = (() => {
  const KEY = 'nyc247_session';

  function get() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (s.pin && s.hostName && s.field && s.shift) return s;
      return null;
    } catch {
      return null;
    }
  }

  function save(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
  }

  function clear() {
    localStorage.removeItem(KEY);
  }

  return { get, save, clear };
})();

// ─── Network Monitor ──────────────────────────────────────────────────────────

const NetworkMonitor = (() => {
  function init() {
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (!navigator.onLine) onOffline();
  }

  function onOffline() {
    let banner = document.getElementById('offline-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'offline-banner';
      banner.className = 'offline-banner';
      banner.textContent = 'No internet connection — check-ins will not save until connection is restored';
      document.body.prepend(banner);
    }
  }

  function onOnline() {
    const banner = document.getElementById('offline-banner');
    if (banner) banner.remove();
  }

  return { init };
})();

// ─── UI helpers ───────────────────────────────────────────────────────────────

const UI = (() => {
  function setButtonLoading(btn, loading) {
    if (loading) {
      btn.dataset.originalText = btn.textContent;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>';
    } else {
      btn.disabled = false;
      btn.textContent = btn.dataset.originalText || btn.textContent;
    }
  }

  function showError(container, message) {
    let el = container.querySelector('.inline-error');
    if (!el) {
      el = document.createElement('p');
      el.className = 'inline-error';
      container.appendChild(el);
    }
    el.textContent = message;
    el.hidden = false;
  }

  function clearError(container) {
    const el = container.querySelector('.inline-error');
    if (el) el.hidden = true;
  }

  function showSuccess(message, onDone) {
    const overlay = document.createElement('div');
    overlay.className = 'success-overlay';
    overlay.innerHTML = `<div class="success-box"><span class="success-check">✓</span><p>${message}</p></div>`;
    document.body.appendChild(overlay);
    setTimeout(() => {
      overlay.remove();
      if (onDone) onDone();
    }, CONFIG.SUCCESS_DISPLAY_MS);
  }

  // ── Screen routing ──

  function showSetup(opts = {}) {
    render(buildSetupScreen(opts));
  }

  function showSearch() {
    render(buildSearchScreen());
    // Autofocus search input after render
    requestAnimationFrame(() => {
      const input = document.getElementById('search-input');
      if (input) input.focus();
    });
  }

  function showCheckin(player) {
    render(buildCheckinScreen(player));
  }

  function showWalkup(prefillName = '') {
    render(buildWalkupScreen(prefillName));
  }

  function render(html) {
    const app = document.getElementById('app');
    app.innerHTML = html;
    attachHandlers();
  }

  return { setButtonLoading, showError, clearError, showSuccess, showSetup, showSearch, showCheckin, showWalkup };
})();

// ─── Shift suggestion ─────────────────────────────────────────────────────────

function suggestShift() {
  const hour = parseInt(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: 'numeric',
      hour12: false,
    }).format(new Date()),
    10,
  );
  if (hour >= 22 || hour < CONFIG.SHIFT_BOUNDARY_HOUR) return CONFIG.SHIFTS[0];
  if (hour >= CONFIG.SHIFT_BOUNDARY_HOUR && hour < 7) return CONFIG.SHIFTS[1];
  return null;
}

// ─── Screen builders ──────────────────────────────────────────────────────────

function buildSessionHeader() {
  const s = Session.get();
  if (!s) return '';
  return `
    <div class="session-header" id="session-header">
      <span class="session-info">${escHtml(s.hostName)} &bull; ${escHtml(s.field)} &bull; ${escHtml(s.shift)}</span>
      <button class="session-change" id="btn-change-session">Change</button>
    </div>`;
}

function buildSetupScreen({ message } = {}) {
  const suggested = suggestShift();
  const fieldButtons = CONFIG.FIELDS.map(
    (f) => `<button class="option-btn field-option" data-field="${escHtml(f)}">${escHtml(f)}</button>`,
  ).join('');
  const shiftButtons = CONFIG.SHIFTS.map(
    (s) =>
      `<button class="option-btn shift-option${suggested === s ? ' selected' : ''}" data-shift="${escHtml(s)}">${escHtml(s)}</button>`,
  ).join('');

  return `
    <div class="screen setup-screen">
      <div class="setup-logo">
        <h1 class="app-title">NYC 24/7 Fields</h1>
        <p class="app-subtitle">Host Check-in</p>
      </div>
      ${message ? `<p class="setup-message error-text">${escHtml(message)}</p>` : ''}
      <div class="form-group">
        <label class="form-label" for="input-pin">Host PIN</label>
        <input class="form-input" id="input-pin" type="password" autocomplete="off" placeholder="••••••••">
      </div>
      <div class="form-group">
        <label class="form-label" for="input-host-name">Your Name</label>
        <input class="form-input" id="input-host-name" type="text" autocomplete="off" placeholder="e.g. Jamie">
      </div>
      <div class="form-group">
        <label class="form-label">Field Location</label>
        <div class="option-group field-group">${fieldButtons}</div>
      </div>
      <div class="form-group">
        <label class="form-label">Shift</label>
        <div class="option-group shift-group">${shiftButtons}</div>
      </div>
      <p class="inline-error" hidden></p>
      <button class="btn btn-primary" id="btn-start-session">Start Session</button>
    </div>`;
}

function buildSearchScreen() {
  return `
    ${buildSessionHeader()}
    <div class="screen search-screen">
      <div class="search-bar">
        <input class="form-input search-input" id="search-input"
          type="search" inputmode="search" autocomplete="off"
          placeholder="Search player name...">
        <span class="search-spinner hidden" id="search-spinner"></span>
      </div>
      <button class="btn btn-secondary" id="btn-add-player">+ Add New Player</button>
      <div id="search-results"></div>
    </div>`;
}

function buildCheckinScreen(player) {
  const f = player.fields;
  const name = f.fldV7GOoaycwb8a3T || 'Unknown';
  const email = f.fldBu03QE5lSGqSy9 || '';
  const phone = f.fldk09PQSAbhlP6lF || '';
  const waiverOk = Boolean(f.fldizqcc2ckKpAGX1);

  const waiverSection = waiverOk
    ? `<div class="waiver-banner waiver-ok">Waiver signed ✓</div>`
    : `<div class="waiver-banner waiver-missing">
        <strong>Waiver not signed</strong>
        <label class="waiver-confirm-label">
          <input type="checkbox" id="waiver-confirm">
          Confirm player has agreed to the waiver verbally.
        </label>
       </div>`;

  const wristbandSection = CONFIG.WRISTBANDS_ENABLED
    ? `<label class="checkbox-label">
        <input type="checkbox" id="wristband-issued" checked>
        Wristband Issued
       </label>`
    : '';

  return `
    ${buildSessionHeader()}
    <div class="screen checkin-screen" data-record-id="${escHtml(player.id)}" data-waiver-ok="${waiverOk}">
      <div class="player-card">
        <p class="player-name">${escHtml(name)}</p>
        ${email ? `<p class="player-detail">${escHtml(email)}</p>` : ''}
        ${phone ? `<p class="player-detail">${escHtml(phone)}</p>` : ''}
      </div>
      ${waiverSection}
      ${wristbandSection}
      <p class="inline-error" hidden></p>
      <button class="btn btn-primary" id="btn-checkin"${waiverOk ? '' : ' disabled'}>Check In</button>
      <button class="btn btn-ghost" id="btn-back">Back</button>
    </div>`;
}

function buildWalkupScreen(prefillName = '') {
  const wristbandSection = CONFIG.WRISTBANDS_ENABLED
    ? `<label class="checkbox-label">
        <input type="checkbox" id="wristband-issued" checked>
        Wristband Issued
       </label>`
    : '';

  return `
    ${buildSessionHeader()}
    <div class="screen walkup-screen">
      <h2 class="screen-title">Register New Player</h2>
      <div class="form-group">
        <label class="form-label" for="walkup-name">Full Name <span class="required">*</span></label>
        <input class="form-input" id="walkup-name" type="text" autocomplete="off"
          value="${escHtml(prefillName)}" placeholder="Full name">
      </div>
      <div class="form-group">
        <label class="form-label" for="walkup-email">Email <span class="required">*</span></label>
        <input class="form-input" id="walkup-email" type="email" inputmode="email"
          autocomplete="off" placeholder="email@example.com">
      </div>
      <div class="form-group">
        <label class="form-label" for="walkup-phone">Phone <span class="optional">(optional)</span></label>
        <input class="form-input" id="walkup-phone" type="tel" inputmode="tel"
          autocomplete="off" placeholder="+1 (555) 000-0000">
      </div>
      <div class="form-group">
        <label class="form-label">Waiver</label>
        <div class="waiver-text-container">
          <pre class="waiver-text">${escHtml(CONFIG.WAIVER_TEXT)}</pre>
        </div>
        <label class="checkbox-label waiver-checkbox-label">
          <input type="checkbox" id="waiver-agree">
          Player has heard and agreed to the above waiver
        </label>
      </div>
      ${wristbandSection}
      <p class="inline-error" hidden></p>
      <button class="btn btn-primary" id="btn-save-checkin" disabled>Save &amp; Check In</button>
      <button class="btn btn-ghost" id="btn-cancel-walkup">Cancel</button>
    </div>`;
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ─── Player search result card ────────────────────────────────────────────────

function buildPlayerCard(player) {
  const f = player.fields;
  const name = f.fldV7GOoaycwb8a3T || 'Unknown';
  const email = f.fldBu03QE5lSGqSy9 || '';
  const waiverOk = Boolean(f.fldizqcc2ckKpAGX1);
  const checkIns = f.fldzgNv6aSnSnr8bt || 0;

  return `
    <div class="player-result" data-record-id="${escHtml(player.id)}" role="button" tabindex="0">
      <div class="player-result-main">
        <span class="player-result-name">${escHtml(name)}</span>
        <span class="player-result-badge">${checkIns}</span>
      </div>
      <div class="player-result-sub">
        <span class="player-result-email">${escHtml(email)}</span>
        <span class="waiver-icon ${waiverOk ? 'waiver-ok' : 'waiver-warn'}">${waiverOk ? '✓' : '⚠'}</span>
      </div>
    </div>`;
}

// ─── In-memory set of today's check-ins (by record ID + field) ───────────────

const CheckinTracker = (() => {
  const checked = new Set();

  function key(recordId, field) {
    return `${recordId}::${field}`;
  }

  function mark(recordId, field) {
    checked.add(key(recordId, field));
  }

  function hasCheckedIn(recordId, field) {
    return checked.has(key(recordId, field));
  }

  return { mark, hasCheckedIn };
})();

// ─── Event handlers ───────────────────────────────────────────────────────────

let searchTimeout = null;

function attachHandlers() {
  // Session change
  const btnChange = document.getElementById('btn-change-session');
  if (btnChange) {
    btnChange.addEventListener('click', () => {
      Session.clear();
      UI.showSetup();
    });
  }

  // Setup screen
  attachSetupHandlers();

  // Search screen
  attachSearchHandlers();

  // Check-in screen
  attachCheckinHandlers();

  // Walk-up screen
  attachWalkupHandlers();
}

function attachSetupHandlers() {
  // Field option buttons
  document.querySelectorAll('.field-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.field-option').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  // Shift option buttons
  document.querySelectorAll('.shift-option').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.shift-option').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });

  const btnStart = document.getElementById('btn-start-session');
  if (!btnStart) return;

  btnStart.addEventListener('click', async () => {
    const pin = document.getElementById('input-pin')?.value.trim();
    const hostName = document.getElementById('input-host-name')?.value.trim();
    const fieldBtn = document.querySelector('.field-option.selected');
    const shiftBtn = document.querySelector('.shift-option.selected');
    const screen = document.querySelector('.setup-screen');

    UI.clearError(screen);

    if (!pin || !hostName || !fieldBtn || !shiftBtn) {
      UI.showError(screen, 'Please fill in all fields and select a location and shift.');
      return;
    }

    const tempPin = pin;
    // Temporarily store pin so validatePin can read it
    Session.save({ pin: tempPin, hostName, field: fieldBtn.dataset.field, shift: shiftBtn.dataset.shift });

    UI.setButtonLoading(btnStart, true);
    try {
      await API.validatePin();
      UI.showSearch();
    } catch (e) {
      Session.clear();
      UI.setButtonLoading(btnStart, false);
      if (e.type === 'invalid_pin') {
        UI.showError(screen, 'Invalid PIN — contact your Night Manager.');
      } else {
        UI.showError(screen, e.message || 'Connection failed — check your signal and try again.');
      }
    }
  });
}

function attachSearchHandlers() {
  const searchInput = document.getElementById('search-input');
  if (!searchInput) return;

  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimeout);
    const q = searchInput.value.trim();
    if (q.length < 2) {
      document.getElementById('search-results').innerHTML = '';
      return;
    }
    searchTimeout = setTimeout(() => runSearch(q), CONFIG.SEARCH_DEBOUNCE_MS);
  });

  document.getElementById('btn-add-player')?.addEventListener('click', () => {
    UI.showWalkup('');
  });
}

async function runSearch(q) {
  const spinner = document.getElementById('search-spinner');
  const resultsEl = document.getElementById('search-results');
  if (!resultsEl) return;

  spinner?.classList.remove('hidden');
  try {
    const players = await API.searchPlayers(q);
    spinner?.classList.add('hidden');

    if (!document.getElementById('search-results')) return; // navigated away

    if (players.length === 0) {
      resultsEl.innerHTML = `
        <p class="no-results">No players found for &ldquo;${escHtml(q)}&rdquo;</p>
        <button class="btn btn-secondary" id="btn-add-from-search">Add as New Player</button>`;
      document.getElementById('btn-add-from-search')?.addEventListener('click', () => UI.showWalkup(q));
      return;
    }

    resultsEl.innerHTML = players.map(buildPlayerCard).join('');
    resultsEl.querySelectorAll('.player-result').forEach((card) => {
      const handler = () => {
        const recordId = card.dataset.recordId;
        const player = players.find((p) => p.id === recordId);
        if (player) UI.showCheckin(player);
      };
      card.addEventListener('click', handler);
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') handler(); });
    });
  } catch (e) {
    spinner?.classList.add('hidden');
    if (resultsEl) resultsEl.innerHTML = `<p class="no-results error-text">${escHtml(e.message)}</p>`;
  }
}

function attachCheckinHandlers() {
  const screen = document.querySelector('.checkin-screen');
  if (!screen) return;

  const btnCheckin = document.getElementById('btn-checkin');
  const waiverConfirm = document.getElementById('waiver-confirm');
  const waiverOk = screen.dataset.waiverOk === 'true';

  // Enable Check In when waiver toggle is checked (only relevant when waiver not OK)
  if (!waiverOk && waiverConfirm) {
    waiverConfirm.addEventListener('change', () => {
      btnCheckin.disabled = !waiverConfirm.checked;
    });
  }

  document.getElementById('btn-back')?.addEventListener('click', () => UI.showSearch());

  if (!btnCheckin) return;
  btnCheckin.addEventListener('click', async () => {
    const recordId = screen.dataset.recordId;
    const session = Session.get();
    if (!session) return;

    // Duplicate check-in guard
    if (CheckinTracker.hasCheckedIn(recordId, session.field)) {
      const confirmed = window.confirm(
        'This player was already checked in tonight. Check in again?',
      );
      if (!confirmed) return;
    }

    UI.setButtonLoading(btnCheckin, true);
    UI.clearError(screen);

    try {
      // Update waiver first if host confirmed verbal agreement
      if (!waiverOk && waiverConfirm?.checked) {
        await API.updatePlayerWaiver(recordId);
      }

      const wristbandEl = document.getElementById('wristband-issued');
      const wristbandIssued = CONFIG.WRISTBANDS_ENABLED ? (wristbandEl?.checked ?? true) : false;
      const checkInId = generateCheckInId(session.field);
      const playerName = screen.querySelector('.player-name')?.textContent || 'Player';

      await API.createAttendance({
        playerRecordId: recordId,
        field: session.field,
        shift: session.shift,
        wristbandIssued,
        checkedInBy: session.hostName,
        walkUp: false,
        checkInId,
      });

      CheckinTracker.mark(recordId, session.field);
      UI.showSuccess(`✓ ${playerName} checked in`, () => {
        UI.showSearch();
      });
    } catch (e) {
      UI.setButtonLoading(btnCheckin, false);
      UI.showError(screen, e.message || 'Check-in failed — tap to retry.');
    }
  });
}

function attachWalkupHandlers() {
  const screen = document.querySelector('.walkup-screen');
  if (!screen) return;

  const btnSave = document.getElementById('btn-save-checkin');
  const nameInput = document.getElementById('walkup-name');
  const emailInput = document.getElementById('walkup-email');
  const waiverAgree = document.getElementById('waiver-agree');

  function updateSaveButton() {
    const ready =
      nameInput?.value.trim() &&
      emailInput?.value.trim() &&
      waiverAgree?.checked;
    if (btnSave) btnSave.disabled = !ready;
  }

  nameInput?.addEventListener('input', updateSaveButton);
  emailInput?.addEventListener('input', updateSaveButton);
  waiverAgree?.addEventListener('change', updateSaveButton);

  document.getElementById('btn-cancel-walkup')?.addEventListener('click', () => UI.showSearch());

  if (!btnSave) return;

  // Store player record ID across retry attempts
  let createdPlayerRecordId = null;

  btnSave.addEventListener('click', async () => {
    const session = Session.get();
    if (!session) return;

    const fullName = nameInput?.value.trim();
    const email = emailInput?.value.trim();
    const phone = document.getElementById('walkup-phone')?.value.trim() || '';
    const wristbandEl = document.getElementById('wristband-issued');
    const wristbandIssued = CONFIG.WRISTBANDS_ENABLED ? (wristbandEl?.checked ?? true) : false;

    UI.setButtonLoading(btnSave, true);
    UI.clearError(screen);

    try {
      // Call 1: Create player (skip if already created on a prior failed attempt)
      if (!createdPlayerRecordId) {
        const playerResult = await API.createPlayer({ fullName, email, phone, waiverAgreed: true });
        createdPlayerRecordId = playerResult.id;
      }

      // Call 2: Create attendance
      const checkInId = generateCheckInId(session.field);
      await API.createAttendance({
        playerRecordId: createdPlayerRecordId,
        field: session.field,
        shift: session.shift,
        wristbandIssued,
        checkedInBy: session.hostName,
        walkUp: true,
        checkInId,
      });

      CheckinTracker.mark(createdPlayerRecordId, session.field);
      UI.showSuccess(`✓ ${fullName} registered and checked in`, () => {
        UI.showSearch();
      });
    } catch (e) {
      UI.setButtonLoading(btnSave, false);

      if (createdPlayerRecordId) {
        // Player was saved; only attendance failed
        UI.showError(screen, 'Player saved, but check-in failed. Tap "Save & Check In" to retry check-in.');
      } else {
        UI.showError(screen, e.message || 'Registration failed — tap to retry.');
      }
    }
  });
}

// ─── App init ─────────────────────────────────────────────────────────────────

function init() {
  NetworkMonitor.init();
  const session = Session.get();
  if (session) {
    UI.showSearch();
  } else {
    UI.showSetup();
  }
}

document.addEventListener('DOMContentLoaded', init);
