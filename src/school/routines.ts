/**
 * 每週固定的事：週一朝會升旗、週二早上老師開會、課後班、導師偷溜、午餐菜色。
 */
import type { School, Kid, Agent } from './world';
import type { Segment } from './schedule';
import type { Pt } from '../sim/path';
import type { Seat } from './map';
import { CLASS_SEC } from './schedule';
import { note, scene, newGossip } from './social';
import { findPath } from '../sim/path';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------- 課後班 ----------
export const AFTER_KIDS = ['04', '06', '08', '09', '15', '16', '19', '20'];
const AFTER_T = 'T:課後';

export function afterTeacher(w: School) { return w.staff.find((x) => x.id === AFTER_T); }
const afterSpot = (w: School): Pt => ({ x: w.map.rooms.local.x0 + 1.5, y: 6.6 });

/** 放學前 30 分鐘，課後班老師到學校準備 */
export function maybeAfterTeacherComes(w: School, seg: Segment) {
  const segs = w.daySegs;
  const leave = segs.find((x: Segment) => x.type === 'leave');
  if (!leave) return;
  const at = leave.start - 30;
  if (at < seg.start || at >= seg.end) return;
  const dt = (at - seg.start) / (seg.end - seg.start) * seg.real;
  w.later.push({ at: w.clock + dt, fn: () => {
    const t = afterTeacher(w);
    if (!t || t.present) return;
    t.present = true; t.x = w.map.gate.x; t.y = w.map.gate.y;
    w.teacherTo(afterSpot(w), '準備課後班', t);
    w.addLog('world', [], '課後班老師到學校了，先去本土語教室準備。');
  } });
}

/** 課後班的位子：本土語教室隨機坐 */
function assignAfterSeats(w: School) {
  const free = w.rng.shuffle([...(w.map.rooms.local.free ?? [])]);
  w.afterSeats = {};
  AFTER_KIDS.forEach((no, i) => { if (free[i]) w.afterSeats[no] = free[i]; });
}

function goAfter(w: School, k: Kid, label = '去課後班') {
  const s = w.afterSeats[k.no];
  if (!s) return;
  w.setTask(k, { kind: 'goAfter', label, dest: { x: s.x, y: s.y }, phase: 'go', until: Infinity, face: s.face });
}

/** 放學：課後班的人不回家 */
export function afterLeave(w: School) {
  const r = w.rng;
  assignAfterSeats(w);
  w.afterExcused = new Set();
  w.afterLate = new Set();
  const t = w.teacher;
  for (const no of AFTER_KIDS) {
    const k = w.kid(no);
    if (!k?.present || k.state !== 'normal') continue;
    // 09 有時被導師留下來掃地 20 分鐘
    if (no === '09' && r.chance(0.35)) {
      w.afterExcused.add(no);
      w.later.push({ at: w.clock + 2, fn: () => { w.sayText(t, `${w.callName(k)}，你留下來掃地！`, 3.5); w.later.push({ at: w.clock + 2, fn: () => w.sayText(k, '造孽啊……', 2.5) }); } });
      const secPerMin = w.seg ? w.seg.real / (w.seg.end - w.seg.start) : 6;
      const home = w.map.rooms.home;
      w.setTask(k, { kind: 'sweep', label: '被導師留下來掃地', dest: w.randomIn({ x0: home.x0 + 1, y0: home.y0 + 1, x1: home.x1 - 1, y1: home.y1 }), phase: 'go', until: w.clock + 20 * secPerMin, doAnim: 'pickup', back: true });
      note(k, '放學被導師留下來掃地……', 1.5);
      continue;
    }
    // 08 有時被叫去倒垃圾
    if (no === '08' && r.chance(0.35)) {
      w.afterExcused.add(no);
      w.later.push({ at: w.clock + 3, fn: () => { w.sayText(t, `${w.callName(k)}，去倒垃圾。`, 3); } });
      w.setTask(k, { kind: 'trash', label: '被叫去倒垃圾', dest: { ...w.map.trashSpot }, phase: 'go', until: w.clock + 90, face: 2, back: true });
      continue;
    }
    // 09、16 常常拖拖拉拉
    if ((no === '09' || no === '16') && r.chance(0.6)) {
      const spot = w.randomIn({ x0: 3, y0: w.map.door.y + 0.5, x1: 38, y1: w.map.door.y + 2.5 });
      w.setTask(k, { kind: 'dawdleAfter', label: '拖拖拉拉還不去課後班', dest: spot, phase: 'go', until: w.clock + r.range(70, 160) });
      continue;
    }
    goAfter(w, k);
  }
}

/** 課後班開始 */
export function afterStart(w: School, seg: Segment) {
  const r = w.rng;
  const t = afterTeacher(w);
  w.afterStartAt = w.clock;
  if (t) {
    if (!t.present) { t.present = true; t.x = afterSpot(w).x; t.y = afterSpot(w).y; }
    w.teacherTo(afterSpot(w), '帶課後班', t);
    w.later.push({ at: w.clock + 4, fn: () => w.sayText(t, '大家先寫作業，寫完拿給我檢查。', 4) });
  }
  // 課後班結束前，大家收書包回家
  w.later.push({ at: w.clock + seg.real - 28, fn: () => {
    if (t?.present) w.sayText(t, '好，今天就到這裡，回家路上小心！', 3.5);
    for (const no of AFTER_KIDS) {
      const k = w.kid(no);
      if (k?.present) w.setTask(k, { kind: 'goHome', label: '課後班下課，回家', dest: { x: w.map.gate.x + r.range(-1.5, 1.5), y: w.map.gate.y }, phase: 'go', until: w.clock + 500 });
    }
    if (t) w.setTask(t, { kind: 'visitorLeave', label: '下班回家', dest: { ...w.map.gate }, phase: 'go', until: Infinity });
  } });
}

/** 走到課後班座位 */
export function afterArrived(w: School, k: Kid) {
  const r = w.rng;
  const t = afterTeacher(w);
  const late = w.seg?.type === 'after' && w.clock > w.afterStartAt + 8;
  if (late && t?.present) {
    if (w.afterExcused.has(k.no)) {
      w.later.push({ at: w.clock + 1, fn: () => w.sayText(t, k.no === '09' ? '掃完地了喔？快坐下寫作業。' : '倒完垃圾了？辛苦了，快坐下。', 3) });
    } else {
      w.afterLate.add(k.no);
      w.later.push({ at: w.clock + 1, fn: () => {
        w.sayText(t, r.pick([`${w.callName(k)}，怎麼現在才來？`, `${w.callName(k)}，又拖拖拉拉了喔！`, '遲到了！快去坐好！']), 3.5);
        w.later.push({ at: w.clock + 2, fn: () => w.sayText(k, k.no === '09' ? r.pick(['造孽啊，對不起……', '我剛剛在想事情……']) : r.pick(['對不起啦……', '剛剛在走廊……']), 3) });
      } });
      k.mood = clamp(k.mood - 5, 0, 100);
      note(k, '去課後班遲到，被老師罵了。', 1.5);
      w.addLog('late', [k.no], `${w.callName(k)} 去課後班遲到，被課後班老師唸了。`);
    }
  }
  startHw(w, k, r.range(50, 120));
}

function startHw(w: School, k: Kid, dur: number) {
  const s = w.afterSeats[k.no];
  w.setTask(k, { kind: 'afterHw', label: '在課後班寫作業', dest: s ? { x: s.x, y: s.y } : { x: k.x, y: k.y }, phase: s ? 'go' : 'do', until: w.clock + dur, face: s?.face ?? 1, doAnim: 'desk' });
}

/** 課後班裡做的事：寫作業、拿去檢查、寫完看書 */
export function afterTick(w: School, k: Kid): boolean {
  const t = k.task;
  if (!t) return false;
  const r = w.rng;
  switch (t.kind) {
    case 'afterHw':
      k.anim = 'desk';
      if (w.clock >= t.until) {
        const T = afterTeacher(w);
        if (!T?.present) { k.task = undefined; return true; }
        w.setTask(k, { kind: 'hwCheck', label: '拿作業給課後班老師檢查', dest: { x: T.x + 1, y: T.y + 0.8 }, phase: 'go', until: Infinity, face: 2 });
      }
      return true;
    case 'afterFree':
      k.anim = 'desk';
      if (w.clock >= (k.nextCheck ?? 0)) {
        k.nextCheck = w.clock + r.range(12, 22);
        const mate = w.kids.find((o) => o !== k && o.task?.kind === 'afterFree' && w.dist(o, k) < 3.5);
        if (mate && r.chance(0.35)) {
          w.converse(k, mate);
          const T = afterTeacher(w);
          if (T?.present && r.chance(0.3)) w.later.push({ at: w.clock + 4, fn: () => w.sayText(T, '寫完的人小聲一點喔。', 3) });
        }
      }
      return true;
  }
  return false;
}

export function hwChecked(w: School, k: Kid) {
  const r = w.rng;
  const T = afterTeacher(w);
  w.sayText(k, '老師，我寫完了。', 2.5);
  if (!T) { k.task = undefined; return; }
  const wrong = r.chance(clamp(0.5 - w.data(k.no).int * 0.02, 0.1, 0.45));
  w.later.push({ at: w.clock + 2.5, fn: () => {
    w.sayText(T, wrong ? r.pick(['這題錯了，拿回去訂正。', '這裡算錯了，再算一次。', '字太醜了，重寫。']) : r.pick(['很好，全對！', '寫得很好，可以去看書了。', '嗯，沒問題。']), 3);
    w.later.push({ at: w.clock + 2, fn: () => {
      if (k.task?.kind !== 'hwCheck') return;
      if (wrong) { w.sayText(k, r.pick(['喔……', '蛤……']), 2); startHw(w, k, r.range(25, 50)); }
      else {
        note(k, '在課後班把作業寫完了。', 0.8);
        const s = w.afterSeats[k.no];
        w.setTask(k, { kind: 'afterFree', label: '作業寫完了，在看書', dest: s ? { x: s.x, y: s.y } : { x: k.x, y: k.y }, phase: s ? 'go' : 'do', until: Infinity, face: s?.face ?? 1, doAnim: 'desk' });
      }
    } });
  } });
}

/** 放學後課後班的人沒事做時（拖拉完、掃完地、倒完垃圾）就去課後班 */
export function afterDecide(w: School, k: Kid): boolean {
  if (!AFTER_KIDS.includes(k.no) || !w.afterSeats[k.no]) return false;
  const st = w.seg?.type;
  if (st !== 'leave' && st !== 'after') return false;
  goAfter(w, k, w.afterExcused.has(k.no) ? '做完事情，去課後班' : '去課後班');
  return true;
}

// ---------- 週一朝會 ----------
export function mondayAssembly(w: School, seg: Segment) {
  const r = w.rng;
  const overrun = r.chance(0.8);
  const minutes = overrun ? r.int(10, 20) : 0;
  const startAt = w.studyAt + 6;
  const endAt = w.clock + seg.real + (overrun ? minutes * CLASS_SEC / 40 : -12);
  w.assemblyUntil = endAt;
  w.assemblyOn = false;
  w.later.push({ at: startAt, fn: () => {
    w.assemblyOn = true;
    w.sayText(w.teacher, '朝會了，大家下去排隊升旗！', 3.5);
    for (const k of w.kids) if (k.present && k.state === 'normal') lineUp(w, k);
    const p = w.staff.find((x) => x.id === 'T:校長');
    if (p) { if (!p.present) { p.present = true; p.x = w.map.office.x; p.y = w.map.office.y; } w.teacherTo(w.map.flagFront, '朝會講話', p); }
    w.teacherTo({ x: w.map.assembly[0].x - 1.5, y: w.map.assembly[0].y }, '帶學生參加朝會');
    w.later.push({ at: w.clock + 22, fn: () => { if (p) w.sayText(p, '升旗典禮開始，全體肅立！', 3.5); w.fx('bell', w.map.flagFront.x, w.map.flagFront.y); } });
    const speech = ['各位同學早安！', '上週有同學在走廊奔跑，這樣很危險……', '我小時候啊，每天都要走兩個小時去上學……', '還有，午餐不要浪費食物……', '再來講一下最近的天氣……', '另外，下課要記得多喝水……', '然後呢，我們再來談談品德教育……', '最後，我再補充幾點……', '還有一件事……', '真的最後一點……'];
    speech.forEach((l, i) => w.later.push({ at: w.clock + 32 + i * 16, fn: () => { if (p?.present && w.assemblyOn) w.sayText(p, l, 5); } }));
    for (let i = 0; i < 14; i++) w.later.push({ at: w.clock + 50 + i * 13, fn: () => {
      if (!w.assemblyOn) return;
      const k = r.pick(w.kids.filter((x) => x.task?.kind === 'line'));
      if (!k) return;
      const lateClass = w.seg?.type === 'class';
      w.sayText(k, r.pick(lateClass ? ['已經上課了欸……', '校長到底要講多久？', '第一節都要沒了……', '腳好痠……'] : ['好久喔……', '腳好痠……', '好熱……', '校長每次都講好久。', '（打哈欠）']), 2.5);
    } });
  } });
  w.later.push({ at: endAt, fn: () => {
    const p = w.staff.find((x) => x.id === 'T:校長');
    if (p?.present) { w.sayText(p, '好，今天就講到這裡，大家回教室。', 3.5); w.toOffice(p); }
    w.assemblyOn = false;
    for (const k of w.kids) if (k.task?.kind === 'line') { k.task = undefined; if (overrun && w.rng.chance(0.4)) w.sayText(k, '終於……', 2); }
    if (overrun) {
      w.addLog('event', [], `週一朝會校長講太久，拖到第一節上課 ${minutes} 分鐘，大家都在碎碎念。`);
      scene(w, `週一朝會校長講太久，拖了第一節 ${minutes} 分鐘`, 2 + minutes / 10, []);
      for (const k of w.kids) note(k, `朝會校長又講好久，拖到第一節 ${minutes} 分鐘。`, 0.9);
    }
    // 週一早上的英語小考，朝會完回教室再考
    if (w.semWeek >= 2 && !w.special) w.later.push({ at: w.clock + 30, fn: () => w.startTest('英語', 'quiz', 55) });
  } });
}

export function lineUp(w: School, k: Kid) {
  const i = Number(k.no) - 1;
  const p = w.map.assembly[i % w.map.assembly.length];
  w.setTask(k, { kind: 'line', label: '參加朝會升旗', dest: { ...p }, phase: 'go', until: Infinity, face: 1 });
}

// ---------- 週二早上老師開會 ----------
export function tuesdayMeeting(w: School, seg: Segment) {
  const r = w.rng;
  const t = w.teacher;
  const av = w.map.rooms.av;
  const base = w.studyAt;
  w.meetingOn = true;
  // 老師們隨機坐，但每個人一個位子
  const seats = r.shuffle(av.free!.slice(0, 39));
  const sit = (a: Agent, label = '開會') => {
    const p = seats.pop();
    if (!p) return;
    w.teacherTo(p, label, a);
    if (a.task) a.task.face = 1;
  };
  w.later.push({ at: base, fn: () => {
    w.sayText(t, '老師要去開會，大家在教室寫作業，不要吵喔！', 4);
    w.later.push({ at: w.clock + 5, fn: () => sit(t) });
  } });
  // 老師輪流派一人巡堂
  const pool = w.staff.filter((x) => /^T:(英語|自然|社會|體育|音樂|美勞|本土|資訊)$/.test(x.id));
  const patrol = pool[w.semWeek % pool.length];
  w.patrolId = patrol?.id;
  for (const s of w.staff) {
    if (!s.present || s.id === 'T:課後' || s.id === 'T:手球' || s.id === 'T:校長' || s === patrol) continue;
    w.later.push({ at: base + r.range(2, 18), fn: () => sit(s) });
  }
  // 校長主持會議
  const p = w.staff.find((x) => x.id === 'T:校長');
  if (p) {
    w.later.push({ at: base - 20, fn: () => { if (!p.present) { p.present = true; p.x = w.map.office.x; p.y = w.map.office.y; } } });
    w.later.push({ at: base + 2, fn: () => { w.teacherTo({ x: av.front.x - 1.6, y: av.front.y + 1.2 }, '主持會議', p); if (p.task) p.task.face = 3; } });
  }
  const agenda = [
    '各位老師早安，我們開始開會。',
    '第一件事，教務處報告：段考命題請在下週五前交到教務處。',
    '學務處報告：最近學生在走廊奔跑的情況很多，請各班多提醒。',
    '總務處報告：二樓的飲水機下週更換濾心，那兩天請學生到一樓裝水。',
    '輔導室提醒：這學期的親職講座時間已經公告在網站上。',
    '還有，午餐剩食太多，請各班導師加強宣導。',
    '另外，校內教師研習下週三下午舉行，請大家準時出席。',
    '最後，請老師們記得上下班簽到。以上，大家有沒有問題？',
  ];
  const studyReal = seg.real - (base - w.clock);
  const step = Math.max(6, (studyReal - 40) / agenda.length);
  agenda.forEach((l, i) => w.later.push({ at: base + 28 + i * step, fn: () => {
    if (!p?.present || !w.meetingOn) return;
    w.sayText(p, l, 5);
    // 老師們偶爾回應
    if (r.chance(0.45)) {
      const ts = w.allTeachers().filter((x) => x.task?.label === '開會' && x.task.phase === 'do');
      const who = ts.length ? r.pick(ts) : undefined;
      if (who) w.later.push({ at: w.clock + 3, fn: () => w.sayText(who, r.pick(['好。', '收到。', '（點頭）', '（低頭改作業）', '（偷偷打哈欠）', '請問那天要調課嗎？']), 3) });
    }
  } }));
  if (patrol) {
    w.later.push({ at: base + 12, fn: () => patrolRound(w, patrol) });
    w.later.push({ at: base + seg.real * 0.22, fn: () => patrolRound(w, patrol) });
  }
  w.later.push({ at: w.clock + seg.real - 6, fn: () => { w.meetingOn = false; } });
}

function patrolRound(w: School, t: Agent) {
  if (!w.meetingOn || !t.present) return;
  const m = w.map;
  const route: Pt[] = [{ x: 23, y: m.door.y + 2 }, { x: m.door.x, y: m.door.y + 1.6 }, { x: 10, y: m.teacherFront.y + 6 }, { x: m.door.x, y: m.door.y + 1.6 }, { x: 23, y: 21 }];
  const first = route.shift()!;
  w.setTask(t, { kind: 'roam', label: '巡堂', dest: first, phase: 'go', until: Infinity, route });
}

/** 巡堂老師進教室：沒在寫作業的人趕快回座位 */
export function patrolCheck(w: School, t: Agent) {
  if (!w.meetingOn || t.id !== w.patrolId || !w.inClassroom(t) || (w.patrolCd ?? 0) > w.clock) return;
  w.patrolCd = w.clock + 30;
  const r = w.rng;
  const loose = w.kids.filter((k) => k.present && w.inClassroom(k) && k.task?.kind !== 'homework' && k.state === 'normal');
  const lookout = w.kids.find((k) => k.present && w.inClassroom(k) && w.dist(k, t) < 9);
  if (lookout) w.sayText(lookout, '噓！老師來了！', 2.5);
  w.later.push({ at: w.clock + 2, fn: () => {
    if (loose.length) w.sayText(t, r.pick(['回座位寫作業！', '怎麼這麼吵？', '還在玩的回去坐好！']), 3);
    for (const k of loose) { const s = w.map.seats[k.no]; w.setTask(k, { kind: 'homework', label: '早自修寫作業', dest: { x: s.x, y: s.y }, phase: 'go', until: w.clock + r.range(40, 70), face: 1, doAnim: 'desk' }); }
  } });
}

/** 週二早自修：大部分人在座位寫作業 */
export function tuesdayDecide(w: School, k: Kid): boolean {
  if (!w.meetingOn || w.seg?.type !== 'arrive' || w.clock < w.studyAt || !w.rng.chance(0.65)) return false;
  const s = w.map.seats[k.no];
  w.setTask(k, { kind: 'homework', label: '早自修寫作業', dest: { x: s.x, y: s.y }, phase: 'go', until: w.clock + w.rng.range(40, 80), face: 1, doAnim: 'desk' });
  return true;
}

// ---------- 導師偷溜 ----------
export function teacherSneak(w: School, seg: Segment) {
  const r = w.rng;
  const t = w.teacher;
  w.setTask(t, { kind: 'sneak', label: '趁沒課偷偷溜出學校', dest: { ...w.map.gate }, phase: 'go', until: Infinity });
  w.teacherOut = true;
  w.addLog('world', [], '導師下午沒課，偷偷溜出學校了……');
  const back = w.clock + seg.real * r.range(0.55, 0.8);
  w.later.push({ at: back, fn: () => teacherBack(w) });
  // 被巡堂的校長看到
  if (r.chance(0.2)) w.later.push({ at: w.clock + seg.real * 0.4, fn: () => {
    if (!w.teacherOut) return;
    w.addLog('world', [], '校長巡堂時發現導師不在座位上……');
    scene(w, '導師偷溜出學校，被校長發現不在座位', 3, []);
  } });
}

export function teacherBack(w: School) {
  if (!w.teacherOut) return;
  const r = w.rng;
  const t = w.teacher;
  w.teacherOut = false;
  t.present = true; t.x = w.map.gate.x; t.y = w.map.gate.y;
  w.teacherTo(w.map.teacherDesk, '改作業');
  w.sayText(t, r.pick(['（手上多了一杯手搖飲）', '（提著一袋雞排回來）', '（若無其事地走回來）']), 4);
  w.addLog('world', [], '導師回來了，好像去買了東西。');
  const seen = w.kids.filter((k) => k.present && w.dist(k, t) < 12);
  if (seen.length) newGossip(w, '導師上課時間偷偷溜出去買東西！', [], seen.map((k) => k.no));
}

// ---------- 午餐菜色 ----------
const MAINS = ['殭屍炒大腸', '犀牛肉排', '火烤翻車魚', '烤人腿乾', '脆烤老鼠頭', '螢光咖哩', '蒜炒大王酸漿魷'];
const SIDES = ['西瓜炒蛋', '豪華三色豆', '九層塔炒電話線', '爛茄子', '酸菜豆腐', '綜合滷菜', '梅干釦子'];
const SOUPS = ['冰涼酸辣湯', '火熱綠豆湯', '香菇肉燥口味冰淇淋', '雞皮蛋糕', '內餡換成芝麻的奶皇包', '奶油皮蛋肥肉粥'];

/** 每道菜的反應；數字是好吃程度（負的是難吃） */
export const DISHES: Record<string, [number, string[]]> = {
  殭屍炒大腸: [-1, ['這個大腸會動欸！', '殭屍是哪裡來的啦！', '我不敢吃……']],
  西瓜炒蛋: [0, ['西瓜熱熱的好奇怪……', '其實還不錯吃？', '甜甜鹹鹹的……']],
  豪華三色豆: [-0.5, ['哪裡豪華了？', '又是三色豆……', '我把青豆挑掉。']],
  螢光咖哩: [0.5, ['咖哩在發光！', '吃完會不會變成螢火蟲？', '其實很好吃耶！']],
  九層塔炒電話線: [-0.5, ['電話線咬不斷啦！', '喂？喂？', '九層塔好香，但是電話線……']],
  爛茄子: [-1, ['這茄子是爛的吧……', '好噁……', '軟爛爛的。']],
  犀牛肉排: [0.3, ['犀牛肉好硬！', '真的是犀牛嗎？', '好大塊！']],
  蒜炒大王酸漿魷: [0.5, ['觸手好大！', '這隻魷魚比我的臉還大。', '好香喔！']],
  火烤翻車魚: [0.6, ['翻車魚翻車了。', '好香喔！', '魚刺好多……']],
  香菇肉燥口味冰淇淋: [-0.8, ['冰淇淋是鹹的！！', '香菇肉燥……冰淇淋……？', '吃一口就好……']],
  酸菜豆腐: [0.5, ['這個正常。', '終於有正常的菜了。', '好下飯。']],
  綜合滷菜: [0.8, ['滷蛋給我！', '好下飯！', '我要再一碗。']],
  烤人腿乾: [-1, ['這……是什麼的腿？', '我不敢吃……', '看起來好像……算了不要想。']],
  奶油皮蛋肥肉粥: [-0.8, ['這個組合是誰想的？', '肥肉好多……', '皮蛋配奶油……']],
  冰涼酸辣湯: [0, ['酸辣湯怎麼是冰的？', '冰的酸辣湯其實很解渴？', '好奇怪的感覺。']],
  火熱綠豆湯: [0, ['綠豆湯好燙！', '這種天氣喝熱綠豆湯……', '嘴巴燙到了！']],
  雞皮蛋糕: [-0.3, ['蛋糕上面有雞皮……', '雞皮好脆！', '甜點為什麼有雞皮？']],
  脆烤老鼠頭: [-1, ['老鼠頭！！！', '我要吐了……', '卡滋卡滋。']],
  梅干釦子: [-0.6, ['釦子咬不動啦！', '這是梅干扣肉吧？肉呢？', '我的牙齒……']],
  內餡換成芝麻的奶皇包: [0.2, ['我的奶皇呢？', '芝麻包就芝麻包，幹嘛叫奶皇包。', '其實芝麻也不錯。']],
};

export const MENU_ALL = [...MAINS, ...SIDES, ...SOUPS];

export function pickMenu(w: School) {
  const r = w.rng;
  w.menu = [r.pick(MAINS), r.pick(SIDES), r.pick(SOUPS)];
  w.addLog('world', [], `今天的午餐：${w.menu.join('、')}。`);
  const worst = w.menu.slice().sort((a, b) => DISHES[a][0] - DISHES[b][0])[0];
  if (DISHES[worst][0] <= -1) scene(w, `午餐出現「${worst}」，全班崩潰`, 2.5, []);
}

/** 吃飯時對菜色的反應 */
export function dishComment(w: School, k: Kid) {
  const r = w.rng;
  if (!w.menu?.length) return;
  const dish = r.pick(w.menu);
  const [taste, lines] = DISHES[dish];
  // 15 什麼都吃
  const t = k.no === '15' ? Math.abs(taste) + 0.5 : taste;
  w.sayText(k, k.no === '15' && taste < 0 ? `${dish}好好吃！再一碗！` : r.pick(lines), 3);
  k.mood = clamp(k.mood + t * 3, 0, 100);
  note(k, `今天午餐有${dish}，${t > 0.3 ? '好好吃！' : t < -0.5 ? '超難吃……' : '味道怪怪的。'}`, Math.abs(t) + 0.3);
}

// 型別輔助：讓 world.ts 的欄位型別引用
export type AfterSeats = Record<string, Seat>;

// ---------- 11 的班級日誌 ----------
/** 每節課結束：11 拿班級日誌給剛剛上課的老師簽 */
export function signLog(w: School, teacherId: string) {
  const k = w.kid('11');
  if (!k?.present || k.state !== 'normal' || w.test || k.task?.kind === 'broadcast') return;
  w.setTask(k, { kind: 'signLog', label: '拿班級日誌給老師簽名', target: teacherId, phase: 'go', until: w.clock + 60 });
}

export function signLogMeet(w: School, k: Kid, t: Agent) {
  const r = w.rng;
  w.sayText(k, '老師，請簽班級日誌。', 2.5);
  w.later.push({ at: w.clock + 2, fn: () => { if (t.present) w.sayText(t, r.pick(['好。', '（簽名）', '好，拿去。', '今天上課有點吵喔。']), 2.5); } });
  w.later.push({ at: w.clock + 3.5, fn: () => {
    if (k.task?.kind === 'signLog') k.task = undefined;
    if (w.seg?.type === 'leave' && w.weekday === 2) deliverLog(w);
  } });
}

/** 週三放學：11 把班級日誌交到辦公室給校長 */
export function deliverLog(w: School) {
  const k = w.kid('11');
  if (!k?.present || k.state !== 'normal') return;
  const p = w.staff.find((x) => x.id === 'T:校長');
  const dest = p?.present ? { x: p.x + 0.9, y: p.y + 0.3 } : { ...w.officeSeat(p ?? w.teacher) };
  w.setTask(k, { kind: 'deliverLog', label: '把班級日誌交到辦公室給校長', dest, phase: 'go', until: w.clock + 400 });
}

export function deliverLogArrived(w: School, k: Kid) {
  const p = w.staff.find((x) => x.id === 'T:校長');
  if (p?.present && w.dist(p, k) < 3) {
    w.sayText(k, '校長，這是這週的班級日誌。', 3);
    w.later.push({ at: w.clock + 2.2, fn: () => w.sayText(p, '好，辛苦了。', 2.5) });
  } else w.sayText(k, '（把班級日誌放在校長桌上）', 3);
  note(k, '把班級日誌交到辦公室給校長。', 0.6);
  w.later.push({ at: w.clock + 4, fn: () => { if (k.task?.kind === 'deliverLog') k.task = undefined; } });
}

// ---------- 中午去自然教室 ----------
export const SCI_FANS = ['01', '02', '12', '14', '16', '17', '19', '20'];

/** 12:15 左右自然老師回自然教室，有些人帶便當過去一起吃 */
export function sciLunch(w: School, seg: Segment) {
  const at = ((12 * 60 + 15) - seg.start) / (seg.end - seg.start) * seg.real;
  w.sciLunch = new Set();
  w.later.push({ at: w.clock + at, fn: () => {
    const t = w.staff.find((x) => x.id === 'T:自然');
    if (!t?.present || w.seg?.type !== 'lunch') return;
    const room = w.map.rooms.sci;
    w.teacherTo(room.front, '吃完午餐，回自然教室', t);
    for (const no of SCI_FANS) {
      const k = w.kid(no);
      if (!k?.present || k.state !== 'normal' || !w.rng.chance(0.35)) continue;
      const s = room.seats?.[no];
      if (!s) continue;
      w.sciLunch.add(no);
      w.later.push({ at: w.clock + w.rng.range(5, 20), fn: () => {
        if (k.task?.kind !== 'eat' && k.task?.kind !== 'getLunch' && k.task) return;
        w.setTask(k, { kind: 'eat', label: '帶便當去自然教室，和自然老師一起吃', dest: { x: s.x, y: s.y }, phase: 'go', until: w.clock + 9999, face: s.face, doAnim: 'desk' });
        note(k, '中午帶便當去自然教室，跟自然老師一起吃飯。', 1.5);
      } });
    }
    if (w.sciLunch.size) w.addLog('world', [...w.sciLunch], `${[...w.sciLunch].map((no) => w.callName(w.kid(no)!)).join('、')} 帶便當去自然教室跟自然老師一起吃飯。`);
  } });
}

/** 午休：在自然教室待著聊天（要練手球的人不會留） */
export function sciNap(w: School, k: Kid, dur: number): boolean {
  if (!w.sciLunch?.has(k.no)) return false;
  const s = w.map.rooms.sci.seats?.[k.no];
  if (!s) return false;
  w.setTask(k, { kind: 'sciChat', label: '午休留在自然教室聊天', dest: { x: s.x, y: s.y }, phase: 'go', until: w.clock + dur, face: s.face, doAnim: 'desk' });
  return true;
}

export function sciChatTick(w: School, k: Kid): boolean {
  const t = k.task;
  if (t?.kind !== 'sciChat') return false;
  k.anim = 'desk';
  if (w.clock >= (t.next ?? 0)) {
    t.next = w.clock + w.rng.range(10, 18);
    const tt = w.staff.find((x) => x.id === 'T:自然');
    const mates = w.kids.filter((o) => o !== k && o.task?.kind === 'sciChat');
    if (tt?.present && w.inLessonRoomOf(tt, 'sci') && w.rng.chance(0.4)) w.converse(k, tt);
    else if (mates.length && w.rng.chance(0.5)) w.converse(k, w.rng.pick(mates));
  }
  if (w.clock >= t.until) k.task = undefined;
  return true;
}

// ---------- 鬼抓人 ----------
export interface TagGame { id: number; members: string[]; it: string; zone: { x0: number; y0: number; x1: number; y1: number }; hid: string[]; hider?: string }

export function startTag(w: School, k: Kid): boolean {
  const r = w.rng;
  const friends = w.kids
    .filter((o) => o !== k && o.present && o.state === 'normal' && w.free(o) && w.reachable(o) && w.liking(k.no, o.no) > 0.25)
    .sort((a, b) => w.liking(k.no, b.no) - w.liking(k.no, a.no))
    .slice(0, r.int(3, 5));
  if (friends.length < 3) return false;
  const m = w.map;
  const zone = { x0: m.court.x0, y0: m.court.y0 - 1, x1: 29, y1: m.gate.y - 3 };
  const g: TagGame = { id: ++w.tagSeq, members: [k.no, ...friends.map((o) => o.no)], it: r.pick(friends).no, zone, hid: [] };
  // 偶爾有一個人會躲進廁所
  if (r.chance(0.3)) g.hider = r.pick(g.members.filter((no) => no !== g.it));
  w.tagGames.push(g);
  const names = g.members.map((no) => w.callName(w.kid(no)!)).join('、');
  w.sayText(k, r.pick(['來玩鬼抓人！', '要不要玩鬼抓人？', '鬼抓人！誰要玩？']), 3);
  for (const no of g.members) {
    const o = w.kid(no)!;
    const p = w.randomIn(zone);
    w.setTask(o, { kind: 'tag', label: no === g.it ? '玩鬼抓人（當鬼）' : '玩鬼抓人', target: String(g.id), dest: p, phase: 'go', until: w.clock + 400 });
    note(o, '下課跟大家玩鬼抓人。', 0.6);
  }
  w.addLog('world', g.members, `${names} 一起玩鬼抓人，${w.callName(w.kid(g.it)!)} 當鬼。`);
  return true;
}

export function tagTick(w: School, k: Kid, dt: number): boolean {
  const t = k.task;
  if (t?.kind !== 'tag') return false;
  const r = w.rng;
  const g = w.tagGames.find((x) => String(x.id) === t.target);
  if (!g) { k.task = undefined; return true; }
  const isIt = g.it === k.no;
  t.label = isIt ? '玩鬼抓人（當鬼）' : '玩鬼抓人';
  if ((t.lap ?? 0) > w.clock) { k.anim = 'idle'; return true; } // 被抓到，停一下
  const runners = g.members.map((no) => w.kid(no)!).filter((o) => o !== k && o.present && o.task?.kind === 'tag' && !g.hid.includes(o.no));
  if (isIt) {
    let best: Kid | undefined; let bd = 99;
    for (const o of runners) { const d = w.dist(o, k); if (d < bd) { bd = d; best = o; } }
    if (!best) { k.anim = 'idle'; return true; }
    if (bd < 0.8) {
      g.it = best.no;
      w.sayText(k, r.pick(['抓到你了！', '換你當鬼！', '哈哈，抓到了！']), 2);
      w.sayText(best, r.pick(['啊！被抓到了！', '可惡！', '不算不算！']), 2);
      if (best.task) best.task.lap = w.clock + 2;
      t.lap = w.clock + 1;
      t.path = [];
      return true;
    }
    if ((t.next ?? 0) < w.clock || !t.path?.length) { t.next = w.clock + 0.8; t.path = findPathTo(w, k, best) ?? []; }
    k.anim = 'walk';
    w.moveAlong(k, dt, w.speedOf(k) * 1.15);
    return true;
  }
  const it = w.kid(g.it);
  const d = it ? w.dist(it, k) : 99;
  if (it && d < 4) {
    // 有時候跑去廁所躲起來，結果沒發現上課了
    if (g.hider === k.no && !g.hid.includes(k.no) && d < 2.5) {
      g.hid.push(k.no);
      const p = r.pick(w.map.toilets);
      w.setTask(k, { kind: 'hideToilet', label: '躲到廁所裡（玩鬼抓人）', dest: { x: p.x, y: p.y }, phase: 'go', until: w.clock + 200, face: 1 });
      return true;
    }
    if ((t.next ?? 0) < w.clock || !t.path?.length) {
      t.next = w.clock + 1.2;
      const ax = k.x - it.x, ay = k.y - it.y, n = Math.hypot(ax, ay) || 1;
      for (let i = 0; i < 6; i++) {
        const p = { x: k.x + (ax / n) * 3 + r.range(-2, 2), y: k.y + (ay / n) * 3 + r.range(-2, 2) };
        const z = g.zone;
        if (p.x < z.x0 || p.x > z.x1 || p.y < z.y0 || p.y > z.y1) continue;
        const path = findPathTo(w, k, p);
        if (path) { t.path = path; break; }
      }
    }
    k.anim = 'walk';
    w.moveAlong(k, dt, w.speedOf(k) * 1.1);
  } else {
    k.anim = 'idle';
    if ((t.next ?? 0) < w.clock) { t.next = w.clock + r.range(6, 12); if (r.chance(0.3)) w.sayText(k, r.pick(['來抓我啊！', '抓不到～', '鬼在哪裡？']), 2); }
  }
  return true;
}

/** 躲進廁所：不知道上課了，過一陣子才出來 */
export function hideArrived(w: School, k: Kid) {
  k.present = false; k.task = undefined;
  k.hiddenUntil = w.clock + w.rng.range(60, 140);
  k.lateReason = 'hide';
}

function findPathTo(w: School, k: Kid, p: Pt) {
  return findPath(w.map, k.x, k.y, p.x, p.y, 1500);
}
