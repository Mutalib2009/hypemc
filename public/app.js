'use strict';
(() => {
  const TK = 'hypemc_token', MAX_L = 250;
  const PEND = new Set(['starting', 'connecting', 'reconnecting']);
  const ACT = new Set(['starting', 'connecting', 'online', 'reconnecting']);
  const ST_T = { online: 'Çevrimiçi', starting: 'Başlatılıyor', connecting: 'Bağlanıyor', reconnecting: 'Yeniden Bağlanıyor', error: 'Hata', stopped: 'Durdu' };
  const LV_T = { chat: 'SOHBET', system: 'SİSTEM', outgoing: 'SEN', warn: 'UYARI', error: 'HATA' };
  const st = { tok: rTok(), user: null, max: 3, bots: [], sel: null, logs: new Map(), loaded: new Set(), sock: null, tmr: null };
  const el = {};
  ['toastContainer','authView','appView','loginTab','registerTab','authError','loginForm','registerForm','loginIdentifier','loginPassword','loginSubmitBtn','regUsername','regEmail','regPassword','registerSubmitBtn','socketBadge','userDisplayName','userRoleBadge','refreshBtn','logoutBtn','statTotalBots','statOnlineBots','statPendingBots','statQuota','newBotBtn','emptyCreateBtn','botList','botListEmpty','noBotSelected','botDetailContent','detailBotName','detailStatusBadge','detailBotMeta','startBtn','stopBtn','restartBtn','editBtn','deleteBtn','botErrorBox','telHealth','telFood','telPing','telUptime','telPosition','telWorld','logCountBadge','logFilterSelect','clearLogsBtn','consoleOutput','chatForm','chatInput','chatSendBtn','botModal','modalTitle','closeModalBtn','cancelModalBtn','modalError','botForm','botIdField','botNameField','botHostField','botPortField','botUsernameField','botVersionField','botAuthTypeField','botAutoReconnectField','saveBotBtn'].forEach((id) => { el[id] = document.getElementById(id); });

  function rTok() { try { return localStorage.getItem(TK) || ''; } catch { return ''; } }
  function sTok(t) { st.tok = t || ''; try { t ? localStorage.setItem(TK, t) : localStorage.removeItem(TK); } catch {} }
  function toast(m, tp = 'info') { const d = document.createElement('div'); d.className = 'toast toast-' + tp; d.textContent = String(m || ''); el.toastContainer.appendChild(d); setTimeout(() => d.remove(), 3200); }
  function alertBox(box, m) { box.textContent = m ? String(m) : ''; box.classList.toggle('hidden', !m); }
  function fUp(s) { const t = Math.max(0, Math.floor(+s || 0)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60; return h ? h + 'sa ' + m + 'dk ' + x + 'sn' : m ? m + 'dk ' + x + 'sn' : x + 'sn'; }
  function fTime(iso) { const d = new Date(iso); return isNaN(d.getTime()) ? '--:--:--' : d.toLocaleTimeString('tr-TR', { hour12: false }); }
  function cur() { return st.bots.find((b) => b.id === st.sel) || null; }
  function anch(b, s) { if (b) { b._ub = Math.max(0, Math.floor(+s || 0)); b._ua = Date.now(); } }
  function lUp(b) { return (!b || b.status !== 'online') ? 0 : (typeof b._ub === 'number' ? Math.max(0, b._ub + Math.floor((Date.now() - b._ua) / 1000)) : Math.max(0, Math.floor(+b.uptimeSeconds || 0))); }
  function lKey(e) { return (e.ts || '') + '|' + (e.level || '') + '|' + (e.text || ''); }

  async function api(url, opt = {}) {
    const h = Object.assign({}, opt.headers || {});
    if (opt.body !== undefined) h['Content-Type'] = 'application/json';
    if (st.tok) h.Authorization = 'Bearer ' + st.tok;
    const res = await fetch(url, { method: opt.method || 'GET', headers: h, body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined });
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 401 && !opt.noReset) { logout('Oturum süren doldu, tekrar giriş yap.'); throw Object.assign(new Error(data.error || 'Oturum geçersiz.'), { status: 401 }); }
    if (!res.ok) throw Object.assign(new Error(data.error || ('Hata (' + res.status + ')')), { status: res.status });
    return data;
  }

  function tab(mode) {
    const lg = mode === 'login';
    el.loginTab.classList.toggle('active', lg); el.loginTab.setAttribute('aria-selected', String(lg));
    el.registerTab.classList.toggle('active', !lg); el.registerTab.setAttribute('aria-selected', String(!lg));
    el.loginForm.classList.toggle('hidden', !lg); el.registerForm.classList.toggle('hidden', lg);
    alertBox(el.authError, '');
  }
  function showAuth(m = '') { el.appView.classList.add('hidden'); el.authView.classList.remove('hidden'); alertBox(el.authError, m); }
  function showApp() { el.authView.classList.add('hidden'); el.appView.classList.remove('hidden'); if (st.user) { el.userDisplayName.textContent = st.user.username; el.userRoleBadge.textContent = st.user.role || 'user'; } }
  function sStat(md, lb) { el.socketBadge.className = 'socket-status ' + md; el.socketBadge.textContent = lb; }
  function offSock() { if (st.sock) { st.sock.removeAllListeners(); st.sock.disconnect(); st.sock = null; } sStat('offline', 'Bağlantı yok'); }

  function onSock() {
    offSock();
    if (!st.tok || typeof window.io !== 'function') return sStat('offline', 'Canlı akış yok');
    sStat('connecting', 'Bağlanıyor...');
    const s = window.io({ auth: { token: st.tok }, transports: ['websocket', 'polling'] });
    s.on('connect', () => { sStat('online', 'Canlı bağlı'); loadBots(true).catch(() => {}); if (st.sel) loadLogs(st.sel, true).catch(() => {}); });
    s.on('disconnect', () => sStat('offline', 'Bağlantı koptu'));
    s.on('connect_error', (e) => { if (e && e.message === 'UNAUTHORIZED') return logout('Oturum doğrulanamadı.'); sStat('offline', 'Bağlantı hatası'); });
    s.on('bot:status', (p) => { const b = p && st.bots.find((x) => x.id === p.botId); if (!b) return; b.status = p.status || b.status; b.lastError = p.lastError || null; b.uptimeSeconds = p.uptimeSeconds || 0; anch(b, b.uptimeSeconds); if (b.status !== 'online') b.stats = {}; rSum(); rList(); if (st.sel === b.id) rDet(); });
    s.on('bot:telemetry', (p) => { const b = p && st.bots.find((x) => x.id === p.botId); if (!b) return; if (p.stats) b.stats = p.stats; if (typeof p.uptimeSeconds === 'number') { b.uptimeSeconds = p.uptimeSeconds; anch(b, p.uptimeSeconds); } if (st.sel === b.id) rTel(b); });
    s.on('bot:log', (p) => { if (!p || !p.botId || !p.entry) return; pushLog(p.botId, p.entry); if (st.sel === p.botId) rCon(); });
    st.sock = s;
  }

  function startT() { if (st.tmr) clearInterval(st.tmr); st.tmr = setInterval(() => { const b = cur(); if (b) el.telUptime.textContent = fUp(lUp(b)); }, 1000); }
  function stopT() { if (st.tmr) { clearInterval(st.tmr); st.tmr = null; } }
  function upsert(b) { anch(b, b.uptimeSeconds || 0); const i = st.bots.findIndex((x) => x.id === b.id); i === -1 ? st.bots.unshift(b) : (st.bots[i] = b); }
  function pushLog(id, e) { const a = st.logs.get(id) || [], k = lKey(e); if (!a.slice(-10).some((x) => lKey(x) === k)) a.push(e); if (a.length > MAX_L) a.splice(0, a.length - MAX_L); st.logs.set(id, a); }

  function rSum() {
    let on = 0, pn = 0;
    st.bots.forEach((b) => { if (b.status === 'online') on++; else if (PEND.has(b.status)) pn++; });
    el.statTotalBots.textContent = String(st.bots.length);
    el.statOnlineBots.textContent = String(on);
    el.statPendingBots.textContent = String(pn);
    el.statQuota.textContent = st.bots.length + ' / ' + st.max;
  }
  function rList() {
    el.botList.innerHTML = ''; el.botListEmpty.classList.toggle('hidden', st.bots.length > 0);
    st.bots.forEach((b) => {
      const btn = document.createElement('button'), s = ST_T[b.status] ? b.status : 'stopped';
      btn.type = 'button'; btn.className = 'bot-item' + (b.id === st.sel ? ' active' : '');
      btn.innerHTML = '<div class="bot-item-top"><span class="bot-item-name"></span><span class="status-badge"></span></div><div class="bot-item-meta"></div>';
      btn.querySelector('.bot-item-name').textContent = b.name;
      const bg = btn.querySelector('.status-badge'); bg.className = 'status-badge status-' + s; bg.textContent = ST_T[s];
      btn.querySelector('.bot-item-meta').textContent = b.mcUsername + ' · ' + b.host + ':' + b.port;
      btn.onclick = () => selBot(b.id); el.botList.appendChild(btn);
    });
  }
  function rTel(b) {
    const s = b.stats || {}, w = [];
    el.telHealth.textContent = typeof s.health === 'number' ? s.health + ' / 20' : '-';
    el.telFood.textContent = typeof s.food === 'number' ? s.food + ' / 20' : '-';
    el.telPing.textContent = typeof s.ping === 'number' ? s.ping + ' ms' : '-';
    el.telUptime.textContent = fUp(lUp(b));
    el.telPosition.textContent = (s.position && typeof s.position.x === 'number') ? (s.position.x + ', ' + s.position.y + ', ' + s.position.z) : '-';
    if (s.gameMode) w.push(s.gameMode);
    if (s.dimension) w.push(String(s.dimension).replace('minecraft:', ''));
    el.telWorld.textContent = w.length ? w.join(' / ') : '-';
  }
  function rCon() {
    const b = cur(); if (!b) return;
    const all = st.logs.get(b.id) || [], flt = el.logFilterSelect.value || 'all';
    const list = all.filter((e) => flt === 'all' ? true : flt === 'chat' ? (e.level === 'chat' || e.level === 'outgoing') : e.level === flt);
    el.logCountBadge.textContent = String(list.length);
    const stick = el.consoleOutput.scrollHeight - el.consoleOutput.scrollTop - el.consoleOutput.clientHeight < 60;
    el.consoleOutput.innerHTML = '';
    if (!list.length) { const em = document.createElement('div'); em.className = 'console-empty'; em.textContent = all.length ? 'Filtreye uygun kayıt yok.' : 'Henüz konsol kaydı yok.'; return el.consoleOutput.appendChild(em); }
    list.forEach((e) => {
      const lv = LV_T[e.level] ? e.level : 'system', row = document.createElement('div');
      row.className = 'log-line log-' + lv;
      row.innerHTML = '<span class="log-ts"></span><span class="log-level"></span><span class="log-text"></span>';
      row.children[0].textContent = fTime(e.ts); row.children[1].textContent = LV_T[lv]; row.children[2].textContent = e.text;
      el.consoleOutput.appendChild(row);
    });
    if (stick) el.consoleOutput.scrollTop = el.consoleOutput.scrollHeight;
  }
  function rDet() {
    const b = cur();
    el.noBotSelected.classList.toggle('hidden', !!b); el.botDetailContent.classList.toggle('hidden', !b);
    if (!b) return;
    const s = ST_T[b.status] ? b.status : 'stopped', act = ACT.has(b.status), on = b.status === 'online';
    el.detailBotName.textContent = b.name;
    el.detailStatusBadge.className = 'status-badge status-' + s; el.detailStatusBadge.textContent = ST_T[s];
    el.detailBotMeta.textContent = b.mcUsername + ' · ' + b.host + ':' + b.port + ' · ' + b.version + ' · ' + (b.authType === 'microsoft' ? 'Microsoft' : 'Offline') + ' · ' + (b.autoReconnect ? 'Oto-bağlan açık' : 'Oto-bağlan kapalı');
    el.startBtn.disabled = act; el.stopBtn.disabled = !act; el.restartBtn.disabled = !act;
    el.chatInput.disabled = !on; el.chatSendBtn.disabled = !on;
    el.chatInput.placeholder = on ? 'Mesaj veya /komut yaz...' : 'Bot çevrimiçi olmalı';
    alertBox(el.botErrorBox, b.lastError || ''); rTel(b); rCon();
  }

  async function loadLogs(id, force = false) {
    if (!id || (st.loaded.has(id) && !force)) return;
    const d = await api('/api/bots/' + encodeURIComponent(id) + '/logs?limit=150');
    const seen = new Set(), merged = [];
    (Array.isArray(d.logs) ? d.logs : []).concat(st.logs.get(id) || []).forEach((x) => { const k = lKey(x); if (!seen.has(k)) { seen.add(k); merged.push(x); } });
    if (merged.length > MAX_L) merged.splice(0, merged.length - MAX_L);
    st.logs.set(id, merged); st.loaded.add(id); if (st.sel === id) rCon();
  }
  function selBot(id) { st.sel = id; rList(); rDet(); loadLogs(id).catch((e) => { if (e.status !== 401) toast(e.message, 'error'); }); }
  async function loadBots(silent = false) {
    const d = await api('/api/bots');
    st.bots = Array.isArray(d.bots) ? d.bots : []; st.bots.forEach((b) => anch(b, b.uptimeSeconds || 0));
    st.max = +d.maxBots || st.max;
    if (st.sel && !st.bots.some((b) => b.id === st.sel)) st.sel = null;
    if (!st.sel && st.bots.length) st.sel = st.bots[0].id;
    rSum(); rList(); rDet(); if (st.sel) loadLogs(st.sel).catch(() => {}); if (!silent) toast('Liste güncellendi', 'success');
  }
  function openM(b = null) {
    alertBox(el.modalError, ''); el.modalTitle.textContent = b ? 'Botu Düzenle' : 'Yeni Bot Oluştur'; el.botForm.reset();
    el.botIdField.value = b ? b.id : ''; el.botNameField.value = b ? b.name : ''; el.botHostField.value = b ? b.host : '';
    el.botPortField.value = String((b && b.port) || 25565); el.botUsernameField.value = b ? b.mcUsername : '';
    el.botVersionField.value = (b && b.version) || 'auto'; el.botAuthTypeField.value = b && b.authType === 'microsoft' ? 'microsoft' : 'offline';
    el.botAutoReconnectField.checked = b ? !!b.autoReconnect : true;
    el.botUsernameField.placeholder = el.botAuthTypeField.value === 'microsoft' ? 'ornek@outlook.com' : 'HypeBot01';
    el.botModal.classList.remove('hidden'); el.botNameField.focus();
  }
  function closeM() { el.botModal.classList.add('hidden'); alertBox(el.modalError, ''); }
  async function act(a) {
    const b = cur(); if (!b) return; el.startBtn.disabled = el.stopBtn.disabled = el.restartBtn.disabled = true;
    try { const d = await api('/api/bots/' + encodeURIComponent(b.id) + '/' + a, { method: 'POST' }); if (d.bot) upsert(d.bot); rSum(); rList(); rDet(); toast(a === 'start' ? 'Bot başlatıldı' : a === 'stop' ? 'Bot durduruldu' : 'Yeniden başlatıldı', a === 'start' ? 'success' : a === 'stop' ? 'info' : 'warn'); }
    catch (e) { if (e.status !== 401) toast(e.message, 'error'); rDet(); }
  }
  async function delBot() {
    const b = cur(); if (!b || !confirm('"' + b.name + '" silinsin mi?')) return;
    try { await api('/api/bots/' + encodeURIComponent(b.id), { method: 'DELETE' }); st.bots = st.bots.filter((x) => x.id !== b.id); st.logs.delete(b.id); st.loaded.delete(b.id); st.sel = st.bots[0] ? st.bots[0].id : null; rSum(); rList(); rDet(); if (st.sel) loadLogs(st.sel).catch(() => {}); toast('Bot silindi', 'info'); }
    catch (e) { if (e.status !== 401) toast(e.message, 'error'); }
  }
  async function chat(raw) {
    const b = cur(), m = String(raw || '').trim(); if (!b || b.status !== 'online' || !m) return; el.chatSendBtn.disabled = true;
    try {
      if (st.sock && st.sock.connected) {
        await new Promise((res, rej) => { let ok = false; const tm = setTimeout(() => { if (!ok) { ok = true; rej(new Error('Zaman aşımı.')); } }, 8000); st.sock.emit('bot:chat', { botId: b.id, message: m }, (r) => { if (ok) return; ok = true; clearTimeout(tm); (r && r.ok) ? res(r) : rej(new Error((r && r.error) || 'Gönderilemedi.')); }); });
      } else { await api('/api/bots/' + encodeURIComponent(b.id) + '/chat', { method: 'POST', body: { message: m } }); }
      el.chatInput.value = '';
    } catch (e) { if (e.status !== 401) toast(e.message, 'error'); }
    finally { const c = cur(); el.chatSendBtn.disabled = !c || c.status !== 'online'; el.chatInput.focus(); }
  }
  async function enter(d) { sTok(d.token); st.user = d.user; st.max = +d.user.maxBots || 3; showApp(); await loadBots(true); onSock(); startT(); }
  function logout(m = '') { sTok(''); st.user = null; st.bots = []; st.sel = null; st.logs.clear(); st.loaded.clear(); stopT(); offSock(); closeM(); showAuth(m); }
  async function boot() { if (!st.tok) return showAuth(); try { const me = await api('/api/auth/me', { noReset: true }); st.user = me.user; st.max = +me.user.maxBots || 3; showApp(); await loadBots(true); onSock(); startT(); } catch { logout(); } }

  el.loginTab.onclick = () => tab('login'); el.registerTab.onclick = () => tab('register');
  el.loginForm.onsubmit = async (e) => { e.preventDefault(); alertBox(el.authError, ''); el.loginSubmitBtn.disabled = true; try { const d = await api('/api/auth/login', { method: 'POST', noReset: true, body: { identifier: el.loginIdentifier.value.trim(), password: el.loginPassword.value } }); el.loginForm.reset(); await enter(d); toast('Hoş geldin, ' + d.user.username + '!', 'success'); } catch (err) { alertBox(el.authError, err.message); } finally { el.loginSubmitBtn.disabled = false; } };
  el.registerForm.onsubmit = async (e) => { e.preventDefault(); alertBox(el.authError, ''); el.registerSubmitBtn.disabled = true; try { const d = await api('/api/auth/register', { method: 'POST', noReset: true, body: { username: el.regUsername.value.trim(), email: el.regEmail.value.trim(), password: el.regPassword.value } }); el.registerForm.reset(); await enter(d); toast('Hesabın oluşturuldu!', 'success'); } catch (err) { alertBox(el.authError, err.message); } finally { el.registerSubmitBtn.disabled = false; } };
  el.logoutBtn.onclick = () => logout();
  el.refreshBtn.onclick = () => loadBots(false).catch((e) => { if (e.status !== 401) toast(e.message, 'error'); });
  el.newBotBtn.onclick = el.emptyCreateBtn.onclick = () => openM(null);
  el.editBtn.onclick = () => { const b = cur(); if (b) openM(b); };
  el.startBtn.onclick = () => act('start'); el.stopBtn.onclick = () => act('stop'); el.restartBtn.onclick = () => act('restart'); el.deleteBtn.onclick = delBot;
  el.logFilterSelect.onchange = rCon;
  el.clearLogsBtn.onclick = () => { if (st.sel) { st.logs.set(st.sel, []); rCon(); } };
  document.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { const b = cur(); if (!b || b.status !== 'online') return toast('Önce botu başlat.', 'warn'); chat(c.getAttribute('data-cmd') || ''); }; });
  el.chatForm.onsubmit = (e) => { e.preventDefault(); chat(el.chatInput.value); };
  el.botAuthTypeField.onchange = () => { el.botUsernameField.placeholder = el.botAuthTypeField.value === 'microsoft' ? 'ornek@outlook.com' : 'HypeBot01'; };
  el.closeModalBtn.onclick = el.cancelModalBtn.onclick = closeM;
  el.botModal.onclick = (e) => { if (e.target === el.botModal) closeM(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.botModal.classList.contains('hidden')) closeM(); });
  el.botForm.onsubmit = async (e) => {
    e.preventDefault(); alertBox(el.modalError, ''); el.saveBotBtn.disabled = true;
    const id = el.botIdField.value.trim();
    const body = { name: el.botNameField.value.trim(), host: el.botHostField.value.trim(), port: +el.botPortField.value, mcUsername: el.botUsernameField.value.trim(), version: el.botVersionField.value.trim() || 'auto', authType: el.botAuthTypeField.value, autoReconnect: el.botAutoReconnectField.checked };
    try { const d = await api(id ? '/api/bots/' + encodeURIComponent(id) : '/api/bots', { method: id ? 'PATCH' : 'POST', body }); if (d.bot) { upsert(d.bot); if (!id) st.sel = d.bot.id; } closeM(); rSum(); rList(); rDet(); toast(id ? (d.restartRequired ? 'Kaydedildi. Yeniden başlat.' : 'Güncellendi') : 'Bot oluşturuldu', d.restartRequired ? 'warn' : 'success'); }
    catch (err) { if (err.status !== 401) alertBox(el.modalError, err.message); }
    finally { el.saveBotBtn.disabled = false; }
  };
  boot();
})();
