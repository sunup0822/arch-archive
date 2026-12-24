/* 한국 현대 건축 아카이브 — 카카오맵 + Supabase */
(() => {
'use strict';
const CFG = window.CONFIG || {};
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^(https:\/\/|data:image\/|blob:)/.test(u || '') ? u : '';
const REGIONS = ['서울','부산','대구','인천','광주','대전','울산','세종','경기','강원','충북','충남','전북','전남','경북','경남','제주'];
const LONG = [['충청북','충북'],['충청남','충남'],['전라북','전북'],['전라남','전남'],['경상북','경북'],['경상남','경남']];
function normRegion(addr) {
  const t = String(addr || '').trim().split(/\s+/)[0] || '';
  for (const [a, b] of LONG) if (t.startsWith(a)) return b;
  return REGIONS.find(r => t.startsWith(r)) || '';
}
const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}-${String(t.getDate()).padStart(2,'0')}`; };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random()*16|0; return (c==='x'?r:(r&3|8)).toString(16); }));
const hasCoord = b => typeof b.lat === 'number' && typeof b.lng === 'number';

if (CFG.SITE_TITLE) { $('#siteTitle').textContent = CFG.SITE_TITLE; document.title = CFG.SITE_TITLE; }
if (CFG.SITE_SUBTITLE) $('#siteSub').textContent = CFG.SITE_SUBTITLE;

/* ───────── 저장소 ───────── */
const REMOTE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
const sb = REMOTE ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;
const LKEY = 'arch-archive-demo';
const store = REMOTE ? {
  async list() {
    const { data, error } = await sb.from('buildings').select('*').order('created_at', { ascending: false });
    if (error) throw error; return data;
  },
  async save(rec) {
    const { error } = await sb.from('buildings').upsert(rec);
    if (error) throw error;
  },
  async del(id) {
    const { error } = await sb.from('buildings').delete().eq('id', id);
    if (error) throw error;
  },
  async upload(blob, id) {
    const path = `${id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
    const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error;
    return { path, url: sb.storage.from('photos').getPublicUrl(path).data.publicUrl };
  },
  async removeFiles(paths) {
    paths = paths.filter(Boolean); if (paths.length) await sb.storage.from('photos').remove(paths);
  }
} : {
  read() { try { return JSON.parse(localStorage.getItem(LKEY)) || []; } catch { return []; } },
  write(l) { localStorage.setItem(LKEY, JSON.stringify(l)); },
  async list() { return this.read(); },
  async save(rec) { const l = this.read(); const i = l.findIndex(x => x.id === rec.id); if (i < 0) l.unshift(rec); else l[i] = rec; this.write(l); },
  async del(id) { this.write(this.read().filter(x => x.id !== id)); },
  async upload(blob) { const url = await new Promise((r, j) => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = j; f.readAsDataURL(blob); }); return { path: '', url }; },
  async removeFiles() {}
};

let items = [], loaded = false, session = null, sel = null;
const canWrite = () => !REMOTE || !!session;
const status = t => { $('#status').textContent = t; $('#status').hidden = !t; };

async function reload() {
  try { items = (await store.list()).map(clean); loaded = true; render(); if (!fitted) fitAll(); }
  catch (e) {
    loaded = true; render();
    status('기록을 불러오지 못했습니다. Supabase에서 schema.sql을 실행했는지 확인해 주세요. (' + (e.message || e) + ')');
  }
}
function clean(b) {
  return { ...b, lat: b.lat == null ? null : +b.lat, lng: b.lng == null ? null : +b.lng,
    tags: Array.isArray(b.tags) ? b.tags : [], photos: Array.isArray(b.photos) ? b.photos : [], rating: +b.rating || 0 };
}

/* ───────── 인증 ───────── */
function authUI() {
  $('#loginBtn').hidden = !REMOTE || !!session;
  $('#logoutBtn').hidden = !REMOTE || !session;
  $('#addBtn').hidden = !canWrite();
  checkImport();
  if (view === 'detail') { $('#detail').dataset.sig = ''; renderDetail(); }
}
if (REMOTE) {
  sb.auth.getSession().then(({ data }) => { session = data.session; authUI(); });
  sb.auth.onAuthStateChange((_e, s) => { session = s; authUI(); });
} else {
  $('#addBtn').hidden = false;
  status('체험 모드입니다. config.js에 Supabase 정보를 넣기 전까지 기록은 이 브라우저에만 저장됩니다.');
}
$('#loginBtn').onclick = () => { $('#loginMsg').hidden = true; $('#loginOv').hidden = false; $('#l-email').focus(); };
$('#loginCancel').onclick = () => $('#loginOv').hidden = true;
$('#logoutBtn').onclick = () => sb.auth.signOut();
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  const { error } = await sb.auth.signInWithPassword({ email: $('#l-email').value.trim(), password: $('#l-pw').value });
  if (error) { $('#loginMsg').textContent = '로그인 실패: ' + error.message; $('#loginMsg').hidden = false; return; }
  $('#l-pw').value = ''; $('#loginOv').hidden = true;
};

/* ───────── 이전 아카이브 가져오기 (migrate/data.json) ───────── */
let migrate = null;
async function checkImport() {
  const btn = $('#importBtn');
  if (!REMOTE || !session) { btn.hidden = true; return; }
  if (migrate === null) {
    try { const r = await fetch('migrate/data.json', { cache: 'no-store' }); migrate = r.ok ? await r.json() : []; }
    catch { migrate = []; }
  }
  if (!loaded) { setTimeout(checkImport, 500); return; }
  const have = new Set(items.map(b => b.id));
  btn.hidden = !migrate.some(m => !have.has(m.id));
}
$('#importBtn').onclick = async () => {
  const btn = $('#importBtn'); const have = new Set(items.map(b => b.id));
  const todo = (migrate || []).filter(m => !have.has(m.id));
  if (!todo.length) { btn.hidden = true; return; }
  if (!confirm(`이전 아카이브의 기록 ${todo.length}건을 사진과 함께 가져올까요?`)) return;
  btn.disabled = true;
  try {
    for (const m of todo) {
      const photos = [];
      for (let i = 0; i < m.photos.length; i++) {
        btn.textContent = `가져오는 중… ${m.name} (${i + 1}/${m.photos.length})`;
        const r = await fetch('migrate/photos/' + m.photos[i]);
        if (!r.ok) throw new Error('사진을 찾지 못했습니다: ' + m.photos[i]);
        photos.push(await store.upload(await r.blob(), m.id));
      }
      await store.save({ ...m, photos });
    }
    status(''); alert(`${todo.length}건을 가져왔습니다.`);
  } catch (e) {
    alert('가져오기 실패: ' + (e.message || e) + '\n다시 누르면 남은 기록부터 이어서 가져옵니다.');
  }
  btn.disabled = false; btn.textContent = '기존 기록 가져오기';
  await reload(); checkImport();
};

/* ───────── 카카오맵 ───────── */
let K = null, map = null, geocoder = null, places = null, fitted = false;
const overlays = new Map();
function loadKakao() {
  return new Promise((res, rej) => {
    if (!CFG.KAKAO_JS_KEY) return rej(new Error('nokey'));
    const s = document.createElement('script');
    s.src = 'https://dapi.kakao.com/v2/maps/sdk.js?autoload=false&libraries=services&appkey=' + encodeURIComponent(CFG.KAKAO_JS_KEY);
    const t = setTimeout(() => rej(new Error('timeout')), 10000);
    s.onload = () => { if (!window.kakao?.maps) { clearTimeout(t); return rej(new Error('load')); } window.kakao.maps.load(() => { clearTimeout(t); res(window.kakao); }); };
    s.onerror = () => { clearTimeout(t); rej(new Error('load')); };
    document.head.append(s);
  });
}
function noMap(el, why) {
  el.innerHTML = `<div class="nomap"><div><b>지도를 표시할 수 없습니다</b>${why === 'nokey'
    ? 'config.js에 카카오 JavaScript 키를 넣으면 지도가 나타납니다.'
    : '카카오 개발자센터에 이 사이트 주소(도메인)가 등록되어 있는지, 키가 맞는지 확인해 주세요.'}<br>목록과 기록 보기는 그대로 쓸 수 있습니다.</div></div>`;
}
let kakaoFail = '';
const kakaoReady = loadKakao().then(k => {
  K = k.maps;
  geocoder = new K.services.Geocoder();
  places = new K.services.Places();
  map = new K.Map($('#mainKmap'), { center: new K.LatLng(36.2, 127.9), level: 13 });
  map.addControl(new K.MapTypeControl(), K.ControlPosition.TOPRIGHT);
  map.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
  K.event.addListener(map, 'click', () => select(null));
  drawPins(); if (loaded) fitAll();
}).catch(e => { kakaoFail = e.message; noMap($('#mainKmap'), kakaoFail); noMap($('#pickKmap'), kakaoFail); });

function drawPins() {
  if (!map) return;
  for (const o of overlays.values()) o.ov.setMap(null);
  overlays.clear();
  for (const b of filtered()) {
    if (!hasCoord(b)) continue;
    const el = document.createElement('div');
    el.className = 'mk ' + (b.origin === 'intl' ? 'i' : 'k');
    el.title = b.name; el.setAttribute('role', 'button'); el.tabIndex = 0;
    el.onclick = ev => { ev.stopPropagation(); select(b.id); };
    el.onkeydown = ev => { if (ev.key === 'Enter') select(b.id); };
    const ov = new K.CustomOverlay({ position: new K.LatLng(b.lat, b.lng), content: el, clickable: true, xAnchor: .5, yAnchor: .5, zIndex: 1 });
    ov.setMap(map); overlays.set(b.id, { ov, el, b });
  }
  markPins();
}
function markPins() {
  for (const [id, o] of overlays) {
    const on = id === sel;
    o.el.classList.toggle('on', on);
    o.el.innerHTML = on ? `<span>${esc(o.b.name)}</span>` : '';
    o.ov.setZIndex(on ? 10 : 1);
  }
}
function fitAll() {
  if (!map || !loaded) return;
  const pts = items.filter(hasCoord);
  fitted = true;
  if (!pts.length) return;
  if (pts.length === 1) { map.setLevel(5); map.setCenter(new K.LatLng(pts[0].lat, pts[0].lng)); return; }
  const bd = new K.LatLngBounds();
  pts.forEach(b => bd.extend(new K.LatLng(b.lat, b.lng)));
  map.setBounds(bd, 60, 60, 60, 60);
}
function select(id) {
  sel = id; markPins(); showPop();
  document.querySelectorAll('.row').forEach(r => r.classList.toggle('on', r.dataset.id === sel));
  document.querySelector(`.row[data-id="${CSS.escape(id || '')}"]`)?.scrollIntoView({ block: 'nearest' });
}

/* ───────── 목록 / 필터 ───────── */
const regionOpts = REGIONS.map(r => `<option>${r}</option>`).join('');
$('#fRegion').insertAdjacentHTML('beforeend', regionOpts);
$('#f-region').insertAdjacentHTML('beforeend', regionOpts);
let fOrigin = '';
$('#seg').onclick = e => { const b = e.target.closest('button'); if (!b) return; fOrigin = b.dataset.o; $('#seg').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); render(); };
['q', 'fRegion', 'sort'].forEach(id => $('#' + id).addEventListener('input', render));
function filtered() {
  const q = $('#q').value.trim().toLowerCase(), r = $('#fRegion').value, s = $('#sort').value;
  const l = items.filter(b => (!fOrigin || b.origin === fOrigin) && (!r || b.region === r) &&
    (!q || [b.name, b.architect, b.firm, b.address, b.purpose, b.tags.join(' '), b.info, b.feeling].join(' ').toLowerCase().includes(q)));
  const by = {
    new: (a, b) => String(b.visited || b.created_at || '').localeCompare(String(a.visited || a.created_at || '')),
    name: (a, b) => String(a.name).localeCompare(String(b.name), 'ko'),
    year: (a, b) => (parseInt(a.year) || 9999) - (parseInt(b.year) || 9999),
    rating: (a, b) => b.rating - a.rating,
    dist: (a, b) => (cityKm(a) ?? Infinity) - (cityKm(b) ?? Infinity)
  };
  return l.sort(by[s]);
}
const thumb = b => safeUrl(b.photos[0]?.url) ? `<img src="${esc(b.photos[0].url)}" alt="" loading="lazy">`
  : `<div class="ph ${b.origin === 'intl' ? 'i' : 'k'}">${esc((b.name || '?').trim()[0])}</div>`;
/* 서울시청(37.5663, 126.9779)에서의 직선거리(km). 좌표가 없으면 null */
const CITY_HALL = [37.5663, 126.9779];
function cityKm(b) {
  if (!hasCoord(b)) return null;
  const R = 6371, rad = d => d * Math.PI / 180;
  const dLat = rad(b.lat - CITY_HALL[0]), dLng = rad(b.lng - CITY_HALL[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(CITY_HALL[0])) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const kmText = k => k < 10 ? k.toFixed(1) + 'km' : Math.round(k) + 'km';
const sub = b => {
  const parts = [b.architect, b.firm, b.year, b.region];
  if ($('#sort').value === 'dist') { const k = cityKm(b); parts.push(k == null ? '거리 정보 없음' : '시청에서 ' + kmText(k)); }
  return parts.filter(Boolean).join(' · ');
};
const chipO = b => `<span class="chip"><i class="dot ${b.origin === 'intl' ? 'i' : 'k'}"></i>${b.origin === 'intl' ? '외국작가' : '한국작가'}</span>`;

function showPop() {
  const b = items.find(x => x.id === sel), p = $('#pop');
  if (!b) { p.hidden = true; return; }
  p.hidden = false;
  p.innerHTML = `<div class="th">${thumb(b)}</div><div><h3>${esc(b.name)}</h3><p>${esc(sub(b))}</p><button class="btn" type="button" data-open="${esc(b.id)}">자세히 보기</button></div>`;
}
function render() {
  const l = filtered(), kr = items.filter(b => b.origin !== 'intl').length;
  $('#stats').innerHTML = `<div><b>${items.length}</b><span>답사지</span></div><div><b>${kr}</b><span>한국작가</span></div><div><b>${items.length - kr}</b><span>외국작가</span></div>`;
  if (sel && !l.some(b => b.id === sel)) sel = null;
  drawPins(); showPop();
  const empty = !loaded ? '<p class="note">불러오는 중…</p>'
    : items.length ? '<p class="note">조건에 맞는 기록이 없습니다.</p>'
    : `<p class="note">아직 기록이 없습니다.${canWrite() ? ' 위의 ‘+ 답사 기록하기’로 첫 답사지를 남겨 보세요.' : ''}</p>`;
  $('#side').innerHTML = l.length ? l.map(b => `<button type="button" class="row${b.id === sel ? ' on' : ''}" data-id="${esc(b.id)}"><div class="th">${thumb(b)}</div><div><b>${esc(b.name)}</b><small>${esc(sub(b))}</small><small>${esc(b.address || '')}${hasCoord(b) ? '' : ' (지도 위치 없음)'}</small></div></button>`).join('') : empty;
  $('#cards').innerHTML = l.length ? l.map(b => `<button type="button" class="card" data-open="${esc(b.id)}"><div class="th">${thumb(b)}</div><div class="t"><h3>${esc(b.name)}</h3><p>${esc(sub(b))}</p>${chipO(b)}${b.purpose ? `<span class="chip">${esc(b.purpose)}</span>` : ''}${b.rating ? `<span class="chip stars">${'★'.repeat(b.rating)}</span>` : ''}</div></button>`).join('') : empty;
  if (view === 'detail') renderDetail();
}
$('#side').onclick = e => {
  const r = e.target.closest('.row'); if (!r) return;
  if (sel === r.dataset.id || !map) { location.hash = 'b-' + r.dataset.id; return; }
  const b = items.find(x => x.id === r.dataset.id);
  if (b && hasCoord(b)) { map.setLevel(Math.min(map.getLevel(), 6)); map.panTo(new K.LatLng(b.lat, b.lng)); select(b.id); }
  else location.hash = 'b-' + r.dataset.id;
};
document.addEventListener('click', e => { const o = e.target.closest('[data-open]'); if (o) location.hash = 'b-' + o.dataset.open; });

/* ───────── 화면 전환 ───────── */
let view = 'map', lastView = 'map';
function route() {
  const h = location.hash.slice(1);
  view = h.startsWith('b-') ? 'detail' : h === 'list' ? 'list' : 'map';
  if (view !== 'detail') lastView = view; else $('#detail').dataset.sig = '';
  $('#v-browse').hidden = view === 'detail';
  $('#v-detail').hidden = view !== 'detail';
  $('#v-map').hidden = view !== 'map';
  $('#v-list').hidden = view !== 'list';
  $('#n-map').removeAttribute('aria-current'); $('#n-list').removeAttribute('aria-current');
  if (view !== 'detail') $('#n-' + view).setAttribute('aria-current', 'page');
  render();
  if (view === 'map' && map) { const c = map.getCenter(); map.relayout(); map.setCenter(c); }
  if (view === 'detail') scrollTo(0, 0);
}
addEventListener('hashchange', route);

/* ───────── 상세 ───────── */
function renderDetail() {
  const id = location.hash.slice(3), b = items.find(x => x.id === id), d = $('#detail');
  if (!b) { d.innerHTML = `<a class="btn back" href="#${lastView}" style="display:inline-flex;align-items:center;text-decoration:none">← 돌아가기</a><p>${loaded ? '이 기록을 찾을 수 없습니다.' : '불러오는 중…'}</p>`; return; }
  const sig = JSON.stringify(b) + canWrite() + !!K;
  if (d.dataset.sig === sig) return; d.dataset.sig = sig;
  const ph = b.photos.filter(p => safeUrl(p.url));
  const kq = encodeURIComponent(b.name);
  const links = hasCoord(b)
    ? `<a class="btn" href="https://map.kakao.com/link/map/${kq},${b.lat},${b.lng}" target="_blank" rel="noopener">카카오맵에서 보기</a><a class="btn" href="https://map.kakao.com/link/to/${kq},${b.lat},${b.lng}" target="_blank" rel="noopener">길찾기</a>`
    : b.address ? `<a class="btn" href="https://map.kakao.com/?q=${encodeURIComponent(b.address)}" target="_blank" rel="noopener">카카오맵에서 찾기</a>` : '';
  const facts = [['건축가', esc(b.architect)], ['건축사무소', esc(b.firm)], ['구분', `<i class="dot ${b.origin === 'intl' ? 'i' : 'k'}"></i>${b.origin === 'intl' ? '외국작가' : '한국작가'}`],
    ['준공', esc(b.year)], ['용도', esc(b.purpose)], ['지역', esc(b.region)], ['주소', esc(b.address)],
    ['답사일', esc(b.visited)], ['평점', b.rating ? `<span class="stars">${'★'.repeat(b.rating)}${'☆'.repeat(5 - b.rating)}</span>` : ''],
    ['태그', esc(b.tags.join(', '))]].filter(f => f[1]);
  d.innerHTML = `<button class="btn back" type="button" id="back">← 돌아가기</button>
  <div class="dh"><div><h2>${esc(b.name)}</h2><p>${esc([b.architect, b.firm, b.year].filter(Boolean).join(', '))}</p></div>
  <div class="acts">${canWrite() ? '<button class="btn" type="button" id="edit">수정</button><button class="btn d" type="button" id="del">삭제</button>' : ''}</div></div>
  <div class="dgrid"><div>
   <div class="gal"><div class="strip" id="strip">${ph.length ? ph.map((p, i) => `<figure><img src="${esc(p.url)}" alt="${esc(b.name)} 사진 ${i + 1}"></figure>`).join('') : `<figure>${thumb(b)}</figure>`}</div>
   ${ph.length > 1 ? `<div class="gnav"><button class="btn" type="button" id="gp" aria-label="이전 사진">←</button><button class="btn" type="button" id="gn" aria-label="다음 사진">→</button><span id="gc">1 / ${ph.length}</span></div>` : ''}</div>
   <div class="prose">${b.info ? `<h3>건축 정보</h3><p>${esc(b.info)}</p>` : ''}${b.feeling ? `<h3>감흥</h3><p class="feel">${esc(b.feeling)}</p>` : ''}</div>
  </div><aside><dl class="facts">${facts.map(f => `<dt>${f[0]}</dt><dd>${f[1]}</dd>`).join('')}</dl>
   ${hasCoord(b) && K ? '<div class="static" id="static"></div>' : ''}<div class="links">${links}</div></aside></div>`;
  $('#back').onclick = () => { location.hash = lastView; };
  if (hasCoord(b) && K) {
    const pos = new K.LatLng(b.lat, b.lng);
    new K.StaticMap($('#static'), { center: pos, level: 4, marker: { position: pos } });
  }
  const st = $('#strip');
  const go = dx => { const w = st.clientWidth; st.scrollTo({ left: Math.round(st.scrollLeft / w + dx) * w }); };
  if ($('#gp')) {
    $('#gp').onclick = () => go(-1); $('#gn').onclick = () => go(1);
    st.onscroll = () => { $('#gc').textContent = `${Math.round(st.scrollLeft / st.clientWidth) + 1} / ${ph.length}`; };
    st.tabIndex = 0; st.onkeydown = e => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
  }
  if (canWrite()) { $('#edit').onclick = () => openForm(b); $('#del').onclick = () => askDelete(b); }
}

/* ───────── 입력 폼 ───────── */
let editing = null, formId = null, fo = 'kr', rate = 0, photos = [], newUploads = [], pick = null, uploading = 0;
let pickMap = null, pickMarker = null, results = [];
function ensurePickMap() {
  if (!K || pickMap) return;
  pickMap = new K.Map($('#pickKmap'), { center: new K.LatLng(36.2, 127.9), level: 13 });
  pickMap.addControl(new K.ZoomControl(), K.ControlPosition.RIGHT);
  pickMap.addControl(new K.MapTypeControl(), K.ControlPosition.TOPRIGHT);
  pickMarker = new K.Marker({ position: pickMap.getCenter() });
  K.event.addListener(pickMap, 'click', ev => {
    const ll = ev.latLng; setPick(ll.getLat(), ll.getLng(), false);
    geocoder.coord2Address(ll.getLng(), ll.getLat(), (r, st) => {
      if (st !== K.services.Status.OK || !r[0]) return;
      const a = r[0].road_address?.address_name || r[0].address?.address_name || '';
      if (a && !$('#f-addr').value.trim()) $('#f-addr').value = a;
      const reg = normRegion(r[0].address?.address_name || a); if (reg) $('#f-region').value = reg;
    });
  });
}
function setPick(lat, lng, move) {
  pick = { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6) };
  $('#f-coord').value = `${pick.lat}, ${pick.lng}`;
  if (pickMap) {
    const p = new K.LatLng(pick.lat, pick.lng);
    pickMarker.setPosition(p); pickMarker.setMap(pickMap);
    if (move) { pickMap.setLevel(3); pickMap.setCenter(p); }
  }
}
$('#f-coord').addEventListener('change', e => {
  const m = e.target.value.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
  if (m) { let a = +m[1], b = +m[2]; if (a > 90) [a, b] = [b, a]; setPick(a, b, true); }
  else if (!e.target.value.trim()) { pick = null; pickMarker?.setMap(null); }
});
function showResults(list, msg) {
  results = list;
  $('#results').innerHTML = msg ? `<p class="note">${esc(msg)}</p>`
    : list.map((r, i) => `<button type="button" data-i="${i}"><b>${esc(r.title)}</b><small>${esc(r.addr)}${r.cat ? ' · ' + esc(r.cat) : ''}</small></button>`).join('');
}
$('#results').onclick = e => {
  const bt = e.target.closest('[data-i]'); if (!bt) return;
  const r = results[+bt.dataset.i];
  $('#f-addr').value = r.addr; const reg = normRegion(r.jibun || r.addr); if (reg) $('#f-region').value = reg;
  setPick(r.lat, r.lng, true); showResults([]);
};
const needKakao = () => { if (K) return false; showResults([], kakaoFail === 'nokey' ? '카카오 키가 설정되지 않아 검색할 수 없습니다. 좌표를 직접 입력해 주세요.' : '카카오 지도를 불러오지 못해 검색할 수 없습니다.'); return true; };
$('#findName').onclick = () => {
  const q = $('#f-name').value.trim(); if (!q) { $('#f-name').focus(); return; }
  if (needKakao()) return;
  places.keywordSearch(q, (data, st) => {
    if (st !== K.services.Status.OK) return showResults([], '검색 결과가 없습니다. 주소로 찾거나 지도를 눌러 주세요.');
    showResults(data.slice(0, 8).map(d => ({ title: d.place_name, addr: d.road_address_name || d.address_name, jibun: d.address_name, cat: d.category_name?.split(' > ').pop(), lat: +d.y, lng: +d.x })));
  });
};
$('#findAddr').onclick = () => {
  const q = $('#f-addr').value.trim(); if (!q) { $('#f-addr').focus(); return; }
  if (needKakao()) return;
  geocoder.addressSearch(q, (data, st) => {
    if (st !== K.services.Status.OK) return showResults([], '주소를 찾지 못했습니다. 도로명이나 지번을 확인해 주세요.');
    showResults(data.slice(0, 8).map(d => ({ title: d.road_address?.building_name || d.address_name, addr: d.road_address?.address_name || d.address_name, jibun: d.address?.address_name || d.address_name, lat: +d.y, lng: +d.x })));
  });
};
$('#f-origin').onclick = e => { const b = e.target.closest('button'); if (!b) return; fo = b.dataset.o; $('#f-origin').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); };
$('#f-rate').innerHTML = [1, 2, 3, 4, 5].map(n => `<button type="button" data-r="${n}" aria-label="${n}점">★</button>`).join('');
$('#f-rate').onclick = e => { const b = e.target.closest('button'); if (!b) return; rate = +b.dataset.r === rate ? 0 : +b.dataset.r; paintRate(); };
const paintRate = () => $('#f-rate').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.r <= rate));
function paintThumbs() {
  const n = photos.length;
  $('#f-ths').innerHTML = photos.map((p, i) => `<div><figure>${p.url ? `<img src="${esc(safeUrl(p.url))}" alt="">` : '<span class="up">올리는 중…</span>'}${i === 0 ? '<span class="rep">대표</span>' : ''}<button type="button" class="rm" data-rm="${i}" aria-label="${i + 1}번 사진 빼기">×</button></figure>
   <div class="mv"><button type="button" data-mv="${i},-1" aria-label="${i + 1}번 사진 앞으로"${i ? '' : ' disabled'}>←</button>${i ? `<button type="button" data-mv="${i},top" aria-label="${i + 1}번 사진을 대표로">대표로</button>` : ''}<button type="button" data-mv="${i},1" aria-label="${i + 1}번 사진 뒤로"${i < n - 1 ? '' : ' disabled'}>→</button></div></div>`).join('');
}
$('#f-ths').onclick = e => {
  const rm = e.target.closest('[data-rm]'), mv = e.target.closest('[data-mv]');
  if (rm) { photos.splice(+rm.dataset.rm, 1); paintThumbs(); }
  if (mv) {
    const [i, d] = mv.dataset.mv.split(','), from = +i, to = d === 'top' ? 0 : from + +d;
    if (to < 0 || to >= photos.length) return;
    photos.splice(to, 0, photos.splice(from, 1)[0]); paintThumbs();
  }
};
const note = t => { $('#photoNote').textContent = t; $('#photoNote').hidden = !t; };
async function shrink(file, max) {
  try {
    const bmp = await createImageBitmap(file); const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', REMOTE ? .86 : .8));
  } catch { return file; }
}
$('#f-photos').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; note('');
  for (const f of files) {
    const slot = {}; photos.push(slot); paintThumbs(); uploading++;
    try { Object.assign(slot, await store.upload(await shrink(f, REMOTE ? 2000 : 1200), formId)); newUploads.push(slot.path); }
    catch (err) { photos.splice(photos.indexOf(slot), 1); note('사진 업로드 실패: ' + (err.message || err)); }
    uploading--; paintThumbs();
  }
};
function openForm(b) {
  editing = b || null; formId = b?.id || uuid(); newUploads = [];
  $('#formTitle').textContent = b ? '기록 수정' : '답사 기록하기';
  $('#f-name').value = b?.name || ''; $('#f-arch').value = b?.architect || ''; $('#f-firm').value = b?.firm || ''; $('#f-year').value = b?.year || '';
  $('#f-use').value = b?.purpose || ''; $('#f-addr').value = b?.address || ''; $('#f-region').value = b?.region || '';
  $('#f-info').value = b?.info || ''; $('#f-feel').value = b?.feeling || ''; $('#f-tags').value = (b?.tags || []).join(', ');
  $('#f-visit').value = b ? (b.visited || '') : today();
  fo = b?.origin || 'kr'; $('#f-origin').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.o === fo));
  rate = b?.rating || 0; paintRate();
  photos = (b?.photos || []).map(p => ({ ...p })); paintThumbs(); note(''); fmsg(''); showResults([]);
  pick = null; $('#f-coord').value = '';
  $('#formOv').hidden = false; document.body.style.overflow = 'hidden';
  ensurePickMap();
  if (pickMap) {
    pickMap.relayout(); pickMarker.setMap(null);
    if (b && hasCoord(b)) setPick(b.lat, b.lng, true);
    else { pickMap.setLevel(13); pickMap.setCenter(new K.LatLng(36.2, 127.9)); }
  } else if (b && hasCoord(b)) setPick(b.lat, b.lng, false);
  $('#f-name').focus();
}
function closeForm(saved) {
  if (!saved) store.removeFiles(newUploads).catch(() => {});
  $('#formOv').hidden = true; document.body.style.overflow = '';
}
$('#addBtn').onclick = () => openForm();
$('#cancel').onclick = () => closeForm(false);
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#confOv').hidden) $('#confOv').hidden = true;
  else if (!$('#loginOv').hidden) $('#loginOv').hidden = true;
  else if (!$('#formOv').hidden) closeForm(false);
});
const fmsg = t => { $('#formMsg').textContent = t; $('#formMsg').hidden = !t; };
$('#form').onsubmit = async e => {
  e.preventDefault();
  const name = $('#f-name').value.trim();
  if (!name) { fmsg('건축명을 입력해 주세요.'); $('#f-name').focus(); return; }
  if (uploading) { fmsg('사진을 올리는 중입니다. 잠시 후 다시 저장해 주세요.'); return; }
  const now = new Date().toISOString();
  const rec = {
    id: formId, name, architect: $('#f-arch').value.trim(), origin: fo,
    // 비어 있으면 보내지 않음: DB에 firm 칸을 추가하기 전에도 저장이 되도록
    ...($('#f-firm').value.trim() || editing?.firm ? { firm: $('#f-firm').value.trim() } : {}), year: $('#f-year').value.trim(),
    purpose: $('#f-use').value.trim(), address: $('#f-addr').value.trim(), region: $('#f-region').value,
    lat: pick ? pick.lat : null, lng: pick ? pick.lng : null, visited: $('#f-visit').value || null, rating: rate,
    info: $('#f-info').value, feeling: $('#f-feel').value,
    tags: $('#f-tags').value.split(',').map(s => s.trim()).filter(Boolean),
    photos: photos.filter(p => p.url).map(p => ({ path: p.path || '', url: p.url })),
    created_at: editing?.created_at || now, updated_at: now
  };
  $('#save').disabled = true;
  try {
    await store.save(rec);
    const kept = new Set(rec.photos.map(p => p.path));
    store.removeFiles((editing?.photos || []).map(p => p.path).filter(p => !kept.has(p))).catch(() => {});
    newUploads = []; closeForm(true);
    await reload(); location.hash = 'b-' + rec.id;
  } catch (err) {
    fmsg(/quota/i.test(err.name + err.message) ? '브라우저 저장 공간이 가득 찼습니다(체험 모드). 사진 수를 줄여 주세요.' : '저장하지 못했습니다: ' + (err.message || err));
  }
  $('#save').disabled = false;
};

/* ───────── 삭제 / 되돌리기 ───────── */
let pend = null, toastT = 0, trash = null;
function askDelete(b) { pend = b; $('#confText').textContent = `“${b.name}” 기록이 지도와 목록에서 사라집니다.`; $('#confOv').hidden = false; $('#confYes').focus(); }
$('#confNo').onclick = () => $('#confOv').hidden = true;
function flushTrash() { if (trash) store.removeFiles(trash.photos.map(p => p.path)).catch(() => {}); trash = null; }
$('#confYes').onclick = async () => {
  const b = pend; $('#confOv').hidden = true;
  try {
    await store.del(b.id); flushTrash(); trash = b;
    location.hash = lastView; await reload();
    $('#toastText').textContent = `“${b.name}” 삭제됨`; $('#toast').hidden = false; clearTimeout(toastT);
    toastT = setTimeout(() => { $('#toast').hidden = true; flushTrash(); }, 8000);
  } catch (err) { status('삭제하지 못했습니다: ' + (err.message || err)); }
};
$('#undo').onclick = async () => {
  clearTimeout(toastT); $('#toast').hidden = true;
  const b = trash; trash = null; if (!b) return;
  const { id, ...rest } = b;
  await store.save({ id, ...rest }); await reload(); location.hash = 'b-' + id;
};

route();
reload();
})();
