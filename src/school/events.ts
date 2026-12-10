/**
 * 特別的日子（運動會、校外教學、班親會、萬聖節、聖誕節）、
 * 隨機小事件（蟑螂、停電、地震演練、小狗、下雨）、分組實驗。
 */
import type { School, Kid, Agent } from './world';
import type { Segment } from './schedule';
import type { Pt } from '../sim/path';
import { isWalkable } from './map';
import { addRel, addRel2, note, newGossip, scene, stat } from './social';
import { MIDTERM_WEEK } from './schedule';

export type SpecialKind = 'sports' | 'trip' | 'parents' | 'halloween' | 'xmas';
export interface Critter { id: number; kind: 'roach' | 'dog'; x: number; y: number; tx: number; ty: number; until: number; bounds: { x0: number; y0: number; x1: number; y1: number } }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const SPECIAL_NAME: Record<SpecialKind, string> = { sports: '🏃 運動會', trip: '🚌 校外教學', parents: '👪 班親會', halloween: '🎃 萬聖節', xmas: '🎄 聖誕節' };
export const COSTUMES = ['🎃', '👻', '🧛', '🧙', '🦇', '💀', '🐱', '🧟'];
const TRIP_PLACES = ['科學教育館', '動物園', '休閒農場', '美術館', '天文館', '自然科學博物館', '海洋館'];

// ---------- 行事曆 ----------
function semPlan(w: School) {
  if (w.plan?.sem === w.semester) return w.plan;
  const r = w.rng;
  const sports = MIDTERM_WEEK + r.int(2, 4);
  const weeks = [3, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 18].filter((x) => x !== sports);
  w.plan = { sem: w.semester, sportsWeek: sports, tripWeek: r.pick(weeks), tripDay: r.pick([0, 1, 3]) };
  return w.plan;
}

export function specialFor(w: School): SpecialKind | undefined {
  const p = semPlan(w);
  const sw = w.semWeek, wd = w.weekday, fall = w.semester % 2 === 1;
  if (sw === 4 && wd === 1) return 'parents';
  if (fall && sw === 9 && wd === 4) return 'halloween';
  if (fall && sw === 17 && wd === 3) return 'xmas';
  if (sw === p.sportsWeek && wd === 4) return 'sports';
  if (sw === p.tripWeek && wd === p.tripDay) return 'trip';
  return undefined;
}

/** 早上決定今天是什麼日子、天氣、會不會有小事件 */
export function planDay(w: School) {
  const r = w.rng;
  w.special = specialFor(w);
  w.weather = !w.special && r.chance(0.15) ? 'rain' : undefined;
  w.tripOut = false; w.tripPlace = undefined; w.blackoutUntil = 0; w.critters = [];
  w.sports = {};
  w.dayEvent = undefined;
  if (!w.special && r.chance(0.3)) {
    const kind = r.pick(['roach', 'blackout', 'drill', 'dog'] as const);
    w.dayEvent = { kind, period: kind === 'dog' ? r.int(1, 4) : r.int(2, 5), done: false };
  }
  if (w.special) w.addLog('world', [], `今天是${SPECIAL_NAME[w.special].slice(3)}！`);
  if (w.weather === 'rain') w.addLog('world', [], '今天下雨，下課不能去操場。');
  for (const k of w.kids) {
    if (w.special === 'halloween') note(k, `今天萬聖節，大家都變裝了！`, 1.5);
    if (w.special === 'xmas') note(k, '今天聖誕節，班上交換禮物。', 1);
    if (w.weather === 'rain') note(k, '今天下雨，下課不能去操場。', 0.4);
  }
}

// ---------- 各時段 ----------
/** 回傳 true 代表這個時段由特別活動接手 */
export function specialBefore(w: School, seg: Segment): boolean {
  const sp = w.special;
  if (sp === 'trip') return tripSegment(w, seg);
  if (sp === 'sports' && seg.type === 'class') { sportsSegment(w, seg); return true; }
  if (sp === 'xmas' && seg.type === 'class' && seg.period === 5) { giftExchange(w, seg); return true; }
  return false;
}

export function specialAfter(w: School, seg: Segment) {
  const r = w.rng;
  if (w.special === 'parents' && seg.type === 'leave') parentsNight(w, seg);
  if (w.special === 'halloween' && seg.type === 'class' && (seg.subject === '英語' || seg.subject === '國際')) {
    w.later.push({ at: w.clock + seg.real * 0.6, fn: () => {
      const t = w.lead;
      w.sayText(t, '今天是萬聖節！說 Trick or treat 就有糖果！', 4);
      w.later.push({ at: w.clock + 2.5, fn: () => { for (const k of w.kids) if (k.present && k.task?.kind === 'class' && r.chance(0.6)) w.sayText(k, r.pick(['Trick or treat!', 'Trick or treat～！', '我要糖果！']), 3); w.fx('cheer', t.x, t.y); } });
      for (const k of w.kids) if (k.present) k.mood = clamp(k.mood + 6, 0, 100);
    } });
  }
  if (w.weather === 'rain' && seg.type === 'class' && seg.subject === '體育') w.later.push({ at: w.clock + 6, fn: () => w.sayText(w.lead, '下雨了，體育課在教室上。', 3) });
  // 隨機小事件
  const ev = w.dayEvent;
  if (ev && !ev.done && seg.period === ev.period && ((ev.kind === 'dog') === (seg.type === 'break')) && (seg.type === 'class' || seg.type === 'break')) {
    if (ev.kind === 'roach' && w.lessonRoom !== 'home' && seg.type === 'class') return;
    ev.done = true;
    w.later.push({ at: w.clock + seg.real * r.range(0.25, 0.5), fn: () => runEvent(w, ev.kind) });
  }
}

// ---------- 運動會 ----------
const PROGRAM = ['開幕式', '100 公尺賽跑', '拔河比賽', '大隊接力', '手球表演賽', '閉幕式與頒獎', '回教室收拾'];

function field(w: School) { return w.map.soccer; }

/** 大家在操場排隊（開幕、閉幕、地震演練疏散） */
export function assemble(w: School, label: string) {
  const f = field(w);
  w.kids.filter((k) => k.present).forEach((k, i) => {
    const p = { x: f.x0 + 2.5 + (i % 5) * 1.3, y: f.y0 + 4 + Math.floor(i / 5) * 1.4 };
    w.setTask(k, { kind: 'line', label, dest: p, phase: 'go', until: Infinity, face: 1 });
  });
}

function cheerSpot(w: School, i: number): Pt {
  const f = field(w);
  const left = i % 2 === 0;
  return { x: left ? f.x0 - 1.2 : f.x1 + 1.2, y: f.y0 + 1 + ((i * 7) % 12) };
}

function cheerIdle(w: School) {
  return (k: Kid) => {
    const i = Number(k.no);
    w.setTask(k, { kind: 'cheer', label: '在場邊加油', dest: cheerSpot(w, i), phase: 'go', until: Infinity, face: i % 2 === 0 ? 0 : 2 });
    return true;
  };
}

function pe(w: School): Agent { const t = w.staff.find((x) => x.id === 'T:體育'); if (t && !t.present) { t.present = true; t.x = w.map.office.x; t.y = w.map.office.y; } return t ?? w.teacher; }
function principal(w: School): Agent | undefined { const p = w.staff.find((x) => x.id === 'T:校長'); if (p && !p.present) { p.present = true; p.x = w.map.office.x; p.y = w.map.office.y; } return p; }

function sportsSegment(w: School, seg: Segment) {
  const r = w.rng;
  const period = seg.period ?? 1;
  const f = field(w);
  const title = PROGRAM[Math.min(period, PROGRAM.length) - 1];
  w.programLabel = `運動會：${title}`;
  const T = pe(w);
  w.teacherTo({ x: (f.x0 + f.x1) / 2, y: f.y0 - 0.6 }, '主持運動會', T);
  w.teacherTo({ x: f.x0 - 2, y: f.y0 + 2 }, '帶學生參加運動會');
  w.idleTask = cheerIdle(w);
  const cheer = () => { for (const k of w.kids) if (k.present && k.task?.kind === 'cheer' && r.chance(0.25)) w.sayText(k, r.pick(['加油！', '六丙加油！', '衝啊！', '快快快！']), 2); };
  const cheerTimer = (n: number) => { for (let i = 1; i <= n; i++) w.later.push({ at: w.clock + i * 9, fn: cheer }); };
  switch (title) {
    case '開幕式': case '閉幕式與頒獎': {
      assemble(w, title === '開幕式' ? '運動會開幕式' : '閉幕式與頒獎');
      const p = principal(w);
      if (p) w.teacherTo({ x: (f.x0 + f.x1) / 2, y: f.y0 + 1.2 }, '致詞', p);
      const lines = title === '開幕式'
        ? ['各位同學早安！', '今天是我們的運動會！', '希望大家發揮運動家精神，注意安全！', '運動會正式開始！']
        : closingLines(w);
      lines.forEach((l, i) => w.later.push({ at: w.clock + 25 + i * 6, fn: () => { if (p?.present) w.sayText(p, l, 5); } }));
      w.later.push({ at: w.clock + 25 + lines.length * 6, fn: () => { for (const k of w.kids) if (k.present && r.chance(0.5)) w.sayText(k, title === '開幕式' ? '耶——！' : r.pick(['耶——！', '好棒！']), 2); w.fx('cheer', (f.x0 + f.x1) / 2, f.y0 + 5); } });
      if (title === '閉幕式與頒獎') for (const k of w.kids) if (k.present) note(k, `今天運動會，${w.sports.relayRank === 1 ? '我們大隊接力拿第一！' : '大家都好努力。'}`, 3);
      break;
    }
    case '100 公尺賽跑': {
      for (const k of w.kids) if (k.present) w.idleTask!(k);
      const runners = r.shuffle(w.kids.filter((k) => k.present));
      const heats: Kid[][] = [];
      for (let i = 0; i < runners.length; i += 4) heats.push(runners.slice(i, i + 4));
      heats.forEach((h, i) => w.later.push({ at: w.clock + 25 + i * 40, fn: () => race(w, h, i + 1) }));
      cheerTimer(25);
      break;
    }
    case '拔河比賽': tugOfWar(w); cheerTimer(10); break;
    case '大隊接力': relay(w); cheerTimer(28); break;
    case '手球表演賽': handballMatch(w); cheerTimer(28); break;
    default:
      // 回教室收拾：自由活動
      w.programLabel = '運動會結束，回教室休息';
      w.idleTask = () => false;
      w.freeIndoor = true;
      for (const k of w.kids) if (k.present) k.task = undefined;
  }
}

function closingLines(w: School): string[] {
  const s = w.sports;
  const lines = ['今天大家都表現得很好！'];
  if (s.raceWinners?.length) lines.push(`100 公尺賽跑，六丙跑最快的是：${s.raceWinners.slice(0, 2).map((no) => w.callName(w.kid(no)!)).join('、')}！`);
  if (s.tug !== undefined) lines.push(s.tug ? '拔河比賽，六丙獲勝！' : '拔河比賽，六丙雖然輸了，但很團結！');
  if (s.relayRank) lines.push(`大隊接力，六丙第 ${s.relayRank} 名！`);
  if (s.hb) lines.push(`手球表演賽 ${s.hb[0]} 比 ${s.hb[1]}，${s.hb[0] > s.hb[1] ? '六丙贏了！' : s.hb[0] === s.hb[1] ? '平手！' : '六丙惜敗。'}`);
  lines.push('運動會圓滿結束！');
  return lines;
}

const runSpeed = (w: School, k: Kid) => 2.6 + w.data(k.no).agi * 0.09 + w.data(k.no).str * 0.02 + w.rng.range(-0.25, 0.25) + (['01', '09'].includes(k.no) ? 0.35 : 0);

function race(w: School, heat: Kid[], n: number) {
  const f = field(w);
  const lanes = [f.x0 + 2, f.x0 + 4, f.x0 + 6, f.x0 + 8];
  const T = pe(w);
  const finish: Kid[] = [];
  heat.forEach((k, i) => {
    if (!k.present) return;
    k.x = lanes[i]; k.y = f.y1 - 0.5;
    w.setTask(k, { kind: 'race', label: `100 公尺賽跑（第 ${n} 組）`, phase: 'wait', until: Infinity, face: 1 });
  });
  w.sayText(T, '各就各位——預備——', 2);
  w.later.push({ at: w.clock + 2.5, fn: () => {
    w.sayText(T, '砰！', 1.5); w.fx('bang', T.x, T.y - 1.5);
    heat.forEach((k, i) => {
      if (k.task?.kind !== 'race') return;
      k.task.phase = 'go'; k.task.dest = { x: lanes[i], y: f.y0 + 0.6 }; k.task.path = [{ x: lanes[i], y: f.y0 + 0.6 }];
      k.task.lap = runSpeed(w, k);
      k.task.fn = () => {
        finish.push(k);
        if (finish.length === 1) { w.sayText(T, `第一名，${w.callName(k)}！`, 3); w.sports.raceWinners = [...(w.sports.raceWinners ?? []), k.no]; note(k, '100 公尺賽跑跑了第一名！', 3); stat(k, 'helped', 0); scene(w, `${w.callName(k)} 運動會 100 公尺跑第一`, ['01', '09'].includes(k.no) ? 3 : 4, [k.no]); }
        else if (finish.length === heat.length) note(k, '100 公尺跑最後一名……', 1.2);
        w.sayText(k, finish.length === 1 ? '耶！第一！' : r2(w, ['呼……呼……', '好累！', '差一點！']), 2.5);
        w.later.push({ at: w.clock + 3, fn: () => w.idleTask?.(k) });
      };
    });
  } });
}
const r2 = (w: School, a: string[]) => w.rng.pick(a);

function tugOfWar(w: School) {
  const r = w.rng;
  const c = w.map.court;
  const T = pe(w);
  const team = w.kids.filter((k) => k.present);
  team.forEach((k, i) => w.setTask(k, { kind: 'tug', label: '拔河比賽', dest: { x: c.x0 + 1 + i * 0.55, y: (c.y0 + c.y1) / 2 }, phase: 'go', until: Infinity, face: 2, doAnim: 'pickup' }));
  w.teacherTo({ x: c.x1 + 0.5, y: (c.y0 + c.y1) / 2 - 1 }, '當裁判', T);
  const power = team.reduce((s, k) => s + w.data(k.no).str + w.data(k.no).luk * 0.3, 0) / Math.max(1, team.length);
  let wins = 0;
  for (let round = 0; round < 3; round++) {
    const t0 = w.clock + 30 + round * 70;
    w.later.push({ at: t0, fn: () => { w.sayText(T, `第 ${round + 1} 回合，預備——拉！`, 3); for (const k of team) if (k.present && r.chance(0.4)) w.sayText(k, r.pick(['一、二、拉！', '嘿咻！', '拉——！']), 2); } });
    w.later.push({ at: t0 + 25, fn: () => {
      const win = r.chance(clamp(0.3 + (power - 11) * 0.06, 0.15, 0.85));
      if (win) wins++;
      w.sayText(T, win ? `第 ${round + 1} 回合，六丙贏！` : `第 ${round + 1} 回合，對手贏了！`, 3);
      for (const k of team) if (k.present && r.chance(0.3)) w.sayText(k, win ? '耶——！' : '可惡！', 2);
      if (round === 2 || wins === 2 || round - wins === 1 && round === 1 && wins === 0) {
        w.sports.tug = wins >= 2;
        if (round === 2 || wins === 2) {
          w.addLog('event', [], w.sports.tug ? '拔河比賽，六丙贏了！' : '拔河比賽，六丙輸了。');
          for (const k of team) { k.mood = clamp(k.mood + (w.sports.tug ? 8 : -3), 0, 100); for (const o of team) if (o !== k && r.chance(0.15)) addRel(k, o, 0.02); }
        }
      }
    } });
  }
}

function relay(w: School) {
  const r = w.rng;
  const f = field(w);
  const T = pe(w);
  const order = r.shuffle(w.kids.filter((k) => k.present));
  const A = { x: f.x0 - 0.6, y: f.y1 + 0.6 }, B = { x: f.x1 + 0.6, y: f.y0 - 0.6 };
  const viaAB = { x: f.x1 + 0.6, y: f.y1 + 0.6 }, viaBA = { x: f.x0 - 0.6, y: f.y0 - 0.6 };
  order.forEach((k, i) => {
    const start = i % 2 === 0 ? A : B;
    w.setTask(k, { kind: 'relayWait', label: `大隊接力（第 ${i + 1} 棒）`, dest: { x: start.x + (i % 2 === 0 ? -1 : 1) * (0.8 + Math.floor(i / 2) * 0.5), y: start.y }, phase: 'go', until: Infinity, face: i % 2 === 0 ? 0 : 2 });
  });
  let total = 0;
  const runLeg = (i: number) => {
    const k = order[i];
    if (!k) {
      // 跟其他三班比
      const ours = total;
      const others = [0, 1, 2].map(() => ours * r.range(0.9, 1.12));
      const rank = 1 + others.filter((x) => x < ours).length;
      w.sports.relayRank = rank;
      w.sayText(T, `六丙大隊接力，第 ${rank} 名！`, 4);
      w.addLog('event', [], `運動會大隊接力，六丙得到第 ${rank} 名！`);
      if (rank === 1) scene(w, '六丙運動會大隊接力拿下第一名', 7, []);
      for (const o of order) { o.mood = clamp(o.mood + (rank === 1 ? 12 : rank === 2 ? 5 : -2), 0, 100); if (o.present) { w.sayText(o, rank === 1 ? '耶——！第一名！' : rank <= 2 ? '還不錯！' : '可惜……', 3); note(o, `大隊接力六丙拿了第 ${rank} 名${rank === 1 ? '！太棒了！' : '。'}`, 2.5); } }
      return;
    }
    const start = i % 2 === 0 ? A : B, end = i % 2 === 0 ? B : A, via = i % 2 === 0 ? viaAB : viaBA;
    k.x = start.x; k.y = start.y;
    const sp = runSpeed(w, k);
    const t0 = w.clock;
    w.setTask(k, { kind: 'race', label: `大隊接力（第 ${i + 1} 棒）跑步中`, dest: { ...end }, phase: 'go', until: Infinity, lap: sp, fn: () => {
      total += w.clock - t0;
      w.later.push({ at: w.clock + 0.3, fn: () => runLeg(i + 1) });
      w.later.push({ at: w.clock + 2, fn: () => w.idleTask?.(k) });
    } });
    if (k.task) { k.task.path = [{ ...via }, { ...end }]; k.task.phase = 'go'; }
    if (r.chance(0.25)) w.sayText(k, r.pick(['衝啊！', '接棒！', '快！']), 2);
  };
  w.later.push({ at: w.clock + 30, fn: () => { w.sayText(T, '大隊接力，開始！', 2.5); runLeg(0); } });
}

function handballMatch(w: School) {
  const r = w.rng;
  const f = field(w);
  const T = pe(w);
  const coach = w.staff.find((x) => x.id === 'T:手球');
  if (coach) { if (!coach.present) { coach.present = true; coach.x = w.map.office.x; coach.y = w.map.office.y; } w.teacherTo({ x: f.x0 - 0.6, y: (f.y0 + f.y1) / 2 }, '指導手球隊', coach); }
  const team = ['16', '01', '02', '17', '06', '04', '05'].map((no) => w.kid(no)!).filter((k) => k?.present);
  for (const k of team) w.setTask(k, { kind: 'sport', label: '手球表演賽', dest: w.randomIn(f), phase: 'go', until: Infinity });
  const score = [0, 0];
  for (let i = 1; i <= 6; i++) w.later.push({ at: w.clock + i * 38, fn: () => {
    const ours = r.chance(0.55);
    score[ours ? 0 : 1]++;
    const k = r.pick(team);
    w.sayText(T, ours ? `進球！${w.callName(k)} 得分！${score[0]} 比 ${score[1]}！` : `對手得分，${score[0]} 比 ${score[1]}。`, 3);
    if (ours) { w.sayText(k, '進了——！', 2); note(k, '運動會手球表演賽進球了！', 2.5); w.fx('handball', k.x, k.y - 1); }
  } });
  w.later.push({ at: w.clock + 6 * 38 + 10, fn: () => {
    w.sports.hb = [score[0], score[1]];
    w.addLog('event', team.map((k) => k.no), `手球表演賽 ${score[0]} 比 ${score[1]}，${score[0] > score[1] ? '六丙贏了！' : score[0] === score[1] ? '平手。' : '六丙輸了。'}`);
    for (const k of team) if (k.task?.label === '手球表演賽') w.idleTask?.(k);
  } });
}

// ---------- 校外教學 ----------
function tripSegment(w: School, seg: Segment): boolean {
  const r = w.rng;
  if (seg.type === 'arrive') return false;
  if (seg.type === 'class' && seg.period === 1) {
    w.tripPlace = r.pick(TRIP_PLACES);
    w.programLabel = `校外教學：${w.tripPlace}`;
    const g = w.map.gate;
    w.kids.filter((k) => k.present).forEach((k, i) => w.setTask(k, { kind: 'line', label: '排隊準備出發', dest: { x: g.x - 2 + (i % 5) * 1, y: g.y - 3 - Math.floor(i / 5) }, phase: 'go', until: Infinity, face: 3 }));
    w.teacherTo({ x: g.x, y: g.y - 7.5 }, '帶校外教學');
    w.later.push({ at: w.clock + 35, fn: () => w.sayText(w.teacher, `大家排好隊，我們要出發去${w.tripPlace}囉！`, 4) });
    w.later.push({ at: w.clock + 45, fn: () => {
      for (const k of w.kids) if (k.present) { k.present = false; k.task = undefined; }
      w.teacher.present = false;
      w.tripOut = true;
      w.addLog('event', [], `六丙出發去${w.tripPlace}校外教學了！`);
      tripStories(w, seg.real * 6);
    } });
    return true;
  }
  if (seg.type === 'leave') {
    if (w.tripOut) {
      w.tripOut = false;
      w.teacher.present = true; w.teacher.x = w.map.gate.x; w.teacher.y = w.map.gate.y - 1;
      for (const k of w.kids) if (k.arriveAt !== undefined) { k.present = true; k.x = w.map.gate.x + r.range(-2, 2); k.y = w.map.gate.y - r.range(0.5, 2); k.mood = clamp(k.mood + 10, 0, 100); }
      w.addLog('event', [], `校外教學回來了，大家直接放學回家。`);
    }
    return false;
  }
  return w.tripOut;
}

const TRIP_STORY: [string, string[] | null, number][] = [
  ['{a}在遊覽車上一直講蘇欣扉。', ['15'], 1.5],
  ['{a}在遊覽車上偷玩 Switch，被導師沒收了。', ['03'], 3],
  ['{a}問導覽員一大堆奇怪的問題，導覽員都答不出來。', ['09'], 3],
  ['{a}和{b}一起拍了好多照片。', ['12', '17'], 1.5],
  ['{a}走散了，大家找了好久才找到。', null, 4],
  ['{a}在紀念品店買了一大包零食。', ['15', '05'], 1.5],
  ['{a}在遊覽車上暈車了。', null, 2],
  ['{a}和{b}在遊覽車上一直唱歌。', ['02', '16', '06'], 1.5],
  ['{a}一直跟導覽員舉手發問。', ['16', '11', '13'], 1],
];

function tripStories(w: School, span: number) {
  const r = w.rng;
  const used = new Set<number>();
  for (let i = 0; i < 4; i++) {
    let idx = r.int(0, TRIP_STORY.length - 1);
    for (let j = 0; j < 5 && used.has(idx); j++) idx = r.int(0, TRIP_STORY.length - 1);
    used.add(idx);
    const [tpl, who, sc] = TRIP_STORY[idx];
    const a = who ? w.kid(r.pick(who))! : r.pick(w.kids);
    const b = who && who.length > 1 ? w.kid(who.find((x) => x !== a.no) ?? who[0])! : r.pick(w.kids.filter((x) => x !== a));
    const text = tpl.replace('{a}', w.callName(a)).replace('{b}', w.callName(b));
    w.later.push({ at: w.clock + span * (0.15 + i * 0.2), fn: () => {
      w.addLog('event', [a.no], `【校外教學】${text}`);
      scene(w, `校外教學：${text.replace(/。$/, '')}`, sc, [a.no]);
      note(a, `今天去${w.tripPlace}校外教學，${text.replace(w.callName(a), '我').replace(/。$/, '')}。`, 3);
      if (tpl.includes('{b}')) { note(b, `今天去${w.tripPlace}，和 ${w.callName(a)} 玩得很開心。`, 2); addRel2(a, b, 0.06); }
      if (sc >= 3) newGossip(w, text.replace(w.callName(a), `{${a.no}}`), [a.no], w.kids.map((k) => k.no).slice(0, 4));
    } });
  }
  for (const k of w.kids) note(k, `今天去${w.tripPlace}校外教學，好好玩！`, 2);
}

// ---------- 班親會 ----------
function parentsNight(w: School, seg: Segment) {
  const r = w.rng;
  const home = w.map.rooms.home;
  const kids = r.shuffle([...w.kids]).slice(0, r.int(9, 14));
  w.addLog('event', [], '晚上舉行班親會，家長們來到教室。');
  w.teacherTo(home.front, '主持班親會');
  kids.forEach((k, i) => {
    const look = w.parentLook();
    const p: Agent = { id: 'P:' + k.no, x: w.map.door.x + r.range(-3, 3), y: w.map.door.y + 1.6, dir: 1, anim: 'idle', present: true, state: 'normal', look };
    w.later.push({ at: w.clock + 4 + i * 1.2, fn: () => {
      w.visitors.push(p);
      const s = w.map.seats[k.no];
      w.setTask(p, { kind: 'stand', label: '參加班親會', dest: { x: s.x, y: s.y }, phase: 'go', until: Infinity, face: 1 });
    } });
    note(k, '今天晚上爸媽去學校參加班親會。', 1.5);
  });
  const t = w.teacher;
  const speech = ['各位家長晚安，歡迎來參加班親會。', '這學期孩子們都很有活力……', '作業和考試的情況，等一下可以個別聊。', '有任何問題都歡迎跟我聯絡。'];
  speech.forEach((l, i) => w.later.push({ at: w.clock + 22 + i * 5, fn: () => w.sayText(t, l, 4.5) }));
  const qs: [string, string[]][] = [
    ['我家小孩在家都不講學校的事。', ['他在學校其實很開朗喔。', '可以多問他今天發生什麼事。']],
    ['{k}最近功課跟得上嗎？', ['還不錯，數學要再加油。', '有在進步喔。']],
    ['{k}上課有沒有睡覺啊？', ['偶爾會，回家要早點睡喔。', '很少，表現很好。']],
    ['{k}在班上有好朋友嗎？', ['有喔，下課常常一起玩。', '有幾個很要好的同學。']],
  ];
  kids.slice(0, 4).forEach((k, i) => {
    const [q, as] = qs[i % qs.length];
    const pid = 'P:' + k.no;
    w.later.push({ at: w.clock + 46 + i * 7, fn: () => {
      const p = w.visitors.find((v) => v.id === pid);
      if (!p) return;
      w.sayText(p, q.replace('{k}', w.callName(k)), 3.5);
      w.later.push({ at: w.clock + 2.5, fn: () => w.sayText(t, r.pick(as), 3.5) });
    } });
  });
  w.later.push({ at: w.clock + Math.min(seg.real - 12, 80), fn: () => {
    w.sayText(t, '謝謝各位家長，路上小心！', 3);
    for (const v of w.visitors) if (v.id.startsWith('P:')) w.setTask(v, { kind: 'visitorLeave', label: '回家', dest: { ...w.map.gate }, phase: 'go', until: Infinity });
  } });
}

// ---------- 聖誕節交換禮物 ----------
const GIFTS = ['文具組', '一大包零食', '小熊娃娃', '史萊姆', '卡牌', '馬克杯', '襪子', '拼圖', '鉛筆盒', '小說'];
function giftExchange(w: School, seg: Segment) {
  const r = w.rng;
  w.programLabel = '聖誕節交換禮物';
  for (const k of w.kids) if (k.present) { const s = w.map.seats[k.no]; w.setTask(k, { kind: 'quiet', label: '交換禮物', dest: { x: s.x, y: s.y }, phase: 'go', until: Infinity, face: 1, doAnim: 'desk' }); }
  w.idleTask = (k) => { const s = w.map.seats[k.no]; w.setTask(k, { kind: 'quiet', label: '交換禮物', dest: { x: s.x, y: s.y }, phase: 'go', until: Infinity, face: 1, doAnim: 'desk' }); return true; };
  w.teacherTo(w.map.teacherFront, '主持交換禮物');
  w.later.push({ at: w.clock + 20, fn: () => w.sayText(w.teacher, '聖誕快樂！交換禮物時間，大家來抽籤！', 4) });
  const kids = w.kids.filter((k) => k.present);
  const order = r.shuffle([...kids]);
  const best: { k: Kid; g: Kid; gift: string; v: number }[] = [];
  order.forEach((recv, i) => {
    const giver = order[(i + 1) % order.length];
    const gift = r.pick(GIFTS);
    w.later.push({ at: w.clock + 28 + i * Math.min(10, (seg.real - 50) / order.length), fn: () => {
      if (!recv.present) return;
      const like = w.liking(recv.no, giver.no);
      const fit = (gift === '史萊姆' && ['14', '19'].includes(recv.no)) || (gift === '一大包零食' && recv.no === '15') || (gift === '卡牌' && ['16', '03'].includes(recv.no)) ? 1 : r.range(-0.5, 0.6);
      const v = fit + like * 0.5;
      w.sayText(recv, `（打開 ${w.callName(giver)} 的禮物）是${gift}！`, 3);
      w.fx('gift', recv.x, recv.y - 1.8);
      w.later.push({ at: w.clock + 2.5, fn: () => w.sayText(recv, v > 0.5 ? r.pick(['哇！我最喜歡這個了！', '好棒！謝謝！']) : v > -0.1 ? r.pick(['謝謝～', '還不錯！']) : r.pick(['……謝謝。', '呃……這是什麼？']), 3) });
      addRel2(recv, giver, v > 0.5 ? 0.08 : v > -0.1 ? 0.03 : -0.02, 0.03);
      note(recv, `交換禮物收到 ${w.callName(giver)} 送的${gift}，${v > 0.5 ? '超喜歡！' : v > -0.1 ? '還不錯。' : '不太喜歡……'}`, 2.5);
      best.push({ k: recv, g: giver, gift, v });
      if (best.length === order.length) {
        const top = best.sort((a, b) => b.v - a.v)[0];
        w.addLog('event', [top.k.no, top.g.no], `聖誕節交換禮物，${w.callName(top.k)} 收到 ${w.callName(top.g)} 送的${top.gift}，開心得跳起來！`);
        scene(w, `聖誕節交換禮物，${w.callName(top.k)} 收到夢寐以求的${top.gift}`, 4, [top.k.no, top.g.no]);
      }
    } });
  });
}

// ---------- 隨機小事件 ----------
export function runEvent(w: School, kind: 'roach' | 'blackout' | 'drill' | 'dog') {
  const r = w.rng;
  const home = w.map.rooms.home;
  const lead = w.lead;
  switch (kind) {
    case 'roach': {
      const p = w.randomIn({ x0: home.x0 + 1, y0: home.y0 + 2, x1: home.x1 - 1, y1: home.y1 });
      const c: Critter = { id: ++w.critSeq, kind: 'roach', x: p.x, y: p.y, tx: p.x, ty: p.y, until: w.clock + 60, bounds: { x0: home.x0, y0: home.y0 + 1, x1: home.x1, y1: home.y1 } };
      w.critters.push(c);
      w.fx('scream', p.x, p.y);
      const near = w.kids.filter((k) => k.present && w.inClassroom(k));
      near.forEach((k, i) => w.later.push({ at: w.clock + 0.3 + i * 0.15, fn: () => { if (r.chance(0.6)) w.sayText(k, r.pick(['啊——！蟑螂！', '有蟑螂！！', '不要過來啊——！', '牠會飛！！']), 3); } }));
      for (const k of near) if (w.dist(k, p) < 4 && k.state === 'normal') {
        const away = { x: k.x + Math.sign(k.x - p.x || 1) * 3, y: k.y + Math.sign(k.y - p.y || 1) * 2 };
        if (isWalkable(w.map, Math.floor(away.x), Math.floor(away.y)) && w.inClassroom(away)) w.setTask(k, { kind: 'wander', label: '躲蟑螂', dest: away, phase: 'go', until: w.clock + 12 });
        note(k, '教室出現蟑螂，嚇死我了！', 2);
      }
      // 勇敢的人去打
      const hero = ['17', '08', '01', '04'].map((no) => w.kid(no)).find((k) => k?.present && w.inClassroom(k) && k.state === 'normal');
      w.later.push({ at: w.clock + r.range(10, 18), fn: () => {
        const killer: Agent = hero ?? lead;
        w.sayText(killer, hero ? '看我的！' : '大家不要動，老師來！', 2.5);
        if (hero) w.setTask(hero, { kind: 'wander', label: '去打蟑螂', dest: { x: c.x, y: c.y }, phase: 'go', until: w.clock + 10 });
        w.later.push({ at: w.clock + 5, fn: () => {
          w.critters = w.critters.filter((x) => x !== c);
          w.sayText(killer, '啪！', 2); w.fx('hit', c.x, c.y);
          w.later.push({ at: w.clock + 1.5, fn: () => { for (const k of near) if (k.present && r.chance(0.3)) w.sayText(k, r.pick([`${hero ? w.callName(hero) : '老師'}好帥！`, '噁……', '好險……']), 2.5); } });
          w.addLog('event', hero ? [hero.no] : [], `教室出現蟑螂，全班尖叫，最後被${hero ? w.callName(hero) : '老師'}打死了。`);
          scene(w, `教室出現蟑螂全班尖叫，${hero ? w.callName(hero) : '老師'}一掌拍死`, 5, hero ? [hero.no] : []);
          if (hero) { note(hero, '今天一掌拍死蟑螂，大家都說我很帥！', 3); for (const k of near) if (k !== hero) addRel(k, hero, 0.03); newGossip(w, `{${hero.no}}徒手拍死一隻蟑螂！`, [hero.no], near.map((k) => k.no).slice(0, 8)); }
        } });
      } });
      break;
    }
    case 'blackout': {
      w.blackoutUntil = w.clock + r.range(35, 55);
      w.fx('cheer', 10, w.map.teacherFront.y + 5);
      for (const k of w.kids) if (k.present && r.chance(0.5)) w.later.push({ at: w.clock + r.range(0.2, 1.5), fn: () => w.sayText(k, r.pick(['耶——停電了！', '哇，好暗！', '不用上課了嗎？']), 2.5) });
      w.later.push({ at: w.clock + 2.5, fn: () => w.sayText(lead, '大家安靜坐好，等一下就來電了。', 3.5) });
      for (const k of w.kids) if (k.present) { k.focus = clamp(k.focus - 0.2, 0, 1); note(k, '上課突然停電，大家都在歡呼。', 1.5); }
      w.later.push({ at: w.blackoutUntil, fn: () => { for (const k of w.kids) if (k.present && r.chance(0.3)) w.sayText(k, r.pick(['來電了……', '吼～', '好可惜。']), 2); } });
      w.addLog('event', [], '上課到一半突然停電了。');
      scene(w, '上課突然停電，全班歡呼', 2.5, []);
      break;
    }
    case 'drill': {
      w.fx('alarm', 10, w.map.teacherFront.y + 5);
      w.drill = true;
      w.sayText(lead, '地震！趴下、掩護、穩住！', 4);
      for (const k of w.kids) if (k.present && k.state === 'normal') { const s = w.seatOf(k); w.setTask(k, { kind: 'duck', label: '（地震演練：趴下掩護）', dest: { x: s.x, y: s.y }, phase: 'go', until: Infinity, face: 1, doAnim: 'deskSleep' }); }
      w.later.push({ at: w.clock + 14, fn: () => {
        w.sayText(lead, '好，排隊疏散到操場！', 3.5);
        assemble(w, '地震演練：疏散到操場');
        const p = principal(w);
        if (p) w.teacherTo({ x: (w.map.soccer.x0 + w.map.soccer.x1) / 2, y: w.map.soccer.y0 + 1.2 }, '檢查疏散', p);
        w.later.push({ at: w.clock + 40, fn: () => { if (p?.present) w.sayText(p, `大家疏散得很好，一共花了 ${r.int(2, 4)} 分 ${r.int(5, 55)} 秒。`, 4.5); } });
        w.later.push({ at: w.clock + 52, fn: () => {
          w.drill = false;
          if (p) w.toOffice(p);
          for (const k of w.kids) if (k.present && (k.task?.kind === 'line' || k.task?.kind === 'duck')) k.task = undefined;
        } });
      } });
      for (const k of w.kids) note(k, '今天有地震演練，躲在桌子下面再跑去操場。', 1.2);
      w.addLog('event', [], '上課時進行地震演練，全校疏散到操場。');
      break;
    }
    case 'dog': {
      const g = w.map.gate;
      const c: Critter = { id: ++w.critSeq, kind: 'dog', x: g.x, y: g.y, tx: g.x, ty: g.y - 6, until: w.clock + 70, bounds: { x0: 2, y0: w.map.court.y0 - 2, x1: 44, y1: g.y } };
      w.critters.push(c);
      w.addLog('event', [], '一隻小狗跑進了操場！');
      scene(w, '小狗跑進操場，大家搶著摸', 3, []);
      w.later.push({ at: w.clock + 8, fn: () => {
        for (const k of w.kids) {
          if (!k.present || k.state !== 'normal' || w.inClassroom(k) || w.dist(k, c) > 18 || w.weather === 'rain') continue;
          if (k.no === '18') { w.sayText(k, '好可怕……', 2.5); continue; }
          if (!r.chance(0.6)) continue;
          w.setTask(k, { kind: 'dogWatch', label: '去看小狗', dest: { x: c.x + r.range(-1.5, 1.5), y: c.y + r.range(-1, 1.2) }, phase: 'go', until: w.clock + r.range(25, 45) });
          note(k, '下課有小狗跑進操場，好可愛！', 1.5);
        }
      } });
      w.later.push({ at: c.until - 12, fn: () => { c.tx = g.x; c.ty = g.y + 2; c.bounds = { x0: 0, y0: 0, x1: w.map.w, y1: w.map.h }; } });
      w.later.push({ at: c.until, fn: () => { w.critters = w.critters.filter((x) => x !== c); w.addLog('event', [], '小狗跑出校門了。'); } });
      break;
    }
  }
}

/** 蟑螂、小狗亂跑 */
export function updateCritters(w: School, dt: number) {
  const r = w.rng;
  for (const c of w.critters) {
    const dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy);
    const sp = c.kind === 'roach' ? 3.2 : 2.2;
    if (d < 0.2) {
      for (let i = 0; i < 6; i++) {
        const nx = clamp(c.x + r.range(-4, 4), c.bounds.x0 + 0.5, c.bounds.x1 - 0.5), ny = clamp(c.y + r.range(-3, 3), c.bounds.y0 + 0.5, c.bounds.y1 - 0.5);
        if (isWalkable(w.map, Math.floor(nx), Math.floor(ny))) { c.tx = nx; c.ty = ny; break; }
      }
      continue;
    }
    const nx = c.x + (dx / d) * Math.min(d, sp * dt), ny = c.y + (dy / d) * Math.min(d, sp * dt);
    if (isWalkable(w.map, Math.floor(nx), Math.floor(ny)) || c.kind === 'dog') { c.x = nx; c.y = ny; } else { c.tx = c.x; c.ty = c.y; }
  }
}

// ---------- 分組實驗 ----------
export function groupExperiment(w: School, t: Agent) {
  const r = w.rng;
  const groups = w.map.sciGroups;
  w.sayText(t, '今天分組做實驗！照著步驟來，小心不要打破燒杯。', 4);
  const results: string[] = [];
  groups.forEach((nos, gi) => {
    const mem = nos.map((no) => w.kid(no)).filter((k): k is Kid => !!k && k.present && k.task?.kind === 'class');
    if (!mem.length) return;
    let coop = 0, n = 0;
    for (const a of mem) for (const b of mem) if (a !== b) { coop += w.liking(a.no, b.no); n++; }
    coop = n ? coop / n : 0;
    const iq = mem.reduce((s, k) => s + w.data(k.no).int, 0) / mem.length;
    const ok = r.chance(clamp(0.35 + (iq - 11) * 0.05 + coop * 0.35, 0.1, 0.92));
    w.later.push({ at: w.clock + 8 + gi * 4, fn: () => {
      const speaker = r.pick(mem);
      if (ok) {
        w.sayText(speaker, r.pick(['成功了！', '變色了！好酷！', '耶！我們這組好了！']), 3);
        w.fx('cheer', speaker.x, speaker.y - 1.5);
        for (const a of mem) { a.mood = clamp(a.mood + 4, 0, 100); note(a, '自然課分組實驗，我們這組成功了！', 1.5); for (const b of mem) if (a !== b) addRel(a, b, 0.025); }
      } else {
        const blamer = mem.slice().sort((a, b) => w.data(b.no).conflict - w.data(a.no).conflict)[0];
        const blamed = mem.filter((k) => k !== blamer).sort((a, b) => w.data(a.no).int - w.data(b.no).int)[0];
        w.sayText(speaker, r.pick(['啊！燒杯破了！', '怎麼冒煙了？！', '失敗了……']), 3);
        w.fx('scream', speaker.x, speaker.y);
        if (blamed) {
          w.later.push({ at: w.clock + 2, fn: () => w.sayText(blamer, `${w.callName(blamed)}，你剛剛倒太多了啦！`, 3) });
          w.later.push({ at: w.clock + 4, fn: () => w.sayText(blamed, r.pick(['又不是我！', '對不起啦……']), 3) });
          addRel(blamed, blamer, -0.05);
        }
        for (const a of mem) note(a, '自然課分組實驗失敗了……', 1.2);
      }
    } });
    results.push(`第 ${gi + 1} 組${ok ? '成功' : '失敗'}`);
  });
  w.later.push({ at: w.clock + 10 + groups.length * 4, fn: () => w.addLog('class', [], `自然課分組做實驗：${results.join('、')}。`) });
}

// ---------- 視聽教室講座 ----------
export const LECTURES: Record<string, { lines: string[]; q: [string, string, string] }> = {
  性別平等: { lines: ['每個人都值得被尊重，不分性別。', '男生也可以哭，女生也可以很勇敢。', '身體界線很重要，不舒服就要說「不」。', '開玩笑也要注意，不要讓別人不舒服。'], q: ['有沒有人知道什麼是身體界線？', '就是別人不能隨便碰我們！', '很好！說得很清楚。'] },
  租稅教育: { lines: ['大家買東西付的錢，有一部分是稅喔。', '學校、馬路、公園，都是用稅金蓋的。', '買東西記得拿發票！'], q: ['誰知道統一發票可以做什麼？', '可以對獎！', '沒錯，還可以證明有繳稅喔。'] },
  反霸凌: { lines: ['霸凌不只是打人，嘲笑、排擠也是。', '看到有人被欺負，要告訴老師。', '每個人都不一樣，要互相尊重。'], q: ['如果看到同學被欺負，你會怎麼做？', '告訴老師！', '對！不要當旁觀者。'] },
  反毒宣導: { lines: ['陌生人給的飲料不要隨便喝。', '毒品會傷害大腦，一次都不能碰。', '有人引誘你，要勇敢說「不」！'], q: ['有人給你來路不明的糖果，要怎麼辦？', '不要吃，跟大人說！', '答對了，很棒！'] },
  家庭教育: { lines: ['家人是我們最重要的支持。', '今天回家，可以跟爸媽說聲謝謝。', '有心事，可以跟家人聊一聊。'], q: ['你最近一次幫忙做家事是什麼時候？', '昨天有幫忙洗碗！', '好棒，繼續保持！'] },
  網路安全: { lines: ['不要在網路上公開自己的地址和電話。', '網路上認識的朋友不一定是真的。', '收到怪怪的訊息，要告訴大人。'], q: ['密碼可以告訴好朋友嗎？', '不行！', '沒錯，密碼要自己保管好。'] },
  交通安全: { lines: ['過馬路要走斑馬線，看清楚左右來車。', '騎腳踏車要戴安全帽。', '不要在車子旁邊玩耍。'], q: ['紅燈的時候可以過馬路嗎？', '不行！要等綠燈！', '很好！'] },
};

/** 每兩週排一堂講座：決定這週哪天第幾節 */
export function planLecture(w: School) {
  const r = w.rng;
  if (w.weekday === 0) {
    w.lecturePlan = undefined;
    if (w.semWeek % 2 === 0 && w.semWeek !== 10 && w.semWeek !== 20) {
      const day = r.pick([0, 1, 3, 4]);
      w.lecturePlan = { day, period: r.int(2, day === 2 ? 4 : 6), topic: r.pick(Object.keys(LECTURES)) };
    }
  }
  const p = w.lecturePlan;
  w.lecture = p && p.day === w.weekday && !w.special ? { period: p.period, topic: p.topic } : undefined;
}

/** 講座開始：講師從校門走進來，導師帶學生去視聽教室 */
export function startLecture(w: School, seg: Segment) {
  const r = w.rng;
  const topic = w.lecture!.topic;
  const L = LECTURES[topic];
  w.programLabel = `視聽教室講座：${topic}`;
  const room = w.map.rooms.av;
  const lecturer: Agent = { id: 'L:講師', x: room.front.x, y: room.front.y + 1, dir: 3, anim: 'idle', present: true, state: 'normal', look: w.parentLook() };
  w.visitors = w.visitors.filter((v) => v.id !== 'L:講師');
  w.visitors.push(lecturer);
  w.setTask(lecturer, { kind: 'stand', label: `講${topic}`, dest: { ...room.front }, phase: 'go', until: Infinity, face: 3 });
  w.teacherTo(w.map.avSide, '陪學生聽講座');
  w.addLog('class', [], `第 ${seg.period} 節大家去視聽教室聽「${topic}」講座。`);
  const t0 = seg.real * 0.22;
  w.later.push({ at: w.clock + t0, fn: () => w.sayText(lecturer, `各位同學好，今天要跟大家聊聊「${topic}」。`, 4.5) });
  L.lines.forEach((line, i) => w.later.push({ at: w.clock + t0 + 14 + i * 26, fn: () => { if (lecturer.present) w.sayText(lecturer, line, 4.5); } }));
  const tq = t0 + 14 + L.lines.length * 26;
  w.later.push({ at: w.clock + tq, fn: () => {
    if (!lecturer.present) return;
    w.sayText(lecturer, L.q[0], 4);
    const seated = w.kids.filter((k) => k.present && k.task?.kind === 'class' && k.task.doAnim !== 'deskSleep');
    const k = seated.sort((a, b) => w.data(b.no).int + b.mood / 20 - w.data(a.no).int - a.mood / 20 + r.range(-3, 3))[0];
    if (!k) return;
    w.later.push({ at: w.clock + 3, fn: () => { w.sayText(k, L.q[1], 3.5); note(k, `講座上回答了講師的問題，被稱讚了！`, 1.5); } });
    w.later.push({ at: w.clock + 6, fn: () => w.sayText(lecturer, L.q[2], 3.5) });
  } });
  w.later.push({ at: w.clock + seg.real - 18, fn: () => { if (lecturer.present) { w.sayText(lecturer, '今天就到這裡，謝謝大家！', 3.5); for (const k of w.kids) if (k.present && k.task?.kind === 'class' && r.chance(0.5)) w.later.push({ at: w.clock + r.range(1, 2.5), fn: () => w.sayText(k, '謝謝講師！', 2) }); } } });
  for (const k of w.kids) note(k, `今天去視聽教室聽「${topic}」講座。`, 1.2);
}

/** 講座結束：講師離開 */
export function endLecture(w: School) {
  const l = w.visitors.find((v) => v.id === 'L:講師');
  if (l) w.setTask(l, { kind: 'visitorLeave', label: '離開學校', dest: { ...w.map.gate }, phase: 'go', until: Infinity });
}
