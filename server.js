'use strict';
// Plan de charge : petit serveur sans dépendance (Node >= 22.13, SQLite intégré).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, ''); // ex. /plandecharge
const APP_USER = process.env.APP_USER || 'equipe';
const APP_PASSWORD = process.env.APP_PASSWORD || '';
const ALLOW_NO_AUTH = process.env.ALLOW_NO_AUTH === '1';

if (!APP_PASSWORD && !ALLOW_NO_AUTH) {
  console.error('APP_PASSWORD manquant : définissez-le dans .env (ou ALLOW_NO_AUTH=1 pour un test local).');
  process.exit(1);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'plandecharge.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS entities (
    kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY (kind, id));
  CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
  INSERT OR IGNORE INTO meta (k, v) VALUES ('rev', 0);
`);
const qAll = db.prepare('SELECT kind, id, data FROM entities');
const qRev = db.prepare("SELECT v FROM meta WHERE k = 'rev'");
const qBump = db.prepare("UPDATE meta SET v = v + 1 WHERE k = 'rev'");
const qPut = db.prepare(`INSERT INTO entities (kind, id, data, updated_at) VALUES (?, ?, ?, ?)
  ON CONFLICT(kind, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`);
const qDel = db.prepare('DELETE FROM entities WHERE kind = ? AND id = ?');
const rev = () => qRev.get().v;

const KINDS = { membres: 'm', applications: 'a' };
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_BODY = 512 * 1024;
const INDEX = path.join(__dirname, 'index.html');

const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const EXPECTED = sha(`${APP_USER}:${APP_PASSWORD}`);
function authorized(req) {
  if (ALLOW_NO_AUTH && !APP_PASSWORD) return true;
  const h = req.headers.authorization || '';
  if (!h.startsWith('Basic ')) return false;
  const got = Buffer.from(h.slice(6), 'base64').toString('utf8');
  return crypto.timingSafeEqual(sha(got), EXPECTED);
}

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN', ...extra,
  });
  res.end(buf);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    let url = new URL(req.url, 'http://x').pathname;
    if (BASE_PATH && url === BASE_PATH) return send(res, 301, '', 'text/plain; charset=utf-8', { Location: BASE_PATH + '/' });
    if (BASE_PATH && url.startsWith(BASE_PATH + '/')) url = url.slice(BASE_PATH.length);

    if (url === '/healthz') return send(res, 200, 'ok', 'text/plain; charset=utf-8');
    if (!authorized(req)) return send(res, 401, 'Authentification requise', 'text/plain; charset=utf-8', { 'WWW-Authenticate': 'Basic realm="Plan de charge", charset="UTF-8"' });

    if (url === '/' || url === '/index.html') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' });
      return send(res, 200, fs.readFileSync(INDEX), 'text/html; charset=utf-8');
    }
    if (url === '/api/rev' && req.method === 'GET') return send(res, 200, { rev: rev() });
    if (url === '/api/data' && req.method === 'GET') {
      const out = { rev: rev(), members: [], apps: [] };
      for (const r of qAll.all()) {
        const o = JSON.parse(r.data); o.id = r.id;
        (r.kind === 'm' ? out.members : out.apps).push(o);
      }
      return send(res, 200, out);
    }
    const m = url.match(/^\/api\/(membres|applications)\/([^/]+)$/);
    if (m) {
      const kind = KINDS[m[1]], id = decodeURIComponent(m[2]);
      if (!ID_RE.test(id)) return send(res, 400, { error: 'id' });
      if (req.method === 'PUT') {
        let body;
        try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, e.status || 400, { error: 'body' }); }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'body' });
        delete body.id;
        db.exec('BEGIN');
        try { qPut.run(kind, id, JSON.stringify(body), new Date().toISOString()); qBump.run(); db.exec('COMMIT'); }
        catch (e) { db.exec('ROLLBACK'); throw e; }
        return send(res, 200, { rev: rev() });
      }
      if (req.method === 'DELETE') {
        db.exec('BEGIN');
        try { qDel.run(kind, id); qBump.run(); db.exec('COMMIT'); }
        catch (e) { db.exec('ROLLBACK'); throw e; }
        return send(res, 200, { rev: rev() });
      }
      return send(res, 405, { error: 'method' });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'server' });
  }
});

server.listen(PORT, HOST, () => console.log(`Plan de charge : http://${HOST}:${PORT}${BASE_PATH || ''}/ (données : ${DATA_DIR})`));
const stop = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
