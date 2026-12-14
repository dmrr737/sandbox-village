/** 班級週報：每週五放學後整理本週大事 */
import type { School, Kid } from './world';
import { orderContest, settleMission } from './play';
import { growthReport } from './growth';
import { SEMESTER_WEEKS } from './schedule';

export interface ReportItem { title: string; icon: string; who: string[]; text: string }
export interface Report { week: number; semester: number; semWeek: number; items: ReportItem[]; headline: string }

const top = (w: School, f: (k: Kid) => number): [Kid, number] | undefined => {
  let best: Kid | undefined; let v = 0;
  for (const k of w.kids) { const x = f(k); if (x > v) { v = x; best = k; } }
  return best ? [best, v] : undefined;
};

export function makeReport(w: School): Report {
  const name = (k: Kid) => w.callName(k);
  const weekStart = w.day - w.weekday;
  const items: ReportItem[] = [];

  const mis = top(w, (k) => (k.wk?.mischief ?? 0) + (k.wk?.scolded ?? 0) * 1.5);
  items.push(mis
    ? { title: '本週搗蛋王', icon: 'gloom', who: [mis[0].no], text: `${name(mis[0])}：上課搗蛋 ${mis[0].wk?.mischief ?? 0} 次，被老師罵 ${mis[0].wk?.scolded ?? 0} 次。` }
    : { title: '本週搗蛋王', icon: 'gloom', who: [], text: '本週大家都很乖，從缺！' });

  const fight = top(w, (k) => k.wk?.fights ?? 0);
  items.push(fight
    ? { title: '本週吵架王', icon: 'anger', who: [fight[0].no], text: `${name(fight[0])}：吵了 ${fight[1]} 次架。` }
    : { title: '本週吵架王', icon: 'anger', who: [], text: '本週沒有人吵架，真是和平的一週。' });

  // 進步獎：本週的成績和以前同科目的平均比
  let best: { k: Kid; diff: number; subj: string; score: number } | undefined;
  for (const k of w.kids) {
    for (const [subj, list] of Object.entries(k.grades)) {
      const now = list.filter((g) => g.day !== undefined && g.day >= weekStart);
      const before = list.filter((g) => g.day === undefined || g.day < weekStart).slice(-4);
      if (!now.length || !before.length) continue;
      const avg = before.reduce((s, g) => s + g.score, 0) / before.length;
      const score = Math.max(...now.map((g) => g.score));
      const diff = score - avg;
      if (diff > (best?.diff ?? 4)) best = { k, diff, subj, score };
    }
  }
  items.push(best
    ? { title: '本週進步獎', icon: 'sparkle', who: [best.k.no], text: `${name(best.k)}：${best.subj}考了 ${best.score} 分，比之前平均多了 ${Math.round(best.diff)} 分！` }
    : { title: '本週進步獎', icon: 'sparkle', who: [], text: '本週沒有明顯進步的人，下週加油！' });

  const pop = top(w, (k) => k.wk?.chats ?? 0);
  if (pop) items.push({ title: '本週人氣王', icon: 'notes', who: [pop[0].no], text: `${name(pop[0])}：被同學找去聊天 ${pop[1]} 次。` });

  const good = top(w, (k) => k.wk?.helped ?? 0);
  if (good) items.push({ title: '本週好人好事', icon: 'heart', who: [good[0].no], text: `${name(good[0])}：關心、安慰同學 ${good[1]} 次。` });

  const late = top(w, (k) => k.wk?.late ?? 0);
  if (late && late[1] >= 2) items.push({ title: '本週遲到王', icon: 'excl', who: [late[0].no], text: `${name(late[0])}：下課玩太久，上課遲到 ${late[1]} 次。` });

  const g = w.gossip.filter((x) => x.day >= weekStart).sort((a, b) => b.known.length - a.known.length)[0];
  if (g && g.known.length >= 5) {
    const text = g.text.replace(/\{(\d\d)\}/g, (_, no) => { const k = w.kid(no); return k ? name(k) : no + '號'; });
    items.push({ title: "本週最熱門八卦", icon: "question", who: g.about, text: `「${text.replace(/[。！]+$/, "")}」（${g.known.length} 個人知道）` });
  }

  const sc = w.scenes.filter((x) => x.day >= weekStart).sort((a, b) => b.score - a.score)[0];
  items.push(sc
    ? { title: '本週名場面', icon: 'sun', who: sc.actors, text: `${sc.text}！` }
    : { title: '本週名場面', icon: 'sun', who: [], text: '本週平平淡淡，沒有什麼名場面。' });

  const oc = orderContest(w);
  items.push({ title: '秩序比賽', icon: oc.rank === 1 ? 'heart' : oc.rank === 2 ? 'blush' : 'drop', who: [], text: `六丙 ${oc.me} 分、六甲 ${oc.a} 分、六乙 ${oc.b} 分。${oc.rank === 1 ? '六丙第一名，拿到榮譽獎狀！' : oc.rank === 2 ? '六丙第二名，差一點點。' : '六丙第三名，下週少吵架、少被罵就會進步。'}` });
  w.addLog('event', [], `本週秩序比賽第 ${oc.rank} 名（${oc.me} 分）。`);
  if (oc.rank === 1) w.meta.stars += 2;
  const ms = settleMission(w, oc.rank);
  if (ms) items.push({ title: ms.ok ? '本週任務：達成！' : '本週任務：沒有達成', icon: ms.ok ? 'sparkle' : 'dots', who: [], text: `${ms.text}。${ms.ok ? '星星 +3！' : '下週再挑戰。'}` });

  items.push(...growthReport(w, w.semWeek === SEMESTER_WEEKS));

  const headline = sc ? `${sc.text}！` : '平靜的一週';
  return { week: w.week, semester: w.semester, semWeek: w.semWeek, items, headline };
}
