// Focus Writing, live edition. One Node process: serves the app, keeps the shared documents,
// runs the shared countdown and is the only place that can finalize a shared submission.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), WEB = process.env.WEB_DIR || path.join(HERE, '../dist/web');
const PORT = Number(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || path.join(HERE, '../data');
const KEEP_DAYS = Number(process.env.KEEP_DAYS || 90);          // finished sessions are erased from the server after this
const TRUST_PROXY = process.env.TRUST_PROXY === '1';            // set only when a hosting proxy sits in front
const MIN = 60000, MB = 1048576, MAX_IMG = 15 * MB, MAX_IMGS = 20, MAX_DOC = 4 * MB, MAX_PEOPLE = 50, GRACE = 400;

/* ---------- Database ---------- */
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'focus.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
db.exec(fs.readFileSync(path.join(HERE, 'schema.sql'), 'utf8'));
const q = Object.fromEntries(Object.entries({
  add: 'INSERT INTO sessions(sid,status,link,meta,main,scratch,updated) VALUES(?,?,?,?,?,?,?)', load: 'SELECT * FROM sessions WHERE sid=?', byLink: "SELECT sid FROM sessions WHERE link=? AND status='live'",
  save: 'UPDATE sessions SET meta=?, main=?, scratch=?, updated=? WHERE sid=?', link: 'UPDATE sessions SET link=? WHERE sid=?', status: 'UPDATE sessions SET status=? WHERE sid=?',
  done: "UPDATE sessions SET status='final', link=NULL, meta=?, main=?, scratch=?, record=?, updated=? WHERE sid=? AND status='live'", drop: 'DELETE FROM sessions WHERE sid=?',
  live: "SELECT sid FROM sessions WHERE status='live'", stale: "DELETE FROM sessions WHERE (status='final' AND updated<?) OR (status='preparing' AND updated<?)",
  addP: 'INSERT INTO people VALUES(?,?,?,?,?,?)', byKey: 'SELECT * FROM people WHERE key=?', people: 'SELECT pid,name,role FROM people WHERE sid=? ORDER BY joined', role: "UPDATE people SET role=? WHERE pid=? AND sid=? AND role<>'owner'", kick: "DELETE FROM people WHERE pid=? AND sid=? AND role<>'owner'",
  putImg: 'INSERT OR REPLACE INTO images VALUES(?,?,?,?)', img: 'SELECT type,body FROM images WHERE sid=? AND id=?', nImg: 'SELECT COUNT(*) n FROM images WHERE sid=?',
  addV: 'INSERT INTO versions VALUES(?,?,?)', versions: 'SELECT at,text FROM versions WHERE sid=? ORDER BY at', trimV: 'DELETE FROM versions WHERE sid=? AND at NOT IN (SELECT at FROM versions WHERE sid=? ORDER BY at DESC LIMIT 60)',
}).map(([k, v]) => [k, db.prepare(v)]));
const atomic = f => { db.exec('BEGIN IMMEDIATE'); try { const v = f(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/* Links and keys are 192 random bits. Only their hashes are stored. */
const secret = () => crypto.randomBytes(24).toString('base64url');
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const b64 = u => Buffer.from(u).toString('base64');
const unb64 = t => { if (typeof t !== 'string') throw new Error('bad data'); return new Uint8Array(Buffer.from(t, 'base64')); };
const cleanName = n => String(n ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 60);

/* ---------- Word rules: the same as in the app ---------- */
export const countWords = t => { let n = 0; for (const w of t.split(/[\s\u2014]+|--+/)) if (/[\p{L}\p{N}]/u.test(w)) n++; return n; };
const judge = (text, min, onTime) => { const wordCount = countWords(text), missingWords = Math.max(0, min - wordCount); return { wordCount, missingWords, onTime, validity: missingWords > 0 || !onTime ? 'INVALID' : 'VALID' }; };

/* ---------- One shared session ---------- */
const rooms = new Map();
class Room {
  constructor(row) {
    this.sid = row.sid; this.status = row.status; this.m = JSON.parse(row.meta); this.hasLink = !!row.link; this.record = row.record && JSON.parse(row.record);
    this.docs = { text: new Y.Doc(), scratch: new Y.Doc() }; Y.applyUpdate(this.docs.text, new Uint8Array(row.main)); Y.applyUpdate(this.docs.scratch, new Uint8Array(row.scratch));
    this.socks = new Set(); this.lastV = this.str('text'); this.lastVAt = Date.now(); this.arm();
  }
  str(k) { return this.docs[k].getText('t').toString(); }
  deadline() { return this.m.clockStart + this.m.durationMs + this.m.pausedMs; }
  draftEnd() { return this.m.clockStart + this.m.pausedMs + (this.m.draftMs || 0); }
  /* The time limit is enforced here, whether or not anyone is connected. The short grace lets keystrokes already on the wire land. */
  arm() { clearTimeout(this.t); if (this.status === 'live' && !this.m.pausedAt) this.t = setTimeout(() => this.finalize('AUTOMATIC'), Math.max(0, this.deadline() + GRACE - Date.now())); }
  touch() { this.dirty = true; this.saveT ||= setTimeout(() => this.save(), 300); }
  save() { clearTimeout(this.saveT); this.saveT = null; if (!this.dirty || this.status === 'final') return; this.dirty = false;
    try { q.save.run(JSON.stringify(this.m), Y.encodeStateAsUpdate(this.docs.text), Y.encodeStateAsUpdate(this.docs.scratch), Date.now(), this.sid); } catch (e) { console.error('save failed', e.message); this.touch(); }
    const t = this.str('text'); if (Date.now() - this.lastVAt > MIN && t !== this.lastV) this.version(t); }
  version(t) { this.lastV = t; this.lastVAt = Date.now(); q.addV.run(this.sid, this.lastVAt, t); q.trimV.run(this.sid, this.sid); }
  mayRead(role, k) { return k === 'text' || role === 'owner' || this.m.scratchShared; }
  /* Draft phase: only the notes can change. Final phase: only the writing. The margins cover clocks that differ slightly and changes already on the wire. */
  inPhase(k) { if (!this.m.draftMs) return true; const t = this.m.pausedAt || Date.now(); return k === 'text' ? t >= this.draftEnd() - 1000 : t <= this.draftEnd() + GRACE + 600; }
  mayWrite(role, k) { return this.inPhase(k) && this.status === 'live' && role !== 'viewer' && this.mayRead(role, k) && Date.now() <= this.deadline() + GRACE + (this.m.pausedAt ? Infinity : 0); }
  state(role) {
    const on = new Set([...this.socks].map(s => s.p.pid)), m = this.m;
    return { now: Date.now(), startedAt: m.startedAt, resets: m.resets || 0, clockStart: m.clockStart, durationMs: m.durationMs, pausedMs: m.pausedMs, pausedAllMs: m.pausedAllMs, pausedAt: m.pausedAt, pauseBegan: m.pauseBegan, scratchShared: m.scratchShared, owner: m.name, count: on.size, role,
      ...(role === 'owner' ? { hasLink: this.hasLink } : {}), people: q.people.all(this.sid).map(p => ({ ...p, on: on.has(p.pid) })).filter(p => role === 'owner' || p.on) };
  }
  tell() { for (const s of this.socks) send(s, { t: 'state', state: this.state(s.p.role) }); }
  sync(role, k) { return { k, u: b64(Y.encodeStateAsUpdate(this.docs[k])), sv: b64(Y.encodeStateVector(this.docs[k])) }; }
  newLink() { const token = secret(); q.link.run(hash(token), this.sid); this.hasLink = true; return token; }
  /* Runs to completion without yielding and flips the row from live to final once, so a second call can never store a second submission. */
  finalize(method) {
    if (this.status !== 'live') return; const at = Date.now(), m = this.m, end = this.deadline(), examEndsAt = m.pausedAt ? at + this.deadline() - m.pausedAt : this.deadline(); clearTimeout(this.t);
    if (m.pausedAt) m.pausedAllMs += at - m.pauseBegan; const over = !m.pausedAt && at >= end, text = this.str('text'), people = q.people.all(this.sid);
    const rec = { id: m.id, status: 'submitted', name: m.name, title: m.title, mode: m.mode, question: m.question, images: m.images, createdAt: m.createdAt, startedAt: m.startedAt, durationMs: m.durationMs, minWords: m.minWords, maxWords: m.maxWords, reminders: m.reminders, draftMs: m.draftMs || 0, checkMs: m.checkMs || 0, ...(m.resets ? { resets: m.resets } : {}), earlyOk: m.earlyOk, examEndsAt, text, scratch: this.str('scratch'),
      ...(m.minWords ? judge(text, m.minWords, true) : { wordCount: countWords(text) }), submittedAt: at, deadlineAt: m.startedAt + m.durationMs, submissionMethod: over ? 'AUTOMATIC' : method, whileClosed: over && at - end > 10000,
      writingMs: (m.pausedAt ? at : Math.min(at, end)) - m.startedAt - m.pausedAllMs, people: people.filter(p => p.role !== 'owner').map(p => ({ name: p.name, role: p.role })) };
    try { atomic(() => { if (text !== this.lastV || !q.versions.all(this.sid).length) q.addV.run(this.sid, at, text); rec.history = q.versions.all(this.sid);
      if (!q.done.run(JSON.stringify(m), Y.encodeStateAsUpdate(this.docs.text), Y.encodeStateAsUpdate(this.docs.scratch), JSON.stringify(rec), at, this.sid).changes) throw new Error('already final'); }); }
    catch (e) { console.error('finalize failed', e.message); if (m.pausedAt) m.pausedAllMs -= at - m.pauseBegan; this.t = setTimeout(() => this.finalize(method), 1000); return; }
    this.status = 'final'; this.hasLink = false; this.record = rec;
    for (const s of this.socks) { send(s, { t: 'final', record: this.recordFor(s.p.role) }); setTimeout(() => s.close(1000), 1500); }
  }
  /* Participants see the outcome. The archived submission, notes and history go to the owner only. */
  recordFor(role) { const now = Date.now(); if (role === 'owner') return { ...this.record, now }; const { scratch, history, people, ...r } = this.record; return { ...r, now }; }
  /* After submission, participants may keep reading until the examination officially ends. */
  reviewing() { return this.status === 'final' && Date.now() < this.record.examEndsAt; }
}
function room(sid) { let r = rooms.get(sid); if (!r) { const row = q.load.get(sid); if (!row) return null; rooms.set(sid, r = new Room(row)); } return r; }
const send = (s, m) => { if (s.readyState === 1) s.send(JSON.stringify(m)); };

/* ---------- HTTP ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const files = Object.fromEntries(fs.readdirSync(WEB).filter(f => TYPES[path.extname(f)]).map(f => ['/' + f, [fs.readFileSync(path.join(WEB, f)), TYPES[path.extname(f)]]]));
const page = String(files['/index.html'][0]), inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`).join(' ');
const SAFE = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store',
  'Content-Security-Policy': `default-src 'none'; script-src 'self' ${inline}; style-src 'unsafe-inline'; img-src 'self' blob: data:; manifest-src 'self'; connect-src 'self' ws: wss:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` };
const ip = req => TRUST_PROXY && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',').pop().trim() : req.socket.remoteAddress;
const hits = new Map(); setInterval(() => hits.clear(), MIN).unref();
const tooMany = (req, kind, max) => { const k = kind + ip(req), n = (hits.get(k) || 0) + 1; hits.set(k, n); return n > max; };
const body = (req, max) => new Promise((ok, no) => { const a = []; let n = 0; req.on('data', c => { n += c.length; if (n > max) { no(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else a.push(c); }); req.on('end', () => ok(Buffer.concat(a))); req.on('error', no); });
const who = req => { const k = /^Bearer (.{20,60})$/.exec(req.headers.authorization || ''); return k && q.byKey.get(hash(k[1])); };
const fail = (code, msg) => Object.assign(new Error(msg), { code, open: true });
const int = (v, lo, hi) => { if (!Number.isSafeInteger(v) || v < lo || v > hi) throw fail(400, 'bad number'); return v; };

const api = {
  /* The owner turns the running local session into a shared one. All times move onto this server's clock. */
  async create(req) {
    if (tooMany(req, 'c', 20)) throw fail(429, 'Too many new sessions. Wait a minute.');
    const b = JSON.parse(await body(req, 12 * MB)), m = b.meta, now = Date.now(), shift = now - int(b.now, 1, 1e14), t = v => Math.round(int(v, 1, 1e14) + shift);
    const name = cleanName(m.name); if (!name) throw fail(400, 'bad name');
    const images = (m.images || []).slice(0, MAX_IMGS).map(i => ({ id: String(i.id).slice(0, 60), name: String(i.name).slice(0, 200) }));
    const meta = { id: String(m.id).slice(0, 60), name, title: String(m.title || '').slice(0, 200), mode: m.mode === 'practice' ? 'practice' : 'exam', question: String(m.question || '').slice(0, 2 * MB), images, createdAt: t(m.createdAt), startedAt: t(m.startedAt), durationMs: int(m.durationMs, 2 * MIN, 600 * MIN), draftMs: int(m.draftMs ?? 0, 0, m.durationMs - MIN), checkMs: int(m.checkMs ?? 0, 0, m.durationMs - (m.draftMs ?? 0) - MIN), resets: int(m.resets ?? 0, 0, 1000), earlyOk: m.earlyOk !== false, clockStart: t(m.clockStart),
      pausedMs: int(m.pausedMs, 0, 1e12), pausedAllMs: int(m.pausedAllMs, 0, 1e12), pausedAt: m.pausedAt ? t(m.pausedAt) : null, pauseBegan: m.pauseBegan ? t(m.pauseBegan) : null, minWords: m.minWords ? int(m.minWords, 1, 20000) : null, maxWords: m.maxWords ? int(m.maxWords, 1, 20000) : null,
      reminders: (m.reminders || []).filter(x => [10, 5, 1].includes(x)), scratchShared: false };
    if (meta.clockStart > now + 1000) throw fail(400, 'bad clock');
    if (!meta.pausedAt && meta.clockStart + meta.durationMs + meta.pausedMs <= now) throw fail(400, 'Time has already run out.');
    const main = unb64(b.text), scratch = unb64(b.scratch), sid = secret(), key = secret(), token = secret();
    for (const u of [main, scratch]) { if (u.length > MAX_DOC) throw fail(413, 'too large'); Y.applyUpdate(new Y.Doc(), u); }
    atomic(() => { q.add.run(sid, 'preparing', hash(token), JSON.stringify(meta), main, scratch, now); q.addP.run(secret(), sid, hash(key), name, 'owner', now); });
    return { sid, key, token };
  },
  async join(req) {
    if (tooMany(req, 'j', 120)) throw fail(429, 'Too many attempts. Wait a minute.');
    const b = JSON.parse(await body(req, 4096)), name = cleanName(b.name), row = typeof b.token === 'string' && q.byLink.get(hash(b.token));
    if (!row) throw fail(404, 'This invitation link is not valid. It may have been replaced, or the session may have ended.');
    if (!name) throw fail(400, 'Enter your name.');
    if (q.people.all(row.sid).length >= MAX_PEOPLE) throw fail(409, 'This session is full.');
    const key = secret(); q.addP.run(secret(), row.sid, hash(key), name, 'editor', Date.now()); room(row.sid).tell(); return { sid: row.sid, key };
  },
};
const server = http.createServer(async (req, res) => {
  const reply = (code, data, type = 'application/json') => { res.writeHead(code, { ...SAFE, 'Content-Type': type, ...(TRUST_PROXY ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}) }); res.end(type === 'application/json' ? JSON.stringify(data) : data); };
  try {
    const u = new URL(req.url, 'http://x'), p = u.pathname; let x;
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (p === '/' || /^\/session\/[\w-]{20,60}$/.test(p)) return reply(200, page, 'text/html; charset=utf-8');
      if (Object.hasOwn(files, p)) return reply(200, ...files[p]);
      if (p === '/healthz') return reply(200, { ok: true });
    }
    if (req.method === 'POST' && p === '/api/sessions') return reply(200, await api.create(req));
    if (req.method === 'POST' && p === '/api/join') return reply(200, await api.join(req));
    if ((x = /^\/api\/images\/([\w-]{1,60})$/.exec(p))) {
      const me = who(req); if (!me) throw fail(403, 'No access.'); const r = room(me.sid);
      if (req.method === 'GET') { const i = r.status !== 'final' || me.role === 'owner' || r.reviewing() ? q.img.get(me.sid, x[1]) : null; if (!i) throw fail(404, 'Not found.'); return reply(200, Buffer.from(i.body), i.type); }
      if (req.method === 'PUT') { const type = req.headers['content-type']; if (me.role !== 'owner' || r.status !== 'preparing' || !r.m.images.some(i => i.id === x[1])) throw fail(403, 'No access.'); if (!/^image\/(png|jpe?g|webp|gif)$/.test(type)) throw fail(415, 'Unsupported image.'); q.putImg.run(me.sid, x[1], type, await body(req, MAX_IMG)); return reply(200, { ok: true }); }
    }
    if (req.method === 'DELETE' && p === '/api/session') { const me = who(req); if (me?.role === 'owner' && room(me.sid).status === 'preparing') { rooms.delete(me.sid); q.drop.run(me.sid); } return reply(200, { ok: true }); }
    throw fail(404, 'Not found.');
  } catch (e) { if (!e.open && e.code !== 413) console.error(req.method, 'request failed:', e.message); if (!res.headersSent && !res.destroyed) reply(e.open || e.code === 413 ? e.code : 400, { error: e.open ? e.message : 'The request could not be processed.' }); }
});

/* ---------- Live connections: every message is checked against the role held here ---------- */
const wss = new WebSocketServer({ noServer: true, maxPayload: 6 * MB });
server.on('upgrade', (req, sock, head) => {
  let same = false; try { same = new URL(req.headers.origin).host === (TRUST_PROXY && req.headers['x-forwarded-host'] || req.headers.host); } catch {}
  if (req.url !== '/ws' || !same || tooMany(req, 'w', 600)) return sock.destroy(); wss.handleUpgrade(req, sock, head, s => connect(s));
});
const OWNER = {
  role(r, s, m) { if (['editor', 'viewer'].includes(m.role) && q.role.run(m.role, m.pid, r.sid).changes) for (const o of r.socks) if (o.p.pid === m.pid) o.p.role = m.role; r.tell(); },
  /* Removing someone also replaces the link, or they could walk straight back in with it. */
  kick(r, s, m) { if (!q.kick.run(m.pid, r.sid).changes) return; for (const o of [...r.socks]) if (o.p.pid === m.pid) { r.socks.delete(o); send(o, { t: 'bye', why: 'removed' }); o.close(4003); } if (r.hasLink) send(s, { t: 'link', token: r.newLink(), kicked: true }); r.tell(); },
  revoke(r, s) { q.link.run(null, r.sid); r.hasLink = false; send(s, { t: 'link', token: null }); r.tell(); },
  newlink(r, s) { send(s, { t: 'link', token: r.newLink() }); r.tell(); },
  scratch(r, s, m) { r.m.scratchShared = !!m.shared; r.touch(); r.tell(); for (const o of r.socks) if (o.p.role !== 'owner') send(o, r.m.scratchShared ? { t: 'open', ...r.sync(o.p.role, 'scratch') } : { t: 'shut' }); },
  pause(r) { const m = r.m; if (m.mode !== 'practice' || m.pausedAt || Date.now() >= r.deadline()) return; m.pausedAt = m.pauseBegan = Date.now(); r.arm(); r.touch(); r.tell(); },
  resume(r) { const m = r.m, n = Date.now(); if (!m.pausedAt) return; m.pausedMs += n - m.pausedAt; m.pausedAllMs += n - m.pauseBegan; m.pausedAt = m.pauseBegan = null; r.arm(); r.touch(); r.tell(); },
/* The owner is the teacher here. A reset is counted and shown in the submission. */
  reset(r, s, x) { const m = r.m, n = Date.now(); if (m.mode === 'practice' && !m.pausedAt && !x.clear) return; m.clockStart = n; m.pausedMs = 0; m.resets = (m.resets || 0) + 1;
    if (x.clear) { m.startedAt = n; m.pausedAllMs = 0; m.pausedAt = m.pauseBegan = null; for (const k of ['text', 'scratch']) { const d = r.docs[k], t = d.getText('t'); let u = null; const on = v => u = v; d.on('update', on); t.delete(0, t.length); d.off('update', on); if (u) for (const o of r.socks) if (r.mayRead(o.p.role, k)) send(o, { t: 'u', k, u: b64(u) }); } r.sums = null; }
    else if (m.pausedAt) m.pausedAt = n; r.arm(); r.touch(); r.tell(); },
  /* The word minimum and the time limit are checked here too, so changing the page cannot get around them. */
  submit(r, s) { const n = countWords(r.str('text')), m = r.m; if (!m.earlyOk || !r.inPhase('text') || m.minWords && n < m.minWords || !m.pausedAt && Date.now() > r.deadline() + GRACE) return send(s, { t: 'short' }); r.finalize('MANUAL'); },
  /* Ending a session is always possible, but too few words still means INVALID. */
  end(r) { r.finalize('MANUAL'); },
};
const sum = r => { const h = {}; for (const k of ['text', 'scratch']) { const t = r.str(k); let n = 2166136261; for (let i = 0; i < t.length; i++) n = Math.imul(n ^ t.charCodeAt(i), 16777619); h[k] = t.length + ':' + (n >>> 0); } return h; };
function connect(s) {
  let r = null, n = 0, tick = setInterval(() => { n = 0; if (Date.now() - s.seen > 20000) s.terminate(); }, 1000); s.seen = Date.now();
  const early = setTimeout(() => r || s.terminate(), 5000);
  s.on('error', () => {}); s.on('close', () => { clearInterval(tick); clearTimeout(early); if (r?.socks.delete(s)) { r.tell(); if (!r.socks.size) r.save(); } });
  s.on('message', raw => {
    s.seen = Date.now(); if (++n > 300) return s.close(4008);
    try {
      const m = JSON.parse(raw);
      if (!r) {
        const me = m.t === 'auth' && typeof m.key === 'string' && q.byKey.get(hash(m.key)); if (!me) { send(s, { t: 'bye', why: 'denied' }); return s.close(4001); }
        const x = room(me.sid); s.p = { pid: me.pid, role: me.role };
        if (x.status === 'preparing') { if (me.role !== 'owner') return s.close(4001); q.status.run('live', x.sid); x.status = 'live'; x.arm(); }
        if (x.status === 'final' && me.role !== 'owner' && !x.reviewing()) { send(s, { t: 'bye', why: 'ended' }); return s.close(1000); }
        if (x.status === 'final') { send(s, { t: 'final', record: x.recordFor(me.role) }); return s.close(1000); }
        r = x; r.socks.add(s); const M = r.m, seesNotes = r.mayRead(me.role, 'scratch');
        send(s, { t: 'init', pid: me.pid, state: r.state(me.role), docs: [r.sync(me.role, 'text'), ...(seesNotes ? [r.sync(me.role, 'scratch')] : [])],
          task: { id: M.id, name: M.name, title: M.title, mode: M.mode, question: M.question, images: M.images, createdAt: M.createdAt, startedAt: M.startedAt, minWords: M.minWords, maxWords: M.maxWords, reminders: M.reminders, draftMs: M.draftMs || 0, checkMs: M.checkMs || 0, earlyOk: M.earlyOk } });
        return r.tell();
      }
      if (!r.socks.has(s) || r.status !== 'live') return; const role = s.p.role;
      if (m.t === 'u') {
        const k = m.k === 'scratch' ? 'scratch' : 'text';
        if (!r.mayWrite(role, k)) return send(s, { t: 'denied', n: m.n, k, ...(r.mayRead(role, k) ? r.sync(role, k) : {}) });
        const u = unb64(m.u), d = r.docs[k]; if (u.length > MAX_DOC || Y.encodeStateAsUpdate(d).length + u.length > MAX_DOC * 2) return send(s, { t: 'denied', n: m.n, k, ...r.sync(role, k) });
        let out = null; const on = x => out = x; d.on('update', on); try { Y.applyUpdate(d, u); } finally { d.off('update', on); }
        if (out) { r.sums = null; r.touch(); const msg = { t: 'u', k, u: b64(out) }; for (const o of r.socks) if (o !== s && r.mayRead(o.p.role, k)) send(o, msg); }
        return send(s, { t: 'ack', n: m.n });
      }
      /* The once-a-second checkpoint: compares what this person has with what the server has and repairs any difference. */
      if (m.t === 'chk') { const h = r.sums ||= sum(r), fix = ['text', 'scratch'].filter(k => r.mayRead(role, k) && m.h?.[k] !== undefined && m.h[k] !== h[k] && m.idle); return send(s, { t: 'chk', now: Date.now(), at: m.at, fix: fix.map(k => r.sync(role, k)) }); }
      if (role === 'owner' && Object.hasOwn(OWNER, m.t)) OWNER[m.t](r, s, m);
    } catch (e) { console.error('message failed:', e.message); s.close(4000); }
  });
}

/* ---------- Start, tidy up, stop ---------- */
for (const { sid } of q.live.all()) room(sid);                  // re-arms every running countdown, and finalizes any that ran out while the server was down
const tidy = () => { q.stale.run(Date.now() - KEEP_DAYS * 864e5, Date.now() - 10 * MIN); for (const [sid, r] of rooms) if (!r.socks.size && r.status !== 'live') rooms.delete(sid); };
tidy(); setInterval(tidy, 5 * MIN).unref();
const stop = () => { for (const r of rooms.values()) r.save(); db.close(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
server.listen(PORT, () => console.log(`Focus Writing is running at http://localhost:${PORT}`));
