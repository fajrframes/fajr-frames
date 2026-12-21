/* Offline end-to-end test: made-up photos + a fake Buffer server.
   Checks planning, rendering, uploads and the scheduling request without touching any real account. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';
import { p } from '../src/util.js';

const TMP = p('out-test');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, 'photos'), { recursive: true });

/* 1. Made-up "photos": sky gradients with hills, some bright, some dark, some busy. */
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
const shots = await page.evaluate(() => {
  const out = [];
  const skies = [['#f6d6a8', '#f3a46b', '#5a4a6b'], ['#0d1b2a', '#1b263b', '#415a77'], ['#dfe7ef', '#f7f7f2', '#9fb3c8'], ['#2b1d3a', '#c0567a', '#f4b183'], ['#cfe8f7', '#9cc9e8', '#3d6b8c'], ['#1a1a1a', '#3a3a3a', '#7a7a7a']];
  skies.forEach((s, k) => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 1350; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 1350); gr.addColorStop(0, s[0]); gr.addColorStop(0.6, s[1]); gr.addColorStop(1, s[2]);
    g.fillStyle = gr; g.fillRect(0, 0, 900, 1350);
    for (let i = 0; i < (k === 2 ? 400 : 60); i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.25})`; g.beginPath(); g.arc(Math.random() * 900, Math.random() * 900, Math.random() * (k === 2 ? 30 : 3), 0, 7); g.fill(); }
    g.fillStyle = 'rgba(20,20,30,0.75)'; g.beginPath(); g.moveTo(0, 1100); for (let x = 0; x <= 900; x += 30) g.lineTo(x, 1050 + Math.sin(x / 90 + k) * 60); g.lineTo(900, 1350); g.lineTo(0, 1350); g.fill();
    out.push(c.toDataURL('image/jpeg', 0.92));
  });
  return out;
});
shots.forEach((d, i) => fs.writeFileSync(path.join(TMP, 'photos', `test${i + 1}.jpg`), Buffer.from(d.split(',')[1], 'base64')));
await browser.close();

/* 2. Fake Buffer API. */
const calls = { uploads: 0, posts: [] };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== 'Bearer test-key') return send(401, { error: 'bad token' });
    if (req.url === '/uploads') {
      const meta = Object.fromEntries((req.headers['upload-metadata'] || '').split(',').map(kv => { const [k, v] = kv.trim().split(' '); return [k, Buffer.from(v || '', 'base64').toString()]; }));
      const okHeaders = req.headers['tus-resumable'] === '1.0.0' && req.headers['content-type'] === 'application/offset+octet-stream' && Number(req.headers['upload-length']) === body.length && meta.filename && meta.organizationId === 'org1';
      const jpeg = body[0] === 0xff && body[1] === 0xd8;
      if (!okHeaders || !jpeg) return send(400, { error: 'bad upload', meta });
      calls.uploads++;
      return send(201, { id: `asset${calls.uploads}`, type: 'image', status: 'ready', mimeType: 'image/jpeg', size: body.length });
    }
    const { query, variables } = JSON.parse(body.toString());
    if (query.includes('organizations')) return send(200, { data: { account: { organizations: [{ id: 'org1' }] } } });
    if (query.includes('channels(')) return send(200, { data: { channels: [{ id: 'chIG', service: 'instagram', name: 'x', isDisconnected: false, isLocked: false, isQueuePaused: false }, { id: 'chTT', service: 'tiktok', name: 'fajrframes', isDisconnected: false, isLocked: false, isQueuePaused: false }] } });
    if (query.includes('editPost')) {
      calls.moved = (calls.moved || 0) + 1;
      return send(200, { data: { editPost: { __typename: 'PostActionSuccess', post: { id: variables.input.id } } } });
    }
    if (query.includes('deletePost')) {
      calls.deleted = (calls.deleted || 0) + 1;
      return send(200, { data: { deletePost: { __typename: 'DeletePostSuccess', id: variables.input.id } } });
    }
    if (query.includes('createPost')) {
      const i = variables.input;
      const problems = [];
      if (i.channelId !== 'chTT') problems.push('wrong channel');
      if (i.mode !== 'customScheduled' || i.schedulingType !== 'automatic') problems.push('mode');
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/.test(i.dueAt)) problems.push('dueAt');
      if (i.assets.length !== 6 || !i.assets.every(a => /^asset\d+$/.test(a.image.id))) problems.push('assets');
      if (!i.metadata.tiktok.title || i.metadata.tiktok.title.length > 90) problems.push('title');
      if (!i.text || i.text.length > 2200) problems.push('text');
      if (problems.length) return send(200, { data: { createPost: { __typename: 'InvalidInputError', message: problems.join(', ') } } });
      calls.posts.push(i);
      return send(200, { data: { createPost: { __typename: 'PostActionSuccess', post: { id: `post${calls.posts.length}` } } } });
    }
    send(400, { errors: [{ message: 'unknown query' }] });
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

/* 3. Run the real pipeline against the fake server (as a child process, so the server keeps answering). */
const hist = path.join(TMP, 'history.json');
const run = (extra = {}) => new Promise(resolve => {
    const c = spawn(process.execPath, [p('src/run.js')], {
      env: { ...process.env, BUFFER_API_KEY: 'test-key', BUFFER_API_URL: `http://127.0.0.1:${port}/graphql`, BUFFER_UPLOAD_URL: `http://127.0.0.1:${port}/uploads`, PHOTO_DIR: path.join(TMP, 'photos'), HISTORY_FILE: hist, OUT_DIR: path.join(TMP, 'out'), START_DATE: process.env.TEST_START || '2027-02-06', MAX_NEW_POSTS: process.env.TEST_POSTS || '3', ...extra },
      stdio: 'inherit'
    });
    c.on('exit', code => resolve(code));
});
const n = Number(process.env.TEST_POSTS || 3);
const code = await run();
const code2 = await run({ REPLACE_SCHEDULED: 'all' });
const code3 = await run({ MOVE_TO_NOW: 'true', MAX_NEW_POSTS: '0' });
server.close();

const h = JSON.parse(fs.readFileSync(hist, 'utf8'));
const live = h.posts.filter(x => x.status === 'scheduled'), gone = h.posts.filter(x => x.status === 'deleted');
const ok = code === 0 && code2 === 0 && code3 === 0 && calls.moved === n && calls.posts.length === 2 * n && calls.uploads === calls.posts.length * 6 && calls.deleted === n
  && live.length === n && gone.length === n && live.every(x => x.bufferPostId) && new Set(live.map(x => x.dueAt)).size === n;
console.log(`\nmoved ${calls.moved}; exit ${code}/${code2}/${code3}, posts ${calls.posts.length}, uploads ${calls.uploads}, deleted ${calls.deleted}, scheduled ${live.length}, slots ${live.map(x => x.dueAt.slice(5, 16)).join(' ')}`);
console.log(ok ? 'OFFLINE TEST PASSED' : 'OFFLINE TEST FAILED');
if (calls.posts[0]) console.log('\nFirst caption:\n' + calls.posts[0].text);
process.exitCode = ok ? 0 : 1;
