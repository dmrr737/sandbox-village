/** 貼紙簿、星星、班級名單、每日小考驗、快報、小地圖 */
import { app } from '../app';
import type { Kid, LogEntry } from '../school/world';
import { STICKERS, StickerDef, treat, TREAT_COST, answerQuiz, missionText, missionProgress } from '../school/play';
import { isWalkable, roomAt } from '../school/map';
import { playSound } from '../render/audio';
import { toast, doing, moodFace, openGradebook } from './ui';

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const nameOf = (k: Kid) => k.name ?? `${k.no}號`;
const names = (text: string) => text.replace(/(\d\d)號/g, (m, no) => app.world.kid(no)?.name ?? m);
const icon = (key: string) => `<img class="px stk" src="assets/fx/${key}.png" alt="">`;

export const PLAY_HTML = `
  <div id="stickers" class="modal" hidden></div>
  <div id="roster" class="modal" hidden></div>
  <div id="flash" hidden><span id="flash-text"></span><button id="flash-go">去看</button></div>
  <canvas id="minimap" width="224" height="134" title="小地圖：點一下移動鏡頭"></canvas>`;

export const QUIZ_HTML = `<div id="quiz" hidden></div>`;

let skipping = false;
export function setSkipping(v: boolean) { skipping = v; if (v) $('#flash').hidden = true; }

export function initPlayUI() {
  $('#btn-stickers').addEventListener('click', () => { const m = $('#stickers'); m.hidden = !m.hidden; if (!m.hidden) { $('#roster').hidden = true; renderStickers(); } });
  $('#btn-roster').addEventListener('click', () => { const m = $('#roster'); m.hidden = !m.hidden; if (!m.hidden) { $('#stickers').hidden = true; renderRoster(); } });
  $('#stickers').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#stk-close')) $('#stickers').hidden = true;
    if (t.closest('#stk-treat')) { const err = treat(app.world); toast(err ?? '請全班吃點心了！'); if (!err) playSound('cheer'); renderStickers(); }
  });
  $('#roster').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('#ro-close')) { $('#roster').hidden = true; return; }
    if (t.closest('#ro-grades')) { $('#roster').hidden = true; openGradebook(); return; }
    const row = t.closest<HTMLElement>('[data-kid]');
    if (row) { app.select(row.dataset.kid!); app.follow = true; $('#roster').hidden = true; }
  });
  $('#flash-go').addEventListener('click', () => { if (flashKid) { app.select(flashKid); app.follow = true; } $('#flash').hidden = true; });
  $('#quiz').addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const w = app.world;
    const q = w.quiz;
    if (!q || q.picked !== undefined) return;
    if (t.closest('#quiz-skip')) { q.picked = -1; renderQuiz(); return; }
    const b = t.closest<HTMLElement>('[data-q]');
    if (!b) return;
    const ok = answerQuiz(w, Number(b.dataset.q));
    playSound(ok ? 'cheer' : 'bang');
    renderQuiz();
  });
  const mm = $<HTMLCanvasElement>('#minimap');
  const go = (e: PointerEvent) => {
    const r = mm.getBoundingClientRect();
    app.emit('goto', { x: ((e.clientX - r.left) / r.width) * app.world.map.w, y: ((e.clientY - r.top) / r.height) * app.world.map.h });
  };
  mm.addEventListener('pointerdown', (e) => { mm.setPointerCapture(e.pointerId); go(e); });
  mm.addEventListener('pointermove', (e) => { if (e.buttons) go(e); });
  try { mapOn = localStorage.getItem('sv-school-map') !== '0' && (localStorage.getItem('sv-school-map') === '1' || window.innerWidth >= 700); } catch { mapOn = window.innerWidth >= 700; }
  applyMap();
  setInterval(() => { drawMinimap(); if (!$('#roster').hidden) renderRoster(); }, 300);
}

// ---------- 小地圖 ----------
let mapOn = true;
let base: HTMLCanvasElement | null = null;
let baseFor: unknown = null;
export const minimapOn = () => mapOn;
export function toggleMinimap() { mapOn = !mapOn; try { localStorage.setItem('sv-school-map', mapOn ? '1' : '0'); } catch { /* 無痕模式 */ } applyMap(); }
function applyMap() { $('#minimap').hidden = !mapOn; $('#ui').classList.toggle('has-map', mapOn); }

const ROOM_COLOR: Record<string, string> = { home: '#e0b872', sci: '#8fd3a0', eng: '#f2d16b', art: '#f4a6c0', local: '#c9b0f0', av: '#8fb8f0', pc: '#9adfe0', office: '#d9c3a0', toilet: '#b8c4d8' };
function drawMinimap() {
  if (!mapOn) return;
  const w = app.world;
  const m = w.map;
  const cv = $<HTMLCanvasElement>('#minimap');
  const S = 2;
  if (!base || baseFor !== m) {
    base = document.createElement('canvas'); base.width = m.w * S; base.height = m.h * S; baseFor = m;
    const b = base.getContext('2d')!;
    b.fillStyle = '#20243a'; b.fillRect(0, 0, base.width, base.height);
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const r = roomAt(x + 0.5, y + 0.5);
      if (!isWalkable(m, x, y) && !r) continue;
      b.fillStyle = r ? ROOM_COLOR[r] ?? '#ccc' : '#5d8a5a';
      if (!isWalkable(m, x, y)) b.globalAlpha = 0.55;
      b.fillRect(x * S, y * S, S, S);
      b.globalAlpha = 1;
    }
  }
  const c = cv.getContext('2d')!;
  c.drawImage(base, 0, 0);
  const dot = (x: number, y: number, col: string, r = 1.5) => { c.fillStyle = '#1a1c2c'; c.fillRect(x * S - r - 1, y * S - r - 1, r * 2 + 2, r * 2 + 2); c.fillStyle = col; c.fillRect(x * S - r, y * S - r, r * 2, r * 2); };
  for (const t of [w.teacher, ...w.staff]) if (t.present) dot(t.x, t.y, '#6ba8ff');
  for (const k of w.kids) if (k.present && k.no !== app.selected) dot(k.x, k.y, '#ffd45c');
  const sel = w.kid(app.selected ?? undefined);
  if (sel?.present) dot(sel.x, sel.y, '#ffffff', 2.5);
  const v = app.view;
  c.strokeStyle = '#ffffff'; c.lineWidth = 1;
  c.strokeRect(v.x0 * S + 0.5, v.y0 * S + 0.5, Math.max(4, (v.x1 - v.x0) * S - 1), Math.max(4, (v.y1 - v.y0) * S - 1));
}

// ---------- 上方的星星、貼紙數 ----------
export function refreshPlayTop() {
  const m = app.world.meta;
  $('#stk-n').textContent = `${Object.keys(m.stickers).length}/${STICKERS.length}`;
  $('#star-n').textContent = String(m.stars);
}

// ---------- 貼紙簿 ----------
function renderStickers() {
  const w = app.world;
  const m = w.meta;
  const groups = [...new Set(STICKERS.map((s) => s.group))];
  const body = groups.map((g) => `<h4>${g}</h4><div class="stk-grid">${STICKERS.filter((s) => s.group === g).map((s) => {
    const got = m.stickers[s.id] !== undefined;
    return `<div class="stk-item ${got ? 'got' : ''}" title="${esc(s.hint)}">${icon(got ? s.icon : 'dots')}<b>${got ? esc(s.name) : '？？？'}</b><small>${esc(s.hint)}</small></div>`;
  }).join('')}</div>`).join('');
  $('#stickers').innerHTML = `
    <header><h3>貼紙簿 ${Object.keys(m.stickers).length}/${STICKERS.length}</h3><button id="stk-close">✕</button></header>
    <p class="stk-stars">${icon('sparkle')} 星星 <b>${m.stars}</b> 顆<button id="stk-treat" ${m.stars < TREAT_COST ? 'disabled' : ''} title="下課或午餐時間可以用">請全班吃點心（${TREAT_COST} 顆）</button></p>
    ${m.mission ? `<p class="mission"><b>本週任務</b>${esc(names(missionText(w)))}<small>${m.mission.done === true ? '已達成，星星 +3' : m.mission.done === false ? '沒有達成' : esc(missionProgress(w)) + '・達成可得 3 顆星星'}</small></p>` : ''}
    <p class="muted">每拿到一張貼紙就有一顆星星；每天放學後答對小考驗也有。星星可以拿來稱讚學生（點學生→稱讚）。</p>
    <div class="scroll">${body}</div>`;
}

const queue: StickerDef[] = [];
let showing = false;
export function onSticker(s: StickerDef) {
  queue.push(s);
  if (queue.length > 4) queue.splice(0, queue.length - 4);
  if (!showing) nextSticker();
  if (!$('#stickers').hidden) renderStickers();
}
function nextSticker() {
  const s = queue.shift();
  const box = $('#stk-toast');
  if (!s) { showing = false; box.hidden = true; return; }
  showing = true;
  box.innerHTML = `${icon(s.icon)}<div><small>拿到新貼紙！星星 +1</small><b>${esc(s.name)}</b></div>`;
  box.hidden = false;
  box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
  if (!skipping) playSound('gift');
  window.setTimeout(nextSticker, 2200);
}

// ---------- 班級名單 ----------
function renderRoster() {
  const w = app.world;
  const rows = [...w.kids].sort((a, b) => a.no.localeCompare(b.no)).map((k) =>
    `<li data-kid="${k.no}" class="${k.no === w.birthday ? 'bday' : ''}">${moodFace(k.mood)}<b>${esc(nameOf(k))}</b><span>${esc(doing(k))}${k.no === w.birthday ? '（今天生日）' : ''}</span></li>`).join('');
  const sig = rows;
  const box = $('#roster');
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = `<header><h3>六年丙班</h3><button id="ro-grades">成績單</button><button id="ro-close">✕</button></header><ol class="ro-list">${rows}</ol><p class="muted">點一位學生，鏡頭會跟著他。</p>`;
}

// ---------- 快報 ----------
const FLASH_TYPES = new Set(['fight', 'cry', 'special', 'discipline', 'item', 'growth']);
const FLASH_RE = /本週任務：|鬼抓人，|的生日！|自然教室跟|蟑螂|鴿子飛進|停電了|地震演練|切了螢幕|起鬨|請全班吃|溜出學校|校長巡堂時發現/;
let flashKid: string | null = null;
let flashTimer = 0;
export function flash(e: LogEntry) {
  if (skipping || app.world.night) return;
  if (!FLASH_TYPES.has(e.type) && !FLASH_RE.test(e.text)) return;
  const k = e.actors.map((no) => app.world.kid(no)).find((x) => x?.present);
  flashKid = k?.no ?? null;
  $('#flash-text').textContent = names(e.text);
  $('#flash-go').hidden = !flashKid;
  const box = $('#flash');
  box.hidden = false;
  box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop');
  clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => (box.hidden = true), 7000);
}

// ---------- 每日小考驗 ----------
let quizSig = '';
export function renderQuiz() {
  const w = app.world;
  const q = w.quiz;
  const box = $('#quiz');
  const night = $('#night');
  if (!w.night || !q) { box.hidden = true; night.classList.remove('asking', 'answered'); quizSig = ''; return; }
  const sig = q.q + q.picked;
  if (sig === quizSig) return;
  quizSig = sig;
  const label = (c: string) => (q.kind === 'who' ? nameOf(w.kid(c)!) : c);
  const done = q.picked !== undefined;
  night.classList.toggle('asking', !done);
  night.classList.toggle('answered', done);
  const res = !done ? '' : q.picked === q.answer ? `<p class="res ok">答對了！星星 +1</p>` : q.picked === -1 ? '' : `<p class="res no">可惜，答案是「${esc(label(q.choices[q.answer]))}」</p>`;
  box.hidden = false;
  box.innerHTML = `<h4>每日小考驗</h4><p class="q">${esc(names(q.q)).replace(/\n/g, '<br>')}</p>
    <div class="choices">${q.choices.map((c, i) => `<button data-q="${i}" class="${done && i === q.answer ? 'right' : done && i === q.picked ? 'wrong' : ''}" ${done ? 'disabled' : ''}>${esc(label(c))}</button>`).join('')}</div>
    ${res}${done ? '' : '<button id="quiz-skip">略過</button>'}`;
}
