import { app } from '../app';
import type { Kid, Look } from '../school/world';

/** 樣貌編輯器：膚色、眼睛、髮型與髮色、服裝與顏色、配件 */

type Layer = 'body' | 'eyes' | 'hair' | 'outfit' | 'acc';
interface Group { key: string; files: string[] }

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const imgCache = new Map<string, HTMLImageElement>();
const colorCache = new Map<string, string>();

function groups(layer: Layer): Group[] {
  const files = app.manifest.char[layer];
  const map = new Map<string, string[]>();
  for (const f of files) {
    const base = f.split('/').pop()!.replace('.png', '');
    // 髮型、服裝、配件最後一段是顏色編號；膚色和眼睛每個檔案就是一種
    const key = layer === 'body' || layer === 'eyes' ? base : base.replace(/_\d+$/, '');
    (map.get(key) ?? map.set(key, []).get(key)!).push(f);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, fs]) => ({ key, files: fs.sort() }));
}

function load(file: string): Promise<HTMLImageElement> {
  const hit = imgCache.get(file);
  if (hit?.complete) return Promise.resolve(hit);
  return new Promise((res) => {
    const im = hit ?? new Image();
    im.onload = () => res(im);
    if (!hit) { im.src = 'assets/' + file; imgCache.set(file, im); }
  });
}

/** 取一個顏色代表這個檔案（正面第一格的平均色），給色票用 */
async function swatch(file: string): Promise<string> {
  const hit = colorCache.get(file);
  if (hit) return hit;
  const im = await load(file);
  const c = document.createElement('canvas');
  c.width = 64; c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(im, 0, 0, 64, 32, 0, 0, 64, 32);
  const d = ctx.getImageData(0, 0, 64, 32).data;
  // 取亮度在中上段的像素平均，避開深色描邊
  const px: [number, number, number, number][] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) px.push([d[i], d[i + 1], d[i + 2], d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11]);
  px.sort((p, q) => p[3] - q[3]);
  const mid = px.slice(Math.floor(px.length * 0.4), Math.floor(px.length * 0.9));
  const avg = (j: number) => Math.round(mid.reduce((s, p) => s + p[j], 0) / Math.max(1, mid.length));
  const col = mid.length ? `rgb(${avg(0)},${avg(1)},${avg(2)})` : '#888';
  colorCache.set(file, col);
  return col;
}

const LAYERS: [Layer, string][] = [['body', '膚色'], ['eyes', '眼睛'], ['hair', '髮型'], ['outfit', '服裝'], ['acc', '配件']];

let current: Kid | null = null;
let original: Look | null = null;
let draft: Look | null = null;

export function openLooks(k: Kid) {
  current = k;
  original = { ...k.look };
  draft = { ...k.look };
  let box = document.getElementById('looks');
  if (!box) {
    box = document.createElement('div');
    box.id = 'looks';
    box.className = 'modal';
    document.getElementById('ui')!.appendChild(box);
    box.addEventListener('click', onClick);
  }
  box.hidden = false;
  render();
}

function apply() {
  if (current && draft) app.world.setLook(current.no, draft);
}

function render() {
  const box = $('#looks');
  if (!current || !draft) return;
  const rows = LAYERS.map(([layer, label]) => {
    const gs = groups(layer);
    const file = draft![layer];
    const gi = file ? gs.findIndex((g) => g.files.includes(file)) : -1;
    const g = gs[gi];
    const pos = layer === 'acc' ? (gi < 0 ? '無' : `${gi + 1}/${gs.length}`) : `${gi + 1}/${gs.length}`;
    const colors = g && g.files.length > 1 ? `<div class="sw">${g.files.map((f, i) => `<button data-layer="${layer}" data-file="${f}" class="${f === file ? 'on' : ''}" title="顏色 ${i + 1}"><i data-sw="${f}"></i></button>`).join('')}</div>` : '';
    return `<div class="lrow"><span>${label}</span><button data-step="-1" data-layer="${layer}">◀</button><b>${pos}</b><button data-step="1" data-layer="${layer}">▶</button>${colors}</div>`;
  }).join('');
  box.innerHTML = `
    <header><h3>編輯樣貌：${current.name ?? current.no + '號'}</h3><button data-act="cancel">✕</button></header>
    <canvas id="look-prev" width="256" height="128"></canvas>
    <div class="lrows">${rows}</div>
    <footer><button data-act="random">🎲 隨機</button><span></span><button data-act="cancel">取消</button><button data-act="ok" class="on">完成</button></footer>`;
  box.querySelectorAll<HTMLElement>('[data-sw]').forEach((el) => { swatch(el.dataset.sw!).then((c) => (el.style.background = c)); });
  drawPreview();
}

async function drawPreview() {
  const look = draft!;
  const files = (['body', 'eyes', 'outfit', 'hair', 'acc'] as Layer[]).map((l) => look[l]).filter((f): f is string => !!f);
  const ims = await Promise.all(files.map(load));
  const c = document.getElementById('look-prev') as HTMLCanvasElement | null;
  if (!c || draft !== look) return;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, c.width, c.height);
  // 正面、右、背面、左
  [3, 0, 1, 2].forEach((col, i) => { for (const im of ims) ctx.drawImage(im, col * 16, 0, 16, 32, i * 64, 0, 64, 128); });
}

function step(layer: Layer, dir: number) {
  const gs = groups(layer);
  const file = draft![layer];
  let gi = file ? gs.findIndex((g) => g.files.includes(file)) : -1;
  const ci = file && gi >= 0 ? gs[gi].files.indexOf(file) : 0;
  if (layer === 'acc') {
    // 配件多一個「無」
    gi = gi + dir;
    if (gi < -1) gi = gs.length - 1;
    if (gi >= gs.length) gi = -1;
    draft!.acc = gi < 0 ? undefined : gs[gi].files[Math.min(ci, gs[gi].files.length - 1)];
  } else {
    gi = (gi + dir + gs.length) % gs.length;
    draft![layer] = gs[gi].files[Math.min(ci, gs[gi].files.length - 1)];
  }
}

function randomize() {
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  for (const [layer] of LAYERS) {
    const gs = groups(layer);
    if (layer === 'acc') { draft!.acc = Math.random() < 0.3 ? pick(pick(gs).files) : undefined; continue; }
    draft![layer] = pick(pick(gs).files);
  }
}

function onClick(e: Event) {
  const t = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!t || !draft) return;
  const act = t.dataset.act;
  if (act === 'cancel') { if (current && original) app.world.setLook(current.no, original); close(); return; }
  if (act === 'ok') { apply(); close(); return; }
  if (act === 'random') randomize();
  else if (t.dataset.step) step(t.dataset.layer as Layer, Number(t.dataset.step));
  else if (t.dataset.file) draft[t.dataset.layer as Layer] = t.dataset.file;
  apply();
  render();
}

function close() {
  $('#looks').hidden = true;
  current = null; original = null; draft = null;
  app.emit('looks');
}
