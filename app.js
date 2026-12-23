// 타임라인 — 그 사람의 공개 계정 · 비밀 계정 · DM
// 모든 데이터는 이 기기의 IndexedDB 에만 저장. AI 는 브라우저에서 Gemini API 를 바로 호출.
(() => {
  'use strict';

  // ───────────────────────────────── 저장소 (IndexedDB)
  const DB_NAME = 'timeline-app', DB_STORE = 'kv';
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((ok, no) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => no(r.error);
    });
    return dbp;
  }
  async function kvGet(k) {
    const d = await db();
    return new Promise((ok, no) => { const q = d.transaction(DB_STORE).objectStore(DB_STORE).get(k); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  }
  async function kvSet(k, v) {
    const d = await db();
    return new Promise((ok, no) => { const t = d.transaction(DB_STORE, 'readwrite'); t.objectStore(DB_STORE).put(v, k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); });
  }

  const BLANK = () => ({
    setup: false,
    char: { name: '', persona: '', world: '', aboutMe: '', voice: '', avoid: '', extra: '' },
    me: { name: '' },
    acc: {
      official: { display: '', handle: '', bio: '', avatar: '' },
      secret: { display: '', handle: '', bio: '', avatar: '' },
      mine: { display: '', handle: '', bio: '', avatar: '' },
    },
    dmWith: 'secret',
    tone: { official: '', secret: '' },
    ai: { keys: [''], model: '', backup: '', creativity: 1, maxMsgs: 3 },
    phone: { wall: '', contact: '', photo: '' },
  });
  const state = { cfg: BLANK(), dms: [], feed: [], notes: { text: '', count: 0 }, memos: [], photos: [], events: [], sms: [], calls: [], others: [], shop: [], loc: null, web: [], vids: [], gossip: [] };
  async function loadState() {
    const [cfg, dms, feed, notes] = await Promise.all(['cfg', 'dms', 'feed', 'notes'].map(kvGet));
    state.cfg = deepMerge(BLANK(), cfg || {});
    state.dms = dms || [];
    state.feed = feed || [];
    state.notes = notes || { text: '', count: 0 };
    const [memos, photos, events, sms, calls, others, shop, loc] = await Promise.all(['memos', 'photos', 'events', 'sms', 'calls', 'others', 'shop', 'loc'].map(kvGet));
    state.shop = shop || []; state.loc = loc || null;
    const [web, vids, gossip] = await Promise.all(['web', 'vids', 'gossip'].map(kvGet));
    state.web = web || []; state.vids = vids || []; state.gossip = gossip || [];
    state.memos = memos || []; state.photos = photos || []; state.events = events || []; state.sms = sms || []; state.calls = calls || []; state.others = others || [];
  }
  const persist = (part) => kvSet(part, state[part]);
  function deepMerge(base, add) {
    for (const k of Object.keys(add || {})) {
      if (add[k] && typeof add[k] === 'object' && !Array.isArray(add[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) deepMerge(base[k], add[k]);
      else base[k] = add[k];
    }
    return base;
  }

  // ───────────────────────────────── 작은 도구
  const q = (s, r = document) => r.querySelector(s);
  const qa = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rich = (s) => h(s)
    .replace(/(https?:\/\/[^\s<]+[^\s<.,!?)\]'"])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])([#@][^\s#@.,!?()]+)/g, '$1<span class="tagtxt">$2</span>');
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const touchy = () => matchMedia('(pointer: coarse)').matches;
  function since(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 60) return '방금';
    if (s < 3600) return `${Math.floor(s / 60)}분`;
    if (s < 86400) return `${Math.floor(s / 3600)}시간`;
    const d = new Date(ts), n = new Date();
    return `${d.getFullYear() !== n.getFullYear() ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  const clock = (ts) => { const d = new Date(ts), hr = d.getHours(); return `${hr < 12 ? '오전' : '오후'} ${hr % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const dayName = (ts) => { const d = new Date(ts); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`; };
  const fullStamp = (ts) => `${clock(ts)} · ${dayName(ts).replace(/ .요일$/, '')}`;
  const short = (n) => (n >= 1e4 ? (n / 1e4).toFixed(n >= 1e5 ? 0 : 1).replace(/\.0$/, '') + '만' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + '천' : String(n || ''));
  function grow(t) { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 260) + 'px'; }

  let toastT;
  function say(msg, ms = 2400) { const t = q('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), ms); }
  function dialog(inner, bind) {
    const m = q('#modal'), b = q('#modalBox');
    b.innerHTML = inner; m.hidden = false;
    return new Promise((done) => {
      const close = (v) => { m.hidden = true; b.innerHTML = ''; done(v); };
      m.onclick = (e) => { if (e.target === m) close(null); };
      bind(b, close);
    });
  }
  const confirmBox = (text, yes = '확인', red = false) => dialog(
    `<p>${h(text)}</p><div class="row2"><button class="btn soft" data-r="0">취소</button><button class="btn ${red ? 'red' : 'blue'}" data-r="1">${h(yes)}</button></div>`,
    (b, close) => { b.onclick = (e) => { const r = e.target.dataset.r; if (r) close(r === '1'); }; });
  const textBox = (title, value = '') => dialog(
    `<p><b>${h(title)}</b></p><textarea class="inp tall" id="tb"></textarea><div class="row2"><button class="btn soft" data-r="0">취소</button><button class="btn blue" data-r="1">저장</button></div>`,
    (b, close) => { const t = q('#tb', b); t.value = value; b.onclick = (e) => { const r = e.target.dataset.r; if (r) close(r === '1' ? t.value : null); }; });
  const choose = (items) => dialog(
    `<div class="choices">${items.map((it, i) => `<button data-i="${i}" class="${it.red ? 'redtxt' : ''}">${h(it.label)}</button>`).join('')}</div>`,
    (b, close) => { b.onclick = (e) => { const i = e.target.dataset.i; if (i != null) { close(null); items[+i].run(); } }; });
  function copyText(t) { (navigator.clipboard?.writeText(t) || Promise.reject()).then(() => say('복사했어요'), () => say('복사하지 못했어요')); }
  function holdable(el, fn) {
    let t = null, x = 0, y = 0, fired = false;
    el.addEventListener('touchstart', (e) => { fired = false; x = e.touches[0].clientX; y = e.touches[0].clientY; t = setTimeout(() => { t = null; fired = true; fn(); }, 480); }, { passive: true });
    el.addEventListener('touchmove', (e) => { if (t && (Math.abs(e.touches[0].clientX - x) > 9 || Math.abs(e.touches[0].clientY - y) > 9)) { clearTimeout(t); t = null; } }, { passive: true });
    el.addEventListener('touchend', () => { if (t) { clearTimeout(t); t = null; } });
    el.addEventListener('click', (e) => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } }, true);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!touchy()) fn(); });
  }

  // 화면 위에 겹치는 패널 (게시물 · 프로필 · 글쓰기)
  const layers = [];
  function openLayer(title, paint) { layers.push({ title, paint }); paintLayer(true); }
  function paintLayer(fresh) {
    const top = layers[layers.length - 1], pane = q('#layer');
    if (!top) { pane.hidden = true; return; }
    q('#layerTitle').textContent = top.title;
    const body = q('#layerBody'), foot = q('#layerFoot'), y = fresh ? 0 : body.scrollTop;
    foot.innerHTML = '';
    pane.hidden = false;            // 먼저 보이게 해야 안에서 focus(키보드)가 된다
    top.paint(body, foot);
    body.scrollTop = y;
  }
  function closeLayer() { layers.pop(); paintLayer(true); if (!layers.length) { q('#layer').classList.remove('onmini'); if (!q('#mini').hidden) paintMini(); else refresh(); } }
  q('#layerBack').onclick = closeLayer;

  // ───────────────────────────────── 계정 표시
  const ACC = ['official', 'secret', 'mine'];
  const ACC_LABEL = { official: '공계', secret: '비계', mine: '내 계정', fan: '다른 사람' };
  function who(acc, item) {
    if (acc === 'fan') return { display: item?.name || '익명', handle: item?.handle || '@user', bio: '', avatar: '' };
    const a = state.cfg.acc[acc] || {}, cn = state.cfg.char.name || '그 사람', mn = state.cfg.me.name || '나';
    const fallback = { official: [cn, '@' + 'official'], secret: [cn, '@' + 'secret'], mine: [mn, '@' + 'me'] }[acc];
    return { display: a.display || fallback[0], handle: a.handle || fallback[1], bio: a.bio || '', avatar: a.avatar || '' };
  }
  const FAN_TINT = ['#7aa6c2', '#c29b7a', '#8fbf8a', '#b48ac9', '#d38f8f', '#8fb8b8', '#c9b46a'];
  function face(acc, size = '', item) {
    const p = who(acc, item);
    if (acc === 'fan') { const n = [...(p.handle || 'x')].reduce((a, c) => a + c.charCodeAt(0), 0); return `<span class="face ${size}" style="background-color:${FAN_TINT[n % FAN_TINT.length]}">${h(p.display.slice(0, 1))}</span>`; }
    return p.avatar ? `<span class="face ${size}" style="background-image:url(${p.avatar})"></span>`
      : `<span class="face ${size} f-${acc}">${h(p.display.slice(0, 1))}</span>`;
  }
  const LOCK = '<svg class="lk" viewBox="0 0 24 24"><path fill="currentColor" d="M7 10V7.5a5 5 0 0 1 10 0V10h.5A2.5 2.5 0 0 1 20 12.5v7A2.5 2.5 0 0 1 17.5 22h-11A2.5 2.5 0 0 1 4 19.5v-7A2.5 2.5 0 0 1 6.5 10Zm2 0h6V7.5a3 3 0 0 0-6 0Z"/></svg>';
  const ICO_C = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M4.5 11a7.5 7.5 0 0 1 7.5-7.5h.5a7 7 0 0 1 7 7c0 4-3.3 7-7.4 7.4L7 21v-3.6A7.3 7.3 0 0 1 4.5 11Z"/></svg>';
  const ICO_H = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 20.3s-7.6-4.6-9-9.4C2 7.4 4.3 4.6 7.3 4.6c2 0 3.6 1.1 4.7 2.8 1.1-1.7 2.7-2.8 4.7-2.8 3 0 5.3 2.8 4.3 6.3-1.4 4.8-9 9.4-9 9.4z"/></svg>';
  const nameLine = (acc, item) => `<b>${h(who(acc, item).display)}</b>${acc === 'secret' ? LOCK : ''}`;

  // ───────────────────────────────── Gemini
  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const keys = () => state.cfg.ai.keys.map((k) => k.trim()).filter(Boolean);
  const usedUp = new Set();
  async function listModels(key) {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    if (!r.ok) throw new Error(r.status === 400 || r.status === 403 ? '키가 맞지 않아요' : `연결 실패 (${r.status})`);
    const j = await r.json();
    return (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, '')).filter((n) => /gemini/i.test(n) && !/(image|tts|audio|embedding|live|robotics|computer)/i.test(n));
  }
  async function gen({ system, turns, schema, temp, open }) {
    const ks = keys();
    if (!ks.length) throw new Error('설정에서 Gemini 키를 넣어 주세요');
    const models = [state.cfg.ai.model, state.cfg.ai.backup].filter(Boolean);
    if (!models.length) throw new Error('설정에서 모델을 골라 주세요');
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: turns,
      generationConfig: { temperature: temp ?? Number(state.cfg.ai.creativity ?? 1), ...(schema ? { responseMimeType: 'application/json', responseSchema: schema } : {}) },
      safetySettings: ['HARASSMENT', 'HATE_SPEECH', 'SEXUALLY_EXPLICIT', 'DANGEROUS_CONTENT'].map((c) => ({ category: 'HARM_CATEGORY_' + c, threshold: open && c === 'SEXUALLY_EXPLICIT' ? 'BLOCK_NONE' : 'BLOCK_ONLY_HIGH' })),
    };
    let last = '';
    for (const model of models) {
      for (const key of ks) {
        if (usedUp.has(key + model)) continue;
        for (let tryNo = 0; tryNo < 2; tryNo++) {
          let r;
          try {
            r = await fetch(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
            });
          } catch (e) { last = '인터넷 연결을 확인해 주세요'; break; }
          if (r.ok) {
            const j = await r.json();
            const text = (j.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
            if (!text) { last = '답이 비어 있어요 (내용이 막혔을 수 있어요)'; break; }
            if (!schema) return text;
            try { return JSON.parse(text); } catch { last = '답 형식이 이상해요'; break; }
          }
          if (r.status === 429) { usedUp.add(key + model); last = '무료 사용량을 다 썼어요'; break; }
          if (r.status >= 500 && tryNo === 0) { last = '구글 AI가 바빠요'; await wait(1800); continue; }
          last = r.status >= 500 ? '구글 AI가 바빠요' : r.status === 404 ? '모델 이름을 찾을 수 없어요' : `오류 ${r.status}`;
          break;
        }
      }
    }
    throw new Error(last || '답을 받지 못했어요');
  }

  // ───────────────────────────────── AI 에게 건네는 소개
  function sheetOf() {
    const c = state.cfg.char, me = state.cfg.me.name || '나', parts = [];
    parts.push(`# 역할\n너는 "${c.name || '그 사람'}"(으)로서 "${me}"와 SNS에서 지낸다. 아래 정보가 곧 너 자신이다.`);
    if (c.persona) parts.push(`# 어떤 사람인가\n${c.persona}`);
    if (c.world) parts.push(`# 세계관 · 배경 (게시판 글, 쇼핑, 위치, 다른 사람들 모두 이 세계에 맞춘다)\n${c.world}`);
    if (c.aboutMe) parts.push(`# ${me}는 이런 사람\n${c.aboutMe}`);
    if (c.voice) parts.push(`# 말하는 방식\n${c.voice}`);
    if (c.avoid) parts.push(`# 넘지 않는 선\n${c.avoid}`);
    if (c.extra) parts.push(`# ${me}의 부탁\n${c.extra}`);
    const o = who('official'), s = who('secret'), m = who('mine');
    parts.push(`# SNS\n- 공개 계정 ${o.display}(${o.handle}): ${state.cfg.tone.official || '누구나 보는 곳. 단정하고 공식적인 말투. 근황·일정·감사 인사. 사생활과 연애는 드러내지 않는다.'}\n` +
      `- 비밀 계정 ${s.display}(${s.handle}): ${state.cfg.tone.secret || `가까운 사람만 보는 곳. 꾸밈없는 혼잣말, 투정, 속마음, ${me} 생각. 짧고 즉흥적.`}\n` +
      `- ${me}의 계정 ${m.display}(${m.handle}). 두 계정 모두 서로 팔로우하는 사이.\n- ${me}와는 ${state.cfg.dmWith === 'official' ? '공개' : '비밀'} 계정으로 DM을 주고받는다.`);
    if (state.notes.text) parts.push(`# 메모장 (${me}에 대해 적어 둔 것)\n${state.notes.text}`);
    if (c.voice || c.extra || c.persona) parts.push(`# 꼭 지킬 것\n- 위 설정에 적힌 말버릇, 호칭, 섞어 쓰는 외국어 표현 같은 특징을 DM·글·댓글 어디서든 살려서 써. 설정에서 '자주' 쓴다고 한 건 실제로 자주 써.\n- 지금까지의 대화 말투가 설정과 다르면 설정을 따른다.` + (c.extra ? `\n- ${me}의 부탁은 반드시 지킨다.` : ''));
    const now = new Date();
    if (state.loc?.place) parts.push(`# 지금 네가 있는 곳 (${me}와 쓰는 커플 위치 앱에 보이는 것)\n${state.loc.place}${state.loc.area ? ' · ' + state.loc.area : ''} · ${state.loc.status === 'moving' ? '이동 중' : '머무는 중'} (${since(state.loc.ts)} 전 기준)`);
    if (state.shop.length) parts.push(`# 최근 네 온라인 주문\n` + state.shop.slice(-5).map((o) => `- ${o.item} (${o.status})`).join('\n'));
    if (state.web.length) parts.push(`# 최근 네 검색 기록\n` + state.web.slice(-5).map((w) => `- ${w.q}`).join('\n'));
    const gs = state.gossip.filter((g) => g.board === 'two').slice(-3);
    if (gs.length) parts.push(`# 요즘 익명 게시판에 도는 너희 얘기 (네가 봤을 수도, 못 봤을 수도)\n` + gs.map((g) => `- ${g.title}`).join('\n'));
    if (state.vids.length) parts.push(`# ${me}와 같이 쓰는 동영상 계정의 최근 기록\n` + state.vids.slice(-6).map((v) => `- ${v.who === 'user' ? me : '네'}가 봄: ${v.title}`).join('\n'));
    const soon = upcoming(14);
    if (soon.length) parts.push(`# ${me}의 캘린더 (다가오는 일정, 알고 있어도 자연스러운 것만 언급)\n` + soon.map((e) => `- ${e.date}${e.date === ymd(new Date()) ? ' (오늘)' : ''}: ${e.title}`).join('\n'));
    parts.push(`# 지금\n${dayName(now.getTime())} ${clock(now.getTime())}`);
    return parts.join('\n\n');
  }
  function talkItems() {     // DM · 문자 · 통화를 시간순으로 한데 모으기
    const out = [];
    for (const d of state.dms) if (d.who !== 'sys') out.push({ ch: d.call ? '통화' : 'DM', who: d.who, body: d.body, image: d.image, ts: d.ts });
    for (const m of state.sms) out.push({ ch: '문자', who: m.who, body: m.body, image: m.image, ts: m.ts });
    for (const c of state.calls) for (const l of c.lines || []) out.push({ ch: '통화', who: l.who, body: l.body, ts: l.ts });
    return out.sort((a, b) => a.ts - b.ts);
  }
  function dmTranscript(n = 30, skip) {
    const me = state.cfg.me.name || '나', cn = state.cfg.char.name || '그 사람';
    return talkItems().filter((d) => d.ch !== skip).slice(-n).map((d) => `[${d.ch}] ${d.who === 'user' ? me : cn}: ${d.image ? '(사진) ' : ''}${d.body || ''}`).join('\n') || '(아직 없음)';
  }
  function feedDigest(n = 10) {
    return state.feed.slice(-n).map((p) => `${who(p.by).display}[${ACC_LABEL[p.by]}] ${since(p.ts)} 전: ${p.body}${p.quote ? ` (인용: ${p.quote.name} "${p.quote.text}")` : ''}` +
      (p.comments || []).slice(-3).map((c) => `\n   └ ${who(c.by, c).display}[${ACC_LABEL[c.by]}]: ${c.body}`).join('')).join('\n') || '(아직 없음)';
  }

  // ───────────────────────────────── 탭
  let tab = 'home';
  function goTab(t) {
    tab = t;
    for (const x of ['home', 'dm']) q('#t-' + x).hidden = x !== t;
    qa('.navbar button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    if (t === 'dm') { q('#dmBadge').hidden = true; markDMSeen(); }
    refresh(true);
  }
  qa('.navbar button').forEach((b) => (b.onclick = () => goTab(b.dataset.t)));
  function refresh(top) {
    if (layers.length) return paintLayer(false);
    if (tab === 'home') drawFeed(top);
    if (tab === 'dm') drawDM(true);
  }

  // ───────────────────────────────── 홈 타임라인
  let view = 'all', making = false;
  qa('#tabsTop button').forEach((b) => (b.onclick = () => { view = b.dataset.v; qa('#tabsTop button').forEach((x) => x.classList.toggle('on', x === b)); drawFeed(true); }));
  function quoteBox(qt) {
    if (!qt || !qt.text) return '';
    return `<div class="qt"><div class="twh">${face('fan', 'xs', qt)}<b>${h(qt.name)}</b><span class="hd">${h(qt.handle)}</span></div><div class="qtt">${rich(qt.text)}</div></div>`;
  }
  function card(p, inThread) {
    const likes = (p.likeCount || 0) + (p.iLiked ? 1 : 0);
    return `<article class="tw" data-id="${p.id}">
      ${p.by === 'fan' ? `<span class="fbtn">${face('fan', '', p)}</span>` : `<button class="fbtn" data-acc="${p.by}">${face(p.by)}</button>`}
      <div class="twb"><div class="twh">${nameLine(p.by, p)}<span class="hd">${h(who(p.by, p).handle)}</span><span class="hd">· ${since(p.ts)}</span><button class="dots" data-dots="${p.id}">···</button></div>
      <div class="twt">${rich(p.body)}</div>${quoteBox(p.quote)}
      ${inThread ? '' : `<div class="twa"><button data-open="${p.id}">${ICO_C}<span>${(p.comments || []).length || ''}</span></button>
        <button data-heart="${p.id}" class="${p.iLiked ? 'red' : ''}">${ICO_H}<span>${short(likes)}</span></button></div>
        ${p.by === 'mine' && p.charLiked ? `<div class="byline">${ICO_H}${h(who(state.cfg.dmWith).display)}님이 마음에 들어 합니다</div>` : ''}`}</div></article>`;
  }
  function drawFeed(top) {
    const box = q('#feed'), y = top ? 0 : box.scrollTop;
    const list = state.feed.filter((p) => view === 'all' || p.by === view).slice().reverse();
    const genLabel = { all: '새 글 불러오기', official: '공계 새 글 불러오기', secret: '비계 새 글 불러오기' }[view];
    box.innerHTML = (genLabel ? `<div class="genbar"><button id="gen" class="btn blue" ${making ? 'disabled' : ''}>${making ? '새 글 쓰는 중…' : genLabel}</button></div>` : '') +
      (list.length ? list.map((p) => card(p)).join('') : `<div class="none">${view === 'mine' ? '아직 내가 쓴 글이 없어요.<br>＋ 버튼으로 첫 글을 써 보세요.' : '아직 글이 없어요.<br>위의 버튼을 눌러 보세요.'}</div>`);
    box.scrollTop = y;
    if (q('#gen')) q('#gen').onclick = () => makePosts(view);
    wireCards(box);
  }
  function wireCards(root) {
    qa('.tw', root).forEach((el) => {
      const id = el.dataset.id;
      el.onclick = (e) => { if (e.target.closest('[data-heart],[data-acc],[data-dots],a') || el.dataset.parent || el.classList.contains('focus')) return; showPost(id); };
      holdable(el, () => postMenu(id, el.dataset.parent));
    });
    qa('[data-heart]', root).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); heart(b.dataset.heart); }));
    qa('[data-acc]', root).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); showProfile(b.dataset.acc); }));
    qa('[data-dots]', root).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); postMenu(b.dataset.dots, b.closest('.tw')?.dataset.parent); }));
  }
  const findPost = (id) => state.feed.find((p) => p.id === id);
  async function heart(id) { const p = findPost(id); if (!p) return; p.iLiked = !p.iLiked; await persist('feed'); refresh(); }
  function postMenu(id, parent) {
    if (parent) {
      const p = findPost(parent), c = p?.comments.find((x) => x.id === id);
      if (!c) return;
      return choose([
        { label: '복사', run: () => copyText(c.body) },
        { label: '댓글 삭제', red: true, run: async () => { if (await confirmBox('이 댓글을 지울까요?', '삭제', true)) { p.comments = p.comments.filter((x) => x.id !== id); await persist('feed'); refresh(); } } },
      ]);
    }
    const p = findPost(id); if (!p) return;
    choose([
      { label: '복사', run: () => copyText(p.body) },
      { label: '게시물 삭제', red: true, run: async () => { if (await confirmBox('이 게시물을 지울까요?', '삭제', true)) { state.feed = state.feed.filter((x) => x.id !== id); await persist('feed'); if (layers.length) closeLayer(); else refresh(); } } },
    ]);
  }

  // 전체 탭: 공계 글은 2~3번 누를 때 한 번꼴 (2번째엔 반반, 3번째엔 꼭)
  function officialTurn() {
    let gap = 0; try { gap = Number(localStorage.getItem('tl-pubgap')) || 0; } catch {}
    return gap >= 2 || (gap === 1 && Math.random() < 0.5);
  }
  function noteOfficial(posted) { try { localStorage.setItem('tl-pubgap', posted ? '0' : String((Number(localStorage.getItem('tl-pubgap')) || 0) + 1)); } catch {} }
  async function makePosts(only = 'all') {
    if (making) return;
    const withPub = only === 'all' && officialTurn();
    const kinds = only === 'all' ? (withPub ? ['official', 'secret'] : ['secret']) : [only];
    making = true; refresh();
    try {
      const me = state.cfg.me.name || '나';
      const res = await gen({
        system: sheetOf(),
        turns: [{ role: 'user', parts: [{ text:
          `[최근 ${me}와 나눈 DM·문자·통화]\n${dmTranscript(40)}\n\n[지금까지 올라온 글]\n${feedDigest(12)}\n\n` +
          (only === 'official' ? `지금 공개 계정에만 새로 올릴 글을 1~2개 정해 줘. 비밀 계정 글은 만들지 마.\n`
            : only === 'secret' ? `지금 비밀 계정에만 새로 올릴 글을 1~3개 정해 줘. 공개 계정 글은 만들지 마.\n`
            : withPub ? `지금 SNS에 새로 올릴 글을 정해 줘. 공개 계정 1개, 비밀 계정 1~2개.\n`
            : `지금 비밀 계정에 새로 올릴 글을 1~3개 정해 줘. 이번엔 공개 계정 글은 만들지 마.\n`) +
          `- DM에서 느낀 감정과 요즘 일상이 자연스럽게 묻어나게. 이미 올린 글과 겹치지 않게.\n` +
          `- 공개 계정에는 ${me}와의 사적인 대화나 관계를 절대 드러내지 마.\n` +
          `- 각 글 280자 이내. 공개 계정 글의 likes 는 팬 반응을 생각한 숫자, 비밀 계정은 0~5.\n` +
          `- 공개 계정 글에는 그 글을 본 여러 사람(팬, 동료, 지나가던 사람 등)이 단 댓글 replies 를 2~4개 함께 만들어. 사람마다 말투를 다르게, name 은 그럴듯한 SNS 닉네임, handle 은 @로 시작하는 영어 아이디. 비밀 계정 글에는 replies 를 비워 둬.\n` +
          `- 가끔(글 서너 개에 하나 정도)은 다른 사람이 쓴 공감되는 글을 인용해서 한마디 얹는 '인용 글'로 써도 좋아. 그때 quote 에 원글(name·handle·text)을 넣고, text 에는 네 코멘트만. 원글은 일상 공감, 짤 같은 한 줄, 요즘 화제처럼 그럴듯하게. 인용이 아니면 quote 는 비워 둬.` }] }],
        schema: { type: 'OBJECT', properties: { posts: { type: 'ARRAY', items: { type: 'OBJECT', properties: { account: { type: 'STRING', enum: kinds }, text: { type: 'STRING' }, likes: { type: 'INTEGER' }, quote: { type: 'OBJECT', properties: { name: { type: 'STRING' }, handle: { type: 'STRING' }, text: { type: 'STRING' } } }, replies: { type: 'ARRAY', items: { type: 'OBJECT', properties: { name: { type: 'STRING' }, handle: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['name', 'text'] } } }, required: ['account', 'text'] } } }, required: ['posts'] },
      });
      const now = Date.now(), list = (res.posts || []).filter((p) => p.text && kinds.includes(p.account));
      list.forEach((p, i) => {
        const ts = now - (list.length - 1 - i) * 5 * 60000;
        const fans = p.account === 'official' ? (p.replies || []).filter((r) => r && r.text).slice(0, 5) : [];
        const qt = p.quote && String(p.quote.text || '').trim() ? { name: String(p.quote.name || '익명').slice(0, 30), handle: (String(p.quote.handle || '').trim().replace(/^@*/, '@') || '@user').slice(0, 30), text: String(p.quote.text).trim().slice(0, 400) } : null;
        state.feed.push({ id: newId(), by: p.account, body: String(p.text).trim().slice(0, 600), ts, likeCount: Math.max(0, p.likes | 0), ...(qt ? { quote: qt } : {}),
          comments: fans.map((r, k) => ({ id: newId(), by: 'fan', name: String(r.name || '익명').slice(0, 30), handle: (String(r.handle || '').trim().replace(/^@*/, '@') || '@user').slice(0, 30), body: String(r.text).trim().slice(0, 300), ts: Math.min(Date.now(), ts + (k + 1) * 40000) })) });
      });
      await persist('feed');
      if (only === 'all') noteOfficial(list.some((p) => p.account === 'official'));
      say(list.length ? '새 글이 올라왔어요' : '이번엔 올릴 글이 없대요');
    } catch (e) { say(e.message, 3500); }
    making = false; refresh(true);
  }

  // 게시물 자세히 + 댓글
  let answering = false;
  function showPost(id) {
    openLayer('게시물', (body, foot) => {
      const p = findPost(id);
      if (!p) { body.innerHTML = '<div class="none">지워진 게시물이에요</div>'; return; }
      const likes = (p.likeCount || 0) + (p.iLiked ? 1 : 0);
      body.innerHTML = `<div class="tw focus" data-id="${p.id}"><div class="fhead"><button data-acc="${p.by}">${face(p.by)}</button><div><div class="twh">${nameLine(p.by)}</div><div class="hd">${h(who(p.by).handle)}</div></div><button class="dots" data-dots="${p.id}">···</button></div>
        <div class="ftext">${rich(p.body)}</div>${quoteBox(p.quote)}<div class="fwhen">${fullStamp(p.ts)}</div>
        <div class="twa wide"><span>${ICO_C}<span>${(p.comments || []).length || ''}</span></span><button data-heart="${p.id}" class="${p.iLiked ? 'red' : ''}">${ICO_H}<span>${short(likes)}</span></button></div>
        ${p.by === 'mine' && p.charLiked ? `<div class="byline">${ICO_H}${h(who(state.cfg.dmWith).display)}님이 마음에 들어 합니다</div>` : ''}</div>` +
        (p.comments || []).map((c) => card({ id: c.id, by: c.by, body: c.body, ts: c.ts, name: c.name, handle: c.handle }, true).replace('<article class="tw"', `<article class="tw" data-parent="${p.id}"`)).join('') +
        (answering && needsAnswer(p) ? `<div class="writing">${h(who(p.by === 'mine' ? state.cfg.dmWith : p.by).display)}님이 답글을 쓰고 있어요…</div>` : '');
      wireCards(body);
      foot.innerHTML = `<form class="cbar" id="cform"><textarea id="cin" rows="1" placeholder="답글 달기"></textarea><button class="btn blue sm" id="csend" disabled>답글</button></form>`;
      const t = q('#cin', foot), b = q('#csend', foot);
      t.oninput = () => { grow(t); b.disabled = !t.value.trim(); };
      q('#cform', foot).onsubmit = async (e) => {
        e.preventDefault();
        const v = t.value.trim(); if (!v || b.disabled) return;
        b.disabled = true; t.value = ''; grow(t);
        p.comments = p.comments || [];
        p.comments.push({ id: newId(), by: 'mine', body: v, ts: Date.now() });
        await persist('feed'); paintLayer(false);
        q('#layerBody').scrollTop = 1e6;
        answerComments();
      };
    });
  }
  function needsAnswer(p) {
    const cs = p.comments || [];
    const isChar = (c) => c.by === 'official' || c.by === 'secret';
    const lastChar = Math.max(0, ...cs.filter(isChar).map((c) => c.ts));
    return cs.some((c) => c.by === 'mine' && c.ts > lastChar) || (p.by === 'mine' && !cs.some(isChar));
  }
  async function answerComments() {
    if (answering) return;
    answering = true; refresh();
    try {
      for (let round = 0; round < 3; round++) {
        const todo = state.feed.filter(needsAnswer).slice(-4);
        if (!todo.length) break;
        for (const p of todo) {
          const me = state.cfg.me.name || '나';
          const thread = (p.comments || []).map((c) => `${who(c.by, c).display}[${ACC_LABEL[c.by]}]: ${c.body}`).join('\n') || '(댓글 없음)';
          const mineNote = p.by === 'mine'
            ? `이건 ${me}가 올린 글이야. 공개·비밀 중 어울리는 계정으로 댓글을 달아 (다른 사람 눈을 의식하면 공개, 아니면 비밀). 마음에 드는지(like)도 정해.`
            : `이건 네 ${ACC_LABEL[p.by]} 글이고 ${me}가 댓글을 달았어. 같은 계정으로 답글을 달아.`;
          const r = await gen({
            system: sheetOf(),
            turns: [{ role: 'user', parts: [{ text: `[최근 대화]\n${dmTranscript(12)}\n\n[글] ${who(p.by).display}[${ACC_LABEL[p.by]}]: ${p.body}\n[댓글]\n${thread}\n\n${mineNote}\n- 1~2문장, 계정 분위기에 맞게.` }] }],
            schema: { type: 'OBJECT', properties: { account: { type: 'STRING', enum: ['official', 'secret'] }, text: { type: 'STRING' }, like: { type: 'BOOLEAN' } }, required: ['text'] },
          });
          const acc = p.by === 'mine' ? (r.account === 'official' ? 'official' : 'secret') : p.by;
          if (r.text) (p.comments = p.comments || []).push({ id: newId(), by: acc, body: String(r.text).trim().slice(0, 400), ts: Date.now() });
          if (p.by === 'mine' && r.like) p.charLiked = true;
          await persist('feed'); refresh();
        }
      }
    } catch (e) { say(e.message + ' — 다시 댓글을 달면 다시 시도해요', 3800); }
    answering = false; refresh();
  }

  // 내 글 쓰기
  q('#fab').onclick = () => openLayer('새 게시물', (body, foot) => {
    // 아이폰은 키보드가 아래를 가려서, 게시 버튼을 위에 둔다
    body.innerHTML = `<div class="ctop"><span class="cnt" id="pcnt">0 / 280</span><button class="btn blue sm" id="post" disabled>게시하기</button></div>` +
      `<div class="compose">${face('mine')}<textarea id="pin" maxlength="280" placeholder="무슨 일이 있었나요?"></textarea></div>`;
    const t = q('#pin', body), b = q('#post', body);
    // 아이폰은 버튼을 누른 그 순간에 바로 focus 해야 키보드가 올라온다
    t.focus({ preventScroll: true });
    q('.compose', body).onclick = () => t.focus();
    const upd = () => { q('#pcnt', body).textContent = `${t.value.length} / 280`; b.disabled = !t.value.trim(); };
    t.oninput = upd; t.onkeyup = upd; t.addEventListener('compositionend', upd);
    b.onclick = async () => {
      const v = t.value.trim(); if (!v) return;
      b.disabled = true;
      state.feed.push({ id: newId(), by: 'mine', body: v, ts: Date.now(), likeCount: 0, comments: [] });
      await persist('feed');
      layers.length = 0; paintLayer(true); view = 'all'; qa('#tabsTop button').forEach((x) => x.classList.toggle('on', x.dataset.v === 'all'));
      goTab('home'); say('게시했어요');
      answerComments();
    };
  });

  // 프로필
  function showProfile(acc) {
    const p = who(acc);
    openLayer(p.display, (body) => {
      const list = state.feed.filter((x) => x.by === acc).slice().reverse();
      body.innerHTML = `<div class="cover c-${acc}"></div><div class="pinfo">${face(acc, 'xl')}<h2>${nameLine(acc)}</h2><div class="hd">${h(p.handle)}</div>${p.bio ? `<p class="bio">${rich(p.bio)}</p>` : ''}
        <div class="hd">게시물 <b>${list.length}</b>${acc !== 'mine' ? ' · <span class="pill">맞팔로우</span>' : ''}</div></div>` +
        (list.length ? list.map((x) => card(x)).join('') : '<div class="none">아직 글이 없어요</div>');
      wireCards(body);
    });
  }
  q('#meFace').onclick = () => showProfile('mine');

  // ───────────────────────────────── DM
  let replying = false, queued = false, replyTimer = null, lastFail = false;
  function drawDM(bottom) {
    const box = q('#dmBox'), acc = state.cfg.dmWith === 'official' ? 'official' : 'secret', p = who(acc);
    q('#dmHead').innerHTML = `<button data-acc="${acc}" class="fbtn">${face(acc, 'sm')}</button><div class="dmn"><div>${nameLine(acc)}</div><div class="hd">${h(p.handle)}</div></div>`;
    q('#dmHead [data-acc]').onclick = () => showProfile(acc);
    let html = `<div class="dmintro">${face(acc, 'lg')}<div>${nameLine(acc)}</div><div class="hd">${h(p.handle)}</div>${p.bio ? `<p class="bio">${rich(p.bio)}</p>` : ''}</div>`;
    const shown = state.dms.filter((d) => !d.call);
    if (!shown.length) html += '<div class="none">먼저 인사해 보세요 👋</div>';
    const lastUser = [...shown].reverse().find((d) => d.who === 'user');
    shown.forEach((d, i) => {
      const prev = shown[i - 1], next = shown[i + 1];
      if (!prev || new Date(prev.ts).toDateString() !== new Date(d.ts).toDateString()) html += `<div class="dmday">${dayName(d.ts)}</div>`;
      if (d.who === 'sys') { html += `<div class="callrec" data-call="${d.callId}"><span class="cic">${ICO_CALL}</span><div><b>음성통화</b><div class="hd">${callLen(d.dur)} · ${clock(d.ts)}</div></div><span class="hd">›</span></div>`; return; }
      const end = !next || next.who !== d.who || next.ts - d.ts > 120000;
      const big = !d.image && /^(\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f){1,8}$/u.test((d.body || '').replace(/\s/g, '')) && !/^[\d#*]+$/.test(d.body.trim());
      const content = d.image ? `<img class="dmimg" src="${d.image}" alt="사진">${d.body ? `<div class="bb">${rich(d.body)}</div>` : ''}`
        : big ? `<div class="bigmoji">${h(d.body)}</div>` : `<div class="bb">${d.heart ? '<i class="hrt">❤️</i>' : ''}${rich(d.body)}</div>`;
      const retry = lastFail && !replying && d === lastUser && !shown.slice(i + 1).some((x) => x.who === 'char');
      html += `<div class="msg ${d.who === 'user' ? 'me' : 'them'} ${prev && prev.who !== d.who ? 'sp' : ''} ${end ? 'end' : ''}" data-id="${d.id}">${content}` +
        `${end || retry ? `<div class="mt">${retry ? '<button class="again" id="again">↻ 다시</button>' : ''}${end ? clock(d.ts) : ''}</div>` : ''}</div>`;
    });
    if (replying) html += '<div class="msg them sp end dots3"><div class="bb"><i></i><i></i><i></i></div></div>';
    const keep = !bottom && box.scrollHeight - box.scrollTop - box.clientHeight > 80, y = box.scrollTop;
    box.innerHTML = html;
    box.scrollTop = keep ? y : box.scrollHeight;
    qa('.msg[data-id]', box).forEach((m) => qa('.bb, .dmimg, .bigmoji', m).forEach((el) => holdable(el, () => dmMenu(m.dataset.id))));
    qa('.dmimg', box).forEach((im) => (im.onclick = () => openLayer('사진', (b) => (b.innerHTML = `<div class="photo"><img src="${im.src}" alt=""></div>`))));
    const again = q('#again', box); if (again) again.onclick = () => { lastFail = false; reply(); };
    qa('.callrec', box).forEach((el) => (el.onclick = () => showCallLog(el.dataset.call)));
  }
  function dmMenu(id) {
    const d = state.dms.find((x) => x.id === id); if (!d) return;
    choose([
      { label: d.heart ? '하트 빼기' : '❤️ 하트', run: async () => { d.heart = !d.heart; await persist('dms'); refresh(); } },
      { label: '수정', run: async () => { const v = await textBox('메시지 수정', d.body); if (v != null) { d.body = v; await persist('dms'); refresh(); } } },
      { label: '복사', run: () => copyText(d.body || '') },
      { label: '삭제', red: true, run: async () => { if (await confirmBox('이 메시지를 지울까요?', '삭제', true)) { state.dms = state.dms.filter((x) => x.id !== id); await persist('dms'); refresh(); } } },
    ]);
  }
  const dmIn = q('#dmIn');
  dmIn.oninput = () => grow(dmIn);
  dmIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touchy()) { e.preventDefault(); sendDM(); } });
  q('#dmForm').onsubmit = (e) => { e.preventDefault(); sendDM(); dmIn.focus(); };
  async function sendDM(image) {
    const v = image ? '' : dmIn.value.trim();
    if (!v && !image) return;
    if (!image) { dmIn.value = ''; grow(dmIn); }
    state.dms.push({ id: newId(), who: 'user', body: v, image: image || '', ts: Date.now() });
    lastFail = false;
    await persist('dms'); drawDM(true);
    clearTimeout(replyTimer);
    replyTimer = setTimeout(reply, 1500);       // 연달아 보내면 모아서 한 번에 답
  }
  async function reply() {
    replyTimer = null;
    if (replying) { queued = true; return; }
    replying = true; queued = false; refresh();
    try {
      const me = state.cfg.me.name || '나', max = Math.min(8, Math.max(1, state.cfg.ai.maxMsgs | 0 || 3));
      const turns = [];
      for (const d of state.dms.slice(-40)) {
        if (d.who === 'sys') { const pr = turns[turns.length - 1], t = { text: `(방금 ${callLen(d.dur)} 동안 음성통화를 했어)` }; if (pr && pr.role === 'user') pr.parts.push(t); else turns.push({ role: 'user', parts: [t] }); continue; }
        const role = d.who === 'user' ? 'user' : 'model';
        const parts = [];
        if (d.image && d.ts > Date.now() - 6 * 3600000) parts.push({ inlineData: { mimeType: 'image/jpeg', data: d.image.split(',')[1] } });
        else if (d.image) parts.push({ text: '(사진)' });
        if (d.body) parts.push({ text: d.body });
        if (!parts.length) continue;
        const prev = turns[turns.length - 1];
        if (prev && prev.role === role) prev.parts.push(...parts); else turns.push({ role, parts });
      }
      if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', parts: [{ text: '(대화 시작)' }] });
      if (turns[turns.length - 1].role !== 'user') { replying = false; refresh(); return; }
      const sys = sheetOf() + `\n\n# 지금 할 일\n${me}와 SNS DM 중이야. 실제 DM처럼 답해.\n- 메시지 1~${max}개로 나눠 보내. 각각 짧게.\n- 지문·괄호 속 행동 묘사 없이 보낼 말만.\n` +
        `- 최근 SNS 글이 대화에 이어지면 자연스럽게 언급해도 돼.\n\n# 최근 SNS\n${feedDigest(6)}\n\n# 최근 문자·통화 (같은 사람과 다른 곳에서 나눈 대화, 참고)\n${dmTranscript(12, 'DM')}`;
      const r = await gen({ system: sys, turns, schema: { type: 'OBJECT', properties: { messages: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['messages'] } });
      const out = (r.messages || []).map((m) => String(m).trim()).filter(Boolean).slice(0, max);
      if (!out.length) throw new Error('답이 비어 있어요');
      for (let i = 0; i < out.length; i++) {
        if (i) { await wait(Math.min(1600, 350 + out[i].length * 25)); }
        state.dms.push({ id: newId(), who: 'char', body: out[i], ts: Date.now() });
        await persist('dms');
        if (tab === 'dm' && !layers.length && !q('#app').hidden) { drawDM(true); markDMSeen(); } else q('#dmBadge').hidden = false;
      }
      tidyNotes(); maybeOthers();
    } catch (e) { lastFail = true; say(e.message, 3500); }
    replying = false;
    refresh();
    if (queued) reply();
  }
  q('#dmPic').onchange = async function () {
    const f = this.files?.[0]; this.value = '';
    if (!f) return;
    try { sendDM(await shrink(f, 900, 0.82)); } catch { say('사진을 열지 못했어요'); }
  };
  async function shrink(file, edge, quality) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', quality);
  }

  // ───────────────────────────────── 음성통화 (화면만 통화처럼, 대화는 글자로)
  const ICO_CALL = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M6.6 3.5h2.6l1.4 4-2 1.3a11 11 0 0 0 6.6 6.6l1.3-2 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z"/></svg>';
  function callLen(sec) { sec = Math.max(0, Math.round(sec || 0)); const m = Math.floor(sec / 60), s2 = sec % 60; return m ? `${m}분 ${s2}초` : `${s2}초`; }
  const call = { id: '', start: 0, tick: null, busy: false, again: false, el: null };
  function startCall() {
    if (call.id) return;
    call.id = newId(); call.start = 0; call.busy = false; call.again = false; call.lines = [];
    const el = document.createElement('div');
    el.className = 'callscr';
    el.innerHTML = `<div class="cstate" id="cState">연결 중…</div><div class="cface ring">${contactFace('xxl')}</div><div class="cname">${h(contactName())}</div>
      <div class="clines" id="cLines"></div>
      <form class="cinput" id="cForm" autocomplete="off"><textarea id="cIn" rows="1" placeholder="말하기…"></textarea><button class="cbtn send" aria-label="말하기"><svg viewBox="0 0 24 24"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" fill="currentColor"/></svg></button></form>
      <div class="cctl"><button class="cbtn" id="cMute" aria-label="음소거"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
      <button class="cbtn end" id="cEnd" aria-label="통화 종료"><svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 9c-2.6 0-5.1.5-7.3 1.6-.8.4-1.2 1.3-1 2.2l.5 2a1.5 1.5 0 0 0 1.9 1l2.7-.9a1.5 1.5 0 0 0 1-1.4V12a13 13 0 0 1 4.4 0v1.5c0 .6.4 1.2 1 1.4l2.7.9a1.5 1.5 0 0 0 1.9-1l.5-2c.2-.9-.2-1.8-1-2.2A16 16 0 0 0 12 9Z"/></svg></button>
      <button class="cbtn" id="cSpk" aria-label="스피커"><svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button></div>`;
    document.body.appendChild(el); call.el = el;
    const input = q('#cIn', el);
    input.oninput = () => grow(input);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touchy()) { e.preventDefault(); q('#cForm', el).requestSubmit(); } });
    q('#cForm', el).onsubmit = async (e) => {
      e.preventDefault();
      const v = input.value.trim(); if (!v || !call.start) return;
      input.value = ''; grow(input); input.focus();
      call.lines.push({ who: 'user', body: v, ts: Date.now() });
      drawLines();
      callTalk();
    };
    qa('#cMute, #cSpk', el).forEach((b) => (b.onclick = () => b.classList.toggle('on')));
    q('#cEnd', el).onclick = endCall;
    // 신호음 잠깐 → 연결
    setTimeout(() => {
      if (!call.id) return;
      call.start = Date.now();
      q('.cface', el).classList.remove('ring');
      call.tick = setInterval(() => { const st = q('#cState'); if (st) st.textContent = clockLen(); }, 1000);
      q('#cState', el).textContent = '00:00';
      callTalk(true);
    }, 2200);
  }
  function clockLen() { const s2 = Math.floor((Date.now() - call.start) / 1000); return `${String(Math.floor(s2 / 60)).padStart(2, '0')}:${String(s2 % 60).padStart(2, '0')}`; }
  function drawLines(typing) {
    const box = q('#cLines'); if (!box) return;
    const lines = call.lines || [];
    box.innerHTML = lines.map((d) => `<div class="cl ${d.who === 'user' ? 'me' : 'them'}">${h(d.body)}</div>`).join('') + (typing ? '<div class="cl them dotsc"><i></i><i></i><i></i></div>' : '');
    box.scrollTop = box.scrollHeight;
  }
  async function callTalk(first) {
    if (call.busy) { call.again = true; return; }
    call.busy = true; call.again = false;
    const myId = call.id;
    drawLines(true);
    try {
      const me = state.cfg.me.name || '나';
      const turns = [];
      for (const d of call.lines) {
        const role = d.who === 'user' ? 'user' : 'model', t = { text: d.body }, pr = turns[turns.length - 1];
        if (pr && pr.role === role) pr.parts.push(t); else turns.push({ role, parts: [t] });
      }
      if (first) { const t = { text: `(${me}에게서 전화가 와서 방금 받았어. 받으면서 첫마디를 해)` }; const pr = turns[turns.length - 1]; if (pr && pr.role === 'user') pr.parts.push(t); else turns.push({ role: 'user', parts: [t] }); }
      if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', parts: [{ text: '(대화 시작)' }] });
      if (turns[turns.length - 1].role !== 'user') { call.busy = false; drawLines(); return; }
      const sys = sheetOf() + `\n\n# 지금 할 일\n${me}와 음성통화 중이야. 실제로 소리 내어 말하듯이 대답해.\n- 1~2마디로 짧게. 통화처럼 자연스러운 맞장구, 머뭇거림, 웃음소리(하하, 흐흐) 정도는 괜찮아.\n- 이모지, 이모티콘, 괄호 속 행동 묘사, 링크는 쓰지 마. 글이 아니라 말이야.\n\n# 통화 전에 나눈 대화 (문자·DM, 참고)\n${dmTranscript(16)}`;
      const r = await gen({ system: sys, turns, schema: { type: 'OBJECT', properties: { lines: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['lines'] } });
      const out = (r.lines || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 2);
      for (let i = 0; i < out.length; i++) {
        if (call.id !== myId) break;
        if (i) { drawLines(true); await wait(Math.min(1400, 300 + out[i].length * 30)); }
        call.lines.push({ who: 'char', body: out[i], ts: Date.now() });
        drawLines();
      }
    } catch (e) { say(e.message + ' — 다시 말해 보세요', 3200); drawLines(); }
    call.busy = false;
    if (call.again && call.id === myId) callTalk();
  }
  async function endCall() {
    const id = call.id; if (!id) return;
    clearInterval(call.tick);
    const dur = call.start ? (Date.now() - call.start) / 1000 : 0;
    call.id = ''; call.el?.remove(); call.el = null;
    state.calls.push({ id, ts: call.start || Date.now(), dur, lines: call.lines || [] });
    await persist('calls');
    if (!q('#mini').hidden) paintMini(); else refresh();
  }
  function showCallLog(id) {
    openLayer('통화 내용', (body) => {
      const c = state.calls.find((x) => x.id === id);
      const lines = c ? c.lines : state.dms.filter((d) => d.call === id);
      body.innerHTML = lines.length ? `<div class="dmscroll">${lines.map((d) => `<div class="msg ${d.who === 'user' ? 'me' : 'them'} end"><div class="bb">${rich(d.body)}</div><div class="mt">${clock(d.ts)}</div></div>`).join('')}</div>`
        : '<div class="none">주고받은 말이 없어요</div>';
    });
  }

  // 대화가 쌓이면 기억 메모를 새로 정리
  async function tidyNotes(force) {
    const n = talkItems().length;
    if (!force && n - (state.notes.count || 0) < 30) return;
    try {
      const me = state.cfg.me.name || '나';
      const text = await gen({
        system: '너는 두 사람의 대화를 읽고 핵심만 짧게 정리하는 기록 담당이다.',
        turns: [{ role: 'user', parts: [{ text: `[이전 메모]\n${state.notes.text || '(없음)'}\n\n[새 대화]\n${dmTranscript(Math.min(80, n - (state.notes.count || 0) + 5))}\n\n` +
          `${state.cfg.char.name || '그 사람'} 입장에서 ${me}에 대해 기억해 둘 것을 500자 안쪽 목록으로 다시 정리해 줘. 새로 알게 된 사실, 약속과 날짜, 감정 변화, 둘 사이의 중요한 일 위주. 대화에 없는 건 쓰지 마.` }] }],
        temp: 0.3,
      });
      state.notes = { text: text.trim(), count: n, at: Date.now() };
      await persist('notes');
    } catch { /* 다음 기회에 */ }
  }

  // ───────────────────────────────── 설정
  let draft = null;
  const FIELD = (path, label, kind = 'text', hint = '', ph = '') => ({ path, label, kind, hint, ph });
  const GROUPS = [
    ['그 사람', [
      FIELD('char.name', '이름'),
      FIELD('char.persona', '어떤 사람인지', 'long', '성격, 살아온 이야기, 지금 하는 일, 우리 둘의 사이까지 자유롭게 적어 주세요. 길수록 그 사람다워져요.'),
      FIELD('char.world', '세계관 · 배경', 'area', '(선택) 둘이 사는 세상. 시대, 도시, 직업 세계, 둘을 둘러싼 사람들처럼. 게시판·쇼핑·위치·다른 사람 연락에도 반영돼요.'),
      FIELD('char.voice', '말하는 방식', 'area', '(선택) 자주 쓰는 표현이나 실제로 할 법한 대사 몇 줄'),
      FIELD('char.avoid', '이것만은 안 돼', 'area', '(선택) 그 사람이 절대 하지 않을 말이나 행동'),
    ]],
    ['나', [
      FIELD('me.name', '나를 부르는 호칭', 'text', '이름이나 애칭'),
      FIELD('char.aboutMe', '나에 대해 알려 주기', 'area', '(선택) 그 사람이 알고 있었으면 하는 내 이야기'),
    ]],
    ['SNS', [
      FIELD('tone.official', '공계는 이런 분위기로', 'area', '비워 두면: 반듯하고 공식적인 말투, 사생활은 숨김'),
      FIELD('tone.secret', '비계는 이런 분위기로', 'area', '비워 두면: 꾸밈없는 혼잣말과 속마음'),
    ], true],
    ['그 밖의 부탁', [
      FIELD('char.extra', '그 사람에게 따로 부탁할 것', 'area', '(선택) 예: 존댓말로 해 줘 / 답장은 짧게'),
    ]],
  ];
  const getP = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
  const setP = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => (a[k] ??= {}), o)[last] = v; };
  function fieldHTML(f) {
    const v = getP(draft, f.path) ?? '';
    const lab = `<label>${h(f.label)}</label>${f.hint ? `<div class="hint">${h(f.hint)}</div>` : ''}`;
    if (f.kind === 'acct') return `<div class="fld">${lab}<select class="inp" data-p="${f.path}"><option value="secret" ${v !== 'official' ? 'selected' : ''}>비계</option><option value="official" ${v === 'official' ? 'selected' : ''}>공계</option></select></div>`;
    if (f.kind === 'text') return `<div class="fld">${lab}<input class="inp" data-p="${f.path}" value="${h(v)}" placeholder="${h(f.ph)}"></div>`;
    return `<div class="fld">${lab}<textarea class="inp ${f.kind === 'long' ? 'tall' : ''}" data-p="${f.path}" placeholder="${h(f.ph)}">${h(v)}</textarea></div>`;
  }
  function acctHTML(acc) {
    const a = draft.acc[acc], p = who(acc);
    return `<div class="box"><div class="boxh"><span id="av-${acc}">${a.avatar ? `<span class="face" style="background-image:url(${a.avatar})"></span>` : face(acc)}</span><b>${ACC_LABEL[acc]}</b>
      <label class="btn soft sm">사진<input type="file" accept="image/*" data-av="${acc}" hidden></label></div>
      <div class="fld"><label>이름</label><input class="inp" data-p="acc.${acc}.display" value="${h(a.display)}" placeholder="${h(p.display)}"></div>
      <div class="fld"><label>아이디</label><input class="inp" data-p="acc.${acc}.handle" value="${h(a.handle)}" placeholder="${h(p.handle)}" autocapitalize="off" autocorrect="off"></div>
      <div class="fld"><label>소개</label><textarea class="inp" data-p="acc.${acc}.bio" placeholder="(선택)">${h(a.bio)}</textarea></div></div>`;
  }
  function drawSettings() {
    draft = JSON.parse(JSON.stringify(state.cfg));
    const ai = draft.ai, box = q('#setBox');
    box.innerHTML = GROUPS.map(([title, fs, withAcc]) => `<section><h3>${title}</h3>${fs.map(fieldHTML).join('')}${withAcc ? ACC.map(acctHTML).join('') : ''}</section>`).join('') +
      `<section><h3>AI 연결</h3>
        <div class="fld"><label>Gemini API 키</label><div class="hint">aistudio.google.com 에서 받은 키는 이 폰에만 보관돼요. 키를 여러 개 넣으면 하나가 막혔을 때 다음 키로 넘어가요.</div>
          ${[0, 1, 2].map((i) => `<input class="inp mono" type="password" data-key="${i}" value="${h(ai.keys[i] || '')}" placeholder="${i ? `예비 키 ${i} (선택)` : '키 붙여 넣기'}" autocomplete="off">`).join('')}
          <button class="btn soft full" id="loadModels">연결 확인 · 모델 불러오기</button></div>
        <div class="fld"><label>기본 모델</label><select class="inp" id="mMain" data-p="ai.model">${modelOpts(ai.model)}</select></div>
        <div class="fld"><label>대신 쓸 모델</label><div class="hint">기본 모델이 바쁘거나 막혔을 때</div><select class="inp" id="mBack" data-p="ai.backup"><option value="">(없음)</option>${modelOpts(ai.backup, true)}</select></div>
        <div class="fld"><label>자유로움 <span id="crv">${Number(ai.creativity).toFixed(1)}</span></label><input type="range" min="0" max="2" step="0.1" data-p="ai.creativity" value="${ai.creativity}"></div>
        <div class="fld"><label>DM 답장을 몇 개까지 나눠 보낼지</label><input class="inp" type="number" min="1" max="8" data-p="ai.maxMsgs" value="${ai.maxMsgs}"></div>
      </section>
      <section><h3>그 사람의 메모장</h3><div class="hint">DM이 30개 쌓일 때마다 그 사람이 나에 대해 알게 된 걸 적어 둬요. 직접 고쳐도 돼요.</div>
        <textarea class="inp tall" id="notes" placeholder="아직 비어 있어요">${h(state.notes.text)}</textarea>
        <div class="row2"><button class="btn soft" id="noteSave">메모장 저장</button><button class="btn soft" id="noteRedo">지금 새로 적기</button></div></section>
      <section><h3>폰</h3><div class="fld"><label>배경화면</label><div class="hint">홈 화면 뒤에 깔리는 사진이에요.</div>
        <div class="row2"><label class="btn soft">사진 고르기<input type="file" accept="image/*" id="wallIn" hidden></label><button class="btn soft" id="wallReset">기본으로</button></div></div>
        <div class="fld"><label>연락처에 저장된 이름</label><div class="hint">전화·메시지에서 보이는 이름이에요. 비워 두면 그 사람 이름.</div><input class="inp" data-p="phone.contact" value="${h(draft.phone?.contact || '')}" placeholder="${h(state.cfg.char.name || '')}"></div>
        <div class="fld"><label>연락처 사진</label><div class="row2"><label class="btn soft">사진 고르기<input type="file" accept="image/*" id="cPhIn" hidden></label><button class="btn soft" id="cPhReset">비우기</button></div></div></section>
      <section><h3>데이터</h3><div class="hint">모든 대화와 글은 이 기기에만 있어요. 앱 아이콘을 지우거나 폰을 바꾸기 전에 꼭 백업하세요.</div>
        <div class="row2"><button class="btn soft" id="bkOut">백업 파일 저장</button><label class="btn soft">백업 불러오기<input type="file" id="bkIn" accept="application/json,.json" hidden></label></div>
        <button class="btn soft full redtxt" id="wipe">대화·글 모두 지우기</button></section>`;
    qa('[data-p]', box).forEach((el) => (el.oninput = el.onchange = () => {
      let v = el.type === 'number' || el.type === 'range' ? Number(el.value) : el.value;
      if (/\.handle$/.test(el.dataset.p) && v && !String(v).startsWith('@')) v = '@' + v;
      setP(draft, el.dataset.p, v);
      if (el.type === 'range') q('#crv').textContent = Number(v).toFixed(1);
      if (el.tagName === 'TEXTAREA') grow(el);
      dirty(true);
    }));
    qa('textarea', box).forEach((t) => setTimeout(() => grow(t), 0));
    qa('[data-key]', box).forEach((el) => (el.oninput = () => { draft.ai.keys[+el.dataset.key] = el.value.trim(); dirty(true); }));
    qa('[data-av]', box).forEach((inp) => (inp.onchange = async () => {
      const f = inp.files?.[0], acc = inp.dataset.av; inp.value = '';
      if (!f) return;
      try { draft.acc[acc].avatar = await shrink(f, 320, 0.85); q('#av-' + acc).innerHTML = `<span class="face" style="background-image:url(${draft.acc[acc].avatar})"></span>`; dirty(true); }
      catch { say('사진을 열지 못했어요'); }
    }));
    q('#loadModels').onclick = async () => {
      const k = (draft.ai.keys || []).find((x) => x && x.trim());
      if (!k) return say('키를 먼저 넣어 주세요');
      say('확인하는 중…', 8000);
      try {
        modelCache = await listModels(k.trim());
        try { localStorage.setItem('tl-models', JSON.stringify(modelCache)); } catch {}
        if (!draft.ai.model) draft.ai.model = pickDefault(modelCache);
        q('#mMain').innerHTML = modelOpts(draft.ai.model);
        q('#mBack').innerHTML = '<option value="">(없음)</option>' + modelOpts(draft.ai.backup, true);
        dirty(true); say(`연결됐어요! 모델 ${modelCache.length}개`);
      } catch (e) { say(e.message, 3500); }
    };
    q('#noteSave').onclick = async () => { state.notes = { ...state.notes, text: q('#notes').value, at: Date.now() }; await persist('notes'); say('메모를 저장했어요'); };
    q('#noteRedo').onclick = async () => { say('정리하는 중…', 8000); await tidyNotes(true); say('다시 정리했어요'); };
    q('#wallIn').onchange = async function () {
      const f = this.files?.[0]; this.value = ''; if (!f) return;
      try { draft.phone = draft.phone || {}; draft.phone.wall = await shrink(f, 1400, 0.82); dirty(true); say('저장을 누르면 바뀌어요'); } catch { say('사진을 열지 못했어요'); }
    };
    q('#cPhIn').onchange = async function () {
      const f = this.files?.[0]; this.value = ''; if (!f) return;
      try { draft.phone = draft.phone || {}; draft.phone.photo = await shrink(f, 320, 0.85); dirty(true); say('저장을 누르면 바뀌어요'); } catch { say('사진을 열지 못했어요'); }
    };
    q('#cPhReset').onclick = () => { draft.phone = draft.phone || {}; draft.phone.photo = ''; dirty(true); };
    q('#wallReset').onclick = () => { draft.phone = draft.phone || {}; draft.phone.wall = ''; dirty(true); say('저장을 누르면 기본으로 돌아가요'); };
    q('#bkOut').onclick = backupOut;
    q('#bkIn').onchange = backupIn;
    q('#wipe').onclick = async () => {
      if (!(await confirmBox('DM, 게시물, 기억 메모를 전부 지울까요? 설정은 남아요. 되돌릴 수 없어요.', '모두 지우기', true))) return;
      state.dms = []; state.feed = []; state.notes = { text: '', count: 0 };
      await Promise.all(['dms', 'feed', 'notes'].map(persist)); say('지웠어요'); refresh();
    };
    dirty(false);
  }
  let modelCache = (() => { try { return JSON.parse(localStorage.getItem('tl-models') || '[]'); } catch { return []; } })();
  function pickDefault(list) {
    return list.find((m) => /flash-lite/i.test(m) && !/preview|exp/i.test(m)) || list.find((m) => /flash/i.test(m) && !/preview|exp/i.test(m)) || list[0] || '';
  }
  function modelOpts(cur, backup) {
    const list = [...new Set([...(modelCache || []), cur].filter(Boolean))];
    if (!list.length) return `<option value="">${backup ? '' : '위의 버튼으로 모델을 불러오세요'}</option>`;
    return list.map((m) => `<option value="${h(m)}" ${m === cur ? 'selected' : ''}>${h(m)}</option>`).join('');
  }
  function dirty(on) { q('#saveRow').hidden = !on; }
  q('#cancelSet').onclick = () => drawSettings();
  q('#saveSet').onclick = async () => {
    draft.ai.keys = (draft.ai.keys || []).map((k) => (k || '').trim());
    state.cfg = draft; state.cfg.setup = true;
    await persist('cfg');
    usedUp.clear();
    q('#meFace').innerHTML = face('mine', 'sm');
    say('저장했어요'); drawSettings();
  };
  function backupOut() {
    const data = JSON.stringify({ app: 'timeline', v: 1, at: Date.now(), cfg: { ...state.cfg, ai: { ...state.cfg.ai, keys: [] } }, dms: state.dms, feed: state.feed, notes: state.notes, memos: state.memos, photos: state.photos, events: state.events, sms: state.sms, calls: state.calls, others: state.others, shop: state.shop, loc: state.loc, web: state.web, vids: state.vids, gossip: state.gossip });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const d = new Date();
    a.download = `timeline-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    say('백업 파일을 만들었어요 (API 키는 빼고 저장돼요)', 3500);
  }
  async function backupIn() {
    const f = this.files?.[0]; this.value = '';
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== 'timeline') throw new Error();
      if (!(await confirmBox('지금 있는 대화와 글을 백업 내용으로 바꿀까요? (API 키는 그대로 둬요)', '불러오기'))) return;
      const keep = state.cfg.ai.keys;
      state.cfg = deepMerge(BLANK(), j.cfg || {}); state.cfg.ai.keys = keep; state.cfg.setup = true;
      state.dms = j.dms || []; state.feed = j.feed || []; state.notes = j.notes || { text: '', count: 0 };
      state.memos = j.memos || []; state.photos = j.photos || []; state.events = j.events || []; state.sms = j.sms || []; state.calls = j.calls || []; state.others = j.others || []; state.shop = j.shop || []; state.loc = j.loc || null; state.web = j.web || []; state.vids = j.vids || []; state.gossip = j.gossip || [];
      await Promise.all(['cfg', 'dms', 'feed', 'notes', 'memos', 'photos', 'events', 'sms', 'calls', 'others', 'shop', 'loc', 'web', 'vids', 'gossip'].map(persist));
      say('불러왔어요'); q('#meFace').innerHTML = face('mine', 'sm'); refresh();
    } catch { say('백업 파일이 아니에요', 3000); }
  }

  // ───────────────────────────────── 폰 (홈 화면 · 메모 · 사진 · 캘린더)
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function upcoming(days) {
    const from = ymd(new Date()), to = ymd(new Date(Date.now() + days * 86400000));
    return state.events.filter((e) => e.date >= from && e.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  const G = {   // 앱 아이콘 그림 (직접 그린 단순한 모양)
    tl: '<svg viewBox="0 0 48 48"><text x="24" y="33" text-anchor="middle" font-size="28" font-weight="800" fill="#fff" font-family="Arial, sans-serif">@</text></svg>',
    dm: '<svg viewBox="0 0 48 48"><path d="M10 14a5 5 0 0 1 5-5h18a5 5 0 0 1 5 5v13a5 5 0 0 1-5 5H21l-7 6v-6.3A5 5 0 0 1 10 27Z" fill="#fff"/></svg>',
    call: '<svg viewBox="0 0 48 48"><path fill="#fff" d="M15.2 9h4.6l2.6 7.2-3.6 2.3a19.6 19.6 0 0 0 10.7 10.7l2.3-3.6 7.2 2.6v4.6a3.6 3.6 0 0 1-3.9 3.6A28 28 0 0 1 11.6 12.9 3.6 3.6 0 0 1 15.2 9Z"/></svg>',
    memo: '<svg viewBox="0 0 48 48"><rect x="11" y="9" width="26" height="30" rx="4" fill="#fff"/><path d="M16 18h16M16 24h16M16 30h10" stroke="#e8b923" stroke-width="2.6" stroke-linecap="round"/></svg>',
    photo: '<svg viewBox="0 0 48 48"><circle cx="24" cy="15" r="6" fill="#ffcf4a"/><circle cx="33" cy="24" r="6" fill="#7ad36b"/><circle cx="24" cy="33" r="6" fill="#4aa8ff"/><circle cx="15" cy="24" r="6" fill="#ff6f8f"/><circle cx="24" cy="24" r="3" fill="#fff"/></svg>',
    shop: '<svg viewBox="0 0 48 48"><path d="M13 17h22l-2 21H15Z" fill="#fff"/><path d="M18 19v-4a6 6 0 0 1 12 0v4" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M19 27c2 3 8 3 10 0" fill="none" stroke="#ff7a1a" stroke-width="2.6" stroke-linecap="round"/></svg>',
    loc: '<svg viewBox="0 0 48 48"><path d="M24 41s-11-11-11-19a11 11 0 0 1 22 0c0 8-11 19-11 19Z" fill="#fff"/><path d="M24 28s-5-3.2-5-6.4a2.6 2.6 0 0 1 5-1.2 2.6 2.6 0 0 1 5 1.2c0 3.2-5 6.4-5 6.4Z" fill="#ff4f8b"/></svg>',
    web: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="15" fill="none" stroke="#ea4335" stroke-width="6" stroke-dasharray="23.6 70.6" transform="rotate(-150 24 24)"/><circle cx="24" cy="24" r="15" fill="none" stroke="#fbbc04" stroke-width="6" stroke-dasharray="23.6 70.6" transform="rotate(-60 24 24)"/><circle cx="24" cy="24" r="15" fill="none" stroke="#34a853" stroke-width="6" stroke-dasharray="23.6 70.6" transform="rotate(30 24 24)"/><circle cx="24" cy="24" r="15" fill="none" stroke="#4285f4" stroke-width="6" stroke-dasharray="23.6 70.6" transform="rotate(120 24 24)"/><circle cx="24" cy="24" r="6.5" fill="#4285f4"/></svg>',
    vid: '<svg viewBox="0 0 48 48"><rect x="8" y="13" width="32" height="22" rx="7" fill="#ff2d2d"/><path d="M21 18.5v11l9-5.5Z" fill="#fff"/></svg>',
    gos: '<svg viewBox="0 0 48 48"><path d="M11 12h26a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H22l-7 6v-6h-4a3 3 0 0 1-3-3V15a3 3 0 0 1 3-3Z" fill="#fff"/><text x="24" y="28" text-anchor="middle" font-size="13" font-weight="900" fill="#e8263c" font-family="sans-serif">판</text></svg>',
    set: '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="6" fill="none" stroke="#fff" stroke-width="3"/><path fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round" d="m37 26.5.2-2.5-.2-2.5 3.4-2.7-3.4-5.8-4 1.7a12 12 0 0 0-4.4-2.6l-.6-4.1h-6.8l-.6 4.1a12 12 0 0 0-4.4 2.6l-4-1.7-3.4 5.8 3.4 2.7-.2 2.5.2 2.5-3.4 2.7 3.4 5.8 4-1.7a12 12 0 0 0 4.4 2.6l.6 4.1h6.8l.6-4.1a12 12 0 0 0 4.4-2.6l4 1.7 3.4-5.8z"/></svg>',
  };
  const APPS = {
    tl: { name: '타임라인', bg: 'linear-gradient(160deg,#2b3440,#0f1419)', open: () => openApp('tl', 'home') },
    dm: { name: '메시지', bg: 'linear-gradient(160deg,#6be37a,#26b543)', open: () => openMini('msg') },
    call: { name: '전화', bg: 'linear-gradient(160deg,#6be37a,#26b543)', open: () => openMini('phone') },
    memo: { name: '메모', bg: 'linear-gradient(160deg,#ffe27a,#f5c518)', open: () => openMini('memo') },
    photo: { name: '사진', bg: '#fff', open: () => openMini('photo') },
    cal: { name: '캘린더', bg: '#fff', open: () => openMini('cal') },
    set: { name: '설정', bg: 'linear-gradient(160deg,#a5adb8,#6b7480)', open: () => openMini('set') },
  };
  APPS.shop = { name: '쇼핑', bg: 'linear-gradient(160deg,#ffb259,#ff7a1a)', open: () => openMini('shop') };
  APPS.loc = { name: '위치', bg: 'linear-gradient(160deg,#ff8fb8,#ff4f8b)', open: () => openMini('loc') };
  APPS.web = { name: '브라우저', bg: '#fff', open: () => openMini('web') };
  APPS.vid = { name: '유튭', bg: '#fff', open: () => openMini('vid') };
  APPS.gos = { name: '썰판', bg: 'linear-gradient(160deg,#ff5a5a,#e8263c)', open: () => openMini('gos') };
  const HOME_GRID = ['memo', 'photo', 'cal', 'shop', 'loc', 'web', 'vid', 'gos'], DOCK = ['call', 'dm', 'tl', 'set'];
  function iconHTML(k) {
    const a = APPS[k];
    let inner = G[k] || '';
    if (k === 'cal') { const d = new Date(); inner = `<div class="calic"><b>${'일월화수목금토'[d.getDay()]}요일</b><span>${d.getDate()}</span></div>`; }
    const badge = k === 'dm' ? unreadSMS() + unreadOthers('sms') : k === 'call' ? unreadOthers('call') : 0;
    return `<button class="appic" data-app="${k}"><span class="ic" style="background:${a.bg}">${inner}${badge ? `<i class="bdg">${badge > 99 ? '99+' : badge}</i>` : ''}</span><span class="nm">${h(a.name)}</span></button>`;
  }
  function unreadDM() {
    let seen = 0; try { seen = Number(localStorage.getItem('tl-dmseen')) || 0; } catch {}
    return state.dms.filter((d) => d.who === 'char' && !d.call && d.ts > seen).length;
  }
  function markDMSeen() { try { localStorage.setItem('tl-dmseen', String(Date.now())); } catch {} }
  let homeTick = null;
  function goHome() {
    q('#app').hidden = true; q('#mini').hidden = true; q('#hello').hidden = true;
    layers.length = 0; q('#layer').hidden = true;
    const ph = q('#phone'); ph.hidden = false;
    const wall = state.cfg.phone?.wall;
    q('#wall').style.backgroundImage = wall ? `url(${wall})` : '';
    q('#wall').classList.toggle('custom', !!wall);
    const paintClock = () => { const n = new Date(); q('#hsTime').textContent = `${n.getHours()}:${String(n.getMinutes()).padStart(2, '0')}`; q('#hsDate').textContent = `${n.getMonth() + 1}월 ${n.getDate()}일 ${'일월화수목금토'[n.getDay()]}요일`; };
    paintClock(); clearInterval(homeTick); homeTick = setInterval(paintClock, 15000);
    // 위젯: 그 사람의 마지막 DM + 다가오는 일정
    const last = [...state.sms].reverse().find((d) => d.who === 'char');
    const next = upcoming(30)[0];
    q('#hsWidget').innerHTML = `<button class="wg" id="wgDM">${contactFace('sm')}<div class="wgt"><b>${h(contactName())}</b><span>${last ? (last.body ? h(last.body).slice(0, 60) : '사진') : '아직 메시지가 없어요'}</span></div>${last ? `<em>${since(last.ts)}</em>` : ''}</button>` +
      (next ? `<button class="wg ev" id="wgEv"><div class="wgt"><b>${next.date === ymd(new Date()) ? '오늘' : dday(next.date)}</b><span>${h(next.title)}</span></div></button>` : '');
    q('#wgDM').onclick = () => openMini('msgSeven');
    if (q('#wgEv')) q('#wgEv').onclick = () => openMini('cal');
    q('#hsGrid').innerHTML = HOME_GRID.map(iconHTML).join('');
    q('#hsDock').innerHTML = DOCK.map(iconHTML).join('');
    qa('#phone .appic').forEach((b) => (b.onclick = () => { b.classList.add('tap'); setTimeout(() => APPS[b.dataset.app].open(), 90); }));
  }
  function dday(date) {
    const t = new Date(ymd(new Date())).getTime(), d = new Date(date).getTime(), n = Math.round((d - t) / 86400000);
    return n === 0 ? '오늘' : n > 0 ? `D-${n}` : `D+${-n}`;
  }
  function openApp(id, tabName) {
    q('#phone').hidden = true; q('#mini').hidden = true;
    q('#app').hidden = false;
    goTab(tabName || 'home');
  }
  qa('.tohome').forEach((b) => (b.onclick = () => { if (call.id) return say('통화 중이에요'); goHome(); }));

  // 작은 앱 공통 틀
  let mini = '';
  function openMini(id) {
    if (mini !== id) q('#miniFoot').innerHTML = '';
    mini = id;
    q('#phone').hidden = true; q('#app').hidden = true;
    q('#mini').hidden = false;
    paintMini();
  }
  function paintMini() {
    const title = { memo: '메모', photo: '사진', cal: '캘린더', msg: '메시지', msgSeven: '', msgOther: '', phone: '전화', set: '설정', shop: '쇼핑', loc: '위치', web: '브라우저', vid: '동영상', gos: '썰판' }[mini];
    q('#miniTitle').textContent = title;
    const body = q('#miniBody'), act = q('#miniAct'), foot = q('#miniFoot'), left = q('#miniLeft');
    act.innerHTML = ''; act.onclick = null;
    const inThread = mini === 'msgSeven' || mini === 'msgOther';
    left.innerHTML = inThread ? '<svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' : '';
    left.onclick = inThread ? () => openMini('msg') : null;
    if (mini !== 'msgSeven') foot.innerHTML = '';
    q('#mini').classList.toggle('imsg', inThread);
    body.hidden = mini === 'set'; q('#setWrap').hidden = mini !== 'set';
    if (mini === 'set') drawSettings();
    if (mini === 'msg') msgList(body, act);
    if (mini === 'msgSeven') msgView(body, act, foot);
    if (mini === 'msgOther') otherThread(body);
    if (mini === 'shop') shopView(body, act);
    if (mini === 'loc') locView(body, act);
    q('#mini').classList.toggle('bare', mini === 'web' || mini === 'vid' || mini === 'gos');
    if (mini === 'gos') gosView(body, act, foot);
    if (mini === 'web') webView(body, act, foot);
    if (mini === 'vid') vidView(body, act, foot);
    if (mini === 'phone') phoneView(body, act);
    if (mini === 'memo') memoList(body, act);
    if (mini === 'photo') photoGrid(body, act);
    if (mini === 'cal') calView(body, act);
  }

  // 연락처 (전화 · 메시지에서 보이는 그 사람)
  const contactName = () => state.cfg.phone?.contact || state.cfg.char.name || '그 사람';
  function contactFace(size = '') {
    const ph = state.cfg.phone?.photo || who(state.cfg.dmWith === 'official' ? 'official' : 'secret').avatar;
    return ph ? `<span class="face ${size}" style="background-image:url(${ph})"></span>` : `<span class="face ${size} f-contact">${h(contactName().slice(0, 1))}</span>`;
  }

  // 메시지 (문자)
  let smsBusy = false, smsAgain = false, smsTimer = null, smsFail = false;
  function unreadSMS() {
    let seen = 0; try { seen = Number(localStorage.getItem('tl-smsseen')) || 0; } catch {}
    return state.sms.filter((m) => m.who === 'char' && m.ts > seen).length;
  }
  function markSMSSeen() { try { localStorage.setItem('tl-smsseen', String(Date.now())); } catch {} }
  function msgView(body, act, foot) {
    q('#miniTitle').innerHTML = `<span class="mhead">${contactFace('sm')}<span>${h(contactName())} ›</span></span>`;
    act.innerHTML = ICO_CALL; act.onclick = () => startCall();
    markSMSSeen();
    let html = '';
    if (!state.sms.length) html += `<div class="none">${h(contactName())}에게 첫 문자를 보내 보세요</div>`;
    const lastMine = [...state.sms].reverse().find((m) => m.who === 'user');
    const answered = lastMine && state.sms.some((m) => m.who === 'char' && m.ts > lastMine.ts);
    state.sms.forEach((m, i) => {
      const prev = state.sms[i - 1], next = state.sms[i + 1];
      if (!prev || m.ts - prev.ts > 3600000) html += `<div class="imday">${new Date(m.ts).toDateString() === new Date().toDateString() ? '오늘' : `${new Date(m.ts).getMonth() + 1}월 ${new Date(m.ts).getDate()}일`} ${clock(m.ts)}</div>`;
      const end = !next || next.who !== m.who || next.ts - m.ts > 60000;
      html += `<div class="im ${m.who === 'user' ? 'me' : 'them'} ${end ? 'end' : ''} ${prev && prev.who !== m.who ? 'sp' : ''}" data-s="${m.id}">` +
        (m.image ? `<img class="imimg" src="${m.image}" alt="사진">` : '') + (m.body ? `<div class="ib3">${rich(m.body)}</div>` : '') + '</div>';
      if (m === lastMine) html += `<div class="imread">${smsFail && !smsBusy ? '<button class="again" id="smsAgain">전송됨 · 답장 실패 ↻</button>' : answered ? '읽음' : '전송됨'}</div>`;
    });
    if (smsBusy) html += '<div class="im them end sp dots4"><div class="ib3"><i></i><i></i><i></i></div></div>';
    body.innerHTML = `<div class="imlist">${html}</div>`;
    body.scrollTop = body.scrollHeight;
    qa('.im[data-s]', body).forEach((el) => qa('.ib3, .imimg', el).forEach((b) => holdable(b, () => smsMenu(el.dataset.s))));
    qa('.imimg', body).forEach((im) => (im.onclick = () => openLayer('사진', (b) => (b.innerHTML = `<div class="photo"><img src="${im.src}" alt=""></div>`))));
    const ag = q('#smsAgain', body); if (ag) ag.onclick = () => { smsFail = false; smsReply(); };
    if (!q('#smsForm', foot)) {
      foot.innerHTML = `<form class="imbar" id="smsForm" autocomplete="off"><label class="imcam" aria-label="사진"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><input type="file" accept="image/*" id="smsPic" hidden></label>
        <div class="imfield"><textarea id="smsIn" rows="1" placeholder="메시지"></textarea><button class="imsend" aria-label="보내기"><svg viewBox="0 0 24 24"><path d="M12 19V6m-6 6 6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></form>`;
      const t = q('#smsIn', foot);
      t.oninput = () => grow(t);
      t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touchy()) { e.preventDefault(); q('#smsForm', foot).requestSubmit(); } });
      q('#smsForm', foot).onsubmit = (e) => { e.preventDefault(); const v = t.value.trim(); if (!v) return; t.value = ''; grow(t); t.focus(); sendSMS(v); };
      q('#smsPic', foot).onchange = async function () { const f = this.files?.[0]; this.value = ''; if (!f) return; try { sendSMS('', await shrink(f, 900, 0.82)); } catch { say('사진을 열지 못했어요'); } };
    }
  }
  function smsMenu(id) {
    const m = state.sms.find((x) => x.id === id); if (!m) return;
    choose([
      { label: '복사', run: () => copyText(m.body || '') },
      { label: '삭제', red: true, run: async () => { if (await confirmBox('이 메시지를 지울까요?', '삭제', true)) { state.sms = state.sms.filter((x) => x.id !== id); await persist('sms'); paintMini(); } } },
    ]);
  }
  async function sendSMS(text, image) {
    state.sms.push({ id: newId(), who: 'user', body: text || '', image: image || '', ts: Date.now() });
    smsFail = false;
    await persist('sms'); if (mini === 'msgSeven') paintMini();
    clearTimeout(smsTimer); smsTimer = setTimeout(smsReply, 1500);
  }
  async function smsReply() {
    smsTimer = null;
    if (smsBusy) { smsAgain = true; return; }
    smsBusy = true; smsAgain = false; if (mini === 'msgSeven' && !q('#mini').hidden) paintMini();
    try {
      const me = state.cfg.me.name || '나', max = Math.min(8, Math.max(1, state.cfg.ai.maxMsgs | 0 || 3));
      const turns = [];
      for (const m of state.sms.slice(-40)) {
        const role = m.who === 'user' ? 'user' : 'model', parts = [];
        if (m.image && m.ts > Date.now() - 6 * 3600000) parts.push({ inlineData: { mimeType: 'image/jpeg', data: m.image.split(',')[1] } });
        else if (m.image) parts.push({ text: '(사진)' });
        if (m.body) parts.push({ text: m.body });
        if (!parts.length) continue;
        const pr = turns[turns.length - 1];
        if (pr && pr.role === role) pr.parts.push(...parts); else turns.push({ role, parts });
      }
      if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', parts: [{ text: '(대화 시작)' }] });
      if (turns[turns.length - 1].role !== 'user') throw Object.assign(new Error(''), { quiet: true });
      const sys = sheetOf() + `\n\n# 지금 할 일\n${me}와 휴대폰 문자(메시지 앱)를 주고받는 중이야. 진짜 문자처럼 답해.\n- 메시지 1~${max}개로 나눠 보내. 각각 짧게.\n- 지문·괄호 속 행동 묘사 없이 보낼 말만.\n\n# 최근 SNS DM·통화 (같은 사람과 다른 곳에서 나눈 대화, 참고)\n${dmTranscript(12, '문자')}`;
      const r = await gen({ system: sys, turns, schema: { type: 'OBJECT', properties: { messages: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['messages'] } });
      const out = (r.messages || []).map((x) => String(x).trim()).filter(Boolean).slice(0, max);
      if (!out.length) throw new Error('답이 비어 있어요');
      for (let i = 0; i < out.length; i++) {
        if (i) await wait(Math.min(1600, 350 + out[i].length * 25));
        state.sms.push({ id: newId(), who: 'char', body: out[i], ts: Date.now() });
        await persist('sms');
        if (mini === 'msgSeven' && !q('#mini').hidden) paintMini();
      }
      tidyNotes(); maybeOthers();
    } catch (e) { if (!e.quiet) { smsFail = true; say(e.message, 3500); } }
    smsBusy = false;
    if ((mini === 'msgSeven' || mini === 'msg') && !q('#mini').hidden) paintMini();
    else if (!q('#phone').hidden) goHome();
    if (smsAgain) smsReply();
  }

  // 다른 사람들 (광고 · 친구 · 가족 문자와 부재중 전화) — 그 사람과 5~8번 주고받을 때마다 한두 개
  let otherBusy = false, curOther = '';
  function talkCount() { return state.sms.filter((m) => m.who === 'user').length + state.dms.filter((d) => d.who === 'user').length; }
  async function maybeOthers() {
    if (otherBusy) return;
    let next = 0; try { next = Number(localStorage.getItem('tl-othernext')) || 0; } catch {}
    const n = talkCount();
    // 처음엔 이미 대화가 쌓여 있으면 바로 한 번 오게
    if (!next && n < 5) { try { localStorage.setItem('tl-othernext', String(5 + Math.floor(Math.random() * 4))); } catch {} return; }
    if (next && n < next) return;
    otherBusy = true;
    try { localStorage.setItem('tl-othernext', String(n + 5 + Math.floor(Math.random() * 4))); } catch {}
    try {
      const me = state.cfg.me.name || '나', c = state.cfg.char;
      const known = [...new Set(state.others.map((o) => o.sender))].slice(-12).join(', ') || '(아직 없음)';
      const r = await gen({
        system: `너는 "${me}"의 휴대폰에 오는, ${contactName()}이(가) 아닌 다른 연락을 지어내는 역할이다. 진짜 휴대폰처럼 그럴듯하게.`,
        turns: [{ role: 'user', parts: [{ text:
          `[${me}에 대해]\n${c.aboutMe || '(알려진 것 없음)'}\n\n[이야기의 배경 — ${contactName()} 설정 일부]\n${(c.persona || '').slice(0, 900)}\n\n[최근 대화 분위기]\n${dmTranscript(10)}\n\n[이미 연락 온 적 있는 사람·번호]\n${known}\n\n` +
          `${me}의 폰에 방금 온 연락을 1~2개 만들어 줘.\n- 섞어서: 광고·알림 문자([Web발신] 쇼핑, 택배, 카드 결제, 인증번호 같은 것), 배경에 어울리는 지인(친구, 가족, 동료 등)의 문자, 가끔은 부재중 전화.\n` +
          `- 이미 연락 온 사람이 다시 연락해도 좋아. 이름은 폰에 저장된 이름처럼(예: 엄마, 지수, 김팀장님), 광고는 번호나 업체명.\n- ${contactName()}은(는) 절대 넣지 마. 전화(type: call)면 body 는 비워.` }] }],
        schema: { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { type: { type: 'STRING', enum: ['sms', 'call'] }, sender: { type: 'STRING' }, body: { type: 'STRING' }, ad: { type: 'BOOLEAN' } }, required: ['type', 'sender'] } } }, required: ['items'] },
        temp: 1,
      });
      const now = Date.now();
      (r.items || []).slice(0, 2).forEach((it, i) => {
        const sender = String(it.sender || '').trim().slice(0, 30); if (!sender || sender === contactName()) return;
        if (it.type === 'sms' && !String(it.body || '').trim()) return;
        state.others.push({ id: newId(), type: it.type === 'call' ? 'call' : 'sms', sender, body: String(it.body || '').trim().slice(0, 400), ad: !!it.ad, ts: now - i * 90000, read: false });
      });
      state.others = state.others.slice(-200);
      await persist('others');
      if (!q('#phone').hidden) goHome(); else if (!q('#mini').hidden && (mini === 'msg' || mini === 'phone')) paintMini();
    } catch { /* 다음 기회에 */ }
    otherBusy = false;
  }
  const unreadOthers = (type) => state.others.filter((o) => o.type === type && !o.read).length;
  function threads() {     // 메시지 목록: 그 사람 + 다른 사람들
    const map = new Map();
    for (const o of state.others.filter((x) => x.type === 'sms')) { const t = map.get(o.sender) || { sender: o.sender, items: [], ad: o.ad }; t.items.push(o); map.set(o.sender, t); }
    return [...map.values()].map((t) => ({ ...t, last: t.items[t.items.length - 1], unread: t.items.filter((x) => !x.read).length })).sort((a, b) => b.last.ts - a.last.ts);
  }
  function msgList(body, act) {
    q('#miniTitle').textContent = '메시지';
    const lastS = state.sms[state.sms.length - 1], ur = unreadSMS();
    const row = (key, faceHTML, name, text, ts, unread) => `<button class="trow" data-t="${h(key)}">${unread ? '<i class="udot"></i>' : '<i class="udot off"></i>'}${faceHTML}<div class="tbody"><div class="thead"><b>${h(name)}</b><span class="hd">${ts ? since(ts) : ''} ›</span></div><span class="tprev">${h(text)}</span></div></button>`;
    body.innerHTML = `<div class="tlist">` +
      row('__seven', contactFace(), contactName(), lastS ? (lastS.body || '사진') : '대화를 시작해 보세요', lastS?.ts, ur) +
      threads().map((t) => row(t.sender, `<span class="face f-other ${t.ad ? 'ad' : ''}">${t.ad ? '#' : h(t.sender.slice(0, 1))}</span>`, t.sender, t.last.body, t.last.ts, t.unread)).join('') + '</div>';
    qa('.trow', body).forEach((r) => (r.onclick = () => { if (r.dataset.t === '__seven') openMini('msgSeven'); else { curOther = r.dataset.t; openMini('msgOther'); } }));
    qa('.trow', body).forEach((r) => { if (r.dataset.t !== '__seven') holdable(r, () => choose([{ label: '대화 삭제', red: true, run: async () => { state.others = state.others.filter((o) => !(o.type === 'sms' && o.sender === r.dataset.t)); await persist('others'); paintMini(); } }])); });
  }
  function otherThread(body) {
    const t = threads().find((x) => x.sender === curOther);
    q('#miniTitle').innerHTML = `<span class="mhead"><span class="face sm f-other ${t?.ad ? 'ad' : ''}">${t?.ad ? '#' : h(curOther.slice(0, 1))}</span><span>${h(curOther)}</span></span>`;
    if (!t) { body.innerHTML = '<div class="none">지워진 대화예요</div>'; return; }
    t.items.forEach((o) => (o.read = true)); persist('others');
    body.innerHTML = `<div class="imlist">${t.items.map((o, i) => `${!i || o.ts - t.items[i - 1].ts > 3600000 ? `<div class="imday">${since(o.ts)} 전 · ${clock(o.ts)}</div>` : ''}<div class="im them end sp"><div class="ib3">${rich(o.body)}</div></div>`).join('')}</div>` +
      `<p class="hint" style="text-align:center;padding:10px 20px 30px">${t.ad ? '답장할 수 없는 번호예요.' : '이 사람과의 대화는 보기만 할 수 있어요.'}</p>`;
    body.scrollTop = body.scrollHeight;
  }

  // 전화
  function phoneView(body, act) {
    act.innerHTML = '';
    const missed = state.others.filter((o) => o.type === 'call');
    const list = [...state.calls.map((c) => ({ ...c, kind: 'mine' })), ...missed.map((o) => ({ ...o, kind: 'missed' }))].sort((a, b) => b.ts - a.ts);
    body.innerHTML = `<div class="pcard">${contactFace('xl2')}<div class="pcn">${h(contactName())}</div>
        <div class="pacts"><button id="pCall"><span>${ICO_CALL}</span>통화</button><button id="pMsg"><span><svg viewBox="0 0 24 24"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4 3.5V17h0a2.5 2.5 0 0 1-2-2.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></span>메시지</button></div></div>
      <div class="ptitle">최근 기록</div>` +
      (list.length ? list.map((c) => c.kind === 'missed'
          ? `<div class="prow missed"><span class="pic"></span><div><b>${h(c.sender)}</b><span class="hd">${c.ad ? '광고 전화 의심 · ' : ''}부재중</span></div><span class="hd">${since(c.ts)}</span></div>`
          : `<button class="prow" data-c="${c.id}"><span class="pic">${ICO_CALL}</span><div><b>${h(contactName())}</b><span class="hd">발신 · ${callLen(c.dur)}</span></div><span class="hd">${since(c.ts)}</span></button>`).join('')
        : '<div class="none sm">아직 통화 기록이 없어요</div>');
    if (missed.some((o) => !o.read)) { missed.forEach((o) => (o.read = true)); persist('others'); }
    q('#pCall', body).onclick = () => startCall();
    q('#pMsg', body).onclick = () => openMini('msgSeven');
    qa('.prow', body).forEach((r) => (r.onclick = () => showCallLog(r.dataset.c)));
  }

  // 메모
  function memoList(body, act) {
    act.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
    act.onclick = () => memoEdit(null);
    const list = state.memos.slice().sort((a, b) => b.ts - a.ts);
    body.innerHTML = list.length ? `<div class="mlist">${list.map((m) => { const [t, ...rest] = (m.body || '').split('\n'); return `<button class="mrow" data-m="${m.id}"><b>${h(t || '새 메모')}</b><span>${since(m.ts)} · ${h(rest.join(' ').slice(0, 40)) || '추가 내용 없음'}</span></button>`; }).join('')}</div>`
      : '<div class="none">메모가 없어요.<br>오른쪽 위 연필로 새 메모를 써 보세요.</div>';
    qa('.mrow', body).forEach((r) => { r.onclick = () => memoEdit(r.dataset.m); holdable(r, () => memoMenu(r.dataset.m)); });
  }
  function memoMenu(id) {
    const m = state.memos.find((x) => x.id === id); if (!m) return;
    choose([
      { label: '복사', run: () => copyText(m.body) },
      { label: '메모 삭제', red: true, run: async () => { if (await confirmBox('이 메모를 지울까요?', '삭제', true)) { state.memos = state.memos.filter((x) => x.id !== id); await persist('memos'); paintMini(); } } },
    ]);
  }
  function memoEdit(id) {
    let m = id ? state.memos.find((x) => x.id === id) : null;
    openLayer('메모', (body) => {
      body.innerHTML = `<textarea class="memoed" id="memoTa" placeholder="제목은 첫 줄에">${h(m?.body || '')}</textarea>`;
      const t = q('#memoTa', body);
      t.focus();
      let timer = null;
      t.oninput = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const v = t.value;
          if (!m && !v.trim()) return;
          if (!m) { m = { id: newId(), body: v, ts: Date.now() }; state.memos.push(m); } else { m.body = v; m.ts = Date.now(); }
          if (!v.trim()) state.memos = state.memos.filter((x) => x !== m);
          await persist('memos');
        }, 400);
      };
    });
    q('#layer').classList.add('onmini');
  }

  // 사진
  function allPhotos() {
    const fromDM = [...state.dms.filter((d) => d.image).map((d) => ({ id: 'dm-' + d.id, src: d.image, ts: d.ts, from: 'dm' })), ...state.sms.filter((m) => m.image).map((m) => ({ id: 'sms-' + m.id, src: m.image, ts: m.ts, from: 'sms' }))];
    return [...state.photos.map((p) => ({ ...p, from: 'mine' })), ...fromDM].sort((a, b) => b.ts - a.ts);
  }
  function photoGrid(body, act) {
    act.innerHTML = '<label class="ib2"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><input type="file" accept="image/*" id="phAdd" hidden multiple></label>';
    q('#phAdd', act).onchange = async function () {
      const fs = [...(this.files || [])]; this.value = '';
      for (const f of fs) { try { state.photos.push({ id: newId(), src: await shrink(f, 1200, 0.82), ts: Date.now() }); } catch {} }
      await persist('photos'); paintMini();
    };
    const list = allPhotos();
    body.innerHTML = list.length ? `<div class="pgrid">${list.map((p) => `<button class="pcell" data-p="${p.id}" style="background-image:url(${p.src})"></button>`).join('')}</div><div class="pcount">사진 ${list.length}장</div>`
      : '<div class="none">사진이 없어요.<br>오른쪽 위 ＋로 추가하거나, DM에서 주고받은 사진이 여기 모여요.</div>';
    qa('.pcell', body).forEach((c) => (c.onclick = () => photoView(c.dataset.p)));
  }
  function photoView(id) {
    const p = allPhotos().find((x) => x.id === id); if (!p) return;
    openLayer('', (body, foot) => {
      body.innerHTML = `<div class="photo"><img src="${p.src}" alt=""></div>`;
      foot.innerHTML = `<div class="foot1 row2"><button class="btn soft" id="phSend">메시지로 보내기</button>${p.from === 'mine' ? '<button class="btn soft redtxt" id="phDel">삭제</button>' : ''}</div>`;
      q('#phSend', foot).onclick = () => { layers.length = 0; q('#layer').hidden = true; q('#layer').classList.remove('onmini'); openMini('msgSeven'); sendSMS('', p.src); };
      if (q('#phDel', foot)) q('#phDel', foot).onclick = async () => { if (await confirmBox('이 사진을 지울까요?', '삭제', true)) { state.photos = state.photos.filter((x) => x.id !== id); await persist('photos'); closeLayer(); paintMini(); } };
    });
    q('#layer').classList.add('onmini');
  }

  // 캘린더
  let calMonth = new Date(), calPick = ymd(new Date());
  function calView(body, act) {
    act.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
    act.onclick = () => addEvent(calPick);
    const y = calMonth.getFullYear(), m = calMonth.getMonth(), first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), today = ymd(new Date());
    let cells = '';
    for (let i = 0; i < first.getDay(); i++) cells += '<span></span>';
    for (let d = 1; d <= days; d++) {
      const key = ymd(new Date(y, m, d)), has = state.events.some((e) => e.date === key);
      cells += `<button class="cd ${key === today ? 'today' : ''} ${key === calPick ? 'pick' : ''}" data-d="${key}">${d}${has ? '<i></i>' : ''}</button>`;
    }
    const evs = state.events.filter((e) => e.date === calPick);
    body.innerHTML = `<div class="calhead"><button class="ib2" id="cPrev">‹</button><b>${y}년 ${m + 1}월</b><button class="ib2" id="cNext">›</button></div>
      <div class="calgrid wk">${'일월화수목금토'.split('').map((w) => `<span>${w}</span>`).join('')}</div><div class="calgrid">${cells}</div>
      <div class="calday"><b>${Number(calPick.slice(5, 7))}월 ${Number(calPick.slice(8))}일</b>${calPick !== today ? `<span class="hd"> · ${dday(calPick)}</span>` : ''}</div>
      ${evs.length ? evs.map((e) => `<button class="evrow" data-e="${e.id}"><i></i>${h(e.title)}</button>`).join('') : '<div class="none sm">일정이 없어요. 오른쪽 위 ＋로 추가해요.</div>'}
      <p class="hint calnote">다가오는 2주 일정은 그 사람도 알고 있어서, 대화에서 자연스럽게 챙겨 줄 수 있어요.</p>`;
    q('#cPrev', body).onclick = () => { calMonth = new Date(y, m - 1, 1); paintMini(); };
    q('#cNext', body).onclick = () => { calMonth = new Date(y, m + 1, 1); paintMini(); };
    qa('.cd', body).forEach((c) => (c.onclick = () => { calPick = c.dataset.d; paintMini(); }));
    qa('.evrow', body).forEach((r) => (r.onclick = () => eventMenu(r.dataset.e)));
  }
  async function addEvent(date) {
    const v = await textBox(`${Number(date.slice(5, 7))}월 ${Number(date.slice(8))}일 일정`, '');
    if (!v || !v.trim()) return;
    state.events.push({ id: newId(), date, title: v.trim().slice(0, 80) });
    await persist('events'); paintMini();
  }
  function eventMenu(id) {
    const e = state.events.find((x) => x.id === id); if (!e) return;
    choose([
      { label: '고치기', run: async () => { const v = await textBox('일정 고치기', e.title); if (v && v.trim()) { e.title = v.trim(); await persist('events'); paintMini(); } } },
      { label: '일정 삭제', red: true, run: async () => { state.events = state.events.filter((x) => x.id !== id); await persist('events'); paintMini(); } },
    ]);
  }

  // ───────────────────────────────── 쇼핑 (그 사람의 주문 내역)
  const SHOP_STEPS = ['결제완료', '상품준비', '배송중', '배송완료'];
  let shopBusy = false;
  async function refreshShop() {
    if (shopBusy) return;
    shopBusy = true; if (mini === 'shop') paintMini();
    try {
      const me = state.cfg.me.name || '나', c = state.cfg.char;
      const past = state.shop.slice(-12).map((o) => `${o.item} (${o.status})`).join(', ') || '(없음)';
      const r = await gen({
        system: sheetOf(),
        turns: [{ role: 'user', parts: [{ text: `[최근 대화]\n${dmTranscript(14)}\n\n[이미 있는 주문]\n${past}\n\n` +
          `지금 네 온라인 쇼핑 주문 내역에 새로 생긴 주문을 1~3개 정해 줘. ${c.name || '너'}의 성격·직업·취미·요즘 일상에 딱 맞는, 진짜 살 법한 물건으로.\n` +
          `- 가끔(세 번에 한 번 정도)은 ${me}에게 줄 선물로 보이는 것도 섞어 (티 나지 않게, note 에 살짝 힌트).\n- price 는 원화 정수, emoji 는 물건을 나타내는 이모지 1개, status 는 결제완료/상품준비/배송중/배송완료 중 하나.` }] }],
        schema: { type: 'OBJECT', properties: { orders: { type: 'ARRAY', items: { type: 'OBJECT', properties: { item: { type: 'STRING' }, option: { type: 'STRING' }, price: { type: 'INTEGER' }, emoji: { type: 'STRING' }, status: { type: 'STRING', enum: SHOP_STEPS }, note: { type: 'STRING' } }, required: ['item', 'price', 'status'] } } }, required: ['orders'] },
      });
      const now = Date.now();
      (r.orders || []).slice(0, 3).forEach((o, i) => state.shop.push({ id: newId(), item: String(o.item).slice(0, 60), option: String(o.option || '').slice(0, 40), price: Math.max(0, o.price | 0), emoji: String(o.emoji || '📦').slice(0, 4), status: SHOP_STEPS.includes(o.status) ? o.status : '결제완료', note: String(o.note || '').slice(0, 80), ts: now - i * 3600000 * (1 + Math.random() * 20) }));
      // 오래된 주문은 하나씩 배송이 진행되게
      state.shop.forEach((o) => { const k = SHOP_STEPS.indexOf(o.status); if (k < 3 && now - o.ts > 6 * 3600000) o.status = SHOP_STEPS[Math.min(3, k + 1)]; });
      state.shop = state.shop.slice(-80);
      try { localStorage.setItem('tl-shopat', String(now)); } catch {}
      await persist('shop');
    } catch (e) { say(e.message, 3200); }
    shopBusy = false; if (mini === 'shop') paintMini();
  }
  const won = (n) => '₩' + Number(n || 0).toLocaleString('ko-KR');
  function shopView(body, act) {
    act.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    act.onclick = refreshShop;
    let at = 0; try { at = Number(localStorage.getItem('tl-shopat')) || 0; } catch {}
    if (!state.shop.length && !shopBusy && !at) { refreshShop(); }
    const list = state.shop.slice().sort((a, b) => b.ts - a.ts);
    body.innerHTML = `<div class="shopacct">${contactFace('sm')}<div><b>${h(contactName())}</b><span class="hd">님의 주문 내역</span></div></div>` +
      (shopBusy ? '<div class="writing">주문 내역을 불러오는 중…</div>' : '') +
      (list.length ? list.map((o) => `<button class="order" data-o="${o.id}"><span class="othumb">${h(o.emoji)}</span><div class="obody"><span class="ostat s${SHOP_STEPS.indexOf(o.status)}">${h(o.status)}</span><b>${h(o.item)}</b>${o.option ? `<span class="hd">${h(o.option)}</span>` : ''}<span class="oprice">${won(o.price)}</span></div><span class="hd">${since(o.ts)}</span></button>`).join('')
        : shopBusy ? '' : '<div class="none">주문 내역이 없어요. 오른쪽 위 ↻를 눌러 보세요.</div>');
    qa('.order', body).forEach((b) => (b.onclick = () => orderView(b.dataset.o)));
  }
  function orderView(id) {
    const o = state.shop.find((x) => x.id === id); if (!o) return;
    openLayer('주문 상세', (body) => {
      const k = SHOP_STEPS.indexOf(o.status);
      body.innerHTML = `<div class="odetail"><span class="othumb big">${h(o.emoji)}</span><h2>${h(o.item)}</h2>${o.option ? `<div class="hd">${h(o.option)}</div>` : ''}<div class="oprice big">${won(o.price)}</div>
        <div class="track">${SHOP_STEPS.map((st, i) => `<div class="tstep ${i <= k ? 'done' : ''}"><i></i><span>${st}</span></div>`).join('')}</div>
        <div class="orow"><span class="hd">주문일</span><span>${new Date(o.ts).getFullYear()}.${new Date(o.ts).getMonth() + 1}.${new Date(o.ts).getDate()}</span></div>
        <div class="orow"><span class="hd">주문자</span><span>${h(contactName())}</span></div>
        ${o.note ? `<div class="onote">💬 ${h(o.note)}</div>` : ''}</div>`;
    });
  }

  // ───────────────────────────────── 위치 (커플 위치 공유)
  let locBusy = false;
  async function refreshLoc() {
    if (locBusy) return;
    locBusy = true; if (mini === 'loc') paintMini();
    try {
      const me = state.cfg.me.name || '나';
      const prev = state.loc?.place ? `${state.loc.place} (${state.loc.area || ''}, ${since(state.loc.ts)} 전)` : '(없음)';
      const r = await gen({
        system: sheetOf(),
        turns: [{ role: 'user', parts: [{ text: `[최근 대화]\n${dmTranscript(16)}\n\n[직전에 공유된 네 위치]\n${prev}\n\n[${me}의 위치] ${state.loc?.myPlace || '집'}\n\n` +
          `${me}와 쓰는 커플 위치 공유 앱에 지금 네 위치가 어떻게 보일지 정해 줘. 지금 시각, 네 직업과 생활 패턴, 최근 대화에서 말한 일정과 어긋나지 않게.\n` +
          `- place: 장소 이름(가게·건물 이름처럼 구체적으로), area: 동네/지역, status: stay(머무는 중) 또는 moving(이동 중), battery: 1~100, distanceKm: ${me}와의 거리(km, 소수 한 자리),\n- history: 오늘 들렀던 곳 2~4개 (time 은 HH:MM, 시간순, 지금 장소 포함)` }] }],
        schema: { type: 'OBJECT', properties: { place: { type: 'STRING' }, area: { type: 'STRING' }, status: { type: 'STRING', enum: ['stay', 'moving'] }, battery: { type: 'INTEGER' }, distanceKm: { type: 'NUMBER' }, history: { type: 'ARRAY', items: { type: 'OBJECT', properties: { time: { type: 'STRING' }, place: { type: 'STRING' } }, required: ['time', 'place'] } } }, required: ['place', 'status'] },
        temp: 0.9,
      });
      state.loc = { ...(state.loc || {}), place: String(r.place || '').slice(0, 40), area: String(r.area || '').slice(0, 30), status: r.status === 'moving' ? 'moving' : 'stay', battery: Math.min(100, Math.max(1, r.battery | 0 || 60)), dist: Math.max(0, Number(r.distanceKm) || 0), history: (r.history || []).slice(0, 5).map((x) => ({ time: String(x.time).slice(0, 5), place: String(x.place).slice(0, 40) })), ts: Date.now() };
      await persist('loc');
    } catch (e) { say(e.message, 3200); }
    locBusy = false; if (mini === 'loc') paintMini();
  }
  function hashN(str, mod) { let x = 0; for (const ch of String(str)) x = (x * 31 + ch.charCodeAt(0)) >>> 0; return x % mod; }
  function locView(body, act) {
    act.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    act.onclick = refreshLoc;
    const L = state.loc || {};
    if ((!L.ts || Date.now() - L.ts > 60 * 60000) && !locBusy) setTimeout(refreshLoc, 50);   // 1시간 지나면 새로
    const mx = 70 + hashN(L.place || 'x', 220), my = 60 + hashN((L.place || 'x') + 'y', 150);
    const ux = 60 + hashN(L.myPlace || '집', 90), uy = 190 + hashN((L.myPlace || '집') + 'q', 70);
    const near = L.dist != null && L.dist < 0.3;
    body.innerHTML = `<div class="map"><svg viewBox="0 0 360 300" preserveAspectRatio="xMidYMid slice">
        <rect width="360" height="300" class="m-bg"/><path d="M-10 230 C 80 200, 140 260, 220 220 S 330 160, 380 190" class="m-river"/>
        <rect x="236" y="34" width="96" height="70" rx="14" class="m-park"/><rect x="24" y="22" width="70" height="46" rx="8" class="m-blk"/><rect x="120" y="120" width="80" height="54" rx="8" class="m-blk"/><rect x="250" y="236" width="80" height="44" rx="8" class="m-blk"/>
        <path d="M0 96 H360 M0 186 H360 M108 0 V300 M222 0 V300" class="m-road"/><path d="M0 40 L360 280" class="m-road2"/>
        ${near ? '' : `<line x1="${ux}" y1="${uy}" x2="${mx}" y2="${my}" class="m-line"/>`}
      </svg>
      <div class="pin you" style="left:${(ux / 360) * 100}%;top:${(uy / 300) * 100}%">${face('mine', 'sm')}</div>
      <div class="pin him ${L.status === 'moving' ? 'moving' : ''}" style="left:${(mx / 360) * 100}%;top:${(my / 300) * 100}%">${contactFace('sm')}</div>
      ${L.dist != null && !near ? `<div class="mdist">${L.dist < 1 ? Math.round(L.dist * 1000) + 'm' : L.dist.toFixed(1) + 'km'}</div>` : ''}${near ? '<div class="mdist near">같이 있어요 💞</div>' : ''}</div>
      <div class="lcard">${contactFace()}<div class="lbody"><b>${h(contactName())}</b><span>${locBusy && !L.place ? '위치 확인 중…' : `${h(L.place || '알 수 없음')}${L.area ? ' · ' + h(L.area) : ''}`}</span>
        <span class="hd">${L.status === 'moving' ? '이동 중' : '머무는 중'} · ${L.ts ? since(L.ts) + ' 전 업데이트' : ''}${locBusy && L.place ? ' · 새로고침 중…' : ''}</span></div>
        <div class="batt"><span class="bbar"><i style="width:${L.battery || 0}%" class="${(L.battery || 0) <= 20 ? 'low' : ''}"></i></span>${L.battery || '--'}%</div></div>
      ${(L.history || []).length ? `<div class="ltitle">오늘 다녀간 곳</div>${L.history.map((x, i) => `<div class="lrow"><i class="${i === L.history.length - 1 ? 'now' : ''}"></i><span class="hd">${h(x.time)}</span><span>${h(x.place)}</span></div>`).join('')}` : ''}
      <button class="lcard me" id="myPlace">${face('mine')}<div class="lbody"><b>나</b><span>${h(L.myPlace || '집')}</span><span class="hd">눌러서 내 위치 이름 바꾸기</span></div></button>`;
    q('#myPlace', body).onclick = async () => {
      const v = await textBox('지금 내 위치', L.myPlace || '집');
      if (v == null || !v.trim()) return;
      state.loc = { ...(state.loc || {}), myPlace: v.trim().slice(0, 30) }; await persist('loc'); paintMini();
    };
  }

  // ───────────────────────────────── 브라우저 (그 사람 계정으로 로그인 · 검색 기록)
  let webBusy = false;
  async function refreshWeb() {
    if (webBusy) return;
    webBusy = true; if (mini === 'web') paintMini();
    try {
      const me = state.cfg.me.name || '나';
      const past = state.web.slice(-15).map((w) => w.q).join(' / ') || '(없음)';
      const r = await gen({
        system: sheetOf(),
        turns: [{ role: 'user', parts: [{ text: `[최근 대화]\n${dmTranscript(16)}\n\n[이전 검색어]\n${past}\n\n` +
          `네 계정이 로그인된 브라우저의 검색 기록에 최근 몇 시간 사이 새로 생긴 것을 4~6개 만들어 줘. 네 직업·취미·고민·최근 대화·일정과 맞아야 하고, 진짜 사람 검색 기록처럼 짧고 날것이게(오타, 띄어쓰기 생략도 가끔).\n` +
          `- ${me}와 관련된 검색(선물, 데이트 장소, ${me}가 말한 것)도 한두 개 섞여도 좋아. 남이 보면 살짝 민망한 것도 가끔.\n- type 이 visit 이면 그 검색 후 들어간 페이지 제목(title)과 사이트 도메인(site, 예: namu.wiki, blog.naver.com).` }] }],
        schema: { type: 'OBJECT', properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { type: { type: 'STRING', enum: ['search', 'visit'] }, query: { type: 'STRING' }, title: { type: 'STRING' }, site: { type: 'STRING' } }, required: ['type', 'query'] } } }, required: ['items'] },
      });
      const now = Date.now(), list = (r.items || []).slice(0, 6);
      list.forEach((it, i) => state.web.push({ id: newId(), kind: it.type === 'visit' ? 'visit' : 'search', q: String(it.query).slice(0, 80), title: String(it.title || '').slice(0, 80), site: String(it.site || '').slice(0, 40), ts: now - (list.length - 1 - i) * (8 + Math.random() * 30) * 60000 }));
      state.web = state.web.slice(-150);
      try { localStorage.setItem('tl-webat', String(now)); } catch {}
      await persist('web');
    } catch (e) { say(e.message, 3200); }
    webBusy = false; if (mini === 'web') paintMini();
  }
  const FAVC = ['#4285f4', '#ea4335', '#fbbc04', '#34a853', '#a142f4', '#f06292', '#00acc1', '#ff7043'];
  function siteOf(w) {
    if (w.site) return w.site.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    return ['blog.naver.com', 'namu.wiki', 'm.cafe.naver.com', 'www.instiz.net', 'brunch.co.kr', 'tistory.com'][hashN(w.id, 6)];
  }
  function webView(body, act, foot) {
    let at = 0; try { at = Number(localStorage.getItem('tl-webat')) || 0; } catch {}
    if (!state.web.length && !webBusy && !at) refreshWeb();
    const list = state.web.slice().sort((a, b) => b.ts - a.ts);
    let html = `<div class="cr-top"><div class="cr-omni"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15.5 15.5 4.5 4.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span>검색어 또는 URL 입력</span></div><span class="cr-acc">${contactFace('xs')}</span></div>
      <div class="cr-head"><h1>방문 기록</h1><button class="cr-reload" id="crRe">${webBusy ? '불러오는 중…' : '새로고침'}</button></div>
      <div class="cr-who">${contactFace('xs')}<span><b>${h(contactName())}</b> 님으로 동기화 중</span></div>
      <div class="cr-find">방문 기록 검색</div>`;
    let day = '';
    for (const w of list) {
      const dt = new Date(w.ts), d = dt.toDateString() === new Date().toDateString() ? '오늘' : dt.toDateString() === new Date(Date.now() - 864e5).toDateString() ? '어제' : `${dt.getMonth() + 1}월 ${dt.getDate()}일 ${'일월화수목금토'[dt.getDay()]}요일`;
      if (d !== day) { html += `${day ? '</div>' : ''}<div class="cr-day">${d}</div><div class="cr-card">`; day = d; }
      if (w.kind === 'visit') {
        const st = siteOf(w);
        html += `<div class="cr-row"><span class="cr-fav" style="background:${FAVC[hashN(st, FAVC.length)]}">${h(st.replace(/^(www\.|m\.)/, '').slice(0, 1).toUpperCase())}</span><div class="cr-b"><b>${h(w.title || w.q)}</b><span>${h(st)}</span></div><span class="cr-t">${clock(w.ts)}</span></div>`;
      } else {
        html += `<div class="cr-row"><span class="cr-fav sr"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="m15 15 4.5 4.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></span><div class="cr-b"><b>${h(w.q)} - 검색</b><span>search.com</span></div><span class="cr-t">${clock(w.ts)}</span></div>`;
      }
    }
    if (day) html += '</div>';
    if (!list.length) html += `<div class="none">${webBusy ? '기록을 불러오는 중…' : '방문 기록이 없어요.'}</div>`;
    else html += '<div class="cr-clear">인터넷 사용 기록 삭제…</div>';
    body.innerHTML = html;
    q('#crRe', body).onclick = refreshWeb;
    foot.innerHTML = `<div class="cr-bar"><span>‹</span><span class="off">›</span><span class="plus">＋</span><span class="tabs">${Math.min(99, 3 + (list.length % 9))}</span><span>···</span></div>`;
  }

  // ───────────────────────────────── 동영상 (둘이 같이 쓰는 계정)
  let vidBusy = false, vidFilter = 'all';
  const VCOL = ['#ff9a8b,#ff6a88', '#a18cd1,#fbc2eb', '#84fab0,#8fd3f4', '#f6d365,#fda085', '#5ee7df,#b490ca', '#c3cfe2,#7f8fa6', '#ff758c,#ff7eb3', '#43e97b,#38f9d7'];
  async function refreshVid() {
    if (vidBusy) return;
    vidBusy = true; if (mini === 'vid') paintMini();
    try {
      const me = state.cfg.me.name || '나';
      const past = state.vids.slice(-12).map((v) => `${v.who === 'user' ? me : '너'}: ${v.title}`).join('\n') || '(없음)';
      const r = await gen({
        system: sheetOf(),
        turns: [{ role: 'user', parts: [{ text: `[최근 대화]\n${dmTranscript(14)}\n\n[같이 쓰는 동영상 계정의 최근 시청 기록]\n${past}\n\n` +
          `${me}와 같이 쓰는 동영상 앱 계정에, 네가 최근에 본 영상을 2~4개 만들어 줘. 네 취미·일·기분·최근 대화와 어울리게, 진짜 있을 법한 제목과 채널 이름으로.\n` +
          `- ${me}가 본 영상을 따라 본 것, ${me}가 좋아할 것 같아서 본 것도 가끔.\n- duration 은 "12:34" 형식, progress 는 끝까지 본 비율(0~100), emoji 는 썸네일을 나타내는 이모지 1개.` }] }],
        schema: { type: 'OBJECT', properties: { videos: { type: 'ARRAY', items: { type: 'OBJECT', properties: { title: { type: 'STRING' }, channel: { type: 'STRING' }, duration: { type: 'STRING' }, progress: { type: 'INTEGER' }, emoji: { type: 'STRING' } }, required: ['title', 'channel'] } } }, required: ['videos'] },
      });
      const now = Date.now(), list = (r.videos || []).slice(0, 4);
      list.forEach((v, i) => state.vids.push({ id: newId(), who: 'char', title: String(v.title).slice(0, 90), channel: String(v.channel || '').slice(0, 40), dur: /^\d{1,2}:\d{2}(:\d{2})?$/.test(v.duration || '') ? v.duration : `${3 + Math.floor(Math.random() * 20)}:${String(Math.floor(Math.random() * 60)).padStart(2, '0')}`, progress: Math.min(100, Math.max(3, v.progress | 0 || 60)), emoji: String(v.emoji || '🎬').slice(0, 4), col: VCOL[Math.floor(Math.random() * VCOL.length)], ts: now - (list.length - 1 - i) * (20 + Math.random() * 60) * 60000 }));
      state.vids = state.vids.slice(-120);
      try { localStorage.setItem('tl-vidat', String(now)); } catch {}
      await persist('vids');
    } catch (e) { say(e.message, 3200); }
    vidBusy = false; if (mini === 'vid') paintMini();
  }
  const views = (v) => { const n = v.views || (hashN(v.id + 'v', 900) + 3) * (hashN(v.id, 3) ? 1000 : 10); return n >= 10000 ? `${Math.round(n / 1000) / 10}만회` : n >= 1000 ? `${Math.round(n / 100) / 10}천회` : `${n}회`; };
  const chFace = (name) => `<span class="yt-ch" style="background:${FAVC[hashN(name || '?', FAVC.length)]}">${h((name || '나').slice(0, 1))}</span>`;
  let vidTab = 'home';
  const YT_LOGO = '<span class="yt-logo"><i><svg viewBox="0 0 24 24"><path d="M9 7.5v9l7.5-4.5Z" fill="#fff"/></svg></i>UTube</span>';
  function vidCard(v) {
    return `<button class="yt-card" data-v="${v.id}"><span class="yt-th" style="background:linear-gradient(135deg,${v.col || VCOL[0]})"><em>${h(v.emoji)}</em>${v.dur ? `<span class="vdur">${h(v.dur)}</span>` : ''}<span class="vprog"><i style="width:${v.progress}%"></i></span></span>
      <span class="yt-meta">${v.who === 'user' ? face('mine', 'yt') : chFace(v.channel)}<span class="yt-tx"><b>${h(v.title)}</b><span>${v.channel ? h(v.channel) + ' · ' : ''}조회수 ${views(v)} · ${since(v.ts)} 전</span><span class="vwho ${v.who}">${v.who === 'user' ? '내가 봄' : h(contactName()) + ' 시청'}</span></span><span class="yt-dots">⋮</span></span></button>`;
  }
  function vidView(body, act, foot) {
    let at = 0; try { at = Number(localStorage.getItem('tl-vidat')) || 0; } catch {}
    if (!state.vids.length && !vidBusy && !at) refreshVid();
    const all = state.vids.slice().sort((a, b) => b.ts - a.ts);
    if (vidTab === 'me') {
      body.innerHTML = `<div class="yt-top">${YT_LOGO}<span class="yt-ic"></span></div>
        <div class="yt-me"><span class="yt-pair">${contactFace('md')}${face('mine', 'md')}</span><div><b>${h(contactName())} · ${h(state.cfg.me.name || '나')}</b><span>같이 쓰는 계정 · 기록 ${all.length}개</span></div></div>
        <div class="yt-sec"><b>기록</b></div><div class="yt-hrow">${all.slice(0, 12).map((v) => `<button class="yt-mini" data-v="${v.id}"><span class="yt-th" style="background:linear-gradient(135deg,${v.col || VCOL[0]})"><em>${h(v.emoji)}</em><span class="vprog"><i style="width:${v.progress}%"></i></span></span><b>${h(v.title)}</b><span>${v.who === 'user' ? '내가 봄' : h(contactName())}</span></button>`).join('') || '<div class="none">아직 없어요</div>'}</div>
        <div class="yt-list"><div class="yt-li">🕘 <span>기록</span></div><div class="yt-li">▶️ <span>내 동영상</span></div><div class="yt-li">⏱️ <span>나중에 볼 동영상</span></div><div class="yt-li">👍 <span>좋아요 표시한 동영상</span></div></div>`;
    } else {
      const list = all.filter((v) => vidFilter === 'all' || v.who === vidFilter);
      body.innerHTML = `<div class="yt-top">${YT_LOGO}<button class="yt-ic" id="ytRe" title="새로고침"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
        <div class="yt-chips">${[['all', '전체'], ['char', contactName() + ' 시청'], ['user', '내 시청']].map(([k, l]) => `<button data-vf="${k}" class="${vidFilter === k ? 'on' : ''}">${h(l)}</button>`).join('')}</div>` +
        (vidBusy ? '<div class="writing">시청 기록을 불러오는 중…</div>' : '') +
        (list.length ? list.map(vidCard).join('') : vidBusy ? '' : '<div class="none">시청 기록이 없어요.</div>');
      q('#ytRe', body).onclick = refreshVid;
      qa('[data-vf]', body).forEach((b) => (b.onclick = () => { vidFilter = b.dataset.vf; paintMini(); }));
    }
    qa('[data-v]', body).forEach((b) => {
      b.onclick = () => vidOpen(b.dataset.v);
      holdable(b, () => choose([{ label: '기록에서 삭제', red: true, run: async () => { state.vids = state.vids.filter((x) => x.id !== b.dataset.v); await persist('vids'); paintMini(); } }]));
    });
    const ico = {
      home: '<svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v9h-5v-6H9v6H4Z" fill="currentColor"/></svg>',
      add: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 7v10M7 12h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    };
    foot.innerHTML = `<nav class="yt-nav"><button data-yt="home" class="${vidTab === 'home' ? 'on' : ''}">${ico.home}<span>홈</span></button><button data-yt="add">${ico.add}</button><button data-yt="me" class="${vidTab === 'me' ? 'on' : ''}">${face('mine', 'xs')}<span>나</span></button></nav>`;
    qa('[data-yt]', foot).forEach((b) => (b.onclick = async () => {
      if (b.dataset.yt !== 'add') { vidTab = b.dataset.yt; paintMini(); q('#miniBody').scrollTop = 0; return; }
      const t = await textBox('내가 본 영상 제목', '');
      if (!t || !t.trim()) return;
      state.vids.push({ id: newId(), who: 'user', title: t.trim().slice(0, 90), channel: '', dur: '', progress: 100, emoji: '▶️', col: VCOL[Math.floor(Math.random() * VCOL.length)], ts: Date.now() });
      await persist('vids'); paintMini(); say(`${contactName()}도 보게 될 거예요`);
    }));
  }
  function vidOpen(id) {
    const v = state.vids.find((x) => x.id === id); if (!v) return;
    openLayer('', (body) => {
      const next = state.vids.filter((x) => x.id !== id).sort((a, b) => b.ts - a.ts).slice(0, 6);
      body.innerHTML = `<div class="yt-player" style="background:linear-gradient(135deg,${v.col || VCOL[0]})"><em>${h(v.emoji)}</em><span class="vplay"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7Z" fill="#fff"/></svg></span><span class="vprog big"><i style="width:${v.progress}%"></i></span></div>
        <div class="yt-info"><h2>${h(v.title)}</h2><div class="yt-sub">조회수 ${views(v)} · ${since(v.ts)} 전</div>
        <div class="yt-chrow">${v.who === 'user' ? face('mine', 'yt') : chFace(v.channel)}<b>${h(v.channel || state.cfg.me.name || '나')}</b><span class="yt-subbtn">구독중</span></div>
        <div class="yt-acts"><span>👍 좋아요</span><button id="vShare">↗ 메시지로 공유</button><span>⬇ 오프라인 저장</span></div>
        <div class="yt-watch">${v.who === 'user' ? '내가 본 영상이에요' : `${h(contactName())} · ${since(v.ts)} 전 시청 · ${v.progress >= 95 ? '끝까지 봄' : `${v.progress}%까지 봄`}`}</div></div>
        ${next.length ? `<div class="yt-next">${next.map(vidCard).join('')}</div>` : ''}`;
      q('#vShare', body).onclick = () => { layers.length = 0; q('#layer').hidden = true; q('#layer').classList.remove('onmini'); openMini('msgSeven'); setTimeout(() => { const t = q('#smsIn'); if (t) { t.value = `"${v.title}" 봤어?`; grow(t); t.focus(); } }, 60); };
      qa('.yt-next [data-v]', body).forEach((b) => (b.onclick = () => { layers.pop(); vidOpen(b.dataset.v); }));
    });
  }

  // ───────────────────────────────── 익명 게시판 (썰판)
  let gosBusy = false, gosTab = 'all';
  const GOS_TAB = [['all', '전체'], ['two', '두 사람'], ['adult', '성인'], ['other', '그 밖의 얘기']];
  const adultOK = () => { try { return localStorage.getItem('tl-adult') === '1'; } catch { return false; } };
  const kn = (n) => n >= 10000 ? `${Math.round(n / 1000) / 10}만` : n >= 1000 ? `${Math.round(n / 100) / 10}천` : String(n);
  const GOS_SCHEMA = { type: 'OBJECT', properties: { posts: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
          board: { type: 'STRING', enum: ['two', 'adult', 'other'] }, tag: { type: 'STRING' }, title: { type: 'STRING' }, body: { type: 'STRING' }, nick: { type: 'STRING' },
          views: { type: 'INTEGER' }, likes: { type: 'INTEGER' },
          comments: { type: 'ARRAY', items: { type: 'OBJECT', properties: { nick: { type: 'STRING' }, text: { type: 'STRING' }, likes: { type: 'INTEGER' } }, required: ['text'] } },
        }, required: ['board', 'title', 'body'] } } }, required: ['posts'] };
  async function refreshGos(onlyAdult) {
    if (gosBusy) return;
    gosBusy = true; if (mini === 'gos') paintMini();
    try {
      const me = state.cfg.me.name || '나', cn = state.cfg.char.name || '그 사람';
      const past = state.gossip.slice(-12).map((g) => `- ${g.title}`).join('\n') || '(없음)';
      const wantAdult = onlyAdult || Math.random() < 0.4, wantOther = Math.random() < 0.3;
      const ctx = `[최근 ${cn}와 ${me}의 대화]\n${dmTranscript(16)}\n\n[최근 네 공계·비계 글]\n${feedDigest()}\n\n[이미 올라온 게시판 글 제목]\n${past}\n\n`;
      const posts = [];
      if (!onlyAdult) {
      const r = await gen({
        system: sheetOf(),
        temp: 1.1,
        turns: [{ role: 'user', parts: [{ text: `[최근 ${cn}와 ${me}의 대화]\n${dmTranscript(16)}\n\n[최근 네 공계·비계 글]\n${feedDigest()}\n\n[이미 올라온 게시판 글 제목]\n${past}\n\n` +
          `이번엔 네가 아니라, 위 세계관 속 사람들이 쓰는 **익명 가십 게시판**의 새 글을 만들어 줘. 글쓴이는 ${cn}를 지켜보는 대중·팬·안티·업계 사람·목격자 등이다.\n` +
          `- board "two": ${cn}와 ${me}에 대한 가감 없는 이야기. 열애 추측, 목격담, 둘의 SNS·공계 글 해석, 과거 행적·공적인 기록(경력, 기사, 공식 발표 등 세계관 속 사실), 응원·질투·비판 반응을 골고루. 확실하지 않은 건 추측답게. 3~4개.\n` +
          (wantOther ? `- board "other": 둘이 아닌, 이 세계관에 어울리는 다른 인물·사건에 대한 가십 1개.\n` : '') +
          `- 진짜 커뮤니티 말투로(음슴체, ㅋㅋ, 초성, 줄임말). 제목은 어그로 있게. tag 는 목격/추측/기사/정보/질문/반응/썰 중 하나.\n- 각 글에 댓글 3~6개(공감·반박·드립·추가 제보가 섞이게), 댓글 likes 는 0~900.\n- views 300~90000, likes 0~3000.` }] }],
        schema: GOS_SCHEMA,
      });
      posts.push(...(r.posts || []).slice(0, 6));
      }
      if (wantAdult) {
        try {
          const r2 = await gen({
            system: sheetOf(), temp: 1.1, open: true,
            turns: [{ role: 'user', parts: [{ text: ctx + `이번엔 네가 아니라, 위 세계관 속 사람들이 쓰는 익명 가십 게시판의 **성인인증(19금) 게시판** 새 글을 1~2개 만들어 줘. board 는 모두 "adult".\n` +
              `- 성인 게시판답게 ${cn}와 ${me}의 성적인 관계에 대한 썰·추측·망상글을 수위 높게, 성적인 장면과 묘사를 돌려 말하지 말고 직접적이고 노골적으로 써도 된다.\n- 등장인물은 모두 성인이고, 서로 원해서 하는 합의된 관계로만 쓴다.\n` +
              `- 진짜 커뮤니티 말투로(음슴체, ㅋㅋ, 초성). 제목은 어그로 있게. tag 는 썰/추측/망상/목격 중 하나.\n- 각 글에 댓글 3~6개, 댓글 likes 는 0~900. views 300~90000, likes 0~3000.` }] }],
            schema: GOS_SCHEMA,
          });
          posts.push(...(r2.posts || []).slice(0, 2).map((p) => ({ ...p, board: 'adult' })));
        } catch (e) { if (onlyAdult) throw e; }
      }
      const now = Date.now(), list = posts;
      list.forEach((p, i) => state.gossip.push({
        id: newId(), board: ['two', 'adult', 'other'].includes(p.board) ? p.board : 'two', tag: String(p.tag || '').slice(0, 4),
        title: String(p.title).slice(0, 80), body: String(p.body).slice(0, 4000), nick: String(p.nick || 'ㅇㅇ').slice(0, 14),
        views: Math.max(30, p.views | 0 || 1000), likes: Math.max(0, p.likes | 0), mine: null,
        comments: (p.comments || []).slice(0, 8).map((c, j) => ({ id: newId() + j, nick: String(c.nick || 'ㅇㅇ').slice(0, 14), text: String(c.text).slice(0, 300), likes: Math.max(0, c.likes | 0), ts: now - (list.length - i) * 4e5 + j * 9e4 })),
        ts: now - (list.length - 1 - i) * (6 + Math.random() * 25) * 60000,
      }));
      state.gossip = state.gossip.slice(-120);
      await persist('gossip');
    } catch (e) { say(e.message, 3200); }
    gosBusy = false; if (mini === 'gos') paintMini();
  }
  async function adultGate() {
    if (adultOK()) return true;
    const ok = await confirmBox('이 게시판은 성인만 볼 수 있어요. 만 19세 이상인가요?', '네, 성인이에요');
    if (ok) try { localStorage.setItem('tl-adult', '1'); } catch {}
    return ok;
  }
  function gosView(body, act, foot) {
    if (!state.gossip.length && !gosBusy) { let at = 0; try { at = Number(localStorage.getItem('tl-gosat')) || 0; } catch {} if (!at) { try { localStorage.setItem('tl-gosat', String(Date.now())); } catch {} refreshGos(); } }
    const list = state.gossip.filter((g) => gosTab === 'all' || g.board === gosTab).slice().sort((a, b) => b.ts - a.ts);
    const best = state.gossip.filter((g) => g.board !== 'adult').slice().sort((a, b) => b.likes - a.likes).slice(0, 3);
    let html = `<div class="pn-top"><span class="pn-logo">썰<b>판</b></span><span class="pn-sub">익명 수다 게시판</span><button class="pn-re" id="pnRe"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4.5h-4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
      <div class="pn-tabs">${GOS_TAB.map(([k, l]) => `<button data-g="${k}" class="${gosTab === k ? 'on' : ''}">${l}${k === 'adult' ? ' <i class="pn-19">19</i>' : ''}</button>`).join('')}</div>`;
    if (gosTab === 'adult' && !adultOK()) {
      html += `<div class="pn-gate"><div class="pn-19 big">19</div><b>성인인증이 필요한 게시판이에요</b><span>만 19세 미만은 볼 수 없어요.</span><button class="btn blue" id="pnAuth">성인인증 하기</button></div>`;
    } else {
      if (gosTab === 'all' && best.length) html += `<div class="pn-best"><div class="pn-bh">🔥 오늘의 톡</div>${best.map((g, i) => `<button class="pn-brow" data-p="${g.id}"><em>${i + 1}</em><span>${h(g.title)}</span><i>${g.comments.length}</i></button>`).join('')}</div>`;
      if (gosBusy) html += '<div class="writing">새 글 불러오는 중…</div>';
      html += list.map((g) => {
        const lock = g.board === 'adult' && !adultOK();
        return `<button class="pn-row" data-p="${g.id}"><div class="pn-rb"><b>${g.board === 'adult' ? '<i class="pn-19">19</i>' : ''}${g.tag ? `<span class="pn-tag">${h(g.tag)}</span>` : ''}${lock ? '성인인증 후 볼 수 있는 글이에요' : h(g.title)}</b>
          <span class="pn-pre">${lock ? '' : h(g.body.replace(/\s+/g, ' ').slice(0, 60))}</span>
          <span class="pn-m">${h(g.nick)} · ${since(g.ts)} · 조회 ${kn(g.views)} · 추천 ${kn(g.likes + (g.mine === 'up' ? 1 : 0))}</span></div><span class="pn-cc">${g.comments.length}<small>댓글</small></span></button>`;
      }).join('') || (gosBusy ? '' : '<div class="none">아직 글이 없어요. ↻를 눌러 보세요.</div>');
    }
    body.innerHTML = html;
    q('#pnRe', body).onclick = () => refreshGos(gosTab === 'adult' && adultOK());
    qa('[data-g]', body).forEach((b) => (b.onclick = () => { gosTab = b.dataset.g; paintMini(); q('#miniBody').scrollTop = 0; }));
    const au = q('#pnAuth', body); if (au) au.onclick = async () => { if (await adultGate()) paintMini(); };
    qa('[data-p]', body).forEach((b) => {
      b.onclick = async () => { const g = state.gossip.find((x) => x.id === b.dataset.p); if (g && g.board === 'adult' && !(await adultGate())) return; gosOpen(b.dataset.p); };
      holdable(b, () => choose([{ label: '이 글 숨기기', red: true, run: async () => { state.gossip = state.gossip.filter((x) => x.id !== b.dataset.p); await persist('gossip'); paintMini(); } }]));
    });
  }
  function gosOpen(id) {
    const g = state.gossip.find((x) => x.id === id); if (!g) return;
    const bname = { two: '두 사람', adult: '19금', other: '그 밖의 얘기' }[g.board];
    if (!g.seen) { g.seen = 1; g.views += 1; persist('gossip'); }
    openLayer(bname, (body, foot) => {
      const cs = g.comments.slice().sort((a, b) => a.ts - b.ts), best = g.comments.filter((c) => c.likes >= 50).sort((a, b) => b.likes - a.likes).slice(0, 2);
      const cRow = (c, isBest) => `<div class="pn-c${isBest ? ' best' : ''}"><div class="pn-ch">${isBest ? '<i class="pn-bb">BEST</i>' : ''}<b class="${c.me ? 'me' : ''}">${h(c.nick)}</b><span>${since(c.ts)}</span></div><p>${h(c.text)}</p><div class="pn-cl">👍 ${c.likes}</div></div>`;
      body.innerHTML = `<div class="pn-art"><div class="pn-bn">${g.board === 'adult' ? '<i class="pn-19">19</i>' : ''}${h(bname)}${g.tag ? ' · ' + h(g.tag) : ''}</div><h2>${h(g.title)}</h2>
        <div class="pn-m">${h(g.nick)} · ${new Date(g.ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · 조회 ${kn(g.views)}</div>
        <div class="pn-body">${h(g.body)}</div>
        <div class="pn-vote"><button data-vt="up" class="${g.mine === 'up' ? 'on' : ''}">👍 추천 ${kn(g.likes + (g.mine === 'up' ? 1 : 0))}</button><button data-vt="down" class="${g.mine === 'down' ? 'on' : ''}">👎 반대 ${g.mine === 'down' ? 1 + (hashN(g.id, 40)) : hashN(g.id, 40)}</button></div></div>
        ${best.length ? `<div class="pn-cs">${best.map((c) => cRow(c, true)).join('')}</div>` : ''}
        <div class="pn-ct">댓글 ${g.comments.length}</div><div class="pn-cs">${cs.map((c) => cRow(c)).join('')}</div>`;
      qa('[data-vt]', body).forEach((b) => (b.onclick = () => { g.mine = g.mine === b.dataset.vt ? null : b.dataset.vt; persist('gossip'); paintLayer(); }));
      foot.innerHTML = `<div class="pn-write"><input id="pnIn" placeholder="익명으로 댓글 달기" maxlength="300"><button id="pnSend">등록</button></div>`;
      const send = async () => {
        const t = q('#pnIn').value.trim(); if (!t) return;
        g.comments.push({ id: newId(), nick: '익명(나)', me: 1, text: t, likes: 0, ts: Date.now() });
        await persist('gossip'); paintLayer(); const b2 = q('#layerBody'); b2.scrollTop = b2.scrollHeight;
      };
      q('#pnSend').onclick = send; q('#pnIn').onkeydown = (e) => { if (e.key === 'Enter') send(); };
    });
  }

  // ───────────────────────────────── 처음 시작
  function welcome() {
    q('#hello').hidden = false; q('#app').hidden = true;
    const w = q('#hello');
    w.innerHTML = `<div class="hi"><div class="logo">@</div><h1>타임라인</h1><p class="hd">그 사람의 공계와 비계, 그리고 둘만의 DM.</p>
      <div class="fld"><label>Gemini API 키</label><div class="hint">aistudio.google.com → API 키 만들기 (새 프로젝트로). 이 기기에만 저장돼요.</div><input class="inp mono" id="hk" type="password" autocomplete="off" placeholder="키 붙여 넣기"></div>
      <div class="fld"><label>그 사람의 이름</label><input class="inp" id="hc"></div>
      <div class="fld"><label>나를 부르는 호칭</label><input class="inp" id="hm"></div>
      <button class="btn blue full" id="hgo">시작하기</button>
      <p class="hint" style="margin-top:14px">어떤 사람인지, 계정 아이디와 프사는 시작한 뒤 설정에서 채워요.</p></div>`;
    q('#hgo').onclick = async function () {
      const k = q('#hk').value.trim(), c = q('#hc').value.trim(), m = q('#hm').value.trim();
      if (!k || !c || !m) return say('세 칸을 모두 채워 주세요');
      this.disabled = true; say('연결 확인 중…', 8000);
      try {
        modelCache = await listModels(k);
        try { localStorage.setItem('tl-models', JSON.stringify(modelCache)); } catch {}
        state.cfg.ai.keys = [k]; state.cfg.ai.model = pickDefault(modelCache);
        state.cfg.char.name = c; state.cfg.me.name = m; state.cfg.setup = true;
        await persist('cfg');
        q('#hello').hidden = true;
        q('#meFace').innerHTML = face('mine', 'sm');
        say('준비됐어요! 설정에서 그 사람에 대해 알려 주세요', 3500);
        openMini('set');
      } catch (e) { this.disabled = false; say(e.message, 3500); }
    };
  }

  // 새 버전이 올라왔으면 알아서 새로 불러오기 (아이폰 홈 화면 앱이 옛 화면을 붙잡고 있을 때)
  async function checkUpdate() {
    try {
      const mine = (document.querySelector('script[src*="app.js"]')?.getAttribute('src') || '').split('v=')[1] || '';
      const r = await fetch('index.html?check=' + Date.now(), { cache: 'no-store' });
      const live = ((await r.text()).match(/app\.js\?v=(\d+)/) || [])[1] || '';
      if (live && mine && live !== mine && !call.id && !making && !replying) {
        try { if (sessionStorage.getItem('tl-reloaded') === live) return; sessionStorage.setItem('tl-reloaded', live); } catch {}
        location.replace(location.pathname + '?v=' + live);
      }
    } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkUpdate(); });
  setTimeout(checkUpdate, 1500);

  (async () => {
    try { await navigator.storage?.persist?.(); } catch {}
    await loadState();
    if (!state.cfg.setup) return welcome();
    q('#meFace').innerHTML = face('mine', 'sm');
    goHome();
  })();
})();
