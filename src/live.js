/* Live collaboration for Focus Writing: shared text (Yjs), connection handling and the sharing controls. */
window.FocusLive = A => {
  const { $, el } = A, KEYS = ['text', 'scratch'], LOCAL = 'local', REMOTE = 'remote';
  const { icon } = A;

  /* ---------- Screens ---------- */
  document.head.append(el('style', { textContent: `
#liveBar{display:flex;align-items:center;gap:6px;padding:0 var(--pad);height:40px;flex:none;border-top:1px solid var(--line);background:#fafbfc;font-size:13px;white-space:nowrap;overflow-x:auto}
#liveBar button{min-height:30px;padding:0 9px;font-size:13px;border-color:transparent;background:none}#liveBar button:hover{background:#edf0f4}#liveBar .end{margin-left:auto;color:var(--bad);font-weight:700}
#liveS{font-weight:700;margin-right:8px}#liveS::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:#d69a1c}
#liveS[data-s=LIVE]{color:var(--ok)}#liveS[data-s=LIVE]::before{background:#1f8a4c}#liveS[data-s="CONNECTION LOST"]{color:var(--bad)}#liveS[data-s="CONNECTION LOST"]::before{background:var(--bad)}
#sShare{min-height:30px;padding:0 10px;font-size:13px}
#people{width:min(560px,calc(100vw - 24px))}#people h3{font-size:14px;margin:18px 0 6px}
#people .url{display:flex;gap:8px}#people .url button{flex:none}#people .url input{font-size:14px}
#pList{list-style:none;margin:0;padding:0;border-top:1px solid var(--line)}
#pList li{display:grid;grid-template-columns:minmax(0,1fr) 108px 84px;gap:8px;align-items:center;min-height:48px;border-bottom:1px solid var(--line)}
#pList small{display:block;color:var(--mute);font-size:13px}#pList b{overflow-wrap:anywhere}
@media(max-width:700px){#liveBar{padding:0 8px;gap:0}#liveBar .owner,#liveBar .access{display:none}}@media(max-width:400px){#liveBar .copy span{display:none}#liveBar button{padding:0 6px}}
#join{max-width:460px}#join form{display:grid;gap:8px;margin-top:20px}#join .main{justify-self:start;margin-top:8px}` }));
  const bar = el('div', { id: 'liveBar', hidden: true }), st = el('span', { id: 'liveS' }), own = el('span', { className: 'owner hint' }), count = el('button', { type: 'button' }), copyB = el('button', { type: 'button', className: 'copy' }), notes = el('button', { type: 'button', id: 'sShare' }), noteT = el('span', { className: 'access hint' }), endB = el('button', { type: 'button', className: 'end', textContent: 'END SESSION' });
  st.setAttribute('role', 'status'); bar.append(st, count, copyB, own, noteT, endB); notes.hidden = true; $('hideS').before(notes); $('tBar').before(bar);
  const share = el('button', { id: 'share', type: 'button' }); share.title = 'Write together through a link'; share.setAttribute('aria-label', 'Share session'); share.append(icon('link'), el('span', { className: 't', textContent: 'SHARE SESSION' })); $('submit').before(share);
  const dlg = el('dialog', { id: 'people' }); document.body.append(dlg);
  const join = el('main', { id: 'v-join', className: 'page', hidden: true }); $('v-wait').after(join);

  /* ---------- State ---------- */
  const guest = location.pathname.startsWith('/session/') ? location.pathname.split('/')[2] : null;
  let L = null;
  const api = async (method, path, body, key, type) => {
    const r = await fetch(path, { method, body: type ? body : body && JSON.stringify(body), headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...(type ? { 'Content-Type': type } : {}) } });
    if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).error || 'The server did not answer.'), { code: r.status }); return r;
  };
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
  const un = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));

  /* ---------- Shared text ---------- */
  function makeDoc(k, saved) {
    const doc = new Y.Doc(), t = doc.getText('t'); if (saved) Y.applyUpdate(doc, saved, REMOTE);
    const d = { doc, t, shown: t.toString(), undo: new Y.UndoManager(t, { trackedOrigins: new Set([LOCAL]), captureTimeout: 600 }), dirty: false };
    doc.on('update', (u, origin) => { if (origin !== REMOTE) push(k, u); keep(k); });
    t.observe(e => { if (e.transaction.origin !== LOCAL) paint(k, e.delta); });
    const b = () => { if (k === 'text') { $('undo').disabled = !d.undo.undoStack.length; $('redo').disabled = !d.undo.redoStack.length; } }; for (const n of ['stack-item-added', 'stack-item-popped', 'stack-cleared']) d.undo.on(n, b); d.b = b; return d;
  }
  /* Someone else's change (or an undo): update the box and keep this person's cursor where it was. */
  function paint(k, delta) {
    const n = $(k), d = L.docs[k]; let v = d.shown, s = n.selectionStart, e = n.selectionEnd, i = 0;
    const mv = (p, len) => p > i ? p + len : p, cut = (p, len) => p > i ? Math.max(i, p - len) : p;
    for (const o of delta) { if (o.retain) i += o.retain; else if (o.insert) { const x = String(o.insert); v = v.slice(0, i) + x + v.slice(i); s = mv(s, x.length); e = mv(e, x.length); i += x.length; } else if (o.delete) { v = v.slice(0, i) + v.slice(i + o.delete); s = cut(s, o.delete); e = cut(e, o.delete); } }
    const full = d.t.toString(); d.shown = v === full ? v : full; const top = n.scrollTop; n.value = d.shown; if (document.activeElement === n) n.setSelectionRange(s, e); n.scrollTop = top; mine(k);
  }
  function mine(k) { if (!A.S) return; A.S[k] = L.docs[k].shown; A.words(); if (!L.guest) A.sess.touch(); }
  /* What the person just did, as the smallest change to the shared text. */
  function input(k, n) {
    const d = L?.docs[k]; if (!d) return; const a = d.shown, b = n.value; if (a === b) return; const low = c => c >= 0xDC00 && c <= 0xDFFF;
    let z = 0, max = Math.min(a.length, b.length - Math.min(n.selectionEnd, b.length)); while (z < max && a[a.length - 1 - z] === b[b.length - 1 - z]) z++;
    let p = 0; max = Math.min(a.length, b.length) - z; while (p < max && a[p] === b[p]) p++;
    if (low(a.charCodeAt(p)) || low(b.charCodeAt(p))) p = Math.max(0, p - 1); if (z && (low(a.charCodeAt(a.length - z)) || low(b.charCodeAt(b.length - z)))) z--;
    d.shown = b; d.doc.transact(() => { if (a.length - z > p) d.t.delete(p, a.length - z - p); if (b.length - z > p) d.t.insert(p, b.slice(p, b.length - z)); }, LOCAL); L.edits++;
  }
  /* Offline copy, so a reload without a connection loses nothing. */
  async function keep(k) { const me = L; if (!me) return; const d = me.docs[k]; if (!d || me.over || me.sid === 'new') return; d.dirty = true; if (d.saving) return; d.saving = true;
    while (d.dirty && !me.over) { d.dirty = false; try { await A.tx(['kv'], 'readwrite', s => s('kv').put(Y.encodeStateAsUpdate(d.doc), `yd:${me.sid}:${k}`)); } catch { break; } } d.saving = false; if (me.over) forget(me.sid); }
  const forget = sid => A.tx(['kv'], 'readwrite', s => KEYS.forEach(k => s('kv').delete(`yd:${sid}:${k}`))).catch(() => {});
  const stored = (sid, k) => A.get('kv', `yd:${sid}:${k}`).catch(() => null);
  const badge = (s, t) => { if ($('status').textContent !== t) { $('status').dataset.s = s; $('status').textContent = t; } };
  function push(k, u) { L.owed[k] = true; if (L.on) { L.ws.send(JSON.stringify({ t: 'u', k, u: b64(u), n: ++L.sent })); badge('saving', 'Saving…'); } else if (!L.starting) badge('saving', 'Saved on this device'); }
  const can = k => !L || L.role === 'owner' || L.role === 'editor' && (k === 'text' || L.notesOpen);

  /* Hold incoming text while an input method (such as Vietnamese Telex) is composing a character. */
  let comp = false, held = [];
  for (const k of KEYS) { $(k).addEventListener('compositionstart', () => comp = true); $(k).addEventListener('compositionend', () => setTimeout(() => { comp = false; const h = held; held = []; h.forEach(hear); })); }

  /* ---------- Connection ---------- */
  function status(s) { if (!L) return; L.status = s; if (st.dataset.s !== s) { st.dataset.s = s; st.textContent = s; draw(); } }
  function connect() {
    if (!L || L.over) return; const me = L; clearTimeout(L.retry); try { L.ws?.close(); } catch {}
    const ws = L.ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws'); L.heard = L.tried = performance.now();
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', key: L.key }));
    ws.onmessage = e => { if (L !== me || me.ws !== ws) return; me.heard = performance.now(); const m = JSON.parse(e.data); if (comp && ['u', 'init', 'open', 'denied'].includes(m.t)) held.push(m); else if (comp && m.t === 'chk') clock(m); else hear(m); };
    ws.onclose = () => { if (L === me && me.ws === ws) down(); };
  }
  function down() {
    if (L.over) return; L.on = false; held = []; if (L.lostAt === null) L.lostAt = performance.now(); status(L.met ? 'RECONNECTING' : 'CONNECTING');
    clearTimeout(L.retry); L.retry = setTimeout(connect, Math.min(5000, 400 * 2 ** L.fails++) + Math.random() * 300);
  }
  addEventListener('online', () => L && !L.on && !L.over && connect());
  let last = 0;
  function beat() {
    if (!L || L.over || L.starting) return; const t = performance.now(); if (t - last < 950) return; last = t;
    if (L.on) { if (t - L.heard > 5000) { const w = L.ws; L.ws = null; try { w.close(); } catch {} return down(); }
      if (!comp) { const h = {}; for (const k of KEYS) if (L.docs[k]) h[k] = fnv(L.docs[k].shown); L.ws.send(JSON.stringify({ t: 'chk', at: t, h, idle: L.sent === L.acked })); } else L.ws.send(JSON.stringify({ t: 'chk', at: t })); }
    else { if (L.ws && L.ws.readyState === 0 && t - L.tried > 6000) { const w = L.ws; L.ws = null; w.close(); down(); } if (L.lostAt !== null && t - L.lostAt > 8000) status('CONNECTION LOST'); }
    if (L.timeUp && !L.guest && !L.on && A.S.clockStart + A.S.durationMs + A.S.pausedMs < A.base() && t - L.timeUp > 15000 && !L.offered) { L.offered = true; offerOwnCopy(); }
  }
  const fnv = t => { let n = 2166136261; for (let i = 0; i < t.length; i++) n = Math.imul(n ^ t.charCodeAt(i), 16777619); return t.length + ':' + (n >>> 0); };
  /* Server time, taken from the quickest recent answer. */
  function clock(m) { const t = performance.now(), rtt = t - m.at; if (L.rtt === undefined || rtt <= L.rtt + 5 || t - L.rttAt > 30000) { L.rtt = rtt; L.rttAt = t; A.setSkew(Math.round(m.now + rtt / 2 - A.base())); } }
  const apply = (k, u) => Y.applyUpdate(L.docs[k].doc, un(u), REMOTE);
  const catchUp = x => { if (!can(x.k)) return; const u = Y.encodeStateAsUpdate(L.docs[x.k].doc, un(x.sv)); if (u.length > 2 || L.owed[x.k]) L.ws.send(JSON.stringify({ t: 'u', k: x.k, u: b64(u), n: ++L.sent })); };

  function hear(m) {
    if (!L || L.over) return;
    if (m.t === 'init') return start(m);
    if (m.t === 'u') { if (L.docs[m.k]) apply(m.k, m.u); }
    else if (m.t === 'ack') { L.acked = Math.max(L.acked, m.n); if (L.acked === L.sent) { L.owed = {}; badge('saved', 'Saved'); } }
    else if (m.t === 'chk') { clock(m); if (L.sent === L.acked) for (const x of m.fix) if (L.docs[x.k]) { apply(x.k, x.u); catchUp(x); } }
    else if (m.t === 'state') take(m.state);
    else if (m.t === 'link') { L.token = m.token; saveOwner(); if (m.kicked) say('The person was removed and the old link was replaced, so it no longer works.'); draw(); }
    else if (m.t === 'denied') { L.acked = Math.max(L.acked, m.n); refuse(m); }
    else if (m.t === 'open') { L.notesOpen = true; swapDoc('scratch', m.u); lay(); }
    else if (m.t === 'shut') { L.notesOpen = false; swapDoc('scratch', null); forgetNotes(); lay(); }
    else if (m.t === 'final') finish(m.record);
    else if (m.t === 'short') { L.wantSubmit = null; L.timeUp = 0; A.thaw(); say('Not submitted: the shared text is below the minimum word count, or this task cannot be submitted early.'); }
    else if (m.t === 'bye') leave(m.why === 'removed' ? 'You were removed from this session.' : 'You no longer have access to this session.');
  }
  const forgetNotes = () => A.tx(['kv'], 'readwrite', s => s('kv').delete(`yd:${L.sid}:scratch`)).catch(() => {});
  function swapDoc(k, u) { L.docs[k]?.doc.destroy(); L.docs[k] = u ? makeDoc(k, un(u)) : null; const v = u ? L.docs[k].shown : ''; $(k).value = v; if (A.S) A.S[k] = v; delete L.owed[k]; if (A.S) A.words(); if (k === 'text') L.docs.text.b(); }
  /* The server would not take a change (for example, the person became a viewer while offline). Show the shared version and offer theirs back. */
  function refuse(m) { const had = $(m.k).value; swapDoc(m.k, m.u || null); if (had && had !== $(m.k).value) { A.banner('Your last changes could not be added to the shared document. You can copy your version.', true); L.lost = had; } }
  $('bannerCopy').addEventListener('click', e => { if (L?.lost) { e.stopImmediatePropagation(); A.copy(L.lost, $('bannerCopy')); } }, true);

  async function start(m) {
    const me = L; L.role = m.state.role; L.pid = m.pid; L.notesOpen = L.role === 'owner' || m.state.scratchShared; A.setSkew(m.state.now - A.base()); L.rtt = undefined;
    const first = !A.S || L.guest && !L.met; if (L.guest && !L.docs.scratch && L.notesOpen) L.docs.scratch = makeDoc('scratch');
    if (L.guest && !L.notesOpen && L.docs.scratch) { swapDoc('scratch', null); forgetNotes(); }
    if (first) A.S = { ...m.task, guest: true, shared: { role: L.role }, reminded: (m.task.reminders || []).filter(x => remain(m.state) - (m.task.checkMs || 0) < x * 60000 - 15000), text: '', scratch: '', scratchOpen: false, questionOpen: !!(m.task.question.trim() || m.task.images.length), rev: 1 };
    else Object.assign(A.S, m.task);
    L.on = true; L.met = true; L.fails = 0; L.lostAt = null; L.starting = false; L.sent = L.acked = 0;
    for (const x of m.docs) if (L.docs[x.k]) { apply(x.k, x.u); if (can(x.k)) catchUp(x); else if (Y.encodeStateAsUpdate(L.docs[x.k].doc, un(x.sv)).length > 2) refuse(x); }
    for (const k of KEYS) A.S[k] = L.docs[k]?.shown || ''; if (L.sent === L.acked) badge('saved', 'Saved');
    take(m.state, true); status('LIVE'); if (first) { join.hidden = true; await A.openWriting(); if (L === me && L.role === 'viewer') $('text').blur(); } L?.docs.text.b(); lay();
    if (L === me && L.wantSubmit) L.ws.send(JSON.stringify({ t: L.wantSubmit }));      // confirmed just as the connection dropped
  }
  const remain = s => s.clockStart + s.durationMs + s.pausedMs - (s.pausedAt || s.now);
  function take(s) {
    const was = L.role; L.role = s.role; L.people = s.people; L.count = s.count; L.owner = s.owner; L.shareNotes = s.scratchShared; L.hasLink = s.hasLink;
    if (A.S.startedAt !== s.startedAt) A.S.reminded = [];
    for (const k of ['startedAt', 'resets', 'clockStart', 'durationMs', 'pausedMs', 'pausedAllMs', 'pausedAt', 'pauseBegan']) A.S[k] = s[k];
    if (was !== s.role && L.guest && L.met) say(s.role === 'viewer' ? 'The owner changed your access to viewing only.' : 'The owner gave you editing access.');
    if (L.timeUp && remain(s) > 0) { L.timeUp = 0; } lay(); if (!L.guest) A.sess.touch(); A.tick();
  }
  const lay = () => { A.lockState(); A.panes(); draw(); };
  const say = t => { A.warn(t); if (dlg.open) $('pNote').textContent = t; };

  /* ---------- Owner: turn the running session into a shared one ---------- */
  share.onclick = async () => {
    if (L || !A.S || share.disabled) return; const S = A.S; share.disabled = true; share.lastChild.textContent = 'SHARING…'; let made;
    try {
      const { shared, text, scratch, ...meta } = S, docs = {};
      L = { sid: 'new', role: 'owner', docs, owed: {}, sent: 0, acked: 0, edits: 0, fails: 0, lostAt: null, starting: true, over: false };
      for (const k of KEYS) { docs[k] = makeDoc(k); if (S[k]) { docs[k].shown = S[k]; docs[k].doc.transact(() => docs[k].t.insert(0, S[k]), LOCAL); } docs[k].undo.clear(); }
      const now = A.base(); made = await (await api('POST', '/api/sessions', { now, meta, text: b64(Y.encodeStateAsUpdate(docs.text.doc)), scratch: b64(Y.encodeStateAsUpdate(docs.scratch.doc)) })).json();
      for (const i of S.images) { const r = await A.get('images', i.id); if (r) await api('PUT', '/api/images/' + i.id, r.blob, made.key, r.blob.type); }
      if (A.S !== S) throw new Error('Time ran out before sharing began.');
      for (const k of KEYS) if ($(k).value !== docs[k].shown) input(k, $(k));       // typed while the link was being made
      L.sid = made.sid; L.key = made.key; L.token = made.token; S.shared = { sid: L.sid, key: L.key, token: L.token }; A.sess.touch(); KEYS.forEach(keep); own2(); connect(); status('CONNECTING'); lay(); openPeople();
    } catch (e) { L = null; if (made) api('DELETE', '/api/session', null, made.key).catch(() => {}); if (A.S) { A.S.shared = null; A.warn('Sharing did not start. ' + (e.message === 'Failed to fetch' ? 'The server could not be reached.' : e.message)); } }
    share.disabled = false; share.lastChild.textContent = 'SHARE SESSION'; draw();
  };
  const plain = el('span'), own2 = () => { A.sess.realBadge ||= A.sess.badge; A.sess.badge = plain; };
  const saveOwner = () => { if (!L.guest && A.S) { A.S.shared = { sid: L.sid, key: L.key, token: L.token }; A.sess.touch(); } };
  async function resume() {                                      // the owner reopened the app
    const s = A.S.shared; L = { ...s, role: 'owner', docs: {}, owed: {}, sent: 0, acked: 0, edits: 0, fails: 0, lostAt: performance.now(), over: false, notesOpen: true, people: [], count: 0, owner: A.S.name };
    for (const k of KEYS) { L.docs[k] = makeDoc(k, await stored(L.sid, k)); A.S[k] = L.docs[k].shown || A.S[k]; }
    own2(); if (A.S.pausedAt || A.S.clockStart + A.S.durationMs + A.S.pausedMs > A.base()) await A.openWriting(); else { A.go('write'); $('wTitle').textContent = A.S.title || 'Untitled task'; $('wName').textContent = A.S.name; $('text').value = A.S.text; $('scratch').value = A.S.scratch; A.panes(); expired(); }
    status('CONNECTING'); draw(); connect();
  }

  /* ---------- Participant: join by link ---------- */
  function joinPage(msg, form = true) {
    for (const m of document.querySelectorAll('main')) m.hidden = m !== join; $('nav').hidden = true;
    const box = el('div', { id: 'join' }, el('h1', { textContent: form ? 'Join shared writing session' : 'Session not available' })); join.replaceChildren(box); if (msg) box.append(el('p', { textContent: msg, className: form ? 'err' : '', style: 'margin-top:14px' }));
    if (!form) return box.append(el('p', { style: 'margin-top:20px' }, el('button', { className: 'main', textContent: 'Go to Focus Writing', onclick: () => location.href = '/' })));
    const name = el('input', { id: 'joinName', maxLength: 60, autocomplete: 'name' }), go = el('button', { className: 'main', textContent: 'Join session' }), f = el('form', {}, el('label', { htmlFor: 'joinName', textContent: 'Your name' }), name, go);
    f.onsubmit = async e => { e.preventDefault(); if (!name.value.trim()) return name.focus(); go.disabled = true; try { await enter(name.value); } catch (x) { if (x.code === 404) return joinPage(x.message, false); joinPage(x.code ? x.message : 'The server could not be reached. Check your connection and try again.'); $('joinName').value = name.value; } };
    box.append(f); name.focus();
  }
  const seat = 'fw-seat:' + guest, ls = { get: () => { try { return JSON.parse(localStorage.getItem(seat)); } catch {} }, set: v => { try { v ? localStorage.setItem(seat, JSON.stringify(v)) : localStorage.removeItem(seat); } catch {} } };
  async function enter(name) { const r = await (await api('POST', '/api/join', { token: guest, name })).json(); ls.set(r); await sit(r); }
  async function sit(r) {
    L = { ...r, guest: true, role: 'viewer', docs: {}, owed: {}, sent: 0, acked: 0, edits: 0, fails: 0, lostAt: null, over: false, people: [], count: 0 };
    for (const k of KEYS) { const u = await stored(r.sid, k); if (u || k === 'text') L.docs[k] = makeDoc(k, u); }
    const pics = new Map(); A.images(id => { if (!pics.has(id)) pics.set(id, api('GET', '/api/images/' + id, null, r.key).then(x => x.blob()).catch(() => { pics.delete(id); return null; })); return pics.get(id); });
    status('CONNECTING'); join.replaceChildren(el('h1', { textContent: 'Connecting to the session…' })); connect();
  }
  function begin() { const r = ls.get(); A.S = null; A.go('wait'); if (r) sit(r).then(() => { for (const m of document.querySelectorAll('main')) m.hidden = m !== join; }); else joinPage(); }
  function leave(msg) { const sid = L.sid; L.over = true; try { L.ws.close(); } catch {} ls.set(null); forget(sid); L = null; A.S = null; for (const d of document.querySelectorAll('dialog[open]')) d.close(); $('text').value = $('scratch').value = ''; joinPage(msg, false); }

  /* ---------- End of the session ---------- */
  function expired() { if (!L || L.timeUp || L.over) return; L.timeUp = performance.now(); A.freeze('time is up'); badge('saving', 'Submitting…'); }
  async function finish(rec) {
    if (!L || L.over) return; if (rec.now) A.setSkew(rec.now - A.base()); const late = !L.on && L.edits && $('text').value !== rec.text ? $('text').value : ''; const own = !L.guest, sid = L.sid, me = L; L.over = true; try { L.ws.close(); } catch {} st.textContent = st.dataset.s = 'ENDED'; join.hidden = true; if (dlg.open) dlg.close();
    A.freeze(rec.submissionMethod === 'AUTOMATIC' ? 'time is up' : 'submitted');
    const mineToo = me.docs.text?.shown, differs = (Object.keys(me.owed).includes('text') || late) && mineToo !== rec.text;
    if (own) { for (;;) { try { await A.sess.stop(); await A.archiveOnce(rec); break; } catch { A.banner('The submission is safe on the server, but this browser could not store it yet. Retrying.'); await new Promise(r => setTimeout(r, 1000)); } } try { localStorage.removeItem('focus-writing-last'); } catch {} A.sess.badge = A.sess.realBadge; } else if (!(rec.examEndsAt > rec.now)) ls.set(null);
    forget(sid); A.banner(''); if (differs) { A.banner('Changes you made while disconnected arrived after the submission and are not part of it. You can copy your version.', true); $('bannerCopy').onclick = () => A.copy(mineToo, $('bannerCopy')); }
    bar.hidden = notes.hidden = true; share.hidden = !!guest; L = null; A.after(); A.completed(rec, !own);
  }
  async function offerOwnCopy() {
    const y = await A.ask('The server cannot be reached', 'Time is up. The shared submission will be collected when the connection returns. If it does not, you can store the version on this device instead.', 'Store this version', 'Keep waiting');
    if (!L || L.over) return; if (!y) { L.offered = false; L.timeUp = performance.now(); return; }
    if (L.on) return; const sid = L.sid; L.over = true; clearTimeout(L.retry); try { L.ws?.close(); } catch {} A.sess.badge = A.sess.realBadge; bar.hidden = notes.hidden = true; share.hidden = !!guest; L = null; await A.ownCopy(); forget(sid);
  }

  /* ---------- Sharing controls ---------- */
  const cmd = (t, x = {}) => { if (L?.on) L.ws.send(JSON.stringify({ t, ...x })); else say('Not connected. Try again when the status is LIVE.'); };
  const url = () => L?.token ? location.origin + '/session/' + L.token : '';
  copyB.setAttribute('aria-label', 'Copy link'); copyB.append(icon('link'), el('span', { textContent: 'COPY LINK' })); count.append(icon('people'), el('span'));
  copyB.onclick = () => copyLink(copyB.lastChild); count.onclick = () => openPeople();
  function copyLink(b) { if (!url()) return openPeople(); A.copy(url(), b); }
  notes.onclick = async () => { if (L.shareNotes || await A.ask('Share these notes?', 'Everyone in the session will see your private notes, and editors can change them.', 'Share notes')) cmd('scratch', { shared: !L.shareNotes }); };
  endB.onclick = async () => { if (L.guest) { if (await A.ask('Leave this session?', 'The session continues for everyone else.', 'Leave session')) location.href = '/'; return; }
    if (!L.on) return say('Not connected. The session can be ended when the status is LIVE.');
    if (await A.ask('End the shared session?', 'The writing is finalized as it is now and archived, the link stops working and everyone is disconnected.' + ($('count').className ? '' : ' It is below the minimum word count, so it will be marked INVALID.'), 'End session', 'Cancel') && L) submit(true); };
  function draw() {
    const on = !!L && !L.starting && !!A.S; share.hidden = on || !!guest; bar.hidden = !on || L.over; if (!on) { notes.hidden = true; return; } const mineS = !L.guest;
    own.textContent = 'Session owner: ' + (L.owner || A.S.name); count.lastChild.textContent = L.count === 1 ? '1 participant' : `${L.count || 0} participants`; count.setAttribute('aria-label', 'Participants: ' + (L.count || 0));
    copyB.hidden = !mineS; if (mineS) copyB.lastChild.dataset.t = copyB.lastChild.textContent = L.token ? 'COPY LINK' : 'CREATE LINK';
    notes.hidden = !mineS; notes.textContent = L.shareNotes ? 'SHARED' : 'PRIVATE'; notes.title = L.shareNotes ? 'Everyone in the session sees these notes. Press to make them private.' : 'Only you see these notes. Press to share them.'; notes.setAttribute('aria-pressed', !!L.shareNotes); noteT.hidden = mineS; noteT.textContent = `Your access: ${(L.role || '').toUpperCase()}. Notes: ${L.shareNotes ? 'SHARED' : 'PRIVATE'}`; endB.textContent = mineS ? 'END SESSION' : 'LEAVE'; if (dlg.open) panel();
  }
  function openPeople() { dlg.replaceChildren(); panel(); if (!dlg.open) dlg.showModal(); }
  function panel() {
    const mineS = !L.guest, note = $('pNote')?.textContent || ''; if (dlg.contains(document.activeElement) && document.activeElement.tagName === 'SELECT' && dlg.dataset.busy) return;
    const rows = (L.people || []).map(p => { const li = el('li', {}, el('div', {}, el('b', { textContent: p.name + (p.pid === L.pid ? ' (you)' : '') }), el('small', { textContent: p.on ? 'Connected' : 'Not connected' })));
      if (mineS && p.role !== 'owner') { const s = el('select', { onchange: () => cmd('role', { pid: p.pid, role: s.value }) }, el('option', { value: 'editor', textContent: 'Editor' }), el('option', { value: 'viewer', textContent: 'Viewer' })); s.value = p.role; s.setAttribute('aria-label', 'Access for ' + p.name);
        li.append(s, el('button', { textContent: 'Remove', onclick: async () => { if (await A.ask(`Remove ${p.name}?`, 'They are disconnected at once, and the link is replaced so they cannot use it again.', 'Remove')) cmd('kick', { pid: p.pid }); } })); }
      else li.append(el('span', { textContent: { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' }[p.role] }), el('span')); return li; });
    const link = !mineS ? [] : L.token ? (() => { const i = el('input', { readOnly: true, value: url(), id: 'shareUrl', onfocus: () => i.select() }); i.setAttribute('aria-label', 'Invitation link'); const c = el('button', { className: 'main', textContent: 'COPY LINK', onclick: () => A.copy(url(), c) });
      return [el('h3', { textContent: 'Invitation link' }), el('div', { className: 'url' }, i, c), el('p', { className: 'hint', style: 'margin-top:8px', textContent: 'Anyone with this link can join as an editor. You can change that for each person below.' }), el('div', { className: 'row', style: 'margin-top:10px' }, el('button', { id: 'linkNew', textContent: 'Replace link', onclick: () => cmd('newlink') }), el('button', { id: 'linkOff', textContent: 'Turn off link', onclick: () => cmd('revoke') }))]; })()
      : [el('h3', { textContent: 'Invitation link' }), el('p', { textContent: 'The link is off, so nobody new can join.' }), el('div', { className: 'row', style: 'margin-top:10px' }, el('button', { className: 'main', id: 'linkNew', textContent: 'Create new link', onclick: () => cmd('newlink') }))];
    dlg.replaceChildren(el('h2', { textContent: 'SHARED SESSION' }), el('p', { textContent: `Session owner: ${L.owner || A.S.name}. Connected participants: ${L.count || 0}. Status: ${L.status}.` }), ...link, el('h3', { textContent: 'Participants' }), el('ul', { id: 'pList' }, ...rows), el('p', { id: 'pNote', className: 'hint', style: 'margin-top:12px', textContent: note }), el('div', { className: 'row' }, el('button', { textContent: 'Close', onclick: () => dlg.close() })));
  }
  function submit(end) { if (ready()) { L.wantSubmit = end === true ? 'end' : 'submit'; L.ws.send(JSON.stringify({ t: L.wantSubmit })); A.freeze('submitting'); badge('saving', 'Submitting…'); L.timeUp = performance.now(); } }
  function ready() { if (L.on) return true; say('Not connected, so an older version could be submitted. Try again when the status is LIVE. The time limit still applies.'); return false; }

  return { guest: !!guest, join: begin, resume, input, beat, expired, submit, ready, can, sees: () => !L || !L.guest || !!L.notesOpen, timer: (t, x) => cmd(t, x), undo(k, d) { const x = L.docs[k]; if ($(k).readOnly || !x) return; d < 0 ? x.undo.undo() : x.undo.redo(); $(k).focus(); },
    drop() { if (L) { L.over = true; clearTimeout(L.retry); try { L.ws?.close(); } catch {} L = null; } } };
};
