import { expect, it } from 'vitest';
import { School } from '../src/school/world';
const parts = { body: ['b/Body_01.png'], eyes: ['e'], acc: ['a'], outfit: ['o/Outfit_01_01.png'], hair: ['h/Hairstyle_01_01.png', 'h/Hairstyle_04_01.png'] };
it('16 號比較常找社會、自然老師', () => {
  const w = new School(5);
  w.populate(parts);
  const count: Record<string, number> = {};
  let last = '';
  for (let i = 0; i < 5 * 4200 && w.week < 2; i++) {
    w.advance(1, 1);
    const t = w.kid('16')!.task;
    const key = t?.kind === 'teacherChat' ? t.target! : '';
    if (key && key !== last) count[key] = (count[key] ?? 0) + 1;
    last = key;
  }
  console.log(count);
  expect((count['T:社會'] ?? 0) + (count['T:自然'] ?? 0)).toBeGreaterThan(count['T'] ?? 0);
});
