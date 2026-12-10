/**
 * 人際關係會隨事件改變、八卦會傳開、每天的小日記、每週的統計。
 * 這些都掛在 School 上，存檔時跟著學生一起存。
 */
import type { School, Kid } from './world';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------- 好感度 ----------
/** a 對 b 的好感變化（-1～1 累積在 a.rel[b]） */
export function addRel(a: Kid, b: Kid, d: number) {
  if (a === b) return;
  a.rel ??= {};
  a.rel[b.no] = clamp((a.rel[b.no] ?? 0) + d, -1, 1);
}
/** 雙方一起加減 */
export function addRel2(a: Kid, b: Kid, d: number, d2 = d) { addRel(a, b, d); addRel(b, a, d2); }

// ---------- 每週統計 ----------
export type StatKey = 'mischief' | 'scolded' | 'fights' | 'chats' | 'cared' | 'gossip' | 'late' | 'helped';
export function stat(k: Kid, key: StatKey, n = 1) {
  k.wk ??= {};
  k.wk[key] = (k.wk[key] ?? 0) + n;
}

/** 本週名場面候選：分數越高越精彩 */
export function scene(w: School, text: string, score: number, actors: string[] = []) {
  w.scenes.push({ text, score: score + w.rng.next() * 0.5, actors, day: w.day });
  if (w.scenes.length > 60) w.scenes.shift();
}

// ---------- 小日記 ----------
/** 記下今天發生在 k 身上的事（第一人稱），晚上寫成日記 */
export function note(k: Kid, text: string, weight = 1) {
  k.today ??= [];
  if (k.today.some((n) => n.t === text)) return;
  k.today.push({ t: text, w: weight });
}

const MOOD_END: [number, string[]][] = [
  [80, ['今天超開心的！', '今天是很棒的一天。', '希望明天也這麼好玩。']],
  [60, ['今天還不錯。', '普普通通的一天。', '明天也要加油。']],
  [40, ['今天有點累。', '今天沒什麼特別的。', '好想放假……']],
  [0, ['今天好煩……', '不想再想今天的事了。', '希望明天會好一點。']],
];

/** 每個人自己的日記口吻 */
const FLAVOR: Record<string, string[]> = {
  '03': ['回家要玩時之笛！', '今天又抓到新的寶可夢。'],
  '09': ['造孽啊。', '今天又想到一個好問題：魚會不會口渴？'],
  '15': ['今天也有去找蘇欣扉。', '晚餐想吃薯條配二十包番茄醬。', '好想念御德老師。'],
  '16': ['好想吃阿亮香雞排。', '社會老師今天也很好。'],
  '12': ['今天中午又去 17 號那邊吃飯。', '午休睡地上很舒服。'],
  '07': ['今天也有提醒大家抬餐桶。'],
  '06': ['補習班作業好多……'],
  '11': ['今天的廣播很順利。'],
  '13': ['今天的廣播很順利。'],
  '17': ['好想打手球。'],
};

export function writeDiaries(w: School) {
  const r = w.rng;
  for (const k of w.kids) {
    const notes = (k.today ?? []).sort((a, b) => b.w - a.w).slice(0, 3);
    k.today = [];
    if (!notes.length && !r.chance(0.5)) continue;
    const parts = notes.map((n) => n.t);
    if (FLAVOR[k.no] && r.chance(0.4)) parts.push(r.pick(FLAVOR[k.no]));
    const end = MOOD_END.find(([m]) => k.mood >= m)![1];
    parts.push(r.pick(end));
    k.diary ??= [];
    k.diary.push({ day: w.day, text: parts.join('') });
    if (k.diary.length > 40) k.diary.shift();
  }
}

// ---------- 八卦 ----------
export interface Gossip { id: number; text: string; about: string[]; day: number; known: string[]; done?: boolean; juicy?: boolean }

/** 有新八卦：一開始只有在場的人知道 */
export function newGossip(w: School, text: string, about: string[], witnesses: string[], juicy = true) {
  const g: Gossip = { id: ++w.gossipSeq, text, about, day: w.day, known: [...new Set([...witnesses, ...about])], juicy };
  w.gossip.push(g);
  if (w.gossip.length > 30) w.gossip.shift();
  return g;
}

/** 聊天時偷偷講八卦。成功講出口就回傳 true */
export function tryGossip(w: School, a: Kid, b: Kid): boolean {
  const r = w.rng;
  const fresh = w.gossip.filter((g) => !g.done && w.day - g.day <= 4 && g.known.includes(a.no) && !g.known.includes(b.no) && !g.about.includes(b.no));
  if (!fresh.length || !r.chance(0.45)) return false;
  const g = r.pick(fresh);
  const name = (no: string) => { const k = w.kid(no); return k ? w.callName(k) : no + '號'; };
  const text = g.text.replace(/\{(\d\d)\}/g, (_, no) => name(no));
  w.sayText(a, `你知道嗎？${text}`, 4);
  const friendOfSubject = g.about.some((no) => (w.liking(b.no, no) ?? 0) > 0.5);
  const reply = friendOfSubject ? r.pick(['你不要亂講啦！', '真的假的？我去問他。']) : r.pick(['真的假的！', '蛤？！', '我早就聽說了。', '哇，好扯喔。']);
  w.later.push({ at: w.clock + 2, fn: () => { if (b.present) w.sayText(b, reply, 3.5); } });
  g.known.push(b.no);
  stat(a, 'gossip');
  // 講別人壞話，被講的人的朋友會不太開心
  if (friendOfSubject) addRel(b, a, -0.04);
  else addRel2(a, b, 0.02);
  for (const no of g.about) { const s = w.kid(no); if (s) addRel(b, s, -0.015); }
  note(b, `聽說${text.replace(/[。！]+$/, '')}。`, 0.6);
  if (g.known.length >= 12) {
    g.done = true;
    if (g.juicy) w.addLog('gossip', g.about, `「${text.replace(/。$/, '')}」這件事，已經傳遍全班了。`);
    for (const no of g.about) { const s = w.kid(no); if (s) note(s, '大家好像都在講我的事，好煩。', 1.5); }
  }
  return true;
}
