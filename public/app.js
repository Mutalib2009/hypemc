'use strict';

(() => {
  const TOKEN_KEY = 'hypemc_token';
  const MAX_CLIENT_LOGS = 250;
  const PENDING_STATUSES = new Set(['starting', 'connecting', 'reconnecting']);
  const ACTIVE_STATUSES = new Set(['starting', 'connecting', 'online', 'reconnecting']);

  const STATUS_LABELS = {
    online: 'Çevrimiçi',
    starting: 'Başlatılıyor',
    connecting: 'Bağlanıyor',
    reconnecting: 'Yeniden Bağlanıyor',
    error: 'Hata',
    stopped: 'Durdu'
  };

  const LEVEL_LABELS = {
    chat: 'SOHBET',
    system: 'SİSTEM',
    outgoing: 'SEN',
    warn: 'UYARI',
    error: 'HATA'
  };

  const state = {
    token: readToken(),
    user: null,
    maxBots: 3,
    bots: [],
    selectedBotId: null,
    logsByBot: new Map(),
    logsLoaded: new Set(),
    socket: null,
    uptimeTimer: null
  };

  const el = {
    toastContainer: document.getElementById('toastContainer'),

    authView: document.getElementById('authView'),
    appView: document.getElementById('appView'),

    loginTab: document.getElementById('loginTab'),
    registerTab: document.getElementById('registerTab'),
    authError: document.getElementById('authError'),
    loginForm: document.getElementById('loginForm'),
    registerForm: document.getElementById('registerForm'),
    loginIdentifier: document.getElementById('loginIdentifier'),
    loginPassword: document.getElementById('loginPassword'),
    loginSubmitBtn: document.getElementById('loginSubmitBtn'),
    regUsername: document.getElementById('regUsername'),
    regEmail: document.getElementById('regEmail'),
    regPassword: document.getElementById('regPassword'),
    registerSubmitBtn: document.getElementById('registerSubmitBtn'),

    socketBadge: document.getElementById('socketBadge'),
    userDisplayName: document.getElementById('userDisplayName'),
    userRoleBadge: document.getElementById('userRoleBadge'),
    refreshBtn: document.getElementById('refreshBtn'),
    logoutBtn: document.getElementById('logoutBtn'),

    statTotalBots: document.getElementById('statTotalBots'),
    statOnlineBots: document.getElementById('statOnlineBots'),
    statPendingBots: document.getElementById('statPendingBots'),
    statQuota: document.getElementById('statQuota'),

    newBotBtn: document.getElementById('newBotBtn'),
    emptyCreateBtn: document.getElementById('emptyCreateBtn'),
    botList: document.getElementById('botList'),
    botListEmpty: document.getElementById('botListEmpty'),

    noBotSelected: document.getElementById('noBotSelected'),
    botDetailContent: document.getElementById('botDetailContent'),
    detailBotName: document.getElementById('detailBotName'),
    detailStatusBadge: document.getElementById('detailStatusBadge'),
    detailBotMeta: document.getElementById('detailBotMeta'),
    startBtn: document.getElementById('startBtn'),
    stopBtn: document.getElementById('stopBtn'),
    restartBtn: document.getElementById('restartBtn'),
    editBtn: document.getElementById('editBtn'),
    deleteBtn: document.getElementById('deleteBtn'),
    botErrorBox: document.getElementById('botErrorBox'),

    telHealth: document.getElementById('telHealth'),
    telFood: document.getElementById('telFood'),
    telPing: document.getElementById('telPing'),
    telUptime: document.getElementById('telUptime'),
    telPosition: document.getElementById('telPosition'),
    telWorld: document.getElementById('telWorld'),

    logCountBadge: document.getElementById('logCountBadge'),
    logFilterSelect: document.getElementById('logFilterSelect'),
    clearLogsBtn: document.getElementById('clearLogsBtn'),
    consoleOutput: document.getElementById('consoleOutput'),
    chatForm: document.getElementById('chatForm'),
    chatInput: document.getElementById('chatInput'),
    chatSendBtn: document.getElementById('chatSendBtn'),

    botModal: document.getElementById('botModal'),
    modalTitle: document.getElementById('modalTitle'),
    closeModalBtn: document.getElementById('closeModalBtn'),
    cancelModalBtn: document.getElementById('cancelModalBtn'),
    modalError: document.getElementById('modalError'),
    botForm: document.getElementById('botForm'),
    botIdField: document.getElementById('botIdField'),
    botNameField: document.getElementById('botNameField'),
    botHostField: document.getElementById('botHostField'),
    botPortField: document.getElementById('botPortField'),
    botUsernameField: document.getElementById('botUsernameField'),
    botVersionField: document.getElementById('botVersionField'),
    botAuthTypeField: document.getElementById('botAuthTypeField'),
    botAutoReconnectField: document.getElementById('botAutoReconnectField'),
    saveBotBtn: document.getElementById('saveBotBtn')
  };

  function readToken() {
    try {
      return localStorage.getItem(TOKEN_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveToken(token) {
    state.token = token || '';
    try {
      if (state.token) {
        localStorage.setItem(TOKEN_KEY, state.token);
      } else {
        localStorage.removeItem(TOKEN_KEY);
      }
    } catch {
      // Depolama kapaliysa yalnizca bellekte tut
    }
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = String(message || '');
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3400);
  }

  function setAlert(box, message) {
    if (!message) {
      box.textContent = '';
      box.classList.add('hidden');
      return;
    }
    box.textContent = String(message);
    box.classList.remove('hidden');
  }

  function formatUptime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}sa ${m}dk ${s}sn`;
    if (m > 0) return `${m}dk ${s}sn`;
    return `${s}sn`;
  }

  function formatTime(iso) {
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '--:--:--';
      return d.toLocaleTimeString('tr-TR', { hour12: false });
    } catch {
      return '--:--:--';
    }
  }

  function getSelectedBot() {
    if (!state.selectedBotId) return null;
    return state.bots.find((b) => b.id === state.selectedBotId) || null;
  }

  function setUptimeAnchor(bot, seconds) {
    if (!bot) return;
    bot._uptimeBase = Math.max(0, Math.floor(Number(seconds) || 0));
    bot._uptimeAt = Date.now();
  }

  function getLiveUptime(bot) {
    if (!bot || bot.status !== 'online') return 0;
    if (typeof bot._uptimeBase !== 'number' || typeof bot._uptimeAt !== 'number') {
      return Math.max(0, Math.floor(Number(bot.uptimeSeconds) || 0));
    }
    const elapsed = Math.floor((Date.now() - bot._uptimeAt) / 1000);
    return Math.max(0, bot._uptimeBase + elapsed);
  }

  async function apiFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (options.body !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (state.token) {
      headers.Authorization = `Bearer ${state.token}`;
    }

    const res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }

    if (res.status === 401 && !options.skipAuthReset) {
      logout('Oturum süren doldu, lütfen tekrar giriş yap.');
      const err = new Error(data.error || 'Oturum geçersiz.');
      err.status = 401;
      throw err;
    }

    if (!res.ok) {
      const err = new Error(data.error || `İstek başarısız (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  function switchAuthTab(mode) {
    const isLogin = mode === 'login';
    el.loginTab.classList.toggle('active', isLogin);
    el.loginTab.setAttribute('aria-selected', String(isLogin));
    el.registerTab.classList.toggle('active', !isLogin);
    el.registerTab.setAttribute('aria-selected', String(!isLogin));
    el.loginForm.classList.toggle('hidden', !isLogin);
    el.registerForm.classList.toggle('hidden', isLogin);
    setAlert(el.authError, '');
  }

  function showAuthView(errorMessage = '') {
    el.appView.classList.add('hidden');
    el.authView.classList.remove('hidden');
    setAlert(el.authError, errorMessage);
  }

  function showAppView() {
    el.authView.classList.add('hidden');
    el.appView.classList.remove('hidden');
    if (state.user) {
      el.userDisplayName.textContent = state.user.username;
      el.userRoleBadge.textContent = state.user.role || 'user';
    }
  }

  function setSocketStatus(mode, label) {
    el.socketBadge.className = `socket-status ${mode}`;
    el.socketBadge.textContent = label;
  }

  function disconnectSocket() {
    if (state.socket) {
      state.socket.removeAllListeners();
      state.socket.disconnect();
      state.socket = null;
    }
    setSocketStatus('offline', 'Bağlantı yok');
  }

  function connectSocket() {
    disconnectSocket();
    if (!state.token || typeof window.io !== 'function') {
      setSocketStatus('offline', 'Canlı akış yok');
      return;
    }

    setSocketStatus('connecting', 'Bağlanıyor...');
    const socket = window.io({
      auth: { token: state.token },
      transports: ['websocket', 'polling']
    });

    socket.on('connect', () => {
      setSocketStatus('online', 'Canlı bağlı');
      loadBots({ silent: true }).catch(() => {});
      if (state.selectedBotId) {
        loadBotLogs(state.selectedBotId, { force: true }).catch(() => {});
      }
    });

    socket.on('disconnect', () => {
      setSocketStatus('offline', 'Bağlantı koptu');
    });

    socket.on('connect_error', (err) => {
      if (err && err.message === 'UNAUTHORIZED') {
        logout('Oturum doğrulanamadı, tekrar giriş yap.');
        return;
      }
      setSocketStatus('offline', 'Bağlantı hatası');
    });

    socket.on('bot:status', (payload) => {
      if (!payload || !payload.botId) return;
      const bot = state.bots.find((b) => b.id === payload.botId);
      if (!bot) return;
      bot.status = payload.status || bot.status;
      bot.lastError = payload.lastError || null;
      bot.reconnectAttempts = payload.reconnectAttempts || 0;
      bot.uptimeSeconds = payload.uptimeSeconds || 0;
      setUptimeAnchor(bot, bot.uptimeSeconds);
      if (bot.status !== 'online') {
        bot.stats = {
          health: null,
          food: null,
          position: null,
          dimension: null,
          gameMode: null,
          ping: null
        };
      }
      renderSummary();
      renderBotList();
      if (state.selectedBotId === bot.id) {
        renderBotDetail();
      }
    });

    socket.on('bot:telemetry', (payload) => {
      if (!payload || !payload.botId) return;
      const bot = state.bots.find((b) => b.id === payload.botId);
      if (!bot) return;
      if (payload.stats) {
        bot.stats = payload.stats;
      }
      if (typeof payload.uptimeSeconds === 'number') {
        bot.uptimeSeconds = payload.uptimeSeconds;
        setUptimeAnchor(bot, payload.uptimeSeconds);
      }
      if (state.selectedBotId === bot.id) {
        renderTelemetry(bot);
      }
    });

    socket.on('bot:log', (payload) => {
      if (!payload || !payload.botId || !payload.entry) return;
      appendLog(payload.botId, payload.entry);
      if (state.selectedBotId === payload.botId) {
        renderConsole();
      }
    });

    state.socket = socket;
  }

  function startUptimeLoop() {
    if (state.uptimeTimer) clearInterval(state.uptimeTimer);
    state.uptimeTimer = setInterval(() => {
      const bot = getSelectedBot();
      if (!bot) return;
      el.telUptime.textContent = formatUptime(getLiveUptime(bot));
    }, 1000);
  }

  function stopUptimeLoop() {
    if (state.uptimeTimer) {
      clearInterval(state.uptimeTimer);
      state.uptimeTimer = null;
    }
  }

  function upsertBot(botSnapshot) {
    setUptimeAnchor(botSnapshot, botSnapshot.uptimeSeconds || 0);
    const idx = state.bots.findIndex((b) => b.id === botSnapshot.id);
    if (idx === -1) {
      state.bots.unshift(botSnapshot);
    } else {
      state.bots[idx] = botSnapshot;
    }
  }

  function logKey(entry) {
    return `${entry.ts || ''}|${entry.level || ''}|${entry.text || ''}`;
  }

  function appendLog(botId, entry) {
    let list = state.logsByBot.get(botId);
    if (!list) {
      list = [];
      state.logsByBot.set(botId, list);
    }
    const key = logKey(entry);
    const recent = list.slice(-10);
    if (recent.some((item) => logKey(item) === key)) return;
    list.push(entry);
    if (list.length > MAX_CLIENT_LOGS) {
      list.splice(0, list.length - MAX_CLIENT_LOGS);
    }
  }

  function renderSummary() {
    let onlineCount = 0;
    let pendingCount = 0;
    for (const bot of state.bots) {
      if (bot.status === 'online') onlineCount += 1;
      else if (PENDING_STATUSES.has(bot.status)) pendingCount += 1;
    }
    el.statTotalBots.textContent = String(state.bots.length);
    el.statOnlineBots.textContent = String(onlineCount);
    el.statPendingBots.textContent = String(pendingCount);
    el.statQuota.textContent = `${state.bots.length} / ${state.maxBots}`;
  }

  function renderBotList() {
    el.botList.innerHTML = '';
    if (state.bots.length === 0) {
      el.botListEmpty.classList.remove('hidden');
      return;
    }
    el.botListEmpty.classList.add('hidden');

    for (const bot of state.bots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `bot-item${bot.id === state.selectedBotId ? ' active' : ''}`;

      const top = document.createElement('div');
      top.className = 'bot-item-top';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'bot-item-name';
      nameSpan.textContent = bot.name;

      const badge = document.createElement('span');
      const status = STATUS_LABELS[bot.status] ? bot.status : 'stopped';
      badge.className = `status-badge status-${status}`;
      badge.textContent = STATUS_LABELS[status];

      top.appendChild(nameSpan);
      top.appendChild(badge);

      const meta = document.createElement('div');
      meta.className = 'bot-item-meta';
      meta.textContent = `${bot.mcUsername} · ${bot.host}:${bot.port}`;

      btn.appendChild(top);
      btn.appendChild(meta);
      btn.addEventListener('click', () => {
        selectBot(bot.id);
      });

      el.botList.appendChild(btn);
    }
  }

  function renderTelemetry(bot) {
    const stats = bot.stats || {};
    el.telHealth.textContent = typeof stats.health === 'number' ? `${stats.health} / 20` : '-';
    el.telFood.textContent = typeof stats.food === 'number' ? `${stats.food} / 20` : '-';
    el.telPing.textContent = typeof stats.ping === 'number' ? `${stats.ping} ms` : '-';
    el.telUptime.textContent = formatUptime(getLiveUptime(bot));

    if (stats.position && typeof stats.position.x === 'number') {
      el.telPosition.textContent = `${stats.position.x}, ${stats.position.y}, ${stats.position.z}`;
    } else {
      el.telPosition.textContent = '-';
    }

    const parts = [];
    if (stats.gameMode) parts.push(stats.gameMode);
    if (stats.dimension) parts.push(stats.dimension.replace('minecraft:', ''));
    el.telWorld.textContent = parts.length > 0 ? parts.join(' / ') : '-';
  }

  function renderConsole() {
    const bot = getSelectedBot();
    if (!bot) return;

    const allLogs = state.logsByBot.get(bot.id) || [];
    const filter = el.logFilterSelect.value || 'all';
    const filtered = allLogs.filter((entry) => {
      if (filter === 'all') return true;
      if (filter === 'chat') return entry.level === 'chat' || entry.level === 'outgoing';
      return entry.level === filter;
    });

    el.logCountBadge.textContent = String(filtered.length);

    const stickToBottom =
      el.consoleOutput.scrollHeight - el.consoleOutput.scrollTop - el.consoleOutput.clientHeight < 60;

    el.consoleOutput.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'console-empty';
      empty.textContent =
        allLogs.length === 0
          ? 'Henüz konsol kaydı yok. Botu başlattığında loglar burada akacaktır.'
          : 'Seçili filtreye uygun kayıt bulunamadı.';
      el.consoleOutput.appendChild(empty);
      return;
    }

    for (const entry of filtered) {
      const row = document.createElement('div');
      const level = LEVEL_LABELS[entry.level] ? entry.level : 'system';
      row.className = `log-line log-${level}`;

      const ts = document.createElement('span');
      ts.className = 'log-ts';
      ts.textContent = formatTime(entry.ts);

      const lvl = document.createElement('span');
      lvl.className = 'log-level';
      lvl.textContent = LEVEL_LABELS[level];

      const txt = document.createElement('span');
      txt.className = 'log-text';
      txt.textContent = entry.text;

      row.appendChild(ts);
      row.appendChild(lvl);
      row.appendChild(txt);
      el.consoleOutput.appendChild(row);
    }

    if (stickToBottom) {
      el.consoleOutput.scrollTop = el.consoleOutput.scrollHeight;
    }
  }

  function renderBotDetail() {
    const bot = getSelectedBot();
    if (!bot) {
      el.noBotSelected.classList.remove('hidden');
      el.botDetailContent.classList.add('hidden');
      return;
    }

    el.noBotSelected.classList.add('hidden');
    el.botDetailContent.classList.remove('hidden');

    const status = STATUS_LABELS[bot.status] ? bot.status : 'stopped';
    el.detailBotName.textContent = bot.name;
    el.detailStatusBadge.className = `status-badge status-${status}`;
    el.detailStatusBadge.textContent = STATUS_LABELS[status];

    const authLabel = bot.authType === 'microsoft' ? 'Microsoft' : 'Offline';
    const reconnectLabel = bot.autoReconnect ? 'Oto-bağlan açık' : 'Oto-bağlan kapalı';
    el.detailBotMeta.textContent = `${bot.mcUsername} · ${bot.host}:${bot.port} · ${bot.version} · ${authLabel} · ${reconnectLabel}`;

    const isActive = ACTIVE_STATUSES.has(bot.status);
    const isOnline = bot.status === 'online';
    el.startBtn.disabled = isActive;
    el.stopBtn.disabled = !isActive;
    el.restartBtn.disabled = !isActive;

    el.chatInput.disabled = !isOnline;
    el.chatSendBtn.disabled = !isOnline;
    el.chatInput.placeholder = isOnline
      ? 'Mesaj veya /komut yaz...'
      : 'Mesaj göndermek için bot çevrimiçi olmalı';

    setAlert(el.botErrorBox, bot.lastError || '');
    renderTelemetry(bot);
    renderConsole();
  }

  async function loadBotLogs(botId, { force = false } = {}) {
    if (!botId) return;
    if (state.logsLoaded.has(botId) && !force) return;
    const data = await apiFetch(`/api/bots/${encodeURIComponent(botId)}/logs?limit=150`);
    const existing = state.logsByBot.get(botId) || [];
    const incoming = Array.isArray(data.logs) ? data.logs : [];
    const merged = [];
    const seen = new Set();

    for (const item of incoming.concat(existing)) {
      const key = logKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }

    if (merged.length > MAX_CLIENT_LOGS) {
      merged.splice(0, merged.length - MAX_CLIENT_LOGS);
    }

    state.logsByBot.set(botId, merged);
    state.logsLoaded.add(botId);

    if (state.selectedBotId === botId) {
      renderConsole();
    }
  }

  function selectBot(botId) {
    state.selectedBotId = botId;
    renderBotList();
    renderBotDetail();
    loadBotLogs(botId).catch((err) => {
      if (err.status !== 401) showToast(err.message, 'error');
    });
  }

  async function loadBots({ silent = false } = {}) {
    const data = await apiFetch('/api/bots');
    const incoming = Array.isArray
