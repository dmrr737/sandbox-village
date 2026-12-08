import dialogue from '../data/dialogue.json';
import type { Npc } from './types';
import type { World } from './world';

interface Group {
  when?: { relation?: 'friend' | 'enemy' | 'neutral'; mood?: 'good' | 'bad'; trait?: string };
  lines: string[];
}
const DATA = dialogue as Record<string, Group[]>;

/** 依情境、心情、關係、特質挑一句台詞，並把 {target} 換成名字 */
export function pickLine(w: World, n: Npc, situation: string, target?: Npc): string | null {
  const groups = DATA[situation];
  if (!groups) return null;
  const relV = target ? w.relV(n.id, target.id) : 0;
  const relation = relV >= 30 ? 'friend' : relV <= -30 ? 'enemy' : 'neutral';
  const m = w.mood(n);
  const mood = m >= 65 ? 'good' : m <= 35 ? 'bad' : undefined;
  const specific: Group[] = [];
  const fallback: Group[] = [];
  for (const g of groups) {
    if (!g.when) { fallback.push(g); continue; }
    const ok = (!g.when.relation || g.when.relation === relation)
      && (!g.when.mood || g.when.mood === mood)
      && (!g.when.trait || n.traits.includes(g.when.trait));
    if (ok) specific.push(g);
  }
  let pool: Group[] = specific.length && (!fallback.length || w.rng.chance(0.7)) ? specific : fallback;
  if (!pool.length) pool = specific;
  if (!pool.length) return null;
  const g = w.rng.pick(pool);
  return w.rng.pick(g.lines).replace(/\{target\}/g, target?.name ?? '');
}
