/* Spin — personal music player on top of YouTube's official embedded player. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const P = 'spin.';
const load = (k, d) => { try { const v = localStorage.getItem(P + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const save = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) {} };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const decode = s => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const fmt = s => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const icon = (n, cls = '') => `<svg class="${cls}"><use href="#i-${n}"/></svg>`;

/* ---------- text clean-up ---------- */
const cleanArtist = ch => String(ch || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').replace(/\s+(Official|Music|Official Channel)$/i, '').trim();
function cleanTitle(title, artist) {
  let t = String(title || '')
    .replace(/[\(\[][^\)\]]*(official|lyric|lyrics|audio|video|visuali[sz]er|music video|hd|4k|remaster(ed)?)[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*\|\s*.*$/, '')
    .replace(/\s+(official\s+)?(music\s+)?video$/i, '')
    .replace(/\s{2,}/g, ' ').trim();
  if (artist) {
    const a = artist.toLowerCase();
    const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (m && (m[1].toLowerCase().includes(a) || a.includes(m[1].toLowerCase()))) t = m[2].trim();
  }
  return t || title;
}
const JUNK = /\b(interview|reaction|reacts|podcast|trailer|behind the scenes|full album|full concert|livestream|live stream|tutorial|lesson|how to play|karaoke|8d audio|1 hour|10 hours|slowed|sped up|nightcore)\b/i;
const goodThumb = u => typeof u === 'string' && /^https:\/\/i\d?\.ytimg\.com\//.test(u) ? u : '';
function norm(t) {
  if (!t || !t.id) return null;
  const artist = t.artist || cleanArtist(t.channel);
  return { id: String(t.id), title: t.title || '', artist, thumb: goodThumb(t.thumb), ...(t.auto ? { auto: true } : {}), ...(t.q ? { q: true } : {}), ...(t.pod ? { pod: true } : {}), ...(t.ch ? { ch: String(t.ch) } : {}) };
}

/* ---------- imported songs ----------
   Imported songs start without a YouTube video ("q" = not matched yet). Each one is
   looked up the first time it plays, and the match is saved everywhere it appears. */
const flat = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
const hashStr = s => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const pendingTrack = (title, artist) => ({ id: 'q:' + hashStr(flat(artist) + '|' + flat(title)), title: title.trim(), artist: artist.trim(), thumb: '', q: true });
function parseCSV(text) {
  const rows = []; let row = [], f = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else f += c; }
    else if (c === '"') inQ = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
function parseImport(text) {
  let name = ''; const out = [], seen = new Set();
  const add = (title, artist) => { if (!title || !title.trim()) return; const t = pendingTrack(title, artist || ''); if (!seen.has(t.id)) { seen.add(t.id); out.push(t); } };
  const first = text.split(/\r?\n/, 1)[0];
  if (/track name/i.test(first) && first.includes(',')) {
    // CSV export (e.g. Exportify): use its "Track Name" and "Artist Name(s)" columns.
    const rows = parseCSV(text), head = rows.shift().map(h => h.trim().toLowerCase());
    const ti = head.indexOf('track name'), ai = head.findIndex(h => h.startsWith('artist name'));
    for (const r of rows) add(r[ti], ai >= 0 ? (r[ai] || '').replace(/;/g, ', ') : '');
    return { name, tracks: out };
  }
  for (let line of text.split(/\r?\n/)) {
    line = line.trim(); if (!line) continue;
    const pm = line.match(/^playlist\s*:\s*(.+)$/i); if (pm) { name = pm[1].trim(); continue; }
    line = line.replace(/^\d+\s*[.)]\s*/, '');
    const m = line.match(/^(.*\S)\s+[—–]\s+(.+)$/) || line.match(/^(.*\S)\s+-\s+(.+)$/) || line.match(/^(.*\S)\s+by\s+(.+)$/i);
    if (m) add(m[1], m[2]); else add(line, '');
  }
  return { name, tracks: out };
}

/* ---------- state ---------- */
let key = load('key', '');
let queue = load('queue', []).map(norm).filter(Boolean);
let idx = Math.min(load('idx', -1), queue.length - 1);
let lists = load('lists', {});
for (const n in lists) lists[n] = (lists[n] || []).map(norm).filter(Boolean);
let liked = load('liked', []).map(norm).filter(Boolean);
let history = load('history', []).map(norm).filter(Boolean);
let recent = load('recent', []);
let settings = Object.assign({ autoplay: true, shuffle: false, repeat: 0 }, load('settings', {}));
let from = load('from', 'Your queue');
let recCache = load('rc', {});
let smode = load('smode', 'music'); // search mode: 'music' or 'pod'
let view = 'home', libOpen = null, query = '', results = [], searching = false, searchErr = '';
let player = null, ready = false, playing = false, seeking = false, fetchingRec = false, countedId = null;
const mem = {};
const reg = new Map(); let regN = 0;
const keyOf = (t, ctx) => { if (reg.size > 4000) reg.clear(); const k = 'k' + (++regN); reg.set(k, { t, ctx }); return k; };

const cur = () => queue[idx] || null;
const isLiked = id => liked.some(x => x.id === id);
const persistQ = () => { save('queue', queue.map(t => ({ ...t }))); save('idx', idx); save('from', from); };
const persistAll = () => { persistQ(); save('lists', lists); save('liked', liked); save('settings', settings); };

function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2400); }

/* ---------- YouTube search ---------- */
function ytErr(j) {
  if (!j.error) return;
  const why = (j.error.errors && j.error.errors[0] && j.error.errors[0].reason) || '';
  if (why === 'quotaExceeded') throw new Error('quota');
  if (/key|forbidden|blocked|referer/i.test(why + ' ' + j.error.message)) throw new Error('badkey');
  throw new Error(j.error.message || 'failed');
}
// Non-search API calls cost 1 unit each, from the big daily allowance, not the ~100 searches.
async function yt(path, params) {
  if (!key) throw new Error('nokey');
  const u = 'https://www.googleapis.com/youtube/v3/' + path + '?' + new URLSearchParams({ ...params, key });
  let j; try { j = await (await fetch(u)).json(); } catch (e) { throw new Error('offline'); }
  ytErr(j); return j;
}
async function ytSearch(q, { cache = false, podcast = false } = {}) {
  if (!key) throw new Error('nokey');
  const ck = (podcast ? 'pod:' : '') + q.toLowerCase();
  if (mem[ck]) return mem[ck];
  if (cache && recCache[ck] && Date.now() - recCache[ck].at < 864e5) return (mem[ck] = recCache[ck].items);
  const u = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true' + (podcast ? '' : '&videoCategoryId=10') + '&maxResults=25&q=' + encodeURIComponent(podcast ? q + ' podcast' : q) + '&key=' + encodeURIComponent(key);
  let j;
  try { j = await (await fetch(u)).json(); } catch (e) { throw new Error('offline'); }
  ytErr(j);
  const items = (j.items || []).filter(it => it.id && it.id.videoId).map(it => {
    const artist = cleanArtist(decode(it.snippet.channelTitle));
    const raw = decode(it.snippet.title);
    const th = it.snippet.thumbnails || {};
    return { id: it.id.videoId, title: cleanTitle(raw, artist), artist, thumb: goodThumb((th.high || th.medium || th.default || {}).url), raw, ch: it.snippet.channelId, ...(podcast ? { pod: true } : {}) };
  });
  mem[ck] = items;
  if (cache) {
    recCache[ck] = { at: Date.now(), items };
    const ks = Object.keys(recCache); if (ks.length > 60) ks.sort((a, b) => recCache[a].at - recCache[b].at).slice(0, ks.length - 60).forEach(k => delete recCache[k]);
    save('rc', recCache);
  }
  return items;
}
const errText = e => ({
  nokey: 'Add your YouTube key in Settings to search.',
  quota: "You've used today's free searches. They reset at 2 AM your time. Your saved songs still play.",
  badkey: 'Google rejected your YouTube key. Check it in Settings.',
  offline: "Can't reach YouTube. Check your connection."
}[e.message] || 'Search failed: ' + e.message);

/* ---------- matching imported songs to YouTube ---------- */
const baseTitle = t => t.title.replace(/\s*[\(\[](feat|ft|with)\b[^\)\]]*[\)\]]/gi, '').replace(/\s+-\s+.*\b(remaster(ed)?|version|edit|mono|stereo)\b.*$/i, '').trim() || t.title;
const firstArtist = t => (t.artist || '').split(/,|&|\s+(?:feat\.?|ft\.?|x)\s+/i)[0].trim();
function pickMatch(items, t) {
  const ti = flat(baseTitle(t)), ar = flat(firstArtist(t));
  let best = null, bestS = -1e9;
  items.filter(x => !JUNK.test(x.raw || x.title)).slice(0, 8).forEach((x, i) => {
    const raw = flat(x.raw || x.title), ch = flat(x.artist);
    let s = -i * 0.1;
    if (ti && raw.includes(ti)) s += 3;
    if (ar && (ch.includes(ar) || ar.includes(ch) || raw.includes(ar))) s += 2;
    for (const w of ['live', 'cover', 'remix', 'instrumental']) if (new RegExp('\\b' + w + '\\b', 'i').test(x.raw || '') && !new RegExp('\\b' + w + '\\b', 'i').test(t.title)) s -= 2;
    if (s > bestS) { bestS = s; best = x; }
  });
  return best;
}
function applyMatch(old, m) {
  const fix = x => { if (x && x.id === old) { x.id = m.id; if (!x.thumb) x.thumb = m.thumb; if (m.ch) x.ch = m.ch; delete x.q; } };
  queue.forEach(fix); liked.forEach(fix); for (const n in lists) lists[n].forEach(fix);
  persistQ(); save('lists', lists); save('liked', liked);
}
const matching = {};
function matchTrack(t) {
  const old = t.id;
  if (!matching[old]) matching[old] = (async () => {
    const best = pickMatch(await ytSearch(firstArtist(t) + ' ' + baseTitle(t)), t);
    if (best) { applyMatch(old, best); if (t.id === old) { t.id = best.id; if (!t.thumb) t.thumb = best.thumb; if (best.ch) t.ch = best.ch; delete t.q; } }
    return best;
  })().finally(() => { delete matching[old]; });
  return matching[old];
}
async function matchAndPlay(t) {
  let m;
  try { m = await matchTrack(t); } catch (e) { if (cur() === t) toast(errText(e)); return; }
  if (cur() !== t) return; // moved on while searching
  if (!m) { toast('Couldn’t find “' + t.title + '” on YouTube. Skipping.'); setTimeout(() => { if (cur() === t) next(true); }, 900); return; }
  playAt(idx);
}
// Look up the next song while this one plays, so there's no gap (and it works with the screen locked).
function prefetchNext() { const n = queue[idx + 1]; if (n && n.q && key) matchTrack(n).catch(() => {}); }

/* ---------- recommendations ---------- */
function seedArtists() {
  const seen = new Set(), out = [];
  for (const t of [...history].reverse().concat([...liked].reverse())) { if (t.pod) continue; const a = t.artist; if (a && !seen.has(a.toLowerCase())) { seen.add(a.toLowerCase()); out.push(a); } if (out.length >= 20) break; }
  return out;
}
async function recommend(base) {
  const avoid = new Set(history.slice(-150).map(t => t.id).concat(queue.map(t => t.id)));
  const pool = seedArtists();
  const seeds = [];
  if (base && base.artist && !base.pod) seeds.push(base.artist);
  if (pool.length) seeds.push(pick(pool.slice(0, 8)), pick(pool));
  if (Math.random() < 0.45 && seeds.length > 1) seeds.reverse();
  const variants = ['', ' songs', ' best songs', ' music'];
  for (const s of seeds) {
    for (const v of shuffle(variants).slice(0, 2)) {
      const items = await ytSearch(s + v, { cache: true });
      const c = items.filter(t => !avoid.has(t.id) && !JUNK.test(t.raw || t.title));
      if (c.length) { const t = pick(c.slice(0, 15)); return { id: t.id, title: t.title, artist: t.artist, thumb: t.thumb, auto: true }; }
    }
  }
  return null;
}
async function topUpAutoplay() {
  if (!settings.autoplay || fetchingRec || settings.repeat === 1 || !key || (queue[queue.length - 1] || {}).pod) return;
  fetchingRec = true;
  try {
    for (let n = 0; n < 3 && queue.length - 1 - idx < 3; n++) {
      const t = await recommend(queue[queue.length - 1] || cur());
      if (!t) break; queue.push(t); persistQ(); renderNP();
    }
  }
  catch (e) { if (e.message !== 'nokey') toast(errText(e)); }
  finally { fetchingRec = false; }
}
async function startRadio(t) {
  if (!t) return;
  if (!key) { toast(errText({ message: 'nokey' })); return; }
  toast('Starting ' + t.artist + ' radio');
  try {
    const items = await ytSearch(t.artist, { cache: true });
    const more = await ytSearch(t.artist + ' songs', { cache: true }).catch(() => []);
    const seen = new Set([t.id]);
    const picks = shuffle(items.concat(more)).filter(x => !JUNK.test(x.raw || x.title) && !seen.has(x.id) && seen.add(x.id)).slice(0, 20).map(x => ({ id: x.id, title: x.title, artist: x.artist, thumb: x.thumb }));
    queue = [norm(t), ...picks]; from = t.artist + ' radio';
    playAt(0);
  } catch (e) { toast(errText(e)); }
}

/* ---------- artist / podcast pages (a YouTube channel's uploads, newest first) ---------- */
let chan = null;
const isoSecs = d => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
const fmtLong = s => s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') : fmt(s);
function relDate(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  const full = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const days = Math.floor((Date.now() - d) / 864e5);
  return days < 1 ? full + ' · today' : days < 2 ? full + ' · yesterday' : days < 31 ? full + ' · ' + days + ' days ago' : full;
}
function ago(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  const days = Math.floor((Date.now() - d) / 864e5);
  if (days < 1) return 'Today'; if (days < 2) return 'Yesterday'; if (days < 7) return days + ' days ago';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
}
const goodAvatar = u => typeof u === 'string' && /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\//.test(u) ? u : '';
async function channelFor(t) {
  if (t.ch) return t.ch;
  if (t.q) return '';
  const j = await yt('videos', { part: 'snippet', id: t.id });
  const ch = j.items && j.items[0] && j.items[0].snippet.channelId;
  if (ch) { const fix = x => { if (x.id === t.id) x.ch = ch; }; t.ch = ch; queue.forEach(fix); liked.forEach(fix); history.forEach(fix); for (const n in lists) lists[n].forEach(fix); persistQ(); save('lists', lists); save('liked', liked); save('history', history); }
  return ch || '';
}
const chanErr = e => /^(nokey|quota|badkey|offline)$/.test(e.message) ? errText(e) : 'Couldn’t load this page right now.';
async function openChannel(t) {
  if (!t) return;
  closeNP(); closeSheet();
  if (!key) { show('search'); toast(errText({ message: 'nokey' })); return; }
  const c = chan = { title: t.artist, pod: !!t.pod, items: [], next: '', loading: true, err: '' };
  show('search');
  try {
    if (t.q) await matchTrack(t);
    const cid = t.q ? '' : await channelFor(t);
    if (chan !== c) return;
    if (!cid) { chan = null; doSearch(t.artist); return; } // not matched to YouTube yet: fall back to a search
    const j = await yt('channels', { part: 'snippet,contentDetails', id: cid });
    const c0 = j.items && j.items[0]; if (!c0) throw new Error('That page isn’t on YouTube anymore.');
    c.id = cid; c.title = cleanArtist(decode(c0.snippet.title)) || t.artist;
    const th = c0.snippet.thumbnails || {}; c.thumb = goodAvatar((th.medium || th.default || {}).url);
    c.full = c0.contentDetails.relatedPlaylists.uploads; c.pl = c.full.replace(/^UU/, 'UULF'); // UULF = uploads without Shorts
    await loadChan(c);
  } catch (e) { if (chan === c) { c.err = chanErr(e); c.loading = false; renderSearch(); } }
}
async function loadChan(c) {
  c.loading = true; c.err = ''; if (chan === c && view === 'search') renderSearch();
  let j;
  try { j = await yt('playlistItems', { part: 'snippet,contentDetails', playlistId: c.pl, maxResults: '50', ...(c.next ? { pageToken: c.next } : {}) }); }
  catch (e) { if (c.pl !== c.full && !c.items.length && !['quota', 'offline', 'badkey', 'nokey'].includes(e.message)) { c.pl = c.full; return loadChan(c); } throw e; }
  const ids = (j.items || []).map(it => it.contentDetails.videoId).filter(Boolean);
  const v = ids.length ? await yt('videos', { part: 'status,contentDetails', id: ids.join(',') }) : { items: [] };
  const ok = {}; for (const it of v.items || []) if (it.status.embeddable && it.status.privacyStatus !== 'private') ok[it.id] = isoSecs(it.contentDetails.duration);
  for (const it of j.items || []) {
    const id = it.contentDetails.videoId, dur = ok[id]; if (dur === undefined) continue;
    const raw = decode(it.snippet.title);
    if (!c.pod && (JUNK.test(raw) || dur < 60 || dur > 900)) continue; // artist pages: songs only
    const th = it.snippet.thumbnails || {};
    c.items.push({ id, title: c.pod ? raw : cleanTitle(raw, c.title), artist: c.title, thumb: goodThumb((th.high || th.medium || th.default || {}).url), ch: c.id, ...(c.pod ? { pod: true } : {}), date: it.contentDetails.videoPublishedAt || it.snippet.publishedAt, dur });
  }
  c.items.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  c.next = j.nextPageToken || ''; c.loading = false;
  if (chan === c && view === 'search') renderSearch();
}
function renderChan() {
  const c = chan;
  let h = `<button class="back" data-chan="close">${icon('back')} ${query ? 'Search results' : 'Search'}</button>`;
  h += `<div class="plhero">${c.thumb ? `<span class="cov round avatar" style="background-image:url('${esc(c.thumb)}');border-radius:50%"></span>` : `<span class="cov avatar" style="border-radius:50%"></span>`}<h1 class="wide">${esc(c.title)}</h1><span class="muted">${c.pod ? 'Podcast' : 'Artist'} · newest first</span></div>`;
  if (c.items.length) {
    const sub = t => 'Released ' + relDate(t.date) + (c.pod ? ' · ' + fmtLong(t.dur) : '');
    h += `<div class="plactions"><div class="btnrow"></div><div class="btnrow"><button class="round-btn primary" data-chan="play" aria-label="Play newest">${icon('play')}</button></div></div>`;
    h += `<h2 class="wide">${c.pod ? 'Latest episode' : 'Latest release'}</h2><ul class="rows chan latest">${row(c.items[0], { kind: 'chan', sub: sub(c.items[0]) }, 0)}</ul>`;
    if (c.items.length > 1) h += `<h2 class="wide">${c.pod ? 'All episodes' : 'All songs'} · newest first</h2><ul class="rows chan">${c.items.slice(1).map((t, j) => row(t, { kind: 'chan', sub: sub(t) }, j + 1)).join('')}</ul>`;
    h += `<p class="note" style="font-size:13px">Dates are when each one went up on YouTube. For older ${c.pod ? 'episodes' : 'songs'} that can be later than the original release.</p>`;
  }
  if (c.loading) h += `<p class="note">Loading…</p>`;
  else if (c.err) h += `<p class="note">${esc(c.err)}</p>`;
  else if (!c.items.length && !c.next) h += `<p class="note">Nothing to play here yet.</p>`;
  if (!c.loading && c.next) h += `<button class="pill soft" data-chan="more" style="width:100%;min-height:44px;margin:12px 0">${c.items.length ? 'Load older' : 'Look further back'}</button>`;
  $('searchBody').innerHTML = h;
}

/* ---------- covers & rows ---------- */
const coverStyle = t => { const u = goodThumb(t && t.thumb); return u ? ` style="background-image:url('${esc(u)}')"` : ''; };
const cover = (t, cls = '') => `<span class="cov ${cls}"${coverStyle(t)}></span>`;
function mosaic(tracks, cls = '') {
  const uniq = []; const s = new Set();
  for (const t of tracks) if (t.thumb && !s.has(t.thumb)) { s.add(t.thumb); uniq.push(t); if (uniq.length === 4) break; }
  if (uniq.length < 4) return uniq.length ? cover(uniq[0], cls) : `<span class="cov ${cls}" style="display:flex;align-items:center;justify-content:center;color:var(--mute)">${icon('lib')}</span>`;
  return `<span class="cov mosaic ${cls}">${uniq.map(t => `<i${coverStyle(t)}></i>`).join('')}</span>`;
}
const likedCover = cls => `<span class="cov liked ${cls}">${icon('heartf')}</span>`;
function row(t, ctx, i) {
  const now = cur() && cur().id === t.id;
  const k = keyOf(t, { ...ctx, i });
  const lead = ctx.num ? `<span class="num">${i + 1}</span>` : '';
  return `<li class="trk${now ? ' now' : ''}" data-k="${k}">${lead}${cover(t)}<div class="t" data-act="play"><b><span class="eq"><i></i><i></i><i></i></span>${esc(t.title)}</b><small>${t.auto ? '<span class="tag">Autoplay</span> ' : ''}${t.pod && ctx.kind !== 'chan' ? '<span class="tag">Podcast</span> ' : ''}${esc(ctx.sub || t.artist)}</small></div>`
    + (ctx.noLike ? '' : `<button class="icon${isLiked(t.id) ? ' on' : ''}" data-act="like" aria-label="${isLiked(t.id) ? 'Remove from Liked songs' : 'Like'}">${icon(isLiked(t.id) ? 'heartf' : 'heart')}</button>`)
    + `<button class="icon" data-act="menu" aria-label="More options">${icon('more')}</button></li>`;
}

/* ---------- views ---------- */
function greet() { const h = new Date().getHours(); return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
function uniqTracks(arr, n) { const s = new Set(), o = []; for (const t of arr) { if (!s.has(t.id)) { s.add(t.id); o.push(t); if (o.length >= n) break; } } return o; }

function renderHome() {
  $('greet').textContent = greet();
  let h = '';
  if (!key) h += `<div class="empty"><h3 class="wide">Connect YouTube search</h3><p>Paste your free YouTube key so Spin can find songs.</p><button class="pill primary" data-go="settings">Open settings</button></div>`;
  const names = Object.keys(lists);
  const tiles = [];
  if (liked.length) tiles.push(`<button class="qt" data-go="pl:__liked">${likedCover()}<span>Liked songs</span></button>`);
  names.slice(0, liked.length ? 5 : 6).forEach(n => tiles.push(`<button class="qt" data-go="pl:${esc(n)}">${mosaic(lists[n])}<span>${esc(n)}</span></button>`));
  if (tiles.length) h += `<div class="quick" style="margin-bottom:6px">${tiles.join('')}</div>`;
  const rec = uniqTracks([...history].reverse(), 16);
  if (rec.length) h += `<h2 class="wide">Played recently</h2><div class="shelf">${rec.map((t, i) => `<button class="card" data-k="${keyOf(t, { kind: 'single', from: 'Played recently' })}" data-act="play">${cover(t)}<b>${esc(t.title)}</b><small>${esc(t.artist)}</small></button>`).join('')}</div>`;
  const arts = seedArtists().slice(0, 10);
  if (arts.length) {
    const firstOf = a => [...history].reverse().concat(liked).find(t => t.artist === a);
    h += `<h2 class="wide">Radio for you</h2><div class="shelf">${arts.slice(0, 6).map(a => { const t = firstOf(a); return `<button class="card" data-k="${keyOf(t, {})}" data-act="radio">${cover(t)}<b>${esc(a)} radio</b><small>${esc(a)} and similar picks</small></button>`; }).join('')}</div>`;
    h += `<h2 class="wide">Your artists</h2><div class="shelf">${arts.map(a => `<button class="card round" data-k="${keyOf(firstOf(a), {})}" data-act="artist">${cover(firstOf(a))}<b>${esc(a)}</b></button>`).join('')}</div>`;
  }
  if (!rec.length && key) h += `<div class="empty" style="margin-top:14px"><h3 class="wide">Find something to play</h3><p>Search for a song or artist. Spin learns what you like and fills the queue with similar music.</p><button class="pill primary" data-go="search">Search</button></div>`;
  $('homeBody').innerHTML = h;
}

const POD_TOPICS = ['Comedy', 'News', 'True crime', 'Sports', 'Tech', 'Business', 'History', 'Health', 'Faith', 'Interviews'];
const GENRES = ['Pop', 'Hip-hop', 'Indie', 'Rock', 'R&B', 'Country', 'Worship', 'Latin', 'Lo-fi', 'Jazz', 'Afrobeats', 'Classical'];
function renderSearch() {
  $('qclear').hidden = !$('q').value;
  const pod = smode === 'pod';
  document.querySelectorAll('[data-smode]').forEach(b => { const on = b.dataset.smode === smode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  $('q').placeholder = pod ? 'Podcasts or episodes' : 'Songs or artists';
  if (chan) return renderChan();
  let h = '';
  if (!query) {
    if (!key) h += `<p class="note">Add your YouTube key in <button class="pill soft" data-go="settings" style="min-height:36px">Settings</button> to search.</p>`;
    if (recent.length) h += `<h2 class="wide" style="margin-top:12px">Recent searches</h2><div class="chips">${recent.map(r => `<button class="chip" data-q="${esc(r)}">${esc(r)}</button>`).join('')}</div>`;
    h += `<h2 class="wide">Browse</h2><div class="chips">${pod ? POD_TOPICS.map(g => `<button class="chip" data-q="${esc(g)}">${esc(g)}</button>`).join('') : GENRES.map(g => `<button class="chip" data-q="${esc(g)} songs">${esc(g)}</button>`).join('')}</div>`;
  } else if (searching) h = `<p class="note">Searching…</p>`;
  else if (searchErr) h = `<p class="note">${esc(searchErr)}</p>`;
  else if (!results.length) h = `<p class="note">Nothing found for “${esc(query)}”. ${pod ? 'Try the show’s name.' : 'Try the artist’s name.'}</p>`;
  else h = `<ul class="rows">${results.map((t, i) => row(t, { kind: 'search' }, i)).join('')}</ul>`;
  $('searchBody').innerHTML = h;
}

function renderLib() {
  let h = '';
  if (libOpen) {
    const isL = libOpen === '__liked';
    const arr = isL ? liked : lists[libOpen];
    if (!arr) { libOpen = null; return renderLib(); }
    const name = isL ? 'Liked songs' : libOpen;
    h += `<button class="back" data-go="lib">${icon('back')} Library</button>`;
    h += `<div class="plhero">${isL ? likedCover() : mosaic(arr)}<h1 class="wide">${esc(name)}</h1><span class="muted">${arr.length} song${arr.length === 1 ? '' : 's'}</span></div>`;
    h += `<div class="plactions"><div class="btnrow">${isL ? '' : `<button class="icon" data-pl="delete" aria-label="Delete playlist">${icon('trash')}</button>`}</div><div class="btnrow"><button class="icon" data-pl="shuffle" aria-label="Shuffle play">${icon('shuf')}</button><button class="round-btn primary" data-pl="play" aria-label="Play">${icon('play')}</button></div></div>`;
    h += arr.length ? `<ul class="rows">${arr.map((t, i) => row(t, { kind: 'pl', pl: libOpen, num: true }, i)).join('')}</ul>` : `<p class="note">${isL ? 'Tap the heart on any song to save it here.' : 'Empty for now. Use “Add to playlist” from any song’s menu.'}</p>`;
  } else {
    h += `<div class="vhead"><h1 class="wide">Library</h1><button class="icon" data-go="settings" aria-label="Settings">${icon('gear')}</button></div>`;
    h += `<form class="newpl" id="newpl"><input class="field" id="newplName" placeholder="New playlist name" autocomplete="off" aria-label="New playlist name"><button class="pill primary" type="submit">Create</button></form>`;
    h += `<button class="pill soft" id="impOpen" style="width:100%;min-height:44px;margin:0 0 14px">Import songs</button>`;
    h += `<button class="libitem" data-go="pl:__liked">${likedCover()}<div><b>Liked songs</b><small>${liked.length} song${liked.length === 1 ? '' : 's'}</small></div></button>`;
    for (const n of Object.keys(lists)) h += `<button class="libitem" data-go="pl:${esc(n)}">${mosaic(lists[n])}<div><b>${esc(n)}</b><small>Playlist · ${lists[n].length} song${lists[n].length === 1 ? '' : 's'}</small></div></button>`;
  }
  $('libBody').innerHTML = h;
}

function show(v) {
  view = v;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  $('views').scrollTop = 0;
  renderView();
}
function renderView() { if (view === 'home') renderHome(); else if (view === 'search') renderSearch(); else renderLib(); }

/* ---------- search ---------- */
async function doSearch(q) {
  q = q.trim(); if (!q) return;
  chan = null;
  query = q; $('q').value = q; $('q').blur();
  recent = [q, ...recent.filter(r => r.toLowerCase() !== q.toLowerCase())].slice(0, 8); save('recent', recent);
  searching = true; searchErr = ''; renderSearch();
  const mode = smode;
  let r = [], err = '';
  try { r = await ytSearch(q, { podcast: mode === 'pod' }); } catch (e) { err = errText(e); }
  if (query !== q || smode !== mode) return;
  results = r; searchErr = err; searching = false; renderSearch();
}
$('sform').addEventListener('submit', e => { e.preventDefault(); doSearch($('q').value); });
$('q').addEventListener('input', () => { $('qclear').hidden = !$('q').value; if (!$('q').value) { query = ''; results = []; renderSearch(); } });
$('qclear').addEventListener('click', () => { $('q').value = ''; query = ''; results = []; renderSearch(); $('q').focus(); });
function goArtist(a) { closeNP(); closeSheet(); show('search'); doSearch(a); }
const goPage = t => openChannel(t);

/* ---------- queue ops ---------- */
function insertAfterUser(t) { let i = queue.findIndex((x, j) => j > idx && x.auto); if (i < 0) i = queue.length; queue.splice(i, 0, t); }
function playNow(t, list, i, label) {
  if (list) { queue = list.map(x => ({ ...norm(x) })); from = label || from; playAt(i); }
  else { queue = [norm(t)]; from = label || 'Search'; playAt(0); }
}
function addQueue(t) { const n = norm(t); delete n.auto; if (idx < 0) { queue = [n]; from = 'Your queue'; playAt(0); } else { insertAfterUser(n); persistQ(); renderNP(); } toast('Added to queue'); }
function playNext(t) { const n = norm(t); delete n.auto; if (idx < 0) { queue = [n]; playAt(0); } else { queue.splice(idx + 1, 0, n); persistQ(); renderNP(); } toast('Plays next'); }
function toggleLike(t) {
  if (isLiked(t.id)) { liked = liked.filter(x => x.id !== t.id); toast('Removed from Liked songs'); }
  else { const n = norm(t); delete n.auto; liked.push(n); toast('Added to Liked songs'); }
  save('liked', liked); renderView(); renderNP();
}

/* ---------- sheets ---------- */
function openSheet(html) { $('sheet').innerHTML = `<div class="grab"></div>` + html; $('scrim').classList.add('on'); }
function closeSheet() { $('scrim').classList.remove('on'); }
$('scrim').addEventListener('click', e => { if (e.target === $('scrim')) closeSheet(); });

let menuT = null, menuCtx = null;
function trackMenu(t, ctx = {}) {
  menuT = t; menuCtx = ctx;
  const a = (act, ic, label) => `<button class="act" data-m="${act}">${icon(ic)}${label}</button>`;
  let h = `<div class="shead">${cover(t)}<div><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></div></div>`;
  if (!ctx.isCurrent) h += a('next', 'nextup', 'Play next') + a('queue', 'queue', 'Add to queue');
  h += a('add', 'list', 'Add to playlist');
  h += a('like', isLiked(t.id) ? 'heartf' : 'heart', isLiked(t.id) ? 'Remove from Liked songs' : 'Add to Liked songs');
  h += (t.pod ? '' : a('radio', 'radio', 'Start radio')) + a('artist', 'user', (t.pod ? 'Go to podcast' : 'Go to artist') + ' · ' + esc(t.artist));
  if (ctx.kind === 'pl' && ctx.pl && ctx.pl !== '__liked') h += a('rmpl', 'trash', 'Remove from this playlist');
  if (ctx.kind === 'queue') h += a('rmq', 'x', 'Remove from queue');
  openSheet(h);
}
function addToSheet(t) {
  menuT = t;
  const names = Object.keys(lists);
  openSheet(`<h2 class="wide">Add to playlist</h2>${names.map(n => `<button class="libitem" data-addto="${esc(n)}">${mosaic(lists[n])}<div><b>${esc(n)}</b><small>${lists[n].length} songs</small></div></button>`).join('')}<form class="newpl" id="sheetNew" style="margin-top:12px"><input class="field" id="sheetName" placeholder="New playlist" autocomplete="off" aria-label="New playlist name"><button class="pill primary" type="submit">Create</button></form>`);
}
function addTo(n) {
  if (!lists[n]) lists[n] = [];
  if (lists[n].some(x => x.id === menuT.id)) toast('Already in ' + n);
  else { const x = norm(menuT); delete x.auto; lists[n].push(x); save('lists', lists); toast('Added to ' + n); }
  closeSheet(); renderView();
}
function settingsSheet() {
  openSheet(`<h2 class="wide">Settings</h2>
  <div class="set"><b>YouTube key</b><p>${key ? 'A key is saved on this device.' : 'Search needs a free key from Google. It stays on this device.'}</p><form class="row" id="keyForm"><input class="field" id="keyIn" type="password" placeholder="${key ? 'Paste a new key to replace it' : 'Paste your key'}" autocomplete="off" aria-label="YouTube API key"><button class="pill primary" type="submit">Save</button></form></div>
  <div class="set"><button class="toggle" id="autoS" role="switch" aria-checked="${settings.autoplay}" style="width:100%;justify-content:space-between;color:var(--ink);font-size:16px">Autoplay similar songs when the queue ends <span class="sw"></span></button></div>
  <div class="set"><b>Backup</b><p>Playlists and likes live on this device. Copy a backup now and then, and paste it here to restore or move to another browser.</p><div class="row"><button class="pill soft" id="bCopy">Copy backup</button><button class="pill soft" id="bRest">Restore</button></div><textarea class="field" id="bText" placeholder="Paste a backup here, then tap Restore" style="margin-top:10px" aria-label="Backup text"></textarea></div>`);
}
function importSheet() {
  openSheet(`<h2 class="wide">Import songs</h2>
  <div class="set"><p>Paste one song per line, like <b style="display:inline;margin:0">Song — Artist</b>. A line starting with “Playlist:” names the playlist. Each song is found on YouTube the first time it plays.</p>
  <input class="field" id="impName" placeholder="Playlist name (optional)" autocomplete="off" aria-label="Playlist name" style="width:100%">
  <textarea class="field" id="impText" placeholder="Playlist: Road trip&#10;1. Housewife — Tate McRae&#10;2. Stop The Wedding! — Ashe" style="margin-top:10px;height:200px" aria-label="Songs to import"></textarea>
  <div class="row" style="margin-top:10px"><button class="pill primary" id="impGo" style="min-height:44px">Import</button></div></div>`);
}
function doImport() {
  const { name: parsed, tracks } = parseImport($('impText').value);
  if (!tracks.length) { toast('Paste at least one song first.'); return; }
  const want = $('impName').value.trim() || parsed || 'Imported playlist';
  let name = want; for (let n = 2; lists[name]; n++) name = want + ' ' + n;
  lists[name] = tracks; save('lists', lists);
  closeSheet(); libOpen = name; show('lib');
  toast('Imported ' + tracks.length + ' song' + (tracks.length === 1 ? '' : 's'));
}

/* ---------- global clicks ---------- */
document.addEventListener('click', async e => {
  const nav = e.target.closest('nav button'); if (nav) { if (nav.dataset.v === 'lib') libOpen = null; show(nav.dataset.v); return; }
  const go = e.target.closest('[data-go]');
  if (go) {
    const g = go.dataset.go;
    if (g === 'settings') { closeSheet(); settingsSheet(); }
    else if (g === 'search') show('search');
    else if (g === 'lib') { libOpen = null; renderLib(); }
    else if (g.startsWith('pl:')) { libOpen = g.slice(3); show('lib'); }
    return;
  }
  const qb = e.target.closest('[data-q]'); if (qb) { doSearch(qb.dataset.q); return; }
  const ab = e.target.closest('[data-artist]'); if (ab) { goArtist(ab.dataset.artist); return; }
  const plb = e.target.closest('[data-pl]');
  if (plb) {
    const isL = libOpen === '__liked', arr = isL ? liked : lists[libOpen], name = isL ? 'Liked songs' : libOpen;
    if (plb.dataset.pl === 'play' && arr.length) { settings.shuffle = false; save('settings', settings); playNow(null, arr, 0, name); }
    if (plb.dataset.pl === 'shuffle' && arr.length) { settings.shuffle = true; save('settings', settings); const s = shuffle(arr); playNow(null, s, 0, name); }
    if (plb.dataset.pl === 'delete') {
      if (plb.dataset.sure) { delete lists[libOpen]; save('lists', lists); libOpen = null; renderLib(); toast('Playlist deleted'); }
      else { plb.dataset.sure = 1; toast('Tap the bin again to delete “' + name + '”'); setTimeout(() => delete plb.dataset.sure, 3000); }
    }
    return;
  }
  const m = e.target.closest('[data-m]');
  if (m) {
    const t = menuT, ctx = menuCtx || {}; const act = m.dataset.m;
    if (act === 'add') { addToSheet(t); return; }
    closeSheet();
    if (act === 'next') playNext(t);
    else if (act === 'queue') addQueue(t);
    else if (act === 'like') toggleLike(t);
    else if (act === 'radio') startRadio(t);
    else if (act === 'artist') goPage(t);
    else if (act === 'rmpl') { lists[ctx.pl].splice(ctx.i, 1); save('lists', lists); renderLib(); toast('Removed'); }
    else if (act === 'rmq') removeFromQueue(ctx.i);
    return;
  }
  const at = e.target.closest('[data-addto]'); if (at) { addTo(at.dataset.addto); return; }
  const sm = e.target.closest('[data-smode]'); if (sm) { if (sm.dataset.smode !== smode) { chan = null; smode = sm.dataset.smode; save('smode', smode); if (query) doSearch(query); else renderSearch(); } return; }
  const cb = e.target.closest('[data-chan]');
  if (cb && chan) { const a = cb.dataset.chan; if (a === 'close') { chan = null; renderSearch(); } else if (a === 'play' && chan.items.length) playNow(null, chan.items, 0, chan.title); else if (a === 'more') { const c = chan; loadChan(c).catch(er => { c.err = chanErr(er); c.loading = false; if (chan === c) renderSearch(); }); } return; }
  if (e.target.closest('#impOpen')) { importSheet(); return; }
  if (e.target.closest('#impGo')) { doImport(); return; }
  if (e.target.closest('#bCopy')) { const data = JSON.stringify({ lists, liked, history: history.slice(-100) }); try { await navigator.clipboard.writeText(data); toast('Backup copied. Paste it into Notes to keep it.'); } catch (er) { $('bText').value = data; toast('Copy the text in the box and keep it somewhere safe.'); } return; }
  if (e.target.closest('#bRest')) { try { const d = JSON.parse($('bText').value); if (d.lists && typeof d.lists === 'object') { lists = {}; for (const n in d.lists) lists[n] = (d.lists[n] || []).map(norm).filter(Boolean); } if (Array.isArray(d.liked)) liked = d.liked.map(norm).filter(Boolean); if (Array.isArray(d.history)) history = d.history.map(norm).filter(Boolean); if (Array.isArray(d.queue) && !queue.length) { queue = d.queue.map(norm).filter(Boolean); idx = queue.length ? 0 : -1; } persistAll(); save('history', history); closeSheet(); renderView(); toast('Backup restored'); } catch (er) { toast("That doesn't look like a Spin backup."); } return; }
  if (e.target.closest('#autoS') || e.target.closest('#autoT')) { settings.autoplay = !settings.autoplay; save('settings', settings); const b = e.target.closest('[role=switch]'); b.setAttribute('aria-checked', settings.autoplay); if (!settings.autoplay) { queue = queue.filter((t, i) => i <= idx || !t.auto); persistQ(); } else topUpAutoplay(); renderNP(); return; }

  const r = e.target.closest('[data-k]'); if (!r) return;
  const ent = reg.get(r.dataset.k); if (!ent) return;
  const { t, ctx } = ent;
  const act = (e.target.closest('[data-act]') || {}).dataset?.act || r.dataset.act;
  if (act === 'like') toggleLike(t);
  else if (act === 'menu') trackMenu(t, ctx);
  else if (act === 'radio') startRadio(t);
  else if (act === 'artist') goPage(t);
  else if (act === 'play') {
    if (ctx.kind === 'queue') playAt(ctx.i);
    else if (ctx.kind === 'pl') { const isL = ctx.pl === '__liked'; const arr = isL ? liked : lists[ctx.pl]; if (settings.shuffle) { const rest = shuffle(arr.filter((_, j) => j !== ctx.i)); playNow(null, [arr[ctx.i], ...rest], 0, isL ? 'Liked songs' : ctx.pl); } else playNow(null, arr, ctx.i, isL ? 'Liked songs' : ctx.pl); }
    else if (ctx.kind === 'search') playNow(t, null, 0, 'Search: ' + query);
    else if (ctx.kind === 'chan' && chan) playNow(null, chan.items, ctx.i, chan.title);
    else playNow(t, null, 0, ctx.from || 'Spin');
  }
});
document.addEventListener('submit', e => {
  if (e.target.id === 'newpl') { e.preventDefault(); const n = $('newplName').value.trim(); if (!n) return; if (!lists[n]) lists[n] = []; save('lists', lists); libOpen = n; renderLib(); toast('Playlist created'); }
  if (e.target.id === 'sheetNew') { e.preventDefault(); const n = $('sheetName').value.trim(); if (n) addTo(n); }
  if (e.target.id === 'keyForm') { e.preventDefault(); const v = $('keyIn').value.trim(); if (!v) return; key = v; save('key', key); for (const k in mem) delete mem[k]; closeSheet(); toast('Key saved'); renderView(); topUpAutoplay(); }
});
$('openSet').addEventListener('click', settingsSheet);

function removeFromQueue(i) {
  if (i === idx) { queue.splice(i, 1); if (queue.length) playAt(Math.min(i, queue.length - 1)); else stopAll(); return; }
  queue.splice(i, 1); if (i < idx) idx--; persistQ(); renderNP(); topUpAutoplay();
}

/* ---------- now playing screen ---------- */
const np = $('np'), vshell = $('vshell');
let isFull = false;
function placeVideo(anim, dy = 0) {
  if (anim) { vshell.classList.add('anim'); clearTimeout(placeVideo.h); placeVideo.h = setTimeout(() => vshell.classList.remove('anim'), 420); }
  let top, left, w, h;
  if (isFull) { const s = $('fullSlot'); top = s.offsetTop - np.scrollTop + dy; left = s.offsetLeft; w = s.offsetWidth; h = s.offsetHeight; }
  else { const r = $('miniSlot').getBoundingClientRect(); top = r.top; left = r.left; w = r.width; h = r.height; }
  Object.assign(vshell.style, { top: top + 'px', left: left + 'px', width: w + 'px', height: h + 'px' });
}
function openNP() { if (idx < 0) return; isFull = true; document.body.classList.add('full'); np.setAttribute('aria-hidden', 'false'); np.scrollTop = 0; renderNP(); placeVideo(true); }
function closeNP() { if (!isFull) return; isFull = false; np.style.transform = ''; document.body.classList.remove('full'); np.setAttribute('aria-hidden', 'true'); placeVideo(true); }
$('barT').addEventListener('click', openNP);
$('barT').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openNP(); } });
$('vtap').addEventListener('click', openNP);
$('npClose').addEventListener('click', closeNP);
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('scrim').classList.contains('on')) closeSheet(); else closeNP(); } });
np.addEventListener('scroll', () => requestAnimationFrame(() => placeVideo(false)), { passive: true });
addEventListener('resize', () => placeVideo(false));

/* swipe down to close */
let sy = null, dy = 0;
np.addEventListener('touchstart', e => { if (np.scrollTop > 0 || e.target.closest('input,#seek')) { sy = null; return; } sy = e.touches[0].clientY; dy = 0; }, { passive: true });
np.addEventListener('touchmove', e => {
  if (sy === null) return; dy = e.touches[0].clientY - sy;
  if (dy <= 0 || np.scrollTop > 0) { if (dy < 0) sy = null; np.classList.remove('drag'); np.style.transform = ''; placeVideo(false); return; }
  e.preventDefault(); np.classList.add('drag'); np.style.transform = `translateY(${dy}px)`; placeVideo(false, dy);
}, { passive: false });
np.addEventListener('touchend', () => { if (sy === null) return; np.classList.remove('drag'); if (dy > 110) closeNP(); else { np.style.transform = ''; placeVideo(true); } sy = null; });

function setTint(t) {
  const fallback = () => { let h = 0; for (const c of t.id) h = (h * 31 + c.charCodeAt(0)) % 360; apply(h, 42); };
  const apply = (h, s) => { const r = document.documentElement.style; r.setProperty('--tint', `hsl(${h} ${s}% 32%)`); r.setProperty('--tint2', `hsl(${h} ${Math.round(s * .8)}% 19%)`); };
  if (!t.thumb) return fallback();
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 24, 24);
      const d = x.getImageData(0, 0, 24, 24).data; let best = null; const bins = {};
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
        if (s < .22 || l < .12 || l > .88) continue;
        let h = mx === r ? ((g - b) / (mx - mn)) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4; h = Math.round(h * 60 + 360) % 360;
        const bin = Math.floor(h / 20); bins[bin] = bins[bin] || { n: 0, h: 0, s: 0 }; bins[bin].n += s; bins[bin].h += h * s; bins[bin].s += s * s;
      }
      for (const k in bins) if (!best || bins[k].n > best.n) best = bins[k];
      if (!best) return fallback();
      apply(Math.round(best.h / best.n), Math.round(Math.min(68, Math.max(30, best.s / best.n * 100))));
    } catch (er) { fallback(); }
  };
  img.onerror = fallback; img.src = t.thumb.replace('hqdefault', 'mqdefault');
}

function renderNP() {
  const t = cur();
  document.body.classList.toggle('has-track', !!t);
  document.body.classList.toggle('playing', playing);
  const pi = playing ? 'pause' : 'play';
  $('barPlay').innerHTML = icon(pi); $('barPlay').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('npPlay').innerHTML = icon(pi); $('npPlay').setAttribute('aria-label', playing ? 'Pause' : 'Play');
  $('npShuf').classList.toggle('on', settings.shuffle); $('npShuf').setAttribute('aria-pressed', settings.shuffle);
  $('npRep').classList.toggle('on', settings.repeat > 0); $('rep1').hidden = settings.repeat !== 2;
  $('npRep').setAttribute('aria-label', 'Repeat: ' + ['off', 'all', 'one song'][settings.repeat]);
  $('autoT').setAttribute('aria-checked', settings.autoplay);
  if (!t) return;
  $('barTitle').textContent = t.title; $('barArtist').textContent = t.artist;
  $('npTitle').textContent = t.title; $('npArtist').textContent = t.artist; $('npFrom').textContent = from;
  $('aboutArtist').textContent = 'More from ' + t.artist;
  $('npArtistSongs').innerHTML = icon('user') + (t.pod ? 'All episodes' : 'Their songs'); $('npRadio').hidden = !!t.pod;
  const lk = isLiked(t.id);
  for (const b of [$('npLike')]) { b.innerHTML = icon(lk ? 'heartf' : 'heart'); b.classList.toggle('on', lk); b.setAttribute('aria-label', lk ? 'Remove from Liked songs' : 'Like'); }
  $('lyrLink').href = 'https://genius.com/search?q=' + encodeURIComponent(t.artist + ' ' + t.title);
  const up = queue.slice(idx + 1, idx + 9);
  $('npQueue').innerHTML = up.map((x, j) => row(x, { kind: 'queue', noLike: true }, idx + 1 + j)).join('');
  const more = queue.length - idx - 1 - up.length;
  $('npQnote').textContent = up.length ? (more > 0 ? `And ${more} more` : '') : settings.autoplay ? (key ? 'Finding something similar…' : 'Add your YouTube key in Settings for autoplay.') : 'Nothing queued. Turn on Autoplay to keep the music going.';
  $('npQnote').style.display = $('npQnote').textContent ? '' : 'none';
}

/* ---------- playback ---------- */
/* Song start/end hooks. Ads are left out: during a YouTube ad the song's own clock
   doesn't move, so a song only counts as started once its time is past 0.5s and advancing. */
let startedId = null, lastC = -1;
function songStart(t) { document.body.classList.add('song-started'); /* design changes for song start go here */ }
function songEnd(t) { document.body.classList.remove('song-started'); /* design changes for song end go here */ }
function endSong() { if (startedId) { songEnd(cur()); startedId = null; } lastC = -1; }
function setBadge(on) {
  // Mute whenever the badge shows "Not playing"; unmute when it shows "Song playing".
  if (player && player.isMuted && player.isMuted() === on) { on ? player.unMute() : player.mute(); }
  if (document.body.classList.contains('song-on') === on) return;
  document.body.classList.toggle('song-on', on);
  $('songBadge').textContent = on ? 'Song playing' : 'Not playing';
}
function playAt(i) {
  if (i < 0 || i >= queue.length) return;
  endSong();
  idx = i; persistQ();
  const t = cur();
  if (t.q) { if (ready && playing) player.pauseVideo(); renderNP(); renderView(); setMedia(t); matchAndPlay(t); return; }
  if (ready) player.loadVideoById(t.id);
  setTint(t); renderNP(); renderView();
  requestAnimationFrame(() => placeVideo(false));
  setMedia(t); topUpAutoplay();
}
function stopAll() { endSong(); idx = -1; queue = []; persistQ(); if (ready) player.stopVideo(); playing = false; closeNP(); renderNP(); renderView(); }
function next(manual) {
  if (!queue.length) return;
  if (!manual && settings.repeat === 2) { player.seekTo(0, true); player.playVideo(); return; }
  if (idx + 1 < queue.length) return playAt(idx + 1);
  if (settings.repeat === 1) return playAt(0);
  if (settings.autoplay && key && !cur().pod) {
    toast('Finding something similar…');
    recommend(cur()).then(t => { if (t) { queue.push(t); persistQ(); playAt(queue.length - 1); } else toast('No new picks right now. Try Start radio.'); }).catch(e => toast(errText(e)));
    return;
  }
  playing = false; renderNP(); toast("That's the end of your queue");
}
function prev() { if (ready && player.getCurrentTime && player.getCurrentTime() > 4) { player.seekTo(0, true); return; } if (idx > 0) playAt(idx - 1); else if (ready) player.seekTo(0, true); }
function toggle() { if (!ready) return; if (idx < 0) { if (queue.length) playAt(0); return; } if (cur().q) { playAt(idx); return; } playing ? player.pauseVideo() : player.playVideo(); }
$('barPlay').addEventListener('click', toggle); $('npPlay').addEventListener('click', toggle);
$('barNext').addEventListener('click', () => next(true)); $('npNext').addEventListener('click', () => next(true));
$('npPrev').addEventListener('click', prev);
$('npLike').addEventListener('click', () => cur() && toggleLike(cur()));
$('npArtist').addEventListener('click', () => cur() && goPage(cur()));
$('npArtistSongs').addEventListener('click', () => cur() && goPage(cur()));
$('npRadio').addEventListener('click', () => cur() && startRadio(cur()));
$('npMore').addEventListener('click', () => cur() && trackMenu(cur(), { isCurrent: true }));
$('npShuf').addEventListener('click', () => {
  settings.shuffle = !settings.shuffle; save('settings', settings);
  const head = queue.slice(0, idx + 1), rest = queue.slice(idx + 1);
  const user = rest.filter(t => !t.auto), auto = rest.filter(t => t.auto);
  if (settings.shuffle) { save('unshuf', user.map(t => t.id)); queue = head.concat(shuffle(user), auto); }
  else { const order = load('unshuf', []); user.sort((a, b) => { const ia = order.indexOf(a.id), ib = order.indexOf(b.id); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib); }); queue = head.concat(user, auto); }
  persistQ(); renderNP(); toast(settings.shuffle ? 'Shuffle on' : 'Shuffle off');
});
$('npRep').addEventListener('click', () => { settings.repeat = (settings.repeat + 1) % 3; save('settings', settings); renderNP(); toast(['Repeat off', 'Repeating your queue', 'Repeating this song'][settings.repeat]); if (settings.repeat === 0) topUpAutoplay(); });

const seekR = $('seekR');
seekR.addEventListener('input', () => { seeking = true; const d = ready ? player.getDuration() : 0; $('tCur').textContent = fmt(d * seekR.value / 1000); });
seekR.addEventListener('change', () => { if (ready) { const d = player.getDuration(); player.seekTo(d * seekR.value / 1000, true); } seeking = false; });
setInterval(() => {
  if (!ready || idx < 0 || !player.getDuration) { setBadge(false); return; }
  const d = player.getDuration() || 0, c = player.getCurrentTime() || 0;
  const moving = playing && c > 0.5 && c !== lastC; lastC = c;
  if (moving && startedId !== cur().id) { startedId = cur().id; songStart(cur()); prefetchNext(); }
  setBadge(moving);
  $('barProg').firstElementChild.style.width = d ? (c / d * 100) + '%' : '0';
  if (isFull && !seeking) { seekR.value = d ? Math.round(c / d * 1000) : 0; $('tCur').textContent = fmt(c); }
  if (isFull) $('tDur').textContent = fmt(d);
  if (playing && countedId !== cur().id && c > 10) { countedId = cur().id; history.push(norm(cur())); if (history.length > 300) history = history.slice(-300); save('history', history); }
  if ('mediaSession' in navigator && d && navigator.mediaSession.setPositionState) { try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: 1 }); } catch (e) {} }
}, 500);

function setMedia(t) {
  if (!('mediaSession' in navigator) || !t) return;
  try { navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: from, artwork: t.thumb ? [{ src: t.thumb, sizes: '480x360', type: 'image/jpeg' }] : [] }); } catch (e) {}
}
if ('mediaSession' in navigator) {
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
  h('play', () => ready && player.playVideo()); h('pause', () => ready && player.pauseVideo());
  h('nexttrack', () => next(true)); h('previoustrack', prev);
  h('seekto', d => ready && player.seekTo(d.seekTime, true));
}

window.onYouTubeIframeAPIReady = () => {
  player = new YT.Player('yt', {
    width: '100%', height: '100%',
    playerVars: { playsinline: 1, rel: 0, origin: location.origin },
    events: {
      onReady: () => { ready = true; if (cur()) { if (!cur().q) player.cueVideoById(cur().id); setTint(cur()); setMedia(cur()); } },
      onStateChange: e => {
        const S = YT.PlayerState;
        if (e.data === S.PLAYING) playing = true;
        else if (e.data === S.PAUSED || e.data === S.CUED) playing = false;
        else if (e.data === S.ENDED) { playing = false; endSong(); next(false); }
        if (!playing) setBadge(false);
        renderNP();
      },
      onError: () => { toast("This one can't play outside YouTube. Skipping."); setTimeout(() => next(true), 900); }
    }
  });
};

/* ---------- boot ---------- */
renderView(); renderNP();
requestAnimationFrame(() => placeVideo(false));
if (cur()) setTint(cur());
const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.body.appendChild(s);
window.__spin = { get queue() { return queue; }, get idx() { return idx; } };
})();
