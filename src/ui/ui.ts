import { app } from '../app';
import { AXES, JOBS, TRAITS, World, maxHp, maxMp, maxStamina } from '../sim/world';
import type { LogEntry, Npc } from '../sim/types';
import './style.css';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STATE_LABEL: Record<string, string> = { held: '被神秘的力量抓著', flying: '在空中飛', down: '昏倒中' };

export function fmtTime(t: number) {
  const day = Math.floor(t / 1440) + 1;
  const m = Math.floor(t % 1440);
  return { day, clock: `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` };
}

export function initUI() {
  const root = $('#ui');
  root.innerHTML = `
    <div id="topbar">
      <div class="clock"><span id="day"></span><span id="time"></span><span id="sky"></span></div>
      <div class="speed">
        <button data-speed="0" title="暫停（空白鍵）">⏸</button>
        <button data-speed="1" title="1 倍速">▶</button>
        <button data-speed="2" title="2 倍速">▶▶</button>
        <button data-speed="4" title="4 倍速">▶▶▶</button>
      </div>
      <div class="tools">
        <span class="scrolls" title="鑑定卷軸：每天補 1 張，最多 10 張">📜 <b id="scrolls"></b></span>
        <button id="btn-names" title="顯示名字">名字</button>
        <button id="btn-log" title="事件日誌">日誌</button>
        <button id="btn-menu" title="選單">☰</button>
      </div>
    </div>
    <div id="menu" hidden>
      <button data-act="save">💾 存檔</button>
      <button data-act="export">📤 匯出存檔</button>
      <button data-act="import">📥 匯入存檔</button>
      <button data-act="new">🌱 開新世界</button>
      <button data-act="help">❓ 操作說明</button>
    </div>
    <aside id="panel" hidden></aside>
    <section id="log" class="collapsed">
      <header><span>事件日誌</span><button id="log-filter" title="只看選取的小人">全部</button></header>
      <ol id="log-list"></ol>
    </section>
    <div id="help" hidden>
      <h3>操作說明</h3>
      <ul>
        <li><b>觀察</b>：點小人看他的狀態、個性和人際關係。</li>
        <li><b>抓起來丟</b>：電腦按住小人拖曳；手機長按小人再拖。甩一下放開就會丟出去。</li>
        <li><b>移動鏡頭</b>：拖曳空地、方向鍵或 WASD。</li>
        <li><b>縮放</b>：滑鼠滾輪，手機雙指縮放。</li>
        <li><b>改名</b>：在資訊面板點名字旁的 ✏️。</li>
        <li><b>鑑定</b>：隱藏數值要用鑑定卷軸才看得到。</li>
        <li><b>時間</b>：空白鍵暫停，1、2、3 切換速度。</li>
      </ul>
      <button id="help-close">知道了</button>
    </div>
    <div id="confirm" hidden><p id="confirm-msg"></p><div><button id="confirm-no">取消</button><button id="confirm-yes" class="on">確定</button></div></div>
    <div id="toast" hidden></div>
    <input type="file" id="import-file" accept="application/json,.json" hidden />
  `;

  // 速度
  root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
    b.addEventListener('click', () => setSpeed(Number(b.dataset.speed))));
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); setSpeed(app.paused ? app.speed : 0); }
    if (e.key === '1') setSpeed(1);
    if (e.key === '2') setSpeed(2);
    if (e.key === '3') setSpeed(4);
    if (e.key === 'Escape') app.select(null);
  });

  $('#btn-names').addEventListener('click', () => { app.showNames = !app.showNames; refreshTop(); });
  $('#btn-log').addEventListener('click', () => $('#log').classList.toggle('collapsed'));
  $('#btn-menu').addEventListener('click', () => { const m = $('#menu'); m.hidden = !m.hidden; });
  $('#log-filter').addEventListener('click', () => { logOnlySelected = !logOnlySelected; renderLog(); });
  $('#help-close').addEventListener('click', () => { $('#help').hidden = true; try { localStorage.setItem('sv-help-seen', '1'); } catch { /* 無痕模式 */ } });
  $('#menu').addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')?.dataset.act;
    if (!act) return;
    $('#menu').hidden = true;
    if (act === 'save') toast(app.save() ? '已存檔' : '存檔失敗（瀏覽器可能不允許儲存）');
    if (act === 'export') exportSave();
    if (act === 'import') $<HTMLInputElement>('#import-file').click();
    if (act === 'new') ask('開新世界會覆蓋目前的存檔，確定嗎？', () => { app.newWorld(); app.save(); toast('新世界誕生了'); });
    if (act === 'help') $('#help').hidden = false;
  });
  $<HTMLInputElement>('#import-file').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      app.setWorld(World.deserialize(await f.text()));
      app.save();
      toast('已匯入存檔');
    } catch (err) {
      toast('匯入失敗：' + (err as Error).message);
    }
    (e.target as HTMLInputElement).value = '';
  });

  try { if (!localStorage.getItem('sv-help-seen')) $('#help').hidden = false; } catch { /* 無痕模式 */ }

  // 面板事件（事件委派）
  const panel = $('#panel');
  panel.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const n = app.world.npc(app.selected ?? undefined);
    if (!n) return;
    if (t.closest('#p-close')) app.select(null);
    else if (t.closest('#p-follow')) { app.follow = !app.follow; renderPanel(true); }
    else if (t.closest('#p-rename')) startRename(n);
    else if (t.closest('#p-appraise')) {
      if (app.world.appraise(n.id)) toast(`看穿了 ${n.name} 的潛能！`);
      else toast('鑑定卷軸不夠了，明天會再補一張');
      renderPanel(true);
    } else {
      const rel = t.closest<HTMLElement>('[data-npc]');
      if (rel) app.select(Number(rel.dataset.npc));
    }
  });
  $('#log-list').addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-npc]');
    if (li) { app.select(Number(li.dataset.npc)); app.follow = true; }
  });

  app.on('select', () => { renderPanel(true); if (logOnlySelected) renderLog(); });
  app.on('world', () => { hookWorld(); renderLog(); renderPanel(true); });
  hookWorld();
  renderLog();
  setSpeed(1);

  setInterval(() => { refreshTop(); renderPanel(false); }, 250);
  // 自動存檔
  setInterval(() => app.save(), 30000);
  const saveNow = () => app.save();
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
  window.addEventListener('pagehide', saveNow);
}

function setSpeed(s: number) {
  if (s === 0) app.paused = true;
  else { app.paused = false; app.speed = s; }
  refreshTop();
}

function refreshTop() {
  const w = app.world;
  const { day, clock } = fmtTime(w.t);
  $('#day').textContent = `第 ${day} 天`;
  $('#time').textContent = clock;
  const h = w.hour;
  $('#sky').textContent = h >= 6 && h < 17 ? '☀️' : h >= 17 && h < 19 ? '🌇' : '🌙';
  $('#scrolls').textContent = String(w.scrolls);
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
    const s = Number(b.dataset.speed);
    b.classList.toggle('on', s === 0 ? app.paused : !app.paused && app.speed === s);
  });
  $('#btn-names').classList.toggle('on', app.showNames);
}

// ---------- 日誌 ----------
let logOnlySelected = false;
function hookWorld() {
  app.world.onLog = (e) => {
    if (logOnlySelected && app.selected !== null && !e.actors.includes(app.selected)) return;
    const list = $('#log-list');
    list.prepend(logItem(e));
    while (list.children.length > 120) list.lastChild?.remove();
  };
}

function logItem(e: LogEntry): HTMLLIElement {
  const li = document.createElement('li');
  const { day, clock } = fmtTime(e.t);
  li.className = 'log-' + e.type;
  if (e.actors.length) li.dataset.npc = String(e.actors[0]);
  li.innerHTML = `<time>${day}日 ${clock}</time>${esc(e.text)}`;
  return li;
}

function renderLog() {
  const list = $('#log-list');
  list.innerHTML = '';
  const sel = app.selected;
  const entries = app.world.log.filter((e) => !logOnlySelected || sel === null || e.actors.includes(sel)).slice(-120).reverse();
  entries.forEach((e) => list.appendChild(logItem(e)));
  $('#log-filter').textContent = logOnlySelected ? '只看選取' : '全部';
}

// ---------- 小人面板 ----------
let renaming = false;
let lastPanelSig = '';

function bar(label: string, v: number, max: number, cls: string) {
  const pct = Math.max(0, Math.min(100, (v / max) * 100));
  return `<div class="bar ${cls}"><span>${label}</span><div><i style="width:${pct.toFixed(1)}%"></i></div><em>${Math.round(v)}${max !== 100 ? '/' + Math.round(max) : ''}</em></div>`;
}

function moodFace(m: number) {
  return m >= 80 ? '😄' : m >= 60 ? '🙂' : m >= 40 ? '😐' : m >= 20 ? '😟' : '😫';
}

function doing(n: Npc): string {
  if (n.state !== 'normal') return STATE_LABEL[n.state];
  if (!n.task) return '發呆';
  const w = app.world;
  if (n.indoors) {
    const o = w.obj(n.indoors);
    if (n.task.kind === 'sleep') return `在${o?.def.label ?? '家'}裡睡覺`;
    if (n.task.kind === 'eat') return `在${o?.def.label ?? '家'}裡吃飯`;
    if (n.task.kind === 'work') return `在${o?.def.label ?? ''}裡工作`;
  }
  if (n.task.kind === 'respond') {
    const o = w.npc(n.task.npcId);
    const k = o?.task?.kind;
    const what = k === 'chat' ? '聊天' : k === 'gift' ? '收禮物' : k === 'quarrel' ? '吵架' : k === 'heal' ? '接受治療' : '說話';
    return n.task.phase === 'wait' ? n.task.label : `和 ${o?.name ?? '某人'} ${what}`;
  }
  return n.task.label;
}

function relLabel(v: number, roommate?: boolean) {
  const base = v >= 60 ? '好朋友' : v >= 30 ? '朋友' : v <= -60 ? '仇人' : v <= -30 ? '討厭' : '認識';
  return roommate ? `室友・${base}` : base;
}

function renderPanel(force: boolean) {
  const panel = $('#panel');
  const w = app.world;
  const n = w.npc(app.selected ?? undefined);
  if (!n) { panel.hidden = true; lastPanelSig = ''; return; }
  if (renaming) return;
  panel.hidden = false;
  const mood = w.mood(n);
  const sig = JSON.stringify([n.id, n.name, Math.round(n.hp), Math.round(n.mp), Math.round(n.stamina), Math.round(n.satiety), Math.round(n.social), Math.round(n.fun), Math.round(n.money), Math.round(mood), doing(n), n.appraised, w.scrolls, app.follow, w.log.length]);
  if (!force && sig === lastPanelSig) return;
  lastPanelSig = sig;
  const job = JOBS.find((j) => j.id === n.job)?.name ?? '無業';
  const home = w.obj(n.homeId);
  const homeNo = w.objectsOfKind('home').indexOf(home!) + 1;
  const hidden = (v: number) => (n.appraised ? String(v) : '？？');
  const pers = AXES.map((a) => {
    const v = n.pers[a.id as keyof Npc['pers']];
    const word = v >= 65 ? a.high : v <= 35 ? a.low : null;
    return word ? `<span class="chip">${word}</span>` : '';
  }).join('');
  const traits = n.traits.map((id) => { const t = TRAITS.find((x) => x.id === id)!; return `<span class="chip trait" title="${esc(t.desc)}">${t.name}</span>`; }).join('');
  const rels = w.npcs.filter((o) => o !== n && w.rel(n.id, o.id))
    .map((o) => ({ o, r: w.rel(n.id, o.id)! }))
    .sort((a, b) => Math.abs(b.r.v) - Math.abs(a.r.v)).slice(0, 8)
    .map(({ o, r }) => `<li data-npc="${o.id}"><span>${esc(o.name)}</span><small>${relLabel(r.v, r.roommate)}</small><b class="${r.v >= 0 ? 'pos' : 'neg'}">${r.v >= 0 ? '+' : ''}${Math.round(r.v)}</b></li>`).join('') || '<li class="empty">還不認識任何人</li>';
  const story = w.log.filter((e) => e.actors.includes(n.id)).slice(-6).reverse()
    .map((e) => { const { day, clock } = fmtTime(e.t); return `<li><time>${day}日 ${clock}</time>${esc(e.text)}</li>`; }).join('') || '<li class="empty">還沒有值得記錄的事</li>';
  const mods = n.moodMods.slice(-3).map((m) => `<span class="chip ${m.v >= 0 ? 'pos' : 'neg'}">${esc(m.why)} ${m.v > 0 ? '+' : ''}${Math.round(m.v)}</span>`).join('');

  panel.innerHTML = `
    <header>
      <div class="name"><b>${esc(n.name)}</b><button id="p-rename" title="改名">✏️</button></div>
      <div class="actions">
        <button id="p-follow" class="${app.follow ? 'on' : ''}" title="鏡頭跟隨">🎥</button>
        <button id="p-close" title="關閉">✕</button>
      </div>
    </header>
    <p class="sub">${Math.floor(n.age)} 歲・${job}・住在 ${homeNo} 號住宅・💰 ${Math.floor(n.money)}</p>
    <p class="doing">${moodFace(mood)} ${esc(doing(n))}</p>
    ${mods ? `<div class="chips">${mods}</div>` : ''}
    <div class="bars">
      ${bar('心情', mood, 100, 'mood')}
      ${bar('生命', n.hp, maxHp(n), 'hp')}
      ${bar('魔力', n.mp, maxMp(n), 'mp')}
      ${bar('體力', n.stamina, maxStamina(n), 'st')}
      ${bar('飽足', n.satiety, 100, 'food')}
      ${bar('社交', n.social, 100, 'social')}
      ${bar('樂趣', n.fun, 100, 'fun')}
    </div>
    <h4>個性</h4>
    <div class="chips">${traits}${pers}${!traits && !pers ? '<span class="chip muted">個性中庸</span>' : ''}</div>
    <h4>隱藏數值 ${n.appraised ? '' : `<button id="p-appraise">📜 鑑定（剩 ${w.scrolls}）</button>`}</h4>
    <div class="stats ${n.appraised ? '' : 'locked'}">
      <div><span>力量</span><b>${hidden(n.stats.str)}</b></div>
      <div><span>智力</span><b>${hidden(n.stats.int)}</b></div>
      <div><span>敏捷</span><b>${hidden(n.stats.agi)}</b></div>
      <div><span>幸運</span><b>${hidden(n.stats.luk)}</b></div>
      <div class="wide"><span>魔法天分</span><b>${hidden(n.stats.magic)}${n.appraised && n.stats.magic >= 80 ? ' ✨天生魔法師' : ''}</b></div>
    </div>
    <h4>人際關係</h4>
    <ul class="rels">${rels}</ul>
    <h4>最近的事</h4>
    <ol class="story">${story}</ol>
  `;
}

function startRename(n: Npc) {
  renaming = true;
  const box = $('#panel .name');
  box.innerHTML = `<input id="p-name" maxlength="12" value="${esc(n.name)}" /><button id="p-ok">✔</button>`;
  const input = $<HTMLInputElement>('#p-name');
  input.focus();
  input.select();
  const done = (ok: boolean) => {
    if (!renaming) return;
    renaming = false;
    if (ok) app.world.rename(n.id, input.value);
    renderPanel(true);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
  $('#p-ok').addEventListener('mousedown', (e) => { e.preventDefault(); done(true); });
  input.addEventListener('blur', () => done(true));
}

function exportSave() {
  // 有些環境（例如內嵌頁面）不允許下載，改成複製到剪貼簿
  if (window.self !== window.top) {
    navigator.clipboard?.writeText(app.world.serialize()).then(() => toast('存檔內容已複製到剪貼簿'), () => toast('這裡不能匯出，請改用正式網址'));
    return;
  }
  const blob = new Blob([app.world.serialize()], { type: 'application/json' });
  const a = document.createElement('a');
  const { day } = fmtTime(app.world.t);
  a.href = URL.createObjectURL(blob);
  a.download = `sandbox-village-day${day}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** 頁內確認框（有些環境不允許瀏覽器的 confirm） */
function ask(msg: string, onYes: () => void) {
  const box = $('#confirm');
  $('#confirm-msg').textContent = msg;
  box.hidden = false;
  const close = () => { box.hidden = true; yes.onclick = no.onclick = null; };
  const yes = $<HTMLButtonElement>('#confirm-yes');
  const no = $<HTMLButtonElement>('#confirm-no');
  yes.onclick = () => { close(); onYes(); };
  no.onclick = close;
}

let toastTimer = 0;
export function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 2200);
}
