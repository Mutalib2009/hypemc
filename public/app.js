'use strict';

(() => {
  const TOKEN_KEY = 'hypemc_token';
  const MAX_LOGS = 250;
  const PENDING = new Set(['starting', 'connecting', 'reconnecting']);
  const ACTIVE = new Set(['starting', 'connecting', 'online', 'reconnecting']);
  const STATUS_TXT = {
    online: 'Çevrimiçi', starting: 'Başlatılıyor', connecting: 'Bağlanıyor',
    reconnecting: 'Yeniden Bağlanıyor', error: 'Hata', stopped: 'Durdu'
  };
  const LEVEL_TXT = {
    chat: 'SOHBET', system: 'SİSTEM', outgoing: 'SEN', warn: 'UYARI', error: 'HATA'
  };

  const state = {
    token: readToken(), user: null, maxBots: 3, bots: [],
    selectedId: null, logs: new Map(), loaded: new Set(), socket: null, timer: null
  };

  const $ = (id) => document.getElementById(id);
  const ids = [
    'toastContainer', 'authView', 'appView', 'loginTab', 'registerTab', 'authError',
    'loginForm', 'registerForm', 'loginIdentifier', 'loginPassword', 'loginSubmitBtn',
    'regUsername', 'regEmail', 'regPassword', 'registerSubmitBtn',
    'socketBadge', 'userDisplayName', 'userRoleBadge', 'refreshBtn', 'logoutBtn',
    'statTotalBots', 'statOnlineBots', 'statPendingBots', 'statQuota',
    'newBotBtn', 'emptyCreateBtn', 'botList', 'botListEmpty',
    'noBotSelected', 'botDetailContent', 'detailBotName', 'detailStatusBadge',
    'detailBotMeta', 'startBtn', 'stopBtn', 'restartBtn', 'editBtn', 'deleteBtn',
    'botErrorBox', 'telHealth', 'telFood', 'telPing', 'telUptime', 'telPosition',
    'telWorld', 'logCountBadge', 'logFilterSelect', 'clearLogsBtn', 'consoleOutput',
    'chatForm', 'chatInput', 'chatSendBtn', 'botModal', 'modalTitle', 'closeModalBtn',
    'cancelModalBtn', 'modalError', 'botForm', 'botIdField', 'botNameField',
    'botHostField', 'botPortField', 'botUsernameField', 'botVersionField',
    'botAuthTypeField', 'botAutoReconnectField', 'saveBotBtn'
  ];
  const el = {};
  ids.forEach((id) => { el[id] = $(id); });

  function readToken() {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
  }
  function saveToken(t) {
    state.token = t || '';
    try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch {}
  }
  function toast(msg, type = 'info') {
    const d = document.createElement('div');
    d.className = `toast toast-${type}`;
    d.textContent = String(msg || '');
    el.toastContainer.appendChild(d);
    setTimeout(() => d.remove(), 3400);
  }
  function setAlert(box, msg) {
    box.textContent = msg ? String(msg) : '';
    box.classList.toggle('hidden', !msg);
  }
  function fmtUp(sec) {
    const t = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return h ? `${h}sa ${m}dk ${s}sn` : m ? `${m}dk ${s}sn` : `${s}sn`;
  }
  function fmtTime(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '--:--:--' : d.toLocaleTimeString('tr-TR', { hour12: false });
  }
  function curBot() { return state.bots.find((b) => b.id === state.selectedId) || null; }
  function anchorUp(b, s) { if (b) { b._ub = Math.max(0, Math.floor(Number(s) || 0)); b._ua = Date.now(); } }
  function liveUp(b) {
    if (!b || b.status !== 'online') return 0;
    return typeof b._ub === 'number' ? Math.max(0, b._ub + Math.floor((Date.now() - b._ua) / 1000)) : Math.max(0, Math.floor(Number(b.uptimeSeconds) || 0));
  }
  function logKey(e) { return `${e.ts || ''}|${e.level || ''}|${e.text || ''}`; }

  async function api(url, opt = {}) {
    const headers = Object.assign({}, opt.headers || {});
    if (opt.body !== undefined) headers['Content-Type'] = 'application/json';
    if (state.token) headers.Authorization = `Bearer ${state.token}`;
    const res = await fetch(url, {
      method: opt.method || 'GET', headers,
      body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined
    });
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 401 && !opt.skipAuthReset) {
      logout('Oturum süren doldu, tekrar giriş yap.');
      throw Object.assign(new Error(data.error || 'Oturum geçersiz.'), { status: 401 });
    }
    if (!res.ok) throw Object.assign(new Error(data.error || `Hata (${res.status})`), { status: res.status });
    return data;
  }

  function switchTab(mode) {
    const isLogin = mode === 'login';
    el.loginTab.classList.toggle('active', isLogin);
    el.loginTab.setAttribute('aria-selected', String(isLogin));
    el.registerTab.classList.toggle('active', !isLogin);
    el.registerTab.setAttribute('aria-selected', String(!isLogin));
    el.loginForm.classList.toggle('hidden', !isLogin);
    el.registerForm.classList.toggle('hidden', isLogin);
    setAlert(el.authError, '');
  }

  function showAuth(msg = '') {
    el.appView.classList.add('hidden');
    el.authView.classList.remove('hidden');
    setAlert(el.authError, msg);
  }

  function showApp() {
    el.authView.classList.add('hidden');
    el.appView.classList.remove('hidden');
    if (state.user) {
      el.userDisplayName.textContent = state.user.username;
      el.userRoleBadge.textContent = state.user.role || 'user';
    }
  }

  function setSock(mode, label) {
    el.socketBadge.className = `socket-status ${mode}`;
    el.socketBadge.textContent = label;
  }

  function offSocket() {
    if (state.socket) { state.socket.removeAllListeners(); state.socket.disconnect(); state.socket = null; }
    setSock('offline', 'Bağlantı yok');
  }

  function onSocket() {
    offSocket();
    if (!state.token || typeof window.io !== 'function') return setSock('offline', 'Canlı akış yok');
    setSock('connecting', 'Bağlanıyor...');
    const s = window.io({ auth: { token: state.token }, transports: ['websocket', 'polling'] });
    s.on('connect', () => {
      setSock('online', 'Canlı bağlı');
      loadBots(true).catch(() => {});
      if (state.selectedId) loadLogs(state.selectedId, true).catch(() => {});
    });
    s.on('disconnect', () => setSock('offline', 'Bağlantı koptu'));
    s.on('connect_error', (err) => {
      if (err && err.message === 'UNAUTHORIZED') return logout('Oturum doğrulanamadı, tekrar giriş yap.');
      setSock('offline', 'Bağlantı hatası');
    });
    s.on('bot:status', (p) => {
      const b = p && state.bots.find((x) => x.id === p.botId);
      if (!b) return;
      b.status = p.status || b.status;
      b.lastError = p.lastError || null;
      b.reconnectAttempts = p.reconnectAttempts || 0;
      b.uptimeSeconds = p.uptimeSeconds || 0;
      anchorUp(b, b.uptimeSeconds);
      if (b.status !== 'online') b.stats = {};
      renderSummary(); renderList();
      if (state.selectedId === b.id) renderDetail();
    });
    s.on('bot:telemetry', (p) => {
      const b = p && state.bots.find((x) => x.id === p.botId);
      if (!b) return;
      if (p.stats) b.stats = p.stats;
      if (typeof p.uptimeSeconds === 'number') { b.uptimeSeconds = p.uptimeSeconds; anchorUp(b, p.uptimeSeconds); }
      if (state.selectedId === b.id) renderTel(b);
    });
    s.on('bot:log', (p) => {
      if (!p || !p.botId || !p.entry) return;
      pushLog(p.botId, p.entry);
      if (state.selectedId === p.botId) renderConsole();
    });
    state.socket = s;
  }

  function startTimer() {
    if (state.timer) clearInterval(state.timer);
    state.timer = setInterval(() => {
      const b = curBot();
      if (b) el.telUptime.textContent = fmtUp(liveUp(b));
    }, 1000);
  }
  function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }

  function upsertBot(b) {
    anchorUp(b, b.uptimeSeconds || 0);
    const i = state.bots.findIndex((x) => x.id === b.id);
    if (i === -1) state.bots.unshift(b); else state.bots[i] = b;
  }

  function pushLog(id, entry) {
    const arr = state.logs.get(id) || [];
    const k = logKey(entry);
    if (!arr.slice(-10).some((x) => logKey(x) === k)) arr.push(entry);
    if (arr.length > MAX_LOGS) arr.splice(0, arr.length - MAX_LOGS);
    state.logs.set(id, arr);
  }

  function renderSummary() {
    let on = 0, pen = 0;
    state.bots.forEach((b) => { if (b.status === 'online') on += 1; else if (PENDING.has(b.status)) pen += 1; });
    el.statTotalBots.textContent = String(state.bots.length);
    el.statOnlineBots.textContent = String(on);
    el.statPendingBots.textContent = String(pen);
    el.statQuota.textContent = `${state.bots.length} / ${state.maxBots}`;
  }

  function renderList() {
    el.botList.innerHTML = '';
    el.botListEmpty.classList.toggle('hidden', state.bots.length > 0);
    state.bots.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `bot-item${b.id === state.selectedId ? ' active' : ''}`;
      const st = STATUS_TXT[b.status] ? b.status : 'stopped';
      btn.innerHTML = '<div class="bot-item-top"><span class="bot-item-name"></span><span class="status-badge"></span></div><div class="bot-item-meta"></div>';
      btn.querySelector('.bot-item-name').textContent = b.name;
      const badge = btn.querySelector('.status-badge');
      badge.className = `status-badge status-${st}`;
      badge.textContent = STATUS_TXT[st];
      btn.querySelector('.bot-item-meta').textContent = `${b.mcUsername} · ${b.host}:${b.port}`;
      btn.onclick = () => selectBot(b.id);
      el.botList.appendChild(btn);
    });
  }

  function renderTel(b) {
    const st = b.stats || {};
    el.telHealth.textContent = typeof st.health === 'number' ? `${st.health} / 20` : '-';
    el.telFood.textContent = typeof st.food === 'number' ? `${st.food} / 20` : '-';
    el.telPing.textContent = typeof st.ping === 'number' ? `${st.ping} ms` : '-';
    el.telUptime.textContent = fmtUp(liveUp(b));
    el.telPosition.textContent = st.position && typeof st.position.x === 'number' ? `${st.position.x}, ${st.position.y}, ${st.position.z}` : '-';
    const w = [];
    if (st.gameMode) w.push(st.gameMode);
    if (st.dimension) w.push(String(st.dimension).replace('minecraft:', ''));
    el.telWorld.textContent = w.length ? w.join(' / ') : '-';
  }

  function renderConsole() {
    const b = curBot();
    if (!b) return;
    const all = state.logs.get(b.id) || [];
    const flt = el.logFilterSelect.value || 'all';
    const list = all.filter((e) => flt === 'all' ? true : flt === 'chat' ? (e.level === 'chat' || e.level === 'outgoing') : e.level === flt);
    el.logCountBadge.textContent = String(list.length);
    const stick = el.consoleOutput.scrollHeight - el.consoleOutput.scrollTop - el.consoleOutput.clientHeight < 60;
    el.consoleOutput.innerHTML = '';
    if (!list.length) {
      const em = document.createElement('div');
      em.className = 'console-empty';
      em.textContent = all.length ? 'Seçili filtreye uygun kayıt yok.' : 'Henüz konsol kaydı yok. Botu başlattığında loglar burada akacaktır.';
      return el.consoleOutput.appendChild(em);
    }
    list.forEach((e) => {
      const lvl = LEVEL_TXT[e.level] ? e.level : 'system';
      const row = document.createElement('div');
      row.className = `log-line log-${lvl}`;
      row.innerHTML = '<span class="log-ts"></span><span class="log-level"></span><span class="log-text"></span>';
      row.children[0].textContent = fmtTime(e.ts);
      row.children[1].textContent = LEVEL_TXT[lvl];
      row.children[2].textContent = e.text;
      el.consoleOutput.appendChild(row);
    });
    if (stick) el.consoleOutput.scrollTop = el.consoleOutput.scrollHeight;
  }

  function renderDetail() {
    const b = curBot();
    el.noBotSelected.classList.toggle('hidden', !!b);
    el.botDetailContent.classList.toggle('hidden', !b);
    if (!b) return;
    const st = STATUS_TXT[b.status] ? b.status : 'stopped';
    el.detailBotName.textContent = b.name;
    el.detailStatusBadge.className = `status-badge status-${st}`;
    el.detailStatusBadge.textContent = STATUS_TXT[st];
    el.detailBotMeta.textContent = `${b.mcUsername} · ${b.host}:${b.port} · ${b.version} · ${b.authType === 'microsoft' ? 'Microsoft' : 'Offline'} · ${b.autoReconnect ? 'Oto-bağlan açık' : 'Oto-bağlan kapalı'}`;
    const act = ACTIVE.has(b.status), on = b.status === 'online';
    el.startBtn.disabled = act; el.stopBtn.disabled = !act; el.restartBtn.disabled = !act;
    el.chatInput.disabled = !on; el.chatSendBtn.disabled = !on;
    el.chatInput.placeholder = on ? 'Mesaj veya /komut yaz...' : 'Mesaj göndermek için bot çevrimiçi olmalı';
    setAlert(el.botErrorBox, b.lastError || '');
    renderTel(b); renderConsole();
  }

  async function loadLogs(id, force = false) {
    if (!
