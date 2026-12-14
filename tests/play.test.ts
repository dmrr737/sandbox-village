import { describe, it, expect } from 'vitest';
import { School } from '../src/school/world';
import { praise, treat, answerQuiz, STICKERS, birthdayOf } from '../src/school/play';

const parts = { body: ['char/body/Body_01.png'], eyes: ['char/eyes/Eyes_01.png'], acc: [], outfit: ['char/outfit/Outfit_01_01.png'], hair: ['char/hair/Hairstyle_01_01.png'] };

describe('貼紙、星星、小考驗', () => {
  it('一週下來會拿到貼紙、每天有小考驗、存檔會保留', () => {
    const w = new School(3); w.populate(parts);
    let g = 0, quizzes = 0, right = 0, lastDay = -1, praised = false, treated = false;
    while (w.week <= 1 && g++ < 2000000) {
      w.advance(1, 1);
      if (!praised && w.seg?.type === 'break') { praised = true; expect(praise(w, '10')).toBeNull(); expect(praise(w, '10')).not.toBeNull(); }
      if (!treated && w.seg?.type === 'break' && w.meta.stars >= 5) { treated = true; expect(treat(w)).toBeNull(); }
      if (w.night && lastDay !== w.day) {
        lastDay = w.day;
        if (w.quiz) { quizzes++; expect(w.quiz.choices.length).toBe(3); expect(new Set(w.quiz.choices).size).toBe(3); if (answerQuiz(w, w.quiz.answer)) right++; }
      }
    }
    expect(quizzes).toBeGreaterThanOrEqual(4);
    expect(right).toBe(quizzes);
    expect(Object.keys(w.meta.stickers).length).toBeGreaterThan(5);
    expect(w.reports[0].items.some((i) => i.title === '秩序比賽')).toBe(true);
    expect(new Set(STICKERS.map((s) => s.id)).size).toBe(STICKERS.length);
    for (const k of w.kids) { const d = birthdayOf(w, k.no); expect(d).toBeGreaterThanOrEqual(3); expect(d).toBeLessThan(100); }
    const w2 = School.deserialize(w.serialize());
    expect(w2.meta.stickers).toEqual(w.meta.stickers);
    expect(w2.meta.praise['10']).toBe(1);
  });
});
