// 体調の記録：食事・頭痛・便・睡眠を見る／記録する。データはスプシ「体調の記録」（GAS経由）。
// 鍵（GASのURLと合言葉）は端末の中だけに置く。初回は渡されたリンク（#key=…）を開くと保存される。
'use strict';
const APP_VER = '1.1.0';
const LS_KEY = 'taichou-app';
const HEAD = ['なし', '軽い', '中くらい', '強い'];
const BEN = ['普通', 'ゆるい', '硬い', '水っぽい'];
const MEALS = [['朝', '朝'], ['昼', '昼'], ['夜', '夜'], ['間食', '間食・飲み物']];
const WD = ['日', '月', '火', '水', '木', '金', '土'];

const S = { key: loadKey(), data: null, open: {}, sending: false };
const $ = (sel, el = document) => el.querySelector(sel);
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function pad(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function today() { return ymd(new Date()); }
function addDays(key, n) { const [y, m, d] = key.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); }
function dayLabel(key) { const [y, m, d] = key.split('-').map(Number); return `${m}/${d}（${WD[new Date(y, m - 1, d).getDay()]}）`; }
function hours(hm) { const [h, m] = String(hm || '').split(':').map(Number); return isFinite(h) ? h + (m || 0) / 60 : null; }

function loadKey() { try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; } }
function takeKeyFromHash() {
  const m = location.hash.match(/key=([^&]+)/);
  if (!m) return;
  try {
    const k = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
    if (k.url && k.token) { S.key = k; localStorage.setItem(LS_KEY, JSON.stringify(k)); toast('鍵を保存しました'); }
  } catch (e) { toast('鍵のリンクが読めませんでした'); }
  history.replaceState(null, '', location.pathname + '#today');
}

function toast(msg, ms = 2800) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, ms);
}

async function api(params) {
  const u = S.key.url + '?' + new URLSearchParams({ ...params, token: S.key.token });
  const r = await fetch(u);
  return r.json();
}
async function post(body) {
  const r = await fetch(S.key.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, token: S.key.token }) });
  return r.json();
}

async function load(quiet) {
  if (!S.key) return render();
  try {
    const d = await api({ action: 'days', n: 60 });
    if (!d.ok) throw new Error(d.error);
    S.data = d;
    try { localStorage.setItem(LS_KEY + '-snap', JSON.stringify(d)); } catch (e) { /* 入らなくても動く */ }
  } catch (e) {
    if (!quiet) toast('読み込めませんでした（電波・鍵を確認）');
  }
  render();
}

function row(date) { return (S.data?.days || []).find(r => r['日付'] === date) || {}; }
function foodsOf(date, meal) { return ((S.data?.foods || {})[date] || []).filter(f => !meal || f.meal === meal); }
// 「この日の朝」の睡眠＝前日の行の「その夜」
function sleepBefore(date) {
  const r = row(addDays(date, -1));
  return r['睡眠時間'] ? { start: r['その夜 寝た'], end: r['起きた'], total: r['睡眠時間'], deep: r['深い(分)'], rem: r['レム(分)'] } : null;
}
function headBad(v) { return v && v !== 'なし'; }
// 便・頭痛は押すたびに1件（「便・頭痛」タブ）。「毎日」の便・頭痛の欄はそこから式で数える
function eventsOf(date) { return (S.data?.events || []).filter(e => e.date === date); }
function newId() { return (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2)).slice(0, 12); }

// ===== 画面 =====
function render() {
  const tab = (location.hash.replace('#', '') || 'today').split('&')[0];
  document.querySelectorAll('.tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
  const page = $('#page');
  if (!S.key && tab !== 'settings') { page.innerHTML = noKey(); return; }
  if (tab === 'history') page.innerHTML = history_();
  else if (tab === 'settings') page.innerHTML = settings();
  else page.innerHTML = todayPage();
}

function noKey() {
  return `<h1 class="title">体調の記録</h1>
  <div class="callout warn"><div class="mark"></div><div>鍵がまだ入っていません。Claude から渡された「鍵のリンク」を、このスマホで開いてください。</div></div>`;
}

function mealsBlock(date) {
  const r = row(date);
  const out = MEALS.map(([meal, col]) => {
    const dish = r[col];
    if (!dish) return '';
    const items = foodsOf(date, meal);
    const list = items.length ? `<div class="items">${items.map(f => `<span class="${f.basis === '推定' ? 'guess' : ''}">${esc(f.name)}</span>`).join('・')}</div>` : '';
    return `<div class="meal"><div class="k">${meal}</div><div>${esc(dish)}${list}</div></div>`;
  }).join('');
  return out || '<p class="muted small">まだありません</p>';
}

function todayPage() {
  if (!S.data) return '<h1 class="title">今日</h1><p class="muted">読み込み中…</p>';
  const t = today(), y = addDays(t, -1);
  const sl = sleepBefore(t);
  const head = row(t)['頭痛'], ben = row(t)['便'];
  const evs = eventsOf(t);
  const lastOf = k => { const l = evs.filter(e => e.kind === k); return l.length ? l[l.length - 1].value : null; };
  const evList = evs.length ? `<div class="small muted" style="margin-top:8px">今日の記録（押し間違いは「取消」）</div>
  <div class="list">${evs.slice().reverse().map(e => `<div class="row"><div class="main"><div class="name">${esc(e.time || '時刻なし')} ${esc(e.kind)} ${esc(e.value)}</div></div><button class="chip" data-undo="${esc(e.id)}">取消</button></div>`).join('')}</div>` : '';
  const waiting = S.data.waiting ? `<div class="callout info"><div class="mark"></div><div>振り分け待ち ${S.data.waiting}件（家のPCの Claude が15分おきに料理と材料に分けます）</div></div>` : '';
  return `<h1 class="title">今日</h1><p class="subtitle">${dayLabel(t)}</p>
  <div class="cards">
    <div class="card wide"><div class="k">昨夜の睡眠</div>
      ${sl ? `<div class="v num">${esc(sl.total)}</div><div class="s">${esc(sl.start)}〜${esc(sl.end)}・深い${esc(sl.deep)}分・レム${esc(sl.rem)}分</div>` : '<div class="v muted">—</div><div class="s">まだ届いていません</div>'}</div>
    <div class="card"><div class="k">頭痛</div><div class="v">${esc(head || '—')}</div></div>
    <div class="card"><div class="k">今日の便</div><div class="v">${esc(ben || '—')}</div></div>
  </div>
  <h2>記録する</h2>
  <div class="small muted">頭痛（朝に1回。途中で痛くなったらその時に）</div>
  <div class="chips">${HEAD.map(v => `<button class="chip ${v === lastOf('頭痛') ? 'on' : ''}" data-sym="頭痛" data-val="${v}">${v}</button>`).join('')}</div>
  <div class="small muted" style="margin-top:8px">便（出たたびに1回押す）</div>
  <div class="chips">${BEN.map(v => `<button class="chip ${v === lastOf('便') ? 'on' : ''}" data-sym="便" data-val="${v}">${v}</button>`).join('')}</div>
  ${evList}
  <div class="small muted" style="margin-top:12px">食べた物（雑でOK）</div>
  <textarea id="food" class="food" placeholder="例：昼ラーメンと餃子、午後コーヒー"></textarea>
  <div class="btns"><button id="send-food" class="btn primary">送る</button></div>
  ${waiting}
  <h2>今日の食事</h2>${mealsBlock(t)}
  <h2>昨日の食事</h2>${mealsBlock(y)}`;
}

function chart(days) {
  // 横＝日付、棒＝その日の朝までの睡眠、赤い点＝頭痛あり
  const W = 340, H = 120, pl = 22, pb = 16, n = days.length, bw = (W - pl) / n;
  const yv = h => H - pb - (Math.min(h, 10) / 10) * (H - pb - 6);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="睡眠時間と頭痛">`;
  [4, 6, 8].forEach(h => { s += `<line x1="${pl}" x2="${W}" y1="${yv(h)}" y2="${yv(h)}" stroke="var(--line)"/><text x="0" y="${yv(h) + 3}">${h}h</text>`; });
  days.forEach((d, i) => {
    const sl = sleepBefore(d), h = sl ? hours(sl.total) : null, x = pl + i * bw;
    if (h) s += `<rect x="${x + bw * 0.15}" y="${yv(h)}" width="${bw * 0.7}" height="${H - pb - yv(h)}" rx="1.5" fill="var(--bar)"/>`;
    if (headBad(row(d)['頭痛'])) s += `<circle cx="${x + bw / 2}" cy="8" r="3.2" fill="var(--red)"/>`;
    if (i % 7 === 0) s += `<text x="${x}" y="${H - 3}">${d.slice(5).replace('-', '/')}</text>`;
  });
  return s + '</svg>';
}

function history_() {
  if (!S.data) return '<h1 class="title">履歴</h1><p class="muted">読み込み中…</p>';
  const t = today();
  const days = []; for (let i = 29; i >= 0; i--) days.push(addDays(t, -i));
  const list = (S.data.days || []).slice().reverse().map(r => {
    const d = r['日付'], sl = sleepBefore(d), open = S.open[d];
    const meals = MEALS.map(([m, c]) => r[c] ? `${m}：${esc(r[c])}` : '').filter(Boolean).join(' ／ ');
    return `<div class="row" data-day="${d}"><div class="main">
      <div class="name">${dayLabel(d)}${headBad(r['頭痛']) ? `<span class="tag red">頭痛 ${esc(r['頭痛'])}</span>` : ''}${r['便'] ? `<span class="tag">便 ${esc(r['便'])}</span>` : ''}</div>
      <div class="desc">${sl ? `睡眠 ${esc(sl.total)}（深い${esc(sl.deep)}分）` : '睡眠 —'}${meals ? '・' + meals : ''}</div>
      ${open ? `<div style="margin-top:6px">${mealsBlock(d)}${r['メモ'] ? `<p class="small muted">メモ：${esc(r['メモ'])}</p>` : ''}</div>` : ''}
    </div><div class="chev">${open ? '−' : '＋'}</div></div>`;
  }).join('');
  return `<h1 class="title">履歴</h1>
  <h2>睡眠と頭痛（30日）</h2>
  <p class="small muted">棒＝その日の朝までの睡眠、赤い点＝頭痛があった日</p>
  ${chart(days)}
  <h2>日ごと</h2><div class="list">${list}</div>`;
}

function settings() {
  return `<h1 class="title">設定</h1>
  <div class="props">
    <div class="prop"><div class="k">鍵</div><div class="v">${S.key ? '入っています' : 'まだありません'}</div></div>
    <div class="prop"><div class="k">アプリの版</div><div class="v num">${APP_VER}</div></div>
    <div class="prop"><div class="k">GASの版</div><div class="v num">${esc(S.data?.version ?? '—')}</div></div>
  </div>
  <div id="install-box" ${isStandalone ? 'hidden' : ''}>
    <h2>ホーム画面に入れる</h2>
    <div class="btns"><button id="install-app" class="btn primary" ${installPrompt ? '' : 'disabled'}>インストール</button></div>
    <p id="install-status" class="small muted">${installPrompt ? '押すとホーム画面にアプリとして入ります' : installPromptSeen ? '' : '準備中…（数秒たっても押せなければ、ブラウザが受け付けていません）'}</p>
  </div>
  ${S.key?.sheet ? `<h2>スプシ</h2><p><a href="${esc(S.key.sheet)}" target="_blank" rel="noopener">体調の記録（スプレッドシート）を開く</a></p>` : ''}`;
}

// ===== インストール（同じオリジンにほかの自作アプリがあるので、自前のボタンから入れる）=====
let installPrompt = null, installPromptSeen = false;
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; installPromptSeen = true; if (location.hash.includes('settings')) render(); });
addEventListener('appinstalled', () => { installPrompt = null; toast('インストールしました'); });
setTimeout(() => { if (!installPromptSeen && $('#install-status')) $('#install-status').textContent = 'ブラウザがインストールを受け付けていません（Chromeで開いてください）'; }, 5000);

// ===== 操作 =====
document.addEventListener('click', async e => {
  const chip = e.target.closest('[data-sym]');
  if (chip) {
    const kind = chip.dataset.sym, value = chip.dataset.val, now = new Date(), id = newId();
    const ev = { id, kind, value, date: today(), time: `${now.getHours()}:${pad(now.getMinutes())}` };
    if (S.data) { S.data.events = [...(S.data.events || []), ev]; render(); }
    try { const res = await post({ action: 'event', id, kind, value, at: now.toISOString() }); if (!res.ok) throw 0; toast(`${kind}：${value}（${ev.time}）を記録しました`); load(true); }
    catch (err) { toast('送れませんでした'); load(true); }
    return;
  }
  const undo = e.target.closest('[data-undo]');
  if (undo) {
    const id = undo.dataset.undo;
    if (S.data) { S.data.events = (S.data.events || []).filter(x => x.id !== id); render(); }
    try { const res = await post({ action: 'undo', id }); if (!res.ok) throw 0; toast('取り消しました'); load(true); }
    catch (err) { toast('取り消せませんでした'); load(true); }
    return;
  }
  if (e.target.id === 'send-food') {
    const text = $('#food').value.trim();
    if (!text || S.sending) return;
    S.sending = true; e.target.disabled = true;
    try {
      const res = await post({ action: 'entry', text, at: new Date().toISOString() });
      if (!res.ok) throw 0;
      $('#food').value = ''; toast('受け付けました（振り分けは15分以内）'); load(true);
    } catch (err) { toast('送れませんでした。文は残してあります'); }
    S.sending = false; e.target.disabled = false;
    return;
  }
  if (e.target.id === 'install-app' && installPrompt) { installPrompt.prompt(); return; }
  const day = e.target.closest('[data-day]');
  if (day) { S.open[day.dataset.day] = !S.open[day.dataset.day]; render(); }
});

addEventListener('hashchange', render);
addEventListener('visibilitychange', () => { if (!document.hidden) load(true); });
takeKeyFromHash();
try { const snap = localStorage.getItem(LS_KEY + '-snap'); if (snap) S.data = JSON.parse(snap); } catch (e) { /* 控えがなくても動く */ }
render();
load();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
