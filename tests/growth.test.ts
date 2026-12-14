import { describe, it, expect } from 'vitest';
import { School } from '../src/school/world';
import { praise } from '../src/school/play';
import { gv, growthOf, stageOf } from '../src/school/growth';

const parts = { body: ['char/body/Body_01.png'], eyes: ['char/eyes/Eyes_01.png'], acc: [], outfit: ['char/outfit/Outfit_01_01.png'], hair: ['char/hair/Hairstyle_01_01.png'] };

describe('成長', () => {
  it('每天陪伴的學生會慢慢改變，沒陪的維持原樣；存檔會保留', () => {
    const w = new School(4); w.populate(parts);
    let g = 0;
    while (w.week <= 2 && g++ < 3000000) {
      w.advance(1, 1);
      if (g % 900 === 0 && !w.night) { w.meta.stars = 9; praise(w, '05'); if (w.seg?.type === 'class') w.command('05', 'study'); }
    }
    const k = w.kid('05')!;
    expect(gv(k)).toBeGreaterThan(0.15);
    expect(gv(k)).toBeLessThan(0.6); // 兩週內不會一下子變太多
    expect(stageOf(k).n).toBeGreaterThanOrEqual(1);
    expect(growthOf(k).care.praise).toBeGreaterThanOrEqual(8);
    expect(w.log.some((e) => e.type === 'growth' && e.actors[0] === '05')).toBe(true);
    for (const o of w.kids) if (o.no !== '05') expect(gv(o)).toBeLessThanOrEqual(0.001);
    expect(w.reports[0].items.some((i) => i.title === '你的陪伴')).toBe(true);
    const w2 = School.deserialize(w.serialize());
    expect(gv(w2.kid('05')!)).toBeCloseTo(gv(k), 5);
  });
});
