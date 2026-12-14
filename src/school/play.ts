/**
 * 玩家這一側的樂趣：貼紙簿、星星、稱讚、請點心、每日小考驗、生日、秩序比賽。
 * 這些都不改變學生原本的個性，只是讓「觀察」有目標、有回饋。
 */
import type { School, LogEntry } from './world';
import { note, scene, addRel } from './social';
import { MENU_ALL } from './routines';
import { onPraise } from './growth';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Meta {
  stars: number;
  /** 貼紙 id → 拿到的那一天 */
  stickers: Record<string, number>;
  /** 各種累計次數 */
  n: Record<string, number>;
  /** 每位學生被稱讚的次數 */
  praise: Record<string, number>;
  /** 今天已經稱讚過的人 */
  praisedToday: string[];
  /** 生日用的亂數種子 */
  bseed: number;
  quizOff?: boolean;
  mission?: Mission;
  /** 這週稱讚過的人 */
  praisedWeek?: string[];
}

export interface Mission { week: number; kind: 'order' | 'score' | 'peace' | 'praise'; kid?: string; n?: number; done?: boolean }

export const newMeta = (seed: number): Meta => ({ stars: 3, stickers: {}, n: {}, praise: {}, praisedToday: [], bseed: seed >>> 0 });

// ---------- 貼紙簿 ----------
export interface StickerDef { id: string; name: string; hint: string; icon: string; group: string; re?: RegExp; type?: string }

export const STICKERS: StickerDef[] = [
  // 觀察
  { id: 'day1', group: '觀察', name: '第一天', hint: '觀察完一整天', icon: 'sun', re: /放學了。|週末到了/ },
  { id: 'late', group: '觀察', name: '遲到大王', hint: '看到有人上學遲到', icon: 'excl', re: /才到學校/ },
  { id: 'hw', group: '觀察', name: '作業呢？', hint: '有人沒交作業', icon: 'question', re: /沒有交作業/ },
  { id: 'scold3', group: '觀察', name: '老師生氣了', hint: '有人一天被罵三次', icon: 'anger', re: /被老師罵第三次/ },
  { id: 'tag', group: '觀察', name: '鬼抓人', hint: '看到同學玩鬼抓人', icon: 'sparkle', re: /一起玩鬼抓人/ },
  { id: 'hide', group: '觀察', name: '躲得太好了', hint: '有人玩鬼抓人躲到忘記上課', icon: 'dots', re: /躲在廁所/ },
  { id: 'fight', group: '觀察', name: '小小衝突', hint: '看到同學吵架', icon: 'anger', type: 'fight' },
  { id: 'special', group: '觀察', name: '適可而止！', hint: '有人搗蛋過頭，被教訓了', icon: 'hammer', type: 'special' },
  { id: 'gossip', group: '觀察', name: '八卦傳千里', hint: '一件事傳遍全班', icon: 'mail', type: 'gossip' },
  { id: 'rowdy', group: '觀察', name: '全班起鬨', hint: '上課時全班一起起鬨', icon: 'notes', re: /起鬨/ },
  { id: 'screen', group: '觀察', name: '切螢幕！', hint: '資訊課老師切了螢幕', icon: 'shout', re: /切了螢幕/ },
  { id: 'exp', group: '觀察', name: '小小科學家', hint: '自然課分組做實驗', icon: 'sparkle', re: /分組做實驗/ },
  { id: 'lecture', group: '觀察', name: '視聽教室', hint: '全班去聽講座', icon: 'music', re: /講座/ },
  { id: 'sci', group: '觀察', name: '午餐會', hint: '有人去自然教室吃午餐', icon: 'heart', re: /自然教室跟自然老師/ },
  { id: 'sneak', group: '觀察', name: '老師去哪了？', hint: '導師偷偷溜出學校', icon: 'question', re: /偷偷溜出學校/ },
  { id: 'caught', group: '觀察', name: '被發現了', hint: '校長發現導師不在', icon: 'excl', re: /校長巡堂時發現/ },
  { id: 'assembly', group: '觀察', name: '校長講好久', hint: '朝會拖到上課時間', icon: 'zzz', re: /朝會校長講太久/ },
  { id: 'good', group: '觀察', name: '好成績', hint: '有人考試考得很好', icon: 'sparkle', re: /考了 \d+ 分！/ },
  { id: 's100', group: '觀察', name: '一百分', hint: '有人考一百分', icon: 'sun', re: /考了 100 分/ },
  { id: 'exam', group: '觀察', name: '段考結束', hint: '考完一次期中考或期末考', icon: 'notes', re: /(期中考|期末考)結束/ },
  // 特別的日子
  { id: 'rain', group: '特別的日子', name: '下雨天', hint: '遇到下雨天', icon: 'drop', re: /今天下雨/ },
  { id: 'roach', group: '特別的日子', name: '蟑螂大騷動', hint: '教室出現不速之客', icon: 'roach', re: /蟑螂/ },
  { id: 'pigeon', group: '特別的日子', name: '鴿子來了', hint: '操場飛來一群客人', icon: 'pigeon', re: /鴿子飛進/ },
  { id: 'blackout', group: '特別的日子', name: '停電了', hint: '上課到一半停電', icon: 'moon', re: /停電/ },
  { id: 'drill', group: '特別的日子', name: '地震演練', hint: '全校疏散到操場', icon: 'excl', re: /地震演練/ },
  { id: 'bday', group: '特別的日子', name: '生日快樂', hint: '遇到同學生日', icon: 'gift', re: /的生日！/ },
  { id: 'parents', group: '特別的日子', name: '班親會', hint: '家長來到教室', icon: 'mail', re: /班親會/ },
  { id: 'sports', group: '特別的日子', name: '運動會', hint: '參加運動會', icon: 'ball_soccer', re: /今天是運動會/ },
  { id: 'tug', group: '特別的日子', name: '拔河冠軍', hint: '拔河比賽贏了', icon: 'sparkle', re: /拔河比賽，六丙贏了/ },
  { id: 'trip', group: '特別的日子', name: '校外教學', hint: '全班出去玩', icon: 'sun', re: /出發去/ },
  { id: 'halloween', group: '特別的日子', name: '萬聖節', hint: '大家都變裝了', icon: 'moon', re: /今天是萬聖節/ },
  { id: 'xmas', group: '特別的日子', name: '聖誕節', hint: '交換禮物', icon: 'gift', re: /聖誕節交換禮物/ },
  { id: 'order1', group: '特別的日子', name: '秩序第一名', hint: '秩序比賽贏過甲班和乙班', icon: 'heart', re: /秩序比賽第 1 名/ },
  // 我做的事
  { id: 'name1', group: '我做的事', name: '你的名字', hint: '幫一位學生取名字', icon: 'notes', type: 'rename' },
  { id: 'nameAll', group: '我做的事', name: '全班點名', hint: '幫全班 20 個人都取名字', icon: 'heart' },
  { id: 'look', group: '我做的事', name: '造型師', hint: '幫學生換造型', icon: 'sparkle' },
  { id: 'grab', group: '我做的事', name: '神秘的力量', hint: '把一位學生抓起來', icon: 'excl' },
  { id: 'item', group: '我做的事', name: '掉在地上的東西', hint: '放下一個道具', icon: 'gift' },
  { id: 'item4', group: '我做的事', name: '道具收藏家', hint: '四種道具都放過', icon: 'gift' },
  { id: 'obey', group: '我做的事', name: '聽話的孩子', hint: '下指示而且學生答應了', icon: 'blush' },
  { id: 'praise', group: '我做的事', name: '你好棒', hint: '用星星稱讚一位學生', icon: 'heart' },
  { id: 'praise20', group: '我做的事', name: '鼓勵大師', hint: '稱讚學生 20 次', icon: 'heart' },
  { id: 'treat', group: '我做的事', name: '請客', hint: '請全班吃點心', icon: 'gift' },
  { id: 'quiz', group: '我做的事', name: '有在看喔', hint: '答對一次每日小考驗', icon: 'question' },
  { id: 'quiz10', group: '我做的事', name: '名偵探', hint: '答對 10 次每日小考驗', icon: 'question' },
  { id: 'photo', group: '我做的事', name: '攝影師', hint: '拍一張照片', icon: 'sun' },
  { id: 'grow1', group: '我做的事', name: '有一點點改變', hint: '陪一位學生，直到他開始改變', icon: 'heart', re: /（有一點點改變）/ },
  { id: 'grow3', group: '我做的事', name: '進步很多', hint: '讓一位學生進步很多', icon: 'sparkle', re: /（進步很多）/ },
  { id: 'grow4', group: '我做的事', name: '脫胎換骨', hint: '讓一位學生脫胎換骨', icon: 'sun', re: /（脫胎換骨）/ },
  { id: 'coach', group: '我做的事', name: '提醒有用！', hint: '提醒讀書後，他真的考得比較好', icon: 'notes', re: /被提醒認真讀書之後/ },
  { id: 'ontime', group: '我做的事', name: '準時到校', hint: '讓愛遲到的人準時到校', icon: 'sun', re: /準時到校/ },
  { id: 'mission', group: '我做的事', name: '任務達成', hint: '完成一次本週任務', icon: 'sparkle' },
  { id: 'mission5', group: '我做的事', name: '任務達人', hint: '完成 5 次本週任務', icon: 'sparkle' },
  { id: 'week1', group: '我做的事', name: '第一份週報', hint: '看完整整一週', icon: 'mail' },
  { id: 'sem', group: '我做的事', name: '一個學期', hint: '陪全班過完一個學期', icon: 'sun' },
];
const BY_ID = new Map(STICKERS.map((s) => [s.id, s]));

/** 發貼紙（已經有就不會再發）。每張貼紙附一顆星星 */
export function award(w: School, id: string) {
  const m = w.meta;
  if (m.stickers[id] !== undefined || !BY_ID.has(id)) return;
  m.stickers[id] = w.day;
  m.stars += 1;
  w.onSticker?.(BY_ID.get(id)!);
}

/** 累計次數，達標就發貼紙 */
export function count(w: School, key: string, n = 1): number {
  const m = w.meta;
  m.n[key] = (m.n[key] ?? 0) + n;
  return m.n[key];
}

export function onLogMeta(w: School, e: LogEntry) {
  for (const s of STICKERS) {
    if (w.meta.stickers[s.id] !== undefined) continue;
    if (s.type ? s.type === e.type : s.re ? s.re.test(e.text) : false) award(w, s.id);
  }
  if (e.type === 'rename' && w.kids.every((k) => k.name)) award(w, 'nameAll');
}

// ---------- 稱讚、請點心 ----------
const THANKS = ['嘿嘿，謝謝！', '咦？有人稱讚我？', '我會繼續加油！', '好開心！', '（偷偷笑）'];
const THANKS_BY: Record<string, string[]> = { '10': ['……謝謝。'], '20': ['……謝謝。'], '01': ['耶——！我最棒！'], '09': ['造孽啊，居然被稱讚了。'], '11': ['謝謝，我會保持。'], '13': ['謝謝，我會保持。'] };

/** 回傳失敗原因；成功回傳 null */
export function praise(w: School, no: string): string | null {
  const k = w.kid(no);
  const m = w.meta;
  if (!k || !k.present || k.state !== 'normal') return '現在沒辦法稱讚他';
  if (m.praisedToday.includes(no)) return '今天已經稱讚過他了，明天再來';
  if (m.stars < 1) return '星星不夠了（收集貼紙、答對小考驗可以拿到星星）';
  m.stars -= 1;
  m.praisedToday.push(no);
  m.praise[no] = (m.praise[no] ?? 0) + 1;
  k.mood = clamp(k.mood + 14, 0, 100);
  k.focus = clamp(k.focus + 0.15, 0, 1);
  k.anger = Math.max(0, k.anger - 20);
  w.sayText(k, w.rng.pick(THANKS_BY[no] ?? THANKS), 3);
  w.fx('heart', k.x, k.y - 1.2);
  note(k, '今天好像有人偷偷稱讚我，心情變得很好。', 1.6);
  onPraise(w, k);
  award(w, 'praise');
  count(w, 'praiseWeek');
  if (!(m.praisedWeek ??= []).includes(no)) m.praisedWeek.push(no);
  if (count(w, 'praise') >= 20) award(w, 'praise20');
  return null;
}

export const TREAT_COST = 5;
const TREATS = ['紅豆餅', '雞蛋糕', '布丁', '小餅乾', '仙草凍', '水果'];
export function treat(w: School): string | null {
  const m = w.meta;
  const st = w.seg?.type;
  if (w.night || w.tripOut || w.test || (st !== 'break' && st !== 'lunch')) return '下課或午餐時間才能請點心';
  if (m.stars < TREAT_COST) return `要 ${TREAT_COST} 顆星星才能請全班吃點心`;
  m.stars -= TREAT_COST;
  const food = w.rng.pick(TREATS);
  const here = w.kids.filter((k) => k.present && k.state === 'normal');
  here.forEach((k, i) => {
    k.mood = clamp(k.mood + 10, 0, 100);
    k.satiety = clamp(k.satiety + 12, 0, 100);
    note(k, `今天有神秘的好心人請全班吃${food}！`, 1.8);
    if (i % 2 === 0) w.later.push({ at: w.clock + 0.5 + i * 0.25, fn: () => { if (k.present) { w.sayText(k, w.rng.pick([`耶！${food}！`, '是誰請的？', '好好吃～', '謝謝好心人！']), 3); w.fx('gift', k.x, k.y - 1.2); } } });
  });
  w.addLog('event', [], `有神秘的好心人請全班吃${food}，大家都好開心。`);
  scene(w, `神秘的好心人請全班吃${food}`, 2, []);
  award(w, 'treat');
  return null;
}

// ---------- 每日小考驗 ----------
export interface Quiz {
  q: string;
  /** who：選項是座號；text：選項是文字 */
  kind: 'who' | 'text';
  choices: string[];
  answer: number;
  picked?: number;
}

const QUIZ_TYPES = new Set(['growth', 'scold', 'late', 'homework', 'score', 'fight', 'cry', 'item', 'nap', 'discipline', 'special', 'test']);

export function makeQuiz(w: School): Quiz | undefined {
  if (w.meta.quizOff) return undefined;
  const r = w.rng;
  const today = w.log.filter((e) => e.day === w.day);
  const cands: { q: string; right: string[]; no: string; avoid: string[] }[] = [];
  for (const e of today) {
    if (!QUIZ_TYPES.has(e.type) || !e.actors.length) continue;
    const k = w.kid(e.actors[0]);
    if (!k) continue;
    const nm = w.callName(k);
    if (!e.text.startsWith(nm)) continue;
    const rest = e.text.slice(nm.length);
    // 同一句話今天也發生在別人身上的話，那些人不能當錯的選項
    const same = today.filter((x) => { const o = w.kid(x.actors[0]); return o && x.text === w.callName(o) + rest; }).map((x) => x.actors[0]);
    cands.push({ q: `今天是誰？\n「＿＿${rest}」`, right: same, no: k.no, avoid: [...same, ...e.actors] });
  }
  if (cands.length && r.chance(0.8)) {
    const c = r.pick(cands);
    const wrong = r.shuffle(w.kids.filter((k) => !c.avoid.includes(k.no)).map((k) => k.no)).slice(0, 2);
    if (wrong.length === 2) {
      const choices = r.shuffle([c.no, ...wrong]);
      return { q: c.q, kind: 'who', choices, answer: choices.indexOf(c.no) };
    }
  }
  if (w.menu?.length) {
    const yes = r.pick(w.menu);
    const no = r.shuffle(MENU_ALL.filter((d) => !w.menu!.includes(d))).slice(0, 2);
    const choices = r.shuffle([yes, ...no]);
    return { q: '今天的午餐有哪一道菜？', kind: 'text', choices, answer: choices.indexOf(yes) };
  }
  return undefined;
}

/** 玩家作答。回傳有沒有答對 */
export function answerQuiz(w: School, i: number): boolean {
  const q = w.quiz;
  if (!q || q.picked !== undefined) return false;
  q.picked = i;
  if (i !== q.answer) return false;
  w.meta.stars += 1;
  award(w, 'quiz');
  if (count(w, 'quiz') >= 10) award(w, 'quiz10');
  return true;
}

// ---------- 生日 ----------
/** 每個人在學期裡的生日（第幾個上課日，0～99） */
export function birthdayOf(w: School, no: string): number {
  let h = (w.meta.bseed ^ (Number(no) * 2654435761)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return 3 + (h % 94);
}

export function dayStart(w: School) {
  w.meta.praisedToday = [];
  w.quiz = undefined;
  w.birthday = undefined;
  newMission(w);
  if (w.special) return;
  const semDay = w.day % 100;
  const b = w.kids.find((k) => birthdayOf(w, k.no) === semDay);
  if (!b) return;
  w.birthday = b.no;
  if (w.log.some((e) => e.day === w.day && e.text.includes('的生日！'))) return;
  w.addLog('event', [b.no], `今天是 ${w.callName(b)} 的生日！`);
  note(b, '今天是我的生日！', 2.5);
}

const BDAY_LINES = ['生日快樂！', '生日快樂～', '祝你生日快樂！', '要請客喔！', '又長大一歲了！'];
/** 午餐時間全班幫壽星慶生 */
export function birthdayParty(w: School) {
  const b = w.kid(w.birthday);
  if (!b) return;
  w.later.push({ at: w.clock + 25, fn: () => {
    if (!b.present || w.seg?.type !== 'lunch') return;
    const near = w.kids.filter((k) => k !== b && k.present && k.state === 'normal');
    w.sayText(w.teacher, `今天是${w.callName(b)}生日，大家一起祝他生日快樂！`, 4);
    near.forEach((k, i) => w.later.push({ at: w.clock + 1.5 + (i % 6) * 0.4, fn: () => {
      if (!k.present) return;
      if (i % 2 === 0) w.sayText(k, w.rng.pick(BDAY_LINES), 3);
      w.fx(i % 3 === 0 ? 'music' : 'gift', k.x, k.y - 1.2);
      addRel(b, k, 0.02);
    } }));
    w.later.push({ at: w.clock + 5, fn: () => { if (b.present) { w.sayText(b, w.rng.pick(['謝謝大家！', '嘿嘿，謝謝～', '好開心！']), 4); w.fx('heart', b.x, b.y - 1.2, true); } } });
    b.mood = clamp(b.mood + 25, 0, 100);
    note(b, '全班一起幫我唱生日快樂歌，好開心！', 3);
    scene(w, `全班一起幫 ${w.callName(b)} 慶生`, 2.2, [b.no]);
  } });
}

// ---------- 秩序比賽 ----------
const ORDER_BASE = 60;
/** 每週和六甲、六乙比秩序。回傳 [六丙分數, 六甲, 六乙, 名次] */
export function orderContest(w: School): { me: number; a: number; b: number; rank: number } {
  let bad = 0;
  for (const k of w.kids) bad += (k.wk?.mischief ?? 0) * 0.05 + (k.wk?.scolded ?? 0) * 0.1 + (k.wk?.fights ?? 0) * 0.3 + (k.wk?.late ?? 0) * 0.3;
  // 平常的一週大約扣 60 分左右；多稱讚、少吵架就會贏
  const me = Math.round(clamp(84 - (bad - ORDER_BASE) + (w.meta.n.praiseWeek ?? 0) * 0.8, 40, 99));
  const a = Math.round(w.rng.range(72, 88));
  const b = Math.round(w.rng.range(70, 90));
  const rank = 1 + (a > me ? 1 : 0) + (b > me ? 1 : 0);
  w.meta.n.praiseWeek = 0;
  return { me, a, b, rank };
}

// ---------- 本週任務 ----------
const PEACE_MAX = 20;
const PRAISE_N = 6;
function newMission(w: School) {
  const m = w.meta;
  if (m.mission?.week === w.week) return;
  const r = w.rng;
  m.praisedWeek = [];
  const kinds: Mission['kind'][] = w.semWeek >= 2 ? ['order', 'score', 'score', 'peace', 'praise'] : ['order', 'peace', 'praise'];
  let kind = r.pick(kinds);
  if (kind === m.mission?.kind) kind = r.pick(kinds);
  const mi: Mission = { week: w.week, kind };
  if (kind === 'score') {
    const k = r.pick(w.kids);
    const all = Object.values(k.grades).flat().slice(-8);
    const avg = all.length ? all.reduce((s2, g) => s2 + g.score, 0) / all.length : 62;
    mi.kid = k.no;
    mi.n = clamp(Math.ceil((avg + 6) / 5) * 5, 60, 95);
  }
  m.mission = mi;
  w.addLog('world', [], `本週任務：${missionText(w)}`);
}

export function missionText(w: School): string {
  const mi = w.meta.mission;
  if (!mi) return '';
  const k = w.kid(mi.kid);
  switch (mi.kind) {
    case 'order': return '秩序比賽拿到第一名（多稱讚、勸大家不要吵架）';
    case 'score': return `讓 ${k ? w.callName(k) : ''} 這週有一科考到 ${mi.n} 分以上（可以請他認真讀書）`;
    case 'peace': return `這週全班吵架不超過 ${PEACE_MAX} 次`;
    case 'praise': return `這週稱讚 ${PRAISE_N} 位不同的同學`;
  }
}

/** 目前進度的文字 */
export function missionProgress(w: School): string {
  const mi = w.meta.mission;
  if (!mi) return '';
  const weekStart = w.day - w.weekday;
  switch (mi.kind) {
    case 'order': return '星期五放學後公布';
    case 'score': { const k = w.kid(mi.kid); const best = Math.max(0, ...Object.values(k?.grades ?? {}).flat().filter((g) => g.day >= weekStart).map((g) => g.score)); return best ? `這週最高 ${best} 分` : '這週還沒有考試'; }
    case 'peace': return `目前吵了 ${Math.round(w.kids.reduce((s2, k) => s2 + (k.wk?.fights ?? 0), 0) / 2)} 次`;
    case 'praise': return `目前 ${w.meta.praisedWeek?.length ?? 0} 位`;
  }
}

/** 週五結算（要在每週統計歸零之前呼叫）。rank 是秩序比賽名次 */
export function settleMission(w: School, rank: number): { text: string; ok: boolean } | undefined {
  const mi = w.meta.mission;
  if (!mi || mi.week !== w.week || mi.done !== undefined) return undefined;
  const weekStart = w.day - w.weekday;
  let ok = false;
  if (mi.kind === 'order') ok = rank === 1;
  if (mi.kind === 'score') ok = Object.values(w.kid(mi.kid)?.grades ?? {}).flat().some((g) => g.day >= weekStart && g.score >= (mi.n ?? 100));
  if (mi.kind === 'peace') ok = w.kids.reduce((s2, k) => s2 + (k.wk?.fights ?? 0), 0) / 2 <= PEACE_MAX;
  if (mi.kind === 'praise') ok = (w.meta.praisedWeek?.length ?? 0) >= PRAISE_N;
  mi.done = ok;
  const text = missionText(w);
  if (ok) { w.meta.stars += 3; award(w, 'mission'); if (count(w, 'mission') >= 5) award(w, 'mission5'); }
  return { text, ok };
}
