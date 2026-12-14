import { app } from '../app';
import { School, Kid, LogEntry, GradeEntry } from '../school/world';
import { GRADED, WEEKDAYS } from '../school/schedule';
import { openLooks } from './looks';
import { ITEM_INFO, ItemKind } from '../school/items';
import { SPECIAL_NAME } from '../school/events';
import type { Report } from '../school/report';
import { soundEnabled, setSound } from '../render/audio';
import { praise, birthdayOf } from '../school/play';
import { PLAY_HTML, QUIZ_HTML, initPlayUI, refreshPlayTop, onSticker, flash, renderQuiz, setSkipping, toggleMinimap, minimapOn } from './playui';
import { award } from '../school/play';
import { growthOf, stageOf, gv } from '../school/growth';
import './style.css';

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const pad = (n: number) => String(n).padStart(2, '0');
const nameOf = (k: Kid) => k.name ?? `${k.no}號`;

const COMMANDS: [string, string, string][] = [
  ['study', '認真讀書', '上課更專心，下課回座位複習'],
  ['sleep', '睡一下', '趴在桌上睡覺，恢復體力（上課睡會被罵）'],
  ['seat', '回座位', '回到座位乖乖坐好'],
  ['play', '去玩', '下課去操場玩'],
  ['calm', '不要吵架', '消氣，停止吵架或捉弄'],
  ['friend', '交朋友', '去找比較不熟的同學聊天'],
];

const SUBJECT_COLOR: Record<string, string> = { 國語: '#ff8a7a', 數學: '#6ba8ff', 英語: '#ffd45c', 自然: '#7ddc8a', 社會: '#f783ac', 體育: '#b197fc' };

let chartSubject = '國語';

export function openGradebook() { $('#gradebook').hidden = false; renderGradebook(); }

export function initUI() {
  const root = $('#ui');
  root.innerHTML = `
    <div id="topbar">
      <div class="clock"><span id="week"></span><b id="time"></b><span id="seg"></span></div>
      <div class="speed">
        <button data-speed="0" title="暫停（空白鍵）">暫停</button>
        <button data-speed="1" title="1 倍速">1×</button>
        <button data-speed="2" title="2 倍速">2×</button>
        <button data-speed="4" title="4 倍速">4×</button>
        <button data-speed="8" title="8 倍速">8×</button>
        <button id="btn-skip" title="直接跳到今天放學，進入晚上">跳過今日</button>
      </div>
      <div class="tools">
        <button id="btn-items" title="放道具"><img class="px" src="assets/fx/gift.png" alt="">道具</button>
        <button id="btn-stickers" title="貼紙簿和星星"><img class="px" src="assets/fx/sparkle.png" alt=""><b id="star-n">0</b><span class="lbl">・貼紙 <span id="stk-n"></span></span></button>
        <button id="btn-roster" title="全班現在在做什麼">班級</button>
        <button id="btn-report" title="班級週報">週報</button>
        <button id="btn-log" title="事件日誌">日誌</button>
        <button id="btn-menu" title="選單">☰</button>
      </div>
    </div>
    <div id="menu" hidden>
      <button data-act="grades">成績單</button>
      <button data-act="names" id="btn-names">顯示名字</button>
      <button data-act="sound" id="btn-sound">音效</button>
      <button data-act="map" id="btn-map">小地圖</button>
      <button data-act="quiz" id="btn-quiz">每日小考驗</button>
      <button data-act="photo">拍照</button>
      <button data-act="save">存檔</button>
      <button data-act="export">匯出存檔</button>
      <button data-act="import">匯入存檔</button>
      <button data-act="new">重新開學</button>
      <button data-act="help">操作說明</button>
    </div>
    <aside id="panel" hidden></aside>
    <section id="log" class="collapsed">
      <header><span>事件日誌</span><button id="log-filter">全部</button></header>
      <ol id="log-list"></ol>
    </section>
    <div id="itembar" hidden>${(Object.entries(ITEM_INFO) as [ItemKind, { icon: string; name: string }][]).map(([k, v]) => `<button data-item="${k}" title="放${v.name}">${app.manifest.objects['i_' + k] ? `<img src="assets/${app.manifest.objects['i_' + k].file}" alt="">` : v.icon}<small>${v.name}</small></button>`).join('')}</div>
    <div id="gradebook" class="modal" hidden></div>
    <div id="report" class="modal" hidden></div>
    <div id="night" hidden><div class="moon"><img class="px" src="assets/fx/moon.png" alt=""></div><p id="night-text"></p>${QUIZ_HTML}</div>
    <div id="stk-toast" hidden></div>${PLAY_HTML}
    <div id="help" class="modal" hidden>
      <h3>六年丙班觀察日記</h3>
      <ul>
        <li><b>觀察</b>：點學生看他在做什麼、心情、成績折線圖。</li>
        <li><b>命名</b>：學生一開始只有座號，在面板點「改名」幫他取名字。</li>
        <li><b>下指令</b>：面板上有「認真讀書」「睡一下」等按鈕，學生不一定會聽話。</li>
        <li><b>抓起來</b>：電腦按住學生拖曳；手機長按再拖。放開就會落回地面。</li>
        <li><b>放道具</b>：按「道具」選球、零食、紙條或玩具，再點地圖放下，看誰會去撿。</li>
        <li><b>貼紙和星星</b>：看到新鮮事就會拿到貼紙，每張貼紙送一顆星星。星星可以用來「稱讚」學生，或在下課時請全班吃點心。</li>
        <li><b>成長</b>：常被你稱讚、提醒讀書、勸架的學生會慢慢改變（比較少遲到、上課比較專心、考得比較好），沒人關心又常被罵的會慢慢變差。點學生可以看「成長」。</li>
        <li><b>每日小考驗</b>：放學後會問一題今天發生的事，答對有星星（可以在選單關掉）。</li>
        <li><b>找人</b>：按「班級」看每個人在做什麼；右下角的小地圖可以點一下移動鏡頭；畫面下方出現快報時按「去看」。</li>
        <li><b>週報、日記</b>：每週五放學後會出週報；點學生可以看他的小日記和人際關係。</li>
        <li><b>行事曆</b>：第 4 週星期二班親會；段考後幾週有運動會；萬聖節、聖誕節和校外教學也會出現；大約每兩週會去視聽教室聽一場講座。</li>
        <li><b>時間</b>：依課表上課，一節課 5 分鐘、下課 2.5 分鐘。晚上和週末會自動跳過，可以用 2×～8× 快轉，或按「跳過今日」（N 鍵）直接到放學。</li>
        <li><b>考試</b>：第 2 週起，週一考英語、週四考國語、週五考數學；自然、社會、體育不定期評量；第 10、20 週是段考。</li>
        <li><b>鏡頭</b>：拖曳空地、方向鍵或 WASD 移動；滾輪或雙指縮放。</li>
      </ul>
      <button id="help-close">開始觀察</button>
    </div>
    <div id="confirm" class="modal" hidden><p id="confirm-msg"></p><div><button id="confirm-no">取消</button><button id="confirm-yes" class="on">確定</button></div></div>
    <div id="toast" hidden></div>
    <input type="file" id="import-file" accept="application/json,.json" hidden />
  `;

  root.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.addEventListener('click', () => setSpeed(Number(b.dataset.speed))));
  window.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); setSpeed(app.paused ? app.speed : 0); }
    const map: Record<string, number> = { '1': 1, '2': 2, '3': 4, '4': 8 };
    if (map[e.key]) setSpeed(map[e.key]);
    if (e.key === 'n' || e.key === 'N') skipToday();
    if (e.key === 'Escape') { app.select(null); $('#gradebook').hidden = true; $('#report').hidden = true; if (app.placing) { app.placing = null; refreshItems(); } }
  });
  $('#btn-skip').addEventListener('click', skipToday);
  $('#btn-items').addEventListener('click', () => { const b = $('#itembar'); b.hidden = !b.hidden; if (b.hidden) app.placing = null; refreshItems(); });
  $('#itembar').addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).closest<HTMLElement>('[data-item]')?.dataset.item as ItemKind | undefined;
    if (!k) return;
    app.placing = app.placing === k ? null : k;
    refreshItems();
    if (app.placing) toast(`點地圖放下${ITEM_INFO[k].name}（Esc 取消）`);
  });
  app.on('placed', (k) => { toast(k ? `放下了${ITEM_INFO[k as ItemKind].name}，看看誰會去撿` : '那裡不能放'); refreshItems(); });
  $('#btn-report').addEventListener('click', () => { const r = $('#report'); if (!r.hidden) { r.hidden = true; return; } reportIdx = app.world.reports.length - 1; renderReport(); });
  $('#report').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#rp-close')) { $('#report').hidden = true; return; }
    if (t.closest('#rp-prev')) { reportIdx = Math.max(0, reportIdx - 1); renderReport(); return; }
    if (t.closest('#rp-next')) { reportIdx = Math.min(app.world.reports.length - 1, reportIdx + 1); renderReport(); return; }
    const k = t.closest<HTMLElement>('[data-kid]');
    if (k) { app.select(k.dataset.kid!); app.follow = true; $('#report').hidden = true; }
  });
  $('#btn-log').addEventListener('click', () => $('#log').classList.toggle('collapsed'));
  $('#btn-menu').addEventListener('click', () => { const m = $('#menu'); m.hidden = !m.hidden; });
  $('#log-filter').addEventListener('click', () => { logOnlySelected = !logOnlySelected; renderLog(); });
  $('#help-close').addEventListener('click', () => { $('#help').hidden = true; try { localStorage.setItem('sv-school-help', '1'); } catch { /* 無痕模式 */ } });
  $('#menu').addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]')?.dataset.act;
    if (!act) return;
    $('#menu').hidden = true;
    if (act === 'grades') openGradebook();
    if (act === 'names') { app.showNames = !app.showNames; refreshTop(); }
    if (act === 'sound') { setSound(!soundEnabled()); refreshTop(); }
    if (act === 'map') { toggleMinimap(); refreshTop(); }
    if (act === 'quiz') { app.world.meta.quizOff = !app.world.meta.quizOff; refreshTop(); toast(app.world.meta.quizOff ? '每日小考驗已關閉' : '每日小考驗已開啟'); }
    if (act === 'photo') { app.emit('photo'); award(app.world, 'photo'); toast('喀嚓！照片已下載'); }
    if (act === 'save') toast(app.save() ? '已存檔' : '存檔失敗');
    if (act === 'export') exportSave();
    if (act === 'import') $<HTMLInputElement>('#import-file').click();
    if (act === 'new') ask('重新開學會清除目前的存檔（名字、成績都會不見），確定嗎？', () => { app.newWorld(); app.save(); toast('新學期開始了'); });
    if (act === 'help') $('#help').hidden = false;
  });
  $<HTMLInputElement>('#import-file').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { const w = School.deserialize(await f.text()); w.ensureStaffLooks(app.manifest.char); app.setWorld(w); app.save(); toast('已匯入存檔'); }
    catch (err) { toast('匯入失敗：' + (err as Error).message); }
    (e.target as HTMLInputElement).value = '';
  });
  $('#gradebook').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#gb-close')) { $('#gradebook').hidden = true; return; }
    const row = t.closest<HTMLElement>('[data-kid]');
    if (row) { app.select(row.dataset.kid!); app.follow = true; $('#gradebook').hidden = true; }
  });
  try { if (!localStorage.getItem('sv-school-help')) $('#help').hidden = false; } catch { /* 無痕模式 */ }

  const panel = $('#panel');
  panel.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const k = app.world.kid(app.selected ?? undefined);
    if (!k) return;
    if (t.closest('#p-close')) app.select(null);
    else if (t.closest('#p-follow')) { app.follow = !app.follow; renderPanel(true); }
    else if (t.closest('#p-rename')) startRename(k);
    else if (t.closest('#p-looks')) openLooks(k);
    else if (t.closest('#p-praise')) { const err = praise(app.world, k.no); toast(err ?? `稱讚了 ${nameOf(k)}！`); renderPanel(true); }
    else if (t.closest('[data-cmd]')) {
      const kind = t.closest<HTMLElement>('[data-cmd]')!.dataset.cmd!;
      const ok = app.world.command(k.no, kind);
      toast(ok ? `${nameOf(k)} 答應了` : `${nameOf(k)} 不想聽`);
      renderPanel(true);
    } else if (t.closest('[data-subj]')) { chartSubject = t.closest<HTMLElement>('[data-subj]')!.dataset.subj!; renderPanel(true); }
    else { const r = t.closest<HTMLElement>('[data-kid]'); if (r) app.select(r.dataset.kid!); }
  });
  $('#log-list').addEventListener('click', (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>('[data-kid]');
    if (li) { app.select(li.dataset.kid!); app.follow = true; }
  });

  app.on('looks', () => renderPanel(true));
  app.on('select', () => { renderPanel(true); if (logOnlySelected) renderLog(); });
  app.on('world', () => { hookWorld(); renderLog(); renderPanel(true); });
  initPlayUI();
  hookWorld();
  renderLog();
  setSpeed(1);
  setInterval(() => { refreshTop(); renderPanel(false); }, 250);
  setInterval(() => app.save(), 30000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) app.save(); });
  window.addEventListener('pagehide', () => app.save());
}

/** 把今天剩下的時間一口氣跑完（事件照常發生），直接進入晚上 */
function skipToday() {
  const w = app.world;
  if (w.night) { toast('已經放學了'); return; }
  const day = w.day;
  let g = 0;
  setSkipping(true);
  while (!w.night && w.day === day && g++ < 20000) w.advance(1, 1);
  setSkipping(false);
  renderLog();
  toast(`${WEEKDAYS[day % 5]}過完了`);
}

function setSpeed(s: number) {
  if (s === 0) app.paused = true;
  else { app.paused = false; app.speed = s; }
  refreshTop();
}

function refreshTop() {
  const w = app.world;
  $('#week').textContent = `第${w.semester > 1 ? `${w.semester}學期 ` : ''}${w.semWeek}週 ${WEEKDAYS[w.weekday]}`;
  $('#time').textContent = w.clockText();
  const seg = w.segment;
  const sp = w.special ? SPECIAL_NAME[w.special] + ' ' : '';
  const rain = w.weather === 'rain' ? '雨天・' : '';
  $('#seg').textContent = w.test ? `考試中：${w.test.subject}${w.test.kind === 'quiz' ? '小考' : w.test.kind === 'eval' ? '評量' : w.test.kind === 'midterm' ? '期中考' : '期末考'}`
    : w.tripOut ? `校外教學中（${w.tripPlace}）`
    : w.assemblyOn ? '朝會升旗'
    : seg?.type === 'lunch' && w.menu ? `${rain}午餐：${w.menu.join('、')}`
    : seg?.type === 'arrive' && w.clock < w.studyAt ? `${rain}到校・打掃時間`
    : seg?.type === 'arrive' && w.meetingOn ? `${rain}早自修（老師開會中）`
    : `${rain}${sp}${w.programLabel ?? seg?.label ?? ''}`;
  $('#btn-sound').textContent = soundEnabled() ? '音效：開' : '音效：關';
  $('#btn-names').textContent = app.showNames ? '顯示名字：開' : '顯示名字：關';
  $('#btn-map').textContent = minimapOn() ? '小地圖：開' : '小地圖：關';
  $('#btn-quiz').textContent = w.meta.quizOff ? '每日小考驗：關' : '每日小考驗：開';
  refreshPlayTop();
  renderQuiz();
  document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => {
    const s = Number(b.dataset.speed);
    b.classList.toggle('on', s === 0 ? app.paused : !app.paused && app.speed === s);
  });
  const night = $('#night');
  if (w.night) {
    if (night.hidden) {
      night.hidden = false;
      const next = (w.weekday + 1) % 5;
      $('#night-text').textContent = w.night.weekend ? `週末過去了……下週${WEEKDAYS[next]}（本週週報出爐了）` : `夜深了……明天${WEEKDAYS[next]}`;
      night.classList.remove('fade'); void night.offsetWidth; night.classList.add('fade');
    }
  } else night.hidden = true;
}

// ---------- 日誌 ----------
let logOnlySelected = false;
function hookWorld() {
  app.world.onReport = () => { reportIdx = app.world.reports.length - 1; renderReport(); };
  app.world.onSticker = onSticker;
  app.world.onLog = (e) => {
    flash(e);
    if (logOnlySelected && app.selected && !e.actors.includes(app.selected)) return;
    const list = $('#log-list');
    list.prepend(logItem(e));
    while (list.children.length > 120) list.lastChild?.remove();
  };
}
function logItem(e: LogEntry): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'log-' + e.type;
  if (e.actors.length) li.dataset.kid = e.actors[0];
  const w = app.world;
  const week = Math.floor(e.day / 5) % 20 + 1;
  li.innerHTML = `<time>W${week} ${WEEKDAYS[e.day % 5].slice(2)} ${pad(Math.floor(e.t / 60))}:${pad(e.t % 60)}</time>${esc(rewriteNames(e.text, w))}`;
  return li;
}
/** 日誌裡的座號換成目前的名字 */
function rewriteNames(text: string, w: School) {
  return text.replace(/(\d\d)號/g, (m, no) => { const k = w.kid(no); return k?.name ?? m; });
}
function renderLog() {
  const list = $('#log-list');
  list.innerHTML = '';
  const sel = app.selected;
  app.world.log.filter((e) => !logOnlySelected || !sel || e.actors.includes(sel)).slice(-120).reverse().forEach((e) => list.appendChild(logItem(e)));
  $('#log-filter').textContent = logOnlySelected ? '只看選取' : '全部';
}

// ---------- 面板 ----------
let renaming = false;
let lastSig = '';

function bar(label: string, v: number, cls: string) {
  const pct = Math.max(0, Math.min(100, v));
  return `<div class="bar ${cls}"><span>${label}</span><div><i style="width:${pct.toFixed(1)}%"></i></div></div>`;
}
export const moodFace = (m: number) => `<img class="px" src="assets/fx/${m >= 80 ? 'heart' : m >= 60 ? 'blush' : m >= 40 ? 'music' : m >= 20 ? 'drop' : 'anger'}.png" alt="">`;

export function doing(k: Kid): string {
  if (!k.present) return app.world.segment ? '還沒到學校' : '在家';
  if (k.state === 'held') return '被神秘的力量抓著';
  if (k.state === 'flying') return '在空中飛';
  if (k.state === 'down') return '被打扁了';
  if (k.cryUntil) return '在哭';
  const t = k.task;
  if (!t) return '發呆';
  return t.label.replace(/^（|）$/g, '').replace(/(\d\d)號/g, (m, no) => app.world.kid(no)?.name ?? m);
}

function chart(k: Kid, subject: string): string {
  const list = (k.grades[subject] ?? []).slice(-14);
  if (!list.length) return `<p class="empty">還沒有${subject}成績</p>`;
  const W = 290, H = 130, L = 26, R = 8, Tp = 10, B = 22;
  const x = (i: number) => L + (list.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (list.length - 1));
  const y = (s: number) => Tp + ((100 - s) * (H - Tp - B)) / 100;
  const color = SUBJECT_COLOR[subject] ?? '#fff';
  const label = (g: GradeEntry) => (g.kind === 'midterm' ? '期中' : g.kind === 'final' ? '期末' : `U${g.unit}`);
  const pts = list.map((g, i) => `${x(i).toFixed(1)},${y(g.score).toFixed(1)}`).join(' ');
  const grid = [100, 85, 60].map((s) => `<line x1="${L}" x2="${W - R}" y1="${y(s)}" y2="${y(s)}" class="grid"/><text x="${L - 4}" y="${y(s) + 3}" text-anchor="end" class="axis">${s}</text>`).join('');
  const dots = list.map((g, i) => `<circle cx="${x(i)}" cy="${y(g.score)}" r="${g.kind === 'midterm' || g.kind === 'final' ? 4 : 2.6}" fill="${color}"><title>${label(g)}（第${g.week}週）：${g.score} 分</title></circle>`).join('');
  const xl = list.map((g, i) => (list.length <= 8 || i % 2 === 0 || i === list.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" class="axis">${label(g)}</text>` : '')).join('');
  const lastScore = list[list.length - 1].score;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${subject}成績">${grid}<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2"/>${dots}${xl}</svg>
    <p class="chart-note">最近一次 <b>${lastScore}</b> 分・平均 ${Math.round(list.reduce((s, g) => s + g.score, 0) / list.length)} 分（${list.length} 次）</p>`;
}

function renderPanel(force: boolean) {
  const panel = $('#panel');
  const w = app.world;
  const k = w.kid(app.selected ?? undefined);
  if (!k) { panel.hidden = true; lastSig = ''; return; }
  if (renaming) return;
  panel.hidden = false;
  const sig = JSON.stringify([k.no, k.name, Math.round(k.mood / 3), Math.round(k.stamina / 3), Math.round(k.focus * 30), Math.round(k.satiety / 3), doing(k), app.follow, chartSubject, w.log.length, Object.values(k.grades).reduce((s, g) => s + g.length, 0), w.meta.stars, w.meta.praise[k.no], w.meta.praisedToday.includes(k.no), Math.round(gv(k) * 200), k.grow?.care, k.grow?.log.length]);
  if (!force && sig === lastSig) return;
  lastSig = sig;
  const together = Object.entries(k.together).filter(([no]) => no !== k.no && w.kid(no)).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([no]) => `<span class="chip" data-kid="${no}">${esc(nameOf(w.kid(no)!))}</span>`).join('') || '<span class="chip muted">還看不出來</span>';
  const hw = k.hw.slice(-10).map((v) => `<i class="${v ? 'ok' : 'no'}" title="${v ? '有交' : '沒交'}">${v ? '✓' : '✗'}</i>`).join('') || '<span class="muted">還沒收過作業</span>';
  const story = w.log.filter((e) => e.actors.includes(k.no)).slice(-6).reverse()
    .map((e) => `<li><time>${WEEKDAYS[e.day % 5].slice(2)} ${pad(Math.floor(e.t / 60))}:${pad(e.t % 60)}</time>${esc(rewriteNames(e.text, w))}</li>`).join('') || '<li class="empty">還沒有值得記錄的事</li>';
  const tabs = GRADED.map((s) => `<button data-subj="${s}" class="${s === chartSubject ? 'on' : ''}" style="--c:${SUBJECT_COLOR[s]}">${s}</button>`).join('');
  panel.innerHTML = `
    <header>
      <div class="name"><b>${esc(nameOf(k))}</b>${k.name ? `<small>${k.no}號</small>` : ''}<button id="p-rename" title="命名">改名</button></div>
      <div class="actions"><button id="p-looks" title="編輯樣貌">外觀</button><button id="p-follow" class="${app.follow ? 'on' : ''}" title="鏡頭跟隨">跟隨</button><button id="p-close" title="關閉">✕</button></div>
    </header>
    <p class="sub">${k.sex === 'M' ? '男生' : '女生'}・六年丙班・生日：${bdayText(k)}</p>
    <p class="doing">${moodFace(k.mood)} ${esc(doing(k))}</p>
    <div class="bars">${bar('心情', k.mood, 'mood')}${bar('體力', k.stamina, 'st')}${bar('專注', k.focus * 100, 'mp')}${bar('飽足', k.satiety, 'food')}</div>
    <h4>給 ${esc(nameOf(k))} 的指示</h4>
    <div class="cmds">${COMMANDS.map(([c, l, tip]) => `<button data-cmd="${c}" title="${tip}" ${k.present ? '' : 'disabled'}>${l}</button>`).join('')}</div>
    <div class="praise"><button id="p-praise" ${k.present && !w.meta.praisedToday.includes(k.no) && w.meta.stars > 0 ? '' : 'disabled'} title="花一顆星星稱讚他：心情變好、更專心，也比較願意聽話（每人每天一次）"><img class="px" src="assets/fx/heart.png" alt="">稱讚（1 顆星星）</button><span class="muted">${w.meta.praisedToday.includes(k.no) ? '今天稱讚過了・' : ''}被稱讚 ${w.meta.praise[k.no] ?? 0} 次・還有 ${w.meta.stars} 顆</span></div>
    ${growHtml(k)}
    <h4>成績</h4>
    <div class="tabs">${tabs}</div>
    ${chart(k, chartSubject)}
    <h4>最近的作業</h4>
    <div class="hw">${hw}</div>
    <h4>最近常在一起</h4>
    <div class="chips">${together}</div>
    <h4>人際關係</h4>
    <div class="chips">${rels(k)}</div>
    <h4>小日記</h4>
    <ol class="story diary">${diary(k)}</ol>
    <h4>最近的事</h4>
    <ol class="story">${story}</ol>`;
}

function growHtml(k: Kid): string {
  const g = growthOf(k);
  const st = stageOf(k);
  const pct = ((g.v + 0.4) / 1.4) * 100;
  const c = g.care;
  const total = c.praise + c.study + c.calm + c.friend;
  const care = total ? `你的陪伴：稱讚 ${c.praise} 次・提醒讀書 ${c.study} 次・勸架 ${c.calm} 次・介紹朋友 ${c.friend} 次` : '還沒有陪過他。稱讚、提醒讀書、勸架都會讓他慢慢改變。';
  const logs = g.log.slice(-4).reverse().map((x) => `<li><small>W${Math.floor(x.day / 5) + 1}</small>${esc(x.text)}</li>`).join('');
  return `<h4>成長</h4>
    <div class="grow ${st.n < 0 ? 'low' : st.n > 0 ? 'up' : ''}"><b>${st.label}</b><div class="gbar"><i style="width:${pct.toFixed(1)}%"></i><u></u></div></div>
    <p class="muted">${care}</p>${logs ? `<ul class="glog">${logs}</ul>` : ''}`;
}

function bdayText(k: Kid): string {
  const w = app.world;
  const d = birthdayOf(w, k.no);
  return k.no === w.birthday ? '就是今天！' : `第${Math.floor(d / 5) + 1}週${WEEKDAYS[d % 5]}`;
}

function rels(k: Kid): string {
  const w = app.world;
  const others = w.kids.filter((o) => o !== k).map((o) => [o, w.liking(k.no, o.no)] as const).sort((a, b) => b[1] - a[1]);
  const good = others.filter(([, v]) => v > 0.3).slice(0, 3).map(([o]) => `<span class="chip pos" data-kid="${o.no}"><img class="px" src="assets/fx/heart.png" alt="">${esc(nameOf(o))}</span>`);
  const bad = others.filter(([, v]) => v < -0.15).slice(-2).reverse().map(([o]) => `<span class="chip neg" data-kid="${o.no}"><img class="px" src="assets/fx/anger.png" alt="">${esc(nameOf(o))}</span>`);
  return [...good, ...bad].join('') || '<span class="chip muted">還看不出來</span>';
}

function diary(k: Kid): string {
  const list = (k.diary ?? []).slice(-3).reverse();
  if (!list.length) return '<li class="empty">還沒有寫日記（每天放學後會寫）</li>';
  return list.map((d) => `<li><time>W${Math.floor(d.day / 5) % 20 + 1} ${WEEKDAYS[d.day % 5].slice(2)}</time>${esc(rewriteNames(d.text, app.world))}</li>`).join('');
}

function refreshItems() {
  document.querySelectorAll<HTMLButtonElement>('[data-item]').forEach((b) => b.classList.toggle('on', b.dataset.item === app.placing));
  $('#btn-items').classList.toggle('on', !$('#itembar').hidden);
}

let reportIdx = -1;
function renderReport() {
  const box = $('#report');
  const list = app.world.reports;
  box.hidden = false;
  if (!list.length) {
    box.innerHTML = `<header><h3>六丙週報</h3><button id="rp-close">✕</button></header><p class="muted">第一份週報會在這週五放學後出爐。</p>`;
    return;
  }
  reportIdx = Math.max(0, Math.min(list.length - 1, reportIdx));
  const r: Report = list[reportIdx];
  const w = app.world;
  const items = r.items.map((it) => `<li${it.who[0] ? ` data-kid="${it.who[0]}"` : ''}><span class="rp-icon"><img class="px" src="assets/fx/${it.icon}.png" alt=""></span><div><b>${esc(it.title)}</b><p>${esc(rewriteNames(it.text, w))}</p></div></li>`).join('');
  box.innerHTML = `
    <header><button id="rp-prev" ${reportIdx === 0 ? 'disabled' : ''}>‹</button><h3>六丙週報・第${r.semester > 1 ? `${r.semester}學期 ` : ''}${r.semWeek}週</h3><button id="rp-next" ${reportIdx >= list.length - 1 ? 'disabled' : ''}>›</button><button id="rp-close">✕</button></header>
    <p class="rp-head">${esc(rewriteNames(r.headline, w))}</p>
    <ol class="rp-list">${items}</ol>
    <p class="muted">點一個項目可以直接看那位學生。</p>`;
}

function renderGradebook() {
  const w = app.world;
  const rows = [...w.kids].sort((a, b) => a.no.localeCompare(b.no)).map((k) => {
    const cells = GRADED.map((s) => {
      const g = k.grades[s] ?? [];
      if (!g.length) return '<td class="muted">－</td>';
      const last = g[g.length - 1].score;
      return `<td class="${last >= 85 ? 'hi' : last < 60 ? 'lo' : ''}">${last}</td>`;
    }).join('');
    const all = GRADED.flatMap((s) => (k.grades[s] ?? []).map((g) => g.score));
    const avg = all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : '－';
    return `<tr data-kid="${k.no}"><th>${esc(nameOf(k))}</th>${cells}<td><b>${avg}</b></td></tr>`;
  }).join('');
  $('#gradebook').innerHTML = `
    <header><h3>六年丙班成績單（最近一次）</h3><button id="gb-close">✕</button></header>
    <div class="scroll"><table><thead><tr><th>學生</th>${GRADED.map((s) => `<th>${s}</th>`).join('')}<th>總平均</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted">第 2 週開始有小考。點一位學生可以直接看他。</p>`;
}

function startRename(k: Kid) {
  renaming = true;
  const box = $('#panel .name');
  box.innerHTML = `<input id="p-name" maxlength="10" placeholder="${k.no}號" value="${esc(k.name ?? '')}" /><button id="p-ok">確定</button>`;
  const input = $<HTMLInputElement>('#p-name');
  input.focus();
  const done = (ok: boolean) => {
    if (!renaming) return;
    renaming = false;
    if (ok) app.world.rename(k.no, input.value);
    renderPanel(true);
    renderLog();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
  $('#p-ok').addEventListener('mousedown', (e) => { e.preventDefault(); done(true); });
  input.addEventListener('blur', () => done(true));
}

function exportSave() {
  if (window.self !== window.top) {
    navigator.clipboard?.writeText(app.world.serialize()).then(() => toast('存檔已複製到剪貼簿'), () => toast('這裡不能匯出'));
    return;
  }
  const blob = new Blob([app.world.serialize()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `class6c-week${app.world.week}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function ask(msg: string, onYes: () => void) {
  const box = $('#confirm');
  $('#confirm-msg').textContent = msg;
  box.hidden = false;
  const yes = $<HTMLButtonElement>('#confirm-yes'), no = $<HTMLButtonElement>('#confirm-no');
  const close = () => { box.hidden = true; yes.onclick = no.onclick = null; };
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
