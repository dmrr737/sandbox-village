import { expect, it } from 'vitest';
import { School } from '../src/school/world';

const parts = {
  body: ['char/body/Body_01.png'], eyes: ['char/eyes/Eyes_01.png'], acc: ['char/acc/Accessory_15_Glasses_01.png'],
  outfit: ['char/outfit/Outfit_01_01.png'], hair: ['char/hair/Hairstyle_01_01.png', 'char/hair/Hairstyle_04_01.png'],
};

it('跑兩週：作息、考試、事件都正常', () => {
  const w = new School(42);
  w.populate(parts);
  const seen = new Set<string>();
  const acts: Record<string, number> = {};
  let guard = 0;
  while (w.week < 3 && guard++ < 400000) {
    w.advance(1, 1);
    if (w.segment) seen.add(w.segment.type);
    for (const k of w.kids) if (k.task) acts[k.task.kind] = (acts[k.task.kind] ?? 0) + 1;
  }
  for (const k of w.kids) for (const v of [k.x, k.y, k.stamina, k.mood, k.focus]) expect(Number.isFinite(v)).toBe(true);
  expect([...seen].sort()).toEqual(['after', 'arrive', 'break', 'class', 'leave', 'lunch', 'nap']);
  const k1 = w.kid('11')!, k8 = w.kid('08')!;
  console.log('11 號成績', JSON.stringify(k1.grades));
  console.log('08 號成績', JSON.stringify(k8.grades));
  console.log('活動', acts);
  const types: Record<string, number> = {};
  w.log.forEach((e) => (types[e.type] = (types[e.type] ?? 0) + 1));
  console.log(types);
  console.log(w.log.filter((e) => !['world', 'test'].includes(e.type)).slice(-25).map((e) => e.text).join('\n'));
  expect(k1.grades['英語'].length).toBeGreaterThan(0);
  const s = School.deserialize(w.serialize());
  s.advance(100, 100);
});
