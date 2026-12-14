/**
 * 成長：學生會因為玩家的陪伴（稱讚、提醒、勸架）慢慢改變，
 * 被冷落、常被罵、常常心情差的人則會慢慢變差。變化很慢，以「週」為單位才看得出來。
 */
import type { School, Kid } from './world';
import type { ReportItem } from './report';
import { note, scene } from './social';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Growth {
  /** 成長值：-0.4（越來越糟）～ 1（脫胎換骨），0 是原本的樣子 */
  v: number;
  /** 到過的最高階段（避免同一個里程碑重複通知） */
  top: number;
  low?: boolean;
  /** 玩家的陪伴累計 */
  care: { praise: number; study: number; calm: number; friend: number };
  /** 這週開始時的成長值、這週的陪伴次數、上週的搗蛋次數 */
  wk0: number; wkCare: number; lastMis?: number;
  /** 這學期開始時的成長值 */
  sem0: number;
  /** 今天玩家有沒有理他 */
  touched?: boolean;
  /** 今天聽了幾次指示（每天只有前三次算數） */
  dayCmd?: number;
  /** 因為成長而準時到校的次數 */
  onTime?: number;
  /** 提醒讀書的次數（考完該科就歸零） */
  coached: Record<string, number>;
  /** 改變紀錄 */
  log: { day: number; text: string }[];
}

export const growthOf = (k: Kid): Growth => (k.grow ??= { v: 0, top: 0, care: { praise: 0, study: 0, calm: 0, friend: 0 }, wk0: 0, wkCare: 0, sem0: 0, coached: {}, log: [] });
/** 成長值（沒有紀錄就是 0） */
export const gv = (k: Kid): number => k.grow?.v ?? 0;

const STAGES: [number, string][] = [[0.85, '脫胎換骨'], [0.6, '進步很多'], [0.35, '越來越穩重'], [0.15, '有一點點改變']];
export function stageOf(k: Kid): { n: number; label: string } {
  const v = gv(k);
  if (v <= -0.15) return { n: -1, label: '最近不太對勁' };
  for (let i = 0; i < STAGES.length; i++) if (v >= STAGES[i][0]) return { n: STAGES.length - i, label: STAGES[i][1] };
  return { n: 0, label: '老樣子' };
}

type Issue = 'late' | 'move' | 'sleep' | 'hw' | 'temper' | 'shy' | 'none';
/** 這個學生最明顯的毛病 */
export function issueOf(w: School, k: Kid): Issue {
  const p = w.prof(k.no);
  const d = w.data(k.no);
  if (p.late) return 'late';
  if ((p.cls.leaveSeat ?? 0) + (p.cls.shout ?? 0) >= 0.04) return 'move';
  if (d.conflict >= 0.5) return 'temper';
  if (d.homework < 0.7) return 'hw';
  if ((p.cls.sleep ?? 0) + (p.cls.sleepAfternoon ?? 0) >= 0.04) return 'sleep';
  if (p.obey < 0.5) return 'shy';
  return 'none';
}

const UP: Record<Issue, string[]> = {
  late: ['開始想早一點出門', '遲到的次數變少了', '幾乎不遲到了', '現在每天準時到校'],
  move: ['上課比較坐得住了', '上課搗蛋的次數變少了', '上課認真很多', '變成上課很專心的學生'],
  sleep: ['上課比較不會打瞌睡了', '上課睡覺的次數變少了', '上課精神好很多', '上課幾乎不睡覺了'],
  hw: ['開始記得寫作業', '缺交作業的次數變少了', '作業幾乎都有交', '現在每天準時交作業'],
  temper: ['比較不容易生氣了', '吵架的次數變少了', '脾氣好很多', '變得很會跟同學相處'],
  shy: ['比較願意聽別人說話了', '比較願意開口了', '變得開朗一些', '變得很有自信'],
  none: ['好像更有自信了', '做事更認真了', '變得更可靠了', '變成大家的榜樣'],
};
const UP_DIARY: Record<Issue, string> = {
  late: '最近常被稱讚，想試著早一點出門，不要再遲到了。',
  move: '最近常被稱讚，上課想試著坐好一點。',
  sleep: '最近常被稱讚，上課想試著不要睡著。',
  hw: '最近常被稱讚，想把作業好好寫完。',
  temper: '最近常被稱讚，想試著不要那麼容易生氣。',
  shy: '最近常被稱讚，好像比較敢說話了。',
  none: '最近常被稱讚，想要做得更好。',
};

function record(w: School, k: Kid, text: string) {
  const g = growthOf(k);
  g.log.push({ day: w.day, text });
  if (g.log.length > 8) g.log.shift();
}

/** 成長值增減，跨過門檻就通知 */
export function grow(w: School, k: Kid, amt: number) {
  const g = growthOf(k);
  g.v = clamp(g.v + amt, -0.4, 1);
  const st = stageOf(k);
  if (st.n > g.top) {
    g.top = st.n;
    const text = UP[issueOf(w, k)][st.n - 1];
    w.addLog('growth', [k.no], `${w.callName(k)} ${text}。（${st.label}）`);
    note(k, UP_DIARY[issueOf(w, k)], 3);
    record(w, k, text);
    if (st.n >= 2) scene(w, `${w.callName(k)} ${text}`, 2 + st.n * 0.4, [k.no]);
  }
  if (st.n < 0 && !g.low) {
    g.low = true;
    w.addLog('growth', [k.no], `${w.callName(k)} 最近不太對勁，好像很久沒有人關心他了。`);
    note(k, '最近做什麼都不順，也沒有人注意到我。', 2.5);
    record(w, k, '最近不太對勁');
  }
  if (st.n >= 0 && g.low && g.v > -0.05) { g.low = false; record(w, k, '慢慢恢復精神了'); }
}

/** 玩家稱讚 */
export function onPraise(w: School, k: Kid) {
  const g = growthOf(k);
  g.care.praise++; g.wkCare++; g.touched = true;
  grow(w, k, 0.02);
}

/** 玩家下指示而且學生答應了 */
export function onObey(w: School, k: Kid, kind: string) {
  const g = growthOf(k);
  if (kind === 'study') g.care.study++;
  else if (kind === 'calm') g.care.calm++;
  else if (kind === 'friend') g.care.friend++;
  else return;
  g.wkCare++; g.touched = true;
  g.dayCmd = (g.dayCmd ?? 0) + 1;
  if (g.dayCmd <= 3) grow(w, k, 0.005);
}

/** 上課時照著「認真讀書」的指示上完一節課 */
export function onCoached(k: Kid, subject: string, n = 1) {
  const g = growthOf(k);
  g.coached[subject] = (g.coached[subject] ?? 0) + n;
}

/** 考試成績出來：告訴玩家提醒有沒有用 */
export function onGrade(w: School, k: Kid, subject: string, score: number, before: number[], kindName: string) {
  const g = growthOf(k);
  const n = g.coached[subject] ?? 0;
  g.coached[subject] = 0;
  if (!before.length) return;
  const avg = before.reduce((a, b) => a + b, 0) / before.length;
  const diff = Math.round(score - avg);
  if (n > 0 && diff >= 5) {
    w.addLog('growth', [k.no], `${w.callName(k)} 被提醒認真讀書之後，${subject}${kindName}考了 ${score} 分，比平常進步 ${diff} 分！`);
    note(k, `有人提醒我要認真讀${subject}，結果真的考得比較好！`, 3);
    record(w, k, `${subject}${kindName} ${score} 分（進步 ${diff} 分）`);
    grow(w, k, 0.02);
  } else if (n > 0 && diff <= -5) {
    note(k, `明明有認真讀${subject}，還是考不好……下次再努力。`, 2);
  } else if (diff >= 8 && gv(k) >= 0.15) {
    grow(w, k, 0.01);
  }
}

/** 每天放學後：沒人理的慢慢回到原樣；常被罵、心情很差的會往下掉 */
export function growthNight(w: School) {
  for (const k of w.kids) {
    const g = growthOf(k);
    if (!g.touched) {
      if (g.v > 0) g.v = Math.max(0, g.v - 0.003);
      else if (g.v < 0) g.v = Math.min(0, g.v + 0.002);
    }
    let down = 0;
    if (k.scolded >= 3) down += 0.005;
    if (k.mood < 35) down += 0.005;
    if (down && !g.touched) grow(w, k, -down);
    g.touched = false; g.dayCmd = 0;
  }
}

/** 週報：本週成長最多的人；學期最後一週再加上「這學期誰變了」 */
export function growthReport(w: School, lastWeek: boolean): ReportItem[] {
  const items: ReportItem[] = [];
  const name = (k: Kid) => w.callName(k);
  let best: Kid | undefined;
  for (const k of w.kids) if (growthOf(k).wkCare > 0 && (!best || gv(k) - growthOf(k).wk0 > gv(best) - growthOf(best).wk0)) best = k;
  if (best) {
    const g = growthOf(best);
    const mis = best.wk?.mischief ?? 0;
    const cmp = g.lastMis !== undefined && mis < g.lastMis ? `上課搗蛋從上週 ${g.lastMis} 次變成 ${mis} 次。` : '';
    items.push({ title: '你的陪伴', icon: 'heart', who: [best.no], text: `${name(best)}：這週你陪了他 ${g.wkCare} 次，現在是「${stageOf(best).label}」。${cmp}` });
  } else {
    items.push({ title: '你的陪伴', icon: 'dots', who: [], text: '這週你沒有稱讚或提醒任何人。點一位學生試試看，他們會慢慢改變。' });
  }
  if (lastWeek) {
    const sorted = [...w.kids].sort((a, b) => (gv(b) - growthOf(b).sem0) - (gv(a) - growthOf(a).sem0));
    const ups = sorted.filter((k) => gv(k) - growthOf(k).sem0 >= 0.1).slice(0, 3);
    const downs = sorted.filter((k) => gv(k) - growthOf(k).sem0 <= -0.1).slice(-2);
    const line = (k: Kid) => { const st = stageOf(k); const last = growthOf(k).log.slice(-1)[0]?.text; return `${name(k)}（${st.label}${last ? '：' + last : ''}）`; };
    items.push({ title: '這學期誰變了', icon: 'sparkle', who: ups.map((k) => k.no), text: ups.length ? `進步最多：${ups.map(line).join('、')}。${downs.length ? `需要多關心：${downs.map(name).join('、')}。` : ''}` : `這學期沒有人有明顯的改變。${downs.length ? `需要多關心：${downs.map(name).join('、')}。` : ''}下學期多稱讚、多提醒，看看誰會不一樣。` });
  }
  for (const k of w.kids) { const g = growthOf(k); g.wk0 = g.v; g.wkCare = 0; g.lastMis = k.wk?.mischief ?? 0; if (lastWeek) g.sem0 = g.v; }
  return items;
}
